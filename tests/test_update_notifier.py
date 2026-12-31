"""Notification payload and dedupe contract for the scheduled Store job."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path
import unittest
from unittest import mock
import urllib.error
import urllib.parse


SOURCE = Path(__file__).resolve().parents[1] / "notify-updates.py"
SPEC = importlib.util.spec_from_file_location("app_store_update_notifier", SOURCE)
notifier = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(notifier)


OFFICIAL_APPS = "/api/community/apps?q=mobius-os&limit=100&offset=0"
OFFICIAL_ROWS = {"items": [
  {"id": "app_workout", "repository": "mobius-os/app-workout", "manifest": {"id": "workout", "previous_id": "gym"}},
  {"id": "app_social", "repository": "mobius-os/app-social", "manifest": {"id": "social", "previous_id": "common"}},
]}


def official_candidate_urls(apps, listed=OFFICIAL_ROWS):
  with mock.patch.object(notifier, "request", return_value=listed):
    return notifier.official_candidate_urls(apps)


class UpdateNotifierTests(unittest.TestCase):
  def test_a_renamed_official_app_checks_its_current_listing(self):
    workout_url = "https://raw.githubusercontent.com/mobius-os/app-workout/main/mobius.json"
    social_url = "https://raw.githubusercontent.com/mobius-os/app-social/main/mobius.json"
    pinned_workout = "https://raw.githubusercontent.com/mobius-os/app-workout/" + "c" * 40 + "/mobius.json"
    moved_social = "https://raw.githubusercontent.com/hamzamerzic/app-social/main/mobius.json"

    urls = official_candidate_urls([
      {"id": 7, "manifest_url": pinned_workout, "source_manifest": {"id": "gym", "url": pinned_workout}},
      {"id": 8, "manifest_url": moved_social, "source_manifest": {"id": "common", "url": moved_social}},
    ])

    self.assertEqual(urls, {7: workout_url, 8: social_url})

  def test_an_app_installed_before_a_rename_is_found(self):
    old = "https://raw.githubusercontent.com/mobius-os/app-artifacts/main/mobius.json"
    app = {"id": 6, "manifest_url": old, "source_manifest": {"id": "artifacts", "url": old}}
    row = {
      "id": "app_pages", "repository": "mobius-os/app-pages",
      "manifest": {"id": "pages", "previous_id": "artifacts", "previous_manifest_url": old},
    }

    self.assertEqual(official_candidate_urls([app], [row]), {
      6: "https://raw.githubusercontent.com/mobius-os/app-pages/main/mobius.json",
    })

  def test_an_unrelated_install_sharing_an_official_manifest_id_keeps_its_own_source(self):
    direct = "https://raw.githubusercontent.com/someone/lifting/main/mobius.json"
    app = {
      "id": 7, "manifest_url": direct, "package_id": "urn:uuid:someone-else",
      "source_manifest": {"id": "workout", "url": direct},
    }

    self.assertEqual(official_candidate_urls([app]), {})
    platform = FakeMoebius([app], {7: CURRENT}).run()
    self.assertIn("/api/apps/7/update-check", platform.paths)

  def test_only_our_own_repositories_name_an_official_update_source(self):
    app = {"id": 7, "manifest_url": None, "package_id": "urn:uuid:notes", "source_manifest": {"id": "notes"}}
    row = {"id": "app_notes", "repository": "mobius-os-fans/app-notes", "manifest": {"id": "notes", "package_id": "urn:uuid:notes"}}
    self.assertEqual(official_candidate_urls([app], {"items": [row]}), {})
    row["repository"] = "mobius-os/app-notes"
    self.assertEqual(official_candidate_urls([app], {"items": [row]}), {
      7: "https://raw.githubusercontent.com/mobius-os/app-notes/main/mobius.json",
    })

  def test_an_answer_of_another_shape_never_stops_the_daily_run(self):
    app = {"id": 7, "manifest_url": None, "package_id": "urn:uuid:notes", "source_manifest": {"id": "notes"}}
    row = {"id": "app_notes", "repository": "mobius-os/app-notes", "manifest": {"id": "notes", "package_id": "urn:uuid:notes"}}
    self.assertEqual(list(official_candidate_urls([app], [row])), [7])
    for answer in ("busy", {"items": "busy"}, {"items": [None, 3]}, None):
      self.assertEqual(official_candidate_urls([app], answer), {})

  def test_scheduled_check_uses_live_candidate_after_official_id_rename(self):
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
      if path == OFFICIAL_APPS:
        return OFFICIAL_ROWS
      self.assertEqual(path, f"/api/apps/7/update-check?{expected_query}")
      return {"update_available": True, "upstream_version": "3.5.5"}

    with mock.patch.object(notifier, "APP_ID", "39"), mock.patch.object(
      notifier, "request", side_effect=request,
    ):
      present, checked = notifier.check_installed_apps()
      self.assertEqual(notifier.available_updates(checked), [{
        "id": 7,
        "name": "Workout",
        "revision": "3.5.5",
      }])

    self.assertEqual(present, {7, 39})
    self.assertEqual(
      paths,
      ["/api/apps/", OFFICIAL_APPS, f"/api/apps/7/update-check?{expected_query}"],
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
      if path == OFFICIAL_APPS:
        return {"items": []}
      timeouts[path] = socket_timeout
      if path.startswith("/api/apps/7/"):
        raise TimeoutError("timed out")
      return {"update_available": True, "upstream_version": "2.0.0"}

    with mock.patch.object(notifier, "APP_ID", "39"), mock.patch.object(
      notifier, "request", side_effect=request,
    ):
      _, checked = notifier.check_installed_apps()

    self.assertEqual([item["check"] for item in checked if item["id"] == 7], [None])
    self.assertEqual(notifier.available_updates(checked), [{
      "id": 8, "name": "Ready", "revision": "2.0.0",
    }])
    self.assertEqual(
      set(timeouts.values()), {notifier.UPDATE_CHECK_SOCKET_TIMEOUT_SECONDS},
    )

  def test_unchanged_update_set_does_not_repeat_notification(self):
    checked = [{
      "id": 7, "name": "Atlas", "store": False,
      "check": {"update_available": True, "candidate_source_digest": "digest"},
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
      notifier, "check_installed_apps", return_value=({7}, checked),
    ), mock.patch.object(
      notifier, "claim_library_updates", return_value=(None, {}),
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


class FakeMoebius:
  """The platform routes the job uses, with versioned Store storage and the
  badge's revision rule. ``checks`` maps app ids to update-check answers (an
  exception is raised as a failed probe). ``badge_kinds=False`` is a Möbius
  from before badge kinds, which drops ``kind``."""

  STATE_PATH = "/api/storage/apps/39/store/library-updates.json"

  def __init__(self, apps, checks, *, listings=None, search=None, badge_error=None, badge_kinds=True):
    self.apps = apps
    self.checks = checks
    self.listings = listings or {}
    self.search = search if search is not None else {"items": []}
    self.badge_error = badge_error
    self.badge_kinds = badge_kinds
    self.files = {}
    self.versions = {}
    self.badge = {"count": 0, "revision": None}
    self.badge_reports = []
    self.sent = []
    self.paths = []
    self.before_probe = None

  def request(self, method, path, body=None, socket_timeout=None):
    self.paths.append(path)
    if path == "/api/private-invites":
      return {"invites": []}
    if path == "/api/community/publications?limit=100":
      return {"items": []}
    if path == "/api/apps/":
      return self.apps
    if "/update-check" in path:
      if self.before_probe:
        hook, self.before_probe = self.before_probe, None
        hook()
      answer = self.checks[int(path.split("/")[3])]
      if isinstance(answer, Exception):
        raise answer
      return answer
    if path == OFFICIAL_APPS:
      return OFFICIAL_ROWS
    if path.startswith("/api/community/apps?"):
      if isinstance(self.search, Exception):
        raise self.search
      return self.search
    if path.startswith("/api/community/apps/"):
      listing = self.listings.get(urllib.parse.unquote(path.rsplit("/", 1)[1]))
      if isinstance(listing, Exception):
        raise listing
      if listing is None:
        raise urllib.error.HTTPError(path, 404, "Not Found", {}, None)
      return listing
    if path == "/api/apps/39/badge":
      if self.badge_error:
        raise self.badge_error
      self.badge_reports.append(body)
      stored = self.badge["revision"]
      applied = stored is None or body["revision"] > stored
      if applied:
        self.badge = dict(body) if self.badge_kinds else {
          "count": body["count"], "revision": body["revision"],
        }
      return {**self.badge, "applied": applied}
    if path == "/api/notifications/send":
      self.sent.append(body)
      return {"id": "notification"}
    if path.startswith("/api/storage/"):
      if method == "GET":
        if path not in self.files:
          raise urllib.error.HTTPError(path, 404, "Not Found", {}, None)
        return self.files[path]
      self.files[path] = body
      return {}
    raise AssertionError(f"unexpected {method} {path}")

  def storage_versioned(self, method, path, body=None, version=None):
    if method == "GET":
      if path not in self.files:
        return None, None
      return json.loads(json.dumps(self.files[path])), f'"{self.versions[path]}"'
    current = f'"{self.versions[path]}"' if path in self.files else None
    if version != current:
      raise urllib.error.HTTPError(path, 412, "Precondition Failed", {}, None)
    self.files[path] = json.loads(json.dumps(body))
    self.versions[path] = self.versions.get(path, 0) + 1
    return None, f'"{self.versions[path]}"'

  def state(self):
    return notifier.clean_library_updates(self.files.get(self.STATE_PATH))

  def run(self, argv=("notify-updates.py", "39")):
    with mock.patch.object(notifier, "TOKEN", "scoped-token"), mock.patch.object(
      notifier, "request", side_effect=self.request,
    ), mock.patch.object(
      notifier, "storage_versioned", side_effect=self.storage_versioned,
    ), mock.patch.object(notifier.sys, "argv", list(argv)):
      self.exit_code = notifier.main()
    return self


def installed(app_id, name, manifest_url=None):
  url = manifest_url or f"https://raw.githubusercontent.com/someone/{name.lower()}/main/mobius.json"
  return {
    "id": app_id, "name": name, "manifest_url": url,
    "source_manifest": {"id": name.lower(), "url": url},
  }


STORE = installed(39, "Store", "https://raw.githubusercontent.com/mobius-os/app-store/main/mobius.json")
READY = {"update_available": True, "pending_update_state": "none", "candidate_source_digest": "d"}
CURRENT = {"update_available": False, "pending_update_state": "none"}


class LibraryUpdatesTests(unittest.TestCase):
  """Each run records what it found for the Library and reports the count of
  its Updates tab as the Store's sidebar pill."""

  def test_badge_counts_ready_updates_including_the_store_but_not_conflicts(self):
    platform = FakeMoebius(
      [installed(7, "Atlas"), installed(8, "Notes"), STORE],
      {7: READY, 8: {**READY, "pending_update_state": "needs_resolution"}, 39: READY},
    ).run()

    self.assertEqual(platform.badge["count"], 2)
    self.assertEqual(
      {app_id: entry["place"] for app_id, entry in platform.state()["apps"].items()},
      {"7": "ready", "8": "waiting", "39": "ready"},
    )

  def test_the_badge_is_announced_as_available_updates_not_unread_items(self):
    platform = FakeMoebius([installed(7, "Atlas"), STORE], {7: READY, 39: CURRENT}).run()

    self.assertEqual(platform.badge["kind"], "updates")

  def test_a_moebius_from_before_badge_kinds_still_shows_the_count(self):
    platform = FakeMoebius(
      [installed(7, "Atlas"), STORE], {7: READY, 39: CURRENT}, badge_kinds=False,
    ).run()

    self.assertEqual(platform.exit_code, 0)
    self.assertEqual(platform.badge, {"count": 1, "revision": platform.state()["generation"]})

  def test_no_updates_clears_the_badge(self):
    platform = FakeMoebius([installed(7, "Atlas")], {7: CURRENT})
    platform.badge = {"count": 3, "revision": None}
    platform.run()

    self.assertEqual(platform.badge["count"], 0)

  def test_a_check_claimed_before_an_update_never_restores_the_cleared_count(self):
    platform = FakeMoebius([installed(7, "Atlas")], {7: READY})

    def store_applies_the_update_meanwhile():
      # The open Store claims after this run did, sees Atlas updated and
      # reports first.
      state = platform.state()
      claimed = state["generation"] + 1
      merged = notifier.merge_library_updates(
        {**state, "generation": claimed}, claimed, {"7": CURRENT}, {7},
      )
      platform.storage_versioned("PUT", platform.STATE_PATH, merged, f'"{platform.versions[platform.STATE_PATH]}"')
      platform.badge = {"count": 0, "revision": merged["generation"]}

    platform.before_probe = store_applies_the_update_meanwhile
    platform.run()

    self.assertEqual(platform.state()["apps"]["7"]["place"], "none")
    self.assertEqual(platform.badge["count"], 0)

  def test_an_unanswered_check_keeps_the_last_confirmed_place(self):
    for unanswered in ({"update_available": None}, TimeoutError("stalled")):
      platform = FakeMoebius([installed(7, "Atlas"), installed(8, "Notes")], {7: READY, 8: READY}).run()
      self.assertEqual(platform.badge["count"], 2)

      platform.checks = {7: unanswered, 8: CURRENT}
      platform.run()

      self.assertEqual(platform.badge["count"], 1)
      self.assertEqual(platform.state()["apps"]["7"]["place"], "ready")

  def test_an_unclassified_receipt_keeps_a_known_conflict(self):
    platform = FakeMoebius(
      [installed(7, "Atlas")], {7: {**READY, "pending_update_state": "needs_resolution"}},
    ).run()

    platform.checks = {7: {**READY, "pending_update_state": "unknown"}}
    platform.run()

    self.assertEqual(platform.state()["apps"]["7"]["place"], "waiting")
    self.assertEqual(platform.badge["count"], 0)

  def test_replay_pending_and_first_unknown_receipts_count_as_ready(self):
    self.assertEqual(notifier.library_update_place({**READY, "pending_update_state": "replay_pending"}, None), "ready")
    self.assertEqual(notifier.library_update_place({**READY, "pending_update_state": "unknown"}, None), "ready")

  def test_a_confirmed_loss_of_private_source_access_stops_counting(self):
    platform = FakeMoebius([installed(7, "Atlas")], {7: READY}).run()
    self.assertEqual(platform.badge["count"], 1)

    platform.checks = {7: {"update_available": None, "source_access": "removed"}}
    platform.run()

    self.assertEqual(platform.badge["count"], 0)
    self.assertIsNone(notifier.library_update_place({"update_available": None}, "ready"))

  def test_an_older_run_cannot_bring_back_an_app_a_newer_list_removed(self):
    empty = notifier.clean_library_updates(None)
    newer = notifier.merge_library_updates(empty, 6, {8: CURRENT}, {8, 39})

    older = notifier.merge_library_updates(newer, 5, {7: READY}, {7, 8, 39})

    self.assertNotIn("7", older["apps"])
    self.assertEqual(notifier.ready_update_count(older), 0)
    self.assertEqual(older["membership"], {"generation": 6, "ids": ["39", "8"]})

  def test_an_obsolete_list_prunes_no_newer_listing(self):
    state = notifier.clean_library_updates({
      "generation": 6, "membership": {"generation": 6, "ids": ["7"]},
      "listings": {"7": {"listing": "app_trip", "generation": 6}},
    })

    older = notifier.merge_library_updates(state, 4, {}, set())

    self.assertEqual(older["listings"], {"7": {"listing": "app_trip", "generation": 6}})

  def test_a_refused_candidate_is_not_an_update(self):
    self.assertEqual(notifier.library_update_place(
      {"update_available": None, "candidate_rejected": {"code": "repository_moved", "message": "Moved"}}, "ready",
    ), "none")

  def test_an_uninstalled_app_leaves_the_count(self):
    platform = FakeMoebius([installed(7, "Atlas"), installed(8, "Notes")], {7: READY, 8: READY}).run()

    platform.apps = [installed(8, "Notes")]
    platform.run()

    self.assertEqual(platform.badge["count"], 1)
    self.assertEqual(platform.state()["apps"]["7"]["place"], "none")

  def test_an_older_claim_never_replaces_a_newer_place(self):
    state = notifier.clean_library_updates({
      "generation": 9, "apps": {"7": {"place": "none", "generation": 8}},
    })

    merged = notifier.merge_library_updates(state, 5, {7: READY}, {7})

    self.assertEqual(merged["apps"]["7"], {"place": "none", "generation": 8})
    self.assertEqual(merged["generation"], 10)

  def test_a_concurrent_write_is_read_and_applied_again(self):
    platform = FakeMoebius([installed(7, "Atlas")], {7: READY})
    real = platform.storage_versioned
    raced = []

    def storage_versioned(method, path, body=None, version=None):
      if method == "PUT" and not raced:
        raced.append(path)
        raise urllib.error.HTTPError(path, 412, "Precondition Failed", {}, None)
      return real(method, path, body, version)

    platform.storage_versioned = storage_versioned
    platform.run()

    self.assertEqual(raced, [platform.STATE_PATH])
    self.assertEqual(platform.badge["count"], 1)

  def test_a_record_restored_behind_the_badge_catches_up(self):
    platform = FakeMoebius([installed(7, "Atlas")], {7: CURRENT})
    platform.badge = {"count": 4, "revision": 50}
    platform.files[platform.STATE_PATH] = {"generation": 2, "apps": {"7": {"place": "ready", "generation": 1}}}
    platform.versions[platform.STATE_PATH] = 1
    platform.run()

    self.assertEqual(platform.badge["count"], 0)
    self.assertGreater(platform.state()["generation"], 50)

  def test_the_push_leaves_out_the_stores_own_update(self):
    platform = FakeMoebius([installed(7, "Atlas"), STORE], {7: READY, 39: READY}).run()

    [push] = platform.sent
    self.assertEqual(push["title"], "1 app update available")
    self.assertIn("Atlas", push["body"])
    self.assertNotIn("Store", push["body"])

  def test_only_the_store_updating_sends_no_push(self):
    platform = FakeMoebius([STORE], {39: READY}).run()

    self.assertEqual(platform.badge["count"], 1)
    self.assertEqual(platform.sent, [])

  def test_a_moebius_without_badges_still_gets_the_push(self):
    error = urllib.error.HTTPError("/api/apps/39/badge", 404, "Not Found", {}, None)
    platform = FakeMoebius([installed(7, "Atlas")], {7: READY}, badge_error=error).run()

    self.assertEqual(len(platform.sent), 1)

  def test_dry_run_prints_the_badge_and_writes_nothing(self):
    platform = FakeMoebius([installed(7, "Atlas")], {7: READY})
    with mock.patch("builtins.print") as printed:
      platform.run(argv=("notify-updates.py", "39", "--dry-run"))

    self.assertEqual(platform.badge_reports, [])
    self.assertEqual(platform.files, {})
    self.assertIn('{"badge": 1}', [call.args[0] for call in printed.call_args_list])

  def test_the_store_checks_itself_against_its_own_repository(self):
    platform = FakeMoebius([STORE], {39: READY}).run()

    query = urllib.parse.urlencode({"manifest_url": notifier.STORE_SELF_MANIFEST_URL})
    self.assertIn(f"/api/apps/39/update-check?{query}", platform.paths)


class CommunityUpdateSourceTests(unittest.TestCase):
  """A pinned community install checks its listing's latest revision, the
  update source the Library uses."""

  LATEST = "https://registry.test/v1/community/source/app_trip/rev_new/mobius.json"

  def listing(self):
    return {"id": "app_trip", "latest_revision": {"manifest_url": self.LATEST, "raw_base": "https://registry.test/"}}

  def check_path(self, platform):
    return next(path for path in platform.paths if "/update-check" in path)

  def test_a_host_pinned_install_checks_its_listings_latest_revision(self):
    pinned = "https://registry.test/v1/community/source/app_trip/rev_old/mobius.json"
    platform = FakeMoebius(
      [installed(7, "Trip", pinned)], {7: READY}, listings={"app_trip": self.listing()},
    ).run()

    query = urllib.parse.urlencode({"manifest_url": self.LATEST})
    self.assertEqual(self.check_path(platform), f"/api/apps/7/update-check?{query}")
    self.assertEqual(platform.badge["count"], 1)

  def test_a_commit_pinned_install_uses_the_listing_the_library_resolved(self):
    pinned = "https://raw.githubusercontent.com/someone/trip/" + "a" * 40 + "/mobius.json"
    platform = FakeMoebius([installed(7, "Trip", pinned)], {7: READY}, listings={"app_trip": self.listing()})
    platform.files[platform.STATE_PATH] = {
      "generation": 3, "apps": {}, "listings": {"7": {"listing": "app_trip", "generation": 2}},
    }
    platform.versions[platform.STATE_PATH] = 1
    platform.run()

    query = urllib.parse.urlencode({"manifest_url": self.LATEST})
    self.assertEqual(self.check_path(platform), f"/api/apps/7/update-check?{query}")

  def search_result(self, repository):
    return {"items": [{
      **self.listing(), "repository": repository, "manifest": {"id": "trip"},
    }]}

  def test_a_commit_pinned_install_finds_its_listing_before_the_store_has_opened(self):
    pinned = "https://raw.githubusercontent.com/someone/trip/" + "a" * 40 + "/mobius.json"
    platform = FakeMoebius(
      [installed(7, "Trip", pinned)], {7: READY}, search=self.search_result("someone/trip"),
    ).run()

    query = urllib.parse.urlencode({"manifest_url": self.LATEST})
    self.assertEqual(self.check_path(platform), f"/api/apps/7/update-check?{query}")
    self.assertEqual(platform.badge["count"], 1)

  def test_a_listing_from_another_repository_is_not_a_pinned_installs_update(self):
    pinned = "https://raw.githubusercontent.com/someone/trip/" + "a" * 40 + "/mobius.json"
    platform = FakeMoebius(
      [installed(7, "Trip", pinned)], {7: CURRENT}, search=self.search_result("other/trip"),
    ).run()

    self.assertEqual(self.check_path(platform), "/api/apps/7/update-check")

  def test_a_waiting_update_is_announced_while_the_registry_is_down(self):
    # The platform answers from the receipt before it looks at any release.
    commit_pinned = "https://raw.githubusercontent.com/someone/trip/" + "a" * 40 + "/mobius.json"
    host_pinned = "https://registry.test/v1/community/source/app_trip/rev_old/mobius.json"
    pending = {"update_available": True, "pending_update_state": "replay_pending", "upstream_version": "2.0"}
    down = urllib.error.HTTPError("registry", 503, "Unavailable", {}, None)
    for source, outage in ((commit_pinned, {"search": down}), (host_pinned, {"listings": {"app_trip": down}})):
      with self.subTest(source=source):
        platform = FakeMoebius([installed(7, "Trip", source)], {7: pending}, **outage).run()

        self.assertEqual(self.check_path(platform), "/api/apps/7/update-check")
        self.assertEqual(platform.badge["count"], 1)
        self.assertEqual([push["title"] for push in platform.sent], ["1 app update available"])

  def test_a_failed_registry_search_never_reads_as_current(self):
    pinned = "https://raw.githubusercontent.com/someone/trip/" + "a" * 40 + "/mobius.json"
    platform = FakeMoebius([installed(7, "Trip", pinned)], {7: CURRENT}, search=TimeoutError("offline"))
    platform.files[platform.STATE_PATH] = {"generation": 3, "apps": {"7": {"place": "ready", "generation": 2}}}
    platform.versions[platform.STATE_PATH] = 1
    platform.run()

    self.assertEqual(self.check_path(platform), "/api/apps/7/update-check")
    self.assertEqual(platform.state()["apps"]["7"], {"place": "ready", "generation": 2})
    self.assertEqual(platform.badge["count"], 1)

  def test_a_branch_tracking_install_keeps_the_platforms_own_source(self):
    platform = FakeMoebius([installed(7, "Trip")], {7: READY}, listings={"app_trip": self.listing()})
    platform.files[platform.STATE_PATH] = {
      "generation": 3, "apps": {}, "listings": {"7": {"listing": "app_trip", "generation": 2}},
    }
    platform.versions[platform.STATE_PATH] = 1
    platform.run()

    self.assertEqual(self.check_path(platform), "/api/apps/7/update-check")

  def test_an_unreadable_listing_never_reads_as_current(self):
    pinned = "https://registry.test/v1/community/source/app_trip/rev_old/mobius.json"
    platform = FakeMoebius(
      [installed(7, "Trip", pinned)], {7: CURRENT}, listings={"app_trip": TimeoutError("offline")},
    )
    platform.files[platform.STATE_PATH] = {"generation": 3, "apps": {"7": {"place": "ready", "generation": 2}}}
    platform.versions[platform.STATE_PATH] = 1
    platform.run()

    self.assertEqual(self.check_path(platform), "/api/apps/7/update-check")
    self.assertEqual(platform.state()["apps"]["7"], {"place": "ready", "generation": 2})
    self.assertEqual(platform.badge["count"], 1)


class ReviewNotifierTests(unittest.TestCase):
  """One notification per version follows its review to the Store's decision."""

  def later_news(self, sent):
    """What was sent after "submitted for review", which every waiting version starts with."""
    return [push["title"] for push in sent if not push["title"].endswith("submitted for review")]

  def run_job(self, reviews, storage, sent, *argv, unreachable=(), unwritable=0, later=()):
    """`reviews` is what the Store answers before and after the update check,
    `later` what it answers after each wait."""
    answers = iter([reviews, reviews, *later])
    self.waits, failures = [], [None] * unwritable

    def request(method, path, body=None, socket_timeout=None):
      if path == "/api/community/publications?limit=100":
        reviews = next(answers, [])
        if isinstance(reviews, Exception):
          raise reviews
        if isinstance(reviews, dict):
          return reviews
        return {"items": [{"local_app_id": f"app:{n}", "review": review} for n, review in enumerate(reviews)]}
      if path.endswith("/review-notifications.json"):
        if method == "PUT":
          if failures:
            failures.pop()
            raise urllib.error.URLError("timed out")
          storage["reviews"] = body
        elif "reviews" not in storage:
          raise urllib.error.HTTPError(path, 404, "Not Found", {}, None)
        return storage["reviews"]
      if path == "/api/notifications/send":
        if body["title"] in unreachable:
          raise urllib.error.URLError("timed out")
        sent.append(body)
        return {"id": "notification"}
      raise urllib.error.HTTPError(path, 404, "Not Found", {}, None)

    with mock.patch.object(notifier, "TOKEN", "scoped-token"), mock.patch.object(
      notifier, "check_installed_apps", return_value=(set(), []),
    ), mock.patch.object(
      notifier, "claim_library_updates", return_value=(None, {}),
    ), mock.patch.object(notifier, "request", side_effect=request), mock.patch.object(
      notifier.sys, "argv", ["notify-updates.py", "39", *argv],
    ), mock.patch.object(notifier.time, "sleep", side_effect=self.waits.append):
      self.assertEqual(notifier.main(), 0)

  def review(self, status, version="1.1.0", note=""):
    return {
      "status": status, "commit_sha": version.replace(".", "") * 13,
      "name": "Pocket List", "version": version, "note": note,
    }

  def test_each_decision_is_announced_once_with_its_reason(self):
    storage, sent = {}, []
    waiting, never_reviewed = self.review("in_review"), None
    self.run_job([never_reviewed], storage, sent)
    self.assertEqual((sent, storage), ([], {}))
    self.run_job([waiting, never_reviewed], storage, sent)
    self.assertEqual([push["title"] for push in sent], ["Pocket List 1.1.0 submitted for review"])
    sent.clear()
    rejected = self.review("rejected", note="It sends your contacts to another site.")
    for _ in range(2):
      self.run_job([rejected], storage, sent)
    self.assertEqual([(push["title"], push["body"]) for push in sent], [
      ("Pocket List 1.1.0 was not approved", "It sends your contacts to another site."),
    ])
    page = "/shell/?app=39&intent=yours:0"
    self.assertEqual((sent[0]["target"], sent[0]["actions"]), (page, [
      {"action": "open_reason", "title": "See the reason", "target": page},
    ]))
    for _ in range(2):
      self.run_job([self.review("approved", "1.2.0")], storage, sent)
    self.assertEqual([push["title"] for push in sent[1:]], ["Pocket List 1.2.0 is now live"])

  def test_a_review_that_is_running_is_announced_once_it_ends(self):
    storage, sent, waiting = {}, [], self.review("in_review")
    other = self.review("approved", "1.0.0")
    self.run_job([waiting, other], storage, sent, later=[[waiting, other], [self.review("approved"), other]])
    self.assertEqual(self.later_news(sent), [
      "Pocket List 1.0.0 is now live", "Pocket List 1.1.0 is now live",
    ])
    self.assertEqual(self.waits, [notifier.QUICK_LOOK_SECONDS] * 2)

  def test_each_step_is_announced_once_and_replaces_the_one_before(self):
    storage, sent, queued = {}, [], self.review("in_review", note=None)
    running = {**queued, "started_at": "2026-12-28T09:05:02+00:00"}
    again = {**queued, "started_at": "2026-12-28T10:05:02+00:00"}  # handed out a second time
    self.run_job([queued], storage, sent, later=[[running], [running], [again], [{**self.review("rejected", note="word " * 99), "started_at": again["started_at"]}]])
    self.assertEqual([(push["title"], push.get("progress", {}).get("current")) for push in sent], [
      ("Pocket List 1.1.0 submitted for review", 1), ("Pocket List 1.1.0 is in review", 2), ("Pocket List 1.1.0 was not approved", None),
    ])
    self.assertEqual(len({push["tag"] for push in sent}), 1)
    self.assertLessEqual(len(sent[2]["body"]), 300)
    self.assertTrue(sent[2]["body"].endswith("word…"), "a long reason says that it goes on")
    self.assertNotIn("actions", sent[1], "a tap already opens the page that follows it")

  def test_a_version_replaced_before_its_result_hands_over_its_notification(self):
    running = {**self.review("in_review"), "started_at": "2026-12-28T09:05:02+00:00"}
    self.run_job([running], {}, sent := [], later=[[self.review("in_review", "1.2.0")], [self.review("approved", "1.2.0")]])
    self.assertEqual([push["title"] for push in sent], [
      "Pocket List 1.1.0 is in review", "Pocket List 1.2.0 submitted for review", "Pocket List 1.2.0 is now live",
    ])
    self.assertEqual({push["tag"] for push in sent}, {"review:app-0"})

  def test_the_job_looks_often_at_first_and_for_an_hour_in_all(self):
    self.run_job([self.review("in_review")], {}, [], later=[[self.review("in_review")]] * 99)
    self.assertEqual((self.waits[:32], set(self.waits[32:])), ([15] * 32, {90}))
    self.assertTrue(3600 <= sum(self.waits) <= 3900)

  def test_the_wait_ends_an_hour_after_the_last_version(self):
    first, second = self.review("in_review"), self.review("in_review", "2.0.0")
    self.run_job([first], {}, sent := [], later=[[first]] * 9 + [[first, second]] * 99)
    self.assertEqual((self.later_news(sent), len(self.waits)), ([], 10 + notifier.REVIEW_LOOKS))
    self.run_job([first], {}, sent, "--dry-run", later=[[first]] * 99)
    self.assertEqual(self.waits, [])

  def test_a_failed_look_does_not_end_the_wait_or_repeat_a_notice(self):
    waiting, approved = self.review("in_review", "2.0.0"), self.review("approved")
    for down in (urllib.error.URLError("timed out"), self.refused(502), self.refused(429), {"items": [], "registry_unavailable": {"code": "x"}}):
      storage, sent = {}, []
      self.run_job(down, storage, sent, unwritable=2, later=[[waiting], down, [approved, waiting], down, [approved, waiting], [approved]])
      self.assertEqual([push["title"] for push in sent], ["Pocket List 2.0.0 submitted for review", "Pocket List 1.1.0 is now live"])
      self.assertEqual(len(storage["reviews"]["notified"]), 2, "a save that failed is made up for")

  def test_the_job_does_not_stay_without_an_answer(self):
    self.run_job(self.refused(503), {}, sent := [], later=[self.refused(503)] * 99)
    self.assertEqual((sent, len(self.waits)), ([], notifier.UNANSWERED_LOOKS - 1))
    # An older Möbius has no such list, and the job's sign-in runs out after hours.
    for looks in ([], [[self.review("in_review")]]):
      self.run_job(*(looks or [self.refused(404)]), {}, sent, later=[self.refused(401), [self.review("approved")]])
      self.assertEqual((self.later_news(sent), len(self.waits)), ([], len(looks)))

  def refused(self, code):
    return urllib.error.HTTPError("/api/community/publications", code, "refused", {}, None)

  def test_updates_are_checked_between_the_first_notice_and_the_wait(self):
    order, sent = [], []
    with mock.patch.object(notifier, "notify_updates", side_effect=lambda dry_run: order.append((len(sent), len(self.waits)))):
      self.run_job([self.review("in_review")], {}, sent, later=[[self.review("approved")]])
    self.assertEqual((order, len(sent), len(self.waits)), ([(1, 0)], 2, 1))
    with mock.patch.object(notifier, "notify_updates", side_effect=urllib.error.URLError("timed out")):
      self.run_job([self.review("in_review")], {}, sent := [], later=[[self.review("approved")]])
    self.assertEqual(self.later_news(sent), ["Pocket List 1.1.0 is now live"])

  def test_going_back_to_a_version_or_a_failed_notice_repeats_nothing(self):
    storage, sent = {}, []
    first, second = self.review("approved", "1.0.0"), self.review("rejected", "1.1.0")
    for reviews in ([first], [second], [first]):
      self.run_job(reviews, storage, sent)
    self.assertEqual(len(sent), 2)
    incomplete, new = {"status": "approved"}, [self.review("approved", v) for v in ("1.2.0", "1.3.0")]
    for unreachable in (["Pocket List 1.3.0 is now live"], []):
      self.run_job([incomplete, *new], storage, sent, unreachable=unreachable)
    self.assertEqual([push["title"] for push in sent[2:]], [
      "Pocket List 1.2.0 is now live", "Pocket List 1.3.0 is now live",
    ])

  def sent_from_repository(self, review, *app_rows, community_app_id="app_pocket"):
    """The one notice for a version sent from its repository, which has a row of its own."""
    row = {"local_app_id": "repo:example/pocket-list", "community_app_id": community_app_id, "updated_at": "2026-12-05T00:00:00+00:00", "review": review}
    notices = []
    for items in ([row, *app_rows], [*reversed(app_rows), row]):
      self.run_job({"items": items}, storage := {}, sent := [])
      self.assertEqual(storage["reviews"]["notified"], [f"{review['commit_sha']}:{review['status']}"])
      notices.append(sent)
    self.assertEqual(notices[0], notices[1], "whatever order the rows arrive in")
    [notice] = notices[0]
    return notice

  def app_row(self, local_app_id, day, community_app_id="app_pocket"):
    return {"local_app_id": local_app_id, "community_app_id": community_app_id, "updated_at": f"2026-12-0{day}T00:00:00+00:00", "review": None}

  def test_a_version_sent_from_its_repository_opens_the_page_of_its_app(self):
    page = "/shell/?app=39&intent=yours:12"
    notice = self.sent_from_repository(self.review("rejected"), self.app_row("app:12:pocket-list", 1))
    self.assertEqual((notice["tag"], notice["target"], notice["actions"][0]["target"]), ("review:app-12", page, page))
    # Several apps match: the most recently updated one, also when it reuses a number.
    notice = self.sent_from_repository(
      self.review("approved"), self.app_row("app:12:pocket-list", 4), self.app_row("app:9:pocket-list", 3), self.app_row("app:12:old-app", 1, "app_old"),
    )
    self.assertEqual(notice["target"], page)

  def test_a_version_sent_from_its_repository_without_an_app_opens_the_list(self):
    review = self.review("approved")
    reused_number = [self.app_row("app:12:pocket-list", 1), self.app_row("app:12:new-app", 2, "app_new")]
    for listing, rows in (("app_pocket", []), ("app_pocket", [self.app_row("app:12:other", 1, "app_other")]), ("app_pocket", reused_number),
                          (None, [self.app_row("app:12:other", 1, None)]), ("", [self.app_row("app:12:other", 1, "")])):
      notice = self.sent_from_repository(review, *rows, community_app_id=listing)
      self.assertEqual((notice["tag"], notice["target"]), (f"review:{review['commit_sha'][:40]}", "/shell/?app=39&intent=yours"))

  def test_the_newest_version_has_the_last_word_in_the_notification_two_rows_share(self):
    older, newer = self.review("rejected", "9.0.0"), self.review("in_review", "1.1.0")
    rows = [{**self.app_row("app:12:pocket-list", 1), "review": older},
            {"local_app_id": "repo:example/pocket-list", "community_app_id": "app_pocket", "updated_at": "2026-12-05T00:00:00+00:00", "review": newer}]
    for items in (rows, rows[::-1]):
      self.run_job({"items": items}, {}, sent := [])
      self.assertEqual([(push["tag"], push["title"]) for push in sent], [
        ("review:app-12", "Pocket List 9.0.0 was not approved"), ("review:app-12", "Pocket List 1.1.0 submitted for review"),
      ])

  def test_a_dry_run_sends_and_remembers_nothing(self):
    storage, sent = {}, []
    with mock.patch("builtins.print") as printed:
      self.run_job([self.review("approved")], storage, sent, "--dry-run")
    self.assertEqual((sent, storage), ([], {}))
    self.assertIn("Pocket List 1.1.0 is now live", printed.call_args_list[0].args[0])


class InviteNotifierTests(unittest.TestCase):
  """A new private-app invite pushes once; nothing else ever re-announces it."""

  def run_job(self, invites, storage, sent, *, argv=("notify-updates.py", "39"), invites_error=None):
    def request(method, path, body=None, socket_timeout=None):
      if path == "/api/private-invites":
        if invites_error:
          raise invites_error
        return {"invites": invites}
      if path == "/api/community/publications?limit=100":
        return {"items": []}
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
      raise AssertionError(f"unexpected {method} {path}")

    with mock.patch.object(notifier, "TOKEN", "scoped-token"), mock.patch.object(
      notifier, "check_installed_apps", return_value=(set(), []),
    ), mock.patch.object(
      notifier, "claim_library_updates", return_value=(None, {}),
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
      notifier, "check_installed_apps", return_value=(set(), []),
    ) as updates, mock.patch.object(
      notifier, "claim_library_updates", return_value=(None, {}),
    ), mock.patch.object(notifier, "request", side_effect=request), mock.patch.object(
      notifier.sys, "argv", ["notify-updates.py", "39"],
    ):
      self.assertEqual(notifier.main(), 0)

    self.assertEqual(storage, {})
    updates.assert_called_once()


if __name__ == "__main__":
  unittest.main()
