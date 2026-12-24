# App Store

The in-Möbius browser for discovering, installing, and updating
Möbius mini-apps. Lives at `github.com/mobius-os/app-store`.

## What it is

A Möbius mini-app whose job is to install other Möbius mini-apps.
It pulls a curated catalog from the `mobius-os` organization and
can also install any public manifest URL — paste the URL, preview
the manifest, confirm permissions, install.

The store is meta: it's an app whose `Install` button hits the
atomic `POST /api/apps/install` endpoint with a manifest URL or
manifest preview. The backend fetches the entry file, compiles it,
seeds storage, uploads the icon, writes the editable source tree,
and registers any cron schedule as one transaction.

## Reviewed updates run on the server

**Update** on one app checks its candidate (read-only) and applies it on the
spot, in its own row or on its app page. It asks first only when the release
wants more access, or when the publisher started its code over. **Update all**
opens the update page in Library › Updates: it checks every candidate, asks
about each app that wants more access, and applies nothing until the owner
confirms there. The Store's own update is one of those apps and goes last,
because installing it reloads the Store. It runs only on the **Updates** list
with no app page or dialog open; anywhere else it waits for the owner to come
back. It also waits for results that need attention (a failure or a warning)
to close, and for an approval whose outcome is still unknown. If the updates
were refused and nothing ran, the Store is left alone and offered again. The
Store runs its own update, so closing the Store before that turn leaves the
update listed in Library. Each request names exact app ids, Git
commits, source digests and access digests, and goes to the platform's
update-batch owner (`POST /api/apps/update-batches`, Möbius with
mobius-os/mobius#1843). The page follows per-app progress over the batch's
event stream; leaving it or the Store never cancels the work. A lost answer
resends the same batch id, so it attaches to the batch rather than approving a
second one.

On a Möbius without the batch routes (its batch list answers with a generic
404/405, or the 422 an older app route gives), the Store falls back to the
per-app reviewed update it used before: the same `/api/apps/install` request
with the reviewed digests, one app at a time.

An update the owner's own changes block keeps the current app live, and Möbius
starts fitting it around those changes in a background chat. This only follows
an update the owner asked for; reopening an older batch never starts work.
**See chat** opens that chat beside the Store, and when it has a question the
Store says so first, with **Answer** (from the update check's `resolver`; on a
Möbius that does not send it, the Store says only that the update is being
fixed). A failure the platform marks `retryable` offers **Try again** (a fresh
check, then a new confirmation); a permanent one offers to let Möbius fix it.

## Private sharing

An owner can share one of their own unpublished apps with chosen people
instead of publishing it. Library › Published lists apps that are not in the
Store; each app's page has **Share privately**, a sheet where the owner
invites GitHub usernames, sees who joined or is still invited, sends an update
when the app changed, and stops sharing. Möbius keeps the app in a private
GitHub repository on the owner's account and invites each person as a
collaborator (platform routes `/api/private-shares`). GitHub gives
collaborators on a personal repository write access and refuses read-only, so
the sheet says so; the next **Send update** replaces anything they pushed.

People who were invited see **Library › Shared**, next to what they shared.
**Accept** answers the GitHub invitation, then the Store shows its usual
access list and installs through the ordinary `/api/apps/install` path with
the manifest URL the platform returns. **Not now — leave this app** gives the
access back. An accepted app that is not installed yet stays in Shared with
**Get** and **Leave**; the platform lists these (`/api/private-invites/received`),
including apps accepted from GitHub's own email, so the Store keeps no copy.
Expired invites stay visible with **Dismiss**. Shared counts what is still
waiting, and the daily notifier sends one push per new invite
(`invite-notifications.json` remembers which were announced). Installed shared
apps read "Shared by @login" in Library and on their app page; if the sharer
removes someone, the app page says it keeps working without updates. Shared
apps never appear in Discover, Apps, Games or Search (platform routes
`/api/private-invites`).

On a Möbius without these routes (a generic 404/405), Shared and Share
privately are not shown at all and every other flow is unchanged. Any other
failed read (GitHub needs reconnecting, is rate-limiting, or did not answer)
keeps Shared with "Couldn't load invites" and **Try again**, plus a link to
Settings › GitHub when reconnecting would help, and keeps the last known
shared apps so they never reappear in Discover. All calls
and response shapes live in the private-sharing block of `api.js`.

## How it's installed

The first time a Möbius container boots, the entrypoint script
clones `github.com/mobius-os/app-store` and installs it via the
standard manifest install path — same code path users will trigger
from inside the store later. After that bootstrap, the store can
update itself + install any number of community apps.

See Möbius ticket 061 for the bootstrap details.

## The curated catalog

The default catalog is a hardcoded list of `mobius-os/app-*` repos in
`constants.js`. Browse renders immediately from generated manifest snapshots,
then refreshes the live discovery index and each app manifest in the
background. The remote `catalog.json` never embeds version-coupled manifests,
so publishing an app release does not require an App Store catalog change.
Install and update actions always send the live `manifest_url` to the backend,
so a snapshot is never treated as install authority.

Browse cards use the catalog's concise discovery summary when available and
fall back to the manifest description. Summaries are capped at 52 characters
on a word boundary; the complete manifest description remains in app details.
The categories, and the category of every community app, come from the Store's
server with each page of apps. `STORE_CATEGORIES` in `constants.js` is only the
copy shown before the first page arrives; `catalog.json` places official apps.
Catalog entries can declare a curated `collection`: **Everyday**, **Create**,
**Explore & learn**, **Play**, or **Build & run Möbius**. Entries without one
fall back to their audience and categories, so new apps still land somewhere
sensible.

### Package identity and moves

Generate one random UUID when an app is first published and keep it in the
manifest as `package_id` for the app's lifetime. Display names, manifest `id`,
source paths, and repository names may then change without becoming identity.

A GitHub rename or owner transfer keeps the same provider repository identity,
so keeping `package_id` is sufficient. Moving the app into a different
repository is an explicit trust handoff: release the old trusted manifest once
with the same `package_id` and `moved_to.manifest_url` naming the new manifest.
Existing installs update from the old source first, then the backend verifies
that declaration before adopting the new repository. A fork that is meant to
be a separate app gets a new package id.

`previous_id`, `previous_manifest_url`, and catalog `previous_repositories`
remain bounded migration aids for installs that predate package identities;
they are not the steady-state identity model.

### Adding a new curated app

1. Publish your app as `mobius-os/app-<id>` (public, MIT or
   compatible). Repo must contain a valid `mobius.json` per
   [the manifest spec](https://github.com/mobius-os/mobius-os.github.io/blob/main/spec/manifest.md).
2. Add the entry to `CATALOG` in `constants.js` and `catalog.json`.
3. Run `npm run refresh-catalog` to validate every live manifest and refresh
   the baked first-paint snapshots. This never writes manifests into the remote
   discovery index.

If you don't want PR-curation, that's fine too — anyone can install
your app from a `mobius.json` URL using the **From URL** tab,
no PR required.

### Publishing an app update

Shipping a new version of an app that's already in the catalog is
just a repo push — you never touch this repo:

1. Push your changes to the app repo (`mobius-os/app-<id>`).
2. Optionally update the `version` in that repo's own `mobius.json`. It is a
   human-facing release label, not an update authority.

Update detection is source-native: the backend compares each installed repo's
actual source with its recorded upstream revision, preserving a clean merge
base when local changes exist. A content change surfaces even when the version
string does not move, while a local version bump cannot hide or manufacture an
update. The detail view shows the short source revision and the last successful
verification time. The snapshots keep first paint fast and resilient, and
the detail view labels a version as cached until the live manifest replaces
it; app installation and updating still resolve the live manifest URL at click
time. A daily `Catalog snapshots` workflow runs `npm run check-catalog` and
fails when the snapshots drift from the live manifests; refresh them with
`npm run refresh-catalog`. Drift comes from app releases in other
repositories, so it is reported on that schedule rather than failing unrelated
pull requests here.

## Permissions

The store requests only `manage_apps: true` so it can install
apps. It does **not** request `cross_app_access` — seeding storage
into a newly-installed app's own scope is done server-side by the
installer, so the store never needs cross-app write. It also does
not request `share_with_apps` (other apps cannot read the store's
storage).

The agents the Store starts declare `"agent": {"scope": "admin"}` (and
`embeds_agent: true`). They review a proposed update against the installed
app's source and its incoming diff, prepare a listing (edit the app's
`mobius.json`, icon and screenshots, then apply it), run the pre-publish check
on the app's Git history, and fix what that check flagged. All of that is
another app's source directory and owner routes (`/api/apps/...`,
`/api/apps/apply`, `/api/community/publications/...`), which a Tools, Read or
Edit room cannot reach, so a confined scope would break every one of them.
Conflict resolvers are owner chats the platform opens
(`/api/apps/<id>/conflict-resolver-chat`), so this declaration does not
govern them.

## License

MIT — see [LICENSE](LICENSE).

### Fresh community discovery

Browse quietly revalidates community listings every minute while visible and
online, and on focus/reconnection. Refresh preserves the loaded page window;
failed refreshes retain the last successful listings. Query changes cancel
old requests. Catalogue refresh never navigates or replaces an open detail.

Spotlight stays first, followed by Our picks, New arrivals, and the existing
categories. All previews use the same compact two-row horizontal shelf (up to
eight entries). See all opens a separate collection view using the host's
reversible navigation; Back restores home and shelf scroll positions. App
details return to their owning collection. Further community pages can be
loaded inside the collection view. Empty searches retain the collection Back.
Publication dates, not revision updates, determine New arrivals order. Entries
without a known publication date remain in the ordinary catalogue.

Library opens on the last opened app and lists the rest under it. Its tabs
(Apps, Updates, Shared, Saved, Published) sit in a fixed row under the header,
so they stay put whichever page is open; covers run up behind them. Apps that
need the owner open from a line above the list. Setup, access review and update
controls stay authoritative; the layout does not bypass any action.

Publisher labels come from each app's repository identity, not a community
feedback submitter. Kanban's curated entry points only to
mobius-os/app-kanban and retains its verified original publication date. The
older community listing is not relabeled or merged across repository
identities. This changes catalogue source metadata, not the community registry.
Social retains its transferred-repository marker only until every known
installation uses the canonical mobius-os/app-social identity.

Verification: contract/design/evidence reviewed at the owning catalogue seam;
no new shell mechanism. Regression tests cover date
ordering, author normalization, refresh cadence, pagination, atomic failure,
visibility, offline and cleanup.

Store typography uses the theme foreground (white in dark mode), not purple accent
text. Discovery links use underlines on hover, and shelf arrows use outlines;
accent button fills and keyboard focus remain intact. Styling stays in theme.js.
