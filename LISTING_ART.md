# Listing artwork

Curated artwork in this package is discovery media only. It never changes the depicted app’s install or capability manifest. Community artwork remains bound to the exact listed revision.

## Included

Fifteen official apps have standalone, shell-free screenshots. Connect, Voice, Maps, and Beat Machine also have generated feature heroes. Every catalog filename is restricted to a flat image name and served from this App Store package.

Browse keeps app cards compact and reserves accepted screenshots for each app's detail description. The bundled Spotlight order is Voice, Maps, Beat Machine, then Connect; the hosted editorial edition stays authoritative. Connect is not an Our picks entry and remains discoverable in Build & run Möbius. Detail pages keep the full screenshot gallery and captions below the descriptive copy.

Included screenshots: artifacts, beat-machine, connect, connections, cuberun, habits, integrations-suggestions, maps, news, notes, openrouter-home, openrouter-models, openrouter-picker, openrouter-rankings, skills, tandem, tasks, voice, workflows.

## Format

Curated artwork ships as WebP, at most 1600 px wide. The bundled and hosted catalogs keep naming it by its original `.png` filename so Store versions that still package the PNGs keep resolving it; `PACKAGED_WEBP_ASSETS` in `ui/StoreImage.jsx` maps those names to the packaged `.webp`. New curated art adds its `.webp` file, its `static_assets` entry, and its name to that set.

Installed Store builds read `listing.screenshots` from the live catalog on `main` and can only show art their own package ships, so a new image never goes in that list: older builds would show a broken tile. List it under `listing.packaged_screenshots` instead. Store builds that predate that list drop it, and newer builds show each entry only when their package ships the image. `tests/helpers.test.mjs` pins the art every Store package ships.

## Deliberate exclusions

A listing can ship without a screenshot. Do not replace these exclusions with captures from a real owner account:

- **Memory** — contains the owner’s private memory graph.
- **Identity** — contains the owner’s account, photo, and email.
- **Subagents** — contains real chat titles and provider settings.
- **Contribute** — contains the owner’s GitHub identity and live contribution ledger.
- **Reflection** — its reports and backlog come from the owner’s own agent chats.
- **Editor** — contains the owner’s local app and file inventory.
- **Web Studio** — opens in the project workspace rather than a standalone app surface.
- **Workout** — contains owner-created routines.
- **Atlas** — the privacy-safe capture could not load its public geography layer.
- **LaTeX** — opens in the project workspace rather than a standalone app surface.

Recapture an excluded app only with a truthful fixture or an app-owned demo/empty state that does not reveal owner data.

## Integrations fixture provenance

Both Integrations screenshots are the real applied app. The integration list was rendered with an isolated, browser-only list of public services (Linear, Context7, DeepWiki, Hugging Face switched off, and Notion waiting for sign-in) whose tool counts and schema sizes are illustrative. The suggestions screen is the app's own built-in catalog. No saved integrations, sign-ins, or keys were used or changed for the capture.

## OpenRouter fixture provenance

The Models and Rankings screenshots show the app's own pages as its published 1.0.2 renders them. The model list is the three models the published manifest starts with, swapped into the app's replies in the browser so no owner's own selection appears; saving was blocked during the capture. The Models page's prices and details and the Rankings page come live from OpenRouter's public model list and Data API. No account usage, limits, keys or saved choices appear in the art.

The Home screenshot shows the app's 1.0.3 Home page, rendered from its source in a browser with stand-in replies: the published manifest's three models and a sample key with $18.50 of a $50.00 weekly limit spent and $120.00 spent in total. The amounts are made up; no real key, account usage or limit was read for the capture.

The picker screenshot is the real Möbius chat menu (the brain button in the composer) on a new, empty chat, cropped to the menu and composer so no chat list appears. In the browser only, the model list was given the published manifest's three models in place of the owner's own, the chat's model was set to the manifest's default (Claude Opus 5.6, Medium effort), and the recently used OpenRouter models at the top were chosen for the picture. The five effort levels are the ones the manifest and OpenRouter's model list give for that model. No account usage, keys, or saved model choices were used or changed for the capture.

The Rankings screenshot republishes OpenRouter Data API rankings, so it carries the citation OpenRouter asks for inside the image: the app's own source line (source URL, the response's `meta.as_of` and the CC BY 4.0 notice), which normally sits at the end of the page, is pinned to the bottom of the frame for the capture. Source: OpenRouter (openrouter.ai/rankings), as of 2026-12-23T10:47:58Z (`rankings-daily`, 2026-12-09 to 2026-12-22; the image shows that time in UTC). Licensed under CC BY 4.0. The same citation is in OpenRouter's listing description and the image's alt text, so it reads at normal size on phones, where the Store's viewer shrinks the line in the image. Recapture the art with a fresh `meta.as_of` whenever it is replaced, and update all three.

## Connect fixture provenance

Connect's conceptual hero is generated artwork, not a product screenshot. Its screenshot is the real applied app rendered with isolated browser-only fictional "Demo workstation" and "Demo server" data and demo output. No saved machines, pairings, addresses, or real command output were used in listing media. Production Connect data and permissions were not changed for the capture.

New Store asset mappings must be accepted through the explicit local-package choice before they are served; ordinary source Apply preserves reviewed metadata. No hosted editorial publication is part of this local change.

## Encoding

Listing artwork ships as WebP, at most 1600 px wide (quality 80). Catalogs keep naming each file by its original `.png` filename; `packagedCatalogAssetName` in `ui/StoreImage.jsx` maps those known names to the packaged `.webp` file.
