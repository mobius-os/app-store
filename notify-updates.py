#!/usr/bin/env python3
"""Notify once per distinct set of available App Store updates, once per new
private-app invite, and at each step while the Store reviews a version the owner
published. Each run also records what it found for the Library and sets the
Store's sidebar pill to the number of updates ready, the same count as the
Library's Updates tab.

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
import re
import sys
import textwrap
import time
import urllib.error
import urllib.parse
import urllib.request


API = os.environ.get("API_BASE_URL", "http://localhost:8000").rstrip("/")
TOKEN = os.environ.get("APP_TOKEN", "")
APP_ID = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith("-") else ""
# urlopen's timeout bounds socket inactivity, not total request duration. It
# allows progress to continue beyond this value and is independent of api.js's
# browser wall-clock deadline. A stalled probe is unknown and gets skipped.
UPDATE_CHECK_SOCKET_TIMEOUT_SECONDS = 120
# The Store checks its own update against its repository, like the open Store.
STORE_SELF_MANIFEST_URL = "https://raw.githubusercontent.com/mobius-os/app-store/main/mobius.json"


# Möbius's own apps, as the Library matches them against installed apps
# (domain.js officialItem): listed in the registry like every app, and updated
# from their main branch.
OFFICIAL_REPOSITORY = re.compile(r"^mobius-os/[A-Za-z0-9_.-]+$", re.I)
PREVIOUS_REPOSITORIES = {"social": ["hamzamerzic/app-social"]}


def listed_rows(payload) -> list[dict]:
  """The rows of a registry answer, whatever shape it came in."""
  found = payload.get("items") if isinstance(payload, dict) else payload
  return [row for row in found if isinstance(row, dict)] if isinstance(found, list) else []


def official_items():
  """Every official app's listing, or none when the registry can't be read:
  an install that tracks a branch is then checked against its own source."""
  try:
    rows = listed_rows(request("GET", "/api/community/apps?q=mobius-os&limit=100&offset=0"))
  except (OSError, ValueError):
    return []
  items = []
  for row in rows:
    repository = str(row.get("repository") or "")
    manifest = row.get("manifest") if isinstance(row.get("manifest"), dict) else {}
    if OFFICIAL_REPOSITORY.match(repository) and manifest.get("id"):
      items.append({
        "manifest_url": f"https://raw.githubusercontent.com/{repository}/main/mobius.json",
        "manifest": manifest,
        "previous_repositories": PREVIOUS_REPOSITORIES.get(manifest["id"], []),
      })
  return items


# Which installed app a registry listing is, by the same identities
# as the Library (domain.js findInstalled): the immutable package id, the exact
# installed source, the repository of a root manifest, then a declared rename
# (previous_id with its previous_manifest_url, or a previous repository). A
# direct install from an unrelated repository that only shares a manifest id
# is not that listing's app and keeps its own source.
GITHUB_RAW_ROOT_MANIFEST = re.compile(
  r"^https://raw\.githubusercontent\.com/([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)/[^/#]+(?:/mobius\.json)?(?:#.*)?$", re.I,
)
REPOSITORY_NAME = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")


def canonical_identity_key(url, manifest_id) -> str:
  if not url or not manifest_id:
    return ""
  base = str(url).split("#", 1)[0].split("?", 1)[0]
  base = re.sub(r"/[^/]+\.json$", "", base, flags=re.I).rstrip("/")
  return f"{base}#manifest-id={manifest_id}"


def repository_identity(url) -> str:
  match = GITHUB_RAW_ROOT_MANIFEST.match(str(url or "").strip())
  return match.group(1).lower() if match else ""


def installed_identities(app) -> list[str]:
  identities = [str(app["manifest_url"])] if app.get("manifest_url") else []
  for manifest in (app.get("source_manifest"), app.get("distribution_manifest")):
    manifest = manifest if isinstance(manifest, dict) else {}
    key = canonical_identity_key(manifest.get("url"), manifest.get("id"))
    if key:
      identities.append(key)
  return identities


def package_identity(value) -> str:
  manifest = value.get("manifest") if isinstance(value.get("manifest"), dict) else {}
  package_id = manifest.get("package_id") or value.get("package_id")
  return package_id if isinstance(package_id, str) else ""


def find_installed_package(apps, manifest_url, manifest_id, repository=""):
  canonical = canonical_identity_key(manifest_url, manifest_id)
  if not canonical:
    return None
  exact = next((app for app in apps if canonical in installed_identities(app)), None)
  if exact:
    return exact
  repository = str(repository or "")
  repo = repository.lower() if REPOSITORY_NAME.match(repository) else repository_identity(canonical)
  if not repo:
    return None
  return next((
    app for app in apps
    if any(repository_identity(identity) == repo for identity in installed_identities(app))
  ), None)


def find_installed(apps, item):
  manifest = item.get("manifest") if isinstance(item.get("manifest"), dict) else {}
  item_package = package_identity(item)
  if item_package:
    same_package = next((app for app in apps if package_identity(app) == item_package), None)
    if same_package:
      return same_package
  manifest_id = manifest.get("id") or item.get("id")
  found = find_installed_package(apps, item.get("manifest_url"), manifest_id, item.get("repository"))
  if found:
    return found
  if manifest.get("previous_id") and manifest.get("previous_manifest_url"):
    found = find_installed_package(apps, manifest["previous_manifest_url"], manifest["previous_id"])
    if found:
      return found
  for repository in item.get("previous_repositories") or []:
    if isinstance(repository, str) and REPOSITORY_NAME.match(repository):
      found = find_installed_package(
        apps, f"https://raw.githubusercontent.com/{repository}/main#manifest-id={manifest_id}",
        manifest_id, repository,
      )
      if found:
        return found
  return None


def official_candidate_urls(apps) -> dict[int, str]:
  """The update source of each installed app that is one of Möbius's own."""
  urls = {}
  for item in official_items():
    app = find_installed(apps, item)
    if app and int(app["id"]) not in urls:
      urls[int(app["id"])] = item["manifest_url"]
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


# Community installs pinned to one release (a 40-hex commit, or a Host
# `rev_…` revision) take their update from the registry listing's latest
# revision, exactly as the Library does (domain.js installedSourceIsPinned):
# re-reading the pinned source can never find a newer release. An install that
# tracks a branch keeps the platform's own fallback.
COMMUNITY_SOURCE_LISTING = re.compile(r"/v1/community/source/(app_[A-Za-z0-9_-]+)/[^/]+(?:/|$)")
PINNED_COMMUNITY_SOURCE = re.compile(r"/v1/community/source/app_[A-Za-z0-9_-]+/rev_[A-Za-z0-9_-]+(?:/|$)")
PINNED_GITHUB_RAW = re.compile(
  r"^https://raw\.githubusercontent\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/[0-9a-f]{40}(?:[/#?]|$)", re.I,
)
GITHUB_RAW_REPOSITORY = re.compile(r"^https://raw\.githubusercontent\.com/([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)/[^#?]", re.I)
COMMUNITY_LISTING_ID = re.compile(r"^app_[A-Za-z0-9_-]+$")


def installed_source_is_pinned(app) -> bool:
  source = str(app.get("manifest_url") or (app.get("source_manifest") or {}).get("url") or "").strip()
  return bool(PINNED_GITHUB_RAW.match(source)) or bool(
    PINNED_COMMUNITY_SOURCE.search(urllib.parse.urlsplit(source).path)
  )


def community_listing_ids(app, listings) -> list[str]:
  """The listings a pinned install may update from: the one its Host source
  names, then the one the Library resolved for it (by this device's install
  record, which the job can't read)."""
  ids = []
  for source in ((app.get("source_manifest") or {}).get("url"), app.get("manifest_url")):
    match = COMMUNITY_SOURCE_LISTING.search(urllib.parse.urlsplit(str(source or "")).path)
    if match:
      ids.append(match.group(1))
      break
  recorded = listings.get(str(app.get("id")))
  if recorded and recorded not in ids:
    ids.append(recorded)
  return ids


def installed_github_repository(app) -> str:
  for source in ((app.get("source_manifest") or {}).get("url"), app.get("manifest_url")):
    match = GITHUB_RAW_REPOSITORY.match(str(source or "").strip())
    if match:
      return match.group(1).lower()
  return ""


def community_item(row):
  """A registry listing as the Library reads it, or None without a release."""
  latest = row.get("latest_revision") if isinstance(row, dict) else None
  if not isinstance(latest, dict) or not latest.get("manifest_url") or not latest.get("raw_base"):
    return None
  return {
    "id": str(row.get("id") or row.get("app_id") or ""),
    "manifest_url": str(latest["manifest_url"]),
    "manifest": row.get("manifest") if isinstance(row.get("manifest"), dict) else {},
    "repository": row.get("repository") if isinstance(row.get("repository"), str) else "",
  }


def community_candidate_url(app, listings, rows) -> str:
  """The latest revision of a pinned install's listing, or "" for none. The
  listing is the one named by its source or the Library, otherwise the
  registry listing from the install's own repository that is this exact app
  (domain.js resolveInstalledCommunityListings). A lookup that fails raises:
  the latest release is then unknown, not absent."""
  if not installed_source_is_pinned(app):
    return ""
  for listing_id in community_listing_ids(app, listings):
    try:
      item = community_item(request("GET", f"/api/community/apps/{urllib.parse.quote(listing_id)}"))
    except urllib.error.HTTPError as error:
      if error.code == 404:
        continue
      raise
    if item:
      return item["manifest_url"]
  repository = installed_github_repository(app)
  manifest_id = str((app.get("source_manifest") or {}).get("id") or "")
  if not repository or not manifest_id:
    return ""
  query = urllib.parse.urlencode({"q": manifest_id, "limit": "50", "offset": "0"})
  for item in filter(None, map(community_item, listed_rows(request("GET", f"/api/community/apps?{query}")))):
    item_repository = item["repository"].lower() if REPOSITORY_NAME.match(item["repository"]) else (
      repository_identity(canonical_identity_key(item["manifest_url"], item["manifest"].get("id") or item["id"]))
    )
    same_app = find_installed(rows, item)
    if item_repository == repository and same_app and int(same_app["id"]) == int(app["id"]):
      return item["manifest_url"]
  return ""


def confirms_without_release(check) -> bool:
  """Whether a check made without knowing the app's latest release still
  answers. The platform reads a pending update's receipt, and learns that a
  sharer took access away, without that release; but the pinned source it falls
  back to can only match the install, which never means the app is current.
  library-updates.js keeps the same rule."""
  return isinstance(check, dict) and (
    check.get("update_available") is True or check.get("source_access") == "removed"
  )


def check_installed_apps(listings=None):
  """Every installed app's update check, the Store's own included.

  Answers ``(present, checked)``: ``present`` is the ids of the installed apps
  the Library lists (source-backed) and the Store; ``checked`` has one entry
  {id, name, store, check} per app with a source, where ``check`` is None when
  the probe failed or stalled, or couldn't tell without the latest release.
  """
  listings = listings or {}
  apps = request("GET", "/api/apps/") or []
  # The Library's own rows: every installed app with a source but the Store.
  rows = [app for app in apps if app.get("source_manifest") and int(app.get("id") or 0) != int(APP_ID)]
  official_urls = official_candidate_urls(rows)
  candidates = [app for app in apps if app.get("manifest_url")]

  def probe(app):
    is_store = int(app.get("id") or 0) == int(APP_ID)
    entry = {
      "id": int(app["id"]),
      "name": str(app.get("name") or app.get("slug") or "App"),
      "store": is_store,
      "check": None,
    }
    release_known = True
    try:
      candidate_url = (
        STORE_SELF_MANIFEST_URL if is_store
        else official_urls.get(int(app["id"])) or community_candidate_url(app, listings, rows)
      )
    except (OSError, ValueError):
      candidate_url, release_known = "", False
    try:
      query = (
        "?" + urllib.parse.urlencode({"manifest_url": candidate_url})
        if candidate_url else ""
      )
      check = request(
        "GET", f"/api/apps/{int(app['id'])}/update-check{query}",
        socket_timeout=UPDATE_CHECK_SOCKET_TIMEOUT_SECONDS,
      ) or {}
    except (OSError, ValueError, urllib.error.HTTPError):
      return entry
    if release_known or confirms_without_release(check):
      entry["check"] = check if isinstance(check, dict) else None
    return entry

  with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
    checked = list(pool.map(probe, candidates))
  present = {int(app["id"]) for app in apps if app.get("source_manifest") and app.get("id")} | {int(APP_ID)}
  return present, sorted(checked, key=lambda item: item["id"])


def available_updates(checked):
  """The other apps with an update to announce; the Store's own update shows
  inside the Store."""
  return [
    {
      "id": item["id"],
      "name": item["name"],
      "revision": str(
        item["check"].get("candidate_source_digest") or item["check"].get("upstream_version") or "available"
      ),
    }
    for item in checked
    if item["check"] and item["check"].get("update_available") is True and not item["store"]
  ]


# What the Library knows about updates, shared with the open Store
# (library-updates.js keeps the same rules) so both report one sidebar count.
# Each app keeps its last confirmed place, stamped with the generation its
# writer claimed before checking; a write from an older claim never replaces a
# newer place, so a slow check can't restore a count an update already cleared.
# The installed list a run read after its claim is kept the same way, so an
# older round can't bring back an app a newer list no longer has. Every write
# bumps the generation, and the badge carries it as its revision, so the
# platform keeps the report of the latest write. The Library also records the
# community listing each pinned install updates from (None for none).
LIBRARY_UPDATES_STATE = "store/library-updates.json"
LIBRARY_UPDATE_PLACES = ("ready", "waiting", "none")
LIBRARY_UPDATES_WRITE_ATTEMPTS = 4


def library_updates_path() -> str:
  return f"/api/storage/apps/{APP_ID}/{LIBRARY_UPDATES_STATE}"


def clean_library_updates(value):
  value = value if isinstance(value, dict) else {}
  generation = value.get("generation")
  apps = {}
  for app_id, entry in (value.get("apps") if isinstance(value.get("apps"), dict) else {}).items():
    if (
      isinstance(entry, dict) and entry.get("place") in LIBRARY_UPDATE_PLACES
      and isinstance(entry.get("generation"), int) and str(app_id).isdigit()
    ):
      apps[str(app_id)] = {"place": entry["place"], "generation": entry["generation"]}
  listings = {}
  for app_id, entry in (value.get("listings") if isinstance(value.get("listings"), dict) else {}).items():
    if not isinstance(entry, dict):
      continue
    listing = entry.get("listing")
    if (
      str(app_id).isdigit() and isinstance(entry.get("generation"), int)
      and (listing is None or (isinstance(listing, str) and COMMUNITY_LISTING_ID.match(listing)))
    ):
      listings[str(app_id)] = {"listing": listing, "generation": entry["generation"]}
  members = value.get("membership") if isinstance(value.get("membership"), dict) else {}
  membership = (
    {"generation": members["generation"], "ids": [str(app_id) for app_id in members["ids"] if str(app_id).isdigit()]}
    if isinstance(members.get("generation"), int) and isinstance(members.get("ids"), list) else None
  )
  return {
    "generation": generation if isinstance(generation, int) and generation >= 0 else 0,
    "apps": apps,
    "listings": listings,
    "membership": membership,
  }


def library_update_place(check, prior):
  """Where the Library's tabs put an app by its update check: "ready" counts
  in Updates, "waiting" (local changes to reconcile) sits in Needs you, and
  "none" is neither. None means the check gave no answer, so its last
  confirmed place stands. Git that can't classify a receipt keeps a known
  conflict, as the Library does."""
  if not isinstance(check, dict):
    return None
  available = check.get("update_available")
  # The sharer took the private source away: the Library stops offering it.
  if available is False or check.get("source_access") == "removed":
    return "none"
  if available is not True:
    # A candidate the platform refuses is a definitive answer: nothing to apply.
    return "none" if check.get("candidate_rejected") else None
  pending = check.get("pending_update_state")
  if pending == "needs_resolution" or (pending == "unknown" and prior == "waiting"):
    return "waiting"
  return "ready"


def merge_library_updates(state, generation, checks, present=None):
  """Fold one round of checks, claimed at ``generation``, into ``state``.

  ``checks`` maps app ids to update checks (None for no answer). ``present``,
  when the round read the installed list after its claim, holds every app id
  still listed; any other app has definitively left the Library.
  """
  apps = dict(state["apps"])

  def place(app_id, value):
    prior = apps.get(app_id)
    if value is not None and (prior is None or prior["generation"] <= generation):
      apps[app_id] = {"place": value, "generation": generation}

  membership = state["membership"]
  if present is not None and (membership is None or membership["generation"] <= generation):
    membership = {"generation": generation, "ids": sorted({str(app_id) for app_id in present})}
  # A round older than the latest installed list only speaks for apps on it.
  members = set(membership["ids"]) if membership else set()

  def admitted(app_id):
    return membership is None or membership["generation"] < generation or app_id in members

  for app_id, check in checks.items():
    app_id = str(app_id)
    if admitted(app_id):
      place(app_id, library_update_place(check, (apps.get(app_id) or {}).get("place")))
  listings = dict(state["listings"])
  if membership is not state["membership"]:
    for app_id in list(apps):
      if app_id not in members:
        place(app_id, "none")
    listings = {
      app_id: entry for app_id, entry in listings.items()
      if app_id in members or entry["generation"] > generation
    }
  return {"generation": state["generation"] + 1, "apps": apps, "listings": listings, "membership": membership}


def ready_update_count(state) -> int:
  return sum(1 for entry in state["apps"].values() if entry["place"] == "ready")


def storage_versioned(method, path, body=None, version=None):
  """A storage read with its version, or a write checked against one (a
  412 means another writer got there first)."""
  headers = {"Authorization": f"Bearer {TOKEN}"}
  data = None
  if method == "PUT":
    data = json.dumps(body, separators=(",", ":")).encode()
    headers["Content-Type"] = "application/json"
    headers.update({"If-Match": version} if version else {"If-None-Match": "*"})
  req = urllib.request.Request(API + path, data=data, headers=headers, method=method)
  try:
    with urllib.request.urlopen(req, timeout=12) as response:
      raw = response.read()
      return (json.loads(raw) if raw else None), response.headers.get("ETag")
  except urllib.error.HTTPError as error:
    if method == "GET" and error.code == 404:
      return None, None
    raise


def edit_library_updates(edit):
  """Apply ``edit`` to a fresh read and write it back unless another writer
  changed the record meanwhile; then read and apply again. Answers the
  written state, or None when it couldn't be written."""
  path = library_updates_path()
  for _ in range(LIBRARY_UPDATES_WRITE_ATTEMPTS):
    value, version = storage_versioned("GET", path)
    state = edit(clean_library_updates(value))
    try:
      storage_versioned("PUT", path, state, version)
    except urllib.error.HTTPError as error:
      if error.code == 412:
        continue
      raise
    return state
  return None


def report_library_updates(generation, present, checked, dry_run: bool) -> None:
  """Record this run's checks and show the Library's update count as the
  Store's sidebar pill (0 clears it). A Möbius without badges answers 404;
  that's fine."""
  checks = {item["id"]: item["check"] for item in checked}
  if dry_run:
    current = clean_library_updates(storage_versioned("GET", library_updates_path())[0])
    state = merge_library_updates(current, generation, checks, present)
    print(json.dumps({"badge": ready_update_count(state)}))
    return
  state = edit_library_updates(lambda current: merge_library_updates(current, generation, checks, present))
  stored = publish_badge(state) if state else None
  # A newer report landed first, or the record came back from a backup behind
  # the badge: report the latest record once, past both.
  if isinstance(stored, dict) and stored.get("applied") is False and isinstance(stored.get("revision"), int):
    state = edit_library_updates(lambda current: {
      **current, "generation": max(current["generation"], stored["revision"]) + 1,
    })
    if state:
      publish_badge(state)


def publish_badge(state):
  return request("PUT", f"/api/apps/{APP_ID}/badge", {
    "count": ready_update_count(state), "revision": state["generation"],
    "kind": "updates",
  })


def claim_library_updates(dry_run: bool):
  """Claim a generation before any check is read, and read the listings the
  Library resolved. A dry run claims nothing."""
  if dry_run:
    state = clean_library_updates(storage_versioned("GET", library_updates_path())[0])
    return state["generation"] + 1, recorded_listings(state)
  state = edit_library_updates(lambda current: {**current, "generation": current["generation"] + 1})
  return (state["generation"], recorded_listings(state)) if state else (None, {})


def recorded_listings(state):
  return {app_id: entry["listing"] for app_id, entry in state["listings"].items() if entry["listing"]}


INVITE_STATE = "invite-notifications.json"
REVIEW_STATE = "review-notifications.json"
REVIEW_STEPS = ["Submitted", "In review", "Live"]
# While a review is running: often for eight minutes, when most are decided, and
# an hour in all. A few minutes while nothing answers.
QUICK_LOOKS, REVIEW_LOOKS, UNANSWERED_LOOKS = 32, 67, 3
QUICK_LOOK_SECONDS, REVIEW_LOOK_SECONDS = 15, 90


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
    body = "Open Library › Shared to accept or decline."
  else:
    title = f"{len(fresh)} apps were shared with you"
    body = f"{who} shared {first['name']} and {len(fresh) - 1} more. Open Library › Shared to accept or decline."
  return {
    "title": title,
    "body": body,
    "source_id": str(APP_ID),
    "target": target,
    "actions": [{"action": "open_invites", "title": "See invites", "target": target}],
  }


def already_notified(state_path):
  """The ids announced before, or None when that can't be read."""
  try:
    state = request("GET", state_path) or {}
  except urllib.error.HTTPError as error:
    return set() if error.code == 404 else None
  except (OSError, ValueError):
    return None
  remembered = state.get("notified") if isinstance(state, dict) else None
  return {str(item) for item in remembered} if isinstance(remembered, list) else set()


def local_app_number(item):
  """The number of the installed app a publication row belongs to, or None."""
  app = re.match(r"app:(\d+)(?::|$)", str(item.get("local_app_id") or ""))
  return app[1] if app else None


def listing_app_numbers(items):
  """The app number of each listing, from rows sorted oldest first. The newest
  row wins, both for a listing with several apps and for a reused number."""
  listings = {}
  for item in items:
    number = local_app_number(item)
    if number:
      listings.pop(number, None)  # so that the newest row also comes last
      listings[number] = item.get("community_app_id")
  return {listing: number for number, listing in listings.items() if listing}


def notify_reviews(dry_run: bool, announced: set[str], waiting: set[str]) -> None:
  """One notification per version of the owner's apps that follows its review:
  submitted, being reviewed, decided. Each step replaces the one before it.
  `waiting` becomes the versions without a result, also when a notice fails."""
  payload = request("GET", "/api/community/publications?limit=100") or {}
  if payload.get("registry_unavailable"):
    raise OSError("only this device's own list answered")
  # Oldest first: rows of one app share a notification, and the last one stays.
  items = sorted(payload.get("items") or [], key=lambda item: item.get("updated_at") or item.get("created_at") or "")
  app_numbers = listing_app_numbers(items)
  news = {}
  waiting.clear()
  for item in items:
    review = item.get("review") or {}
    if not {"status", "commit_sha", "name", "version", "note"} <= review.keys():
      continue
    stage = review["status"]
    if stage == "in_review":
      waiting.add(review["commit_sha"])
      stage = "started" if review.get("started_at") else "submitted"
    if stage in ("submitted", "started", "approved", "rejected"):
      news[f"{review['commit_sha']}:{stage}"] = (stage, review, local_app_number(item) or app_numbers.get(item.get("community_app_id")))
  state_path = f"/api/storage/apps/{APP_ID}/store/{REVIEW_STATE}"
  notified = already_notified(state_path) if news else set()
  if notified is None:
    raise OSError("the versions announced before can't be read")
  for key in [key for key in news if key not in notified]:
    stage, review, app_number = news[key]
    version = f"{review['name']} {review['version']}"
    title, body, step = {
      # A push has no bar of its own, so the text names the step too.
      "submitted": (f"{version} submitted for review", "Step 1 of 3: in the review queue. You’ll be notified when the review starts.", 1),
      "started": (f"{version} is in review", "Step 2 of 3: under review. You’ll be notified when a decision is made.", 2),
      "approved": (f"{version} is now live", "Your app was approved and is available in the App Store.", 0),
      "rejected": (f"{version} was not approved", textwrap.shorten(review["note"] or "", 300, placeholder="…"), 0),
    }[stage]
    # By app: a version replaced before its result has none, so the next one
    # takes over its notification.
    tag = f"app-{app_number}" if app_number else review["commit_sha"][:40]
    # The app's own page, which follows the review and holds the whole reason.
    target = f"/shell/?app={APP_ID}&intent=yours{f':{app_number}' if app_number else ''}"
    payload = {
      "title": title,
      "body": body,
      "tag": f"review:{tag}",
      "source_id": str(APP_ID),
      "target": target,
    }
    if step:
      payload["progress"] = {"steps": REVIEW_STEPS, "current": step}
    if stage == "rejected":
      payload["actions"] = [{"action": "open_reason", "title": "See the reason", "target": target}]
    if dry_run:
      print(json.dumps(payload, indent=2))
      continue
    if key not in announced:
      request("POST", "/api/notifications/send", payload)
      announced.add(key)
    notified.add(key)
    request("PUT", state_path, {"notified": sorted(notified)})


def follow_reviews(dry_run: bool, announced: set[str]) -> None:
  """Announce decisions, and stay while a review is running.

  The Store also starts this job when it publishes a version, and most reviews
  take minutes. It stays for an hour after the last version came in; the next
  run announces a later decision.
  """
  waiting: set[str] = set()
  looks = 0
  while True:
    before = set(waiting)
    try:
      notify_reviews(dry_run, announced, waiting)
      if not waiting:
        return
    except urllib.error.HTTPError as error:
      # An older Möbius, or the job's sign-in ran out. Too many requests passes.
      if error.code < 500 and error.code != 429:
        return
    except (OSError, ValueError, KeyError):
      pass  # a look that failed says nothing about the review
    looks = 0 if waiting - before else looks + 1
    if dry_run or looks >= (REVIEW_LOOKS if waiting else UNANSWERED_LOOKS):
      return
    time.sleep(QUICK_LOOK_SECONDS if waiting and looks < QUICK_LOOKS else REVIEW_LOOK_SECONDS)


def notify_invites(dry_run: bool) -> None:
  """One push for invites not announced before; each invite id notifies once."""
  pending = pending_invites()
  if pending is None:
    return
  state_path = f"/api/storage/apps/{APP_ID}/store/{INVITE_STATE}"
  notified = already_notified(state_path)
  if notified is None:
    return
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


def notify_updates(dry_run: bool) -> None:
  """Check every installed app, and one push for each new set of updates."""
  try:
    generation, listings = claim_library_updates(dry_run)
  except (OSError, ValueError, urllib.error.HTTPError):
    generation, listings = None, {}
  try:
    present, checked = check_installed_apps(listings)
  except (OSError, ValueError, urllib.error.HTTPError):
    return
  if generation is not None:
    try:
      report_library_updates(generation, present, checked, dry_run)
    except (OSError, ValueError, urllib.error.HTTPError):
      pass
  updates = available_updates(checked)
  if not updates:
    return
  signature = hashlib.sha256(json.dumps(updates, sort_keys=True).encode()).hexdigest()
  state_path = f"/api/storage/apps/{APP_ID}/store/update-notification.json"
  try:
    previous = request("GET", state_path) or {}
  except urllib.error.HTTPError as error:
    previous = {} if error.code == 404 else None
  if previous is None or previous.get("signature") == signature:
    return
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
  if dry_run:
    print(json.dumps(payload, indent=2))
    return
  request("POST", "/api/notifications/send", payload)
  request("PUT", state_path, {"signature": signature, "updates": updates})


def main() -> int:
  global APP_ID
  parser = argparse.ArgumentParser()
  parser.add_argument("app_id", nargs="?", default=APP_ID)
  parser.add_argument("--dry-run", action="store_true")
  args = parser.parse_args()
  APP_ID = str(args.app_id or APP_ID)
  if not TOKEN or not APP_ID:
    return 0
  announced: set[str] = set()
  steps = [
    lambda: notify_invites(args.dry_run),
    lambda: notify_updates(args.dry_run),
    lambda: follow_reviews(args.dry_run, announced),
  ]
  if not args.dry_run:
    # A version just published is announced before the slower update checks.
    steps.insert(0, lambda: notify_reviews(False, announced, set()))
  for step in steps:
    try:
      step()
    except (OSError, ValueError, KeyError, urllib.error.HTTPError):
      pass
  return 0


if __name__ == "__main__":
  raise SystemExit(main())
