"""Notification payload and dedupe contract for the scheduled Store job."""

from __future__ import annotations

import importlib.util
from pathlib import Path
import unittest
from unittest import mock
import urllib.parse


SOURCE = Path(__file__).resolve().parents[1] / "notify-updates.py"
SPEC = importlib.util.spec_from_file_location("app_store_update_notifier", SOURCE)
notifier = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(notifier)


class UpdateNotifierTests(unittest.TestCase):
  def test_catalog_manifest_urls_include_manifest_rename_aliases(self):
    workout_url = "https://raw.githubusercontent.com/mobius-os/app-workout/main/mobius.json"

    urls = notifier.catalog_manifest_urls()

    self.assertEqual(urls["gym"], workout_url)
    self.assertEqual(urls["workout"], workout_url)

  def test_scheduled_check_uses_live_candidate_after_catalog_id_rename(self):
    workout_url = "https://raw.githubusercontent.com/mobius-os/app-workout/main/mobius.json"
    expected_query = urllib.parse.urlencode({"manifest_url": workout_url})
    paths = []

    def request(method, path, body=None, socket_timeout=None):
      paths.append(path)
      if path == "/api/apps/":
        return [{
          "id": 7,
          "name": "Workout",
          "manifest_url": "https://raw.githubusercontent.com/mobius-os/app-workout/abc123/mobius.json",
          "source_manifest": {"id": "workout"},
        }]
      self.assertEqual(path, f"/api/apps/7/update-check?{expected_query}")
      return {"update_available": True, "upstream_version": "3.5.5"}

    with mock.patch.object(notifier, "APP_ID", "39"), mock.patch.object(
      notifier, "request", side_effect=request,
    ):
      self.assertEqual(notifier.available_updates(), [{
        "id": 7,
        "name": "Workout",
        "revision": "3.5.5",
        "store": False,
        "conflict": False,
      }])

    self.assertEqual(
      paths,
      ["/api/apps/", f"/api/apps/7/update-check?{expected_query}"],
    )

  def test_request_passes_socket_timeout_to_urlopen(self):
    response = mock.MagicMock()
    response.__enter__.return_value.read.return_value = b'{}'
    with mock.patch.object(notifier.urllib.request, "urlopen", return_value=response) as urlopen:
      self.assertEqual(notifier.request("GET", "/api/apps/", socket_timeout=23), {})
    self.assertEqual(urlopen.call_args.kwargs, {"timeout": 23})

  def test_update_checks_use_socket_timeout_and_skip_stalled_probes(self):
    timeouts = {}

    def request(method, path, body=None, socket_timeout=None):
      if path == "/api/apps/":
        return [
          {"id": 7, "name": "Slow", "manifest_url": "https://example.test/slow/mobius.json"},
          {"id": 8, "name": "Ready", "manifest_url": "https://example.test/ready/mobius.json"},
        ]
      timeouts[path] = socket_timeout
      if path.startswith("/api/apps/7/"):
        raise TimeoutError("timed out")
      return {"update_available": True, "upstream_version": "2.0.0"}

    with mock.patch.object(notifier, "APP_ID", "39"), mock.patch.object(
      notifier, "request", side_effect=request,
    ):
      self.assertEqual(notifier.available_updates(), [{
        "id": 8, "name": "Ready", "revision": "2.0.0", "store": False, "conflict": False,
      }])

    self.assertEqual(
      set(timeouts.values()), {notifier.UPDATE_CHECK_SOCKET_TIMEOUT_SECONDS},
    )

  def test_unchanged_update_set_does_not_repeat_notification(self):
    updates = [{
      "id": 7, "name": "Atlas", "revision": "digest", "store": False, "conflict": False,
    }]
    calls = []
    state = {}

    def request(method, path, body=None):
      if method == "GET":
        return state.copy()
      calls.append((method, path, body))
      if method == "PUT":
        state.update(body)
      return {"id": "notification"}

    with mock.patch.object(notifier, "TOKEN", "scoped-token"), mock.patch.object(
      notifier, "available_updates", return_value=updates,
    ), mock.patch.object(notifier, "request", side_effect=request), mock.patch.object(
      notifier.sys, "argv", ["notify-updates.py", "39"],
    ):
      self.assertEqual(notifier.main(), 0)
      self.assertEqual(notifier.main(), 0)

    notifications = [call for call in calls if call[1] == "/api/notifications/send"]
    self.assertEqual(len(notifications), 1)
    payload = notifications[0][2]
    self.assertEqual(payload["title"], "1 app update available")
    self.assertEqual(payload["target"], "/shell/?app=39&intent=updates")
    self.assertEqual(payload["actions"][0]["title"], "Update all")
    self.assertTrue(
      all(action["target"] == payload["target"] for action in payload["actions"])
    )


class UpdateBadgeTests(unittest.TestCase):
  """Each run sets the Store's sidebar pill to the Updates tab's count."""

  def run_job(self, found, *, argv=("notify-updates.py", "39"), badge_error=None):
    calls = []

    def request(method, path, body=None, socket_timeout=None):
      calls.append((method, path, body))
      if path == "/api/private-invites":
        return {"invites": []}
      if path == "/api/apps/39/badge" and badge_error:
        raise badge_error
      if method == "GET":
        return {}
      return {}

    with mock.patch.object(notifier, "TOKEN", "scoped-token"), mock.patch.object(
      notifier, "available_updates", return_value=found,
    ), mock.patch.object(notifier, "request", side_effect=request), mock.patch.object(
      notifier.sys, "argv", list(argv),
    ):
      self.assertEqual(notifier.main(), 0)
    return calls

  def update(self, app_id, name, *, store=False, conflict=False):
    return {"id": app_id, "name": name, "revision": "d", "store": store, "conflict": conflict}

  def badges(self, calls):
    return [body for method, path, body in calls if path == "/api/apps/39/badge"]

  def test_badge_counts_ready_updates_including_the_store_but_not_conflicts(self):
    calls = self.run_job([
      self.update(7, "Atlas"),
      self.update(8, "Notes", conflict=True),
      self.update(39, "App Store", store=True),
    ])

    self.assertEqual(self.badges(calls), [{"count": 2}])

  def test_no_updates_clears_the_badge(self):
    calls = self.run_job([])

    self.assertEqual([badge["count"] for badge in self.badges(calls)], [0])

  def test_the_push_leaves_out_the_stores_own_update(self):
    calls = self.run_job([self.update(7, "Atlas"), self.update(39, "App Store", store=True)])

    [push] = [body for method, path, body in calls if path == "/api/notifications/send"]
    self.assertEqual(push["title"], "1 app update available")
    self.assertIn("Atlas", push["body"])
    self.assertNotIn("App Store", push["body"])

  def test_only_the_store_updating_sends_no_push(self):
    calls = self.run_job([self.update(39, "App Store", store=True)])

    self.assertEqual([body["count"] for body in self.badges(calls)], [1])
    self.assertFalse([path for _, path, _ in calls if path == "/api/notifications/send"])

  def test_a_moebius_without_badges_still_gets_the_push(self):
    error = urllib.error.HTTPError("/api/apps/39/badge", 404, "Not Found", {}, None)
    calls = self.run_job([self.update(7, "Atlas")], badge_error=error)

    self.assertEqual(len([path for _, path, _ in calls if path == "/api/notifications/send"]), 1)

  def test_dry_run_prints_the_badge_and_sets_nothing(self):
    with mock.patch("builtins.print") as printed:
      calls = self.run_job([self.update(7, "Atlas")], argv=("notify-updates.py", "39", "--dry-run"))

    self.assertEqual(self.badges(calls), [])
    self.assertIn('{"badge": 1}', [call.args[0] for call in printed.call_args_list])

  def test_the_store_checks_itself_against_its_own_repository(self):
    paths = []

    def request(method, path, body=None, socket_timeout=None):
      paths.append(path)
      if path == "/api/apps/":
        return [{"id": 39, "name": "App Store", "manifest_url": "https://example.test/store/mobius.json"}]
      return {"update_available": True, "pending_update_state": "none", "upstream_version": "1.29.0"}

    with mock.patch.object(notifier, "APP_ID", "39"), mock.patch.object(
      notifier, "request", side_effect=request,
    ):
      [update] = notifier.available_updates()

    self.assertTrue(update["store"])
    query = urllib.parse.urlencode({"manifest_url": notifier.STORE_SELF_MANIFEST_URL})
    self.assertEqual(paths[1], f"/api/apps/39/update-check?{query}")

  def test_an_update_waiting_on_local_changes_is_a_conflict(self):
    def request(method, path, body=None, socket_timeout=None):
      if path == "/api/apps/":
        return [{"id": 7, "name": "Atlas", "manifest_url": "https://example.test/atlas/mobius.json"}]
      return {"update_available": True, "pending_update_state": "needs_resolution"}

    with mock.patch.object(notifier, "APP_ID", "39"), mock.patch.object(
      notifier, "request", side_effect=request,
    ):
      [update] = notifier.available_updates()

    self.assertTrue(update["conflict"])
    self.assertEqual(notifier.badge_count([update]), 0)


class InviteNotifierTests(unittest.TestCase):
  """A new private-app invite pushes once; nothing else ever re-announces it."""

  def run_job(self, invites, storage, sent, *, argv=("notify-updates.py", "39"), invites_error=None):
    def request(method, path, body=None, socket_timeout=None):
      if path == "/api/private-invites":
        if invites_error:
          raise invites_error
        return {"invites": invites}
      if path.endswith("/invite-notifications.json"):
        if method == "GET":
          if "invites" not in storage:
            raise urllib.error.HTTPError(path, 404, "Not Found", {}, None)
          return dict(storage["invites"])
        storage["invites"] = body
        return {}
      if path == "/api/notifications/send":
        sent.append(body)
        return {"id": "notification"}
      if path == "/api/apps/39/badge":
        return {}
      raise AssertionError(f"unexpected {method} {path}")

    with mock.patch.object(notifier, "TOKEN", "scoped-token"), mock.patch.object(
      notifier, "available_updates", return_value=[],
    ), mock.patch.object(notifier, "request", side_effect=request), mock.patch.object(
      notifier.sys, "argv", list(argv),
    ):
      self.assertEqual(notifier.main(), 0)

  def invite(self, invite_id, login="maya-dev", name="Trip Splitter", expired=False):
    return {
      "id": invite_id, "repository": f"{login}/mobius-trip", "from": {"login": login, "avatar_url": ""},
      "app_name": name, "summary": "", "invited_at": "2026-12-05T10:00:00Z", "expired": expired,
    }

  def test_a_new_invite_notifies_once_and_targets_library_invites(self):
    storage, sent = {}, []
    invites = [self.invite(1)]
    self.run_job(invites, storage, sent)
    self.run_job(invites, storage, sent)

    self.assertEqual(len(sent), 1)
    self.assertEqual(sent[0]["title"], "@maya-dev shared Trip Splitter with you")
    self.assertEqual(sent[0]["target"], "/shell/?app=39&intent=invites")
    self.assertTrue(all(action["target"] == sent[0]["target"] for action in sent[0]["actions"]))
    self.assertEqual(storage["invites"], {"notified": ["1"]})

  def test_only_invites_not_announced_before_notify(self):
    storage, sent = {"invites": {"notified": ["1"]}}, []
    self.run_job([self.invite(1), self.invite(2, login="jonas-k", name="Plant Diary")], storage, sent)

    self.assertEqual([payload["title"] for payload in sent], ["@jonas-k shared Plant Diary with you"])
    self.assertEqual(storage["invites"], {"notified": ["1", "2"]})

  def test_several_new_invites_share_one_push(self):
    storage, sent = {}, []
    self.run_job([self.invite(1), self.invite(2, login="jonas-k", name="Plant Diary")], storage, sent)

    self.assertEqual(len(sent), 1)
    self.assertEqual(sent[0]["title"], "2 apps were shared with you")

  def test_expired_invites_never_notify(self):
    storage, sent = {}, []
    self.run_job([self.invite(1, expired=True)], storage, sent)

    self.assertEqual(sent, [])
    self.assertNotIn("invites", storage)

  def test_record_keeps_only_pending_invites_so_it_cannot_grow(self):
    storage, sent = {"invites": {"notified": ["old-1", "old-2"]}}, []
    self.run_job([self.invite(3)], storage, sent)

    self.assertEqual(storage["invites"], {"notified": ["3"]})

  def test_a_moebius_without_invite_routes_sends_nothing(self):
    for error in (
      urllib.error.HTTPError("/api/private-invites", 404, "Not Found", {}, None),
      urllib.error.HTTPError("/api/private-invites", 405, "Method Not Allowed", {}, None),
      urllib.error.HTTPError("/api/private-invites", 409, "Conflict", {}, None),
    ):
      storage, sent = {}, []
      self.run_job([], storage, sent, invites_error=error)
      self.assertEqual(sent, [])
      self.assertEqual(storage, {})

  def test_dry_run_prints_the_invite_push_and_changes_nothing(self):
    storage, sent = {}, []
    with mock.patch("builtins.print") as printed:
      self.run_job([self.invite(1)], storage, sent, argv=("notify-updates.py", "39", "--dry-run"))

    self.assertEqual(sent, [])
    self.assertEqual(storage, {})
    self.assertIn("@maya-dev shared Trip Splitter with you", printed.call_args_list[0].args[0])

  def test_a_failed_push_is_not_remembered_and_updates_still_run(self):
    storage = {}
    calls = []

    def request(method, path, body=None, socket_timeout=None):
      calls.append(path)
      if path == "/api/private-invites":
        return {"invites": [self.invite(1)]}
      if path.endswith("/invite-notifications.json") and method == "GET":
        raise urllib.error.HTTPError(path, 404, "Not Found", {}, None)
      if path == "/api/notifications/send":
        raise urllib.error.HTTPError(path, 429, "Too Many Requests", {}, None)
      if path.endswith("/invite-notifications.json"):
        storage["invites"] = body
      return {}

    with mock.patch.object(notifier, "TOKEN", "scoped-token"), mock.patch.object(
      notifier, "available_updates", return_value=[],
    ) as updates, mock.patch.object(notifier, "request", side_effect=request), mock.patch.object(
      notifier.sys, "argv", ["notify-updates.py", "39"],
    ):
      self.assertEqual(notifier.main(), 0)

    self.assertEqual(storage, {})
    updates.assert_called_once()


if __name__ == "__main__":
  unittest.main()
