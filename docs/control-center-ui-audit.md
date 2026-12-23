---
description: "Finalized v5.0.0 UX/UI craft audit, product-design & IA architecture, tab-by-tab execution plan, inline legacy cleanup scope, and visual verification gates for the OpenPets Control Center."
---

# Control Center UI & UX Audit Plan (v5.0.0)

This document is the finalized, codebase-verified product-design and engineering
roadmap for bringing every Control Center destination up to the v5.0.0 craft
bar set by **My Pets** (`apps/desktop/src/renderer/src/pets/CompanionsPage.tsx`,
`PetDetailPage.tsx`, and `shell/page-kit.tsx`).

Every decision below is grounded in **code inspection**, **live `@2x` rendered
captures** across all routes (`1180×800` and `900×720`), four independent
reviews (Product Design, YAGNI/Simplicity, Implementation Readiness, and
Codebase Reality), and OpenPets' **architecture, security, and 9-locale i18n
invariants**. Legacy Tailwind islands, hand-drawn SVGs, and dead CSS are cleaned
up **inline per tab** so v5.0.0 ships cohesive and debt-free.

Related reference docs: [Desktop app](/desktop),
[Desktop core restructuring](/desktop-core-restructuring),
[Community Feed](/feed), [Challenges](/challenges), [Studio](/studio),
[Feedback](/feedback), [Plugins](/plugins), [Agent integrations](/agent-integrations),
[Internationalization](/i18n), [Screenshots](/screenshots), and
[Testing and validation](/testing-and-validation).

---

## 1. The Craft Bar (Reference: My Pets)

What makes `My Pets` and `Pet Detail` work visually and structurally:

1. **Restrained header & single visual anchor** — One uniform, crisp header
   height (`108px` shelf-aligned) across top-level tabs with bold title, 1-line
   subtitle, **one** primary cobalt CTA per viewport, and balanced spot artwork.
2. **Calm surface grammar & badge restraint** — Crisp cards (`14–16px` radius,
   hairline `--cc-glass-edge` / `--cc-line` borders, subtle shadows) on a soft
   canvas; solid cobalt blue is reserved strictly for active selection or one
   primary action per viewport; cards avoid badge pile-ups.
3. **Deliberate spatial proportions (no 600px white voids, no bespoke bloat)** —
   Use multi-column fluid grids for discovery (`My Pets`, `Get Pets`,
   `Plugins > Browse`, `Studio` projects) and a consistent left-aligned bounded
   column (`.cc-bounded`, `max-width: 880px`) for linear settings, lists, and
   forms — eliminating stretched `1000px` rows without inventing throwaway
   split layouts or fake preview widgets.
4. **One unified component, modal, popover & icon system** —
   - Use `page-kit.tsx` (`PageHeader`, `PageTabs`, `SettingsGroup`,
     `SettingRow`, `Switch`, `Segmented`, `Select`, `ChoiceControl`,
     `RangeControl`, `PageNotice`, `IllustratedEmpty`), `Button`, native-
     `<dialog>` `AccessibleDialog`, and one shared in-tree `popover="manual"`
     helper everywhere (no raw `<select>`, no native `window.confirm()`, no
     inline `style={{}}` layouts, no parallel modal kits like `FeedModalDialog`
     or `.fb-modal`).
   - Match control to cardinality: `Switch` for binary on/off, `Segmented` for
     2–5 mutually exclusive choices, top-layer `Select` for 6+ or dynamic lists,
     native `<meter>` / `<input type="range">` where semantic, and
     `.cc-icon-button` for icon-only actions with `aria-label` and `title`.
   - Use `@tabler/icons-react` everywhere (zero hand-drawn SVG icon copies).
5. **Tokenized Light/Dark parity, 9-locale i18n resilience & real ergonomics** —
   - All surfaces, badges, and ink use `--cc-*` tokens so explicit Light/Dark
     switching (`body.theme-dark` / `body.theme-light`) works everywhere.
   - Layouts must survive all **9 supported locales** (`en`, `es-419`, `fr`,
     `ja`, `ko`, `pt-BR`, `ru`, `zh-Hans`, `zh-Hant`) without clipping labels.
   - Real loading skeletons, dismissible `PageNotice` + Retry recovery,
     consistent confirmation rules for destructive actions, `:focus-visible` on
     every interactive element, prioritized `Escape`-to-back on detail views,
     and real HTML `disabled` (never `pointer-events: none`) on parent-gated
     controls.

---

## 2. Per-Tab Working Protocol & Verification Gate

Execute **Phase 0 first**, then work **one tab per pass** so every change stays
reviewable, visually verified, and shippable:

1. **Before-pass review**: Inspect the tab live at `1180×800` and `900×720`
   (Light and Dark) using `pnpm capture` (`control-center <route>` +
   `shot --window control-center`) or `pnpm dev:desktop:control-center`.
2. **Implement redesign + inline cleanup**:
   - Apply the tab's layout, ordering, representation, and alignment spec
     alongside its functional, overflow, and accessibility fixes.
   - Preserve existing IPC contracts, security boundaries (e.g., path-free app
     launchers), deep-link routes, and persisted data shapes.
   - Migrate any legacy Tailwind, inline styles, hand-drawn SVGs, or parallel
     CSS owned by that tab onto `page-kit.tsx` and `--cc-*` tokens, and delete
     dead CSS selectors, dead exports, and obsolete helpers in the same change.
   - **i18n guardrail (`maxDeadI18nKeys: 0`)**: `apps/desktop/scripts/check-architecture.mjs`
     forbids orphaned locale keys across all 9 files in
     `apps/desktop/src/i18n/locales/*.ts`. Whenever a UI string or dead view is
     removed, remove its orphaned keys from all 9 locale files in the same pass.
3. **After-pass verification gate**:
   - Visual check in **Light + Dark** at **1180×800 + 900×720** (including open
     dropdowns, modals, empty/error states, and detail views).
   - Run `pnpm --filter @open-pets/desktop check` and `git diff --check`.
   - Update affected `codemap.md` / `docs/*.md` if behavior or module boundaries
     changed, and record completion in the **Progress Log**.
4. **Final CSS pruning** (after Tab 9 completes): remove dead v3/v4 rules from
   `apps/desktop/src/renderer/src/styles.css` and run a full Light/Dark visual
   sweep across all 10 routes + `PetDetailPage`.

---

## 3. Global Design & Spatial Architecture Vision

System-wide rules locked in Phase 0 so every tab inherits one coherent shell,
navigation hierarchy, interaction model, and responsive grid.

### Sidebar IA (11 → 10 Items) & Global Account/Credits Footer
- **Locked sidebar width: `212px`** (trimmed 4px from `216px` and removing the
  unused `<=860px` icon-rail collapse, since Electron's `minWidth: 780` at
  `zoomFactor: 0.9` yields a minimum CSS viewport of **`866.7px`**). Longer
  French/Spanish/Russian nav labels stay single-line; narrow canvas at
  `900×720` is reclaimed by tightening `.cc-page` horizontal padding (`28px` →
  `20px`) at `<=1020px`.
- **Two labeled primary groups** (`10.5px` uppercase muted labels) + **pinned
  bottom utility & account footer (`margin-top: auto`)**:
  1. **COMPANIONS**:
     - `My pets` *(companion count pill)*
     - `Get pets`
     - `Studio` *(preserve quiet `studioAttentionDot` for background builds)*
     - `Community` *(unread dot)*
  2. **WORKSPACE**:
     - `Plugins`
     - `Assistant`
     - `Agents` *(folds `AI Setup` in as a 3rd tab: `Coding agents | AI Setup |
       Connections`; `"ai-setup"` stays valid in `ControlCenterRoute`,
       `AnnouncementRoute`, and `control-center-route.ts` to preserve existing
       contracts and tests, and redirects into `Agents > AI Setup` inside
       `useControlCenterRouter.ts` + `main.tsx`)*
     - `Teams`
  3. **Pinned Footer** *(hairline top divider)*:
     - `Feedback`, `Settings`, update-available pill
     - **Global Account & Credits strip** (single Studio session hook lifted
       into `main.tsx`, feeding `signedIn` into `useStudioCredits`, exposing
       `openSignIn(reason?, onSignedIn?)` + `signInOpen` so `FeedPage` retains
       its deferred post-login replay and modal suspension, with lazy-loaded
       `StudioSignInDialog` and `EditProfileDialog` migrated onto
       `AccessibleDialog` + shared `control-center.css` styles in Phase 0 so
       they never depend on lazy-loaded `feed-page.css`):
       - **Loading**: compact shimmer skeleton.
       - **Signed out**: single clickable `Sign in` strip that opens
         `StudioSignInDialog` directly.
       - **Signed in**: compact avatar + `@handle` + Credits balance pill
         (`—` with retry action if balance fetch fails). Clicking opens an
         upward-anchored top-layer popover with `My Profile` (routes to
         `Community` profile view), `Edit Profile` (fetches full
         `api.getCreatorProfile(username)` and hydrates pet options on demand
         before rendering `EditProfileDialog`, with loading/error states),
         `Buy Credits` (opens `BuyCreditsDialog`), and `Sign Out`.
       - Remove duplicate Sign-in / Credits balance pills from `Get Pets`,
         `Community`, and signed-in `Studio` headers.

### Uniform `PageHeader`, Route Width Rules & Responsive Breakpoints
- **One uniform `PageHeader` (`min-height: 108px`)** across all top-level tabs
  so content never jumps vertically on route switch:
  - Keep the `.cc-hero` bottom shelf line (`border-bottom: 1px solid
    var(--cc-line)`) globally because the transparent `.webp` illustrations are
    drawn flat-bottomed to stand on that shelf (`height: 108px`,
    `align-items: end`, `margin-bottom: -1px`), cutting `24px` of vertical tax
    uniformly across every screen.
  - Widen `.cc-hero-description` to `max-width: min(580px, calc(100% - 160px))`
    to eliminate 1-word subtitle widows.
  - Signed-out `Studio` uses a minimal artless title row (`PageHeader` without
    `art` or `actions`) so its 52/48 hero owns the artwork cleanly.
- **Per-route width contract (zero horizontal jump, zero L-shape, zero sub-tab
  shift)**: Every route keeps `.cc-page` locked to the exact same left edge:
  - **Full-width routes (`max-width: 1180px`)**: `My pets`, `Get pets`,
    `Studio`, and `Plugins` (`Plugins` keeps `PageHeader` + `PageTabs`
    full-width so switching between `Installed`, `Browse`, and `Permissions`
    never shifts the header; `Installed` and `Permissions` apply left-aligned
    `.cc-bounded` `max-width: 880px` to their tab panels).
  - **Community route (`max-width: 1040px`, left-aligned)**: wraps `PageHeader`
    + `PageTabs` + all 4 sub-tabs in one `1040px` container, with `Feed`'s
    stream left-aligned at `max-width: 720px` inside it.
  - **Bounded routes (`.cc-bounded`, `max-width: 880px`, left-aligned)**:
    `Assistant`, `Agents`, `Teams`, `Settings`, and `Feedback` wrap **both
    `PageHeader` and their content stack together** in `.cc-bounded` so header
    art stays anchored cleanly over the right edge of cards even on `1440px+`
    maximized windows.
- **Replace `PageHeader` on every detail view**: `PetDetailPage`,
  `PluginDetailPage`, `StudioProjectDetailView`, `FeedbackDetailView`,
  `ChallengeDetailView`, and `CreatorProfileView` use `.cc-back` + focused
  detail header + shared `useEscapeBack`. `useControlCenterRouter.ts` stores
  `petDetailReturnTarget` (originating route, backLabel, optional sub-tab) so
  opening `PetDetailPage` from `Assistant` or `Teams > Team pets` returns
  directly to the originating screen.
- **Responsive breakpoint discipline**: One primary Electron breakpoint at
  **`<=1020px`** (tighter `.cc-page` horizontal padding `28px` → `20px`,
  collapse horizontal splits) plus fluid CSS `repeat(auto-fill, minmax(...))`
  grids. (Electron's minimum CSS viewport is `866.7px`; any `<=720px` stacking
  applies only to standalone Vite browser dev.)
- **Navigation hygiene**: Reset `.cc-main` scroll top on sidebar route changes
  and sub-tab switches, while restoring prior scroll position when returning
  from a detail view via an in-memory `route:tab` scroll map. Standardize
  terminology to **`Primary pet`** everywhere (replacing `"Default pet"` in
  `Agents`).

### Unified Control, Modal, Popover, Confirmation & Status Grammar
- **Sub-navigation tabs vs list filter chips**: Reserve the white segmented
  `PageTabs` track strictly for **view/sub-tab switching** (always with `14px`
  icons across every tab — including `Plugins` and `Agents`). Use flat soft
  `.cc-chip` pills for **list filters** (`Get Pets` collections, `Feedback`
  categories, `Community > Updates` sub-filters).
- **One primary cobalt CTA per viewport**: Never stack competing primary blue
  buttons (fix `My Pets` empty state, `Studio` signed-out, `Feedback` empty
  state, `Community > Challenges` / `Pet Vote`, and `Agents` rows).
- **One native `<dialog>` modal system + one in-tree top-layer popover helper**:
  - Upgrade `AccessibleDialog` to native `<dialog>.showModal()` (preserving
    `cancel`-event `preventDefault()` when `preventEscapeClose || isBusy`,
    honoring `autoFocus` on `Cancel` in destructive confirms, scoping
    `display: flex` strictly to `dialog.cc-modal[open]` across `.cc-modal`,
    `.cc-promo-dialog`, `.cc-studio-modal`, `.cc-provider-modal`, and
    `.fb-modal`, keeping `::backdrop` translucent without blur so stacked
    dialogs like `QuickCreatePetDialog` + `BuyCreditsDialog` don't double-blur,
    preserving width overrides via `--cc-modal-width` so `.whats-new-dialog`
    stays `620px`, and gating backdrop-click dismissal on **both**
    `event.target === dialogRef.current` and `isPointerOutside` so clicking an
    overflowing in-tree `[popover]` option never dismisses the modal). Retire
    `FeedModalDialog` + `.fb-modal`.
  - Ship one shared anchored top-layer popover primitive (`popover="manual"`
    mounted **in-tree inside the trigger's subtree**, NEVER portaled to
    `document.body`, so popovers remain interactive inside `<dialog>.showModal()`
    which marks outside DOM `inert`), with unified outside-click dismiss,
    `Escape` handling (stopping propagation so parent dialogs/back-nav don't
    fire), and scroll/resize viewport clamping. Reuse it for `Select`, the
    sidebar Account popover, `NotificationBellPopover`, and row/post `⋯` menus.
- **Shared `useEscapeBack(onBack, onBeforeBack?)` hook**: Detail views share one
  hook that no-ops whenever any `<dialog open>`, `:popover-open`, or focused
  editable control (`input`, `textarea`, `select`, `contenteditable`) is active
  and honors `onBeforeBack()` (used by `PluginDetailPage`'s dirty-Settings
  guard).
- **Standardized destructive confirmations**:
  - **Irreversible / high-impact actions** (uninstall/reset plugin, stop local
    override, delete Studio project, delete provider + API key, clear chat
    history, disconnect agent integration, delete post/comment, submit offensive
    report): native `<dialog>` `AccessibleDialog` with danger confirm CTA and
    `autoFocus` on `Cancel`.
  - **Lightweight list-item removals** (app launcher row, single history
    message): inline two-step `Confirm / Cancel` (resetting on `Escape` or
    outside click).
- **i18n-safe control sizing**: Never hardcode tight pixel widths on `Segmented`
  controls across 9 locales; align dropdowns and sliders with flexible
  `min-width` (`220px`) and let `ChoiceControl` fall back to `Select` when
  option lists are wide.
- **Semantic status badge colors**:
  - `Ready / Active / Shipped`: Emerald (`--cc-ok` tint)
  - `Attention / Sensitive / Update available`: Amber tint
  - `Inactive / Off / Not configured`: Neutral slate tint
  - `Error / Broken / Blocked`: Danger red tint
  - Fix `Agents` static `Pi` / `MCP` `"Ready"` / `"Manual"` rows sharing the
    same `"blue"` tone as `needs_setup` / `not-installed`.

---

## 4. Phase 0 — Shared Shell, Navigation, Dialogs, Popovers & Page-Kit Foundations

Fix these cross-cutting foundations first; they unblock every tab pass.

**Owning files:**
- `apps/desktop/src/renderer/src/shell/AppShell.tsx`
- `apps/desktop/src/renderer/src/shell/useControlCenterRouter.ts`
- `apps/desktop/src/renderer/src/shell/ControlCenterRoutes.tsx`
- `apps/desktop/src/renderer/src/shell/page-kit.tsx`
- `apps/desktop/src/renderer/src/shell/control-center.css`
- `apps/desktop/src/renderer/src/components/ui/AccessibleDialog.tsx`
- `apps/desktop/src/renderer/src/feed/StudioSignInDialog.tsx` & `EditProfileDialog.tsx` (lifted & migrated off `feed-page.css` / `FeedModalDialog` in Phase 0)
- `apps/desktop/src/renderer/src/hooks/` (`useEscapeBack.ts`, in-tree popover helper)
- `apps/desktop/src/renderer/src/main.tsx`
- `apps/desktop/src/renderer/src/pets/CompanionsPage.tsx`
- `apps/desktop/tailwind.config.cjs`

**Scope:**
1. **Sidebar IA (10 items) + Global Account & Credits footer** — Lock sidebar
   to `212px`; apply `COMPANIONS` / `WORKSPACE` labeled groups + pinned footer
   (`Feedback`, `Settings`, update pill, Account & Credits strip with upward
   top-layer popover); lift single Studio session into `main.tsx` feeding
   `useStudioCredits` and `openSignIn(reason?, onSignedIn?)`; lazy-load
   `StudioSignInDialog` and `EditProfileDialog` (migrated onto `AccessibleDialog`
   + shared `control-center.css` styles, with on-demand creator profile & pet
   option hydration for `Edit Profile`); preserve `studioAttentionDot`; redirect
   `"ai-setup"` into `Agents` (`AI Setup` tab) inside `useControlCenterRouter.ts`
   + `main.tsx` (preserving `control-center-route.ts` and route tests); add
   `petDetailReturnTarget` and `.cc-main` scroll reset + detail scroll map.
2. **Uniform `PageHeader` (`108px`), `.cc-bounded` (`880px`) & `<=1020px`
   breakpoint** — Standardize `PageHeader` shelf height (`108px`, widened
   description `max-width`), add `.cc-bounded` (`880px`, left-aligned), and
   tighten `.cc-page` side padding at `<=1020px`.
3. **Shared in-tree `popover="manual"` helper + Native `<dialog>` `AccessibleDialog` + `useEscapeBack`** —
   Rebuild `Select` on the shared in-tree top-layer popover (fixes `.cc-list`
   clipping, left-edge modal overflow, and inert-`<dialog>` compatibility);
   upgrade `AccessibleDialog` to native `<dialog>.showModal()` (scoping
   `display: flex` to `dialog.cc-modal[open]`, gating backdrop dismiss on
   `event.target === dialogRef.current && isPointerOutside`, preserving
   `--cc-modal-width` / `.whats-new-dialog` `620px`, unblurred `::backdrop`,
   and shipping a shared `ConfirmDialog` helper); ship `useEscapeBack`.
4. **Fix Tailwind `darkMode` & shared primitives** — Configure
   `tailwind.config.cjs` (`darkMode: ["selector", "body.theme-dark"]`), allow
   wrapping on `.cc-row-control` / `.cc-actions` / `.cc-tabs` overflow, add a
   clear (`×`) button to `.cc-search`, and wrap/center `.cc-actions` inside
   `IllustratedEmpty`.
5. **Clean up `main.tsx` global banners & `My Pets` micro-polish** — Replace
   hand-drawn `RefreshIcon` with `IconRefresh`, replace legacy `.error.cc-banner`
   with dismissible route-scoped `PageNotice`, fix unstyled `.cc-feed-link-btn`
   in the unlock banner; on `CompanionsPage.tsx`, singularize `"1 pet, 1 on your
   desktop"` (updating all 9 locales), drop the duplicate `+ Add pet` primary
   button in the empty state (keep only the header CTA), and add a 1-click
   `"Show <Primary Pet>"` button on the `"All pets are hidden"` notice.

---

## 5. Tab-by-Tab Design Vision & Audit Plan

Grouped by the sidebar structure — **Companions (`Get Pets → Studio →
Community`) → Workspace (`Plugins → Assistant → Agents [+ AI Setup] → Teams`)
→ Utilities (`Settings → Feedback`)**.

---

### Block A — Companions (Hero v5.0.0 Journey)

#### Tab 1 — Get Pets (`get-pets`) · Severity: **Low–Medium**

**Owning files:** `apps/desktop/src/renderer/src/pets/GetPetsPage.tsx`,
`GetPetsGalleryCard.tsx`, `motion-rarity.tsx`, `pet-browser-helpers.ts`,
`pets-catalog-selectors.ts`, `shell/control-center.css`

**Design Vision (Layout, Ordering, Representation & Sizing)**
- **Clean header**: Remove `Create Pixel Pet` from the `Get Pets` header (the
  `Studio` sidebar item sits directly underneath) and remove the duplicate
  `creditsPill` (now in the sidebar footer); keep only `Import pet file` as a
  compact secondary utility button so the catalog owns the page.
- **Compress 3-row toolbar → 2 crisp rows (~60px saved)**:
  - **Row 1 (`36px`)**: Format `PageTabs` (`All | Motion | Classic`) on left;
    Search (`flex: 1; max-width: 300px`, with `×` clear) + Sort `Select` on
    right (wraps cleanly at `<=1020px`).
  - **Row 2 (`28px`)**: Collection `.cc-chip` filters (`All`, `Featured`,
    `Originals`, `Favorites`) scoped accurately to the active format on left;
    quiet `openpets.dev ↗` link on right.
- **Eliminate the 1-card Motion dead zone (scalable, sort-honest)**:
  On `All`, **pin Motion pets first inside the unified 5-column fluid grid**
  only under default `Recommended` sort and while Motion count `<= 10`; under
  explicit sorts (`Most popular`, `Newest`, `Top rated`, etc.) or once Motion
  grows past 10 pets, sort all formats together (relying on the `Motion` tab
  for isolation). Immediately lifts the full first row of Classic pets
  `+220–260px` above the fold with zero throwaway UI.
- **Harmonize card anatomy with `My Pets`**: Move Heart (`♡`) to the **top-right
  corner of the card stage** (matching `CompanionsPage`), align the `Motion` /
  rarity badge top-left without colliding with wardrobe badges, and keep the
  footer scannable (download count left, `30px` `Add` CTA right).

**Functional, Semantics, Overflow & Inline Cleanup**
- Reconcile mismatched counts (`All` tab total vs `All` filter chip, global
  `Favorites` count on Motion tab, unfiltered Classic heading count during
  search).
- Surface `pets.catalog?.error` with Retry instead of showing `"No pets found"`;
  make the 6-page sort/filter hydration cap transparent (loading/scope note);
  wire existing `resetFilters` into empty states (`"Clear filters"`) and remove
  the inline `style={{}}` wrapper.
- Add roving arrow-key navigation + active `cursor: default` on `role="radio"`
  filter chips; distinguish immediate `"Claim"` footers from detail-opening
  `"Locked / Credits"` footers.
- Fix `164px` card stat/footer overflow (`.cc-card-stats` wrapping, inner
  `<span>` ellipsis on `requiresOpenPetsVersion`), brighten dark-mode paw stat
  amber, allow wrapping on `.cc-gallery-search-row` and `.cc-group-head`, show
  per-card installing feedback before progress bytes arrive, and decouple the
  bottom Request CTA from Feedback's `.fb-inline-cta` class.

---

#### Tab 2 — Studio (`studio`) · Severity: **Medium–High**

**Owning files:** `apps/desktop/src/renderer/src/studio/*`

**Design Vision (Layout, Ordering, Representation & Sizing)**
- **Signed-out layout — Eliminate double illustration & double CTA**:
  - Minimal artless title row (`Studio` + 1-line subtitle) so the hero owns the
    artwork and there is no duplicate `Sign in to Studio` button.
  - **52/48 Asymmetric Hero Split (`min-height: 240px` desktop, `padding:
    28–32px`, collapses to 1 column `<=1020px` — no container `max-height` so
    verbose locales never clip)**:
    - Left: Eyebrow pill (`Classic Sprite Studio`), bold headline, concise
      1–2 line pitch, **scannable inline credit cost pills** (`1 credit ·
      Preview look` · `+11 credits · Animate` · `12 total`), and **one**
      primary `Sign in to Studio` + secondary `Browse free pets` CTA row.
    - Right: The photo→egg→pixel-cat transformation artwork (`max-height:
      220px`) rendered **once**, reclaiming `~200px` cleanly.
  - **Tightened 3-Step Row (`repeat(3, 1fr)`, fluid on narrow screens)**:
    Soften solid-blue step badges (`1`, `2`, `3`) to whisper-soft blue-tinted
    badges; scale Step 1 and Step 3 stickers up ~20% to match Step 2's visual
    weight; add a crisp **1-line caption** under each step title.
- **Signed-in workspace & detail**:
  - Remove the duplicate header credits pill (now in the sidebar footer),
    leaving `+ Create a pet` as the clean single primary header CTA.
  - Replace `PageHeader` with `.cc-back` + focused detail header when viewing
    `StudioProjectDetailView` (matching `PetDetailPage`).
  - Trim repeated marketing bloat below active creations (remove duplicate earn
    banner and oversized decorative parade illustration).
  - Show clear `"Installed"` / `"Open in My Pets"` state on ready projects
    already in `installedPetIds`.

**Functional, Semantics, Overflow & Inline Cleanup**
- Remove local `StudioSignInDialog` and duplicate `getStudioSession` wiring
  (consuming the single global session from `main.tsx`); replace legacy
  `.error.cc-banner` and custom error callouts with consistent `PageNotice`.
- Fix `QuickCreatePetDialog` pricing summary (remove 3× repetition and fix the
  3rd card that conflates current balance with total cost); pin modal
  header/hero and footer actions around a scrollable body (fixes negative-margin
  hero horizontal overflow on classic scrollbars); guard unsaved drafts
  consistently across native `<dialog>` `cancel` (`Escape`), backdrop click,
  and `×` close button; make Step 1 clickable from Step 2; add drag-active
  dropzone state, client-side MIME validation, and concept character counter.
- Use native `<dialog>` `AccessibleDialog` confirmation for deleting projects
  from cards and from `StudioProjectDetailView` (replacing the un-cancellable
  inline delete button).
- Add `:focus-visible` across `studio-page.css`, roving focus on radiogroups,
  `Segmented` for Looks count, proper `<label>` on pet name, `aria-pressed` +
  indexed `alt` on candidates, `title` tooltips on icon buttons, and `.cc-back`
  + `useEscapeBack`.
- Fix card action & detail header wrapping; add `"Installing…"` label, share
  toast + copy link, Retry/Refresh on `StudioPage`, visible polling error +
  Retry (stop infinite wobbling egg), and error + Retry/Delete for failed
  projects with 0 candidates.
- Inline cleanup: delete unused CSS rules (`.cc-unlock-balance-strip`,
  `.cc-unlock-balance-card`, `.cc-studio-style-chips`, `.cc-studio-loading`).

---

#### Tab 3 — Community (`feed`) · Severity: **High**

**Owning files:** `apps/desktop/src/renderer/src/feed/*`,
`apps/desktop/src/renderer/src/feed/feed-page.css`,
`apps/desktop/src/renderer/src/whats-new/WhatsNewPage.tsx`,
`apps/desktop/src/renderer/src/whats-new/whats-new-page.css`

**Design Vision (Layout, Ordering, Representation & Sizing)**
- **Container & decluttered header**: Wrap `PageHeader` + `PageTabs` + all 4
  sub-tabs in one left-aligned `max-width: 1040px` container. With Account/
  `Sign in` moved to the sidebar footer, `Community`'s header holds only Title
  + subtitle + context-appropriate action (`+ Post a Moment` as primary **only
  on the `Feed` tab**, never competing on `Challenges`, `Pet Vote`, or
  `Updates`) + quiet `Notification Bell` & `Refresh` icon buttons. Delete the
  redundant `HAPPENING NOW` bar.
- **Feed tab — Clean Bounded Single-Column Stream (`max-width: 720px`,
  left-aligned inside `1040px`)**:
  - Optional slim 1-row dismissible release strip (`~48px`, `New in v5.0` pill
    + title + `Read notes →` + `×`) followed immediately by the Community Feed
    stream so short text posts read at a natural social width without stretching
    across `1000px`. Move the full 4-bullet `Welcome to OpenPets 5.0` release
    card exclusively into the `Updates` tab.
  - Tuck Report/External links on feed posts into a right-aligned `⋯` popover
    menu (using Phase 0's shared in-tree popover primitive).
- **Challenges tab — Responsive Grid with Single-Card Horizontal Fallback**:
  - Use a 2-column fluid grid (`repeat(auto-fill, minmax(320px, 1fr))`); when
    only 1 challenge is live, render it full-width as a horizontal card (`16:10`
    art left, copy right, collapsing `<=1020px`).
  - Unify card anatomy (eyebrow pill, tabular countdown top-right, `16:10`
    artwork, 2-line pitch, reward pill, ghost `Explore entries`, icon-only
    Share, fixed pluralization `"1 entry"`). Grant primary cobalt `Enter
    challenge` to **at most one card** (featured, else first un-entered active
    challenge; siblings and already-entered cards use secondary `Enter
    challenge` / `View my entry`).
- **Pet Vote tab — Wrap Grid Only (No Horizontal Carousel)**:
  1. Active round in a responsive wrap grid (`repeat(auto-fill, minmax(144px,
     1fr))`, `1:1` stage) — delete the horizontal ballot carousel and arrow
     buttons completely; give each tile a soft interactive `Vote` / `Voted ✓`
     pill (never solid cobalt so 10 tiles never create CTA spam).
  2. Latest Winner spotlight (render winner artwork when the payload carries an
     image URL, otherwise a clean celebratory badge).
  3. Past Winners grid with **secondary outlined** `Install` buttons (ending
     the 7+ solid-blue CTA spam).
- **Card surface & badge discipline**: Match `My Pets` glass surfaces
  (`--cc-glass` / `--cc-glass-edge`) and cap announcement cards at 2 badges
  (`v5.0.0`, `Pinned`).

**Functional, Semantics, Overflow & Inline Cleanup**
- Remove local `StudioSignInDialog` and duplicate `getStudioSession` wiring
  (consuming the global session & `openSignIn` from `main.tsx` while keeping
  Feed's deferred post-login replay and modal suspension).
- Fix broken announcement theme token mismatch (`--promo-accent` vs undefined
  `--cc-promo-accent` in `whats-new-page.css`) and dark-mode hardcoded ink
  (`#6d28d9`, `#b45309`, `#15803d`).
- Replace nested secondary `PageTabs` (`FeedUpdatesTab`, `CreatorProfileView`)
  with `.cc-chip-row` filters; replace literal `" •"` on Pet Vote tab with
  `.cc-tab-dot`.
- Stop `ChallengeDetailView` from repeating the top-3 podium entries at the top
  of the grid below; replace raw internal trophy IDs (`badge.id`) in
  `CreatorProfileView` with localized labels; replace `PageHeader` with
  `.cc-back` + detail header + `useEscapeBack` on `ChallengeDetailView` and
  `CreatorProfileView`.
- Replace all **5 raw native `<select>`s across 4 files** (`MomentComposerDialog`
  ×1, `EditProfileDialog` ×2, `ChallengeEnterDialog` ×1, `CreatorProfileView`
  ×1) with `page-kit` top-layer `Select`.
- Retire `FeedModalDialog.tsx` in favor of native-`<dialog>` `AccessibleDialog`
  (using `<h2>` instead of `<h1>` inside modals); move `NotificationBellPopover`
  onto Phase 0's shared in-tree popover helper (fixing sidebar clipping and
  dishonest `role="menu"` ARIA); add `:focus-visible` across `feed-page.css`
  and fix form labels and lightbox `aria-label`s.
- Use `AccessibleDialog` confirmation for deleting moments/comments and before
  submitting `"offensive"` reports; pin `.cc-feed-comment-form` to the modal
  footer; make `.cc-feed-toast` viewport-anchored; add real skeletons,
  `FeedStreamTab` empty state, and error+retry on Pet Vote / Challenges.
- Inline cleanup: delete unused `WhatsNewPage` export in
  `whats-new/WhatsNewPage.tsx` (also pruning orphaned `cc.whatsNew.title` and
  `cc.whatsNew.description` from all 9 locale files to satisfy
  `maxDeadI18nKeys: 0`), and consolidate duplicate `.cc-feed-icon-btn` /
  `.cc-feed-link-btn` rules.

---

### Block B — Workspace

#### Tab 4 — Plugins (`plugins`) · Severity: **Medium–High**

**Owning files:** `apps/desktop/src/renderer/src/plugins/*`,
`apps/desktop/src/renderer/src/components/MarketplaceBrowser.tsx`

**Design Vision (Layout, Ordering, Representation & Sizing)**
- **Full-width header/tabs + `.cc-bounded` panels**: Keep `PageHeader` +
  `PageTabs` full-width (`1180px`) so switching between `Installed`, `Browse`,
  and `Permissions` never shifts header art or tab controls; apply left-aligned
  `.cc-bounded` (`880px`) to the `Installed` and `Permissions` tab panels.
- **Shared tab strip**: Add `14px` icons to `Installed | Browse | Permissions`,
  plus attention counts for pending updates/broken plugins; place contextual
  actions on the right of the tab bar row (quick search on `Installed` when >6
  plugins; quiet `Publish a plugin ↗` link on `Browse`).
- **Installed — Crisp Single-Column List inside `.cc-bounded` (`880px`)**:
  - Group as **`Needs attention`** (conditional, broken/errored plugins only) →
    **`Active`** → **`Turned off`**. When the user toggles a plugin off/on,
    keep that row in place until the next filter/navigation change so focus and
    scroll never teleport mid-interaction.
  - **Row anatomy**: standardized **`40×40px` tinted rounded-square icon
    plate** (unifying raw emojis/PNGs/SVGs), `14px` semibold title, clean
    clamped description, subtle update/broken/dev pill only when meaningful
    (drop the 13× repeated `Local` pill for bundled official plugins),
    right-aligned `Switch` + quiet `···` top-layer popover menu (`Reload`,
    `Configure`, `Uninstall`).
- **Browse — Single-Row `40px` Toolbar + Fluid Storefront Grid**:
  - Collapse the broken 4-row stacked toolbar into **one horizontal wrapping
    row**: `[Search plugins (flex: 1, min 220px)] [Category Select] [Sort
    Select]`.
  - Split empty state into two honest designs: **Catalog unavailable / offline**
    (calm spot art + Retry + Request a plugin) vs **No search matches** (only
    when query/filter is active, with `Clear filters`).
- **Permissions — Stacked Cards inside `.cc-bounded` (`880px`)**:
  - **Capabilities card**: Split into **Standard** (`Sound`, `System voice`)
    and **Sensitive** (`AI-generated speech`, `Microphone`), each with `36×36px`
    tinted icon plates (neutral blue for standard; warm amber + `Sensitive` pill
    + active-usage count for sensitive).
  - **Quiet hours card**: Toggle directly in the card header (eliminating the
    repeated `Quiet hours` / `Quiet hours` double-heading), with the `22:00 →
    08:00` time range using real HTML `disabled` + muted styling when OFF, plus
    a live summary badge (`Off` / `Nightly 22:00–08:00`).

**Functional, Semantics, Overflow & Inline Cleanup**
- Replace undefined CSS tokens (`--cc-border`, `--cc-text`,
  `--cc-surface-subtle`) in `plugins-page.css` with `--cc-line`, `--cc-ink`,
  `--cc-surface-2`.
- Normalize `PageNotice` placement (remove stacked duplicate notices between
  `PluginsPage` and `PluginPermissionsPanel`); deduplicate Install and
  Update/Approve CTAs on `PluginDetailPage`; wrap `PluginPresenterSetting` in a
  card container; add tab icons and unsaved-changes `.cc-tab-dot` to
  `PluginDetailPage`.
- Replace all 3 native `window.confirm()` dialogs in `PluginDetailPage`
  (uninstall, stop local override, reset data) with native-`<dialog>`
  `AccessibleDialog` confirmation.
- Migrate `SpriteGridField` (`PluginConfigFields.tsx`) off legacy `.courier-card`
  + inline `previewStyle` + `div[role="radio"]` onto semantic `<button>` cards
  using `--cc-*` tokens.
- Use `ChoiceControl` in `SelectField`, `IllustratedEmpty` for empty states,
  `PageNotice` (`role="alert"`) for inline errors, and `AccessibleDialog` for
  screenshot zoom; add `role="tabpanel"` and `useEscapeBack` wired to the
  dirty-Settings guard.
- Fix overflow/wrapping in `.cc-plugin-row-title`, inspector header/capability
  rows, `.cc-market-open`, `.cc-field-inline`, Quiet Hours `112px` time inputs,
  and 14+ bar charts in `PluginOverviewBlocks`.
- Add loading skeletons on Installed/Permissions, dirty-state + Discard guard
  on Settings, visible busy feedback, search clear + "Clear filters", graceful
  empty number input drafts (`""` shouldn't snap to `0`), stable `ListField`
  keys, and clean Browse action error surfacing.

---

#### Tab 5 — Assistant (`assistant`) · Severity: **High**

**Owning files:** `apps/desktop/src/renderer/src/assistant/*`,
`apps/desktop/src/renderer/src/settings/providers/*`,
`apps/desktop/src/renderer/src/settings/history/*`

**Design Vision (Layout, Ordering, Representation & Sizing)**
- **Bounded layout (`.cc-bounded`, `880px` wrapping `PageHeader` + content)**:
  Place a **`48px` active-companion strip below `PageHeader`** (keeping
  `PageHeader` strictly at `108px` height): `[32px pet avatar] Primary pet:
  [Select]` + quiet `Customize →` link to `PetDetailPage` (returning to
  `Assistant` via `petDetailReturnTarget`) + live readiness pill (`Needs AI
  provider` in amber when 0 providers, `Ready` in emerald when configured).
  When 0 pets exist, show `"No pet selected · Choose in My Pets"`. Wire
  `ControlCenterRoutes.tsx` to pass installed pet previews, primary-pet switch
  callback (`setPrimaryCompanion`), `onOpenPet`, and `onOpenMyPets` into
  `AssistantPage`.
- **Chat & voice — Focused Single Column (No Fake Preview)**:
  - **Conditional top readiness banner** (only when `Pet Brain` is `Off`): slim
    `52px` warm callout — *"Connect a Pet Brain to chat and talk with
    `<Primary Pet>`"* + `Set up model →` CTA jumping to `Models & voices`.
  - **`On-pet buttons` card**: `Chat button`, `Talk button`, followed by
    `Position` and `Size` controls using real HTML `disabled` + muted styling
    when both toggles are OFF.
  - **`Global shortcuts` card**: Ordered `Chat` then `Talk` to match above,
    with tactile `<kbd>` keycap chips + `×` clear.
- **Models & voices — Clean Progressive Structure**:
  1. **`What your pet uses`** — 3 core role rows/cards (`Pet Brain`, `Hearing`,
     `Speech` keeping purple/blue/green `36×36px` icon badges) with 1-click
     inline provider pickers, plus a slim `44–48px` **derived `Realtime Voice`
     status strip** attached below (rather than an identical peer `• Off` row).
  2. **`Your providers`** — When 0 providers exist, show a crisp **4-tile
     Quick-Start Provider Picker** (`OpenAI`, `Anthropic`, `OpenRouter`,
     `Ollama (Local)`, wrapping cleanly on narrow widths) right inside the card
     + `+ Custom provider` in the header + keychain privacy note. When `>=1`
     provider exists, show clean saved provider rows/cards with brand logo,
     model summary, capability pills, key status, and Test/Edit/Remove.
- **History — Pet-Personalized Hub (No Duplicate Illustration)**:
  - **Remove the duplicated `PageHeader` illustration** from the empty state.
    Replace with a compact centered primary-pet chat-starter card (`48px` pet
    avatar + subtle bubble motif) and **1 context-aware primary CTA** (`Set up
    Pet Brain` if unconfigured, or a quiet shortcut hint if ready), with the
    30-day local retention note tucked into the card footer.
  - When populated: chronological oldest→newest within date groups,
    auto-scrolled to bottom on open, with a sticky `Jump to latest` button when
    scrolled up, compact search + `Clear history` toolbar, and always-reachable
    inline `Confirm / Cancel` per-message delete (native `AccessibleDialog` for
    `Clear history`).

**Functional, Semantics, Overflow & Inline Cleanup**
- **Migrate legacy `ProviderModal` island**: Rebuild `ProviderModal`,
  `ModelControls`, `VoiceControl`, and `AdvancedConnectionSettings` on
  `page-kit` / `--cc-*` tokens (`cc-dialog`, `Button`, `.cc-input`,
  `.cc-icon-button`, `Segmented` for binary Auth Scheme & Strategy), delete the
  **16** hand-drawn SVGs in `settings/providers/icons.tsx`, remove
  `.settings-select` CSS patches in `assistant-page.css`, and localize hardcoded
  English strings.
- Compact the 4-group preset wall inside `ProviderModal` so Base URL / API Key
  / Test / Save stay above the fold; clarify `Save to library` vs `Save &
  activate` (show which roles will change); unify API-key add/change/remove
  between Role Overview and Provider Library.
- Use `AccessibleDialog` confirmation before deleting a provider profile + API
  key; surface provider load failures with Retry (never swallow into `"No
  providers yet"`); add loading states; surface `chatShortcutStatus?.reason`
  startup warnings; show `"Testing…"`, `role="status"`, Stop button for TTS
  preview, and clear stale test results on field edits.
- Fix ARIA (`aria-expanded` on Advanced disclosure, `aria-label`/`title` on
  header delete buttons), fix narrow-width role/library row wrapping, and
  verify top-layer `Select` popovers inside `.cc-list` and `VoiceControl`.

---

#### Tab 6 — Agents & AI Setup (`integrations` + `ai-setup`) · Severity: **High**

**Owning files:** `apps/desktop/src/renderer/src/integrations/*`,
`apps/desktop/src/renderer/src/ai-setup/*`

**Design Vision (Layout, Ordering, Representation & Sizing)**
- **Unified 3-tab hub inside `.cc-bounded` (`880px` wrapping `PageHeader` +
  content)**: Expand `AgentsPage` to accept `IntegrationsApi & AiSetupPageApi`
  plus `initialTab` / `deepLink`, extract `AiSetupPanel` (stripped of
  `<div className="cc-page">` and `<PageHeader>`), and wire `PageTabs` with
  `14px` icons for **`Coding agents | AI Setup | Connections`** (reusing
  `cc.nav.aiSetup` as the tab label so zero locale keys orphan).
- **Tab 6a — Coding agents (Agents First, Strict Row Alignment)**:
  - Replace the tall top `Routing` card with a **compact `48px` toolbar bar**:
    `Primary pet: [<Pet> v]` on left; `✨ Test reaction` + `↻ Check again` on
    right.
  - Put **Coding agents** immediately at the top (with a 5-row shimmer skeleton
    during load — never bare `"Loading integrations..."` text).
  - **Aligned row layout**: `[40×40 icon]` `[flex-1 min-w-0 name + max 2-line
    desc]` `[status pill]` `[CTA button]` `[Details v]`, wrapping cleanly on
    narrow viewports for longer locales.
  - **Honest semantic status & secondary row CTAs** (never 5 stacked solid-blue
    buttons): render all per-row agent CTAs (`Set up`, `Update`, `Manage`,
    `Retry`) as **secondary** buttons differentiated by their semantic status
    pill (fixing static `Pi`/`MCP` rows hardcoded to `"blue"`):
    - `Ready` → Emerald pill + `Manage` / `Reinstall`
    - `Needs update` → Amber pill + `Update`
    - `Needs setup` / `Not configured` / `Manual` → Neutral slate pill + `Set
      up` / `Guide`
    - `Status unavailable` → Muted rose/amber pill + `Retry` (eliminates the
      blank gap on `OpenClaw`)
  - Demote `"OpenPets command (Published / Bundled / Local)"` into a
    **collapsed-by-default `"Developer / CLI source"` disclosure** at the bottom.
- **Tab 6b — AI Setup (Value Above the Fold)**:
  1. **Prompt Hero Card**: Header with `Agent prompt` (left) + quiet emerald
     `● CLI ready` status pill (right); **honest preview** showing the exact
     text that copies (collapsed to ~6–7 lines with `"Expand full prompt"`
     toggle); `size="compact"` `Copy prompt` (sole primary CTA on this tab) +
     `Copy SKILL.md` secondary footer + **flat borderless compatible-agent
     strip** replacing fake-button bordered chips.
  2. **"What your agent can manage" (Promoted Above the Fold)**: Flat **`2×2`**
     capability grid for the 4 capabilities (`pets`, `plugins`, `settings`,
     `extend` — no card-in-card `.cc-list` nesting).
  3. **Live Agent Activity**: Compact **`60–68px` idle listener strip** that
     expands into a timestamped feed once CLI events arrive (replacing the
     redundant 3-step tutorial that contradicted the agent list and vanished
     after 1 event).
- **Tab 6c — Connections (Toggle-Gated & Clean)**:
  - **Remote Agent Control**: Header `Enabled/Disabled` switch is an **immediate
    IPC toggle**. When OFF, show only a 1-line summary + quiet security note;
    when ON, show `Bind Address` (`min-width: 220px`) + `Port` (`min-width:
    120px`, fixing the clipped `e.g. 184:` placeholder) and a dedicated **`52px`
    card footer** with the security note (left) and `Save changes` (right,
    scoped strictly to Bind Address & Port).
  - **Paired Clients**: Explain clearly why `"Pair new client"` is disabled when
    Remote Control is OFF.
  - **LAN Mode**: Single collapsed status card (`LAN Mode · Off` +
    `Experimental` pill + `Refresh` + `Details v`) when `mode === 'off'`,
    expanding telemetry only when active or opened.

**Functional, Semantics, Overflow & Inline Cleanup**
- **Migrate legacy modal**: Rebuild `RemoteTokenHandoffModal.tsx` on
  `AccessibleDialog` + `.cc-dialog` + `--cc-*` tokens + `@tabler/icons-react`.
- Standardize `AccessibleDialog` destructive confirmation across Claude,
  OpenCode, Zed, Devin, and OpenClaw; use `SettingsGroup`, `Button`, and
  `<form>` in `PathField` and `ConnectionsPanel`; replace disabled switches for
  mandatory scopes with static badges and fix consent checkbox/label
  association.
- Drop `.cc-metric-grid` to 2 columns at `<=1020px` + add `title` tooltips on
  truncated URLs/hosts; wrap listener/client controls; use `overflow-wrap:
  anywhere` instead of `word-break: break-all` on code blocks; stop swallowing
  `EADDRINUSE` in `ConnectionsPanel`; add Copy buttons to `PiDetails`; replace
  layout-jumping `{busy}…` text with inline row feedback.
- On `AI Setup`: add `onDismiss` to `PageNotice`, replace bespoke CLI badge
  colors with `--cc-*` tokens, fix hidden copy-status layout jump, add
  `overflow-wrap: anywhere` on activity errors, add load error Retry (never
  render `"Checking CLI…"` inside the copyable `<pre>`), disable Copy buttons
  while fetching, and give clipboard failure a persistent fallback hint.

---

#### Tab 7 — Teams (`teams`) · Severity: **High**

**Owning files:** `apps/desktop/src/renderer/src/teams/*`

**Design Vision (Layout, Ordering, Representation & Sizing)**
- **Signed-out / unenrolled state — One Calm `.cc-bounded` (`880px`) Card**:
  - One clean Join card with 3 aligned step tiles (`repeat(3, 1fr)`, stacking a
    `28px` tinted step badge *above* the title so wrapped body text never drops
    under the icon) → **primary cobalt** `Check for an invitation` CTA +
    secondary `OpenPets for organizations ↗` link → **integrated soft-tinted
    card footer bar** holding the privacy reassurance (*"Joining a team never
    changes your personal pets or plugins."*).
- **Enrolled state — Cohesive Glass System Across All 4 Tabs**:
  - Bring `Check-ins` visually in line with `Overview`, `Team pets`, and
    `Team plugins` (one glass design language, one Sync button in `PageHeader`,
    clean `Switch` row for local schedule pause/resume).

**Functional, Semantics, Overflow & Inline Cleanup**
- **Migrate `manager-check-ins` island**: Rebuild `TeamManagerCheckInSection`,
  `ManagerCheckInHistoryList`, and `ManagerCheckInPauseControls` onto
  `page-kit` (`SettingsGroup`, `SettingRow`, `Switch`, `Button`, `PageNotice`,
  `IllustratedEmpty`) and `--cc-*` tokens; remove duplicate Sync button and
  redundant SVGs in `teams-icons.tsx`; delete unused `statusPillToneClass`
  export from `teams-state.ts`.
- Localize hardcoded English strings in `teams-state.ts` (validation, `"Never"`,
  error copy, all 34 permission descriptions); remove cross-page CSS coupling
  to `integrations/agents-page.css` (`.cc-agent-toggle`) and style
  `.cc-panel-icon` cleanly.
- Fix duplicate error banners in `TeamsView`; fix blank Check-ins tab on load
  failure (`if (!snapshot) return null` before error); fix Teams load failure
  showing the `"Join a team"` screen to an enrolled user; explain expired
  invitations clearly instead of silently disabling Join.
- Add pending-approval count/dot on the Team Plugins tab; add copy buttons +
  full reveal for Organization ID and Installation ID; replace rigid `136px`
  plugin action grid in `TeamPluginCard` with flexible wrapping; add
  `min-width: 0` / `overflow-wrap: anywhere` on invite headers and check-in
  notes; extend `TeamsView`'s pet-visual loader to include Motion `preview` /
  `previewFormat` metadata and wire `TeamPetsSection` click-through to
  `PetDetailPage` with explicit `petDetailReturnTarget` (`Teams > Team pets`).

---

### Block C — Utilities

#### Tab 8 — Settings (`settings`) · Severity: **Medium–High**

**Owning files:** `apps/desktop/src/renderer/src/settings/*` (excluding
`providers/` and `history/` covered in Assistant)

**Design Vision (Layout, Ordering, Representation & Sizing)**
- **Bounded canvas (`.cc-bounded`, `880px` wrapping `PageHeader` + content)**:
  Tighter `56px` standard rows (`14px 20px` padding) bring key sections cleanly
  above the fold even at `900×720`, with i18n-safe control sizing (`min-width:
  220px` on dropdowns and sliders; intrinsic sizing + `ChoiceControl` fallback
  on segmented controls).
- **`General` tab ordering**: `App` → **`App launchers`** *(active customization
  promoted above set-and-forget updates)* → `Updates` (`OpenPets 5.0.0 · Up to
  date` + `Check for updates` → auto-update toggles → `Release channel` last).
  - **Fix contradictory copy bug**: `Show pet on launch` currently explains the
    exact inverse (*"Keep OpenPets in the tray but hide the pet..."*) — rewrite
    to accurately describe the ON/OFF behavior across all 9 locales.
  - **Redesign `AppLaunchersSection` (preserving path-free security invariant)**:
    Match `PetPoolOrderList`'s sleek single-row pattern (`28px` app icon +
    editable display name + availability pill `Available`/`Unavailable` with a
    `Replace` picker button when unavailable + subtle `.cc-icon-button`
    reorder/inline-confirm remove, `+ Add app` in group header). Never expose
    raw filesystem paths to the renderer.
- **`Pets on desktop` tab ordering**: `Size and speed` → `Movement` (fix
  `"V2 pets"` internal jargon → accurate `"Supported classic pets"`, and place
  **`Reset position`** as the last row in **`Movement`**) → **`Physics`** (led
  by `Apply gravity to pets`; when OFF, apply real HTML `disabled` + muted
  styling to dependent sliders — never `pointer-events: none` — and add subtle
  `Still`/`Bouncy`, `Slide`/`Grip` micro-labels) → `Speech bubbles` (same
  real-`disabled` parent gating) → `Shortcuts`.
- **`Voice devices` tab (focused, honest — no new audio IPC scope creep)**:
  - Align icon weight with `General` and `Pets on desktop` (drop the one-off
    `36×36` blue icon boxes used on only 1 of 3 tabs).
  - Move raw orange error lines into a **warning `PageNotice`** with clear
    `Refresh` and OS sound-settings guidance, and disable empty dropdowns
    cleanly when no devices are enumerated.
  - *(Live mic-level metering and speaker self-test require new main-process
    audio/arbiter IPC and are explicitly deferred to post-v5.0.0.)*

**Functional, Semantics, Overflow & Inline Cleanup**
- Standardize `Segmented` height (`small` consistently across adjacent rows);
  replace literal `"×"` in `ShortcutRecorder` with `<IconX />` and add an
  inline hint when an invalid shortcut (missing modifier) is pressed.
- Move `PageNotice` outside `.cc-list` in `AppLaunchersSection` and
  `SettingsUpdatesSection`; wrap launcher add/edit in `<form>` for Enter save,
  add inline `Confirm / Cancel` on Remove, explain the 20-launcher cap, and
  surface specific IPC errors.
- Scope busy/locking state per section instead of freezing all settings during
  `checkAllUpdates()`; add loading/retry state on Desktop tab when `settings`
  is null; deduplicate shortcut registration error banners; surface initial
  `getVoiceDevices()` errors instead of silently showing `"Unavailable"`;
  verify all 3 tabs' top-layer `Select` dropdowns and long device ID truncation.

---

#### Tab 9 — Feedback (`feedback`) · Severity: **Medium**

**Owning files:** `apps/desktop/src/renderer/src/feedback/*`

**Design Vision (Layout, Ordering, Representation & Sizing)**
- **Single primary CTA inside `.cc-bounded` (`880px` wrapping `PageHeader` +
  content)**: Keep **one** `+ Share feedback` cobalt button in `PageHeader`;
  never duplicate it inside the empty state.
- **Compact 2-Row Filter Chrome**:
  - **Row 1**: Divorce category filters from the white `PageTabs` pill track —
    render flat soft `.cc-chip` filter pills (`All`, `Pets`, `Plugins`,
    `Features`, `Bugs`, consistent icon treatment across all chips) on the left;
    place **`Mine`** (hidden when signed out, AND-combinable with category &
    `Shipped`) and **`Shipped`** toggle chips on the right (**remove the `✓`
    icon when unselected**; show emerald `✓ Shipped` only when active).
  - **Row 2 (`36px` unified height)**: Search (`flex-1`, `min-width: 220px`) +
    Sort `Select` + **`🌐 Auto (English)`** language `Select` (with globe icon).
- **Feed cards & contextual empty states**:
  - Populated cards: `52×54px` tactile vertical upvote tile on left (`▲ 42`),
    title + 2-line excerpt + semantic status pills (omit redundant category chip
    when already filtered to that category) + comment count.
  - Empty state: Replace the dashed dropzone-like box and competing 2nd large
    illustration with a solid hairline card — **filtered empty** (compact, no
    art, secondary `Clear filters`), **true empty** (calm spot art + text-only
    hint referencing header `+ Share feedback`, no duplicate button), and
    **offline / load error** (secondary `Retry` button).
- **Detail view**: Replace `PageHeader` with `.cc-back` + focused post header
  + `useEscapeBack` (recovering `~200px` of vertical space).

**Functional, Semantics, Overflow & Inline Cleanup**
- Migrate custom `.fb-input`, `.fb-textarea`, raw `<input type="checkbox">`,
  `.fb-modal` (retire onto native-`<dialog>` `AccessibleDialog`), and `<Button>`
  back/close/icon-only hacks onto `.cc-input`, `.cc-textarea`, `Switch`/
  `SettingRow`, `.cc-dialog`, `.cc-back`, `.cc-icon-button`, and `.cc-chip`;
  eliminate all 10+ inline `style={{}}` blocks and dead CSS in
  `feedback-page.css`.
- Fix dark-mode contrast on `.fb-chip-*` badges (`body.theme-dark` tokens).
- Fix `900px` toolbar wrap, comment header overflow, and unbroken title /
  similar-link wrapping (`overflow-wrap: anywhere`); add arrow-key nav to
  category radio tiles in `FeedbackSubmitDialog`.
- Use `AccessibleDialog` confirmation before permanently deleting posts or
  comments; add character counts / min-length hints, busy state on report
  buttons, dismissible notices, and in-place detail loading preserving list
  scroll on error.

---

### Final Cleanup (After Tab 9 Completes)

Once `SpriteGridField` (Tab 4), `ProviderModal` (Tab 5),
`RemoteTokenHandoffModal` (Tab 6), and `manager-check-ins` (Tab 7) are migrated
off legacy Tailwind/CSS and Tabs 8–9 are complete:

- Prune dead v3/v4 rules from `apps/desktop/src/renderer/src/styles.css`
  (`.courier-card`, `.glass`, `.filter`, `.pager`, `.thumb`, `.pill-*`,
  `.detail`, `.settings-select`, `.layout`, `.gallery`; keep `.eyebrow` unless
  `WhatsNewDialog.tsx` is also migrated off it).
- Verify `pnpm --filter @open-pets/desktop check` and run a final Light/Dark
  visual sweep across all 10 sidebar destinations + `PetDetailPage` at
  `1180×800` and `900×720`.

---

## 6. Progress Log

| Pass | Scope | Status | Visual Check (1180 / 900, Light / Dark) | `desktop check` | Notes |
| --- | --- | --- | --- | --- | --- |
| Phase 0 | Shell, `212px` 10-item Sidebar + Account popover footer (lifted session + lazy migrated SignIn/EditProfile), `108px` `PageHeader`, `.cc-bounded`, in-tree top-layer popover + `Select`, native `<dialog>`, `useEscapeBack`, `petDetailReturnTarget`, `darkMode`, `main.tsx`, `My Pets` polish | Done | Pass | Pass | Commits `7e1aa02d`, `554d3bd0`, `30ed81b2` + `AccessibleDialog` closed-state guard & `useLayoutEffect` focus restore |
| Tab 1 | Get Pets (`get-pets`) | Done | Pass | Pass | Commit `bffc678f` + Classic sort reset + 900px Motion badge clearance & search/sort toolbar |
| Tab 2 | Studio (`studio`) | Done | Pass | Pass | Commit `bffc678f` + `globalSession.signedIn` + terminal credit refresh |
| Tab 3 | Community (`feed`) | Done | Pass | Pass | Commit `bffc678f` + podium report + separate `petChoiceError` + feed shimmer skeletons |
| Tab 4 | Plugins (`plugins`) | Done | Pass | Pass | Commits `01b373c8`, `e418ce3a` + bounded Installed search alignment + shimmer skeletons |
| Tab 5 | Assistant (`assistant`) | Done | Pass | Pass | Commits `01b373c8`, `e418ce3a` + `keyDraft` clear, preview cancel, `.cc-row-muted` contrast fix; `providers/icons.tsx` deleted |
| Tab 6 | Agents & AI Setup (`integrations` + `ai-setup`) | Done | Pass | Pass | Commits `ba6b86ee`, `67f9c6f7` + Remote enable loopback defaults + AI Setup prompt fade + `.cc-skeleton` shimmer |
| Tab 7 | Teams (`teams`) | Done | Pass | Pass | Commits `ba6b86ee`, `67f9c6f7`; `teams-icons.tsx` deleted; Greptile clean |
| Tab 8 | Settings (`settings`) | Done | Pass | Pass | Commit `b0222791` + empty-state `+ Add app` dedupe + dark segmented active pill contrast |
| Tab 9 | Feedback (`feedback`) | Done | Pass | Pass | Commit `b0222791` + vote-sequence reconciliation against in-flight list fetches + dialog display fix |
| Cleanup | Prune dead v3/v4 CSS in `styles.css` + final sweep | Done | Pass | Pass | Pruned 198 dead CSS lines; verified via 32+15 Light/Dark `@2x` Electron screenshots & final full-branch Greptile review |
