---
description: Tour the OpenPets desktop app process model, startup path, pet windows, plugin subsystem, local IPC, security model, and packaging notes.
---

# Desktop app

The desktop app (`apps/desktop/`) is the heart of OpenPets: the only long-lived
process, owner of all state, windows, the tray, pet rendering, the plugin
runtime, and the local IPC server that agents talk to. This doc explains its
process model, the major subsystems, and the rules that keep it secure and
stable. For the pet rendering specifics see [Pets](/pets); for the IPC wire
contract see [IPC and remote control](/ipc); for plugins see [Plugin platform](/plugins).

Source map: `apps/desktop/codemap.md` and `apps/desktop/src/codemap.md` are the
authoritative file-by-file maps. This doc is the narrative on top of them.

## Process model

Electron gives us a **main process** and multiple **renderer processes**. In
OpenPets:

- The **main process** (`src/main.ts` and the modules it orchestrates) holds all
  authority: state, lifecycle, tray, windows, IPC, leases, catalog/install,
  plugins, i18n.
- **Renderers** are sandboxed and powerless by default. Each gets a *narrow*
  preload bridge exposing only the APIs it needs:
  - The **Control Center** renderer (the React/Tailwind UI) via
    `control-center-preload.cjs`.
  - **Pet windows** (transparent, frameless, always-on-top) via `pet-preload.cjs`.
  - **Plugin JS hosts** and **plugin panels** via `plugin-sdk-preload.cjs`.

There is **no default main window**. The app is tray-first: tray actions open
the singleton Control Center routed to a specific page. Reloading the window (Cmd/Ctrl+R)
keeps the page, open pet or Studio project, and tab (`hooks/useReloadState.ts`). A single-instance lock
(`app.requestSingleInstanceLock()`) focuses the existing instance instead of
launching a second one.

## Startup sequence

`main.ts` runs a deterministic bootstrap (see `src/codemap.md` for the exact
order): install lifecycle handlers → initialize app state → initialize the
logger → register the configured Talk shortcut → create the tray → start the
`PetDisplayCoordinator` → start the local IPC server → start the persisted, opt-in remote-control service if enabled
→ initialize and start the plugin service (with the Electron JS host) → start
the optional Teams service and reconcile its Team Pack → start the bundled
Manager Check-ins service → construct the host Pet Assistant service → optionally
show the default pet. Shutdown stops the `PetDisplayCoordinator` before
unregistering the exact shortcut and stopping voice, then stops the bounded Pet
Assistant turns and Teams before plugin teardown,
remote-control listener, local IPC server, and pet windows.

Key files: `main.ts` (entry/bootstrap), `lifecycle.ts` (app events + cleanup),
`state.ts` (shell pause flag).

## Remote announcements & update notifications

Remote campaigns and update notifications are separate from the bundled
app-version changelog (`whats-new.ts`). See [Remote Announcements & Update
Notifications](/notifications) for the full contracts, targeting rules, and
preview switches.

- **Remote announcements (`announcements/v2.json`):** The Control Center
  requests `https://openpets.dev/announcements/v2.json` through the main
  process. The host validates bounded JSON content, evaluates schedule,
  version, platform, and locale overrides, and owns external link opening plus
  separate modal/banner dismissal state (`userData/announcements.json`).
  Campaigns support `modal`, `banner`, and `modal+banner` presentation,
  optional highlights, `image.fit` (`cover` or `contain`), and primary/secondary
  CTAs (allowlisted external URLs or in-app Control Center routes). The host
  selects the highest-priority visible campaign for each surface. Set
  `OPENPETS_ANNOUNCEMENTS_PREVIEW=1` (or a local JSON file path) in development
  to preview a campaign locally.
- **Update notifications:** The [unified update coordinator](/auto-updates)
  schedules app checks and refreshes stale status when Control Center opens.
  The app lane checks the release manifest for manual Stable offers and uses
  GitHub Releases as its fallback. Native installs use the updater's selected
  release and display rich manifest details when the versions match. Snooze and
  skip apply to the offered version and are stored in
  `userData/update-preferences.json`. Control Center shows available updates
  through the sidebar, a card in the window corner, and the update dialog.
- **Arbitration & safety:** Presentation is bundled native UI only (no remote
  HTML/JS). Network failures never block startup or Settings. Control Center
  enforces one shared auto-modal claim per open in the order
  **What's New > Update prompt > Announcement modal**. The modal decision
  waits for the opening update check while the rest of the window remains usable.
  Control Center hides both promotional cards while an update or campaign
  dialog is open.

Ownership: `announcements-contract.ts`, `announcements-core.ts`,
`announcements-service.ts`, `control-center-announcements-ipc.ts`,
`update-contract.ts`, `update-checker.ts`, `notification-feed.ts`, and `control-center-updates-ipc.ts`
in main; `renderer/src/announcements/` and `renderer/src/updates/` in Control
Center.

## Deep links (`openpets://`)

The app registers the `openpets` protocol. `lifecycle.ts` receives links from
macOS `open-url` and the second-instance argv; `main.ts` checks the cold-start
argv and holds links that arrive before startup completes. Three link shapes are
routed, each to its own owner:

- `openpets://teams/enroll?intent=...` → Teams service (below).
- `openpets://install?url=...&name=...` → `pet-install-link-handler.ts`, which
  always confirms with a native dialog before downloading and installs through
  the shared ZIP import path. See [Pets → From a website link](/pets#from-a-website-link).
- `openpets://studio-auth?code=...&nonce=...` → `studio-auth-link-protocol.ts`
  and `control-center-ipc.ts` (`handleStudioAuthDeepLink`), completing PKCE one-time-code
  Google sign-in for the Control Center Feed and storing the resulting Studio
  bearer token only in Electron `safeStorage`. See [Community Feed](/feed).
- `openpets://studio-billing?status=success&session_id=cs_...` (or `?status=cancelled`) →
  `studio-billing-link-protocol.ts` and `control-center-ipc.ts`
  (`handleStudioBillingDeepLink`), confirming Stripe Checkout sessions returned from
  `openpets.dev/studio/desktop-billing`, refreshing the contextual Studio credit balance,
  and focusing the `studio` Control Center route. See [Studio & Credits](/studio).

Anything else is ignored.

## Optional Teams desktop scope

Teams is an optional cloud lane. `openpets://teams/enroll?intent=...` is parsed
only by the main process; the singleton Control Center is focused and routed to
the Teams contract route. One stable installation ID and nonsecret enrollment
metadata are stored atomically in a dedicated state file. The device bearer
credential is stored only with Electron `safeStorage`. For enrollment, the
desktop generates an ephemeral proof, sends it with the intent ID, installation
ID, and display name, and uses that same proof for bounded completion retry as
part of the single Accept & Enroll action. The API returns the intent expiration
and the desktop retries lost completion responses with the same proof only until
that server-defined window ends. Neither the browser token nor the
proof is stored in desktop state or included in logs; the proof is cleared after
terminal completion/failure or app shutdown. The browser token authorizes
progress/status reads only; it cannot confirm or complete enrollment. The API
issues a deterministically derived 256-bit credential after the desktop
completion call. The Teams route keeps **Accept & Enroll** disabled until a
completed preview supplies the authoritative organization identity and future
expiry; when a deep link arrives while the Control Center is already running,
the main process reuses its route event to make the renderer refetch that
completed preview. Teams starts after the plugin service, polls with bounded
jitter, and stops before plugin shutdown. Snapshots expose separated Team
pets/plugins and status, never credentials, enrollment tokens, proofs, or full
server packs.

Until this computer joins a team or has an invitation waiting, the Teams route is
a pitch for people who could bring OpenPets to their workplace
(`renderer/src/teams/TeamsIntro.tsx`). The hero names everything a company gets
(breaks, check-ins, its own mascot, its own plugins) and a pet acts out one at a
time. A progress bar on that offer runs the show: when it is full the next one
starts, pointing at the offers pauses it, and picking one stops it. Below it are a check-in to try (sample data, nothing is sent) and **Request
access**. Its claims must match what Teams ships today. The dog is Biscuit, a
Motion pet made for workplaces; the page plays smaller copies of its clips from
`renderer/public/teams/`. Teams itself still delivers Classic pets only, so the
page must not promise Biscuit to companies. The request
form stays in the app: the main process checks it
(`teams/team-access-request-contract.ts`) and posts it to the endpoint the
website form uses, `https://openpets.dev/api/organization-requests`, marked
`source: "desktop"` so app requests can be told apart. Only the
outcome, team size and hosting choice are logged, never the email address or
company. **See the full tour** opens `https://openpets.dev/organizations`.
Invited people use one quiet row at the end of the page, and an invitation link
opens the join form directly.

Team synchronization, installation, and leave operations are serialized. Leaving
invalidates queued and in-flight Team work, so a late sync or install cannot
reapply organization state after departure. A Team Pack stays pending and is not
the current revision until its current artifact has received explicit first-install
permission approval in the Teams route. The approval view displays the artifact's
requested permissions and declared network hosts; organization configuration does
not bypass it, and approval is bound to the current artifact. Rejected staged or
activated Team installs roll back to the last approved state.

### Creators page

The Creators page (`renderer/src/creators/CreatorsPage.tsx`) is for people with an
audience or a character of their own: streamers, artists and brands. It opens from
Get pets, Community and Studio, has no sidebar item, and goes back to the page that
opened it. It says what OpenPets offers, what a good idea needs, and that every idea
is reviewed. It must not promise a pet to everyone who asks.

The form needs no account. It asks for the idea, a link to review (optional for
"Other") and an email address. The main process checks it
(`creators/creator-request-contract.ts`) and posts it to the endpoint the website's
creator form uses, `https://openpets.dev/api/creator-requests`, through the same
`shared/site-request.ts` as Teams access requests. Only the outcome and the kind of
person are logged. Keep the offer in step with the website's `/partners` pages.

### Help & support page

Help & support (`renderer/src/support/SupportPage.tsx`) is the private conversation
with the OpenPets team. It is the same conversation as the chat on the Studio
website, kept by the Studio server, so there is one inbox. It opens from the profile
menu, from "Need help?" on the Credits page, in the top-up dialog and on a Studio pet's page, from Feedback, and
from a new reply in Notifications. It has no sidebar item. Ideas and votes stay in
Feedback, which is public.

A message carries a last line in square brackets with the topic, the pet, where the
person came from, and the app and system version. The person sees that line before
sending, and it is added again only when it changes. `support/support-contract.ts`
owns the line and the message limits; keep nothing in it that the page does not show.
The main process never logs what people write.

`renderer/src/support/use-support.ts` checks for replies often while the page is open
and rarely otherwise. An unread reply puts a dot on the profile, a number on the menu
item, and a row at the top of Notifications until the conversation is opened. The
server also sends an email.

### Manager Check-ins

Manager Check-ins is a bundled desktop capability that shares Teams enrollment
and organization identity but does not use Team Pack configuration or transport.
The main-process `ManagerCheckInService` syncs the organization’s schedules and
the enrolled employee’s submitted history through the dedicated device API. Its
atomic local state lives at `userData/openpets-manager-check-in-state.json` and
is bounded to the newest 200 submissions and 512 KiB.

Managers create multiple named schedules in Teams. A schedule is independently
enabled and has its own prompt copy, feeling labels, start date, and structured
recurrence: every N days; every N weeks on selected weekdays; every N months on
selected dates or the last day; or selected months/dates within calendar
quarters. A numeric date that does not exist in a month is skipped. Scheduling
uses the enrolled desktop’s local calendar and is offered for the matching local
day only; it has no timed nudge, cron support, generic task surface, or
off-schedule submission.

The Control Center provides sync, a read-only personal history, and a
device-private pause. It is not a schedule editor or check-in submission
surface. A due schedule appears only on the default pet: one private Check-in
circle beside Chat/Talk, with a count for concurrent due schedules. It opens one
in-pet card at a time. The card uses that schedule’s prompt copy and the five
fixed feelings, accepts an optional 500-character note, shows the organization
disclosure, and requires an explicit Share action. Successful sharing advances
to the next local due schedule or clears the circle.

Closing the card, letting an offer disappear, pausing, or leaving a schedule
unanswered produces no server event. The local pause hides all scheduled pet
actions and is never synchronized to Teams. The service persists only the
minimal private queue lifecycle needed for scheduled offers and retries; the pet
projection exposes its current item and count, never a manager-visible pending
or activity signal.

Each submission is immutable, schedule/cycle-specific, and includes the prompt
snapshot that was shown. The API derives the canonical cycle ID from schedule
and local date, enforces one submission per employee/schedule/cycle, and keeps
client-generated-ID retries idempotent. A short-lived, device- and
payload-bound receipt permits an explicit submission retry immediately after
midnight without admitting a fresh late submission. The desktop and dashboard
never expose replies, skips, missing-response/activity tracking, pet-usage
telemetry, or anonymous mode.

## Linux display backend (Ozone/Wayland)

Electron 42 selects its Ozone platform before evaluating the application's
JavaScript entry point. A late `app.commandLine.appendSwitch("ozone-platform",
"x11")` in `main.ts` is therefore not sufficient to change the backend. Before
the bootstrap was added, GNOME Wayland testing showed that the app could log an
intended X11 backend while Electron created a native Wayland window; subsequent
X11 property operations failed against the invalid window handle.

Linux startup uses a package-entry bootstrap before the side-effectful `main.ts`.
On a normal launch without the canonical `--ozone-platform=x11` argument, it
starts a replacement process directly with Node's `child_process.spawn` and the
canonical argument, then imports `main.ts` only in that process. This avoids
Electron's relaunch API, which can lose the Linux setuid sandbox configuration.
The original process waits up to 15 seconds for a bounded IPC handoff: the child
reports readiness after importing `main.ts`, or reports startup failure. The
original exits successfully only after readiness and unsuccessfully if startup
fails or the handoff times out. Unpackaged launches—including development over
SSH—keep the replacement supervised, with signal and exit status propagated;
only packaged launches detach. A launch that already has the canonical argument
proceeds directly. Thus an unflagged launch normally has one short-lived initial
process followed by the corrected app process; this is expected, not a second
persistent app instance.

`OPENPETS_ALLOW_WAYLAND=1` opts out of the normal X11 relaunch and leaves the
system-selected backend (or a user-supplied Ozone argument) in effect. The
existing warning describes positioning, gravity, walkabout, and drag as
unsupported when native Wayland is active. The separate
`OPENPETS_NATIVE_WAYLAND=1` layer-shell path retains its dedicated backend
selection rather than using the normal X11 path. These native Wayland modes are
experimental; they do not provide the X11 window-property behavior below.

For packaged AppImage launches, the bootstrap spawns through the original
`APPIMAGE` executable path so the AppImage environment is retained. A mounted
AppImage passed startup and X11 skip-hint checks on KDE; this does not verify all
AppImage environments or other packaged Linux formats. The
effective backend used by pet interaction code is decided in
`wayland-backend.ts` and cached by `pet-window.ts` at window-creation time.

On X11/XWayland, pet windows remain focusable so chat and plugin inputs can
receive keyboard focus. For a pet show, the X11 state lifecycle subscribes to
structure notifications and prepares `_NET_WM_STATE` with taskbar and pager
exclusion atoms, plus the KDE switcher exclusion atom when the root
`_NET_SUPPORTED` advertises it. Once the window is mapped, it sends EWMH
add-state requests because Chromium may replace the pre-map property during
mapping, then watches property changes until all supported required atoms are
present. Re-showing a pet reapplies the hints. A show coordinator prevents stale
readiness completions from showing a carrier after a later hide.

The show gate waits for watcher setup, not for proof that the window manager's
UI reflects the hints. Logs report property verification and explicitly do not
claim compositor/task-switcher behavior or absence of a visible flash. X11
state handling applies to pet windows only, not Control Center windows. The
experimental native Wayland path is not covered by this behavior.

On an arm64 KDE/X11 VM, packaged testing confirmed exclusion from the taskbar
and switcher, real typing in chat, and restoration after window-manager close
followed by tray re-show. A mounted KDE AppImage also passed startup and skip-hint
checks. Packaged arm64 GNOME testing confirmed an XWayland window with a valid
XID and the standard skip atoms. GUI checks verified typed text in the pet chat
field; the native GNOME Alt+Tab switcher showed Files and Terminal but not the
pet. First-run/keyring dialogs were cleared manually before keyboard interaction.
Development `dev:control-center` startup over SSH
and coordinated stop were also verified on the GNOME VM. DEB, RPM, and tar.gz
launches, and x86_64 behavior, remain untested. These checks do not establish
that there is no visible flash or that every compositor presents the hints
identically. The pure startup selection policy is covered by
`apps/desktop/tests/startup-backend-policy.test.ts`.

On Windows, the shell silently strips `HWND_TOPMOST` from other windows when an
app enters fullscreen (browser video, games) and never restores it - and no
Electron event fires when it happens, so the `show`/`restore` re-assertions
never run and the pet stays buried until manually toggled. Pet windows
therefore re-assert always-on-top on a 1s interval while visible (the
shell's demotion sweep re-strips the flag every ~2-4s while a fullscreen app
is foreground, so the cadence bounds the buried time to under a second),
dropping
Electron's cached always-on-top flag first - Electron short-circuits
`setAlwaysOnTop(true)` when its cached state already matches, so without the
cache-bust the re-assert never reaches the OS
(`createBasePetWindow` in `pet-window.ts`); the call is a cheap no-op while the
flag is intact, so on Windows the pet stays above fullscreen content (only
macOS hides pets for fullscreen apps; see `pet-fullscreen-hiding.ts` below).

macOS also drops the cached flag before reapplying `"floating"` after the
initial `setVisibleOnAllWorkspaces(..., { skipTransformProcessType: true })`
configuration and on every visible re-assert. The initial workspace
configuration therefore runs before the native always-on-top application, so
macOS is not left behind normal application windows when Electron's cached
state already reports topmost (`pet-window.ts` and `pet-window-topmost.ts`).

Pets float above every normal window, Control Center included. Do not lower them
while an OpenPets window has focus: on macOS a pet that is lowered during an app
switch can land behind the apps the user just left and look like it vanished.

Separately, Chromium's native window occlusion tracker considers every window
on a display occluded while a fullscreen app is active there and stops
painting it - a transparent pet window goes blank even with its z-order
intact. `main.ts` disables `CalculateNativeWinOcclusion` on Windows so the
pet keeps rendering during fullscreen video and games.

### Float and pin pets on Hyprland

On the default X11/XWayland backend, Hyprland can give a pet its own tile.
Electron draws a transparent, frameless window, but Hyprland decides how to
place it and which decorations to add. You can change those settings without
switching to the experimental native Wayland backend.

Open your pet and Control Center, then run `hyprctl clients` to compare their
`class` and `initialTitle` fields. Both windows report the class
`open-pets-desktop`, so matching the class alone would also float and pin
Control Center. Pet windows start with the `BrowserWindow` title
`OpenPets — <displayName>` (for example, `OpenPets — Hoodie Cat` for the
bundled default pet) and map while their HTML loads asynchronously, so Hyprland
typically records `OpenPets — <displayName>` as `initialTitle`. Once HTML
loads, the page title changes to `OpenPets Pet` for Motion pets (including the
bundled `Hoodie Cat`) or `OpenPets Default Pet` for Classic spritesheet pets.
Control Center starts with `OpenPets — Control Center` before loading
`OpenPets Control Center`. Only use the rule below after verifying in
`hyprctl clients` that the matchers select your pet alone; if you use another
pet (or multiple pets) or your package reports a different class, substitute
those exact values (joining multiple titles with `|` and escaping any regex
metacharacters).

Hyprland 0.57 removed the old `hyprland.conf` format, so add this Lua rule to
`~/.config/hypr/hyprland.lua`:

```lua
hl.window_rule({
    name = "openpets-pet",
    match = {
        class = "^open-pets-desktop$",
        initial_title = "^(OpenPets — Hoodie Cat|OpenPets Pet|OpenPets Default Pet)$",
    },
    float = true,
    pin = true,
    border_size = 0,
    rounding = 0,
    no_blur = true,
    no_shadow = true,
})
```

Run `hyprctl reload`, then check `hyprctl configerrors` for errors. Quit
OpenPets from the tray and relaunch it. Hyprland applies floating and pinning
when the window first opens, so reloading alone won't move an existing pet.

To test the rule, switch workspaces. The pet should follow without taking a
tile or showing a border, rounded corners, blur or shadow. Control Center
should keep its usual placement. Click through a transparent area to the app
behind it, then click the pet itself. OpenPets controls transparency and the
input region, so the rule alone can't fix blocked clicks. To undo the change,
remove the rule, reload Hyprland and relaunch OpenPets.

## Subsystems

### Tray & windows

- `tray.ts` builds the tray icon (`assets.ts` loads the one-color
  `assets/trayTemplate.png` paw on macOS, which the system tints for the menu
  bar, and the full-color `assets/tray-icon.png` elsewhere, falling back to a
  generated icon if the asset is missing) and the context menu,
  including update status and route-targeted Control Center entries and a "open
  logs" action.
- `windows.ts` is the Control Center coordinator: it creates the hardened
  `BrowserWindow`, loads the Vite renderer (dev) or packaged `dist/renderer`
  (prod), targets a route, registers all renderer-facing IPC handlers, and defines the internal asset protocols.
  On macOS it also owns Dock visibility through the app's activation policy:
  OpenPets starts as an `accessory` app (no Dock icon), becomes `regular` (Dock
  and ⌘-Tab) while Control Center is open, and activates itself when Control
  Center is opened. It does not use `app.dock.hide()`/`show()`: those go through
  the asynchronous `TransformProcessType`, which left Control Center unable to
  take focus or update the cursor. Other windows that float on
  every Space (pets, plugin deliveries, the voice indicator) call
  `setVisibleOnAllWorkspaces` with `skipTransformProcessType: true`; without it
  Electron hides the Dock on every call and Control Center drops out of ⌘-Tab.
- `external-url-opener.ts` owns ordinary external browser launches across the
  desktop. Linux uses `xdg-open` with a copied environment that omits
  `GDK_BACKEND` and bounds the launcher to 10 seconds. A timeout force-terminates
  only the owned `xdg-open` process, not any browser descendants, and rejects
  without trying Electron's shell opener because the browser may already have
  opened the URL. Other `xdg-open` failures fall back to Electron's shell opener;
  other platforms use it directly. Callers retain their own URL validation and
  allowlists. macOS system-preference links are not browser URLs and remain on
  their existing platform-specific path.
- `display.ts` provides screen-geometry helpers for positioning pet windows,
  including the permissive `clampToNearestDisplayIfOffscreen` helper that allows
  pets to roam across display seams while only snapping when fully off-screen.

### Control Center (renderer)

The React/Tailwind UI under `src/renderer/`. The window frame
(`renderer/src/shell/AppShell.tsx`, styles in `shell/control-center.css`) is a
sidebar with **Companions** (the home page), **Community** (feed,
challenges, and Pet Vote, with a dot for a new vote or challenge), **Get pets**, **Plugins** and **Assistant**, then a
quieter group with **AI Setup**, **Agents** (coding-agent integrations),
**Teams**, **Feedback** and **Settings**. **Notifications** is a page too; its row sits
just above the account. Pet and plugin pages opened from
Community lead back to the same place in it. Every page is built from the shared page kit
(`renderer/src/shell/page-kit.tsx`): an illustrated `PageHeader` (title, one-line
purpose, actions, and a pixel-art scene from `renderer/public/illustrations/`),
`PageTabs`, `SettingsGroup`/`SettingRow` rows, and styled controls (`Switch`,
`Segmented`, `Select`) that replace native form controls. The illustrations are
decorative, share the openpets.dev pixel-art cast (corgi, robot cat, penguin),
and ship as transparent WebP cut-outs with hard alpha edges so they sit cleanly
on light and dark backgrounds. New strings are English-only keys under `cc.*` in
`src/i18n/locales/en.ts`; other locales fall back to English per key. It is a pure consumer of main-process
snapshots and actions exposed over the preload bridge - it holds no privileged
capability of its own. The Control Center renderer is the only management
frontend in scope for these docs; the companion renderer is documented above
and the `web/` marketing site is out of scope. See
`src/renderer/src/codemap.md` for component structure.

The interface is flat: no drop shadows, glows, halos or decorative gradients.
What a thing is shows in its fill and its line, so people can tell without
reading it:

- The page is tinted (`--cc-backdrop`). Cards are a white sheet with one thin
  line (`--cc-card`, `--cc-card-line`).
- Fields and dropdowns hold a value, so they are outlined (`--cc-field`,
  `--cc-field-line`).
- Buttons do something, so they are a solid fill without an outline
  (`--cc-control`, `--cc-control-hover`). On a tinted panel, such as the
  sidebar, the panel switches them to `--cc-control-on-tint` so they still stand
  out.
- Solid blue is kept for the main action and switched-on states. Focus and
  selection are a crisp blue line, never a soft ring. One base rule in
  `shell/control-center.css` gives every button and link that focus line.
- A dialog opens with focus on the control marked `data-initial-focus`, or on the
  dialog itself, never on its Close button (`components/ui/AccessibleDialog.tsx`).
- Menus and dialogs cover other content, so their line is firmer
  (`--cc-overlay-line`); dialogs also dim the page behind them.

The dark theme redefines the same tokens. The logo, pets, preview scenes and
illustrations are artwork and keep their own depth: a pet standing in a preview
scene has a contact shadow, a pet on a plain stage does not. The pet window's
chat boxes follow the same flat rules.

Speech bubbles and pinned panels are not flat: each style keeps its own character,
and Classic and Jelly are softly 3D. Their depth stays inside the shape (gradient,
top highlight, bottom shade). They never cast a blurred shadow or glow around
themselves, which would also be cut off at the edge of the pet window.

Waiting has one look, built from `renderer/src/components/ui/Loading.tsx`: paw
prints that light up one after another, as if a pet walks across the page.

- Lists and galleries show placeholders in the shape of what is coming, with a
  paw where each picture will be. Whole pages show a short paw
  trail in the middle of the window, and small boxes a smaller one.
- Placeholders fade in only after a short delay, so a fast load shows nothing
  extra. With reduced motion the paws stand still.
- A page never states something it does not know yet. "No pets", "0 messages" or
  a sign-in screen appears only once the answer is in; a failed load says so and
  offers Retry.
- What is on this computer never waits for the internet: My pets and installed
  pet pages draw from local files, and the online catalog adds to them when it
  arrives.
- A picture that is loading or missing keeps its place with a paw.

A one-time **What's new** dialog (`renderer/src/whats-new/WhatsNewDialog.tsx`)
opens over whichever route Control Center starts on when the running version has
unseen changelog entries. The changelog and selection rules live in
`src/whats-new.ts`; `control-center-whats-new-ipc.ts` serves the pending entries,
records dismissal, and opens only links declared in the changelog. See
[Release guide](/release#whats-new-dialog) for adding an entry and the
`OPENPETS_WHATS_NEW_PREVIEW=1` preview switch.

The **Teams** route presents organization membership, applied/pending revisions,
sync timestamps, and separated lists of organization-managed team pets and team
plugins while preserving personal content in an isolated lane. It supports
pending deep-link enrollment with display-name input, explicit synchronization,
explicit leave with destructive-action confirmation, and clear presentation of
permission-block or synchronization failure states. Team-owned first installs
require an explicit approval here, not in Marketplace: the approval shows all
requested permissions and network hosts and is bound to the current artifact, so
organization membership or policy cannot silently approve it. Team Packs remain
pending/not current until that approval succeeds.

Provider-profile bridge operations are exposed by
`control-center-preload.cjs` without a generic renderer-side settings store:
list profiles, the canonical adapter/preset catalog, role status, and derived
realtime status; atomically save a typed profile, credential, and selected roles;
create/update/delete a profile; select a profile independently for each role;
 update platform gates; set/check/delete a profile credential; and test an
  unsaved profile draft. The Hearing role supports both generic
  OpenAI-compatible transcription and the native ElevenLabs Scribe STT preset;
  the latter sends bounded multipart audio to ElevenLabs with `model_id` and
  `xi-api-key` authentication. A setup test resolves its inline credential only for
 that one request: it never writes the profile, role selection, headers, or
 credential. Text sends a tiny completion, TTS returns a short configured-voice
  preview through the trusted host player, STT uses a host-owned bounded transcription
  session on the shared microphone arbiter (ownership is reserved before
  device enumeration, and renderer loss/modal close/replacement/shutdown
  cancel every in-flight setup request and recording; the renderer never owns
  `getUserMedia` or `MediaRecorder`), Realtime creates a minimal session
  configuration, and system TTS uses the selected local speech-synthesis voice.
  Network speech previews and Talk/realtime remote audio use the persistent
  trusted voice-media player with a serialized per-operation ownership claim and
   output snapshot. Initialization cancellation cannot start late audio. Output
   capability is reported only after a bounded probe of
   `HTMLAudioElement.setSinkId` in the trusted player document, with explicit
   unavailable/unsupported states. Unsupported
   or rejected sink routing is reported as OS-default fallback; System TTS stays
   on `speechSynthesis` and does not claim speaker routing. Control Center
   Settings → Voice devices exposes a cohesive routing section allowing
   the user to inspect discovered inputs/outputs, select preferred devices with
   truthful disconnected fallbacks, and refresh hardware lists; microphone changes apply
   to the next turn without mutating in-progress audio. Responses contain only credential
   presence and header names, never secret references or header values.
   Ending one Talk session disposes only that session's playback owner and stops
   its request; it does not shut down the shared media player. Permanent shared
   player shutdown is reserved for application voice shutdown, so later Talk,
   preview, and plugin-generated speech remain usable.
   Host output waiting behind a preempted voice can be cancelled immediately,
   while the shared output owner retains the predecessor's drain barrier until
   its renderer actually settles. Plugin speech remains busy and later host
   speech waits behind that barrier even if intermediate requests are cancelled.

#### Messages, notices and failed loads

A message never pushes a page around. What it says decides where it goes:

- **The outcome of an action** is a toast in the bottom-right corner
  (`shell/toasts.ts`, drawn by `shell/CornerDock.tsx`), above the update or
  announcement card. A success goes away by itself; errors and news stay until
  the user closes them, the cause clears, or their page goes away. Controls that
  already show their new value, such as switches and pickers, save silently.
- **A condition that lasts**, such as an expired invitation or a plugin that
  failed to reload, is a `PageNotice` in the page, with its one action beside it.
- **Content that could not load at all** is replaced by `LoadFailed`, which offers
  to try again. When older content is still on screen, it stays and the failure
  is a toast.
- **An error inside a dialog** is a `PageNotice` right above the buttons, because
  the dialog covers the corner.

The Control Center preload removes Electron's channel prefix from rejected calls,
so an error's message can be shown as it is.

#### Local app launchers

Settings → General can add, rename, reorder, replace, and remove local
applications shown in the **App launcher** context-menu submenu on persistent
companions.
Each launch requires a local menu click. The main process opens the native file
picker and stores the selected target in `userData/openpets-app-launchers.json`;
the Control Center receives only an opaque ID, display name, availability state,
and optional OS-provided icon. Target paths are not sent to the renderer or
included in app-launcher logs.

The first version accepts Windows `.exe` files, macOS `.app` bundles, and
executable Linux regular files (including ELF binaries and `#!` wrapper
scripts). Linux `.desktop` entries are not accepted. Launching uses the selected
target directly with no shell, command
arguments, environment overrides, or agent/plugin/MCP/remote-control route.
When a saved target is missing or no longer valid, it is disabled in the pet
menu and Settings offers a new file-picker selection without displaying the
stored path.

### Pet Assistant In-Pet Attached Chat & Compact Composer

The default pet carrier contains an in-place compact text composer and an attached expandable
in-pet chat panel managed by `default-pet-chat.ts` and `pet-preload.cjs`. In its default collapsed
state (200×200), the carrier displays speech bubbles. Chat and Talk quick action buttons are opt-in
in Settings; once enabled, tapping Chat or the launcher switches the compact frame into an in-place
text composer (input/textarea, Send, cancel, busy state) without resizing the window or opening full
history. Submitting a turn hands off response rendering directly to the pet speech bubble.

When full history is explicitly opened via the transcript affordance, the carrier window expands to
420×640 using bijective coordinate transforms from `default-pet-chat-geometry.ts` that
preserve the pet's on-screen anchor point. The attached chat panel rests right above the
pet's head (see [Position](#speech-bubble-look-size-and-duration)), growing upward from 220px to 500px as content
changes while the pet remains stationary at the bottom. It gets shorter when a large pet
leaves less room, so its header never leaves the window. Non-pinned floating speech bubbles and quick
launcher buttons are suppressed while full chat is open; pinned HUD bubbles remain visible and
lift both chat surfaces with the pet, regardless of HUD scale.

Assistant turn feedback routes operational context (header state, tool cards, turn status) inside
the expanded chat. Duplicate speech bubbles are suppressed while chat is open, while pet reaction
and activity animations (`thinking`, `working`, `error`) continue to play on the sprite.
Closing the chat never replays closed conversation turns; normal ambient speech bubbles resume
cleanly for subsequent turns. Draft text is preserved across open/close lifecycles, whether
triggered by Escape, the close button, launcher toggles, or carrier collapse.

On Linux, `pet-window-shape.ts` computes exact input masks (`setShape`) for collapsed,
compact-composer, and expanded carrier states, keeping mouse passthrough correct across
states. The rects handed to `setShape()` are DIP (logical) pixels, which Electron scales to
physical pixels internally; they must not be pre-multiplied by the display scaleFactor,
which double-scales the mask and clipped the pet's top at fractional scales (#238).
The mask also clips drawing, so the pet document reports where its signs draw
(`openpets:pet-sign-area`) and where its speech bubble or chat rests
(`openpets:pet-overlay-bottom`), and the mask includes both while they show.
Focus semantics are handled separately by `shouldPetWindowBeFocusable()` in
`wayland-backend.ts`: X11/XWayland pet windows (the default under the forced
`--ozone-platform=x11`, see above) are always created focusable, because some X11 window
managers — KWin included, see #227 — never honor a later `setFocusable(true)` on a window
that started `focusable: false`; native Wayland compositors keep the passive pet
non-focusable until it hosts keyboard-interactive bubble controls (inputs,
selects, or action buttons), since treating an idle overlay as a normal
focusable toplevel there causes tiling/activation issues (e.g. on Niri). For
expanded chat, the mask aligns with the bottom-anchored panel bounds, tracking dynamic
panel height reported from the renderer via `ResizeObserver`. Compact open/close is owned
by the main process alongside expansion: opening widens the input shape to include the
composer rectangle and (on native Wayland only) makes the carrier focusable; closing
restores the passive pet shape and, on native Wayland, the passive focus policy. The
compact composer is anchored above the pet with a 12px visual gap
below its 6px tail. It has one shared maximum geometry contract: its
multiline textarea is capped at 68px and error feedback at 34px, producing a
152px maximum envelope used by both CSS and the Linux mask.

The in-pet chat interface exposes the current conversation snapshot, typed turn
actions, tool invocation cards, prompt suggestions, and Talk actions/events. The
renderer consumes the authoritative Talk snapshot (`status`, `activity`, and
`muted`) and snapshot events only; it does not maintain a parallel voice state.
Initial and streamed conversation/Talk snapshots are applied by sequence/revision
ordering so a late initial IPC response cannot replace newer streamed state.
Archive list/delete/clear operations remain host-owned Control Center IPC for Settings presentation
and are never exposed to the pet carrier. The local-only atomic archive at
`userData/openpets-conversation-history.json` remains the persistence/context seam.
Normalized voice transcript events remain an
integration seam for #147: their adapter must provide a process-lifetime
monotonic sequence within the voice source; voice ordering is deliberately
independent from the canonical assistant event sequence.
The provider UI is role-first: each of Text, STT, and TTS has its own selected
profile and readiness state, while Realtime is shown as a derived status from
the selected text profile. The guided modal renders adapter-specific controls,
including separate normal-text/realtime models for OpenAI Realtime and a
persistent voice control for network TTS. Credential changes use dedicated
host actions; opaque secret references are host-managed and are not editable in
Control Center. Existing static headers are redacted to names in snapshots and
edited through host-applied `add`/`replace`/`delete` operations, so their values
never need to cross into the renderer. The host commits profile, credential,
and role changes atomically.

A known service needs only its key: the modal shows the key and the model, and
folds name, adapter, address, auth and headers under "Connection details". A
custom endpoint shows its address up front instead. "Get a key" opens the page
the bundled preset names (`apiKeyUrl` in `provider-contract.ts`); the renderer
sends only the preset id, because Control Center blocks new windows. Whether a
key is required is decided once, by `profileCredentialPolicy`: an
OpenAI-compatible profile is keyless by default, but one that points at a
bundled cloud service without a key is `missing-secret`, not `ready`.

With nothing connected, both the Chat & voice and Models & voices tabs lead with
four services to pick from. When the first model works, the page returns to
Chat & voice and, if there is neither a chat button nor a chat shortcut, turns
the chat button on, since the pet has no other way into chat.

The MiniMax preset starts new profiles with `MiniMax-M3.1-Flash`;
`MiniMax-M4`, `MiniMax-M4-Highspeed`, and `MiniMax-M3` can be entered in the
editable model field. Existing saved model selections are not rewritten. The
preset uses the OpenAI-compatible base URL `https://api.minimax.io/v1`; use
`https://api-us.minimax.io/v1` for U.S. hosting (`MiniMax-M4` /
`MiniMax-M4-Highspeed`) or `https://api.minimaxi.com/v1` for China. An Anthropic
text profile can instead use `https://api.minimax.io/anthropic` or
`https://api.minimaxi.com/anthropic`. The host leaves thinking and effort at the
API defaults: Flash and M4 use adaptive thinking; M3 defaults to adaptive on
OpenAI and disabled on Anthropic. Reasoning blocks are not displayed as
assistant text or archived, while `TextModelClient` keeps bounded in-memory
`reasoning_content` for official MiniMax OpenAI-compatible tool-call messages so
multi-turn tool continuations preserve the reasoning chain.

Talk controls are exposed through narrow preload methods (`getVoiceAssistantSnapshot`,
`startVoiceAssistant`, `retryVoiceAssistant`, `muteVoiceAssistant`, `unmuteVoiceAssistant`,
`interruptVoiceAssistant`, `endVoiceAssistant`, and `onVoiceAssistantEvent`).
The stable generic and Realtime voice-session type contracts are owned by
`src/voice-assistant-session-contract.ts`; `src/voice-assistant-session.ts`
retains the mutable generic session stages and lifecycle implementation.
The shortcut accelerator is persisted in Settings and its runtime status and
reason are part of the authoritative Talk snapshot/event contract. Runtime
status is `registered`, `conflict`, `unavailable`, or `invalid`; registration and
unregistration failures are never presented as active, and a failed unregister
retains ownership so a replacement cannot create an untracked shortcut. The
default is the canonical `CommandOrControl+Shift+Space`. Replacing a preference
unregisters the exact previous accelerator before attempting the new one. Pet,
Pet, tray, and shortcut entry points all use one host-owned toggle (start when
inactive, submit the active generic recording when one is available, and become
an idempotent no-op once processing has begun). Ending is explicit through the
End Talk control or terminal one-shot completion; the native Realtime lane
likewise never ends from its primary toggle while active. A second, independent
global shortcut
(`chat-shortcut.ts`, preference `chatShortcut`, disabled by default via an
empty accelerator) toggles the compact pet chat composer using the same
manager/rollback semantics. Both shortcuts, plus the on-pet chat and talk
buttons (visibility, corner, and size — `showChatButton`, `showTalkButton`,
`petButtonsPosition`, `petButtonsSize`), are configured on the Assistant page's
Chat & voice tab, beside the primary pet wearing those buttons. Chat and Talk
button visibility defaults to off for new or unconfigured preferences. The talk button uses the same host-owned voice toggle; the
buttons hide during transient bubbles but stay visible alongside pinned plugin
HUDs. The contract reports only host-observed session
state, not fabricated microphone device metadata. Ending voice releases
voice-only state while preserving the shared assistant conversation.
Snapshots may include the optional `canSubmitRecording` capability flag for
the separate Talk UI lane; native Realtime leaves it unavailable.
The generic recording submit atomically clears `canSubmitRecording` and moves the
canonical snapshot out of `listening` before capture `stop()` settles. While STT,
the assistant, synthesis, or playback owns that one turn, primary Talk clicks do
not cancel, end, or start another turn. The collapsed response bubble is applied
once the final assistant transcript is available, before TTS starts or while it
plays; playback settlement only performs terminal cleanup/status handling. Late
activity snapshots cannot overwrite the settled result. The tray subscribes to
the same authoritative Talk snapshots so its Talk/End Talk label follows session
transitions without duplicating lifecycle state.
Typed chat and Talk share one host-owned modality lease for the current
conversation. A competing turn is rejected before capture or model work with
an actionable busy error; leases release on terminal settlement, end, or
shutdown. Terminal feedback is the only failure/missing-information trigger;
the latter is shown only when the structured capability boundary explicitly
declares `missingInformation: true`, including a missing required field at the
host-owned capability input validator.

### Pet windows

Pet rendering and lifecycle setup live in `pet-window.ts` plus the companion
carrier facade (`companion-carriers.ts`), agent controller
(`agent-pet-controller.ts`), and the motion/mapping
helpers. `pet-display-coordinator.ts` owns display/power listener lifecycle and
cross-controller topology/recovery fanout. `pet-window-interaction.ts` owns the per-window mouse/drag and renderer
IPC lifecycle, recovery/watchdog, and speech-completion bridge. This is covered
in depth in [Pets](/pets).

Persistent primary and secondary companions use the same pet document with an
explicit artwork identity. Each live persistent window owns its own carrier
surface and session geometry; changing one surface does not resize another.
Each carrier owns a distinct reloadable document file, even when two companions
use the same presentation role. Missing persistent artwork is not silently
substituted with another companion's artwork.
The selected carrier alone receives assistant conversation and Talk subscriptions
and may invoke their IPC. Selection transitions block those requests. Plugin
session admission captures its carrier and does not focus it.
`companion-carrier-pool.ts` owns UUID-keyed carrier
instances through `companion-carriers.ts`; `companion-carriers.ts` is the unified
persistent carrier facade (replacing the old default/pinned controller
wrappers). Primary changes select an existing carrier rather than
promoting artwork into another window. Plugins resolve assigned presentation
targets with primary fallback; integrations borrow existing carriers without
owning or destroying those companions.

The built-in Motion Hoodie Cat is installed from `assets/built-in-pet/` by
`built-in-pet-installation.ts` after installation recovery and before carriers
start, whenever the installed copy is missing or its manifest differs from the
bundle. A cat the user removed gets its files renewed too, but is not added back.
The existing installation transaction owns its files. New profiles show
it as the primary pet. On import, v4's Classic built-in id `builtin` is migrated
in app-state to the Motion built-in: the companion keeps its id, name,
personality and position.

Per-companion `roamingEnabled` controls builtin wandering, not whether plugins
are permitted to move a pet. `pet-motion-engine.ts` owns autonomous movement and
native play reservations. It preserves the intended logical carrier size from
the surface geometry owner instead of repeatedly round-tripping native bounds.
Direct user dragging and pet-fling physics retain their existing higher-priority
drivers.

`window-tracker.ts` observes foreground bounds on its existing polling cadence
without requesting macOS permissions. It reports clear, fullscreen or unknown;
failed, stale and unsupported observations remain unknown. A window covering a
whole display is fullscreen. On macOS a fullscreen app on a notched MacBook (or
with the menu bar kept in full screen) sits below the menu bar, so its bounds
match a maximized window. Only for such a window does the tracker read where
macOS draws the desktop (`macos-desktop-windows.ts`: Finder's desktop-icon
windows from the CoreGraphics window list, via `osascript`, with no permission
prompt): an ordinary Space draws the desktop on every display, a fullscreen
Space draws none on its own. The answer is reused while the same window keeps
the same bounds, for at most three seconds. A Space change can preserve the
window's ID and frame. Automatic movement pauses for fullscreen and unknown status.
Explicit interaction remains available when status is unknown; confirmed
fullscreen blocks or cancels fetch. This does not change saved visibility or
bring a pet to the foreground.

`pet-fullscreen-hiding.ts` keeps pets off fullscreen apps (presentations,
video, games) on macOS. While the tracker reports fullscreen, every pet window
is made fully transparent and click-through. An unknown observation keeps the
current state so a pet never flashes over the content, but pets come back
after 3 seconds of unknown (for example a slideshow closed with Cmd-W, leaving
its app in front with no window). Pets return with their normal pointer
handling once the tracker reports clear. The windows stay shown, so hide/show,
agent activity and plugin bubbles cannot bring a pet back mid-presentation.
macOS keeps an accessory app's all-Spaces windows on fullscreen Spaces
regardless of `visibleOnFullScreen`, which is why this is done in-app. Separate
overlay windows (plugin deliveries and toasts, the voice privacy indicator) are
not hidden. Windows is left out because its desktop and maximized windows
classify as covering the display, and Electron cannot change window opacity on
Linux.

#### Builtin fetch

`pet-fetch.ts` admits one captured companion game at a time. Its session owns the
ball, input clock and round lifecycle; pet movement goes through the motion owner
and artwork through `pet-fetch-playback.ts` and the existing body arbiter.
Playback preparation requires the session's abort signal. Each acquisition owns
its own window blocking lease, so cancelling old preparation cannot unblock a
successor. Unexpected termination of the current chase/carry loop ends the game;
intentional stage replacement retires the old generation first.
Pickup and release await actual renderer receipts. The separate, inactive ball
window has a sender-bound preload and a disposable document, not a full-desktop
input overlay.

The game captures the committed outfit and its measured, flipped body geometry,
the origin display and effective movement bounds. It verifies arrival before
pickup instead of collecting a ball the pet could not reach. Appearance or layout
replacement, hiding/removal, direct manipulation, renderer loss, fullscreen and
system suspend or shutdown cancel owned resources without cancelling a newer game.
Suspension includes ready and in-flight ball phases, not only active pet movement.
The host ball stays hidden while authored pickup/carry/release artwork contains it.

See [Motion pets](/motion-pets) for creator declarations and
[Testing and validation](/testing-and-validation#v5-play-acceptance) for the
runtime and packaged-app acceptance path. Implementation alone is not native
platform or release acceptance.

Closing the default pet through the window manager temporarily hides its existing
window: it saves the current position and runs normal hide cleanup, but does not
change the persisted open-on-launch preference. The explicit context-menu Hide
action retains its persisted preference behavior. A canceled close is not a
destruction boundary, so interaction and gaze state remain installed for a later
show; app shutdown destroys the window directly rather than routing through the
canceled close request.

#### Native Pet Activities

Activities are package artwork, not plugins or replacement reaction rows.
`pet-activities.ts` owns native window registrations and the main-process
scheduler; the Electron-free `pet-activity-service.ts` owns one playback per pet,
per-pet cooldown/history, and injectable clock/random selection. Default, pinned,
and agent carriers participate; LAN visitors and plugin-owned carriers do not.

Pets play all their declared tricks automatically until the user changes a
toggle; from then on the per-pet `enabledPetActivityIds` app-state preference is
authoritative, including an empty list. The global `petLiveliness` preference
(**Liveliness**: calm, normal, lively) sets how much quiet time passes between
tricks and between quiet variations, and how long one trick rests before it may
repeat; see [Idle Pacing](./pet-animations.md#idle-pacing). Alternatives prevent
immediate repeats, while a sole enabled activity may repeat after its cooldown.
Missed opportunities are never queued. Manual playback ignores these timing and
opt-in gates, but still requires an existing, visible, idle carrier with artwork
for its **actually rendered outfit**. It never spawns a pet or changes clothes;
base-atlas fallback carries its actual outfit identity into eligibility. Automatic
selection filters exact outfit matches before choosing, while preferences and
cooldowns remain attached to the logical activity across outfits.

Raw agent display/status, any movement (including vertical and sub-three-pixel
movement), dragging, clicking/context menus, plugin takeover, attached chat,
voice/reactions, hide/pause, renderer reload/replacement, appearance changes, removal,
sleep, and shutdown interrupt playback and pause the wait for the next trick,
which continues once the pet is quiet again. While a trick plays, the service
reports it through `onPlayingChanged` and the motion engine holds Wander around.
The dedicated preload player uses 192×208 frames with normal pet scale, shell flip,
and bottom baseline; alpha hit-testing samples the displayed strip. Generations
guard asset reads, image loads, cancellation, completion, and a bounded fallback
deadline. Native cleanup never clears a plugin override. An unreadable optional
activity representation is disabled for that outfit, without marking the pet broken
or disabling other outfits. Reimport
refreshes all carriers of the same pet and restores validation of its assets.
Noninteractive HUD body refreshes preserve the idle opportunity and any active
clip; stage replacement reparents the native strip without restarting its clock.
Window scale overrides survive renderer reload just as the base sprite's replayed
override does. Enable/disable mutations prune saved ids no longer present in the
current package, so replacing content cannot crowd out a newly installed activity.

The existing `openPets` Control Center bridge exposes `getPetActivities`,
`setPetActivityEnabled`, and `playPetActivity`; each returns the clone-safe
`PetActivitiesSnapshot` from `pet-activities-types.ts`, including saved enablement,
current rendered outfit, matching artwork and timing, current playback, and
unavailability reasons. With no carrier, the same atlas fallback decision projects
the selected installed outfit without opening a window. Automatic preferences remain
configurable even when no matching artwork or carrier is available. Validated previews use
`openpets-installed://activity/{petId}/{activityId}/{outfitId}`; no new URL scheme or plugin
authority is introduced.

### Local IPC server

`local-ipc.ts` runs a `net.Server` over a Unix socket / Windows named pipe /
TCP, routes a versioned JSON protocol, and writes a discovery file so clients
can find it. The lease manager (`lease-manager.ts`) sits behind it. Full
contract in [IPC and remote control](/ipc).

When the Claude Code integration's **Interactive permission prompts** option is
enabled, `claude.permissionRequest` routes an explicit tool permission or
supported single-select question to the targeted pet's bubble arbiter. Prompts
are urgent and expire after 40 seconds; only an explicit action or submitted
answer is returned to the synchronous Claude hook. Dismissal, timeout, missing
pet, and unsupported question shapes return no decision so Claude Code keeps its
native prompt. The option is off by default and does not send raw shell commands
or proposed file contents to the desktop. Both permission and question prompts
keep their complete text available in a scrollable bubble. While the bubble has
controls, its standard pet window can receive keyboard focus on native Wayland;
the passive focus policy returns when the prompt closes. The experimental
layer-shell backend remains non-focusable by design.

#### Speech bubble look, size and duration

Bubble settings live in Control Center → Settings → Pets on desktop.

**Look.** A look is a style, an accent color and a font (`state/bubble-look-core.ts`):

| Part | Values |
| --- | --- |
| Style | Classic (default), Comic, Paper, Jelly, Terminal |
| Accent | The style's own color (default), or one of the seven accent names plugins use |
| Font | The style's font (default) or Plain, the app's regular font |

`bubbleStyle`, `bubbleAccent` and `bubbleFont` hold the default look for every
pet. A companion can carry its own `bubbleLook`, set on the pet page's Behavior
tab; it replaces the default look as a whole, and `null` removes it. A first partial
change (such as only the font) starts from the look the pet is showing.
`getBubbleLookForPet` resolves the two. A plugin bubble that sets its own accent
keeps it. The look applies to speech, plugin bubbles and pinned plugin HUDs, so
it stays editable while speech bubbles are off.

`assets/pet-bubble.css` owns the appearance. Structure rules read `--b-*`
variables, and each style is one block of variables plus its tail, selected by
`data-bubble-style` and `data-bubble-font` on the bubble. Placement in the pet
window stays in `assets/pet-window.css`. The Control Center imports the same
stylesheet for its previews, so a preview is the real bubble. To add a style, add
its name to `bubbleStyleOptions`, one block to the stylesheet, and its label.

Two things never follow the look, so they stay recognizable: status icon colors,
and requests that need an answer (`.is-reviewable`, such as permission prompts).
Those keep the plain font for the request and fixed Allow and Deny colors.

**Position.** There is no position setting: the bubble rests right above the head
the pet is showing. Artwork frames have a different amount of empty space above
every pet and pose, so the frame height alone would leave the bubble floating.
`preload/pet/pet-overlay-placement.ts` finds the head in the current frame while a
bubble shows and sets `--pet-overlay-line`; until the artwork can be read, the
position from `pet-window-styles.ts` applies. A jumping head pushes the bubble up
at once, and the bubble comes back down about a second after the pet settles, so
breathing never moves it (`pet-head-line.ts`). Near the top of the pet window a
tall bubble may cover the ears, never the face.

The compact composer, the chat panel and the check-in card rest on the same line,
but hold still while the pet jumps, because people type in them. They only move
once the pet has lain down or got up.

The fonts are bundled in `assets/fonts` with their licenses and declared in
`assets/pet-bubble-fonts.css`. Characters a font lacks fall back to another
bundled font or the system font. Nothing is downloaded at runtime.

**Theme.** `bubbleTheme` (Light, Dark, System default; default Light) sets the
bubble's `color-scheme`, which picks one side of each `light-dark()` pair. System
default follows the desktop's dark mode live; the Control Center's own appearance
setting does not affect it.

**Text size.** `bubbleTextScale` (Small 0.9, Normal 1, Large 1.15, Extra large
1.3) changes text only. The bubble gets wider and taller to hold larger text. Long
messages keep the chosen size; once the bubble reaches its height limit, or the
top of the window, the text scrolls. The pinned HUD ignores this and uses
`hudScale`.

**Bubble size.** `bubbleScale` (Small 0.85, Normal 1, Large 1.2, Huge 1.4) scales
the whole transient bubble from its arrow tip. `getEffectiveBubbleScale` in
`pet-window-shape.ts` caps growth so the largest bubble still fits above the pet
(never below 1). The height limits come from `getBubbleMaxHeight` in the same
file and drive both the CSS and the Linux input shape. Bubbles with a media
preview have a taller limit, so they get a tighter cap.

**Entrance.** A bubble or pinned HUD animates in once, when it first appears.
Later content updates (a timer tick, new system readings) keep the same bubble
token, so `pet-content-stage.ts` marks the bubble as continued and it stays steady.

**Duration.** `bubbleDurationScale` (Short 0.6, Normal 1, Long 1.75, Very long
2.5) multiplies the reading time computed by `getTransientDisplayDurationMs` in
the pure `pet-transient-duration.ts`. Explicit caller and media durations are
unchanged, and plugin bubble slots keep their own TTLs.

`speechBubblesEnabled` (default true) hides built-in floating speech, reaction,
status, paused and media bubbles when false. Plugin bubbles and pinned plugin
HUDs remain visible.

Changing a global setting re-renders every pet window, including plugin-spawned
pets and LAN visitors. Changing one pet's look re-renders that pet only, through
`applyCompanionPatch`.

A **Show Test Message** button below these settings makes the default pet say a
sample message through `applyExternalPetSay`. It is disabled while speech bubbles
are off. It also does nothing while the pet is paused, visiting another LAN host,
or showing a plugin bubble in the transient slot, and the Control Center says so.
If the default pet is hidden, the button shows it again, like any other external
`say`; the open-on-launch preference is not changed.

### Remote control service

`remote-control-service.ts` is deliberately not a mode of `local-ipc.ts`. It is
disabled unless a local caller explicitly configures a concrete private,
loopback, link-local, or CGNAT-range IPv4 address and port. Wildcards, public
addresses, hostnames, IPv6, non-canonical IPv4 text, and port zero are rejected.
Its own versioned protocol has a 4 KiB payload cap, bounded socket lifetime,
concurrent-socket cap, and per-remote-address rate limit. The absolute deadline
remains through response shutdown so half-open peers are reclaimed without
truncating a complete response.

Pairing creates a named client and a high-entropy token. The plaintext token is
returned only by the local pairing/rotation API; persistence stores only its
SHA-256 verifier plus client metadata and activity timestamps. The main-process
IPC interface (`openpets:remote-*`) supports Control Center management: configuration,
pairing, listing, rotation, and revocation. Control Center (Agents → Connections)
provides a dedicated UI with listener configuration, explicit IPv4 bind validation,
a prominent unencrypted TCP transport warning with explicit confirmation when
enabling or saving a non-loopback LAN bind address (loopback `127.0.0.1` skips
the modal), paired client listing with scope badges, pairing with `say` unchecked by default,
a one-time token handoff panel with environment/CLI setup guidance (`OPENPETS_REMOTE_ENDPOINT="tcp://<address>:<port>"` derived from active listener state), and confirmation
modals for token rotation and client revocation.

Remote requests can only read a sanitized status snapshot, react to the default pet,
or say a short validated message with the `say` scope. Leases, installation, discovery,
files, media, paths, prompts, tool output, and arbitrary pet targets are not part of the
remote capability. Explanatory copy in Control Center highlights these default-pet-only
and no-files/media constraints. LAN ownership is initialized before the remote service
singleton and Control Center handlers; the persisted listener starts only after the normal
UI/local-IPC startup steps. While LAN ownership is unknown or belongs to another host,
remote reactions and speech return `shown: false` instead of waking or forwarding the
local default pet. With LAN mode off, local default-pet behavior is unchanged.

**Pet fallback notification:** when an agent requests a specific pet via
`--pet <id>` and that pet is not installed (or is invalid/broken), the lease
manager silently falls back to the default pet and window confinement does not
activate. `pet-fallback-notify.ts` detects this condition and fires a native
macOS notification (once per unique pet ID) so the user knows why confinement
is inactive. The notification includes the command to use once the pet is
installed.

An explicit lease uses the pet package ID for terminal tracking. Its borrowed
companion still moves under its own UUID, with terminal bounds applied to
automatic movement, gravity, and fetch.

### App state

`app-state.ts` persists a versioned JSON document under
`userData/domain-v5/openpets-state.json` using atomic temp-write + rename.
`v5-domain.ts` validates and stages the one-time V1 import while holding the
startup installation lock. The source remains untouched; normal v5 startup never
merges or falls back to V1. Invalid source or committed state stops startup with
an actionable error. An invalid optional conversation archive stays in the v4
profile for recovery while the v5 profile opens with empty history. State
updates that exceed the startup read limit fail before replacing the saved file.

The V5 state owns installed pets and opaque companion identities, with one
companion per installed pet. Each companion owns its name, visibility, position,
roaming preference, preview scene, personality, and remembered positions per
monitor. The v4 monitor history follows the imported primary companion. Each companion restores
its own position when a monitor reconnects, even after primary selection changes.
Primary is a selection, not a distinct
persistent identity class. Internal default/pinned preferences are derived
projections, not separately persisted truths. `companion-runtime.ts` reconciles
canonical visibility and primary selection through the existing carrier
adapters, including built-in secondary companions, and stops its subscription
before window teardown. Unchanged artifact, plugin, provider and credential stores
retain their existing sole locations and owners.

Persisted validation checks structure, not current resource availability.
Unavailable configured commands remain saved. Installed-pet diagnostics and
primary fallback are refreshed explicitly only after installation journals have
recovered. New command settings still receive live executable validation.

Both companion selection and catalog “set default” commands use one
`primary-companion-selection.ts` transaction queue. Preparation, canonical
commit and failure recovery are serialized together; recovery follows the
current canonical primary instead of a stale pre-wait identity.

The document also holds preserved Classic reaction bindings, onboarding
state, locale preference, the pet pool preference (ordered pet list +
`petPoolEnabled` toggle), and display-roaming preferences (`petConfinementEnabled`,
`petCrossDisplayEnabled`), speech bubble `bubbleStyle` / `bubbleAccent` / `bubbleFont` / `bubbleTextScale` / `bubbleScale` / `bubbleDurationScale` / `bubbleTheme`, plus the global `waitingAnimationDurationMs`
preference, the `idleCursorGazeEnabled` V2 idle-gaze toggle, and canonical
`voiceAssistantShortcut` accelerator, and `lastSeenWhatsNewVersion` (the newest
version whose What's new entries were dismissed; written on first launch of a
fresh install so new users never see the dialog, absent for upgrades from older
versions). `petFeelingsEnabled` (**Cartoon effects**, on by default) controls
auto-sleep, petting hearts, and the signs above pets; see
[Feelings & Signs](./pet-animations.md#feelings--signs). `petLiveliness` sets how
often idle pets change pose or do a trick. Idle cursor gaze defaults to enabled and
is configurable in Control Center → Settings → Pets on desktop. Eligible V2 pets play
the six-frame row 0 breathing loop, and cursor movement selects a static
look-direction cell while the cursor is moving and for about 1.2 seconds
afterward. Expiration, the dead zone, and disabling the setting resume that
loop and, when disabled, stop the shared gaze ticker; enabling it resumes
tracking. A paused V2 pet holds the static neutral cell instead. Reactions,
motion, dragging, explicit presentation overrides, Control Center neutral
previews, and V1 pets are unaffected. That duration is normalized to `1010` ms (Normal) or `2200` ms
(Relaxed), with `1010` ms as the default. `app-state-core.ts` and
`pet-assistant-personality.ts` hold pure normalization helpers that are testable
without Electron.

Installed pet records persist their source ownership. That ownership selects the
Team or personal pet root; the app never infers ownership from whichever directory
currently contains an artifact. Team reconciliation and rejected installs restore
the prior Team state without overwriting or removing personal catalog or Codex
pets.

#### Pet pool preference

The **pet pool** is an ordered list of installed pets plus a master enable/disable
toggle (`petPoolEnabled`, default `true`), both configurable in Control Center →
Settings → Pets on desktop. When enabled, the lease manager uses the ordered list to
assign a distinct pet to each concurrent agent session that does not explicitly
request one via `--pet <id>`. Slot 1 is the primary/default pet; slot 2 onwards
are assigned to additional sessions in order. When all pool slots are taken,
further sessions receive a random eligible pet (installed, non-broken, not the
built-in default). Slots free up when their session ends. `--pet <id>` bypasses
the pool entirely. A pet that is a visible [companion](#desktop-companions) is skipped by pool
assignment, because it already owns a persistent window. When disabled, all sessions without
`--pet` share the single default pet (legacy behavior). Pool assignment is pure lease
logic and works on
all platforms.

**Toggle side-effects:** disabling the pool immediately despawns all active pool
pets (releases their leases, which closes their windows). Re-enabling respawns a
pool pet for every session whose client PID is still alive - those sessions
acquire new leases and their windows reopen. Sessions whose processes have already
terminated are skipped. This is handled by `dispatchPoolToggle` in `local-ipc.ts`,
wired from the `update-preferences` IPC handler in `windows.ts`.

**Session teardown:** a periodic liveness sweep (the `local-ipc.ts` cleanup timer
calling `lease-manager.ts`'s `checkPidLiveness`) releases an agent pet's lease - and so closes its window - once the owning session is gone. It probes the
**terminal owner PID** (when known) as well as the client PID, so an orphaned but
still-running client can't keep a pet alive indefinitely. Expiring the 15s TTL is
the backstop; liveness is the prompt path.

See [Agent integrations](/agent-integrations) for the
full behavioral description.

#### Desktop companions

Preview scenes (`pets/preview-scene.ts`, art in `renderer/public/scenes/`) are
Control Center decoration and never reach the desktop pet. A pet stands in the
same scene on its card and its page, and `ScenePicker.tsx` changes it from
either place. The choice is saved on the companion as `previewScene`. Until one
is picked, each Motion pet gets a scene derived from its id and Classic pets use
the plain stage; a saved scene that no longer exists falls back the same way.
Without a scene, a pet stands on one of five soft flat colors (`pets/pet-tone.ts`)
that it keeps on every card and page, so it never blends into the page; animation
tiles stay plain. It stands on a low hill that tells its kind: smooth for Motion pets,
built from pixels for Classic ones. The hill runs past both sides on purpose, since
pets are rarely symmetrical and a centered shape behind them looks misaligned. `PetFormatBadge.tsx` names the kind with a small tag
in the corner of a card's picture and in page headers.
Scene art is 3:2 with a floor across the bottom 28%, an uncluttered middle, and
its soft focus baked in.

**Add image** in the picker turns the user's own picture into a scene any pet can
use. The renderer (`pets/scene-image.ts`) turns it upright, scales it to the
bundled size and encodes WebP; the main process (`custom-scenes.ts`) checks and
stores it as one file in the V5 domain's `scenes/` folder, which is the only
record of which images exist. They are served as `openpets-installed://scene/<id>`.
Count and size limits live in `custom-scene-contract.ts`. Removing an image puts
the pets that used it back on their default scene.

Every installed pet has one persistent **companion** (`companion-state.ts`); there
are no duplicate copies of a catalog pet. The Control Center **Companions** page
shows one card per companion in a single grid, each with an **On desktop** switch
and the pet drawn in the outfit it is set to wear now. Hidden pets are faded and
come last when the page opens; flipping the switch fades a card in place, so it
never jumps away. The primary pet has a small crown beside its name. Favorites are for finding
pets again, so they belong to **Get pets** (its Favorites filter) and the pet page, not to these cards. **Add pet** opens one dialog with three picture cards that
lead straight to the pet gallery, Pet Studio or the pet-file picker
(`pets/AddPetDialog.tsx`). Opening a card shows the pet
page: a header (name, Primary/Motion badges, a small Rate button for catalog
pets, Favorite, On desktop), two panels -
**Preview** (plays the selected animation at the Motion speed in a chosen
background scene, with previous, pause and next buttons that step through the
animations in list order) and **Outfit** (pick what the pet wears, or open the
**Outfit schedule** dialog) - and tabs for **Animations** (every animation, filterable by
group; tricks can be played on the desktop), **Personality** (how this
companion talks; moved here from Assistant) and **Behavior** (name, primary,
wander, remove). **About this pet** always shows rating, downloads,
hearts and views: zeros for a published pet nobody has opened yet, dashes when a pet has no public numbers or they
could not be loaded. **Get pets** (`pets/GetPetsPage.tsx`)
is the pet gallery: the catalog together with pets shared in the Studio Community,
the ones people are into right now first (**Hot**), with search, sorting, All/Favorites/Community/Featured/Originals
filters, **Load more** and pet-file import. **Featured** pets are picked by the team: people
whose Studio account is on the team get a star on every card and pet page, and one click
saves it for everyone (official pets in Studio's own list, shared pets on the pet itself).
They carry a gold ribbon here, on their page, in the feed and on profiles, and the filter
appears once there is one. The catalog's own `featured` flag plays no part. The tabs are All pets, 3D, Motion
and Classic; a 3D pet is only under 3D and All pets (see [Catalog](/catalog)). A pet's page credits its
creator with avatar and name, leading to their profile. Codex pet
import is not offered. The primary pet is
the default target for plugins and chat. Showing several companions keeps several
pets on screen; there is no separate pin list or pin limit, and the old
`openpets:set-pet-pinned` channel is gone. Visibility, position and roaming are
saved per companion through `openpets:update-companion` and restored on launch.

`companion-carriers.ts` reconciles the companion snapshot with live carrier
windows on every change, including install, removal and primary selection.
Uninstalling a pet removes its companion's carrier; plugin data is untouched.
Carriers take part in display recovery and in the pet context menu (size, flip,
outfit) like every other pet owner. Right-click a companion and choose **Hide
{name}** to hide it; it stays hidden after restart until shown again. Companions
support installed native Pet Activities with the same per-pet opt-ins and
idle/appearance rules. The agent pet pool skips any pet that is already a visible
companion; explicit agent requests borrow the existing companion carrier instead of
opening a second window for the same pet.

#### Days together and usage badges

`src/usage/` counts how the app is used and awards badges for it. `usage-badges-core.ts` holds the families,
their goals and the counting; `usage-tracker.ts` looks around once a minute; `usage-service.ts` connects it to
the pets and plugins. The counts live in `usage.json` in the v5 data folder and never leave the computer.

| Family | Counts |
|---|---|
| `together` | days one pet was visible while someone used the computer in the last five minutes; the pet with the most days decides |
| `coworker` | days on which a local agent spoke or reacted through a pet |
| `deep_work` | sessions in Focus Buddy's saved `history` |
| `well_dressed` | different outfits worn on the desktop, per pet |
| `well_watered` | days that reached the daily goal in Water Reminder's saved `state.dailyCounts` |

- Counts are totals, not streaks: a break never takes anything away.
- The two plugins keep only recent days, so the tracker remembers the last day it counted. Changing the shape of
  those saved values means changing `usage-badges-core.ts` with it.
- A new badge waits in `uncelebrated` until a pet can be seen; that pet then celebrates with a bubble. Several
  steps of one family reached at once are celebrated as one.
- The pet's page shows its days together. Usage badges are private: a badge reaches Studio only when its owner
  shows it on their profile (`openpets:usage-badge-show`), and hiding it removes it there.
- Nothing is counted during a capture session.

### Plugin subsystem

A large, self-contained subsystem (`plugin-*.ts`) covering manifests, state,
runtime, the sandboxed JS host, the permission-checked SDK bridge, catalog/local
install, assets, panels, diagnostics, and platform settings. Fully documented in
[Plugin platform](/plugins) and [Plugin SDK v3](/sdk).

The plugin voice foundation is deliberately smaller than a conversation platform.
  `voice-device-service.ts` owns durable opaque input/output preferences, capability
snapshots, and immutable per-operation input resolution. Its Electron companion
enumerates devices in one trusted, persistent `openpets-voice-media` partition and
  limits `media` permission to the capture and realtime documents; the media
  player receives only `speaker-selection`. `voice-capture-electron.ts`
owns a hidden, sandboxed microphone window and shared session; `voice-capture.ts` owns exactly-once cleanup and cancellation; and
`voice-privacy-indicator.ts` tracks live microphone ownership after
`getUserMedia()` succeeds and drives the transient Electron privacy surface. The
surface is reference-counted across one-shot and Realtime owners, appears only
while at least one microphone track is live, and is destroyed during shared
voice shutdown. A capture is one-shot and one-at-a-
time, with a 15-second acquisition timeout, a separate 30-second transcription
timeout, and an explicit host cancellation path. Plugin teardown and app shutdown
cancel the active capture, abort transcription, stop tracks, destroy the capture
window and clear the live-track accounting. No ambient or
wake-word listening is implemented. While active, the existing tray menu exposes
**Stop microphone listening** during acquisition/recording and **Cancel
transcription** while provider transcription is pending; the control disappears
when the operation settles.

The private `VoiceConversationService` and hidden, sandboxed realtime renderer
remain host infrastructure. When the explicitly selected text profile uses the
native `openai-realtime` adapter and the derived realtime status is ready, the
Talk surface creates the optional
`OpenAIRealtimeVoiceAssistantSession`; other text profiles keep the generic
STT -> Pet Assistant -> TTS path. The realtime lane shares the microphone and
modality leases, tracks interruptions and mute state, rejects stale events, and
releases only its own resources on close. It never resets shared live-track
accounting; `voice-resource-owner.ts` performs final teardown after every lane
stops. The renderer owns `getUserMedia`, WebRTC, the data channel, and remote
audio. It emits only bounded normalized transcripts and tool-call requests; the
host keeps credentials, builds canonical tools, executes capabilities through
the Pet Assistant service, and encodes provider-specific results back to
Realtime. Response IDs and input item IDs remain attached through the normalized
event boundary so delayed events from an interrupted response cannot mutate the
replacement canonical turn. No plugin SDK route or plugin permission exposes
this adapter.

#### Generic host voice session and Talk controls (#147, #150)

`voice-assistant-host.ts` exposes a host controller/factory, not an app-lifetime
terminal session. Each activation creates one `VoiceAssistantSession`; ending it
releases the microphone reservation and the next activation creates a fresh
session. The composition is bounded final-only capture/transcription → canonical
Pet Assistant → authoritative TTS. Text, STT, and TTS provider profiles are
independent, with the STT profile snapshotted before capture begins. #150 adds
bounded host controls and a pet-owned Talk entry. Generic session transcript
events and the optional Realtime adapter are normalized
into the #148 current-session Conversation projection; terminal text is also
eligible for the #149 host archive, while voice lifecycle itself remains
host-owned. A single app-lifetime feedback reducer consumes typed and
voice canonical events plus listening and actual playback transitions. Canonical
`responding` remains thinking, speaking is emitted only after playback starts,
cancellation is not failure, and missing-information is shown only when the
canonical outcome explicitly marks it. Talk is one-shot: after the submitted
recording reaches terminal synthesis/playback completion or failure, the voice
session ends, releases its resources, and does not reopen capture. A fresh
explicit Talk activation is required for the next recording. Native Realtime
uses `response-completed` as its safe terminal boundary and closes its transport
after that response; its primary toggle remains non-destructive while active.

Pet-window playback is request-scoped by `{ requestId, kind }`. Renderer audio and
system speech settle replacement, matching/unscoped stop, error, close, renderer
loss, navigation, and timeout paths exactly once. Deadlines are bounded but
duration-aware: system speech accounts for the complete chunked text and speech
rate, while provider audio receives a generous allowance under the hard maximum.
System speech reports one completion only after the last chunk, preserving the
authoritative assistant text. Voice activity uses its own composable pet slot, so
voice animation/status cleanup cannot erase an unrelated plugin message, media
bubble, or status badge. It maps listening/thinking/acting/speaking to
waiting/thinking/working/running and clears the voice slot on mute, pause, end,
and shutdown.

#### Pet Assistant host integration (#138, #146)

Once `PluginService.start()` resolves, `pet-assistant-host.ts` constructs the
single host-owned `PetAssistantService`. `text-model-client.ts` uses a stable
operation snapshot from `provider-service.ts` for the selected text profile;
secret credential values are resolved from `PluginSecretsStore` and never enter
settings or snapshots; optional static provider header values remain in the
local provider-profile settings and snapshots expose only their names. The adapter never uses the
plugin `ctx.ai` gateway. Capability discovery and execution call the
generation-pinned `PluginService` APIs; pre-invocation lifecycle rejection is
unavailable, while a disable/reload after invocation is indeterminate.

`PetAssistantMemory` is the Electron-/filesystem-free owner of completed-turn
active context and the optional archive seam. It bounds active turns, selects
archive context before active context with archive-turn deduplication, appends
only canonical terminal user/assistant text for the default conversation, and
delegates archive list/delete/clear operations. The service keeps model,
capability, cancellation, terminal-reduction, and realtime lifecycle ownership;
it hands memory the outcome only after canonical terminal text replacement.
The service validates whole tool batches before side effects, bounds
context/tool/final payloads, and cancels active model/capability waits during idempotent shutdown. Missing model
configuration fails a turn clearly and does not prevent desktop startup. The
host injects a synchronous composition provider backed by `app-state.ts`.
`PetAssistantService` captures the returned profile at the beginning of each
turn, so Settings edits are visible to the next turn while an active turn keeps
one stable composition snapshot. The profile contains bounded `petName`, `tone`,
`style`, `ownerAddress`, and `responseLength` fields with neutral defaults.

The system prompt order is immutable host rules, optional curated context, a
fixed-order JSON personality data block, and a
current-time section (local ISO timestamp with UTC offset plus the IANA
timezone) so absolute-time capabilities such as `reminders.create` receive
future timestamps. Realtime voice sessions compose it once when the session
opens. The
most-recent local archive window follows the system message and is bounded to
24 entries/128 KiB; active in-memory context remains a separate bounded layer.
Each companion archive contains only terminal user/assistant text from that
companion's typed/voice conversation. Archives live under
`domain-v5/conversations/<companion-uuid>.json`; the old global archive is
attributed to the import-time primary inside the same staged cutover, never
reassigned when primary later changes. Tool definitions/results, provider payloads, and personality data
never enter it. The current structured capability definitions and authoritative
results remain provider-neutral tool data. Personality is explicitly
communication-only and cannot grant capabilities, change permissions, or
override authoritative capability outcomes. Structured tool outcomes and host
action cards remain authoritative for failed, rejected, unavailable, or
indeterminate calls while preserving natural model responses in chat, pet
bubbles, archives, and TTS. The archive is local-only and atomic, with 200
messages/30 days/512 KiB retention and a 64 KiB per-entry cap; corrupt data is
quarantined/replaced. A narrow Control Center bridge permits only listing,
deleting one archived message, or clearing the archive; its local-history panel
is separate from the active session and updates after a terminal turn or owner
deletion. There is no semantic retrieval, summary, preference, network
synchronization, or provider call for archive reads. Provider-profile management
is implemented in the Control Center
through the host-owned bridge.

Capability tools use readable lowercase provider names derived from plugin and
capability ids. The host adds a deterministic suffix only when normalization
collides or a provider length limit requires truncation. The in-pet action row
shows the capability description as a friendly label while retaining the exact
provider name separately for dispatch and event correlation.
The attached chat header uses the companion's personal
display name from the saved personality `petName` (falling back to the active
pet asset name if the personal name is unusable, and `Assistant` if neither is
available). Pet manager cards, the pet catalog, and system tray continue to display
the pet asset name. Personality preference updates broadcast to the Control Center
and pet carrier to refresh the hero title and chat header live.

The plugin subsystem also owns **display deliveries**: a lazy, transparent,
host-owned surface used by `ctx.ui.delivery`. A delivery is rendered as a single
courier-and-banner surface on the cursor display, rather than as a spawned pet
or a plugin-controlled overlay. Each display advances a bounded FIFO queue;
expiry, dismissal, display removal, plugin reload/disable/uninstall, and app
shutdown are host lifecycle events. The host animates the declared courier strip
and owns its layout; plugins only supply a trusted sprite reference and text.

Calendar Airmail's configuration is a plugin-exclusive courier picker. It is an
accessible animated sprite grid whose selected/hovered/focused cards animate,
while reduced-motion users see a static first frame. It does not select, preview,
or validate installed pets; its bundled courier sprites remain available wherever
the plugin is installed.

### Agent setup

`agent-setup.ts` detects installed agents and runs configuration actions (MCP
add/replace/remove, hooks install/uninstall/doctor, memory file install),
delegating to the integration packages. It also owns the OpenClaw setup
boundary: the configured `openclaw` executable is used for version, list, and
inspect discovery, while install/update/enable/remove actions are run only for
the owned npm package and are verified by a post-action refresh. Nix mode,
unsupported hosts/versions, nonstandard plugin ownership, invalid metadata, and
failed refreshes remain explicit status states rather than being auto-mutated.
`claude-memory.ts` manages the Claude instructions file. The Control Center
consumes the setup snapshot and actions through `windows.ts`; the CLI's global
`configure --agent openclaw` flow uses the same OpenClaw management contract but
does not use a project path or pet selection. See [Agent integrations](/agent-integrations).

### Catalog & installation

`catalog.ts` fetches the pet catalog (v3 paginated, with v2/fixture fallback);
`pet-installation.ts` downloads + validates + extracts pet ZIPs; `codex-pets.ts`
imports locally-developed pets. See [Catalogs](/catalog) and [Pets](/pets).

### i18n

`src/i18n/` resolves the active locale and serves localized host UI text and pet
reaction speech, with English fallback. See [Internationalization](/i18n).

### Updates

`update-coordinator.ts` schedules checks for apps, pets, and plugins.
`app-updater.ts` selects app releases and manages the native install lifecycle.
`update-checker.ts` projects app status and notification preferences to the
tray and Control Center. `update-version.ts` parses and compares versions.

### Logging

`logger.ts` provides scoped, structured logging (scopes include `app`, `ipc`, `lease`,
`pet.*`, `state`, `tray`, `ui`, `voice`, `provider`, and the dev-only `capture`) with redaction of
sensitive data, written to `userData/logs/openpets.log`. The file rotates at launch
and whenever it reaches 2 MB, and the two previous files are kept, so logs stay
around 6 MB however long the app runs. Lines over 16 KB are cut. If writes fall
behind, the 2 MB queue keeps the newest lines and records how many older lines
were dropped. If a file cannot rotate, writes pause at the size limit and
resume after a successful retry. Quitting gives queued writes a bounded time
to finish. Keep recurring healthy events, such as lease
heartbeats, out of the log so they do not push out useful history. A plugin repeating the same
network failure logs it once per 10 minutes with the number of lines skipped
(`plugin-failure-throttle-core.ts`); stream starts are still logged each time. Renderer diagnostics
should be routed here so failures are visible in the log file, not only DevTools
(see the logging guidance in `AGENTS.md`).

Talk diagnostics make the one-shot path readable in production logs: session start;
capture requested/acquired/finished, cancelled, or failed; STT requested/succeeded,
cancelled, or failed; brain turn requested/completed, cancelled, or failed; speech
synthesis requested/returned or failed; and playback started/completed, cancelled,
or failed, followed by session end. Provider diagnostics independently record the
outbound and terminal lifecycle of text, STT, TTS, and realtime requests, including
role, adapter, profile ID, safe API path, status/elapsed time, and bounded output
size or transcript/reply character counts.

Diagnostics deliberately exclude credentials and auth headers, base URLs, request
payloads, raw user or assistant text, audio bytes, and full provider responses.
Cancellation records include the available reason (`user`, `session`, or `capture`)
so a user stop, teardown, and capture failure are not conflated.

## Security model

This is non-negotiable surface area. The app handles remote content (catalogs,
ZIPs) and runs third-party plugin code, so it is defensive by construction:

- **Sandboxed renderers** with `contextIsolation`; capabilities reach them only
  through narrow `contextBridge` preload APIs.
- **Strict CSP**: `default-src 'none'`, inline styles only. Any new
  renderer-visible URL scheme, image source, dev endpoint, or internal protocol
  **must** be added to the CSP in *both* `apps/desktop/vite.config.ts` and
  `apps/desktop/src/renderer/index.html`. Common pet image protocols:
  `openpets-codex:`, `openpets-installed:`, and `openpets-plugin-asset:`.
  Forgetting the CSP makes images fall back to the
  default pet even when install/render logic is correct. (This is a documented,
  easy-to-hit footgun in `AGENTS.md`.)
- **Pet-window media CSP**: both HTML documents generated by
  `createBuiltInPetRender` and `createInstalledPetRender` allow imported and
  synthesized audio data URLs through the sole media exemption, `media-src
  data:`. They do not allow file or network media sources.
- **macOS mock keychain & `safeStorage` migration fallback**: macOS builds
  currently ship ad-hoc signed (`mac.identity: "-"`) and keep Chromium's
  `--use-mock-keychain` enabled until Apple Developer ID signing is configured,
  preventing repeated per-update macOS Keychain CDHash prompts. Windows (DPAPI)
  and Linux (KWallet6/GNOME libsecret) use the OS keystore. All
  `safeStorage`-backed stores (`ElectronStudioSessionStore`,
  `PluginSecretsStore`, and `ElectronTeamCredentialStore`) catch decryption
  failures gracefully and treat undecryptable secrets as missing/signed out so a
  future switch to real macOS Keychain never crashes startup.
- **IPC network security**: local TCP mode is restricted to loopback/private
  addresses; public IPs and hostnames are rejected. Remote control is separate,
  opt-in, explicitly bound, authenticated per client, and scope limited; it
  never writes a discovery file. See [IPC and remote control](/ipc).
- **Defensive I/O**: atomic writes everywhere; path-traversal and symlink checks
  on every filesystem boundary; strict ZIP entry validation (`zip-safety.ts`).
- **Plugin sandbox**: plugins run in hidden, session-partitioned BrowserWindows
  with navigation/window-open hardening and permission-gated SDK calls. See
  [Plugin platform](/plugins).

- **Trusted plugin assets**: `openpets-plugin-asset:` serves only an enabled,
  exact-version JavaScript plugin's declared sprite. The protocol accepts only a
  narrow sprite route, resolves it beneath the real install root, rechecks WebP
  dimensions against manifest frame metadata, and returns no filesystem paths to
  a renderer. Delivery documents have their own restrictive CSP and can load
  only this protocol (or data URLs).

## Packaging

`electron-builder.yml` configures cross-platform packaging (macOS/Windows/Linux)
with ASAR. Bundled mode unpacks the integration runtimes from ASAR so hooks, MCP,
editor setup, and the native OpenClaw plugin can spawn them.
`scripts/release-local.mjs` builds an isolated unpacked package for every
platform/architecture target and then extracts the actual DMG, ZIP, AppImage,
DEB, RPM, and tar.gz payloads for target-aware `check-packaging-contract --output`
validation before copy/tag/publication. See [Development](/development) for the
release flow.

## Where to look first

| If you're touching… | Start in |
|---------------------|----------|
| Tray menu / Control Center routing | `tray.ts`, `windows.ts` |
| Pet appearance / animation | `pet-window.ts`, `reaction-animation-mapping.ts` ([Pets](/pets)) |
| Pet drag / click-through / interaction lifecycle | `pet-window-interaction.ts`, `pet-preload.cjs` ([Pets](/pets)) |
| Agent → pet command path | `local-ipc.ts`, `lease-manager.ts` ([IPC and remote control](/ipc)) |
| Persisted settings | `app-state.ts` |
| Plugin behavior | `plugin-service.ts` + `plugin-*.ts` ([Plugin platform](/plugins)) |
| Agent configuration | `agent-setup.ts` ([Agent integrations](/agent-integrations)) |
| Install / catalog | `catalog.ts`, `pet-installation.ts` ([Catalogs](/catalog)) |
| Anything renderer-visible with a URL | also update the CSP (both files) |
