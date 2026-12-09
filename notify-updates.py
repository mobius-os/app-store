#!/usr/bin/env python3
"""Notify once per distinct set of available App Store updates, and once per
new private-app invite. Each run also sets the Store's sidebar pill to the
number of updates ready, the same count as the Library's Updates tab.

The supervised runner supplies APP_TOKEN and the Store's numeric app id. The
job never guesses from version labels: it uses each app's git-native
update-check result and stores only the last notified signature in Store-owned
storage. Invites come from the platform's /api/private-invites; the ids already
announced are remembered so each invite notifies once. A Möbius without that
route simply sends no invite push. ``--dry-run`` prints the would-be payloads
and badge and never sends a push or writes state.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import hashlib
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path


API = os.environ.get("API_BASE_URL", "http://localhost:8000").rstrip("/")
TOKEN = os.environ.get("APP_TOKEN", "")
APP_ID = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith("-") else ""
# urlopen's timeout bounds socket inactivity, not total request duration. It
# allows progress to continue beyond this value and is independent of api.js's
# browser wall-clock deadline. A stalled probe is unknown and gets skipped.
UPDATE_CHECK_SOCKET_TIMEOUT_SECONDS = 120
# The Store checks its own update against its repository, like the open Store.
STORE_SELF_MANIFEST_URL = "https://raw.githubusercontent.com/mobius-os/app-store/main/mobius.json"


def catalog_manifest_urls():
  try:
    payload = json.loads((Path(__file__).with_name("catalog.json")).read_text())
  except (OSError, ValueError):
    return {}
  try:
    snapshot_source = (Path(__file__).with_name("manifest-snapshots.js")).read_text()
    marker = "export const MANIFEST_SNAPSHOTS = "
    _, separator, snapshot_json = snapshot_source.partition(marker)
    snapshots = json.loads(snapshot_json) if separator else {}
  except (OSError, ValueError):
    snapshots = {}
  items = payload.get("apps", []) if isinstance(payload, dict) else []
  urls = {}
  for item in items:
    catalog_id = str(item.get("id") or "")
    candidate_url = str(item.get("manifest_url") or "")
    manifest = snapshots.get(catalog_id, {})
    if not catalog_id or not candidate_url or not isinstance(manifest, dict):
      continue
    for identity in (
      catalog_id,
      manifest.get("id"),
      manifest.get("previous_id"),
      manifest.get("package_id"),
    ):
      if identity:
        urls.setdefault(str(identity), candidate_url)
  return urls


def request(method: str, path: str, body=None, socket_timeout: float = 12):
  headers = {"Authorization": f"Bearer {TOKEN}"}
  data = None
  if body is not None:
    data = json.dumps(body, separators=(",", ":")).encode()
    headers["Content-Type"] = "application/json"
  req = urllib.request.Request(API + path, data=data, headers=headers, method=method)
  with urllib.request.urlopen(req, timeout=socket_timeout) as response:
    raw = response.read()
    return json.loads(raw) if raw else None


def available_updates():
  """Every installed app with an update ready, the Store itself included.

  Each entry is {id, name, revision, store, conflict}: ``store`` marks the
  Store's own update and ``conflict`` one that waits on local changes. A probe
  that fails or stalls is unknown and left out.
  """
  apps = request("GET", "/api/apps/") or []
  catalog_urls = catalog_manifest_urls()
  candidates = [app for app in apps if app.get("manifest_url")]

  def probe(app):
    try:
      is_store = int(app.get("id") or 0) == int(APP_ID)
      manifest_id = str((app.get("source_manifest") or {}).get("id") or "")
      candidate_url = STORE_SELF_MANIFEST_URL if is_store else catalog_urls.get(manifest_id, "")
      query = (
        "?" + urllib.parse.urlencode({"manifest_url": candidate_url})
        if candidate_url else ""
      )
      check = request(
        "GET", f"/api/apps/{int(app['id'])}/update-check{query}",
        socket_timeout=UPDATE_CHECK_SOCKET_TIMEOUT_SECONDS,
      ) or {}
    except (OSError, ValueError, urllib.error.HTTPError):
      return None
    if check.get("update_available") is True:
      return {
        "id": int(app["id"]),
        "name": str(app.get("name") or app.get("slug") or "App"),
        "revision": str(check.get("candidate_source_digest") or check.get("upstream_version") or "available"),
        "store": is_store,
        "conflict": check.get("pending_update_state") == "needs_resolution",
      }
    return None

  with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
    updates = [item for item in pool.map(probe, candidates) if item]
  return sorted(updates, key=lambda item: item["id"])


def badge_count(updates) -> int:
  """What the Library's Updates tab counts: ready updates, the Store's own
  included; one that waits on local changes sits in Needs you instead."""
  return sum(1 for item in updates if not item.get("conflict"))


def report_badge(count: int, dry_run: bool) -> None:
  """Show the count as the Store's sidebar pill (0 clears it). The open Store
  reports the same count; the latest report wins. A Möbius without badges
  answers 404; that's fine."""
  if dry_run:
    print(json.dumps({"badge": count}))
    return
  try:
    request("PUT", f"/api/apps/{APP_ID}/badge", {"count": count})
  except (OSError, ValueError, urllib.error.HTTPError):
    pass


INVITE_STATE = "invite-notifications.json"


def pending_invites():
  """Invites the owner can still accept, or None when they can't be read
  (no such route on this Möbius, no private GitHub access, or offline)."""
  try:
    payload = request("GET", "/api/private-invites") or {}
  except (OSError, ValueError, urllib.error.HTTPError):
    return None
  invites = payload.get("invites") if isinstance(payload, dict) else None
  if not isinstance(invites, list):
    return None
  pending = []
  for invite in invites:
    if not isinstance(invite, dict) or invite.get("expired") is True:
      continue
    invite_id = str(invite.get("id") or "")
    if not invite_id:
      continue
    sender = invite.get("from") if isinstance(invite.get("from"), dict) else {}
    repository = str(invite.get("repository") or "")
    pending.append({
      "id": invite_id,
      "login": str(sender.get("login") or ""),
      "name": str(invite.get("app_name") or repository.rsplit("/", 1)[-1] or "an app"),
    })
  return pending


def invite_payload(fresh):
  target = f"/shell/?app={APP_ID}&intent=invites"
  first = fresh[0]
  who = f"@{first['login']}" if first["login"] else "Someone"
  if len(fresh) == 1:
    title = f"{who} shared {first['name']} with you"
    body = "Open Library › Invites to accept or decline."
  else:
    title = f"{len(fresh)} apps were shared with you"
    body = f"{who} shared {first['name']} and {len(fresh) - 1} more. Open Library › Invites to accept or decline."
  return {
    "title": title,
    "body": body,
    "source_id": str(APP_ID),
    "target": target,
    "actions": [{"action": "open_invites", "title": "See invites", "target": target}],
  }


def notify_invites(dry_run: bool) -> None:
  """One push for invites not announced before; each invite id notifies once."""
  pending = pending_invites()
  if pending is None:
    return
  state_path = f"/api/storage/apps/{APP_ID}/store/{INVITE_STATE}"
  try:
    state = request("GET", state_path) or {}
  except urllib.error.HTTPError as error:
    if error.code != 404:
      return
    state = {}
  except (OSError, ValueError):
    return
  remembered = state.get("notified") if isinstance(state, dict) else None
  notified = {str(item) for item in remembered} if isinstance(remembered, list) else set()
  fresh = [invite for invite in pending if invite["id"] not in notified]
  if not fresh:
    return
  payload = invite_payload(fresh)
  if dry_run:
    print(json.dumps(payload, indent=2))
    return
  request("POST", "/api/notifications/send", payload)
  # Only invites still pending are kept, so the record stays as small as the
  # invite list. A fresh invitation after a decline or expiry has a new id.
  request("PUT", state_path, {"notified": sorted(invite["id"] for invite in pending)})


def main() -> int:
  global APP_ID
  parser = argparse.ArgumentParser()
  parser.add_argument("app_id", nargs="?", default=APP_ID)
  parser.add_argument("--dry-run", action="store_true")
  args = parser.parse_args()
  APP_ID = str(args.app_id or APP_ID)
  if not TOKEN or not APP_ID:
    return 0
  try:
    notify_invites(args.dry_run)
  except (OSError, ValueError, urllib.error.HTTPError):
    pass
  try:
    found = available_updates()
  except (OSError, ValueError, urllib.error.HTTPError):
    return 0
  report_badge(badge_count(found), args.dry_run)
  # The push covers other apps; the Store's own update shows inside the Store.
  updates = [
    {"id": item["id"], "name": item["name"], "revision": item["revision"]}
    for item in found if not item.get("store")
  ]
  if not updates:
    return 0
  signature = hashlib.sha256(json.dumps(updates, sort_keys=True).encode()).hexdigest()
  state_path = f"/api/storage/apps/{APP_ID}/store/update-notification.json"
  try:
    previous = request("GET", state_path) or {}
  except urllib.error.HTTPError as error:
    previous = {} if error.code == 404 else None
  if previous is None or previous.get("signature") == signature:
    return 0
  count = len(updates)
  names = ", ".join(item["name"] for item in updates[:3])
  if count > 3:
    names += f" and {count - 3} more"
  payload = {
    "title": f"{count} app {'update' if count == 1 else 'updates'} available",
    "body": f"Safe updates can be applied together: {names}",
    "source_id": str(APP_ID),
    "target": f"/shell/?app={APP_ID}&intent=updates",
    "actions": [
      {
        "action": "update_all",
        "title": "Update all",
        "target": f"/shell/?app={APP_ID}&intent=updates",
      },
      {
        "action": "open_store",
        "title": "Open App Store",
        "target": f"/shell/?app={APP_ID}&intent=updates",
      },
    ],
  }
  if args.dry_run:
    print(json.dumps(payload, indent=2))
    return 0
  request("POST", "/api/notifications/send", payload)
  request("PUT", state_path, {"signature": signature, "updates": updates})
  return 0


if __name__ == "__main__":
  raise SystemExit(main())
