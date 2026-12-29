// One module-level stylesheet rendered once at the app root as
// <style>{CSS}</style>. Style is via semantic `st-`-prefixed classNames;
// inline style={} is reserved for render-time dynamic values (the skeleton
// block dimensions). App-driven variants
// (including every action button's state) ride is-* / variant classNames,
// never JS style helpers — the action buttons share the one canonical
// st-btn component so they're identical across the card and detail views.
// Shared chrome (root, segmented tabs, empty, sheet, buttons, toast) is
// fenced with mobius-ui markers so a
// future extraction into @mobius/ui is mechanical.
export const CSS = `
/* mobius-ui:Root v1 — keep in sync; library candidate. Diverge below the marker only. */
.st-root {
  position: relative;        /* anchor for scrims / sheets / toasts (absolute, not fixed) */
  height: 100%; width: 100%; max-width: 100%; display: flex; flex-direction: column;
  background: var(--bg); color: var(--text);
  font-family: var(--font); overflow: hidden;
  -webkit-font-smoothing: antialiased;
  -webkit-tap-highlight-color: transparent;
  /* One content rail for every section, matching the other official apps
     (Pages' column) so their edges line up when you switch between them. */
  --st-rail: 1110px;
  /* One type scale for the whole Store, one job per size:
     display  the name on a cover                          700
     title    a page's title                               700
     heading  a section or sheet's heading                 700
     body     names, links (600); reading text             400
     small    supporting text; labels, buttons             600
     micro    badges and the phone's bottom bar            600
     Only icon glyphs set their own size (tests/type-scale.test.mjs). */
  --t-display: 36px; --t-title: 24px; --t-heading: 20px; --t-body: 16px; --t-small: 14px; --t-micro: 12px;
  /* One gold for every star in the Store (rating gold, kept as a literal:
     there is no theme token for it). */
  --st-star: #f2c14e;
  /* Older hosts lack the warning roles. Keep a visible amber treatment
     until those hosts supply them. */
  --st-warning: var(--warning, #d8922f);
  --st-warning-text: var(--warning-text, var(--warning, color-mix(in srgb, var(--st-warning) 45%, var(--text))));
  /* Colour roles follow the shell's design foundations (Möbius #2225, #2352):
     the page is neutral and purple is kept for keyboard focus rings, quiet
     attention dots, progress and live agent activity. Text buttons share
     Möbius's question-card size and neutral fill (36px, 9px corners); links,
     selection, hovers and status are text, muted or surface greys. */
  --st-primary: var(--text);
  --st-on-primary: var(--bg);
  --st-link: var(--text);
  /* Neutral mixing colour for washes and stronger borders. */
  --st-tint: var(--text);
  --st-line-strong: color-mix(in srgb, var(--text) 32%, var(--border));
}
@media (max-width: 680px) { .st-root { --t-display: 32px; } }
.st-scroll {
  flex: 1; min-height: 0;
  overflow-y: auto; overflow-x: hidden;
  padding: 16px max(16px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
  overscroll-behavior: contain;
  /* A word breaks only when it can't fit a whole line. "anywhere" would also let
     narrow columns shrink below their words and split "Category" in two. */
  overflow-wrap: break-word;
}
/* /mobius-ui:Root */

/* mobius-ui:Scrollskin v2 — keep in sync; hidden by default, content stays scrollable. */
.st-scroll,
.st-sheet {
  scrollbar-width: none;
  -ms-overflow-style: none;
}
.st-scroll::-webkit-scrollbar,
.st-sheet::-webkit-scrollbar {
  display: none;
  width: 0;
  height: 0;
}
/* /mobius-ui:Scrollskin */

/* mobius-ui:Focus v1 — keep in sync; library candidate. A single
   keyboard-focus ring for every interactive control, so no element can
   ship without a visible focus indicator. .st-btn and .st-card already
   declare matching rings below; this is the floor, not a doubled ring. */
:where(button, a, input, textarea, select, summary, [role="button"], [tabindex]:not([tabindex="-1"])):focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
/* /mobius-ui:Focus */
/* A view's heading takes focus when the view opens (focus-return.js), for screen
   readers and Tab order. It is not a control, so it draws no ring. */
.st-scroll :is(h1, h2)[tabindex="-1"]:focus-visible { outline: none; }
/* Focus that followed a click draws no ring (focus-return.js). High-contrast mode keeps it. */
@media (forced-colors: none) {
  [data-quiet-focus]:focus-visible,
  .st-card-open[data-quiet-focus]:focus-visible::after,
  :is(.st-file-picker, .st-license-option, .st-spotlight-upload):has([data-quiet-focus]) { outline-style: none !important; }
}

/* Honor reduced-motion: collapse every animation/transition to ~instant
   so the skeleton pulse, card lift, and active-state scales don't move
   for motion-sensitive users. */
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}

/* App-specific header — title + a segmented tab bar, not the canonical
   brand-cluster header. Kept on the store's own values. */
.st-header {
  padding: max(10px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) 0 max(12px, env(safe-area-inset-left));
  flex-shrink: 0;
  background: var(--bg);
}
/* No line under the header: the page fades out beneath it as it scrolls. */
.st-header { position: relative; z-index: 5; }
.st-header::after {
  content: ""; position: absolute; inset: 100% 0 auto; height: 14px; pointer-events: none;
  background: linear-gradient(var(--bg), transparent);
}
.st-title-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-areas: "brand search" "tabs tabs";
  align-items: center;
  gap: 4px 20px;
}
.st-store-brand {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.st-brand-icon {
  width: 34px; height: 34px; border-radius: 8px;
  object-fit: cover; flex-shrink: 0; display: block;
}
.st-brand-fallback {
  width: 34px; height: 34px; border-radius: 8px; flex-shrink: 0;
  display: flex; align-items: center; justify-content: center;
  background: var(--accent-fill, var(--accent)); color: var(--accent-fg);
  font-size: 22px; font-weight: 700; line-height: 1;
}
.st-brand-name {
  overflow: hidden;
  color: var(--text);
  font-size: var(--t-body);
  font-weight: 700;
  letter-spacing: 0;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* /mobius-ui:Segmented */

/* Store sections: Discover · Apps · Games · Library as underline tabs under
   the brand row on phones, and inline between brand and search on wide panes. */
.st-store-brand { grid-area: brand; }
.st-tabs {
  grid-area: tabs; display: flex; gap: 6px; min-width: 0;
  overflow-x: auto; scrollbar-width: none;
}
.st-tabs::-webkit-scrollbar { display: none; }
.st-tablist { display: flex; flex: 1 1 auto; gap: 6px; min-width: 0; }
/* News tabs: plain text on the header's hairline, a 2px underline inset to the label. */
.st-tab {
  position: relative; flex: 0 0 auto; min-height: 48px;
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  padding: 0 8px; border: 0; background: transparent; color: var(--muted);
  font: 600 var(--t-small)/1 var(--font); cursor: pointer; touch-action: manipulation;
  transition: color .15s; user-select: none;
}
.st-tab::after {
  content: ""; position: absolute; left: 8px; right: 8px; bottom: 0; z-index: 1; height: 2px;
  border-radius: 2px 2px 0 0; background: transparent;
}
.st-tab.is-active { color: var(--text); }
.st-tab.is-active::after { background: var(--text); }
.st-tab:focus-visible { outline-offset: -4px; border-radius: 8px; }
@media (hover: hover) { .st-tab:not(.is-active):hover { color: var(--text); } }
@media (min-width: 900px) {
  .st-title-row { grid-template-columns: minmax(160px, 1fr) auto minmax(160px, 1fr); grid-template-areas: "brand tabs search"; }
  .st-tabs { justify-self: center; }
  .st-tab { min-height: 56px; }
}
/* A quiet dot: something in Library needs the owner. No number. */
.st-tab-dot, .st-bottombar-dot {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--accent);
}
.st-tab-dot { align-self: center; margin-left: -2px; transform: translateY(-7px); }
@media (max-width: 620px) {
  .st-brand-icon,
  .st-brand-fallback { width: 32px; height: 32px; }
}

/* Discovery controls now contain only Library filters. Search lives in the
   header and opens over content, keeping Browse focused on discovery. */
.st-search-input {
  width: 100%;
  min-width: 0;
  min-height: 44px;
  padding: 8px 0;
  border: 0;
  background: transparent;
  color: var(--text);
  font-family: var(--font);
  font-size: var(--t-small);
  outline: none;
  transition: border-color 150ms, box-shadow 150ms, background 150ms;
}
.st-search-input::placeholder { color: color-mix(in srgb, var(--muted) 88%, var(--text)); }
.st-search-input:focus {
  box-shadow: none;
}
.st-community-unavailable {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  margin: 16px 0; padding: 13px 15px; border-radius: 16px;
  color: var(--muted); background: var(--surface); border: 1px solid var(--border);
  font-size: var(--t-small);
}
.st-publisher { display: flex; flex-direction: column; gap: 24px; padding-bottom: 36px; }
.st-publisher-intro {
  display: flex; align-items: flex-start; justify-content: space-between; gap: 32px;
  padding: 28px; border-radius: 20px; background: var(--surface); border: 1px solid var(--border);
}
.st-publisher-intro h2 { margin: 0 0 9px; font: 700 var(--t-title)/1.15 var(--font); letter-spacing: -.03em; }
.st-publisher-intro p { max-width: 66ch; margin: 0; color: var(--muted); line-height: 1.6; }
.st-publisher-identities { display: grid; justify-items: end; gap: 8px; flex: 0 0 auto; }
.st-publisher-identity {
  display: inline-flex; align-items: center; gap: 8px; flex: 0 0 auto;
  padding: 9px 12px; border-radius: 999px; color: var(--muted);
  background: var(--bg); border: 1px solid var(--border); font-size: var(--t-small); font-weight: 600;
}
.st-publisher-identity-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--muted); }
.st-publisher-identity.is-linked .st-publisher-identity-dot { background: var(--green); }
.st-publisher-contributions { flex: 0 0 auto; }
.st-publish-result {
  display: grid; gap: 4px; padding: 16px; border-radius: 16px;
  color: var(--text); background: color-mix(in srgb, var(--green) 8%, var(--surface));
  border: 1px solid color-mix(in srgb, var(--green) 32%, var(--border));
}
.st-publish-result span { color: var(--muted); font-size: var(--t-small); }
.st-publish-result a {
  width: fit-content; min-height: 44px; display: inline-flex; align-items: center;
  margin-top: 5px; color: var(--text); font-size: var(--t-small); font-weight: 600;
}
.st-publish-review {
  display: grid; gap: 16px; padding: 20px; border-radius: 16px;
  background: var(--surface); border: 1px solid color-mix(in srgb, var(--st-tint) 35%, var(--border));
}
.st-publish-review h3 { margin: 0 0 6px; font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; }
.st-publish-review p { max-width: 70ch; margin: 0; color: var(--muted); font-size: var(--t-small); line-height: 1.55; }
.st-publish-consent { display: flex; align-items: flex-start; gap: 12px; font-size: var(--t-small); line-height: 1.45; cursor: pointer; }
.st-publish-consent input { width: 18px; height: 18px; margin: 0; accent-color: var(--accent); }
.st-publish-review-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
.st-publisher-github-setup {
  display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 20px;
  margin: 0; padding: 16px 18px; border-radius: 16px;
}
.st-publisher-github-setup strong,
.st-publisher-github-setup span { display: block; }
.st-publisher-github-setup strong { margin-bottom: 4px; font-size: var(--t-small); }
.st-publisher-github-setup span { color: var(--muted); font-size: var(--t-small); line-height: 1.5; }
.st-publisher-github-setup .st-btn { text-decoration: none; white-space: nowrap; }
.st-publish-advanced {
  margin: 0 0 18px; border: 1px solid var(--border); border-radius: 16px;
  background: color-mix(in srgb, var(--surface) 78%, transparent); overflow: hidden;
}
.st-publish-advanced > summary {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  min-height: 54px; padding: 12px 16px; cursor: pointer; list-style: none;
}
.st-publish-advanced > summary::-webkit-details-marker { display: none; }
.st-publish-advanced > summary span { color: var(--text); font-size: var(--t-small); font-weight: 600; }
.st-publish-advanced > summary small { color: var(--muted); font-size: var(--t-small); }
.st-publish-advanced[open] > summary { border-bottom: 1px solid var(--border); }
.st-publish-advanced .st-publish-review { margin: 0; border: 0; border-radius: 0; }
.st-community-withdraw-confirm {
  display: flex; flex-direction: column; gap: 12px; padding: 12px 14px;
  border: 1px solid color-mix(in srgb, var(--danger) 40%, var(--border));
  border-radius: 12px; background: color-mix(in srgb, var(--danger) 7%, transparent);
}
.st-community-withdraw-confirm > span { font-size: var(--t-small); color: var(--muted); line-height: 1.45; }
.st-community-withdraw-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
.st-community-withdraw-actions button {
  position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  width: fit-content; max-width: 100%; min-height: var(--card-action-height, 36px); padding: 0 var(--card-action-pad, 16px);
  border: 1px solid var(--btn-edge, color-mix(in srgb, var(--text) 12%, transparent));
  border-radius: var(--card-action-radius, 9px);
  background: var(--btn-fill, var(--surface-2)); color: var(--text);
  font: 600 var(--t-small)/1.2 var(--font); white-space: nowrap; cursor: pointer;
}
.st-community-withdraw-confirm-btn {
  background: var(--danger-fill, var(--danger)) !important; color: var(--accent-fg) !important;
  border-color: var(--danger-fill, var(--danger)) !important;
}
.st-community-withdraw-actions button:disabled { opacity: 0.55; cursor: default; }
.st-community-withdraw-error { font-size: var(--t-small); color: var(--danger-text, var(--danger)); }
.st-rating-summary { display: flex; align-items: center; gap: 16px; margin-top: 18px; font-variant-numeric: tabular-nums; }
.st-rating-summary strong { font: 700 var(--t-display)/1.05 var(--font); letter-spacing: -.035em; }
.st-rating-summary > div { display: grid; gap: 4px; }
.st-rating-summary span:not(.st-stars) { color: var(--muted); font-size: var(--t-small); }
/* Read-only stars: gold for the score, outline for the rest. */
.st-stars { display: inline-flex; gap: 2px; color: var(--st-star); }
.st-stars svg { width: 16px; height: 16px; }
.st-stars path:not([fill="currentColor"]) { stroke: var(--muted); }
.st-rating-picker { display: flex; flex-wrap: wrap; align-items: center; gap: 0 8px; }
.st-rating-stars { display: flex; }
.st-rating-picker button {
  width: 44px; height: 44px; padding: 9px; border: 0; border-radius: 12px;
  color: var(--st-star); background: transparent; cursor: pointer;
}
.st-rating-picker button path:not([fill="currentColor"]) { stroke: var(--muted); }
@media (hover: hover) { .st-rating-picker button:not(:disabled):hover { background: var(--surface-2, var(--surface)); } }
.st-rating-picker button:disabled { opacity: .45; cursor: default; }
.st-rating-picker button svg { width: 100%; height: 100%; }
.st-rating-picker > span:first-child { color: var(--text); font-size: var(--t-small); font-weight: 600; }
.st-review-eligibility { margin-top: 14px; color: var(--muted); font-size: var(--t-small); line-height: 1.45; }
.st-review-gate { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; }
.st-review-form textarea {
  width: 100%; box-sizing: border-box; min-height: 88px; resize: vertical; padding: 12px 13px; border: 1px solid var(--border);
  border-radius: 12px; color: var(--text); background: var(--surface); font: inherit; line-height: 1.45;
}
.st-community-feedback-error { margin-top: 9px; color: var(--danger-text, var(--danger)); font-size: var(--t-small); }
.st-review-list { margin-top: 18px; border-top: 1px solid var(--border); }
.st-review-list article { padding: 14px 0; border-bottom: 1px solid var(--border); }
.st-review-who { display: flex; align-items: center; gap: 10px; }
.st-review-who strong { font-size: var(--t-body); font-weight: 600; }
.st-review-who .st-stars svg { width: 14px; height: 14px; }
.st-review-list article p { margin: 6px 0 0; color: var(--text); font-size: var(--t-small); line-height: 1.55; }
.st-review-list article p.is-quiet { color: var(--muted); font-size: var(--t-small); }
.st-review-empty { margin: 4px 0 0; color: var(--muted); font-size: var(--t-small); }
.st-publish-field { display: grid; gap: 8px; color: var(--muted); font-size: var(--t-small); font-weight: 600; }
.st-publish-field input, .st-publish-field textarea {
  width: 100%; min-height: 44px; padding: 10px 12px; border-radius: 12px;
  color: var(--text); background: var(--bg); border: 1px solid var(--border); font: inherit;
}
/* Focusable fields stay at 16px so phones do not zoom into them. */
.st-publish-field textarea { font-size: var(--t-body); font-weight: 400; resize: vertical; }
.st-publish-history { display: grid; gap: 8px; }
.st-publish-history p { margin: 0; }
.st-publish-history .st-publish-history-lead { color: var(--text); font-weight: 600; }
.st-publish-history-count { justify-self: end; margin-top: -4px; color: var(--muted); font-size: var(--t-small); }
.st-publisher-repository-name {
  display: flex; align-items: center; min-height: 46px; overflow: hidden;
  border: 1px solid var(--border); border-radius: 12px; background: var(--bg);
}
.st-publisher-repository-name > span {
  flex: none; padding: 0 0 0 12px; color: var(--muted); font-weight: 600;
}
.st-publisher-repository-name input {
  min-width: 0; border: 0; border-radius: 0; background: transparent;
}
.st-publisher-repository-name:focus-within {
  border-color: var(--focus-edge, color-mix(in srgb, var(--text) 40%, var(--border)));
  box-shadow: 0 0 0 1px var(--focus-edge, color-mix(in srgb, var(--text) 40%, var(--border)));
}
.st-publisher-repository-name input:focus { outline: 0; }
.st-publish-repository-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.45fr); gap: 12px; }
.st-publish-source-note { color: var(--muted); font-size: var(--t-small); margin-right: auto; }
@media (max-width: 680px) {
  .st-publish-repository-grid { grid-template-columns: 1fr; }
}
@media (max-width: 620px) {
  .st-community-unavailable, .st-publisher-intro { align-items: stretch; flex-direction: column; }
  .st-publisher-intro { padding: 20px; }
  .st-publisher-identities { justify-items: start; }
  .st-publisher-identity { align-self: flex-start; }
  .st-publisher-github-setup { grid-template-columns: 1fr; }
}
.st-notice {
  margin: 0 0 14px;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface-2, var(--surface));
  color: var(--muted);
  font-size: var(--t-small);
  line-height: 1.4;
}
.st-notice.is-warning {
  border-color: color-mix(in srgb, var(--st-tint) 45%, var(--border));
  color: var(--text);
}
.st-notice-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.st-notice-row > span { min-width: 0; }
.st-notice-action {
  flex: 0 0 auto;
}

/* Curated collections keep very different kinds of apps discoverable without
   turning each category into a separate catalog. Search and lifecycle filters
   preserve the same shelves and simply hide empty ones. */
.st-catalog-sections {
  display: flex;
  flex-direction: column;
  gap: 24px;
}
.st-catalog-more {
  display: flex;
  justify-content: center;
  padding: 8px 0 20px;
}
/* The card is a non-interactive container (not role=button). The open
   affordance is a real <button class="st-card-open"> whose ::after overlay
   stretches across the whole card, so hover/focus on it lifts the card and
   a click anywhere outside the action button opens details. The action
   button rides z-index:1 above that overlay. */
.st-card {
  position: relative;
  display: flex; flex-direction: column;
  align-items: center; text-align: center;
  padding: 12px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  transition: border-color 150ms, transform 150ms, box-shadow 150ms, background 150ms;
  min-height: 44px;
  touch-action: manipulation; user-select: none;
}
.st-card.is-update {
  background: color-mix(in srgb, var(--st-tint) 10%, var(--surface));
  border-color: var(--st-line-strong);
}
.st-card.is-conflict {
  background: color-mix(in srgb, var(--danger) 8%, var(--surface));
  border-color: color-mix(in srgb, var(--danger) 70%, var(--border));
}
.st-card.is-unavailable {
  background: color-mix(in srgb, var(--text) 4%, var(--surface));
  border-color: color-mix(in srgb, var(--text) 22%, var(--border));
}
.st-card.is-installed {
  background: color-mix(in srgb, var(--text) 5%, var(--surface));
  border: 1px solid color-mix(in srgb, var(--text) 22%, var(--border));
}
.st-card.is-catalog {
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr);
  grid-template-rows: auto auto auto auto;
  align-items: center;
  column-gap: 10px;
  row-gap: 2px;
  text-align: left;
}
.st-card.is-loading-card { align-items: center; text-align: center; }
.st-card.is-catalog .st-icon-slot {
  grid-column: 1;
  grid-row: 1 / span 2;
  align-self: start;
  margin: 0;
}
.st-card.is-catalog .st-icon-wrap { width: 52px; height: 52px; border-radius: 12px; }
.st-card.is-catalog .st-icon-letter { font-size: 24px; }
.st-card.is-catalog .st-card-open {
  grid-column: 2;
  grid-row: 1;
  align-self: end;
  min-height: 0;
  margin: 0;
  text-align: left;
}
.st-card.is-catalog .st-card-state-row {
  grid-column: 2;
  grid-row: 2;
  min-height: 18px;
  margin: 0;
  justify-content: flex-start;
}
.st-card.is-catalog .st-card-desc {
  grid-column: 1 / -1;
  grid-row: 3;
  display: -webkit-box;
  min-height: 32px;
  margin: 8px 0 0;
  overflow: hidden;
  text-align: left;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
.st-card.is-catalog .st-card-status-row {
  grid-column: 1 / -1;
  grid-row: 4;
  margin-top: 8px;
  align-items: flex-end;
}
.st-card.is-catalog .st-card-inline-error { grid-column: 1 / -1; }
/* The app name is the card's open affordance. Its ::after overlay covers
   the whole card so the icon / name / description all open details. */
.st-card-open {
  position: static;
  border: 0; background: transparent; padding: 0; margin: 0 0 4px;
  font-family: var(--font); color: var(--text);
  font-size: var(--t-small); font-weight: 600; line-height: 1.25;
  cursor: pointer;
  min-height: 44px;
  align-items: flex-start;
  display: -webkit-box; -webkit-line-clamp: 2;
  -webkit-box-orient: vertical; overflow: hidden;
  touch-action: manipulation; user-select: none;
}
.st-sr-only {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0;
}
.st-card-open::after {
  content: ""; position: absolute; inset: 0; border-radius: inherit;
}
.st-card-open:focus-visible { outline: none; }
.st-card-open:focus-visible::after {
  outline: 2px solid var(--accent); outline-offset: 2px;
}
/* Interaction lift — gated on hover:hover so touch devices don't get stuck hover states. */
@media (hover: hover) {
  .st-card:not(.is-row):not(.is-list):has(.st-card-open:hover) {
    transform: translateY(-1px);
    box-shadow: 0 4px 8px color-mix(in srgb, var(--st-tint) 14%, transparent);
    border-color: var(--st-line-strong);
  }
}
.st-card:has(.st-card-open:focus-visible:not([data-quiet-focus])) {
  transform: translateY(-1px);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 40%, transparent);
  border-color: var(--accent);
}
@media (prefers-reduced-motion: no-preference) {
  .st-card:has(.st-card-open:active) { transform: scale(0.98); opacity: 0.9; }
}
/* Icons float on the card with no tile or border — clean transparent
   presentation. Almost every catalog repo ships a transparent glossy-3D PNG
   (memory, reflection, news, atlas, notes, latex, …); the lone holdout still
   shipping an opaque baked-in square is cuberun (pending an imagegen regen).
   The slot only keeps overflow:hidden + the radius so that one opaque square
   gets its corners clipped to match. The letter fallback (no icon / load
   error) keeps a surface tile so an iconless app still reads as finished. */
.st-icon-wrap {
  width: 96px; height: 96px; border-radius: 20px;
  background: var(--surface-2);
  display: flex; align-items: center; justify-content: center;
  flex-shrink: 0; overflow: hidden;
}
/* A relative anchor around the IconBox so the "installed" check dot can
   sit at the icon's bottom-right corner without leaking out of
   .st-icon-wrap's overflow: hidden. Spacing-below lives on this slot. */
.st-icon-slot { position: relative; margin-bottom: 12px; display: inline-block; }
.st-icon-img { width: 100%; height: 100%; object-fit: contain; }
/* Known remote icon still resolving. Never use the letter as a loading state:
   it creates a visible false identity immediately before the real icon. */
.st-icon-loading {
  background: color-mix(in srgb, var(--surface-2) 78%, transparent);
  border: 1px solid color-mix(in srgb, var(--border) 72%, transparent);
}
/* Letter fallback (no icon / load error) gets a surface tile + border so the
   initial reads as a recognisable icon slot — real icons float transparent,
   but an iconless app still looks finished. */
.st-icon-wrap--letter {
  background: var(--surface-2);
  border: 1px solid var(--border);
}
.st-icon-letter { font-size: 34px; font-weight: 700; color: var(--text); }
/* Installed apps carry one marker: a small flat check seal on the icon's
   corner, the same in every list and at every width. Its ring takes the
   colour of whatever the icon sits on (--st-seal-ring). */
.st-installed-dot {
  position: absolute;
  right: -3px; bottom: -3px;
  width: 18px; height: 18px; border-radius: 999px;
  background: var(--st-primary);
  color: var(--st-on-primary);
  box-shadow: 0 0 0 2px var(--st-seal-ring, var(--bg));
  display: flex; align-items: center; justify-content: center;
  pointer-events: none;
}
.st-installed-dot-inner { display: flex; align-items: center; justify-content: center; line-height: 0; }
.st-installed-dot-inner svg { width: 11px; height: 11px; stroke-width: 2.5; }
.st-card.is-catalog { --st-seal-ring: var(--surface); }
/* Featured cards sit on dark artwork in both themes. */
.st-fcard-tile-slot { position: relative; flex: none; display: inline-flex; --st-seal-ring: #111; }
.st-card-name {
  font-size: var(--t-small); font-weight: 600; line-height: 1.25;
  margin-bottom: 4px;
  display: -webkit-box; -webkit-line-clamp: 2;
  -webkit-box-orient: vertical; overflow: hidden;
}
.st-card-state-row {
  width: 100%;
  min-height: 20px;
  margin-bottom: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
}
.st-card-state-line {
  max-width: 100%;
  color: var(--muted);
  font-size: var(--t-small);
  font-weight: 600;
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.st-card-state-line.is-update { color: var(--text); }
.st-card-state-line.is-conflict { color: var(--st-warning-text); }
.st-card-state-line.is-unavailable { color: var(--muted); }
.st-card-state-line.is-rejected { color: var(--st-warning-text); }
.st-card-state-detail {
  flex-basis: 100%; max-width: 100%; color: var(--muted);
  font-size: var(--t-small); line-height: 1.4; overflow-wrap: anywhere;
}
.st-card-state-row:has(.st-card-state-detail) { flex-wrap: wrap; row-gap: 2px; }
.st-card-state-row:has(.st-card-agent) { flex-wrap: wrap; row-gap: 4px; }
.st-card-source-update {
  display: inline-flex; align-items: center; min-height: 22px; padding: 0 8px;
  border: 1px solid color-mix(in srgb, var(--st-tint) 42%, var(--border));
  border-radius: 999px; color: var(--text); background: var(--surface-2);
  font-size: var(--t-small); font-weight: 600; letter-spacing: 0; white-space: nowrap;
}
.st-card-agent {
  display: inline-flex; align-items: center; min-height: 20px; padding: 0 8px;
  border-radius: 999px; color: var(--st-link); background: var(--surface-2);
  font-size: var(--t-micro); font-weight: 600; letter-spacing: .02em; white-space: nowrap;
}
.st-card-desc {
  font-size: var(--t-small); color: var(--muted); line-height: 1.35;
  margin-bottom: 12px;
  text-align: center;
  min-height: 49px;
}
/* The single icon action stays visually quiet while preserving a full 44px
   touch target. Its accessible label and native tooltip carry the action name. */
.st-card-status-row {
  position: relative;
  z-index: 1;
  width: auto;
  margin-top: auto;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  justify-content: center;
  gap: 8px;
}
.st-card-action {
  width: 44px;
  height: 44px;
  flex-shrink: 0;
  border: 1px solid transparent;
  border-radius: 999px;
  padding: 0;
  background: var(--st-primary);
  color: var(--st-on-primary);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  touch-action: manipulation; user-select: none;
}
.st-card-action:disabled { opacity: 0.65; cursor: default; pointer-events: none; }
.st-card-action:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
@media (prefers-reduced-motion: no-preference) {
  .st-card-action:not(:disabled):active { opacity: 0.8; transform: scale(0.97); }
}
.st-card-inline-error {
  position: relative;
  z-index: 2;
  width: 100%;
  margin-top: 8px;
  padding: 8px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--danger) 10%, transparent);
  color: var(--danger-text, var(--danger));
  font-size: var(--t-small);
  line-height: 1.35;
  border: 1px solid color-mix(in srgb, var(--danger) 30%, transparent);
  box-sizing: border-box;
}
.st-card-inline-error-text {
  user-select: text;
  cursor: text;
}
.st-card-inline-error-action {
  margin-top: 8px;
  user-select: none;
}
/* Skeleton placeholder — same shape as a card so the grid doesn't reflow
   when the real manifests arrive. Per-block width/height stay inline. */
.st-skeleton-block {
  border-radius: 8px;
  background: color-mix(in srgb, var(--text) 8%, transparent);
  animation: mobius-store-pulse 1.4s ease-in-out infinite;
}
@keyframes mobius-store-pulse {
  0%, 100% { opacity: 0.55; }
  50% { opacity: 0.95; }
}
/* App-specific "From URL" tab. */
.st-url-form {
  background: var(--surface); border: 1px solid var(--border);
  border-radius: 12px; padding: 16px;
}
.st-url-label { font-size: var(--t-small); font-weight: 600; margin-bottom: 8px; display: block; }
.st-url-hint { font-size: var(--t-small); color: var(--muted); margin-bottom: 12px; line-height: 1.5; }
.st-url-input {
  width: 100%; padding: 12px;
  background: var(--bg); color: var(--text);
  border: 1px solid var(--border); border-radius: 8px;
  font-size: var(--t-small); font-family: var(--mono, monospace);
  box-sizing: border-box;
  margin-bottom: 12px;
  min-height: 44px;
  transition: border-color 150ms, box-shadow 150ms;
}
/* Focus ring — was JS focused state, now a real :focus pseudo-class.
   The shared :focus-visible block keeps a keyboard outline; this neutral
   border is the always-on focus cue. */
.st-url-input:focus {
  border-color: var(--focus-edge, color-mix(in srgb, var(--text) 40%, var(--border)));
}
/* Suppress the UA outline only for pointer focus; keyboard focus keeps the
   shared :focus-visible accent ring on top of the border cue. */
.st-url-input:focus:not(:focus-visible) { outline: none; }
/* Live host indicator below the URL input — switches between "trusted
   source" (calm accent badge) and "unfamiliar host" (muted, not red —
   a personal repo is legitimate; inform, don't alarm). State = is-*. */
.st-host-badge {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 4px 10px; border-radius: 999px;
  font-size: var(--t-micro); font-weight: 600;
  font-family: var(--font);
  background: color-mix(in srgb, var(--text) 6%, transparent);
  color: var(--muted);
  border: 1px solid var(--border);
  margin-bottom: 12px;
}
.st-host-badge.is-trusted {
  background: color-mix(in srgb, var(--st-tint) 12%, transparent);
  color: var(--text);
  border-color: var(--st-line-strong);
}
.st-host-badge-dot {
  width: 6px; height: 6px; border-radius: 999px;
  background: color-mix(in srgb, var(--muted) 60%, transparent);
  flex-shrink: 0;
}
.st-host-badge.is-trusted .st-host-badge-dot { background: var(--muted); }
.st-host-badge-host { font-family: var(--mono, monospace); font-size: var(--t-micro); }
.st-error-box {
  background: color-mix(in srgb, var(--danger) 12%, transparent);
  color: var(--danger-text, var(--danger)); padding: 12px;
  border-radius: 8px; font-size: var(--t-small);
  margin-top: 12px; line-height: 1.5;
  border: 1px solid color-mix(in srgb, var(--danger) 40%, transparent);
}

/* App-specific detail view. */
.st-back-btn {
  background: none; border: none; color: var(--text);
  font-size: var(--t-body); cursor: pointer; padding: 8px;
  font-family: var(--font); font-weight: 600;
  min-height: 44px;
  display: inline-flex; align-items: center; gap: 4px;
  margin: -8px -8px;  /* compensate so the visible affordance still aligns */
  border-radius: 8px;
  transition: background 150ms;
  touch-action: manipulation; user-select: none;
}
.st-back-btn svg { width: 16px; height: 16px; }
@media (hover: hover) {
  .st-back-btn:hover { background: color-mix(in srgb, var(--st-tint) 10%, transparent); }
}
@media (prefers-reduced-motion: no-preference) {
  .st-back-btn:active { opacity: 0.75; }
}
.st-hero { display: flex; align-items: center; gap: 16px; margin-bottom: 24px; }
/* Detail-view hero icon — clean transparent, same as the grid (see
   .st-icon-wrap); overflow-clip rounds the lone opaque (cuberun) icon. */
.st-hero-icon {
  width: 80px; height: 80px; border-radius: 20px;
  background: transparent;
  display: flex;
  align-items: center; justify-content: center;
  flex-shrink: 0; overflow: hidden;
}
.st-hero-icon.is-letter { background: var(--surface-2); border: 1px solid var(--border); }
.st-hero-icon-letter { font-size: 34px; font-weight: 700; color: var(--text); }
.st-hero-meta { font-size: var(--t-small); color: var(--muted); font-family: var(--mono, monospace); user-select: none; }
.st-detail-desc { max-width: 72ch; font-size: var(--t-small); line-height: 1.55; color: var(--text); margin-bottom: 24px; }
.st-permission-row {
  display: flex; gap: 12px;
  padding: 12px; background: var(--surface);
  border: 1px solid var(--border); border-radius: 8px;
  margin-bottom: 8px; font-size: var(--t-small); line-height: 1.5;
}
.st-perm-row-main { flex: 1; min-width: 0; }
.st-perm-label { font-weight: 600; color: var(--text); }
.st-perm-detail { color: var(--muted); }
.st-capability-state,
.st-capability-change {
  padding: 12px;
  color: var(--muted);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  font-size: var(--t-small);
  line-height: 1.45;
}
.st-capability-change { margin-bottom: 10px; color: var(--text); }
.st-capability-list { display: grid; gap: 8px; }
.st-perm-hint { color: var(--muted); font-size: var(--t-small); margin-top: 4px; }
.st-capability-diff-row.is-added { border-color: color-mix(in srgb, var(--green) 45%, var(--border)); }
.st-capability-diff-row.is-removed { border-color: color-mix(in srgb, var(--danger) 45%, var(--border)); }
.st-capability-diff-kind {
  display: inline-block; margin-right: 7px; color: var(--muted);
  font-size: var(--t-small); font-weight: 600;
}
.st-capability-diff-values {
  display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px;
  margin-top: 5px; color: var(--text); font-size: var(--t-small); line-height: 1.4;
}
.st-capability-diff-arrow { color: var(--muted); }
.st-capability-diff-before { color: var(--muted); }
.st-capability-full-access {
  margin-top: 8px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface);
}
.st-capability-full-access summary {
  min-height: 44px; padding: 12px; cursor: pointer; color: var(--muted);
  font-size: var(--t-small); font-weight: 600; touch-action: manipulation;
}
.st-capability-full-access[open] summary { border-bottom: 1px solid var(--border); color: var(--text); }
.st-capability-full-access > .st-capability-list { padding: 10px; }

/* Progressive disclosure for the information that matters during review or
   troubleshooting but should not dominate everyday app browsing. Permission
   changes open this section automatically; stable access stays collapsed. */
.st-technical-details { margin: 8px 0 4px; }
.st-technical-details.is-attention {
  border-color: var(--st-line-strong);
  background: color-mix(in srgb, var(--st-tint) 6%, var(--surface));
}
.st-technical-summary {
  min-height: 58px;
  padding: 10px 0;
  cursor: pointer;
  touch-action: manipulation;
  user-select: none;
}
.st-technical-summary-main {
  color: var(--text);
  font-size: var(--t-small);
  font-weight: 600;
}
.st-technical-summary-meta {
  display: block;
  margin-top: 3px;
  color: var(--muted);
  font-size: var(--t-small);
  line-height: 1.35;
}
.st-technical-details.is-attention .st-technical-summary-meta { color: var(--text); }
.st-technical-body { padding: 8px 0 14px; }
/* A short capability tag next to each permission row. State (read / write /
   muted) rides is-* modifiers; 'no'/'none' both render muted. */
.st-perm-tag {
  flex-shrink: 0;
  padding: 2px 8px; border-radius: 999px;
  font-size: var(--t-micro); font-weight: 600;
  font-family: var(--font); letter-spacing: 0;
  background: color-mix(in srgb, var(--st-tint) 22%, transparent);
  color: var(--text);
  border: 1px solid var(--st-line-strong);
  align-self: flex-start;
}
/* The platform marks the few rows that can change Möbius itself or act for
   the owner; the Store names that plainly instead of an unexplained dot. */
.st-perm-critical {
  flex-shrink: 0; align-self: flex-start; padding: 2px 8px; border-radius: 999px;
  font-size: var(--t-micro); font-weight: 600; white-space: nowrap;
  color: var(--danger-text, var(--danger)); background: color-mix(in srgb, var(--danger) 16%, transparent);
  border: 1px solid color-mix(in srgb, var(--danger) 70%, transparent);
}
.st-perm-tag.is-read { background: color-mix(in srgb, var(--st-tint) 14%, transparent); }
.st-perm-tag.is-muted {
  background: color-mix(in srgb, var(--muted) 14%, transparent);
  color: var(--muted);
  border-color: var(--border);
}
.st-setup-card {
  padding: 12px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  font-size: var(--t-small);
  line-height: 1.5;
}
.st-setup-main { font-weight: 600; color: var(--text); }
.st-setup-note { color: var(--muted); margin-top: 4px; }
.st-setup-bottom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 10px;
}
.st-setup-meta {
  display: inline-flex;
  padding: 3px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--st-tint) 13%, transparent);
  color: var(--text);
  font-size: var(--t-small);
  font-weight: 600;
}
.st-setup-action {
  min-width: 0;
  white-space: nowrap;
  padding-inline: 12px;
}
@media (max-width: 520px) {
  .st-setup-bottom {
    align-items: flex-start;
    flex-direction: column;
  }
}
/* External-libs disclosure — a quiet note on a muted surface, dep list
   mono-formatted (not an alarming panel). */
.st-esm-note {
  padding: 12px; background: var(--surface);
  border: 1px solid var(--border); border-radius: 8px;
  font-size: var(--t-small); line-height: 1.5;
  color: var(--muted);
}
.st-esm-dep-list {
  font-family: var(--mono, monospace);
  font-size: var(--t-micro);
  color: var(--text);
  margin-top: 6px;
  word-break: break-all;
}
.st-host-warn {
  display: flex; gap: 12px; align-items: flex-start;
  padding: 12px; margin-bottom: 12px;
  background: var(--surface-2);
  border: 1px solid var(--st-line-strong); border-radius: 8px;
  font-size: var(--t-small); line-height: 1.5;
}
.st-host-warn-icon { font-size: 16px; line-height: 1.2; color: var(--text); flex-shrink: 0; }
.st-host-warn-host { font-weight: 600; color: var(--text); font-family: var(--mono, monospace); }
.st-host-warn-body { color: var(--muted); margin-top: 2px; }
.st-link { color: var(--text); text-decoration: none; }
.st-installed-note { font-size: var(--t-small); color: var(--muted); user-select: none; }
/* The "you uninstalled this app" note sits with the primary action; on a wide window it fills the space to its left. */
.st-detail-note { flex: 1; min-width: 0; display: grid; gap: 2px; font-size: var(--t-small); line-height: 1.4; }
.st-detail-note strong { color: var(--text); font-weight: 600; }
.st-detail-note span { color: var(--muted); }
/* mobius-ui:Empty v1 — keep in sync; library candidate. Diverge below the marker only. */
.st-empty {
  display: flex; flex-direction: column; align-items: center; text-align: center; gap: 8px;
  max-width: 440px; margin: 0 auto; padding: 48px 24px; color: var(--muted);
}
.st-empty-title { font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; color: var(--text); }
.st-empty-text { margin: 0; font-size: var(--t-small); line-height: 1.6; }
/* /mobius-ui:Empty */

.st-selectable-error { user-select: text; cursor: text; }

/* mobius-ui:Sheet v1 — keep in sync; library candidate. Diverge below the marker only. */
.st-scrim {
  position: absolute; inset: 0; z-index: 100;   /* absolute → stays inside the app, never over shell chrome */
  display: flex; align-items: flex-end; justify-content: center;
  padding: 16px; background: rgba(0, 0, 0, 0.5);
}
.st-sheet {
  width: 100%; max-width: 480px; max-height: 85vh; overflow-y: auto;
  padding: 24px; background: var(--surface); border: 1px solid var(--border);
  border-radius: 16px 16px 0 0; box-shadow: 0 -4px 8px rgba(0, 0, 0, 0.28);
  overscroll-behavior: contain;
}
.st-sheet-title { margin: 0 0 12px; font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; }
.st-sheet-body { margin: 0 0 16px; font-size: var(--t-small); line-height: 1.5; color: var(--muted); }
.st-sheet-actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 24px; }
/* /mobius-ui:Sheet */
/* Dialogs sit outside .st-scroll, so they need its word wrapping too. */
.st-scrim { overflow-wrap: break-word; }

/* mobius-ui:Button v1 — keep in sync; library candidate. Diverge below the marker only. */
/* Möbius's question-card Submit: 36px, 9px corners, one neutral fill. */
.st-btn {
  position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  width: fit-content; max-width: 100%; min-height: var(--card-action-height, 36px); padding: 0 var(--card-action-pad, 16px);
  border: 1px solid var(--btn-edge, color-mix(in srgb, var(--text) 12%, transparent));
  border-radius: var(--card-action-radius, 9px);
  background: var(--btn-fill, var(--surface-2)); color: var(--text);
  font: 600 var(--t-small)/1.2 var(--font); white-space: nowrap; cursor: pointer;
  transition: background 0.14s ease, border-color 0.14s ease, transform 0.1s ease;
  touch-action: manipulation; user-select: none;
}
/* A 44px touch target around the 36px button (Library rows draw a chevron in ::after). */
@media (any-pointer: coarse) {
  :is(.st-btn:not(.st-lib-action), .st-dbtn, .st-toast-btn, .st-publish-pill, .st-community-withdraw-actions button, .st-flow-main, .st-flow-quiet)::after {
    content: ''; position: absolute; inset: -5px 0;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .st-btn:not(:disabled):active { transform: scale(0.97); }
}
.st-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.st-btn:disabled { opacity: 0.5; cursor: default; pointer-events: none; }
.st-btn-primary { min-width: var(--card-action-min-width, 104px); }
@media (hover: hover) {
  .st-btn-primary:hover { filter: brightness(0.94); }
  .st-btn-secondary:hover { border-color: color-mix(in srgb, var(--st-tint) 40%, var(--border)); }
  .st-btn-ghost:hover { background: color-mix(in srgb, var(--st-tint) 10%, transparent); color: var(--text); }
}
.st-btn-secondary { background: transparent; border-color: var(--border); }
.st-btn-ghost { background: transparent; border-color: transparent; color: var(--muted); }
.st-btn-danger { background: var(--danger-fill, var(--danger)); border-color: transparent; color: var(--accent-fg); }
.st-btn-icon { width: 44px; padding: 0; border-radius: 8px; font-size: 18px; }
/* /mobius-ui:Button */

/* mobius-ui:Toast v1 — keep in sync; library candidate. */
.st-toast {
  position: absolute; left: 16px; right: 16px; bottom: 16px; z-index: 200;   /* absolute → inside the app */
  display: flex; align-items: center; gap: 12px; padding: 12px 16px;
  background: var(--surface); border: 1px solid var(--st-line-strong); border-radius: 12px;
  font-size: var(--t-small); line-height: 1.5; box-shadow: 0 4px 8px rgba(0, 0, 0, 0.32);
  box-sizing: border-box;
}
.st-toast.is-success { border-color: var(--green); }
.st-toast.is-error { border-color: var(--danger); }
.st-toast-msg { flex: 1; user-select: text; cursor: text; }
.st-toast-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.st-toast-btn {
  position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  width: fit-content; max-width: 100%; min-height: var(--card-action-height, 36px); padding: 0 var(--card-action-pad, 16px);
  border: 1px solid var(--btn-edge, color-mix(in srgb, var(--text) 12%, transparent));
  border-radius: var(--card-action-radius, 9px);
  background: var(--btn-fill, var(--surface-2)); color: var(--text);
  font: 600 var(--t-small)/1.2 var(--font); white-space: nowrap; cursor: pointer;
  flex-shrink: 0;
  touch-action: manipulation; user-select: none;
}
.st-toast-btn-secondary { background: transparent; border-color: var(--border); }
@media (prefers-reduced-motion: no-preference) {
  .st-toast-btn:active { opacity: 0.8; transform: scale(0.97); }
}
@media (max-width: 520px) {
  .st-notice-row {
    align-items: stretch;
    flex-direction: column;
  }
  .st-notice-action {
    align-self: flex-start;
  }
  .st-toast {
    flex-direction: column;
    align-items: stretch;
  }
  .st-toast-actions {
    justify-content: flex-end;
  }
}
/* /mobius-ui:Toast */

/* Desktop/web: the phone layout is fluid + left-aligned, which leaves a
   wide empty right gutter on a large window. Cap the content measure and
   center it so the grid, forms, banner, errors, and detail view stay
   comfortably sized and intentional on wide screens. The grid floor also
   bumps so cards don't get over-dense. */
@media (min-width: 720px) {
  .st-title-row {
    max-width: var(--st-rail);
    margin-inline: auto;
  }
  .st-scroll > * {
    max-width: 840px;
    margin-inline: auto;
  }
  .st-scroll.is-browse > * { max-width: var(--st-rail); }
  .st-scroll.is-library > * { max-width: var(--st-rail); }
  .st-scroll.is-detail > * { max-width: var(--st-rail); }
  .st-sheet {
    border-radius: 16px;
  }
  .st-toast {
    left: 50%;
    right: auto;
    width: max-content;
    min-width: min(420px, calc(100% - 32px));
    max-width: min(720px, calc(100% - 32px));
    transform: translateX(-50%);
  }
}

/* Publishing is one compact choose → review → publish journey. */
/* Publishing shares the Store's content rail, one left edge. */
.st-publisher { width: min(100%, var(--st-rail)); max-width: none !important; margin-inline: auto; }
.st-publish-heading {
  display: flex; align-items: flex-start; justify-content: space-between; gap: 24px;
  margin: 4px 0 22px; padding: 22px 0 18px; border-bottom: 1px solid var(--border);
}
.st-publish-heading h2 { margin: 0 0 8px; font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; }
.st-publish-heading p { margin: 0; max-width: 46ch; color: var(--muted); font-size: var(--t-body); line-height: 1.5; }
.st-publish-path { display: flex; flex-wrap: wrap; gap: 8px 24px; margin: 16px 0 0; padding: 0; list-style: none; color: var(--text); font-size: var(--t-small); font-weight: 600; counter-reset: publish-step; }
.st-publish-path li { position: relative; counter-increment: publish-step; }
.st-publish-path li::before { content: counter(publish-step); display: inline-grid; place-items: center; width: 20px; height: 20px; margin-right: 7px; border: 1px solid var(--border); border-radius: 50%; color: var(--muted); font-size: 12px; }
.st-publish-heading-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 8px; }
/* In Library's Your apps tab the tab names the page, so its actions are one
   quiet row under the tabs rather than a second page heading. */
.st-publish-connection {
  min-height: 32px; display: inline-flex; align-items: center; padding: 6px 10px; border-radius: 999px;
  color: var(--muted); background: var(--surface); border: 1px solid var(--border); font-size: var(--t-small); font-weight: 600;
}
.st-publish-connection.is-ready { color: var(--green-text, var(--green)); border-color: color-mix(in srgb, var(--green) 32%, var(--border)); }
.st-publish-connection-action { cursor: pointer; color: var(--text); border-color: color-mix(in srgb, var(--st-tint) 45%, var(--border)); font-family: inherit; }
.st-publish-connection-action:hover { background: color-mix(in srgb, var(--st-tint) 10%, var(--surface)); }
.st-publish-setup { display: flex; align-items: center; gap: 12px; padding: 14px; border: 1px solid var(--border); border-radius: 16px; background: var(--surface); }
.st-publish-setup > div { flex: 1; min-width: 0; display: grid; gap: 4px; }
.st-publish-setup span { color: var(--muted); font-size: var(--t-small); line-height: 1.4; }
.st-publish-search { width: min(260px, 42vw); min-height: 42px; display: flex; align-items: center; gap: 8px; padding: 0 12px; border: 1px solid var(--border); border-radius: 12px; color: var(--muted); background: var(--surface); }
.st-publish-search:focus-within { border-color: var(--focus-edge, color-mix(in srgb, var(--text) 40%, var(--border))); box-shadow: 0 0 0 1px var(--focus-edge, color-mix(in srgb, var(--text) 40%, var(--border))); }
.st-publish-search input { width: 100%; min-width: 0; border: 0; outline: 0; color: var(--text); background: transparent; font: inherit; font-size: var(--t-small); }
.st-publish-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 22px; }
.st-publish-more { margin-top: 12px; }
.st-publish-more > summary {
  min-height: 44px; display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 0 12px; color: var(--muted); border: 1px solid var(--border); border-radius: 12px;
  background: var(--surface); font-size: var(--t-small); font-weight: 600; cursor: pointer; list-style: none;
}
.st-publish-more > summary::-webkit-details-marker { display: none; }
.st-publish-more > summary small { min-width: 24px; height: 24px; display: grid; place-items: center; border-radius: 999px; background: var(--surface-2, var(--bg)); }
.st-publish-more[open] > summary { margin-bottom: 8px; }
.st-publish-row {
  display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 12px;
  min-height: 78px; padding: 12px 0; border: 0; border-bottom: 1px solid var(--border); border-radius: 0; background: transparent;
}
.st-publish-row-copy { min-width: 0; display: grid; gap: 4px; }
.st-publish-row-copy h3 { margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--t-body); }
.st-publish-row-copy p { margin: 0; color: var(--muted); font-size: var(--t-small); line-height: 1.4; }
.st-publish-row-copy span { color: var(--muted); font-size: var(--t-small); }
.st-publish-row-copy .st-publish-row-message { display: block; margin-top: 4px; color: var(--danger-text, var(--danger)); }
.st-publish-icon { position: relative; width: 48px; height: 48px; border-radius: 12px; overflow: hidden; display: grid; place-items: center; color: var(--muted); background: var(--surface-2, var(--bg)); font-weight: 700; }
.st-publish-icon img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.st-listing-review-top { min-height: 50px; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.st-listing-review-top > span { color: var(--muted); font-size: var(--t-small); }
.st-listing-loading { min-height: 260px; display: grid; place-items: center; color: var(--muted); }
.st-listing-incomplete { min-height: 220px; padding: 28px; display: flex; align-items: center; justify-content: center; gap: 16px; color: var(--muted); text-align: left; }
.st-listing-incomplete > div { display: grid; gap: 4px; max-width: 440px; }
.st-listing-incomplete strong { color: var(--text); font-size: var(--t-body); }
.st-listing-agent { justify-self: start; margin-top: 8px; }
.st-listing-incomplete span { font-size: var(--t-small); line-height: 1.45; }
.st-publish-needs { margin: 0; color: var(--muted); font-size: var(--t-small); line-height: 1.45; }
.st-listing-work { display: grid; gap: 20px; padding-top: 8px; }
.st-listing-work > .st-listing-agent { margin: 0; }

.st-find-sent { font-size: var(--t-small); }
.st-find-sent > summary { display: list-item; min-height: 44px; align-content: center; color: var(--muted); font-weight: 600; cursor: pointer; }
.st-find-sent form { display: grid; justify-items: start; gap: 12px; max-width: 520px; }
.st-find-sent .st-publish-field { width: 100%; }
.st-find-sent p { margin: 0; color: var(--muted); line-height: 1.45; }
.st-find-sent p[role="status"] { color: var(--text); }
.st-find-sent p[role="status"]:empty { display: none; }
.st-find-sent .st-btn[aria-disabled="true"] { opacity: .55; cursor: default; }

.st-checklist { border: 1px solid var(--border); border-radius: 16px; background: var(--bg); overflow: hidden; }
.st-checklist-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 14px 16px; border-bottom: 1px solid var(--border); }
.st-checklist-head > div { display: grid; gap: 4px; }
.st-checklist-head strong { font-size: var(--t-body); }
.st-checklist-head span { color: var(--muted); font-size: var(--t-small); }
.st-checklist-head .st-btn { display: inline-flex; align-items: center; gap: 8px; }
.st-checklist ul { list-style: none; margin: 0; padding: 4px 0; }
.st-checklist li { display: grid; grid-template-columns: 20px minmax(0, 1fr) auto; align-items: start; gap: 12px; padding: 10px 16px; }
.st-check-icon { color: var(--muted); margin-top: 1px; }
.st-check-icon.is-done { color: var(--st-link); }
.st-checklist li > div { display: grid; gap: 2px; min-width: 0; }
.st-check-label { font-size: var(--t-small); font-weight: 600; }
.st-check-label small { color: var(--muted); font-weight: 600; }
.st-checklist li.is-done .st-check-label { color: var(--muted); font-weight: 600; }
.st-check-note { color: var(--muted); font-size: var(--t-small); line-height: 1.4; }
.st-check-agent {
  min-height: var(--card-action-height, 36px); padding: 0 var(--card-action-pad, 16px); border-radius: var(--card-action-radius, 9px);
  font: 600 var(--t-small)/1.2 var(--font);
  color: var(--st-link); background: var(--btn-fill, var(--surface-2));
  border: 1px solid var(--btn-edge, color-mix(in srgb, var(--text) 12%, transparent)); cursor: pointer; white-space: nowrap;
}
/* aria-disabled keeps focus on a button that is only waiting. */
.st-check-agent:disabled, .st-check-agent[aria-disabled="true"] { opacity: .55; cursor: default; }
.st-checklist-head > .st-checklist-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.st-agent-status { display: inline-flex; align-items: center; gap: 8px; }
.st-check-agent.is-working { display: inline-flex; align-items: center; gap: 7px; color: var(--text); border-style: dashed; }
.st-agent-pulse {
  flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--accent);
  box-shadow: 0 0 0 0 color-mix(in srgb, var(--accent) 45%, transparent);
}
@media (prefers-reduced-motion: no-preference) {
  .st-agent-pulse { animation: st-agent-pulse 1.6s ease-out infinite; }
}
@keyframes st-agent-pulse {
  0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--accent) 45%, transparent); }
  100% { box-shadow: 0 0 0 8px transparent; }
}
.st-edit-held { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 12px; font-size: var(--t-small); color: var(--text); }
.st-edit-held img { width: 64px; height: 64px; object-fit: cover; border-radius: 10px; }
.st-edit-held span { flex: 1 1 180px; }
.st-agent-conflicts { display: grid; gap: 10px; }
.st-agent-conflict {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  padding: 12px 14px; border-radius: 14px; background: var(--surface);
  border: 1px solid color-mix(in srgb, var(--st-tint) 30%, var(--border));
}
.st-agent-conflict > div:first-child { display: grid; gap: 3px; min-width: 0; flex: 1 1 260px; }
.st-agent-conflict strong { font-size: var(--t-small); }
.st-agent-conflict span { color: var(--muted); font-size: var(--t-small); }
.st-agent-conflict q { font-size: var(--t-small); line-height: 1.45; overflow-wrap: anywhere; }
.st-agent-conflict-actions { display: flex; align-items: center; gap: 12px; }

.st-listing-editor { display: grid; gap: 20px; }
.st-edit-identity { display: flex; align-items: center; gap: 16px; }
.st-edit-identity > div:last-child { display: grid; gap: 2px; }
.st-edit-identity strong { font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; }
.st-edit-icon { width: 60px; height: 60px; flex: none; display: grid; place-items: center; overflow: hidden; border-radius: 16px; border: 1px solid var(--border); background: var(--bg); color: var(--muted); }
.st-edit-icon img { width: 100%; height: 100%; object-fit: cover; }
.st-link-btn { justify-self: start; display: inline-flex; align-items: center; min-height: 32px; padding: 0; border: 0; background: none; color: var(--st-link); font: inherit; font-size: var(--t-small); font-weight: 600; text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
.st-link-btn:disabled { opacity: .55; cursor: default; }
.st-edit-field { display: grid; gap: 8px; margin: 0; padding: 0; border: 0; min-width: 0; }
.st-edit-label { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; width: 100%; padding: 0; font-size: var(--t-small); font-weight: 600; }
.st-edit-label small { color: var(--muted); font-weight: 600; margin-right: auto; margin-left: 6px; }
.st-edit-count { color: var(--muted); font-size: var(--t-small); font-weight: 600; font-variant-numeric: tabular-nums; }
.st-edit-count.is-over { color: var(--danger-text, var(--danger)); }
.st-edit-field input, .st-edit-field textarea, .st-edit-shot input {
  width: 100%; min-height: 44px; padding: 10px 12px; border-radius: 12px; font: inherit; font-size: var(--t-small);
  color: var(--text); background: var(--bg); border: 1px solid var(--border);
}
.st-edit-field textarea { resize: vertical; line-height: 1.5; min-height: 120px; }
.st-edit-field input:focus-visible, .st-edit-field textarea:focus-visible, .st-edit-shot input:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--accent) 60%, transparent); outline-offset: 1px; border-color: var(--focus-edge, color-mix(in srgb, var(--text) 40%, var(--border)));
}
.st-edit-hint { margin: -2px 0 2px; color: var(--muted); font-size: var(--t-small); line-height: 1.4; }
.st-edit-shots { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(200px, 240px); gap: 12px; overflow-x: auto; padding-bottom: 4px; scroll-snap-type: x proximity; }
.st-edit-shot { display: grid; gap: 8px; align-content: start; scroll-snap-align: start; }
.st-edit-shot input { min-height: 40px; font-size: var(--t-small); }
.st-edit-shot-image, .st-edit-hero { position: relative; overflow: hidden; border-radius: 12px; border: 1px solid var(--border); background: var(--bg); }
.st-edit-shot-image { aspect-ratio: 10 / 16; display: grid; place-items: center; }
.st-edit-shot-image img, .st-edit-hero img { display: block; width: 100%; height: 100%; object-fit: cover; }
.st-edit-shot-image span { padding: 12px; color: var(--muted); font-size: var(--t-micro); text-align: center; }
.st-edit-hero { aspect-ratio: 16 / 7; }
.st-edit-remove {
  position: absolute; top: 8px; right: 8px; width: 36px; height: 36px; display: grid; place-items: center;
  border-radius: 999px; border: 0; color: #fff; background: rgba(0, 0, 0, .55); cursor: pointer;
}
.st-edit-remove:disabled { opacity: .5; cursor: default; }
.st-edit-add {
  min-height: 120px; display: grid; place-items: center; align-content: center; gap: 6px; padding: 12px;
  aspect-ratio: 10 / 16; border-radius: 12px; border: 1.5px dashed var(--border); background: transparent;
  color: var(--muted); font: inherit; font-size: var(--t-small); font-weight: 600; cursor: pointer;
}
.st-edit-add.is-wide { aspect-ratio: 16 / 5; width: 100%; }
.st-edit-add:disabled { opacity: .55; cursor: default; }
.st-visually-hidden, .st-edit-field input.st-visually-hidden { position: absolute; width: 1px; height: 1px; min-height: 0; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
.st-file-picker { position: relative; cursor: pointer; }
.st-file-picker.is-disabled { opacity: .55; cursor: default; }
.st-file-picker:focus-within { outline: 2px solid color-mix(in srgb, var(--accent) 60%, transparent); outline-offset: 2px; }
.st-edit-error { margin: 0; color: var(--danger-text, var(--danger)); font-size: var(--t-small); }
.st-edit-actions {
  position: sticky; bottom: 0; z-index: 1; display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 12px 0; border-top: 1px solid var(--border);
  background: color-mix(in srgb, var(--bg) 94%, transparent); backdrop-filter: blur(8px);
}
/* It sticks above the page's own bottom padding; this covers what would show there. */
.st-edit-actions::after { content: ""; position: absolute; inset: 100% 0 auto; height: max(16px, env(safe-area-inset-bottom)); background: var(--bg); }
.st-edit-actions > span { color: var(--muted); font-size: var(--t-small); line-height: 1.4; }
.st-edit-actions .st-btn { flex: none; }

/* Publish: the listing's license choice. Whole-card radios, so each is an
   easy target and its one-line meaning reads with the name. */
.st-license-options { display: grid; gap: 8px; margin-top: 8px; }
.st-license-option {
  position: relative; display: flex; align-items: flex-start; gap: 12px; min-height: 44px; padding: 12px 14px;
  border: 1px solid var(--border); border-radius: 14px; background: var(--surface); color: var(--text); cursor: pointer;
  transition: border-color .15s ease, background-color .15s ease;
}
.st-license-option input { flex: 0 0 auto; width: 18px; height: 18px; margin: 2px 0 0; accent-color: var(--accent); cursor: pointer; }
.st-license-option:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
.st-license-option.is-active { border-color: var(--st-line-strong); background: color-mix(in srgb, var(--st-tint) 8%, var(--surface)); }
@media (hover: hover) { .st-license-option:not(.is-active):hover { background: var(--surface-2, var(--surface)); } }
.st-license-copy { display: grid; gap: 3px; min-width: 0; }
.st-license-title { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; font: 600 var(--t-body)/1.3 var(--font); }
.st-license-badge { white-space: nowrap; padding: 2px 8px; border-radius: 999px; background: color-mix(in srgb, var(--st-tint) 14%, transparent); color: var(--st-link); font: 600 var(--t-micro)/1.5 var(--font); }
.st-license-summary { color: var(--muted); font: 400 var(--t-small)/1.45 var(--font); }
.st-edit-hint.is-needed { color: var(--text); font-weight: 600; }
.st-license-refusal { display: grid; gap: 4px; margin-top: 8px; }
.st-edit-license .st-edit-hint { overflow-wrap: anywhere; }
@media (prefers-reduced-motion: reduce) { .st-license-option { transition: none; } }

@media (hover: hover) {
  .st-check-agent:hover:not(:disabled, [aria-disabled="true"]) { background: color-mix(in srgb, var(--st-tint) 8%, var(--btn-fill, var(--surface-2))); }
  .st-edit-add:hover:not(:disabled) { border-color: var(--st-line-strong); color: var(--st-link); }
}
@media (max-width: 680px) {
  .st-checklist-actions { width: 100%; }
}
@media (max-width: 480px) {
  .st-checklist li { grid-template-columns: 20px minmax(0, 1fr); }
  .st-checklist li > :nth-child(3) { grid-column: 2; justify-self: start; }
  .st-checklist li > :nth-child(3):empty { display: none; }
}
.st-publish-advanced { margin-top: 24px; }

@media (max-width: 680px) {
  .st-publish-heading { flex-direction: column; }
  .st-publisher.is-reviewing .st-publish-heading { gap: 16px; margin-bottom: 18px; padding: 12px 0 14px; }
  .st-publisher.is-reviewing .st-publish-heading h2 { font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; }
  .st-publisher.is-reviewing .st-publish-path { gap: 8px 16px; margin-top: 12px; }
  .st-publish-heading-actions { justify-content: flex-start; }
  .st-publish-search { width: 100%; }
  .st-publish-list { grid-template-columns: 1fr; }
  .st-publish-row { grid-template-columns: auto minmax(0, 1fr); }
  .st-publish-row > .st-btn { grid-column: 1 / -1; }
}

/* Spotlight: the Store's top carousel. One app at a time, story-style
   progress segments inside the art (the running segment's end advances it),
   pausable, swipeable, and still under
   reduced motion. */
.st-spotlights { min-width: 0; }
.st-spotlight-stage { position: relative; min-width: 0; touch-action: pan-y; }
.st-spotlight-slide {
  position: relative; min-height: clamp(300px, 30vw, 400px); overflow: hidden;
  border: 1px solid var(--border);
  border-radius: inherit;
}
.st-spotlight-stage { isolation: isolate; overflow: hidden; border-radius: 20px; background: var(--surface-2); }
.st-spotlight-art { position: absolute; inset: 0; background: var(--surface-2); transition: opacity .55s ease; }
.st-spotlight-art.is-pending { opacity: 0; }
.st-spotlight-slide-image { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.st-spotlight-slide-shade {
  position: absolute; inset: 0;
  background:
    linear-gradient(90deg, rgba(3,5,8,.9) 0%, rgba(3,5,8,.56) 44%, rgba(3,5,8,.06) 80%),
    linear-gradient(0deg, rgba(3,5,8,.96) 0%, rgba(3,5,8,.70) 32%, transparent 76%);
}
.st-spotlight-slide-copy {
  position: absolute; z-index: 1;
  left: clamp(22px, 4vw, 48px); right: clamp(22px, 4vw, 48px); bottom: clamp(24px, 4vw, 48px);
  display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: end; gap: 16px;
  color: white;
}
.st-spotlight-slide-copy .st-icon-wrap { width: 60px; height: 60px; border-radius: 16px; box-shadow: 0 12px 30px #0009; }
.st-spotlight-slide-text { min-width: 0; }
.st-spotlight-kicker {
  display: block; margin-bottom: 7px; color: rgba(255, 255, 255, .78);
  font-size: var(--t-small); font-weight: 600;
}
.st-spotlight-slide-copy h3 { margin: 0 0 7px; font: 700 var(--t-display)/1.05 var(--font); letter-spacing: -.035em; }
.st-spotlight-slide-copy p { margin: 0; max-width: 42ch; color: rgba(255,255,255,.8); font-size: var(--t-body); line-height: 1.42; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; }
/* Explore: the question-card button as light glass on the dark artwork. */
.st-spotlight-open {
  align-self: end; min-height: 36px; padding: 0 16px; border: 1px solid rgba(255,255,255,.26); border-radius: 999px;
  color: #fff; background: rgba(255,255,255,.16); font: 600 var(--t-small)/1.2 var(--font); cursor: pointer;
  -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px);
}
@media (hover: hover) { .st-spotlight-open:hover { background: rgba(255,255,255,.24); } }
.st-spotlights:not(.is-resumed):focus-within .st-spotlight-fill { animation-play-state: paused; }
@media (hover: hover) {
  .st-spotlights:not(.is-resumed):hover .st-spotlight-fill { animation-play-state: paused; }
}

.st-spotlight-pagination {
  position: absolute; z-index: 2; top: 12px; left: 16px; right: 12px;
  display: flex; align-items: center; gap: 6px;
}
.st-spotlight-pagination > button:not(.st-spotlight-toggle) {
  flex: 1 1 0; min-width: 0; height: 32px; padding: 0; display: flex; align-items: center;
  border: 0; border-radius: 8px; background: transparent; cursor: pointer;
}
.st-spotlight-pagination button:focus-visible { outline: 2px solid #fff; outline-offset: 1px; }
.st-spotlight-track {
  position: relative; display: block; width: 100%; height: 3px; overflow: hidden;
  border-radius: 4px; background: rgba(255,255,255,.28);
}
.st-spotlight-pagination .is-seen .st-spotlight-track,
.st-spotlight-pagination .is-active .st-spotlight-track:not(:has(.st-spotlight-fill)) { background: rgba(255,255,255,.9); }
.st-spotlight-fill {
  position: absolute; inset: 0; display: block; border-radius: 4px; background: #fff; transform-origin: left center;
  animation: st-spot-fill 6s linear forwards;
}
.st-spotlight-fill.is-paused { animation-play-state: paused; }
@keyframes st-spot-fill { from { transform: scaleX(0); } to { transform: scaleX(1); } }
.st-spotlight-toggle {
  flex: 0 0 auto; width: 32px; height: 32px; margin-left: 4px; display: grid; place-items: center; padding: 0;
  border: 0; border-radius: 50%; color: #fff; background: rgba(8,8,12,.5); backdrop-filter: blur(10px); cursor: pointer;
}
.st-spotlight-toggle:hover { background: rgba(8,8,12,.72); }
.st-spotlight-toggle[aria-pressed="true"] { color: #0c0c10; background: #fff; }
.st-spotlight-arrow {
  position: absolute; z-index: 2; top: 50%; width: 42px; height: 42px; margin-top: -21px; display: grid; place-items: center;
  border: 0; border-radius: 50%; color: #fff; background: rgba(8,8,12,.5); backdrop-filter: blur(10px);
  cursor: pointer; opacity: 0; transition: opacity .2s ease, background .2s ease;
}
.st-spotlight-arrow.is-prev { left: 12px; }
.st-spotlight-arrow.is-next { right: 12px; }
.st-spotlight-stage:hover .st-spotlight-arrow,
.st-spotlight-arrow:focus-visible { opacity: 1; }
.st-spotlight-arrow:hover { background: rgba(8,8,12,.75); }
@media (hover: none) { .st-spotlight-arrow { display: none; } }
@media (max-width: 720px) {
  .st-spotlight-slide { min-height: 340px; }
}
@media (max-width: 460px) {
  .st-spotlight-slide { min-height: 320px; border-radius: 20px; }
  .st-spotlight-slide-shade { background: linear-gradient(0deg, rgba(3,5,8,.98) 0%, rgba(3,5,8,.74) 50%, rgba(3,5,8,.10) 100%); }
  .st-spotlight-slide-copy {
    left: 16px; right: 16px; bottom: 16px; gap: 12px;
    grid-template-columns: auto minmax(0, 1fr); grid-template-areas: "icon text" "open open";
  }
  .st-spotlight-slide-copy > .st-icon-wrap { grid-area: icon; align-self: end; width: 50px; height: 50px; border-radius: 12px; }
  .st-spotlight-slide-text { grid-area: text; }
  .st-spotlight-slide-copy .st-spotlight-open { grid-area: open; justify-self: start; }
  .st-spotlight-slide-copy h3 { margin-bottom: 5px; }
  .st-spotlight-slide-copy p { -webkit-line-clamp: 2; font-size: var(--t-body); }
}

.st-picks { min-width: 0; }
.st-picks-grid {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px;
}
.st-catalog-sections.is-editorial { gap: 32px; }

/* Browse rows carry enough value copy to compare apps without spending the
   height of a tile. They are separate from Library's maintenance rows. */
.st-card.is-editorial-row {
  display: grid; grid-template-columns: auto minmax(0, 1fr) auto;
  grid-template-rows: auto auto auto; align-items: center;
  min-height: 108px; padding: 14px; column-gap: 13px; row-gap: 2px; text-align: left;
}
.st-card.is-editorial-row .st-icon-slot { grid-column: 1; grid-row: 1 / span 3; margin: 0; }
.st-card.is-editorial-row .st-icon-wrap { width: 54px; height: 54px; border-radius: 16px; }
.st-card.is-editorial-row .st-card-open { grid-column: 2; grid-row: 1; align-self: end; min-height: 0; margin: 0; text-align: left; font-size: var(--t-body); font-weight: 600; }
.st-card.is-editorial-row .st-card-desc {
  grid-column: 2; grid-row: 2; display: -webkit-box; min-height: 18px; margin: 2px 0 0;
  overflow: hidden; color: var(--muted); text-align: left; line-height: 1.35;
  -webkit-box-orient: vertical; -webkit-line-clamp: 2;
}
.st-card.is-editorial-row .st-card-state-row { grid-column: 2; grid-row: 3; justify-content: flex-start; min-height: 18px; margin: 2px 0 0; }
.st-card.is-editorial-row .st-card-status-row { grid-column: 3; grid-row: 1 / span 3; align-self: center; margin: 0; }
.st-card.is-editorial-row .st-card-inline-error { grid-column: 1 / -1; grid-row: 4; }

/* Library rows scan like a system update centre rather than a second Store grid. */
.st-card.is-list {
  display: grid; grid-template-columns: auto minmax(0, 1fr) auto; grid-template-rows: auto auto;
  align-items: center; column-gap: 14px; row-gap: 3px; min-height: 72px; padding: 11px 12px; text-align: left;
}
.st-catalog-sections.is-list { gap: 24px; }
.st-card.is-list .st-icon-slot { grid-column: 1; grid-row: 1 / span 2; margin: 0; }
.st-card.is-list .st-icon-wrap { width: 52px; height: 52px; border-radius: 12px; }
.st-card.is-list .st-card-open { grid-column: 2; grid-row: 1; align-self: end; margin: 0; text-align: left; }
.st-card.is-list .st-card-state-row { grid-column: 2; grid-row: 2; justify-content: flex-start; min-height: 18px; margin: 0; }
.st-card.is-list .st-card-desc { display: none; }
.st-card.is-list .st-card-status-row { grid-column: 3; grid-row: 1 / span 2; align-self: center; margin: 0; }
.st-card.is-list .st-card-status-row { display: flex; gap: 8px; align-items: center; justify-content: flex-end; flex-wrap: wrap; }
.st-card.is-list .st-card-inline-error { grid-column: 1 / -1; grid-row: 3; }

/* Listing-led detail pages put imagery and product value before prose. */
.st-detail-gallery {
  display: grid; grid-auto-flow: column; grid-auto-columns: min(86%, 670px); gap: 12px;
  margin-block: 0 22px; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none;
}
.st-detail-gallery.is-single { grid-auto-columns: 100%; }
.st-detail-gallery::-webkit-scrollbar { display: none; }
.st-detail-gallery figure { margin: 0; overflow: hidden; scroll-snap-align: start; border: 1px solid var(--border); border-radius: 16px; background: var(--surface); }
.st-detail-gallery-image,
.st-detail-gallery .st-store-image-placeholder { display: block; width: 100%; aspect-ratio: auto; object-fit: cover; object-position: top center; }
.st-detail-gallery .st-store-image-placeholder { aspect-ratio: 5 / 3; background: var(--surface-2, var(--surface)); }
.st-detail-gallery figcaption { padding: 9px 12px; color: var(--muted); border-top: 1px solid var(--border); font-size: var(--t-small); font-weight: 600; }

@media (max-width: 720px) {
  .st-picks-grid { grid-template-columns: 1fr; }
}
@media (max-width: 460px) {
  .st-card.is-editorial-row { grid-template-columns: 50px minmax(0, 1fr) auto; min-height: 108px; padding: 12px; column-gap: 11px; }
  .st-card.is-editorial-row .st-icon-slot { grid-row: 1 / span 3; }
  .st-card.is-editorial-row .st-icon-wrap { width: 48px; height: 48px; border-radius: 12px; }
  .st-card.is-editorial-row .st-card-status-row { grid-column: 3; grid-row: 1 / span 3; width: auto; margin: 0; }
  .st-card.is-editorial-row .st-card-inline-error { grid-row: 4; }
}

/* Hosted Spotlight editing stays inside publishing: the same reviewed GitHub
   identity that can publish apps can see this panel only when the Host grants
   its explicit Store-editor role. */
.st-spotlight-editor {
  display: grid; gap: 16px; padding: clamp(16px, 3vw, 24px);
  border: 1px solid color-mix(in srgb, var(--st-tint) 34%, var(--border));
  border-radius: 20px; background: color-mix(in srgb, var(--st-tint) 5%, var(--surface));
}
.st-spotlight-editor-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; }
.st-spotlight-editor-head h3 { margin: 4px 0 6px; font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; }
.st-spotlight-editor-head p { max-width: 58ch; margin: 0; color: var(--muted); font-size: var(--t-small); line-height: 1.5; }
.st-spotlight-revision {
  flex: 0 0 auto; padding: 7px 10px; border: 1px solid var(--border); border-radius: 999px;
  color: var(--muted); background: var(--bg); font: 600 var(--t-small)/1 var(--mono, monospace);
}
.st-spotlight-editor-list { display: grid; gap: 8px; }
.st-spotlight-editor-row {
  display: grid; grid-template-columns: 76px minmax(0, 1fr) auto; align-items: center; gap: 12px;
  min-width: 0; padding: 9px; border: 1px solid var(--border); border-radius: 16px; background: var(--bg);
}
.st-spotlight-editor-preview {
  display: grid; place-items: center; width: 76px; height: 54px; overflow: hidden;
  border-radius: 12px; background: var(--surface-2, var(--surface));
}
.st-spotlight-editor-preview > img,
.st-spotlight-editor-preview > .st-store-image-placeholder { width: 100%; height: 100%; object-fit: cover; }
.st-spotlight-editor-preview .st-icon-wrap { width: 42px; height: 42px; border-radius: 12px; }
.st-spotlight-editor-copy { min-width: 0; }
.st-spotlight-editor-copy strong,
.st-spotlight-editor-copy span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.st-spotlight-editor-copy strong { margin-bottom: 3px; font-size: var(--t-small); }
.st-spotlight-editor-copy span { color: var(--muted); font-size: var(--t-small); }
.st-spotlight-editor-actions { display: flex; align-items: center; gap: 4px; }
.st-spotlight-editor-actions button,
.st-spotlight-upload {
  min-height: var(--card-action-height, 36px); padding: 0 10px; border: 1px solid var(--border); border-radius: var(--card-action-radius, 9px);
  color: var(--text); background: var(--surface); font: 600 var(--t-small)/1 var(--font); cursor: pointer;
}
.st-spotlight-editor-actions button svg { width: 16px; height: 16px; }
.st-spotlight-editor-actions button:disabled { opacity: .42; cursor: default; }
.st-spotlight-editor-actions .is-remove { color: var(--muted); }
.st-spotlight-upload { position: relative; display: inline-grid; place-items: center; overflow: hidden; }
.st-spotlight-upload input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.st-spotlight-upload:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
.st-spotlight-editor-add { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.st-spotlight-editor-add select {
  flex: 0 1 auto; min-width: 0; max-width: min(100%, 320px); min-height: 36px; padding: 0 12px; border: 1px solid var(--border);
  border-radius: 9px; color: var(--text); background: var(--bg); font: 600 var(--t-small)/1 var(--font);
}
/* The browser's own arrow sits against the edge whatever the padding, so draw one. */
.st-spotlight-editor-add select { appearance: none; padding-right: 30px; background-image: linear-gradient(45deg, transparent 43%, var(--muted) 43% 57%, transparent 57%), linear-gradient(135deg, transparent 43%, var(--muted) 43% 57%, transparent 57%); background-position: right 17px center, right 12px center; background-size: 6px 6px; background-repeat: no-repeat; }
.st-spotlight-editor-publish { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding-top: 4px; }
@media (hover: hover) {
  .st-spotlight-editor-actions button:not(:disabled):hover,
  .st-spotlight-upload:hover { border-color: color-mix(in srgb, var(--st-tint) 55%, var(--border)); }
}
@media (max-width: 720px) {
  .st-spotlight-editor-head,
  .st-spotlight-editor-publish { align-items: stretch; flex-direction: column; }
  .st-spotlight-revision { align-self: flex-start; }
  .st-spotlight-editor-row { grid-template-columns: 64px minmax(0, 1fr); }
  .st-spotlight-editor-preview { width: 64px; height: 50px; }
  .st-spotlight-editor-actions { grid-column: 1 / -1; display: grid; grid-template-columns: auto auto 1fr auto; }
  .st-spotlight-editor-add select { font-size: var(--t-body); }
  .st-spotlight-editor-publish .st-btn { align-self: flex-end; }
}
/* mobius-ui:CenteredRail v1 */
@media (min-width: 900px) {
  .st-header { width: min(100%, calc(var(--st-rail) + 32px)); margin-inline: auto; padding-inline: 16px; }
}
/* /mobius-ui:CenteredRail */

/* Compact catalogue grammar: shared by each discovery shelf and full view. */
.st-card.is-compact, .st-card.is-list {
  display: grid; grid-template-columns: 62px minmax(0,1fr) auto;
  grid-template-rows: auto auto auto auto; gap: 2px 12px;
  align-items: center; min-width: 0; min-height: 92px;
  padding: 10px 0; border: 0; border-radius: 0; background: transparent; box-shadow: none; text-align: left;
}
.st-card.is-compact:hover, .st-card.is-list:hover { transform: none; box-shadow: none; background: transparent; }
.st-card.is-compact .st-icon-slot, .st-card.is-list .st-icon-slot { grid-column: 1; grid-row: 1 / span 4; margin: 0; }
.st-card.is-compact .st-icon-wrap, .st-card.is-list .st-icon-wrap { width: 62px; height: 62px; }
.st-card.is-compact .st-card-open, .st-card.is-list .st-card-open { grid-column: 2; grid-row: 1; align-self: end; text-align: left; font-size: var(--t-body); line-height: 1.35; margin: 0; min-height: 0; }
.st-card.is-compact .st-card-desc, .st-card.is-list .st-card-desc { grid-column: 2; grid-row: 2; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: var(--t-small); line-height: 1.4; min-height: 0; margin: 0; color: var(--muted); text-align: left; }
.st-card-byline { grid-column: 2; grid-row: 3; color: var(--muted); font-size: var(--t-small); line-height: 1.4; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.st-card.is-compact .st-card-state-row, .st-card.is-list .st-card-state-row { grid-column: 2; grid-row: 4; margin: 0; min-height: 0; justify-content: flex-start; }
.st-card.is-compact .st-card-status-row, .st-card.is-list .st-card-status-row { grid-column: 3; grid-row: 1 / span 4; margin: 0; align-self: center; }
.st-card.is-compact .st-card-inline-error, .st-card.is-list .st-card-inline-error { grid-column: 1 / -1; grid-row: auto; }
.st-catalog-sections.is-list .st-card + .st-card { border-top: 1px solid var(--border); }
@media (max-width: 620px) {
  .st-card.is-compact, .st-card.is-list { grid-template-columns: 52px minmax(0,1fr) auto; gap: 2px 12px; }
  .st-card.is-compact .st-icon-wrap, .st-card.is-list .st-icon-wrap { width: 52px; height: 52px; }
}

/* Publish tab: your published apps and one app page. */
.st-publish-heading .st-back-btn { margin-bottom: 10px; }
.st-mine-list { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
/* Rows match Library's: no box, no dividers, one action. */
.st-mine-row {
  display: grid; grid-template-columns: 52px minmax(0, 1fr) auto; column-gap: 14px; align-items: center;
  width: 100%; min-height: 68px; padding: 10px 0; border: 0;
  background: none; color: var(--text); font: inherit; text-align: left; cursor: pointer;
}
.st-mine-row:hover strong { text-decoration: underline; text-underline-offset: 3px; }
.st-mine-row:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 6px; }
.st-mine-row .st-publish-icon { width: 52px !important; height: 52px !important; border-radius: 13px; }
.st-mine-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.st-mine-copy strong { font-size: var(--t-body); font-weight: 600; line-height: 1.3; }
.st-mine-facts { color: var(--muted); font-size: var(--t-small); line-height: 1.35; }
.st-mine-facts > span:not(.st-mine-status) { white-space: nowrap; }
.st-mine-status { color: var(--muted); font-size: var(--t-small); }
.st-mine-facts .st-mine-status { font-size: var(--t-small); }
.st-mine-status.is-accent { color: var(--st-link); }
.st-mine-rating { display: inline-flex; align-items: center; gap: 3px; }
.st-mine-rating svg { width: 13px; height: 13px; color: var(--st-star); }
.st-mine-status.is-warning { color: var(--st-warning-text); }
.st-mine-view { display: inline-grid; place-items: center; min-width: 84px; height: 34px; padding: 0 16px; border-radius: 999px; background: var(--surface-2); color: var(--text); font: 600 var(--t-small) var(--font); }
.st-mine-page { display: flex; flex-direction: column; gap: 6px; }
.st-mine-page > .st-back-btn { align-self: flex-start; }
.st-mine-head { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; margin-top: 8px; }
.st-mine-title { display: flex; flex-direction: column; gap: 4px; min-width: 0; margin-right: auto; }
.st-mine-title h2 { margin: 0; font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; }
/* Below this the actions share a row of their own, never one beside the name. */
@media (max-width: 680px) { .st-mine-title { flex: 1 1 calc(100% - 80px); } }
.st-review {
  --st-review-tone: var(--accent);
  display: grid; gap: 12px; margin-top: 14px; padding: 16px; border-radius: 16px;
  background: var(--surface); border: 1px solid var(--border);
}
.st-review.is-live { --st-review-tone: var(--green); }
.st-review.is-rejected { --st-review-tone: var(--st-warning); }
.st-review [role="status"] { display: grid; gap: 4px; }
.st-review [role="status"] strong { overflow-wrap: anywhere; }
.st-review span { color: var(--muted); font-size: var(--t-small); line-height: 1.45; }
.st-review a { width: fit-content; min-height: 44px; display: inline-flex; align-items: center; margin: -8px 0; color: var(--text); font-size: var(--t-small); font-weight: 600; }
.st-review-reason { display: grid; gap: 6px; }
.st-review-reason p { margin: 0; max-width: 75ch; font-size: var(--t-small); line-height: 1.5; overflow-wrap: anywhere; white-space: pre-line; }
.st-review-reason p.is-short { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; overflow: hidden; }
.st-review-reason .st-link-btn { min-height: 44px; margin: -8px 0; }
.st-review-steps { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; margin: 0; padding: 0; list-style: none; }
.st-review-steps li { padding-top: 8px; border-top: 4px solid var(--border); color: var(--muted); font-size: var(--t-micro); }
.st-review-steps li.is-done, .st-review-steps li.is-now { border-top-color: var(--st-review-tone); }
.st-review-steps li[aria-current] { color: var(--text); font-weight: 600; }
.st-review-steps li.is-now { animation: st-review-now 1.6s ease-in-out infinite; }
@keyframes st-review-now { 50% { border-top-color: color-mix(in srgb, var(--st-review-tone) 35%, var(--border)); } }
@media (prefers-reduced-motion: reduce) { .st-review-steps li.is-now { animation: none; } }
.st-review-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 12px; }
.st-mine-release { display: flex; flex-wrap: wrap; gap: 16px 40px; margin: 18px 0 0; padding: 16px 0; border-bottom: 1px solid var(--border); }
.st-mine-release > div { display: flex; flex-direction: column; gap: 4px; min-width: 140px; }
.st-mine-release dt { color: var(--muted); font-size: var(--t-small); }
.st-mine-release dd { margin: 0; font-size: var(--t-small); font-weight: 600; overflow-wrap: anywhere; }
.st-mine-numbers { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin: 22px 0 8px; }
.st-mine-numbers div { display: flex; flex-direction: column; }
.st-mine-numbers b { font: 700 var(--t-title)/1.15 var(--font); letter-spacing: -.03em; }
.st-mine-numbers span { color: var(--muted); font-size: var(--t-small); }
.st-mine-section { margin: 20px 0 6px; font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; }
.st-mine-reviews { border: 1px solid var(--border); border-radius: 16px; background: var(--surface); }
.st-mine-empty { padding: 20px 18px; color: var(--muted); font-size: var(--t-small); }
.st-mine-review { display: flex; flex-direction: column; gap: 8px; padding: 16px 18px; border-bottom: 1px solid var(--border); }
.st-mine-review:last-child { border-bottom: 0; }
.st-mine-review p { margin: 0; line-height: 1.5; }
.st-mine-review-top { display: flex; align-items: center; gap: 8px; }
.st-mine-stars { display: inline-flex; gap: 2px; color: var(--st-star); }
.st-mine-stars svg { width: 13px; height: 13px; }
.st-publish-result .st-publish-result-warning { color: var(--st-warning-text); }
@media (max-width: 640px) {
  .st-mine-view { min-width: 64px; padding: 0 13px; }
}
.st-card.is-list .st-card-status-row { flex-direction: row; flex-wrap: wrap; justify-content: flex-end; align-items: center; }
@media (max-width: 640px) { .st-card.is-list .st-card-status-row { justify-content: flex-start; } }
.st-agent-choice { box-sizing: border-box; width: min(440px, calc(100% - 24px)); max-height: 85dvh; margin: auto; padding: 0; border: 1px solid var(--border); border-radius: 16px; background: var(--surface); color: var(--text); box-shadow: 0 16px 48px rgb(0 0 0 / .3); }
.st-agent-choice::backdrop { background: rgb(0 0 0 / .55); }
.st-agent-choice-inner { display: grid; gap: 10px; padding: 24px; }
.st-agent-choice h2 { margin: 0; font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; }
.st-agent-choice p { margin: 0 0 4px; color: var(--muted); font-size: var(--t-small); line-height: 1.5; }
.st-agent-choice label { margin-top: 5px; font-size: var(--t-small); font-weight: 600; }
.st-agent-choice-current { display: flex; width: 100%; text-align: left; font: inherit; background: var(--surface-2); color: var(--text); align-items: center; gap: 12px; min-height: 54px; padding: 12px; border: 1px solid var(--border); border-radius: 10px; cursor: pointer; }
.st-agent-choice-current > span:first-child { display: grid; gap: 3px; min-width: 0; flex: 1; }
.st-agent-choice-current strong { font-size: var(--t-small); overflow-wrap: anywhere; }
.st-agent-choice-caption, .st-agent-choice-provider { color: var(--muted); font-size: var(--t-small); }
.st-agent-choice-current > svg { flex-shrink: 0; }
.st-agent-choice-badge { border-radius: 999px; padding: 3px 7px; font-size: var(--t-micro); color: var(--muted); background: color-mix(in srgb, var(--st-tint) 12%, var(--surface)); }
.st-agent-choice-list { display: grid; max-height: min(270px, 40dvh); overflow-y: auto; border: 1px solid var(--border); border-radius: 10px; overscroll-behavior: contain; }
.st-agent-choice-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; min-height: 48px; width: 100%; padding: 8px 12px; border: 0; border-bottom: 1px solid var(--border); background: transparent; color: var(--text); text-align: left; cursor: pointer; }
.st-agent-choice-row:last-child { border-bottom: 0; }
.st-agent-choice-row.is-selected { background: color-mix(in srgb, var(--st-tint) 10%, transparent); }
.st-agent-choice-row > span:first-child { display: grid; gap: 2px; }
.st-agent-choice-model { font-size: var(--t-small); font-weight: 600; }
.st-agent-choice-check { color: var(--st-link); font-weight: 700; }
.st-agent-choice-effort { display: grid; gap: 8px; }
.st-agent-choice-effort label { display: flex; justify-content: space-between; }
.st-agent-choice-effort input { width: 100%; min-height: 44px; accent-color: var(--accent); }
.st-agent-choice-effort-scale { display: flex; justify-content: space-between; color: var(--muted); font-size: var(--t-micro); text-transform: capitalize; }
.st-agent-choice button:focus-visible, .st-agent-choice input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.st-agent-choice .st-agent-choice-error { color: var(--danger-text); }
.st-agent-choice-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 10px; }

@media (min-width: 720px) {
  .st-scroll.is-apps > *, .st-scroll.is-games > * { max-width: var(--st-rail); }
}

/* Categories, Google Play style: a colored glyph on a soft tint of its own
   hue. The tint mixes into the theme surface, so it reads in light and dark. */
.st-cat-icon {
  display: inline-grid; place-items: center; flex: 0 0 auto; width: 44px; height: 44px; border-radius: 50%;
  color: var(--cat, var(--muted)); background: color-mix(in srgb, var(--cat, var(--muted)) 20%, transparent);
  font-size: 22px;
}
.st-cat-icon.is-lg { width: 56px; height: 56px; font-size: 28px; }
.st-cat-icon.is-sm { width: 20px; height: 20px; font-size: 12px; background: transparent; }

.st-cat-chips { display: flex; gap: 8px; margin: 0 0 20px; padding: 4px 3px; overflow-x: auto; scrollbar-width: none; }
.st-cat-chips::-webkit-scrollbar { display: none; }
.st-cat-chip {
  display: inline-flex; flex: 0 0 auto; align-items: center; gap: 8px; min-height: 36px; padding: 0 14px;
  border: 1px solid var(--border); border-radius: 12px; background: var(--surface); color: var(--text);
  font: 600 var(--t-small)/1 var(--font); white-space: nowrap; cursor: pointer;
}
.st-cat-chip.is-active {
  border-color: color-mix(in srgb, var(--cat, var(--text)) 55%, var(--border));
  background: color-mix(in srgb, var(--cat, var(--text)) 16%, var(--surface));
}
@media (hover: hover) { .st-cat-chip:not(.is-active):hover { background: var(--surface-2, var(--surface)); } }
.st-cat-sort { display: inline-flex; align-self: flex-start; gap: 2px; margin: 12px 0 2px; padding: 3px; border-radius: 12px; background: var(--surface-2, var(--surface)); }
.st-cat-sort button { min-height: 32px; padding: 0 14px; border: 0; border-radius: 8px; background: transparent; color: var(--muted); font: 600 var(--t-small)/1 var(--font); cursor: pointer; }
.st-cat-sort button.is-active { color: var(--text); background: var(--surface); }

/* Ranked rows (Top rated, Trending, a category's Top order). */
.st-ranked { display: grid; grid-template-columns: 24px minmax(0, 1fr); align-items: center; gap: 4px; min-width: 0; scroll-snap-align: start; }
.st-rank { color: var(--muted); font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; text-align: center; font-variant-numeric: tabular-nums; }

/* The row's quiet detail line: category, rating, publisher. */
.st-card-byline { display: flex; align-items: center; gap: 6px; min-width: 0; }
.st-card-byline > span { display: inline-flex; align-items: center; gap: 4px; flex: 0 0 auto; }
.st-card-byline > span + span::before { content: "·"; margin-right: 6px; color: var(--muted); opacity: .7; }
.st-card-byline .st-card-publisher { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: block; }
.st-card-rating { color: var(--text); font-weight: 600; }
.st-card-rating svg { color: var(--st-star); }

/* Library's way into publishing, and the way back. */

/* Focus rings stay inside the scrolling tab and chip rows instead of clipping. */
.st-cat-chips { padding: 4px 3px; }
/* Library rows are about your own apps; their category would only crowd them. */
.st-card.is-list .st-card-cat { display: none; }
.st-card.is-list .st-card-cat + span::before { content: none; }

/* Publish: the listing's category picker. */
.st-edit-category .st-cat-chips.is-wrap { flex-wrap: wrap; overflow: visible; margin: 8px 0 0; }
.st-edit-kind { display: inline-flex; gap: 4px; padding: 3px; margin-top: 8px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); }
.st-edit-kind button { min-height: 38px; padding: 0 18px; border: 0; border-radius: 8px; background: transparent; color: var(--muted); font: 600 var(--t-small)/1 var(--font); cursor: pointer; }
.st-edit-kind button.is-active { background: var(--surface-2, var(--bg)); color: var(--text); }

/* Publish: the listing's license choice. Whole-card radios, so each is an
   easy target and its one-line meaning reads with the name. */
.st-license-options { display: grid; gap: 8px; margin-top: 8px; }
.st-license-option {
  position: relative; display: flex; align-items: flex-start; gap: 12px; min-height: 44px; padding: 12px 14px;
  border: 1px solid var(--border); border-radius: 14px; background: var(--surface); color: var(--text); cursor: pointer;
  transition: border-color .15s ease, background-color .15s ease;
}
.st-license-option input { flex: 0 0 auto; width: 18px; height: 18px; margin: 2px 0 0; accent-color: var(--accent); cursor: pointer; }
.st-license-option:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
.st-license-option.is-active { border-color: var(--st-line-strong); background: color-mix(in srgb, var(--st-tint) 8%, var(--surface)); }
@media (hover: hover) { .st-license-option:not(.is-active):hover { background: var(--surface-2, var(--surface)); } }
.st-license-copy { display: grid; gap: 3px; min-width: 0; }
.st-license-title { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; font: 600 var(--t-body)/1.3 var(--font); }
.st-license-badge { white-space: nowrap; padding: 2px 8px; border-radius: 999px; background: color-mix(in srgb, var(--st-tint) 14%, transparent); color: var(--st-link); font: 600 var(--t-micro)/1.5 var(--font); }
.st-license-summary { color: var(--muted); font: 400 var(--t-small)/1.45 var(--font); }
.st-edit-hint.is-needed { color: var(--text); font-weight: 600; }
@media (prefers-reduced-motion: reduce) { .st-license-option { transition: none; } }

/* Phone Library rows: the actions sit under the text, so names, descriptions
   and status are never cut short by two buttons. */
@media (max-width: 620px) {
  .st-card.is-list { grid-template-rows: none; grid-auto-rows: auto; align-content: start; min-height: 0; }
  .st-card.is-list .st-card-status-row { grid-column: 2 / -1; grid-row: auto; justify-content: flex-start; gap: 8px; margin-top: 6px; }
  .st-card.is-list .st-card-status-row > button { min-height: 38px; }
}

/* Loading placeholder shaped like the page that is coming. */
.st-skeleton-page { display: flex; flex-direction: column; gap: 16px; }
.st-catalog-sections > .st-skeleton-page { margin-top: 36px; }
.st-skeleton-title { width: 160px; height: 18px; margin-top: 8px; }
.st-skeleton-spotlight { width: 100%; height: clamp(300px, 30vw, 400px); border-radius: 20px; }
.st-skeleton-shelf { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px 24px; }
.st-skeleton-list { display: grid; grid-template-columns: 1fr; gap: 4px 32px; }
.st-skeleton-row { display: grid; grid-template-columns: 56px minmax(0, 1fr); align-items: center; gap: 12px; padding: 12px 0; }
.st-skeleton-icon { width: 56px; height: 56px; border-radius: 16px; }
.st-skeleton-lines { display: grid; gap: 8px; }
/* A real milestone on a published app: quiet green, never a badge. */
.st-mine-milestone { align-self: flex-start; display: inline-flex; margin-top: 6px; padding: 2px 9px; border-radius: 999px; font-size: var(--t-small); font-weight: 600; color: var(--green-text, var(--green, var(--st-link))); background: color-mix(in srgb, var(--green, var(--text)) 13%, transparent); }
/* An app arriving while its page is open: one quiet line confirms. */
.st-dh-arrived { display: flex; align-items: center; gap: 6px; margin: 10px 0 0; color: var(--muted); font-size: var(--t-small); animation: st-arrive-in .35s ease-out both; }
.st-dh-arrived svg { color: var(--green, var(--st-link)); }
@keyframes st-arrive-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .st-dh-arrived { animation: none; } }
/* Real content settles in instead of popping over the placeholder. */
.st-catalog-sections.is-v2:not([aria-busy="true"]) > :not(.st-spotlights) { animation: st-settle-in .22s ease-out both; }
@keyframes st-settle-in { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .st-catalog-sections.is-v2 > * { animation: none !important; } }
@media (max-width: 1100px) { .st-skeleton-shelf { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 620px) { .st-skeleton-shelf { grid-template-columns: 1fr; } .st-skeleton-spotlight { height: 320px; } }

/* Wide Library: two columns of rows instead of one stretched list. */
@media (min-width: 1100px) {
  .st-catalog-sections.is-list .st-card + .st-card { border-top: 0; }
  .st-catalog-sections.is-list .st-card { border-bottom: 1px solid var(--border); }
  .st-skeleton-list { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

/* App page: one quiet line of facts under the name. */
.st-card-installed { color: var(--muted); }
.st-card-installed.is-update { color: var(--st-link); font-weight: 600; }

/* Every app icon reads as an app icon: cut-out illustrations sit on the same
   rounded-square tile that full-bleed icons already are. */
.st-icon-wrap.is-cutout, .st-hero-icon.is-cutout { background: var(--surface-2, var(--surface)); }
/* In shelves the tile takes a soft wash of the app's category color, so a row
   of icons is not a row of grey boxes on black. */
.st-icon-wrap.is-cutout .st-icon-img, .st-hero-icon.is-cutout .st-icon-img {
  width: 80%; height: 80%; object-fit: contain;
}
.st-icon-wrap:not(.is-cutout) .st-icon-img { border-radius: inherit; }

/* ===== Store layout =======================================================
   Möbius shell look: shell colours, bordered panels, neutral actions (see
   the colour roles on .st-root). Later sections override the older rules above. */

/* Header: brand · tabs · search + Publish. Phones move tabs to a bottom bar. */
.st-title-row { grid-template-columns: auto minmax(0, 1fr) clamp(176px, 26%, 300px); grid-template-areas: "brand tabs tools"; gap: 0 clamp(8px, 2vw, 22px); }
.st-header-tools { grid-area: tools; display: flex; align-items: center; gap: 12px; justify-content: flex-end; min-width: 0; }
/* The search field is a round pill, the same tint as the round buttons on app
   pages. */
.st-searchbox {
  display: flex; align-items: center; gap: 8px; flex: 0 1 300px; min-width: 0; height: 44px;
  border: 0; border-radius: 999px;
  background: color-mix(in srgb, var(--text) 9%, transparent); color: var(--muted); cursor: text;
  box-shadow: inset 0 0 0 1px transparent; transition: box-shadow .15s;
}
.st-search-label {
  display: flex; align-items: center; align-self: stretch; gap: 10px; flex: 1; min-width: 0; padding-inline-start: 16px;
}
.st-search-label:last-child { padding-inline-end: 16px; }
.st-search-label > svg { width: 18px; height: 18px; flex: none; }
.st-searchbox:focus-within { box-shadow: inset 0 0 0 1.5px var(--text); }
.st-searchbox:focus-within .st-search-label > svg { color: var(--text); }
.st-searchbox .st-search-input { flex: 1; min-width: 0; height: 100%; border: 0; outline: 0; padding: 0; background: none; color: var(--text); font: var(--t-body) var(--font); }
.st-searchbox .st-search-input::-webkit-search-cancel-button { -webkit-appearance: none; appearance: none; }
.st-search-clear { width: 28px; height: 28px; flex: none; margin-inline-end: 8px; display: grid; place-items: center; border: 0; border-radius: 50%; background: color-mix(in srgb, var(--text) 14%, transparent); color: var(--text); cursor: pointer; }
.st-search-clear svg { width: 13px; height: 13px; }
.st-title-row .st-tabs { justify-self: start; max-width: 100%; }
.st-title-row .st-tab { flex: 0 0 auto; padding: 0 clamp(8px, 1.15vw, 16px); min-height: 50px; }
.st-title-row .st-searchwrap { flex: 0 1 220px; transition: flex-basis .2s ease; }
.st-title-row .st-searchwrap:is(:focus-within, :has(.st-search-clear)) { flex-basis: 300px; }

/* Big page titles inside the scroll area. */
.st-pagehead { padding: 18px 0 4px; }
.st-pagehead-eyebrow { display: block; color: var(--st-link); font-size: var(--t-small); font-weight: 600; }
.st-pagehead-title { margin: 4px 0 0; font: 700 var(--t-title)/1.15 var(--font); letter-spacing: -.03em; }

/* Phone bottom tab bar. */
.st-bottombar { display: none; }
@media (max-width: 680px) {
  .st-tabs { display: none; }
  .st-title-row { grid-template-areas: "brand tools"; }
  .st-brand-name { display: none; }
  .st-header-tools { gap: 8px; }
  .st-searchbox { flex: 1 1 auto; }
  .st-searchbox .st-search-input { font-size: var(--t-body); }
  .st-header { padding-bottom: 10px; }
  .st-bottombar {
    display: flex; flex-shrink: 0; border-top: 1px solid var(--border); background: var(--bg);
    padding: 6px 4px max(10px, env(safe-area-inset-bottom));
  }
  .st-bottombar-tab {
    position: relative; flex: 1; display: flex; flex-direction: column; align-items: center; gap: 4px;
    min-height: 48px; padding: 4px 0 0; border: 0; background: none; color: var(--muted);
    font: 600 var(--t-micro) var(--font); cursor: pointer;
  }
  .st-bottombar-tab svg { width: 24px; height: 24px; transition: transform .12s; }
  .st-bottombar-tab:active svg { transform: scale(.85); }
  .st-bottombar-tab.is-active { color: var(--st-link); }
  .st-bottombar-label { display: inline-flex; align-items: center; justify-content: center; gap: 4px; white-space: nowrap; }
  .st-bottombar-dot { position: absolute; top: 3px; left: calc(50% + 9px); border: 2px solid var(--bg); width: 10px; height: 10px; }
}

/* Rows, panels, featured cards, shelves, categories. */
.st-catalog-sections.is-v2 { display: block; }
.st-sec { margin-top: 40px; }
.st-sh { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 12px; }
.st-sh > * { min-width: 0; }
.st-sh-title { margin: 0; font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; }
.st-sh-sub { margin: 2px 0 0; color: var(--muted); font-size: var(--t-small); }
/* One title line tall, so See all and the arrows centre on the heading with or without a line under it. */
.st-sh-tools { display: flex; align-items: center; gap: 8px; flex: none; height: 24px; }
.st-see { min-height: 36px; padding: 0 2px; border: 0; background: none; color: var(--st-link); font: 600 var(--t-body) var(--font); cursor: pointer; }
.st-see:hover { text-decoration: underline; }
.st-arrow { width: 32px; height: 32px; display: grid; place-items: center; border: 1px solid var(--border); border-radius: 50%; background: none; color: var(--text); cursor: pointer; }
.st-arrow:disabled { opacity: .35; cursor: default; }
.st-arrow:hover:not(:disabled) { background: var(--surface-2); }
.st-backlink { display: inline-flex; align-items: center; gap: 2px; min-height: 40px; margin-top: 10px; padding: 0; border: 0; background: none; color: var(--st-link); font: 600 var(--t-body) var(--font); cursor: pointer; }
.st-pagehead-sub { margin: 6px 0 0; color: var(--muted); }

/* One app row: icon, name, one line, and its action. */
.st-card.is-row { grid-template-columns: 60px minmax(0, 1fr) auto; grid-template-rows: auto auto; min-height: 94px; padding: 12px 0; gap: 2px 16px; }
.st-card.is-row .st-icon-slot { grid-row: 1 / span 2; }
.st-card.is-row .st-icon-wrap { width: 60px; height: 60px; border-radius: 16px; }
.st-card.is-row .st-card-byline { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.st-card.is-row .st-card-open { align-self: end; font-size: var(--t-body); font-weight: 600; line-height: 1.25; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.st-card.is-row .st-card-desc { grid-row: 2; align-self: start; -webkit-line-clamp: 2; font-size: var(--t-small); }
.st-card.is-row .st-card-byline { display: none; }
.st-ranked .st-card.is-row .st-card-desc { display: none; }
.st-ranked .st-card.is-row .st-card-byline { display: flex; flex-wrap: nowrap; overflow: hidden; grid-row: 2; align-self: start; font-size: var(--t-small); }
/* The category gives way first, so the rating stays readable. */
.st-ranked .st-card.is-row .st-card-byline .st-card-publisher { flex: 0 20 auto; }
.st-ranked .st-card.is-row .st-card-byline .st-card-cat { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: block; }
/* The icon seal marks installed browse rows without repeating the state in the byline. */
.st-card.is-row .st-card-installed:not(.is-update) { display: none; }
.st-card.is-row .st-card-status-row { grid-row: 1 / span 2; }
.st-card.is-row .st-card-state-row { grid-column: 2; grid-row: 3; }
.st-card.is-row:has(.st-card-open:hover) .st-card-open { color: var(--st-link); }

.st-ranked { grid-template-columns: 20px minmax(0, 1fr); gap: 12px; }
.st-rank { font: 600 var(--t-body)/1 var(--font); }

/* Rows in a three-column grid; dividers only between rows. */
.st-grid3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 32px; }
.st-grid3 > :nth-child(n+4) { border-top: 1px solid var(--border); }
/* Medium widths (split panes, small windows): two columns, like the shelves,
   so app names keep room instead of collapsing to a few letters. */
@media (max-width: 1100px) {
  .st-grid3 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .st-grid3 > :nth-child(n+3), .st-catlist > :nth-child(n+3) { border-top: 1px solid var(--border); }
}
/* Sideways shelf, three rows deep. Columns never shrink below the room a
   row needs for its name (icon + name + button); a narrower pane shows two
   columns with the next one peeking in instead of cutting names short. */
.st-rowshelf {
  display: grid; grid-auto-flow: column; grid-template-rows: repeat(3, auto);
  grid-auto-columns: max(320px, calc((100% - 56px) / 3)); gap: 0 32px;
  overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none;
}
.st-rowshelf::-webkit-scrollbar { display: none; }
.st-rowshelf > * { scroll-snap-align: start; }
.st-rowshelf > :not(:nth-child(3n+1)) { border-top: 1px solid var(--border); }
/* A short shelf (six apps or fewer) would fill only one or two of its three
   columns, leaving the rest of the width empty. Lay it out left to right
   across the full width instead; phones keep the swipeable shelf. */
@media (min-width: 681px) {
  .st-rowshelf.is-fit {
    grid-auto-flow: row; grid-template-rows: none; grid-template-columns: repeat(3, minmax(0, 1fr));
    overflow-x: visible; scroll-snap-type: none;
  }
  .st-rowshelf.is-fit > * { border-top: 0; }
  .st-rowshelf.is-fit > :nth-child(n+4) { border-top: 1px solid var(--border); }
}
@media (min-width: 681px) and (max-width: 1100px) {
  .st-rowshelf.is-fit { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .st-rowshelf.is-fit > :nth-child(3) { border-top: 1px solid var(--border); }
}

/* Highlights: Our picks and Top rated. With both, the section titles are
   the tabs and the inactive one recedes to muted text; the rows sit on the
   page like every other shelf, with no boxed panel behind them. */
.st-tabshelf-tabs { display: flex; gap: 6px; min-width: 0; margin-left: -8px; overflow-x: auto; scrollbar-width: none; }
.st-tabshelf-tabs::-webkit-scrollbar { display: none; }
.st-tabshelf-tab {
  position: relative; flex: none; min-height: 48px; padding: 0 8px; border: 0; background: none; cursor: pointer;
  color: var(--muted); font: 600 var(--t-small)/1 var(--font); white-space: nowrap;
  transition: color .15s ease; touch-action: manipulation; user-select: none;
}
.st-tabshelf-tab::after {
  content: ''; position: absolute; left: 8px; right: 8px; bottom: 0; z-index: 1; height: 2px; border-radius: 2px 2px 0 0;
}
@media (hover: hover) { .st-tabshelf-tab:hover { color: var(--text); } }
.st-tabshelf-tab[aria-selected="true"] { color: var(--text); }
.st-tabshelf-tab[aria-selected="true"]::after { background: var(--text); }
.st-tabshelf-tab:focus-visible { outline: 2px solid var(--accent); outline-offset: -4px; border-radius: 8px; }
.st-tabshelf .st-sh { align-items: center; margin-bottom: 4px; }
.st-tabshelf .st-sh:has(> .st-tabshelf-tabs) { margin-bottom: 8px; border-bottom: 1px solid var(--border); }
.st-tabshelf-panel { animation: st-tabshelf-in .22s ease both; }
@keyframes st-tabshelf-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
  .st-tabshelf-panel { animation: none; }
  .st-tabshelf-tab, .st-tabshelf-tab::after { transition: none; }
}

/* Featured cards on real listing art. White/near-black here is relative to the
   artwork (a dark shade over a photo), so it stays literal in both modes. */
.st-today { display: grid; grid-template-columns: 1.7fr 1fr; gap: 20px; margin-top: 20px; }
.st-fcard { position: relative; min-height: 400px; border: 1px solid var(--border); border-radius: 16px; overflow: hidden; color: #fff; background: #111; isolation: isolate; }
.st-fcard-art { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: right center; z-index: -2; transition: transform 1.2s cubic-bezier(.2,.7,.2,1); }
.st-fcard::after { content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none; background: linear-gradient(180deg, rgba(13,13,13,0) 38%, rgba(13,13,13,.45) 58%, rgba(13,13,13,.86) 76%, rgba(13,13,13,.96) 100%); }
@media (hover: hover) { .st-fcard:hover .st-fcard-art { transform: scale(1.04); } }
.st-fcard-open { position: absolute; inset: 0; z-index: 0; border: 0; background: none; cursor: pointer; }
.st-fcard-copy { position: absolute; left: 0; right: 0; bottom: 0; padding: 0 22px 22px; z-index: 1; pointer-events: none; }
.st-fcard-copy .st-pill { pointer-events: auto; }
.st-fcard-who { display: flex; align-items: flex-end; gap: 16px; }
.st-fcard-tile { width: 56px; height: 56px; flex: none; display: grid; place-items: center; overflow: hidden; border-radius: 16px; background: rgba(255,255,255,.12); border: 1px solid rgba(255,255,255,.16); }
.st-fcard-tile .st-icon-wrap { width: 100%; height: 100%; border-radius: 0; }
.st-fcard-kicker { color: #c4b5fd; font-size: var(--t-small); font-weight: 600; }
.st-fcard-heading { min-width: 0; }
.st-fcard-name { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; margin: 3px 0 0; font: 700 var(--t-title)/1.15 var(--font); letter-spacing: -.03em; }
.st-fcard.is-game::after { background: linear-gradient(180deg, #0d0d0d15 16%, #0d0d0dbf 62%, #0d0d0d 100%); }
.st-fcard-row { display: flex; align-items: center; gap: 16px; margin-top: 12px; }
.st-fcard-tag { flex: 1; min-width: 0; margin: 0; font-size: var(--t-body); opacity: .88; overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
.st-pill { min-width: 80px; height: 32px; padding: 0 14px; border: 1px solid rgba(255,255,255,.26); border-radius: 999px; font: 600 var(--t-small) var(--font); cursor: pointer; display: inline-grid; place-items: center; transition: transform .12s; }
.st-pill.is-light { background: rgba(255,255,255,.16); color: #fff; -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px); }
.st-pill:active:not(:disabled) { transform: scale(.94); }
.st-pill:disabled { opacity: .6; cursor: default; }

/* Categories as a tidy three-column list. */
.st-catlist { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 24px; }
.st-catlist > :nth-child(n+4) { border-top: 1px solid var(--border); }
@media (max-width: 1100px) { .st-catlist { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.st-catrow { display: flex; align-items: center; gap: 16px; min-height: 52px; padding: 0; border: 0; background: none; color: var(--text); font: 400 var(--t-body) var(--font); text-align: left; cursor: pointer; }
.st-catrow .st-cat-icon.is-sm { width: 32px; height: 32px; font-size: 18px; border-radius: 8px; background: var(--surface-2); }
.st-catrow-name { flex: 1; min-width: 0; font-weight: 600; }
.st-catrow:hover .st-catrow-name { color: var(--st-link); }
.st-catrow-count { color: var(--muted); font-size: var(--t-small); }
.st-catrow-chev { color: var(--muted); }
.st-catlist-more { margin-top: 8px; }
.st-catrow.is-hidden, .st-catlist-more.is-compact-only { display: none; }

@media (max-width: 1060px) {
  .st-today { grid-template-columns: 1fr 1fr; }
}
@media (max-width: 680px) {
  .st-sec { margin-top: 30px; }
  /* Phones: featured cards form one short swipeable row (the next card peeks
     in), so the app lists start on the first screen instead of two
     screen-tall pictures. */
  .st-today {
    display: flex; gap: 12px; margin-inline: -16px; padding: 0 16px 4px;
    overflow-x: auto; scroll-snap-type: x mandatory; scroll-padding-inline: 16px; scrollbar-width: none;
  }
  .st-today::-webkit-scrollbar { display: none; }
  .st-fcard { flex: 0 0 86%; min-height: 0; height: 260px; scroll-snap-align: start; }
  .st-fcard:only-child { flex-basis: 100%; }
  .st-fcard-copy { padding: 0 16px 16px; }
  .st-fcard-tile { width: 48px; height: 48px; border-radius: 12px; }
  .st-grid3, .st-catlist { grid-template-columns: minmax(0, 1fr); }
  .st-catrow.is-compact-overflow { display: none; }
  .st-catlist-more.is-compact-only { display: inline-flex; align-items: center; min-height: 44px; }
  .st-grid3 > :nth-child(n+2), .st-catlist > :nth-child(n+2) { border-top: 1px solid var(--border); }
  .st-rowshelf { grid-auto-columns: 88%; gap: 0 16px; }
}

/* The app page. */
.st-detail-v2 { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; animation: st-push .36s cubic-bezier(.2,.85,.2,1); }
@keyframes st-push { from { transform: translateX(48px); opacity: 0; } to { transform: none; opacity: 1; } }
.st-scroll.is-returning { animation: st-pop .32s cubic-bezier(.2,.85,.2,1); }
@keyframes st-pop { from { transform: translateX(-28px); opacity: .55; } to { transform: none; opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .st-detail-v2, .st-scroll.is-returning { animation: st-fade .2s ease; } }
@keyframes st-fade { from { opacity: 0; } to { opacity: 1; } }
.st-lnav { flex-shrink: 0; display: flex; align-items: center; min-height: 52px; padding: 0 max(16px, env(safe-area-inset-left)); border-bottom: 1px solid var(--border); background: var(--bg); }
.st-lnav .st-backlink { margin: 0; }
@media (min-width: 720px) {
  .st-lnav { padding-inline: max(16px, calc((100% - var(--st-rail)) / 2)); }
}

/* The icon sits level with the title rather than floating beside the middle of the block. */
.st-dh { display: flex; gap: 22px; align-items: flex-start; margin-top: 12px; }
.st-dh .st-hero-icon { width: 104px; height: 104px; border-radius: 24px; flex: none; box-shadow: 0 0 0 1px var(--border); }
.st-dh-text { min-width: 0; flex: 1; }
.st-dh .st-detail-note { margin-top: 12px; grid-column: 1 / -1; }
.st-dh p.st-detail-note.is-recovery { margin: 8px 0 0; color: var(--muted); }
.st-dh-name { margin: 0; font: 700 var(--t-title)/1.15 var(--font); letter-spacing: -.03em; }
.st-dh-meta { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; margin: 4px 0 2px; min-height: 30px; grid-column: 2; }
.st-dh-meta .st-dh-dev { display: inline-flex; align-items: center; min-height: 30px; margin: 0; font-size: var(--t-small); }
.st-dh-separator { color: var(--muted); font-size: var(--t-small); }
.st-dh-category { display: inline-flex; align-items: center; gap: 6px; padding: 0; min-height: 30px; border: 0; background: none; color: var(--muted); font: 400 var(--t-small) var(--font); cursor: pointer; }
.st-dh-category:hover { color: var(--st-link); }
.st-dh-dev { display: block; margin-top: 4px; padding: 0; min-height: 30px; border: 0; background: none; color: var(--st-link); font: 600 var(--t-body) var(--font); text-align: left; cursor: pointer; }
button.st-dh-dev:hover { text-decoration: underline; }
span.st-dh-dev { cursor: default; }
.st-dh-sub { margin: 2px 0 0; color: var(--muted); font-size: var(--t-body); line-height: 1.5; }
.st-dh-acts { display: flex; align-items: center; gap: 10px; margin-top: 13px; }
.st-dbtn {
  position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  width: fit-content; max-width: 100%; min-height: var(--card-action-height, 36px); padding: 0 var(--card-action-pad, 16px);
  border: 1px solid var(--btn-edge, color-mix(in srgb, var(--text) 12%, transparent));
  border-radius: var(--card-action-radius, 9px);
  background: var(--btn-fill, var(--surface-2)); color: var(--text);
  font: 600 var(--t-small)/1.2 var(--font); white-space: nowrap; cursor: pointer;
  transition: transform .12s, filter .15s;
}
.st-dbtn.is-primary { min-width: var(--card-action-min-width, 104px); }
.st-dbtn.is-quiet { background: transparent; border-color: var(--border); }
.st-dbtn.is-link { min-width: 0; padding: 0 10px; background: none; border-color: transparent; color: var(--muted); }
@media (hover: hover) { .st-dbtn.is-link:not(:disabled):hover { color: var(--text); } }
.st-dbtn:active:not(:disabled) { transform: scale(.95); }
.st-dbtn:disabled { opacity: .55; cursor: default; }
.st-icon-btn { width: 40px; height: 40px; display: grid; place-items: center; border: 0; border-radius: 50%; background: none; color: var(--st-link); cursor: pointer; }
.st-icon-btn:hover { background: var(--surface-2); }
.st-icon-btn[aria-pressed="true"] { color: var(--st-link); }

.st-strip { display: flex; justify-content: flex-start; margin-top: 24px; padding: 14px 0; border-top: 1px solid var(--border); border-bottom: 1px solid var(--border); }
.st-strip > div { flex: 0 1 200px; min-width: 0; padding: 0 10px; border: 0; border-left: 1px solid var(--border); background: none; color: inherit; font: inherit; text-align: center; }
.st-strip > :first-child { border-left: 0; }
.st-strip small { display: block; color: var(--muted); font-size: var(--t-small); font-weight: 600; }
.st-strip b { display: flex; align-items: center; justify-content: center; min-height: 30px; margin: 4px 0 2px; color: var(--muted); font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; }
.st-strip span { display: block; color: var(--muted); font-size: var(--t-small); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.st-detail-gallery { display: flex; align-items: start; gap: 16px; overflow-x: auto; scrollbar-width: none; scroll-snap-type: x mandatory; }
.st-detail-gallery::-webkit-scrollbar { display: none; }
.st-shot { flex: none; padding: 0; border: 0; border-radius: 12px; background: none; cursor: zoom-in; scroll-snap-align: start; }
.st-shot .st-detail-gallery-image { display: block; height: clamp(320px, 32vw, 440px); width: auto; max-width: 100%; object-fit: contain; object-position: left center; border-radius: 12px; border: 1px solid var(--border); }
.st-shot:not([data-state="ready"]) {
  position: relative; display: grid; place-items: center; width: min(100%, 520px); aspect-ratio: 5 / 3;
  border: 1px solid var(--border); background: var(--surface); cursor: default;
}
.st-shot[data-state="failed"] { cursor: pointer; }
.st-shot:not([data-state="ready"]) > .st-detail-gallery-image,
.st-viewer-stage:not([data-state="ready"]) > .st-viewer-image {
  position: absolute; inset: 0; width: 100%; height: 100%; visibility: hidden;
}
.st-shot-status { display: grid; gap: 8px; padding: 16px; color: var(--muted); font: 600 var(--t-small) var(--font); text-align: center; }
.st-shot-status > span { color: var(--st-link); font-weight: 600; }
.st-shot:focus-visible { outline-offset: -3px; }
/* Native release-notes disclosure shares the access summary's appearance. */
.st-whats-new > summary, .st-technical-details > summary { list-style: none; }
.st-whats-new > summary::-webkit-details-marker, .st-technical-details > summary::-webkit-details-marker { display: none; }
.st-whats-new[open] > summary { border-bottom-color: transparent; }
.st-whats-new[open] .st-access-chev, .st-technical-details[open] .st-access-chev { transform: rotate(180deg); }
.st-whats-new > .st-wn { padding: 4px 0 8px; }
.st-wn-top { display: flex; align-items: baseline; gap: 8px; }
.st-wn-top b { font-size: var(--t-body); font-weight: 600; }
.st-wn-top span { color: var(--muted); font-size: var(--t-small); }
.st-wn p { margin: 4px 0 0; color: var(--muted); font-size: var(--t-small); }
.st-wn .st-wn-lead { margin-top: 10px; color: var(--text); font-weight: 600; }
.st-wn-list { display: grid; gap: 6px; margin: 8px 0 0; padding: 0 0 0 18px; color: var(--muted); font-size: var(--t-small); line-height: 1.45; }
.st-wn-list li { padding-left: 2px; }
.st-wn-list li::marker { color: var(--st-link); }
.st-wn-list time { margin-left: 8px; color: var(--muted); font-size: var(--t-small); opacity: .8; white-space: nowrap; }
.st-wn-all { margin-top: 10px; font-size: var(--t-small); }
.st-detail-v2 .st-detail-desc { font-size: var(--t-body); color: var(--muted); margin: 0; }
/* Folded sections on the app page (What's new, Update check); the summary is the section head. */
.st-access-head { margin: 0; font: inherit; }
.st-access-summary {
  width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 16px;
  min-height: 44px; padding: 14px 0; border: 0; border-top: 1px solid var(--border); border-bottom: 1px solid var(--border);
  background: none; color: var(--text); font: inherit; text-align: left; cursor: pointer;
}
.st-access-summary-text { display: grid; gap: 2px; min-width: 0; }
.st-access-summary .st-sh-title { display: block; font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; }
.st-access-chev { flex: none; color: var(--muted); transition: transform .2s ease; }
@media (hover: hover) { .st-access-summary:hover .st-sh-title { color: var(--st-link); } }
.st-access-summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 4px; border-radius: 4px; }
@media (prefers-reduced-motion: reduce) { .st-access-chev { transition: none; } }
.st-lnk { display: inline-flex; align-items: center; gap: 6px; padding: 0; border: 0; background: none; color: var(--st-link); font: 600 var(--t-body) var(--font); text-decoration: none; cursor: pointer; }
.st-lnk:hover { text-decoration: underline; }

.st-viewer {
  position: fixed; inset: 0; z-index: 100; display: grid; grid-template-rows: auto minmax(0, 1fr) auto;
  gap: clamp(8px, 2vh, 16px); padding: clamp(12px, 2vh, 24px) 16px; background: rgba(8,8,8,.92);
}
.st-viewer-stage { position: relative; display: grid; place-items: center; min-width: 0; min-height: 0; }
.st-viewer-image {
  position: absolute; inset: 0; margin: auto; display: block;
  width: auto; height: auto; max-width: min(1100px, 100%); max-height: 100%;
  object-fit: contain; border-radius: 16px; border: 1px solid rgba(255,255,255,.1);
}
.st-viewer-close { justify-self: end; }
.st-viewer-close, .st-viewer-bar button {
  width: 44px; height: 44px; display: grid; place-items: center; border: 0; border-radius: 50%;
  background: rgba(255,255,255,.12); color: #fff; cursor: pointer;
}
.st-viewer-bar { justify-self: center; display: flex; align-items: center; gap: 16px; color: #ccc; font-size: var(--t-small); }
.st-viewer-bar > span { min-width: 8ch; text-align: center; font-variant-numeric: tabular-nums; }
.st-viewer-status { max-height: 100%; overflow: auto; padding: 8px 12px; color: #fff; text-align: center; font-size: var(--t-body); }
.st-viewer-status p { margin: 0; }
.st-viewer-retry {
  min-height: 36px; margin-top: 12px; padding: 0 16px; border: 1px solid rgba(255,255,255,.24); border-radius: 9px;
  background: rgba(255,255,255,.16); color: #fff; font: 600 var(--t-small)/1.2 var(--font); cursor: pointer;
}

@media (max-width: 680px) {
  .st-dh { display: grid; grid-template-columns: 88px minmax(0, 1fr); grid-template-rows: min-content min-content 1fr; column-gap: 16px; row-gap: 6px; align-items: start; }
  .st-dh .st-hero-icon { grid-row: 1 / 4; width: 88px; height: 88px; border-radius: 20px; }
  .st-dh-text { display: contents; }
  .st-dh-name, .st-dh-meta, .st-dh-sub { grid-column: 2; }
  .st-dh-meta { gap: 7px; margin: 0; align-self: start; }
  .st-dh-meta .st-dh-dev, .st-dh-category { font-size: var(--t-small); min-height: 44px; }
  .st-dh-sub { font-size: var(--t-small); margin-top: 0; }
  .st-dh-acts { grid-column: 1 / -1; margin-top: 10px; }
  .st-dh-acts .st-dbtn.is-link,
  .st-dh-acts .st-dbtn.is-link { flex: 0 0 auto; padding-inline: 8px; white-space: nowrap; }
  .st-strip { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); row-gap: 14px; }
  .st-strip > *:nth-child(3n+1) { border-left: 0; }
  .st-shot .st-detail-gallery-image { height: auto; max-height: 380px; max-width: calc(100vw - 32px); width: auto; }
}

/* Library. */
.st-lib-panel { padding: 0 16px; border: 1px solid var(--border); border-radius: 16px; background: var(--surface); }
.st-lib-panel > * + * { border-top: 1px solid var(--border); }
.st-catalog-sections.is-list .st-lib-panel .st-card + .st-card { border-top: 1px solid var(--border); }
.st-lib-panel .st-card.is-list { min-height: 84px; padding: 12px 0; }
.st-lib-panel .st-card.is-list .st-icon-wrap { width: 52px; height: 52px; border-radius: 12px; }
.st-lib-panel .st-card.is-list { grid-template-columns: 52px minmax(0, 1fr) auto; }
.st-lib-panel .st-card.is-list .st-card-desc { -webkit-line-clamp: 1; }
.st-lib-panel .st-installed-dot { display: none; }

/* Search. */
.st-qhead { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; padding-top: 18px; }
.st-qhead span { color: var(--muted); }
.st-qhead .st-pagehead-title { font: 700 var(--t-title)/1.15 var(--font); letter-spacing: -.03em; }
.st-chips2 { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
.st-chips2 button { display: inline-flex; align-items: center; gap: 8px; min-height: 36px; padding: 0 12px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); color: var(--text); font: 600 var(--t-small) var(--font); cursor: pointer; }
.st-chips2 button:hover { border-color: var(--st-line-strong); }
.st-chips2 .st-cat-icon.is-sm { width: 18px; height: 18px; font-size: 16px; background: none; }
.st-qempty { margin-top: 28px; padding: 32px; text-align: center; border: 1px solid var(--border); border-radius: 16px; background: var(--surface); }
.st-qempty b { display: block; font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; }
.st-qempty p { margin: 6px 0 0; color: var(--muted); }
.st-qhead .st-see, .st-qempty .st-see { color: var(--st-link); }
.st-qempty .st-chips2 { justify-content: center; margin-top: 18px; }

.st-header-tools { position: relative; }
.st-qdrop { position: absolute; top: calc(100% + 8px); left: 0; right: 0; z-index: 30; box-sizing: border-box; min-width: 280px; max-height: 70vh; overflow: auto; padding: 6px; border: 1px solid var(--border); border-radius: 16px; background: var(--surface); box-shadow: 0 16px 40px rgba(0,0,0,.28); }
.st-qdrop-head { display: flex; justify-content: space-between; align-items: center; padding: 8px 8px 4px; color: var(--muted); font-size: var(--t-small); }
.st-qdrop-head b { font-weight: 600; }
.st-search-controls { display: contents; }
.st-qdrop-head button { border: 0; background: none; color: var(--st-link); font: 600 var(--t-small) var(--font); text-transform: none; letter-spacing: 0; cursor: pointer; }
.st-qdrop-row { display: flex; align-items: center; }
.st-qdrop-item { flex: 1; min-width: 0; width: 100%; display: flex; align-items: center; gap: 12px; height: 42px; padding: 0 8px; border: 0; border-radius: 8px; background: none; color: var(--text); font: var(--t-body) var(--font); text-align: left; cursor: pointer; }
.st-qdrop-item:hover, .st-qdrop-item:focus-visible { background: var(--surface-2); }
.st-qdrop-item > svg { color: var(--muted); flex: none; }
.st-qdrop-item span:not(.st-cat-icon) { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.st-qdrop-item em { font-style: normal; color: var(--muted); font-size: var(--t-small); }
.st-qdrop-item .st-cat-icon.is-sm { flex: none; width: 28px; height: 28px; border-radius: 8px; font-size: 16px; background: var(--surface-2); }
.st-qdrop-x { width: 32px; height: 32px; flex: none; display: grid; place-items: center; border: 0; border-radius: 50%; background: none; color: var(--muted); cursor: pointer; }
.st-qdrop-x:hover { background: var(--surface-2); color: var(--text); }
.st-search-cancel { display: none; border: 0; background: none; color: var(--st-link); font: 600 var(--t-body) var(--font); min-height: 38px; cursor: pointer; }
@media (max-width: 680px) {
  .st-search-cancel { display: block; }
  .st-qdrop { min-width: 0; }
}

.st-searchwrap { position: relative; flex: 0 1 300px; min-width: 0; display: flex; }
.st-searchwrap .st-searchbox { flex: 1 1 auto; }
.st-searchbox .st-search-input { -webkit-appearance: none; appearance: none; }
.st-searchbox .st-search-input::-webkit-search-cancel-button,
.st-searchbox .st-search-input::-webkit-search-decoration,
.st-searchbox .st-search-input::-webkit-search-results-button,
.st-searchbox .st-search-input::-webkit-search-results-decoration { -webkit-appearance: none; display: none; }
@media (max-width: 680px) { .st-searchwrap { flex: 1 1 auto; } }

.st-search-clear { width: 32px; height: 32px; }

/* In-place progress (install, update, Update all): the button fills up.
   See ui/ProgressFill.jsx. The layer covers the button; the button keeps the
   width it had on tap, and wide enough minimums mean the busy words fit. */
/* Every host anchors its own fill. Without this, a host that isn't positioned
   (the self-update sheet's .st-btn) lets the layer cover the whole scrim. */
.st-card-action, .st-pill, .st-dbtn, :has(> .st-fillp) { position: relative; }
.st-card-action:has(.st-fillp), .st-pill:has(.st-fillp), .st-dbtn:has(.st-fillp) { opacity: 1 !important; cursor: default; }
.st-fillp-hold { visibility: hidden; display: contents; }
.st-fillp {
  --p: 0; position: absolute; inset: 0; overflow: hidden; border-radius: inherit; pointer-events: none;
  background: color-mix(in srgb, var(--st-tint) 22%, var(--surface)); color: var(--text);
}
.st-fillp-bar { position: absolute; inset: 0; background: var(--st-primary); transform-origin: left center; transform: scaleX(var(--p)); }
.st-fillp-text { position: absolute; inset: 0; display: grid; grid-template-columns: minmax(0, 1fr); align-items: center; font-size: var(--t-small); font-weight: 600; letter-spacing: 0; }
/* Both label copies span the button, so the letters change colour exactly at
   the fill's edge. Sized to the word, they sweep at their own speed. */
.st-fillp-text > span { grid-area: 1 / 1; box-sizing: border-box; width: 100%; padding: 0 6px; overflow: hidden; text-align: center; text-overflow: ellipsis; white-space: nowrap; }
.st-fillp-text > .is-on { color: var(--st-on-primary); clip-path: inset(-2px calc((1 - var(--p)) * 100%) -2px 0); }
.st-dbtn .st-fillp-text { font-size: var(--t-small); }
/* Phones: keep row text room; the busy words step down to fit. */
@media (max-width: 680px) {
  .st-card.is-row .st-fillp-text > span { padding: 0 3px; }
  .st-ranked .st-card.is-row .st-card-byline .st-card-publisher { display: none; }
}

/* Creator storefronts: identity, one featured work, then a quiet portfolio. */
.st-creator-profile { display: flex; align-items: flex-start; gap: 24px; padding: 32px 0 28px; }
.st-creator-avatar { position: relative; flex: none; width: 88px; height: 88px; display: grid; place-items: center; overflow: hidden; border: 1px solid var(--border); border-radius: 20px; color: var(--st-link); background: color-mix(in srgb, var(--st-tint) 12%, var(--surface)); font: 600 44px/1 var(--font); }
.st-creator-avatar img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.st-creator-identity { flex: 1; min-width: 0; }
.st-creator-kicker { display: block; font-size: var(--t-small); font-weight: 600; color: var(--muted); }
.st-creator-identity h1 { margin: 8px 0 0; font: 700 var(--t-display)/1.05 var(--font); letter-spacing: -.035em; overflow-wrap: anywhere; }
.st-creator-identity p { margin: 10px 0 0; color: var(--muted); font-size: var(--t-body); line-height: 1.5; }
.st-creator-meta { display: block; margin-top: 12px; color: var(--muted); font-size: var(--t-small); }
.st-creator-source { position: relative; display: inline-flex; align-items: center; gap: 8px; min-height: var(--card-action-height, 36px); padding: 0 var(--card-action-pad, 16px); border: 1px solid var(--border); border-radius: var(--card-action-radius, 9px); background: none; color: var(--text); font: 600 var(--t-small)/1.2 var(--font); text-decoration: none; }
@media (hover: hover) { .st-creator-source:hover { border-color: var(--st-line-strong); } }
.st-creator-feature { position: relative; isolation: isolate; display: flex; align-items: flex-end; min-height: 330px; overflow: hidden; border: 1px solid var(--border); border-radius: 20px; background: #141419; color: #fff; }
.st-creator-feature-art { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 70% 40%; z-index: -2; }
.st-creator-feature::after { content: ""; position: absolute; inset: 0; z-index: -1; background: linear-gradient(90deg, rgba(6,8,18,.97), rgba(6,8,18,.92) 40%, rgba(6,8,18,.1) 85%); }
.st-creator-feature-copy { min-width: 0; padding: 32px; max-width: 530px; }
.st-creator-feature .st-creator-kicker { color: #d5c6ff; }
.st-creator-feature h2 { margin: 9px 0 10px; font: 700 var(--t-title)/1.15 var(--font); letter-spacing: -.03em; }
.st-creator-feature p { margin: 0; max-width: 34ch; color: #e3dfea; font-size: var(--t-body); line-height: 1.55; }
.st-creator-feature-copy button { display: inline-flex; align-items: center; gap: 8px; position: relative; min-height: 36px; margin-top: 21px; padding: 0 16px; border: 1px solid rgba(255,255,255,.26); border-radius: 999px; background: rgba(255,255,255,.16); color: #fff; font: 600 var(--t-small)/1.2 var(--font); cursor: pointer; -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px); }
@media (hover: hover) { .st-creator-feature-copy button:hover { background: rgba(255,255,255,.24); } }
.st-creator-feature-copy > span:last-child { display: block; margin-top: 15px; font-size: var(--t-small); color: #d4ccdf; }
.st-creator-work { margin-top: 32px; }
.st-creator-work-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 16px; margin-bottom: 18px; }
.st-creator-work h2 { min-width: 0; margin: 0; font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; }
.st-creator-filters { display: flex; flex-wrap: wrap; gap: 8px; }
.st-creator-filters button { position: relative; min-height: 36px; padding: 0 14px; border: 1px solid var(--border); border-radius: 999px; color: var(--muted); background: none; font: 600 var(--t-small) var(--font); cursor: pointer; }
@media (hover: hover) { .st-creator-filters button:hover { color: var(--text); } }
.st-creator-filters button[aria-pressed="true"] { border-color: var(--text); background: var(--text); color: var(--bg); }
@media (any-pointer: coarse) { :is(.st-creator-source, .st-creator-feature-copy button, .st-creator-filters button)::after { content: ""; position: absolute; inset: -5px 0; } }
.st-creator-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); align-items: start; gap: 24px 24px; }
.st-creator-card { display: block; min-width: 0; padding: 0; border: 0; border-radius: 16px; text-align: left; color: var(--text); background: none; font: inherit; cursor: pointer; }
.st-creator-art { position: relative; aspect-ratio: 16 / 10; overflow: hidden; border: 1px solid var(--border); border-radius: 12px; background: var(--surface-2, var(--surface)); }
.st-creator-card-art { display: block; width: 100%; height: 100%; object-fit: cover; transition: transform .2s; }
.st-creator-card:hover .st-creator-card-art { transform: scale(1.025); }
.st-creator-no-art { height: 100%; display: grid; place-items: center; }
.st-creator-no-art .st-hero-icon { width: 88px; height: 88px; }
.st-creator-card-info { display: flex; align-items: flex-start; gap: 12px; padding: 13px 0 4px; }
.st-creator-card-info > .st-icon-wrap { flex: none; width: 46px; height: 46px; border-radius: 12px; }
.st-creator-card-info > div:last-child { min-width: 0; }
.st-creator-card h3 { margin: 0; font-size: var(--t-body); font-weight: 600; line-height: 1.35; }
.st-creator-card-info span { display: block; margin-top: 4px; color: var(--muted); font-size: var(--t-small); line-height: 1.4; }
.st-creator-card p { margin: 7px 0 0; color: var(--muted); font-size: var(--t-small); line-height: 1.5; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.st-creator button:focus-visible, .st-creator a:focus-visible { outline: 2px solid var(--accent); outline-offset: 4px; }
@media (max-width: 680px) {
  .st-creator-profile { padding: 24px 0; gap: 16px; flex-wrap: wrap; }
  .st-creator-avatar { width: 65px; height: 65px; border-radius: 20px; font-size: 34px; }
  .st-creator-identity { flex-basis: calc(100% - 81px); }
  .st-creator-identity p { font-size: var(--t-small); }
  .st-creator-feature { min-height: 340px; }
  .st-creator-feature-copy { padding: 24px; }
  .st-creator-feature::after { background: linear-gradient(0deg, rgba(6,8,18,.98), rgba(6,8,18,.93) 58%, rgba(6,8,18,.1)); }
  .st-creator-feature-art { object-position: 65% center; }
  .st-creator-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px 16px; }
  .st-creator-art { aspect-ratio: 1.25; }
  .st-creator-card-info { gap: 8px; }
  .st-creator-card h3 { font-size: var(--t-body); }
  .st-creator-card-info span { font-size: var(--t-small); }
  .st-creator-work-head h2 { width: 100%; font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; }
}
@media (prefers-reduced-motion: reduce) { .st-creator-card-art { transition: none; } }

/* Möbius's own page: a violet cover that fades into the page, floating its app
   icons around the logo, then plain rows in groups. */
.st-root { --st-official-wash: color-mix(in srgb, var(--accent) 20%, var(--bg)); }
.st-lnav[data-cover] { border-bottom-color: transparent; background: var(--st-official-wash); }
.st-scroll:has(> * .st-official-cover) { padding-top: 0; }
.st-official { padding-bottom: 24px; }
.st-official-cover { position: relative; left: 50%; width: calc(100vw + 2px); height: 370px; transform: translateX(-50%); overflow: hidden; background: linear-gradient(var(--st-official-wash), var(--bg) 96%); }
.st-official-sky { position: absolute; inset: 0 0 48px; max-width: 1240px; margin: 0 auto; }
.st-official-float { position: absolute; left: var(--x); top: var(--y); width: var(--size); height: var(--size); translate: -50% -50%; }
.st-official-float > .st-icon-wrap { width: 100%; height: 100%; margin: 0; border: 0; background: none; box-shadow: none; animation: none; }
.st-official-float > .st-icon-wrap .st-icon-img { width: 100%; height: 100%; }
.st-official-float > .st-icon-wrap--letter { visibility: hidden; }
.st-official-mark { position: absolute; left: 50%; top: 49%; width: 216px; height: 216px; translate: -50% -50%; object-fit: contain; }
@media (prefers-reduced-motion: no-preference) {
  .st-official-float { animation: st-official-drift 7s ease-in-out infinite alternate; }
  .st-official-float:nth-child(3n) { animation-duration: 9s; animation-delay: -3s; }
  .st-official-float:nth-child(3n + 1) { animation-duration: 8s; animation-delay: -5s; }
  @keyframes st-official-drift { from { transform: translateY(-4px); } to { transform: translateY(5px); } }
}
.st-official-head { position: relative; display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; }
.st-official-name { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; }
.st-official-head h1 { margin: 0; font: 700 var(--t-display)/1.05 var(--font); letter-spacing: -.035em; }
.st-official-head p { margin: 12px 0 0; font-size: var(--t-body); line-height: 1.5; }
.st-official-badge { display: inline-flex; align-items: center; gap: 5px; min-height: 28px; padding: 0 11px 0 8px; border-radius: 999px; background: var(--text); color: var(--bg); font: 600 var(--t-small)/1 var(--font); }
.st-official-group { margin-top: 40px; }
.st-official-group h2 { margin: 0 0 14px; font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; }
.st-official :is(.st-official-rows, .st-official-starts) { display: grid; margin: 0; padding: 0; list-style: none; }
.st-official-rows { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px 28px; }
.st-official-starts { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 20px; }
.st-official li { min-width: 0; }
.st-official-start, .st-official-row { display: block; width: 100%; padding: 0; border: 0; border-radius: 14px; background: none; color: var(--text); font: inherit; text-align: left; cursor: pointer; }
.st-official-row { width: calc(100% + 16px); margin: 0 -8px; padding: 8px; border-radius: 16px; }
.st-official-art { display: block; overflow: hidden; aspect-ratio: 16 / 10; margin-bottom: 12px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface-2); }
.st-official-art img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: 72% 50%; transition: transform .2s; }
.st-official-app { display: flex; align-items: center; gap: 14px; min-height: 56px; }
.st-official-start .st-official-app { align-items: flex-start; gap: 12px; }
.st-official-app > .st-icon-slot { flex: none; margin: 0; }
.st-official-app .st-icon-wrap { width: 56px; height: 56px; border-radius: 13px; }
.st-official-start .st-icon-wrap { width: 40px; height: 40px; border-radius: 10px; }
.st-official-copy { display: block; min-width: 0; }
.st-official-copy > strong { display: block; font-size: var(--t-body); font-weight: 600; line-height: 1.35; }
.st-official-copy > strong + span { display: -webkit-box; margin-top: 2px; overflow: hidden; color: var(--muted); font-size: var(--t-small); line-height: 1.4; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.st-official button:focus-visible, .st-official a:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
@media (hover: hover) { .st-official-row:hover { background: var(--surface); } .st-official-start:hover .st-official-art img { transform: scale(1.025); } }
@media (prefers-reduced-motion: reduce) { .st-official-art img { transition: none; } }
@media (max-width: 900px) {
  .st-official-rows { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .st-official-starts { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 680px) {
  .st-official .st-official-starts { grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: min(78%, 290px); gap: 14px; margin-inline: -16px; padding-inline: 16px; overflow-x: auto; overscroll-behavior-x: contain; scroll-padding-inline: 16px; scroll-snap-type: x mandatory; scrollbar-width: none; }
  .st-official-starts > li { scroll-snap-align: start; }
  .st-official-cover { height: 290px; }
  .st-official-sky { bottom: 28px; }
  .st-official-mark { width: 148px; height: 148px; }
  .st-official-float { width: var(--phone-size, 60px); height: var(--phone-size, 60px); left: var(--px); top: var(--py); }
  .st-official-float:nth-child(1) { --px: 17%; --py: 20%; }
  .st-official-float:nth-child(2) { --px: 83%; --py: 20%; }
  .st-official-float:nth-child(3) { --px: 14%; --py: 60%; --phone-size: 54px; }
  .st-official-float:nth-child(4) { --px: 86%; --py: 60%; --phone-size: 54px; }
  .st-official-float:nth-child(5) { --px: 37%; --py: 9%; --phone-size: 40px; }
  .st-official-float:nth-child(6) { --px: 63%; --py: 9%; --phone-size: 40px; }
  .st-official-float:nth-child(7) { --px: 33%; --py: 91%; --phone-size: 42px; }
  .st-official-float:nth-child(8) { --px: 67%; --py: 91%; --phone-size: 42px; }
  .st-official-float:nth-child(n + 9) { display: none; }
  .st-official-head { flex-direction: column; align-items: flex-start; gap: 16px; }
  .st-official-group { margin-top: 32px; }
  .st-official-rows { grid-template-columns: minmax(0, 1fr); gap: 2px; }
}

/* Row hover: rows only have a divider above them, so hover is a
   soft rounded highlight behind the whole row rather than a coloured line,
   and the first row of a list highlights like every other. Shelves get a
   little side room so the highlight is not clipped by their scroller. */
@media (hover: hover) {
  .st-card.is-row, .st-card.is-list { isolation: isolate; }
  .st-card.is-row::before, .st-card.is-list::before {
    content: ""; position: absolute; inset: 4px -10px; border-radius: 16px; z-index: -1;
    background: color-mix(in srgb, var(--text) 6%, transparent);
    opacity: 0; transition: opacity .15s; pointer-events: none;
  }
  .st-card.is-row:has(.st-card-open:hover)::before, .st-card.is-list:has(.st-card-open:hover)::before { opacity: 1; }
}
.st-rowshelf { padding-inline: 12px; margin-inline: -12px; scroll-padding-inline: 12px; }

/* ===== Library as tabs =====================================================
   A plain text tab strip between the Store header and the page, one focused
   page per tab. It is not part of what scrolls or changes, so it stays put
   whichever page is open. */
.st-upload-btn {
  display: inline-flex; align-items: center; gap: 8px; flex: none; height: 40px; padding: 0 16px 0 12px;
  border: 0; border-radius: 999px; background: var(--st-primary); color: var(--st-on-primary);
  font: 600 var(--t-body) var(--font); cursor: pointer; transition: filter .15s, transform .12s;
}
.st-upload-btn:hover { filter: brightness(1.07); }
.st-upload-btn:active { transform: scale(.96); }
.st-upload-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.st-root { --st-strip: 0px; }
.st-root:has(> .st-libtabs-frame) { --st-strip: 66px; }
.st-libtabs-frame {
  position: relative; z-index: 4; flex: none; box-sizing: border-box; height: var(--st-strip); padding-block: 8px 2px;
  width: min(100%, calc(var(--st-rail) + 32px)); margin-inline: auto;
  padding-inline: max(16px, env(safe-area-inset-left)) max(16px, env(safe-area-inset-right)); background: var(--bg);
}
/* The page fades out under the strip as it scrolls, like under the header. The
   cover is as wide as the window, so the fade is too. */
.st-libtabs-frame::after {
  content: ""; position: absolute; top: 100%; left: 50%; width: 100vw; margin-left: -50vw; height: 14px; pointer-events: none;
  background: linear-gradient(var(--bg), transparent);
}
.st-libtabs-frame ~ .st-scroll { padding-top: 14px; }
.st-libtabs {
  --fade-l: 0px; --fade-r: 0px;
  display: flex; gap: 0 26px; overflow-x: auto; overflow-y: hidden; overscroll-behavior-x: contain; scrollbar-width: none;
  mask-image: linear-gradient(to right, transparent, #000 var(--fade-l), #000 calc(100% - var(--fade-r)), transparent);
}
.st-libtabs-frame[data-overflow-before] > .st-libtabs { --fade-l: 18px; }
.st-libtabs-frame[data-overflow-after] > .st-libtabs { --fade-r: 18px; }
.st-libtabs::-webkit-scrollbar { display: none; }
.st-libtab {
  position: relative; display: inline-flex; align-items: center; flex: none; min-height: 48px; padding: 0;
  border: 0; background: none; color: var(--muted); font: 700 var(--t-body)/1 var(--font); letter-spacing: -.01em; cursor: pointer; white-space: nowrap;
}
.st-libtab:hover, .st-libtab[aria-selected="true"] { color: var(--text); }
.st-libtab:focus-visible { outline: 2px solid var(--accent); outline-offset: -4px; border-radius: 12px; }
/* The count is the sidebar's purple pill. It sits above the label's end, clear
   of the next tab, so arriving or leaving never moves the tabs. */
.st-libtab-count { position: absolute; left: calc(100% - 4px); top: 1px; box-sizing: border-box; min-width: 17px; padding: 0 4px; border-radius: 999px; background: var(--accent-fill, var(--accent)); color: var(--accent-fg); font: 700 var(--t-micro)/1.3 var(--font); letter-spacing: 0; text-align: center; font-variant-numeric: tabular-nums; }
/* On a wide screen the strip is the page's title, with the other pages beside
   it: the same size and weight, so it never reads as a second menu. */
@media (min-width: 681px) {
  .st-libtabs { gap: 0 clamp(20px, 2.4vw, 30px); }
  .st-libtab { min-height: 56px; font: 700 var(--t-title)/1.15 var(--font); letter-spacing: -.03em; }
}
.st-libbar { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 40px; margin-block: 0 14px; }
.st-libbar p { margin: 0; max-width: 62ch; color: var(--muted); font-size: var(--t-small); line-height: 1.45; }
.st-libempty { display: grid; justify-items: center; gap: 6px; padding: 56px 20px; text-align: center; }
.st-libempty b { font-size: var(--t-body); }
.st-libempty span { max-width: 40ch; color: var(--muted); font-size: var(--t-small); }
/* Rows share title, muted publisher, one summary, and actions. */
.st-libpane .st-lib-panel { padding: 0; border: 0; border-radius: 0; background: none; overflow: visible; }
.st-libpane .st-lib-panel > * + * { border-top: 0; }
/* An open More menu lifts its row. */
.st-root .st-libpane .st-card.is-list::before { content: none; }
.st-libpane .st-card.is-list:has(.st-rowmenu-btn[aria-expanded="true"]) { z-index: 5; }
.st-libpane .st-card.is-list {
  position: relative; grid-template-columns: 52px minmax(0, 1fr) auto; grid-template-rows: 1fr 1fr;
  column-gap: 14px; row-gap: 2px; min-height: 68px; padding: 8px 0; border: 0; border-radius: 0; background: none;
}
.st-libpane .st-card.is-list .st-icon-slot { grid-row: 1 / 3; align-self: center; }
.st-libpane .st-card.is-list .st-icon-wrap { width: 52px; height: 52px; border-radius: 13px; }
.st-libpane .st-card.is-list .st-card-open { grid-row: 1; align-self: end; font-size: var(--t-body); font-weight: 600; line-height: 1.3; }
.st-libpane .st-card.is-list :is(.st-card-desc, .st-card-update-summary) {
  grid-column: 2; grid-row: 2; align-self: start; min-width: 0; margin: 0; color: var(--muted); font-size: var(--t-small); line-height: 1.35;
}
.st-libpane .st-card.is-list .st-card-desc, .st-card-update-line {
  display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.st-card-update-summary { display: grid; justify-items: start; gap: 3px; }
.st-card-update-line { max-width: 100%; }
.st-card-update-version { color: var(--text); font-weight: 600; font-variant-numeric: tabular-nums; }
.st-libpane .st-card.is-list .st-card-status-row { grid-column: 3; grid-row: 1 / 3; flex-wrap: nowrap; gap: 6px; justify-content: flex-end; }
.st-libpane .st-lib-action { min-width: 96px; min-height: 36px; padding: 6px 12px; }
.st-libpane .st-lib-action:has(.st-fillp) { opacity: 1; }
.st-rowmenu { position: relative; z-index: 2; }
.st-rowmenu-btn { display: grid; place-items: center; width: 34px; height: 34px; border: 0; border-radius: 50%; background: none; color: var(--muted); cursor: pointer; }
.st-rowmenu-btn:hover, .st-rowmenu-btn[aria-expanded="true"] { background: var(--surface-2); color: var(--text); }
.st-rowmenu-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.st-rowmenu-pop { position: absolute; top: calc(100% + 6px); right: 0; z-index: 20; min-width: 160px; padding: 6px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); box-shadow: 0 14px 34px rgba(0,0,0,.32); }
.st-rowmenu-pop button { display: block; width: 100%; height: 38px; padding: 0 12px; border: 0; border-radius: 8px; background: none; color: var(--text); font: 600 var(--t-small) var(--font); text-align: left; cursor: pointer; }
.st-rowmenu-pop button:hover, .st-rowmenu-pop button:focus-visible { background: var(--surface-2); }
.st-rowmenu-pop button:focus-visible { outline: 2px solid var(--accent-text, var(--accent)); outline-offset: -2px; }
@media (max-width: 680px) {
  .st-upload-btn { height: 38px; padding: 0 14px 0 10px; }
  .st-libtabs { gap: 0 clamp(12px, 4.2vw, 18px); }
  .st-root:has(> .st-libtabs-frame) { --st-strip: 54px; }
  .st-libtabs-frame { padding-block: 4px 2px; }
}
/* All five tabs stay in view on the narrowest phones. */
@media (max-width: 400px) {
  .st-libtabs { gap: 0 clamp(9px, 24vw - 68px, 18px); }
  .st-libtab { font-size: var(--t-small); letter-spacing: -.02em; }
  /* Room for a two-digit count, kept with or without one so the tabs never move. */
  .st-libtab[data-library-tab="update"] { margin-right: clamp(0px, 63px - 17.5vw, 7px); }
}
@media (max-width: 480px) {
  /* Keep the summary wide when a full-sized action needs its own row. */
  .st-libpane .st-card.is-list:has(.st-card-status-row > button) {
    grid-template-columns: 52px minmax(0, 1fr); grid-template-rows: 1fr 1fr auto;
  }
  .st-libpane .st-card.is-list:has(.st-card-status-row > button) .st-card-status-row {
    grid-column: 2; grid-row: 3; justify-content: flex-start; margin-top: 2px;
  }
}

/* Phone title rows and the Search tab (after the base rules they adjust). */
@media (max-width: 680px) {
  .st-scroll .st-pagehead { padding-top: 0; }
  .st-mobius-back {
    display: inline-flex; align-items: center; gap: 2px; height: 40px; padding: 0 10px 0 2px; margin-left: -6px;
    border: 0; border-radius: 12px; background: none; color: var(--st-link); font: 600 var(--t-body) var(--font); cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .st-mobius-back:active { opacity: .6; }
  .st-mobius-back:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .st-phone-search { display: flex; align-items: center; gap: 12px; margin-top: 14px; }
  .st-phone-search .st-searchwrap { flex: 1; min-width: 0; }
  .st-phone-search .st-searchbox { width: 100%; }
  .st-search-landing { margin-top: 10px; }
  .st-search-landing .st-qdrop-head { padding-inline: 0; margin-top: 12px; }
  .st-search-landing .st-qdrop-item { padding-inline: 0; height: 48px; }
  .st-search-landing .st-qdrop-item .st-cat-icon.is-sm { width: 34px; height: 34px; font-size: 18px; }
}

/* Phones: every small control gets a 44px tap area without changing its look. */
@media (max-width: 680px) {
  .st-card-action, .st-rowmenu-btn, .st-mobius-back, .st-search-clear, .st-icon-btn,
  .st-spotlight-pagination > button, .st-spotlight-toggle, .st-spotlight-open { position: relative; }
  .st-card-action::before, .st-rowmenu-btn::before, .st-mobius-back::before, .st-search-clear::before, .st-icon-btn::before,
  .st-spotlight-pagination > button::before, .st-spotlight-toggle::before, .st-spotlight-open::before {
    content: ""; position: absolute; top: 50%; left: 50%;
    width: max(100%, 44px); height: max(100%, 44px); transform: translate(-50%, -50%);
  }
}

/* The Store shares this bar with the shell's menu on compact workspaces. It is
   as tall as the Möbius bar it stands in for (46px up to 620px wide, 58px above),
   so the logo and the page stay put when the Store opens. */
.st-root { --st-bar: 58px; }
@media (max-width: 620px) { .st-root { --st-bar: 46px; } }
@media (max-width: 680px) {
  .st-phonebar { flex-shrink: 0; padding: 0 max(16px, env(safe-area-inset-right)) 0 max(16px, env(safe-area-inset-left)); background: var(--bg); }
  .st-phonebar + .st-scroll { padding-top: 8px; }
  .st-phonebar { overflow: hidden; }
  .st-storebar { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; height: var(--st-bar); padding-bottom: 1px; }
  .st-phonebar.has-shell-menu .st-storebar-start { min-width: 44px; }
  .st-storebar-start { justify-self: start; }
  .st-storebar-brand { display: flex; align-items: center; gap: 8px; font: 700 var(--t-body) var(--font); letter-spacing: 0; }
  .st-storebar-brand img { width: 26px; height: 26px; border-radius: 8px; }
}

/* Phones: a clear Publish an app button at the top of Library. */
.st-upload-wide {
  display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 46px; margin: 4px 0 2px;
  border: 1px solid color-mix(in srgb, var(--st-tint) 55%, var(--border)); border-radius: 14px;
  background: color-mix(in srgb, var(--st-tint) 10%, var(--surface)); color: var(--text); font: 600 var(--t-body) var(--font); cursor: pointer;
}
.st-upload-wide svg { color: var(--st-link); }
.st-upload-wide:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.st-rowmenu-pop button.is-danger { color: var(--danger-text, var(--danger)); }

/* New App Store version: a centred alert over the Store, once per visit. */

/* Publish an app picker: one quiet heading, then one card of apps, each with
   a status dot and a single Store pill — the same shape as Our picks. */
.st-publish-heading.is-choose { align-items: flex-end; margin: 0 0 20px; padding: 0; border-bottom: 0; }
.st-publish-heading.is-choose h2 { font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; }
.st-publish-heading.is-choose p { margin-top: 2px; }
.st-publish-list.is-card { column-gap: 40px; padding: 6px 24px; border: 1px solid var(--border); border-radius: 20px; background: var(--surface); }
.st-publish-list.is-card .st-publish-row { grid-template-columns: auto minmax(0, 1fr) auto; gap: 16px; min-height: 0; padding: 14px 0; border-bottom: 0; border-top: 1px solid var(--border); }
.st-publish-list.is-card .st-publish-row:nth-child(-n+2) { border-top: 0; }
.st-publish-list.is-card .st-publish-icon { width: 52px; height: 52px; border-radius: 12px; }
.st-publish-list.is-card .st-publish-row-copy h3 { font-size: var(--t-body); font-weight: 600; }
.st-publish-status { display: inline-flex; align-items: center; gap: 7px; }
.st-publish-row-copy .st-publish-status { font-size: var(--t-small); }
.st-publish-status::before { content: ""; flex: none; width: 7px; height: 7px; border-radius: 50%; background: color-mix(in srgb, var(--muted) 70%, transparent); }
.st-publish-status.is-live::before { background: var(--green); }
.st-publish-status.is-pending::before { background: var(--st-star); }
.st-publish-status.is-problem::before { background: var(--danger); }
.st-publish-pill {
  position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  width: fit-content; max-width: 100%; min-height: var(--card-action-height, 36px); padding: 0 var(--card-action-pad, 16px);
  border: 1px solid var(--btn-edge, color-mix(in srgb, var(--text) 12%, transparent));
  border-radius: var(--card-action-radius, 9px);
  background: var(--btn-fill, var(--surface-2)); color: var(--text);
  font: 600 var(--t-small)/1.2 var(--font); white-space: nowrap; cursor: pointer;
  touch-action: manipulation;
  transition: background 0.14s ease, transform 0.1s ease;
}
@media (hover: hover) { .st-publish-pill:not(:disabled):hover { background: color-mix(in srgb, var(--st-tint) 14%, var(--surface-2, var(--surface))); } }
@media (prefers-reduced-motion: no-preference) { .st-publish-pill:not(:disabled):active { transform: scale(0.97); } }
.st-publish-pill:disabled { opacity: 0.5; cursor: default; }
.st-publish-advanced { margin-top: -12px; border: 0; background: transparent; overflow: visible; }
.st-publish-advanced > summary { display: inline-flex; justify-content: flex-start; gap: 6px; min-height: 44px; padding: 0; color: var(--muted); font-size: var(--t-small); font-weight: 600; cursor: pointer; list-style: none; }
.st-publish-advanced > summary span { color: var(--st-link); font-size: var(--t-small); font-weight: 600; }
.st-publish-advanced[open] > summary { border-bottom: 0; }
.st-publish-advanced .st-publish-review { margin-top: 8px; border: 1px solid var(--border); border-radius: 16px; background: var(--surface); }
@media (max-width: 900px) {
  .st-publish-list.is-card { grid-template-columns: minmax(0, 1fr); padding: 2px 16px; border-radius: 18px; }
  .st-publish-list.is-card .st-publish-row:nth-child(2) { border-top: 1px solid var(--border); }
}
@media (max-width: 680px) {
  .st-publish-heading.is-choose { align-items: stretch; gap: 14px; }
  .st-publish-heading.is-choose .st-publish-heading-actions { width: 100%; }
  .st-publish-list.is-card .st-publish-row { grid-template-columns: auto minmax(0, 1fr) auto; gap: 12px; }
}
@media (max-width: 430px) {
  .st-publish-list.is-card { padding-inline: 14px; }
  .st-publish-list.is-card .st-publish-row-copy h3 { white-space: normal; }
  .st-publish-pill-rest { display: none; }
}

/* Desktop rhythm, in line with the other Möbius apps: sections 32px apart,
   rows a little over a 44px tap target with room around them, and a shorter
   spotlight than phones. Phones keep their own spacing above. */
@media (min-width: 681px) {
  .st-sec { margin-top: 32px; }
  .st-sh { margin-bottom: 12px; }
  .st-pagehead { padding: 16px 0 12px; }
  .st-catalog-sections { gap: 24px; }
  .st-spotlight-slide { min-height: clamp(280px, 26vw, 360px); }
  .st-today { margin-top: 0; }
  .st-fcard { min-height: 300px; }
  .st-card.is-row { grid-template-columns: 56px minmax(0, 1fr) auto; min-height: 92px; padding: 10px 0; column-gap: 16px; }
  .st-card.is-row .st-icon-wrap { width: 56px; height: 56px; border-radius: 15px; }
  .st-catrow { min-height: 50px; }
  .st-dh { margin-top: 12px; gap: 22px; }
  .st-dh .st-hero-icon { width: 104px; height: 104px; border-radius: 24px; }
  .st-dh-acts { margin-top: 13px; }
  .st-strip { margin-top: 20px; padding: 12px 0; }
  .st-shot .st-detail-gallery-image { height: clamp(320px, 32vw, 440px); }
  /* A loading or failed tile keeps the loaded image's height so the page below never moves. */
  .st-shot:not([data-state="ready"]) { height: clamp(320px, 32vw, 440px); aspect-ratio: auto; }
}
.st-card-when { color: var(--text); font-weight: 600; }

/* Library rows hide the seal because the tab already says installed; Saved
   mixes installed and not-yet-installed apps, so it keeps the seal. */
.st-libpane.is-saved .st-lib-panel .st-installed-dot { display: flex; }
/* Get, Install, Update and Open share the question-card button: Get, Install
   and Update take the neutral fill, Open (secondary) only the outline. They are
   round (owner's choice, 2026-12-24), as is Explore on the featured artwork. */
.st-root [data-tone]:is(.st-card-action, .st-pill, .st-spotlight-open, .st-dbtn) {
  min-height: var(--card-action-height, 36px); width: auto; height: auto; padding: 0 var(--card-action-pad, 16px);
  border: 1px solid var(--btn-edge, color-mix(in srgb, var(--text) 12%, transparent)); border-radius: 999px;
  background: var(--btn-fill, var(--surface-2)); color: var(--text);
  font: 600 var(--t-small)/1.2 var(--font); white-space: nowrap;
}
.st-root [data-tone="secondary"]:is(.st-card-action, .st-pill, .st-spotlight-open, .st-dbtn) {
  background: transparent; border-color: var(--border);
}
/* On featured artwork (dark in both themes) the same button is a light glass. */
.st-fcard [data-tone], .st-spotlight-slide [data-tone] {
  --btn-fill: rgba(255,255,255,.16); --btn-edge: rgba(255,255,255,.26); --border: rgba(255,255,255,.4); --text: #fff;
  -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px);
}
.st-root .st-card-action[data-tone]:not(.st-lib-action) { min-width: 72px; }
.st-root .st-spotlight-open:disabled { opacity: .65; cursor: default; }
.st-status-badge {
  display: inline-flex; width: fit-content; max-width: 100%; align-items: center;
  padding: 2px 8px; border-radius: 999px; background: var(--surface-2); color: var(--muted);
  font: 600 var(--t-micro)/1.4 var(--font);
}
.st-status-badge.is-warning {
  color: var(--st-warning-text);
  background: color-mix(in srgb, var(--st-warning) 14%, var(--surface));
}
.st-libpane .st-card-update-summary .st-status-badge.is-warning {
  gap: 5px;
  color: var(--text); background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--border);
}
.st-card-update-summary .st-access-widening-icon { flex: none; }
.st-fcard-copy > .st-status-badge { margin-top: 7px; }
.st-detail-gallery[data-single] .st-shot { max-width: 100%; }
.st-detail-gallery[data-single] .st-shot[data-state="ready"] .st-detail-gallery-image {
  height: auto; width: auto; max-width: 100%; max-height: min(60vh, 560px);
}
.st-hero-icon, .st-icon-wrap { background-color: var(--surface-2); box-shadow: inset 0 0 0 1px var(--border); }
.st-fcard.is-art-loading .st-fcard-art, .st-icon-loading .st-icon-img { opacity: 0; }
.st-fcard.is-art-loading, .st-icon-loading {
  background-image: linear-gradient(110deg, transparent 30%, color-mix(in srgb, var(--muted) 24%, transparent) 50%, transparent 70%);
  background-size: 230% 100%;
}
@media (prefers-reduced-motion: no-preference) {
  .st-fcard.is-art-loading, .st-icon-loading { animation: st-image-skeleton 1.8s linear infinite; }
  @keyframes st-image-skeleton { from { background-position: 105% 0; } to { background-position: -105% 0; } }
}
@media (max-width: 480px) {
  .st-card.is-row { grid-template-columns: 52px minmax(0, 1fr); grid-template-rows: auto auto; column-gap: 12px; }
  .st-card.is-row .st-icon-wrap { width: 52px; height: 52px; }
  .st-card.is-row .st-card-status-row { grid-row: auto; grid-column: 2; justify-self: start; margin-top: 6px; }
}

.st-mine-description {
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; white-space: normal; overflow: hidden;
}
.st-mine-description { color: var(--muted); font: 400 var(--t-small)/1.35 var(--font); }
.st-mine-copy strong { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
@media (max-width: 480px) {
  .st-root .st-libpane .st-lib-action { min-height: 44px; }
  .st-mine-row { grid-template-columns: auto minmax(0, 1fr); }
  .st-mine-row .st-mine-view { grid-column: 2; justify-self: start; }
}

.st-detail-action-skeleton {
  display: inline-block; flex: 0 0 104px; height: 36px; border-radius: 9px;
}
.st-root .st-icon-loading { background-color: color-mix(in srgb, var(--surface-2) 85%, var(--muted)); }
.st-header[data-compact-menu] {
  padding-block: 0;
  padding-inline-start: calc(max(8px, var(--mobius-safe-left, 0px)) + 48px);
  padding-inline-end: max(12px, var(--mobius-safe-right, 0px));
}
.st-header[data-compact-menu] .st-title-row {
  min-height: calc(var(--st-bar) - 1px);
  gap: 0 8px;
  grid-template-columns: auto minmax(0, 1fr) clamp(144px, 24%, 185px);
}
.st-header[data-compact-menu] .st-store-brand { gap: 7px; }
.st-header[data-compact-menu] .st-brand-icon { width: 28px; height: 28px; }
.st-header[data-compact-menu] .st-tab { min-height: calc(var(--st-bar) - 1px); padding-inline: 8px; }
@media (max-width: 680px) {
  .st-phonebar.has-shell-menu { padding-inline-start: max(16px, var(--mobius-safe-left, 0px)); padding-inline-end: max(16px, var(--mobius-safe-right, 0px)); }
}

/* Browse shows maintenance as text; only Library owns the action buttons. */
.st-library-status { color: var(--st-link); font: 600 var(--t-small)/1.35 var(--font); }
.st-library-status[data-status="needs"] { color: var(--st-warning-text); }
.st-fcard .st-library-status, .st-spotlight-slide .st-library-status,
.st-creator-feature .st-library-status { color: #e6deff; }
.st-fcard .st-library-status[data-status="needs"], .st-spotlight-slide .st-library-status[data-status="needs"],
.st-creator-feature .st-library-status[data-status="needs"] { color: #ffba79; }
.st-fcard-row > .st-library-status { flex: 0 0 auto; max-width: 46%; }
.st-detail-status-link { display: inline-flex; align-items: center; min-height: 44px; color: var(--st-link); text-underline-offset: .15em; }
.st-detail-status-link:has([data-status="needs"]) { color: var(--st-warning-text); }
.st-creator-feature .st-library-status { display: block; margin-top: 12px; }
.st-creator-feature button.st-creator-feature-route {
  position: absolute; z-index: 2; inset: 0; margin: 0; padding: 0; border: 0; border-radius: inherit; background: transparent; cursor: pointer;
}
.st-creator-feature button.st-creator-feature-route:focus-visible { outline-offset: -3px; }
.st-creator-card-info > .st-icon-slot { margin: 0; flex: none; }
.st-creator-card-info > .st-icon-slot > .st-icon-wrap { width: 46px; height: 46px; border-radius: 12px; }
@media (max-width: 680px) { .st-creator-card-info > .st-icon-slot > .st-icon-wrap { width: 36px; height: 36px; border-radius: 10px; } }
.st-spotlight-route {
  position: absolute; z-index: 2; inset: 0; border: 0; border-radius: inherit; background: transparent; cursor: pointer;
}
.st-spotlight-route:focus-visible { outline: 2px solid #e6deff; outline-offset: -3px; }
.st-spotlight-icon-slot, .st-dh-icon-slot { position: relative; flex: none; width: fit-content; }
.st-spotlight-icon-slot { --st-seal-ring: #111; }
@media (max-width: 460px) {
  .st-spotlight-icon-slot { grid-area: icon; align-self: end; }
  .st-spotlight-slide-copy .st-spotlight-icon-slot .st-icon-wrap { width: 50px; height: 50px; border-radius: 12px; }
  .st-spotlight-slide-copy > .st-library-status { grid-area: open; justify-self: start; }
}
.st-dh-icon-slot { grid-row: 1 / 4; }
.st-installed-dot:has(.is-update) { background: var(--st-primary); color: var(--st-on-primary); }
.st-libpane [data-library-item]:focus { outline: none; }
.st-libpane [data-library-highlight]::after {
  content: ""; position: absolute; inset: 2px -6px; z-index: 2; pointer-events: none;
  border: 2px solid var(--text); border-radius: 10px;
}
@media (prefers-reduced-motion: no-preference) {
  .st-libpane [data-library-highlight]::after { animation: st-library-flash 2s ease-out both; }
}
@keyframes st-library-flash {
  0%, 62% { opacity: 1; }
  100% { opacity: 0; }
}

/* ===== Library ========================================================= */

.st-lib-home, .st-lib-collection, .st-lib-app { padding-bottom: 24px; }
.st-lib-sec { margin-top: 26px; }
.st-lib-sec:first-child { margin-top: 4px; }
.st-lib-sech { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.st-lib-sech h2 { margin: 0; font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; }

.st-lib-needs { display: flex; flex-direction: column; border: 1px solid var(--border); border-radius: 14px; overflow: hidden; background: var(--surface); }
.st-lib-need-name { font-weight: 600; font-size: var(--t-body); }
.st-lib-need-reason { color: var(--muted); font-size: var(--t-small); }
.st-lib-go { display: inline-flex; align-items: center; gap: 2px; flex: none; min-height: 36px; padding: 0 2px; border: 0; background: none; color: var(--st-link); font: 600 var(--t-body) var(--font); white-space: nowrap; cursor: pointer; }
.st-lib-go:disabled { opacity: .55; cursor: default; }
button.st-lib-go:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 6px; }

.st-lib-poster {
  --lib-tone: var(--surface-2);
  position: relative; overflow: hidden; border-radius: 12px; aspect-ratio: 2 / 3;
  background: linear-gradient(180deg, color-mix(in srgb, var(--lib-tone) 58%, var(--surface)) 0%,
    color-mix(in srgb, var(--lib-tone) 20%, var(--surface)) 58%, var(--surface) 100%);
}
.st-lib-poster-icon { position: absolute; left: 50%; top: 38%; width: 52%; aspect-ratio: 1; transform: translate(-50%, -50%); filter: drop-shadow(0 8px 14px rgba(0, 0, 0, .28)); }
.st-lib-poster-icon .st-icon-wrap { width: 100%; height: 100%; border-radius: 22%; background: transparent; }
.st-lib-capsule { flex: none; width: 132px; padding: 0; border: 0; background: none; color: var(--text); text-align: left; font-family: var(--font); cursor: pointer; scroll-snap-align: start; }
.st-lib-capsule:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; border-radius: 12px; }
@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  .st-lib-capsule .st-lib-poster { transition: transform .18s ease; }
  .st-lib-capsule:hover .st-lib-poster { transform: translateY(-3px); }
}
.st-lib-capsule-name { display: block; margin-top: 8px; font-weight: 600; font-size: var(--t-body); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.st-lib-capsule-sub { display: block; color: var(--muted); font-size: var(--t-small); }
.st-lib-tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 12px; }
.st-lib-tile { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-height: 116px; padding: 14px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); color: var(--text); text-align: left; font-family: var(--font); cursor: pointer; }
.st-lib-tile:hover { background: var(--surface-2); }
.st-lib-tile:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.st-lib-fan { display: flex; align-items: center; height: 44px; margin-bottom: 10px; color: var(--muted); }
.st-lib-fan .st-icon-wrap { width: 40px; height: 40px; border-radius: 10px; margin-right: -10px; box-shadow: 0 0 0 2px var(--surface); }
.st-lib-tile-name { font-weight: 600; font-size: var(--t-body); }
.st-lib-tile-sub { color: var(--muted); font-size: var(--t-small); }
.st-lib-newcol { display: flex; flex-wrap: wrap; gap: 8px; width: 100%; }
.st-lib-input { flex: 1 1 140px; min-width: 0; min-height: 44px; padding: 0 12px; border: 1px solid var(--border); border-radius: 12px; background: var(--bg); color: var(--text); font: var(--t-small) var(--font); }
.st-lib-input:focus { outline: 2px solid var(--accent); outline-offset: 1px; }


.st-lib-note { color: var(--muted); font-size: var(--t-small); margin: 6px 0 0; }
.st-lib-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); gap: 18px 14px; margin-top: 18px; }
.st-lib-grid .st-lib-capsule { width: auto; }

.st-lib-menuwrap { position: relative; margin-left: auto; }
.st-lib-menu { position: absolute; right: 0; top: calc(100% + 6px); z-index: 10; min-width: 180px; padding: 6px; border: 1px solid var(--border); border-radius: 12px; background: var(--bg); box-shadow: 0 14px 34px rgba(0, 0, 0, .22); }
.st-lib-menu button { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 40px; padding: 0 10px; border: 0; border-radius: 8px; background: none; color: var(--text); font: 600 var(--t-small) var(--font); cursor: pointer; text-align: left; }
.st-lib-menu button:hover { background: var(--surface); }
.st-lib-menu button.is-danger { color: var(--danger-text, var(--danger)); }
.st-lib-notice { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 12px; margin-top: 12px; padding: 12px 14px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); color: var(--muted); }
.st-lib-notice > svg { flex: none; margin-top: 2px; }
.st-lib-notice-copy { flex: 1 1 240px; display: flex; flex-direction: column; gap: 2px; }
.st-lib-notice-copy strong { color: var(--text); font-size: var(--t-body); }
.st-lib-notice-copy span { font-size: var(--t-small); }
.st-lib-timeline { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
.st-lib-timeline li { position: relative; padding-left: 18px; display: flex; flex-direction: column; font-size: var(--t-small); }
.st-lib-timeline li::before { content: ""; position: absolute; left: 0; top: 6px; width: 8px; height: 8px; border-radius: 50%; background: var(--border); }
.st-lib-timeline li.is-hot::before { background: var(--text); }
.st-lib-timeline time { color: var(--muted); font-size: var(--t-small); }
.st-lib-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.st-lib-chip { display: inline-flex; align-items: center; gap: 5px; min-height: 30px; padding: 0 11px; border: 1px solid transparent; border-radius: 999px; background: var(--surface-2, var(--surface)); color: var(--muted); font: 600 var(--t-small) var(--font); }
.st-lib-chip.is-toggle { border-color: var(--border); background: none; cursor: pointer; }
.st-lib-chip.is-toggle.is-on { border-color: color-mix(in srgb, var(--st-tint) 50%, var(--border)); color: var(--text); background: color-mix(in srgb, var(--st-tint) 12%, transparent); }
.st-lib-addcol { display: inline-flex; align-items: center; gap: 6px; margin-top: 10px; font-size: var(--t-small); }

@media (max-width: 719px) {
  .st-lib-tiles { grid-template-columns: 1fr 1fr; }
}

/* One button system in Library: rows are tappable and end in a violet link;
   at most one filled button per screen (Update all, or Open on an app page). */
.st-libpane .st-card.is-list .st-card-byline { display: none; }
.st-root .st-libpane .st-lib-action, .st-root .st-libpane .st-lib-action[data-tone] {
  min-width: 0; min-height: 36px; padding: 0 4px; border: 0; border-radius: 6px; background: none; box-shadow: none;
  color: var(--st-link); font: 600 var(--t-body) var(--font);
}
.st-root .st-libpane .st-lib-action:not(:has(.st-fillp))::after {
  content: ""; width: 6px; height: 6px; margin-left: 6px; border-top: 2px solid currentColor; border-right: 2px solid currentColor; transform: rotate(45deg);
}
.st-lib-grouptitle span { margin-left: 4px; color: var(--muted); font-weight: 600; }
.st-lib-yoursbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.st-lib-formrow { margin-bottom: 12px; max-width: 520px; }
.st-lib-newcol .st-see { min-height: 44px; padding: 0 6px; font-size: var(--t-small); }
.st-lib-quiet { color: var(--muted); }
.st-lib-picker-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 18px; }
.st-lib-picker-actions .st-see { min-height: 44px; margin: 0; }
.st-lib-picker-form { margin: 8px 0 16px; max-width: 520px; background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 14px; }
.st-lib-picker-form fieldset { min-width: 0; padding: 0; margin: 0 0 10px; border: 0; }
.st-lib-picker-form legend { padding: 0 0 6px; color: var(--muted); font-size: var(--t-small); font-weight: 600; }
.st-lib-picker-option { display: flex; align-items: center; gap: 10px; }
.st-lib-picker-option label { display: flex; flex: 1; align-items: center; justify-content: space-between; gap: 10px; min-height: 48px; cursor: pointer; }
.st-lib-picker-option + .st-lib-picker-option { border-top: 1px solid var(--border); }
.st-lib-picker-option .st-icon-wrap { width: 32px; height: 32px; border-radius: 8px; }
.st-lib-picker-option input { width: 18px; height: 18px; margin: 0; flex: none; accent-color: var(--accent); }
.st-lib-app .st-backlink { margin: 0; }
@media (min-width: 681px) {
  .st-lib-home > .st-lib-sec:not(:first-child) { margin-top: 24px; }
  .st-lib-app .st-dh { margin-top: 6px; gap: 18px; }
  .st-lib-app .st-dh-acts { margin-top: 10px; }
  .st-lib-app .st-lib-strip { margin-top: 16px; padding-block: 10px; }
  .st-lib-app > .st-sec { margin-top: 24px; }
  .st-lib-collection > .st-backlink { margin: 0 0 4px; }
  .st-lib-collection > .st-lib-sech { margin-bottom: 8px; }
}
.st-lib-app .st-dh-acts .st-lib-menuwrap { margin-left: 0; }
.st-lib-strip > div { display: flex; flex-direction: column; gap: 2px; }
.st-lib-strip span { color: var(--muted); font-size: var(--t-small); }
.st-lib-strip strong { font-size: var(--t-small); font-weight: 600; }
.st-lib-shot { width: min(100%, 360px); height: 400px; overflow: hidden; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); }
.st-lib-shot img { width: 100%; height: 100%; display: block; object-fit: cover; object-position: top; }
.st-lib-about { margin: 0; color: var(--muted); font-size: var(--t-body); line-height: 1.55; }
.st-lib-addcol { margin-top: 10px; font-size: var(--t-small); font-weight: 600; }
.st-lib-app .st-see { font-size: var(--t-small); font-weight: 600; }
@media (max-width: 719px) {
  .st-lib-strip > div { flex: 1; }
}

.st-root .st-mine-view { min-width: 0; padding: 0 2px; border: 0; background: none; color: var(--st-link); font: 600 var(--t-body) var(--font); display: inline-flex; align-items: center; }
.st-root .st-mine-view::after { content: ""; width: 6px; height: 6px; margin-left: 6px; border-top: 2px solid currentColor; border-right: 2px solid currentColor; transform: rotate(45deg); }

/* Needs you: plain split lists. Each row is its name and one
   short line; notes, dates, badges and the More menu stay out of the list
   (they remain on the app's page and in the update review). */
.st-libpane.is-needs :is(.st-rowmenu, .st-status-badge, .st-sep) { display: none; }
.st-libpane.is-needs .st-card-update-version { display: none; }
.st-libpane.is-needs .st-card-update-line { color: var(--muted); }
.st-libpane.is-needs .st-card-update-version { color: var(--muted); font-weight: 600; }
.st-lib-grouptitle { margin: 0 0 4px; font: 600 var(--t-small) var(--font); color: var(--muted); }
.st-lib-accessgroup + .st-lib-accessgroup { margin-top: 26px; }

.st-root .st-libpane.is-needs .st-card.is-list .st-card-status-row {
  grid-column: 3; grid-row: 1 / 3; align-self: center; justify-self: end; margin: 0; padding: 0;
}
/* ===== Private sharing (Library › Shared, Share privately) ===============
   Built from Library's own parts: plain rows, quiet "Action ›" links, and the
   Store sheet with its one filled button. */
.st-pv-invites > section + section { margin-top: 24px; }
.st-pv-heading { margin: 0 0 4px; font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; }
.st-pv-headrow { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.st-pv-headrow > .st-pv-heading { margin: 0; }
.st-pv-none { margin: 0; padding: 8px 0; color: var(--muted); font-size: var(--t-body); line-height: 1.45; }
.st-pv-list { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; }
.st-pv-row { display: flex; align-items: center; gap: 14px; padding: 12px 14px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); }
/* One line per app you share; it opens to show everyone it was sent to. */
.st-pv-groups { display: flex; flex-direction: column; margin-top: 4px; }
.st-pv-sentapp { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 60px; padding: 8px 0; border: 0; background: none; color: var(--text); font-family: var(--font); text-align: left; cursor: pointer; }
.st-pv-sentapp:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 10px; }
.st-pv-sentapp .st-icon-wrap { box-sizing: border-box; flex: none; width: 44px; height: 44px; border-radius: 11px; }
.st-pv-stack { display: flex; flex: none; }
.st-pv-stack > .st-pv-avatar { box-sizing: border-box; width: 30px; height: 30px; border: 2px solid var(--bg); font-size: var(--t-micro); }
.st-pv-stack > .st-pv-avatar + .st-pv-avatar { margin-left: -9px; }
/* The open row names everyone below, and a narrow phone needs the room for the app's name. */
.st-pv-sentapp[aria-expanded="true"] > .st-pv-stack { display: none; }
@media (max-width: 359px) { .st-pv-stack { display: none; } }
.st-pv-chevron { flex: none; color: var(--muted); }
.st-pv-sentapp[aria-expanded="true"] > .st-pv-chevron { transform: rotate(180deg); }
@media (prefers-reduced-motion: no-preference) { .st-pv-chevron { transition: transform .15s ease; } }
@media (hover: hover) { .st-pv-sentapp:hover > .st-pv-chevron { color: var(--text); } }
.st-pv-sentopen { padding: 4px 0 12px 56px; }
.st-pv-sentpeople { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 12px 20px; margin: 0; padding: 0; list-style: none; }
.st-pv-sentopen > .st-lib-go { margin: 8px 0 0 -2px; }
.st-pv-sentperson { display: flex; align-items: center; gap: 10px; min-width: 0; }
.st-pv-sentperson .st-pv-who strong { font-size: var(--t-small); }
.st-pv-refresh { display: grid; place-items: center; flex: none; width: 44px; height: 44px; margin: -10px -10px -10px 0; padding: 0; border: 0; border-radius: 9px; background: none; color: var(--muted); cursor: pointer; }
.st-pv-refresh:disabled { opacity: .55; cursor: default; }
.st-pv-refresh:focus-visible { outline: 2px solid var(--accent); outline-offset: -4px; }
@media (hover: hover) { .st-pv-refresh:hover:not(:disabled) { color: var(--text); } }
.st-pv-copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.st-pv-copy .st-lib-need-name { font-size: var(--t-body); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.st-pv-copy > :is(.st-lib-need-reason, .st-pv-summary) { text-wrap: pretty; }
.st-pv-summary { color: var(--muted); font-size: var(--t-small); line-height: 1.35; }
.st-pv-warn { color: var(--st-warning-text); }
.st-pv-actions { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; flex: none; }
/* The answer sits at the card's edge, with the quiet way out before it. */
.st-pv-row > .st-pv-actions { flex-direction: row-reverse; align-items: center; gap: 4px; }
.st-pv-row > .st-pv-actions > .st-btn { flex: none; max-width: none; }
.st-pv-act { min-width: var(--card-action-min-width, 104px); }
.st-pv-icon { position: relative; flex: none; width: 52px; height: 52px; border-radius: 13px; display: grid; place-items: center; font: 700 20px var(--font); color: var(--text); background: var(--surface-2); border: 1px solid var(--border); }
.st-pv-icon-badge, .st-pv-avatar { position: relative; overflow: hidden; display: grid; place-items: center; border-radius: 50%; background: var(--surface-2); color: var(--text); font: 700 11px var(--font); }
.st-pv-icon-badge { position: absolute; right: -6px; bottom: -6px; width: 24px; height: 24px; border: 2px solid var(--bg); }
.st-pv-avatar { flex: none; width: 36px; height: 36px; font-size: 14px; border: 1px solid var(--border); }
.st-pv-avatar.is-sender { box-sizing: border-box; width: 44px; height: 44px; font-size: 18px; }
.st-pv-icon-badge img, .st-pv-avatar img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.st-pv-notice { align-items: center; margin: 0 0 14px; }
.st-pv-notice-actions { display: flex; flex-wrap: wrap; gap: 0 22px; margin-left: auto; }
.st-pv-hint { margin: 6px 0 0; color: var(--muted); font-size: var(--t-small); }
.st-pv-removed { align-items: center; margin: 4px 0 14px; }
.st-pv-sheet { padding-top: 12px; }
.st-pv-sheet-top { display: flex; justify-content: flex-end; margin-bottom: 4px; }
.st-pv-sheet-head { display: flex; align-items: center; gap: 16px; margin: 4px 0 14px; }
.st-pv-sheet-head .st-pv-icon { width: 72px; height: 72px; border-radius: 18px; font-size: 28px; }
.st-pv-sheet-head .st-sheet-title { margin: 0 0 2px; font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; }
.st-pv-muted { color: var(--muted); font-size: var(--t-small); }
.st-pv-pill { display: inline-flex; align-items: center; gap: 6px; margin-top: 6px; padding: 3px 10px; border: 1px solid var(--border); border-radius: 999px; color: var(--muted); font: 600 var(--t-micro) var(--font); }
.st-pv-label { margin: 16px 0 8px; color: var(--muted); font: 600 var(--t-small) var(--font); }
.st-pv-note { margin: 12px 0 0; color: var(--muted); font-size: var(--t-small); line-height: 1.45; }
.st-pv-block { width: 100%; margin-top: 14px; border-radius: 999px; }
.st-pv-center { display: flex; justify-content: center; margin-top: 4px; }
.st-pv-sheet .st-notice { margin-top: 12px; }
.st-pv-field { display: flex; gap: 8px; margin: 4px 0 0; }
.st-pv-field .st-btn { border-radius: 999px; }
.st-pv-problem { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
.st-pv-problem ul { margin: 0; padding-left: 18px; }
.st-pv-people { margin: 0; padding: 0; list-style: none; }
.st-pv-person { display: flex; align-items: center; gap: 12px; min-height: 58px; padding: 8px 0; border-bottom: 1px solid var(--border); }
.st-pv-who { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.st-pv-who strong { font-size: var(--t-body); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.st-pv-status { color: var(--muted); font-size: var(--t-small); }
.st-pv-status.is-ok { color: var(--text); }
.st-pv-status > svg { margin-right: 4px; vertical-align: -2px; }
.st-pv-actrow { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; min-height: 60px; padding: 12px 0; border: 0; border-bottom: 1px solid var(--border); background: none; color: var(--text); font-family: var(--font); text-align: left; }
.st-pv-actrow:last-child { border-bottom: 0; }
.st-pv-actrow > span:first-child { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.st-pv-actrow strong { font-size: var(--t-body); font-weight: 600; }
.st-pv-actrow > span:first-child > span { color: var(--muted); font-size: var(--t-small); line-height: 1.4; }
.st-pv-actrow.is-button { cursor: pointer; }
.st-pv-actrow.is-button:disabled { opacity: .55; cursor: default; }
.st-pv-actrow.is-button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 8px; }
@media (hover: hover) { .st-pv-actrow.is-button:hover:not(:disabled) .st-lib-go { text-decoration: underline; } }
.st-pv-rows { margin-top: 18px; border-top: 1px solid var(--border); }
.st-pv-local { margin-top: 28px; }
.st-pv-local > .st-mine-list { margin-top: 12px; }
.st-pv-local > h2 { margin: 0; font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; }
@media (max-width: 520px) {
  /* The answers go under the words, lined up with them. */
  .st-pv-row { flex-wrap: wrap; align-items: flex-start; }
  .st-pv-row > .st-pv-copy { flex-basis: calc(100% - 58px); }
  .st-pv-row > .st-pv-actions { flex-direction: row; padding-left: 58px; }
  .st-pv-row > .st-pv-actions > .st-btn-ghost:first-child { margin-left: calc(-1 * var(--card-action-pad, 16px)); }
}

/* The app page: Cover. The listing's artwork, or its icon on a soft wash of
   its category colour, opens the page and fades into it; the name, one line
   and one button sit on the fade. Library's own app page keeps the .st-dh base. */
.st-scroll.is-detail { --st-gutter: max(16px, env(safe-area-inset-left), env(safe-area-inset-right)); padding: 0 0 max(48px, env(safe-area-inset-bottom)); }
.st-scroll.is-detail > * { width: calc(100% - 2 * var(--st-gutter)); margin-inline: auto; }
.st-scroll.is-detail > .st-cover { width: 100%; max-width: none; }
/* The header keeps the page's colour and the cover fades in below it: no one
   colour can match a picture's whole edge. */
.st-detail-v2 { position: relative; }
.st-detail-v2::before {
  content: ""; position: absolute; z-index: 1; inset: 0 0 auto; height: 36px; pointer-events: none;
  background: linear-gradient(var(--bg), transparent);
}
.st-header:has(~ .st-detail-v2)::after { content: none; }
.st-root:has(> .is-library > .st-lib-hero > .is-art) > .st-libtabs-frame::after { height: 36px; }
.st-cover-bar { position: relative; z-index: 2; display: flex; align-items: center; height: 56px; }
.st-cover-bar .st-backlink { display: grid; margin: 0; }
.st-cover-tools { display: flex; gap: 8px; margin-left: auto; }
/* Icon buttons show a 36px circle; the 4px margin keeps a 44px tap area. */
.st-cover-bar .st-icon-btn { position: relative; width: 36px; height: 36px; margin: 4px; }
.st-cover-bar .st-icon-btn::before { content: ""; position: absolute; top: 50%; left: 50%; width: 44px; height: 44px; transform: translate(-50%, -50%); }
/* Back, save and share are one set of round buttons with the search box's faint
   tint. On art they carry the page's own colour, which reads on any picture. */
.st-cover-bar .st-icon-btn { color: var(--text); background: color-mix(in srgb, var(--text) 9%, transparent); }
.st-cover-bar:has(+ .is-art) .st-icon-btn { background: color-mix(in srgb, var(--bg) 78%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 16%, transparent); }
@media (hover: hover) {
  .st-cover-bar .st-icon-btn:hover { background: color-mix(in srgb, var(--text) 16%, transparent); }
  .st-cover-bar:has(+ .is-art) .st-icon-btn:hover { background: var(--bg); }
}
.st-cover { position: relative; margin-top: -56px; overflow: hidden; }
.st-cover.is-art { height: clamp(400px, 44vw, 560px); }
.st-cover-art {
  display: block; width: 100%; height: 100%; object-fit: cover; object-position: var(--focus, 92% 0); opacity: 0;
  --art-fade: linear-gradient(transparent, rgb(0 0 0 / .1) 30px, rgb(0 0 0 / .32) 64px, rgb(0 0 0 / .74) 108px, #000 156px, #000 52%, transparent 96%);
  -webkit-mask-image: var(--art-fade); mask-image: var(--art-fade);
}
.st-cover[data-state="ready"] .st-cover-art { opacity: 1; transition: opacity .25s ease-out; }
.st-cover.is-icon {
  height: 380px;
  /* The colour sits behind the icon and thins out to every side: over the full
     width it would show as a stripe under the plain header. */
  --wash-behind: radial-gradient(ellipse var(--wash-w, 46%) var(--wash-h, 50%) at 50% var(--wash-y, 48%), var(--wash), color-mix(in srgb, var(--wash) 74%, var(--bg)) 34%, color-mix(in srgb, var(--wash) 32%, var(--bg)) 66%, color-mix(in srgb, var(--wash) 8%, var(--bg)) 86%, var(--bg));
  background: var(--wash-behind);
}
.st-cover-icon { position: absolute; left: 50%; top: 56px; display: grid; place-items: center; width: 240px; height: 240px; transform: translateX(-50%); border-radius: 54px; overflow: hidden; }
.st-cover-icon .st-icon-img { width: 100%; height: 100%; object-fit: contain; }
.st-cover-icon.is-letter { background: var(--surface-2); }
.st-cover-icon.is-letter .st-hero-icon-letter { font-size: 104px; }
.st-root .st-cover-icon.st-icon-loading { background: none; border-color: transparent; box-shadow: none; animation: none; }

.st-detail-v2 .st-dh { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; gap: 0 24px; margin-top: -72px; }
.st-detail-v2 .is-icon + .st-dh { margin-top: -52px; }
.st-detail-v2 .st-dh > :not(.st-dh-text, .st-dh-acts) { grid-column: 1 / -1; }
.st-detail-v2 .st-dh-text { display: block; }
.st-detail-v2 .st-dh-name { font: 700 var(--t-display)/1.05 var(--font); letter-spacing: -.035em; text-wrap: balance; }
.st-detail-v2 .st-dh-sub { margin: 12px 0 0; color: var(--text); font-size: var(--t-body); line-height: 1.4; }
.st-detail-v2 .st-dh-acts { margin: 0; }
.st-detail-v2 .st-detail-action-skeleton { flex-basis: 104px; height: 36px; border-radius: 999px; }
.st-detail-v2 .st-detail-status-link { min-height: 36px; padding: 0 16px; border: 1px solid var(--btn-edge, color-mix(in srgb, var(--text) 12%, transparent)); border-radius: 999px; background: var(--btn-fill, var(--surface-2)); text-decoration: none; }
.st-detail-v2 .st-detail-status-link .st-library-status { font: 600 var(--t-small)/1.2 var(--font); }
.st-facts { margin: 22px 0 0; padding-top: 16px; border-top: 1px solid var(--border); color: var(--muted); font-size: var(--t-small); line-height: 1.7; }
/* Each fact wraps as a whole. */
.st-facts > * { display: inline-block; max-width: 100%; }
.st-facts > :not(:last-child)::after { content: "·"; margin: 0 8px; color: var(--muted); }
.st-facts .st-dh-dev, .st-fact-rating, .st-fact-category { min-height: 0; margin: 0; padding: 6px 0; border: 0; background: none; color: var(--text); font: 600 var(--t-small) var(--font); cursor: pointer; }
.st-facts .st-dh-dev { display: inline; }
.st-facts span.st-dh-dev { cursor: default; }
.st-fact-rating svg { width: 14px; height: 14px; margin-right: 4px; vertical-align: -2px; color: var(--st-star); }
:is(.st-fact-rating, .st-fact-category):hover { text-decoration: underline; }
.st-detail-v2 .st-dh > .st-detail-note { margin: 12px 0 0; color: var(--text); font-size: var(--t-small); }
.st-detail-v2 .st-dh > .st-detail-note.is-recovery { color: var(--muted); }
.st-missing { margin: 12px 0 0; grid-column: 1 / -1; color: var(--muted); font-size: var(--t-small); line-height: 1.45; }
.st-missing .st-lnk { font-size: inherit; }
@media (pointer: coarse) { .st-missing .st-lnk { min-height: 44px; margin: -12px 0; } }

.st-scroll.is-detail > :is(.st-notice, .st-host-warn) { margin-top: 20px; margin-bottom: 0; }
.st-detail-v2 .st-detail-desc-wrap { margin-top: 28px; }
.st-detail-v2 .st-detail-desc { max-width: 62ch; font-size: var(--t-body); line-height: 1.55; }
/* A long description opens as its first few lines; More shows it with the maker's own paragraphs and lists. */
.st-detail-desc.is-folded { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
.st-detail-desc > * { margin: 0; }
.st-detail-desc > * + * { margin-top: 14px; }
.st-detail-desc > ul { display: grid; gap: 6px; padding-left: 20px; }
.st-detail-desc > .is-label { color: var(--text); font-weight: 600; }
.st-detail-desc > p + ul { margin-top: 8px; }
.st-detail-more { min-height: 44px; }
.st-cover-shots { margin-top: 32px; }
.st-detail-v2 .st-detail-gallery { margin-block: 0; }
/* One wide screen fills the column; phone-shaped and multiple ones keep their own size. */
.st-detail-gallery[data-single] .st-shot[data-wide] { width: 100%; }
.st-detail-gallery[data-single] .st-shot[data-wide]:not([data-state="ready"]) { height: auto; aspect-ratio: 5 / 3; }
.st-detail-gallery[data-single] .st-shot[data-wide][data-state="ready"] .st-detail-gallery-image { width: 100%; height: auto; max-height: none; }
/* Below the pictures every section is one part: its heading in a left column,
   its content beside it, and the same thin line as under the app's name. */
.st-detail-v2 { --part-head: clamp(220px, 24vw, 340px); }
.st-part { margin-top: 28px; padding-top: 28px; border-top: 1px solid var(--border); }
.st-part:not(.st-whats-new) { display: grid; grid-template-columns: var(--part-head) minmax(0, 1fr); gap: 0 32px; align-items: start; }
.st-cover-shots + .st-part { margin-top: 44px; }
.st-part > .st-sh { flex-direction: column; gap: 0; margin: 0; }
.st-part > .st-sh > * { max-width: 100%; }
.st-part > .st-sh .st-sh-tools:empty { display: none; }
.st-part > .st-sh .st-sh-tools { height: auto; }
.st-part > .st-sh .st-see { padding: 0; }
.st-part-body > :first-child { margin-top: 0; }
.st-part .st-sh-sub { margin: 4px 0 0; }

.st-detail-v2 .st-whats-new > summary { width: 100%; min-height: 0; padding: 0; border: 0; }
.st-detail-v2 .st-whats-new > summary > h2 { flex: 1; display: grid; grid-template-columns: var(--part-head) minmax(0, 1fr); gap: 0 32px; align-items: baseline; }
.st-detail-v2 .st-whats-new .st-sh-sub { margin: 0; font-weight: 400; }
.st-detail-v2 .st-whats-new > .st-wn { margin-left: calc(var(--part-head) + 32px); max-width: 72ch; padding: 12px 0 0; }
.st-detail-v2 .st-wn .st-wn-lead { margin-top: 0; }

.st-part .st-rating-summary { gap: 12px; margin-top: 14px; }
.st-rating-line { display: flex; flex-wrap: wrap; align-items: center; gap: 0 24px; }
.st-rating-line .st-lnk { min-height: 44px; font-size: var(--t-small); }
.st-part .st-rating-line { margin-top: -10px; }
.st-review-write { display: grid; gap: 8px; max-width: 72ch; margin-top: 8px; }
.st-review-write label { font-size: var(--t-small); font-weight: 600; }
.st-review-send { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px 12px; }
.st-review-send p { flex: 1 1 200px; margin: 0; color: var(--muted); font-size: var(--t-small); line-height: 1.45; }
.st-part .st-review-list { max-width: 72ch; margin-top: 12px; border-top: 0; }
.st-part .st-review-list article:last-child { padding-bottom: 0; border-bottom: 0; }

.st-also-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px 32px; }
.st-also-row { display: flex; align-items: flex-start; gap: 14px; min-width: 0; min-height: 48px; padding: 0; border: 0; background: none; color: var(--text); font: var(--t-body)/1.4 var(--font); text-align: left; cursor: pointer; }
.st-also-row .st-icon-wrap { flex: none; width: 48px; height: 48px; border-radius: 12px; }
.st-also-row > span { min-width: 0; }
.st-also-row b { display: block; font-weight: 600; }
.st-also-row small { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; color: var(--muted); font-size: var(--t-small); }
.st-also-row:hover b { text-decoration: underline; }

.st-detail-foot .st-part-body { color: var(--muted); font-size: var(--t-small); }
.st-detail-foot .st-facts { padding: 0; border: 0; }
.st-detail-foot .st-lnk { font-size: var(--t-small); }
.st-info-links { display: flex; flex-wrap: wrap; align-items: center; gap: 0 24px; margin-top: 4px; }
.st-info-links .st-lnk { min-height: 44px; }
.st-info-links .st-lnk.is-danger { color: var(--danger-text, var(--danger)); }
.st-info-links .st-lnk:disabled { opacity: .55; cursor: default; }
.st-detail-foot .st-technical-details { margin: 0; }
.st-detail-foot .st-access-summary { width: fit-content; min-height: 44px; justify-content: flex-start; gap: 6px; padding: 0; border: 0; }
.st-detail-foot .st-technical-body { padding: 0; }
@media (max-width: 860px) {
  .st-part:not(.st-whats-new) { grid-template-columns: minmax(0, 1fr); gap: 16px; }
  .st-part { margin-top: 24px; padding-top: 24px; }
  .st-cover-shots + .st-part, .st-detail-preview + .st-part { margin-top: 32px; }
  .st-part > .st-sh { flex-direction: row; }
  .st-part > .st-sh .st-sh-tools { height: 24px; }
  .st-part .st-rating-line { margin-top: 0; }
  .st-review-send p { flex-basis: 100%; }
  .st-detail-v2 .st-whats-new > summary > h2 { grid-template-columns: minmax(0, 1fr); gap: 2px; }
  .st-detail-v2 .st-whats-new > .st-wn { margin-left: 0; }
}
@media (max-width: 760px) {
  .st-also-grid { grid-template-columns: minmax(0, 1fr); gap: 18px; }
}
@media (max-width: 680px) {
  .st-cover.is-art { height: 400px; }
  .st-cover.is-icon { height: 300px; }
  .st-cover-icon { width: 180px; height: 180px; border-radius: 40px; }
  .st-detail-v2 .st-dh, .st-detail-v2 .is-icon + .st-dh { grid-template-columns: minmax(0, 1fr); grid-template-rows: none; margin-top: -44px; }
  .st-detail-v2 .st-dh-sub { margin-top: 8px; font-size: var(--t-body); }
  .st-detail-v2 .st-dh-acts { margin-top: 20px; }
  .st-facts { margin-top: 20px; }
}

/* The publish step is the app's own Store page (.st-detail-v2, .st-cover and
   .st-dh), so what goes public is what the owner reads. Beside the name are the
   review tick and Publish; under them, one plain row per thing to change.
   The step has its own Back, so the Library's tabs make room for it. */
.st-root:has(.st-publisher.is-reviewing) { --st-strip: 0px; }
.st-root:has(.st-publisher.is-reviewing) > .st-libtabs-frame { display: none; }
/* The cover is as wide as the window, so the header's fade over it is too. */
.st-root:has(.st-listing-page) > .st-header::after { left: 50%; right: auto; width: 100vw; margin-left: -50vw; }
.st-listing-review-top:has(+ .st-listing-page) { position: relative; z-index: 2; height: 56px; }
.st-listing-review-top:has(+ .st-listing-page) .st-back-btn { position: relative; min-height: 36px; margin: 0; padding: 0 14px 0 10px; border-radius: 999px; background: var(--bg); }
.st-listing-review-top:has(+ .st-listing-page) .st-back-btn::before { content: ""; position: absolute; inset: -4px 0; }
.st-listing-page > .st-cover, .st-listing-page::before { left: 50%; right: auto; width: 100vw; transform: translateX(-50%); }
.st-listing-page::before { top: -56px; }
/* Takes focus when the step opens, like a view's heading: not a control, so no ring. */
.st-listing-review:focus-visible { outline: none; }
/* The tick and Publish stand taller than the name, so they start lower on the fade. */
.st-detail-v2.st-listing-page .st-dh { margin-top: -36px; }
.st-listing-page > .st-cover.is-art { height: clamp(360px, 36vw, 430px); }
.st-listing-page .st-publish-consent { align-items: center; min-height: 44px; }
.st-listing-page .st-publish-consent input { appearance: none; flex: none; display: grid; place-items: center; width: 24px; height: 24px; border: 2px solid var(--muted); border-radius: 50%; cursor: pointer; }
.st-listing-page .st-publish-consent input:checked { border-color: var(--text); background: var(--text); }
.st-listing-page .st-publish-consent input:checked::after { content: ""; width: 9px; height: 5px; margin-top: -2px; border: solid var(--bg); border-width: 0 0 2.5px 2.5px; transform: rotate(-45deg); }
.st-detail-v2.st-listing-page .st-dh-acts { flex-direction: column; align-items: flex-end; }
.st-listing-page .st-dh-acts .st-btn { min-height: 44px; padding: 0 22px; border-color: transparent; border-radius: 999px; background: var(--text); color: var(--bg); }
.st-listing-page .st-dh-acts .st-btn:disabled { opacity: 1; background: var(--surface-2); color: var(--muted); }
.st-listing-columns { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 28px 56px; align-items: start; margin-top: 26px; padding-top: 28px; border-top: 1px solid var(--border); }
.st-review-rows { grid-area: 1 / 2; margin-top: -8px; }
.st-listing-body { grid-area: 1 / 1; min-width: 0; }
/* No picture is wider than its column; on most widths the next one peeks in. */
.st-listing-page .st-shot .st-detail-gallery-image { height: auto; max-width: min(78vw, 460px); max-height: 320px; }
.st-listing-page .st-shot:not([data-state="ready"]) { width: min(78vw, 460px); height: auto; aspect-ratio: 8 / 5; }
.st-review-row {
  display: grid; grid-template-columns: auto minmax(0, 1fr) 16px; align-items: center; gap: 0 10px;
  width: calc(100% + 24px); min-height: 52px; margin: 0 -12px; padding: 8px 12px; border: 0; border-radius: 12px;
  background: none; color: var(--text); font: 600 var(--t-body)/1.3 var(--font); text-align: left; cursor: pointer; touch-action: manipulation;
}
.st-review-row > span { grid-column: 2; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); font: 400 var(--t-small)/1.4 var(--font); text-align: right; }
.st-review-row > svg { grid-column: 3; grid-row: 1; color: var(--muted); }
.st-review-row[aria-expanded="true"] > svg { transform: rotate(90deg); }
.st-review-row > small { grid-column: 1 / 3; color: var(--muted); font: 400 var(--t-small)/1.4 var(--font); }
.st-review-row:disabled { opacity: .55; cursor: default; }
.st-review-row:focus-visible { outline-offset: -2px; }
.st-review-check { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 0 12px; padding-bottom: 14px; }
.st-review-check > b { font: 600 var(--t-body)/1.3 var(--font); }
.st-review-check > .st-link-btn { min-height: 44px; }
.st-review-check > p { grid-column: 1 / -1; margin: 0; color: var(--muted); font-size: var(--t-small); line-height: 1.45; }
.st-review-check > .is-needed { margin-top: 6px; color: var(--text); font-weight: 600; }
.st-review-row .st-icon-wrap { width: 32px; height: 32px; margin-left: auto; border-radius: 8px; }
.st-review-row .st-icon-letter { font-size: var(--t-body); }
.st-review-repository { padding: 4px 0 12px; }
.st-review-repository > .st-edit-hint { margin: 8px 0 0; }
.st-review-repository input { flex: 1; min-height: 44px; padding: 0 12px 0 0; color: var(--text); font: 400 var(--t-body) var(--font); }
@media (hover: hover) {
  .st-review-row:hover:not(:disabled) { background: var(--surface); }
  .st-listing-review-top:has(+ .st-listing-page) .st-back-btn:hover { background: var(--surface-2); }
}
@media (max-width: 900px) {
  .st-detail-v2.st-listing-page .st-dh { grid-template-columns: minmax(0, 1fr); margin-top: -48px; }
  .st-detail-v2.st-listing-page .st-dh-acts { align-items: flex-start; margin-top: 14px; }
  .st-listing-columns { grid-template-columns: minmax(0, 1fr); margin-top: 20px; padding-top: 12px; }
  .st-review-rows, .st-listing-body { grid-area: auto; margin-top: 0; }
  .st-listing-page .st-detail-gallery { margin-inline: -16px; padding-inline: 16px; scroll-padding: 16px; }
  .st-listing-page .st-shot .st-detail-gallery-image { max-height: 380px; }
}

/* Library's cover starts under the tabs, like an app page's under the header. */
.st-scroll.is-library > .st-lib-hero {
  --beside-name: linear-gradient(to right, var(--bg) 36%, color-mix(in srgb, var(--bg) 78%, transparent) 44%, color-mix(in srgb, var(--bg) 26%, transparent) 55%, transparent 66%);
  position: relative; max-width: none; margin-top: -14px;
  margin-inline: calc(-1 * max(16px, env(safe-area-inset-left))) calc(-1 * max(16px, env(safe-area-inset-right)));
}
.st-lib-hero .st-cover { margin-top: 0; }
.st-lib-hero .st-cover.is-art { height: clamp(320px, 31vw, 400px); }
/* On a wide window the art fills only the side it shows on, so less is cut off. */
@media (min-width: 900px) { .st-lib-hero .st-cover-art { width: 64%; margin-left: 36%; } }
/* The app's name stands on the page's own colour and the art comes in beside it:
   art often has its own lettering, or a dark half, on that side. */
.st-lib-hero .st-cover.is-art::after { content: ""; position: absolute; inset: 0; background: var(--beside-name); }
.st-lib-hero .st-cover.is-icon {
  height: clamp(320px, 31vw, 400px);
  background: var(--beside-name),
    linear-gradient(var(--bg), color-mix(in srgb, var(--wash) 30%, var(--bg)) 40px, color-mix(in srgb, var(--wash) 84%, var(--bg)) 92px, var(--wash) 135px, color-mix(in srgb, var(--wash) 72%, var(--bg)) 190px, color-mix(in srgb, var(--wash) 24%, var(--bg)) 255px, var(--bg) 310px);
}
.st-lib-hero .st-cover-icon { left: auto; right: max(28px, calc((100% - var(--st-rail)) / 2 + 60px)); top: 20px; width: 230px; height: 230px; transform: none; }
.st-lib-hero-text {
  position: absolute; inset: auto 0 20px; display: flex; align-items: flex-end; gap: 20px;
  width: calc(100% - 32px); max-width: var(--st-rail); margin-inline: auto;
}
.st-lib-hero-text > div { flex: 1; min-width: 0; }
.st-lib-hero-text > div > span { font: 600 var(--t-small) var(--font); opacity: .8; }
.st-lib-hero-text h2 { margin: 2px 0 6px; font: 700 var(--t-display)/1.05 var(--font); letter-spacing: -.035em; text-wrap: balance; }
.st-lib-hero-text p { margin: 0; max-width: 56ch; font-size: var(--t-body); line-height: 1.4; }
/* A one-word name keeps its line beside Open on the narrowest phones. */
@media (max-width: 350px) { .st-lib-hero-text { gap: 12px; } .st-lib-hero-text h2 { font: 700 var(--t-title)/1.15 var(--font); letter-spacing: -.03em; } }

/* One main button per screen: Open, Update all, and each step of an update, in
   the round shape Get and Open have. Its partner is only outlined. */
.st-flow-main, .st-flow-quiet {
  position: relative; display: inline-flex; align-items: center; justify-content: center; flex: none;
  min-width: var(--card-action-min-width, 104px); min-height: var(--card-action-height, 36px); padding: 0 var(--card-action-pad, 16px);
  border: 1px solid var(--btn-edge, color-mix(in srgb, var(--text) 12%, transparent)); border-radius: 999px; background: var(--btn-fill, var(--surface-2)); color: var(--text);
  font: 600 var(--t-small)/1.2 var(--font); white-space: nowrap; cursor: pointer; touch-action: manipulation; transition: transform .12s, filter .15s, background .15s;
}
.st-flow-quiet { background: transparent; border-color: var(--border); }
/* An app's own Update: a small pill that fills while it works. */
.st-up-pill {
  position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 5px; flex: none; min-width: 92px; min-height: 36px; padding: 0 14px;
  border: 1px solid var(--btn-edge, color-mix(in srgb, var(--text) 12%, transparent)); border-radius: 999px; background: var(--btn-fill, var(--surface-2)); color: var(--text);
  font: 600 var(--t-small)/1.2 var(--font); white-space: nowrap; cursor: pointer; touch-action: manipulation; transition: transform .12s, background .15s;
}
.st-up-pill::before { content: ""; position: absolute; inset: -4px 0; }
.st-up-pill .st-fillp { background: none; }
.st-up-pill[data-kind="done"] { background: none; border-color: transparent; }
.st-up-pill[data-kind="done"]:disabled, .st-up-pill:has(.st-fillp) { opacity: 1; cursor: default; }
.st-up-pill[data-chat] { cursor: pointer; }
:is(.st-flow-main, .st-flow-quiet, .st-up-pill):disabled { opacity: .5; cursor: default; }
.st-up-pill:is([data-kind="done"], [data-kind="busy"]):disabled { opacity: 1; }
:is(.st-flow-main, .st-flow-quiet, .st-up-pill):not(:disabled):active { transform: scale(.96); }
:is(.st-flow-main, .st-flow-quiet, .st-up-pill, .st-flow-more, .st-lib-row-open, .st-lib-needsline):focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
@media (hover: hover) {
  :is(.st-flow-main, .st-flow-quiet, .st-up-pill):not(:disabled):hover { background: var(--btn-fill-hover, color-mix(in srgb, var(--surface-2) 88%, var(--text))); }
}
/* Under the button: a question, why it failed, or that Möbius took over. */
.st-up-note { flex: 1 0 100%; min-width: 0; padding: 2px 0 16px; font-size: var(--t-body); line-height: 1.45; animation: st-flow-rise .25s ease both; }
:is(.st-lib-row, .st-up-row) > .st-up-note { padding-left: 66px; }
.st-up-note > b { display: block; font-weight: 600; }
.st-up-note > p { max-width: 62ch; margin: 3px 0 0; color: var(--muted); font-size: var(--t-small); }
.st-up-note .st-flow-more { margin: 0 0 0 -12px; }
.st-up-note .st-flow-actions { justify-content: flex-start; margin-top: 10px; }
/* An app page's own update, and anything else it waits for. */
.st-lib-state { margin-top: 22px; }
.st-lib-state-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.st-lib-state-row > div { flex: 1; min-width: 0; }
.st-lib-state b { font: 600 var(--t-body)/1.35 var(--font); }
.st-lib-state ul { margin: 4px 0 0; padding: 0; list-style: none; }
.st-lib-state li { max-width: 60ch; padding: 2px 0; color: var(--muted); font-size: var(--t-small); line-height: 1.45; }
.st-lib-state .st-up-note { padding: 4px 0 0; }
.st-dh .st-up-note { padding: 14px 0 0; }

/* Apps: one plain row each, three columns on a wide screen. */
.st-lib-rows, .st-up-list { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 2px 34px; margin: 0; padding: 0; list-style: none; }
.st-lib-row, .st-up-row { position: relative; display: flex; flex-wrap: wrap; align-items: center; align-content: flex-start; gap: 0 10px; min-width: 0; }
.st-lib-row > .st-rowmenu { margin-left: -6px; }
.st-lib-row-open {
  display: flex; align-items: center; gap: 14px; flex: 1 1 0; min-width: 0; min-height: 74px; padding: 0;
  border: 0; border-radius: 12px; background: none; color: var(--text); font: 400 var(--t-body)/1.35 var(--font); text-align: left; cursor: pointer;
}
.st-lib-row-open .st-icon-wrap { width: 52px; height: 52px; flex: none; border-radius: 13px; }
.st-lib-row-copy { flex: 1; min-width: 0; }
:is(.st-lib-row-name, .st-lib-row-sub) { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.st-lib-row-name { font-weight: 600; }
.st-lib-row-sub { color: var(--muted); font-size: var(--t-small); }
.st-lib-row-sub[data-status]::before { content: ""; display: inline-block; width: 7px; height: 7px; margin-right: 7px; border-radius: 50%; background: var(--accent); vertical-align: 1px; }
.st-lib-row-sub[data-status="needs"]::before { background: var(--st-warning); }
@media (hover: hover) { .st-lib-row-open:hover .st-lib-row-name { text-decoration: underline; text-underline-offset: 3px; } }
.st-lib-needsline {
  display: flex; align-items: center; gap: 12px; width: 100%; min-height: 60px; margin: 0 0 6px; padding: 0;
  border: 0; border-radius: 12px; background: none; color: var(--text); font: 400 var(--t-body)/1.35 var(--font); text-align: left; cursor: pointer;
}
.st-lib-needsicons { display: flex; flex: none; }
.st-lib-needsicons > span { display: block; width: 36px; height: 36px; }
.st-lib-needsicons > span + span { margin-left: -10px; }
.st-lib-needsicons > span + span > * { box-shadow: 0 0 0 2px var(--bg); }
.st-lib-needsicons > span > * { width: 36px; height: 36px; border-radius: 10px; }
.st-lib-placehead { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 16px; margin-bottom: 18px; }
.st-lib-placehead .st-backlink { flex-basis: 100%; margin: 0; justify-content: flex-start; }
.st-lib-placehead h2 { flex: 1; margin: 0; font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; }

/* Updates: a headline, one button, and rows that open to say what changed. */
.st-up { position: relative; padding-bottom: 24px; }
.st-up-head { display: flex; align-items: center; justify-content: space-between; gap: 20px; min-height: 36px; margin: 6px 0 12px; }
.st-up-head h2 { margin: 0; font: 700 var(--t-heading)/1.25 var(--font); letter-spacing: -.02em; }
.st-up-head p { max-width: 62ch; margin: 5px 0 0; color: var(--muted); font-size: var(--t-small); line-height: 1.45; }
.st-up-list { grid-auto-flow: dense; }
.st-up-item { display: contents; }
.st-up-chevron { flex: none; margin-left: 3px; color: var(--muted); vertical-align: -2px; transition: transform .2s; }
[aria-expanded="true"] .st-up-chevron { transform: rotate(90deg); }
.st-up-more { grid-column: 1 / -1; padding: 2px 0 20px 66px; animation: st-flow-rise .25s ease both; }
.st-up-more ul { margin: 0 0 14px; padding: 0; list-style: none; }
.st-up-more :is(li, p) { max-width: 70ch; margin: 0; padding: 4px 0; color: var(--muted); font-size: var(--t-body); line-height: 1.45; }
.st-up-more p { margin-bottom: 10px; }
.st-up h3 { margin: 24px 0 0; font: 600 var(--t-body)/1.3 var(--font); }
/* Möbius at work: one line at a time, with a soft light passing over it. */
.st-lines { display: grid; min-width: 0; color: var(--muted); }
.st-lines > [aria-hidden] {
  grid-area: 1 / 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  background: linear-gradient(100deg, var(--muted) 38%, var(--text) 50%, var(--muted) 62%) 100% 0 / 260% 100%; background-clip: text; -webkit-background-clip: text; color: transparent;
}
.st-lines > .is-now { animation: st-line-in .45s cubic-bezier(.2, .8, .3, 1) both, st-line-light 2.4s linear infinite; }
.st-lines > .is-past { animation: st-line-out .3s ease both; }
@keyframes st-line-in { from { opacity: 0; transform: translateY(70%); } }
@keyframes st-line-out { to { opacity: 0; transform: translateY(-70%); } }
@keyframes st-line-light { from { background-position: 100% 0; } to { background-position: 0 0; } }
.st-lib-row-sub.is-working { display: flex; align-items: center; }
.st-lib-row-sub.is-working > .st-lines { flex: 0 1 auto; }
/* Wraps in a narrow row: cut short, it would lose the agent. */
.st-lines.is-agent > .is-now { white-space: normal; }
/* An agent has it: the same fill, with the row's own moving light. */
.st-up-pill[data-chat] .st-fillp-bar {
  background: linear-gradient(100deg, var(--st-primary) 38%, color-mix(in srgb, var(--st-primary) 82%, var(--bg)) 50%, var(--st-primary) 62%) 100% 0 / 260% 100%;
  animation: st-line-light 2.4s linear infinite;
}
.st-up-since { margin-left: 8px; color: var(--muted); font-size: var(--t-small); font-style: normal; font-weight: 400; font-variant-numeric: tabular-nums; }
.st-up-note > b > i { margin-left: 8px; color: var(--muted); font-size: var(--t-small); font-style: normal; font-weight: 400; }
.st-up-note > .st-lines { margin: 2px 0 6px; font-size: var(--t-small); font-weight: 600; }
.st-lib-allset { padding: 60px 16px 70px; text-align: center; }
.st-lib-allset h2 { margin: 14px 0 4px; font: 700 var(--t-title)/1.15 var(--font); letter-spacing: -.03em; }
.st-lib-allset p { margin: 0; text-wrap: balance; color: var(--muted); font-size: var(--t-body); }

/* What an update asks, with its buttons. */
@keyframes st-flow-rise { from { opacity: 0; transform: translateY(10px); } }
.st-flow-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px; margin-top: 22px; }
.st-flow-more { min-height: 44px; padding: 0 12px; border: 0; border-radius: 8px; background: none; color: color-mix(in srgb, var(--text) 74%, transparent); font: 600 var(--t-small) var(--font); cursor: pointer; }
.st-flow-access { max-width: 520px; margin: 12px 0 0; text-align: left; }
.st-flow-access > * { margin: 0; }
.st-root .st-flow-access :is(.st-capability-change, .st-capability-state, .st-capability-diff-row, .st-capability-full-access, .st-capability-full-access summary) { padding-inline: 0; border: 0; border-radius: 0; background: none; }
.st-root .st-flow-access :is(.st-capability-change, .st-capability-state) { color: var(--muted); }
.st-flow-access .st-capability-full-access > .st-capability-list { padding: 0; }
@media (max-width: 1000px) { .st-lib-rows, .st-up-list { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 680px) {
  .st-lib-rows, .st-up-list { grid-template-columns: minmax(0, 1fr); gap: 0; }
  .st-lib-row-open { min-height: 68px; }
  .st-lib-hero .st-cover:is(.is-art, .is-icon) { height: 326px; }
  .st-lib-hero .st-cover.is-art::after { background: radial-gradient(ellipse 88% 92% at 0 100%, var(--bg) 58%, color-mix(in srgb, var(--bg) 40%, transparent) 78%, transparent); }
  .st-cover.is-icon { --wash-w: 86%; }
  .st-lib-hero .st-cover.is-icon { --wash-y: 100px; --wash-h: 130px; background: var(--wash-behind); }
  .st-lib-hero .st-cover-icon { left: 50%; right: auto; top: 20px; width: 160px; height: 160px; transform: translateX(-50%); }
  .st-lib-hero-text { inset: auto 0 12px; }
}
@media (prefers-reduced-motion: reduce) {
  .st-up-more, .st-up-note, .st-lines > .is-now, .st-up-pill[data-chat] .st-fillp-bar { transition: none !important; animation: none !important; }
  .st-lines > .is-past { display: none; }
}
`
