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

**Update** and **Update all** check each candidate (read-only) and show what
changed in the review dialog, even when every candidate keeps the same access.
Nothing is applied until the owner confirms there. In **Update all** the
Store's own update goes last and does what the confirmed review showed: a
verified release with the same access and an unbroken history installs once
the other apps finish; any other release opens its update sheet. When the
Store is the only update there is no dialog: **Update all** does the same at
once. The install reloads the Store, so it runs only on Library's **Updates**
list with no app page or dialog open; anywhere else it waits for the owner to
come back. It also waits for an open review or results that need attention
(a failure or a warning) to close, and for an approval whose outcome is still
unknown. The Store runs its own update, so closing the Store before that turn
leaves the update listed in Library. Confirming sends one exact set of app
ids, Git commits, source digests and access digests to the platform's
update-batch owner (`POST /api/apps/update-batches`, Möbius with
mobius-os/mobius#1843). The dialog follows per-app progress over the batch's
event stream; closing it or the Store never cancels the work, and Library
shows **View update progress** until it finishes. A lost answer resends the
same batch id, so it attaches to the batch rather than approving a second one.

On a Möbius without the batch routes (its batch list answers with a generic
404/405, or the 422 an older app route gives), the Store falls back to the
per-app reviewed update it used before: the same `/api/apps/install` request
with the reviewed digests, one app at a time, with the dialog kept open
until it finishes.

Confirming never starts an agent. A conflict keeps the current app live and
offers **Resolve in chat**. A failure the platform marks `retryable` offers
**Try again** (a fresh check, then a new confirmation); a permanent one offers
**Ask agent**.

## Private sharing

An owner can share one of their own unpublished apps with chosen people
instead of publishing it. Library › Your apps lists apps that are not in the
Store; each app's page has **Share privately**, a sheet where the owner
invites GitHub usernames, sees who joined or is still invited, sends an update
when the app changed, and stops sharing. Möbius keeps the app in a private
GitHub repository on the owner's account and invites each person as a
collaborator (platform routes `/api/private-shares`). GitHub gives
collaborators on a personal repository write access and refuses read-only, so
the sheet says so; the next **Send update** replaces anything they pushed.

People who were invited see **Library › Invites** (after Needs you).
**Accept** answers the GitHub invitation, then the Store shows its usual
access list and installs through the ordinary `/api/apps/install` path with
the manifest URL the platform returns. **Not now — leave this app** gives the
access back. An accepted app that is not installed yet stays in Invites with
**Get** and **Leave**; the platform lists these (`/api/private-invites/received`),
including apps accepted from GitHub's own email, so the Store keeps no copy.
Expired invites stay visible with **Dismiss**. Invites counts what is still
waiting, and the daily notifier sends one push per new invite
(`invite-notifications.json` remembers which were announced). Installed shared
apps read "Shared by @login" in Library and on their app page; if the sharer
removes someone, the app page says it keeps working without updates. Shared
apps never appear in Discover, Apps, Games or Search (platform routes
`/api/private-invites`).

On a Möbius without these routes (a generic 404/405), Invites and Share
privately are not shown at all and every other flow is unchanged. Any other
failed read (GitHub needs reconnecting, is rate-limiting, or did not answer)
keeps Invites with "Couldn't load invites" and **Try again**, plus a link to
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

## Where the apps come from

Every app in the Store, ours and everyone else's, comes from the Store's server
(`mobius.you`), which Möbius reaches through `/api/community/apps`. Only Atlas
is listed by hand, in `unlisted-official-apps.json`, until the server accepts the
license of its data. A job on the server's side reads each `mobius-os/app-*`
repository and lists it, so our own apps do not go through publishing.

`domain.js` recognises our own apps by their verified repository
(`officialItem`). They keep the short ids that links, saved apps and collections
already use, and they install and update from their repository's `main` branch.
The Store reads all of them in one request when it opens and keeps the answer on
the device, so they show at once next time and stay browsable offline.

What only the Store decides stays in its code: Our picks and the four apps the
bundled Spotlight falls back to. The categories, and the category of every app,
come from the server with each page of apps. `STORE_CATEGORIES` in
`constants.js` is only the copy shown before the first page arrives.

`catalog.json` is the list this Store used before. Older Stores and the welcome
guide of older Möbius versions still read it, so the file stays until they are
gone. Nothing in this version reads it.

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

`previous_id`, `previous_manifest_url`, and `PREVIOUS_REPOSITORIES` in
`domain.js` remain bounded migration aids for installs that predate package identities;
they are not the steady-state identity model.

### Adding one of our own apps

Publish it as `mobius-os/app-<id>` (public, MIT or compatible) with a valid
`mobius.json` per
[the manifest spec](https://github.com/mobius-os/mobius-os.github.io/blob/main/spec/manifest.md).
Its `store` section carries what the Store shows: tagline, description, category
and pictures (see [LISTING_ART.md](LISTING_ART.md)). The job picks it up from
there; this repository does not change.

Anyone can also install an app from a `mobius.json` URL using the **From URL**
tab, or publish their own from Library.

### Publishing an app update

Push the change to the app's own repository. Optionally update the `version` in
its `mobius.json`: it is a human-facing release label, not an update authority.

Update detection is source-native: the backend compares each installed repo's
actual source with its recorded upstream revision, preserving a clean merge
base when local changes exist. A content change surfaces even when the version
string does not move, while a local version bump cannot hide or manufacture an
update. The detail view shows the short source revision and the last successful
verification time.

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

Library uses compact rows grouped into Needs attention, Updates available, and
Installed apps. Existing setup, permission review, conflict resolution, and
update controls remain authoritative; grouping does not bypass any action.

Publisher labels come from each app's repository identity, not a community
feedback submitter. A listing from another repository is never relabeled or
merged into one of ours. Our own apps carry no publication date: the server's
date is when the job first listed them, so they stay out of New arrivals and
Recently updated. Social retains its transferred-repository marker only until every known
installation uses the canonical mobius-os/app-social identity.

Verification: contract/design/evidence reviewed at the owning catalogue seam;
no new shell mechanism. Regression tests cover date
ordering, author normalization, refresh cadence, pagination, atomic failure,
visibility, offline and cleanup.

Store typography uses the theme foreground (white in dark mode), not purple accent
text. Discovery links use underlines on hover, and shelf arrows use outlines;
accent button fills and keyboard focus remain intact. Styling stays in theme.js.
