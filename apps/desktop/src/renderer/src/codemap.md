# apps/desktop/src/renderer/src/

## Responsibility

React/Tailwind source for the Control Center management UI. This renderer presents dashboard status, pet management, coding-agent integrations, plugin management, Teams management, and settings using narrow preload APIs backed by `windows.ts` IPC handlers and desktop services.

## Design

- **Route Shell**: `shell/AppShell.tsx` is the window frame: a sidebar (Companions, Get pets, Plugins, Assistant; then Agents, Teams, Settings) next to one scrolling page. Route state lives in `main.tsx` (`ShellRoute`: host route targets plus the renderer-only `get-pets`); tray actions retarget the singleton window through route-change events. Every page renders straight into the shell's main column. `shell/control-center.css` holds the tokens, the page kit's styles and the shared pages' components (light and dark); each page folder adds its own stylesheet (`plugins/plugins-page.css`, `settings/settings-page.css`, …). Icons on rebuilt pages come from `@tabler/icons-react`; do not hand-draw SVG icons. Pet Assistant chat is hosted directly inside the default pet carrier window as an attached expandable panel, not inside Control Center.
- `whats-new/WhatsNewDialog.tsx`: One-time What's new dialog host mounted by Control Center; fetches pending entries, renders headline, chips, and items with the animated built-in Hoodie Cat (`openpets-pet-preview://spritesheet/builtin`), opens changelog links by id, and marks the entries seen on dismiss. `components/ui/AccessibleDialog.tsx`: focus-trapping modal shell shared by Settings dialogs and What's new.
- `announcements/`: Native remote-campaign reveal and compact reopen banner; host-owned content and dismissal through preload APIs, with automatic reveals sequenced after release notes.
- `components/PetSprite.tsx`: Allow-listed pet image sources (including catalog WebP/static SVG atlases), `SpriteFrame` animated sprite frames, and `PetImage`, shared by the Pets, Dashboard, and Teams views. SVG uses the existing `<image>` frame selection, not a separate animation engine. `plugin-icon.ts`: the plugin icon data-URL check shared by the Plugins and Teams views.
- **Teams**: Modularized under `teams/` to manage organization membership, synchronization, and security controls while strictly isolating personal content:
  - `teams/TeamsView.tsx`: The Teams page (illustrated `PageHeader`, then Overview / Team pets / Team plugins / Check-ins tabs once enrolled). Orchestrates snapshot retrieval (joined with installed pet sprite layouts and plugin names/icons), sync, permission approval, optional-plugin toggles, enrollment and leave, with one `runAction` busy/error/success path; page styles in `teams/teams-page.css`.
  - `teams/TeamEnrollmentSection.tsx`: Before joining: the pending-invitation device-name form (authoritative actionability gating, expiry) or the "Have an invitation?" three-step guide with a quiet OpenPets-for-organizations link.
  - `teams/TeamOverviewSection.tsx`: Overview tab: pending-approval callout (jumps to Team plugins), organization status/revision/last sync rows, and device identifiers. Sync and Leave live in the page header.
  - `teams/TeamPetsSection.tsx`: Displays organization-managed companion pets as animated idle sprite frames (shared `components/PetSprite.tsx`) with team-managed badges.
  - `teams/TeamPluginsSection.tsx`: Team plugins tab: one list, plugins waiting for approval first.
  - `teams/TeamPluginCard.tsx`: One team plugin row: status chip, permissions toggle and an on/off switch for optional plugins; blocked plugins show requested permissions, network hosts and the in-place Approve action.
  - `teams/TeamLeaveModal.tsx`: `AccessibleDialog` confirming leave, stating what is removed and what stays.
  - `teams/teams-icons.tsx`: SVG icons still used by Teams helpers and Manager Check-ins.
  - `teams/teams-types.ts`: Strong typing for snapshots, pet/plugin entries, approval tokens, and preload bridge API contracts.
  - `teams/teams-state.ts`: Pure state helpers for snapshot validation, display name validation, authoritative enrollment-action gating, error code mapping, and permission tone/label lookup.
  - `teams/manager-check-ins/TeamManagerCheckInSection.tsx`: Control Center Manager Check-ins management section for synchronization (reloading on the main process `openpets:manager-check-ins-refresh` push after background syncs), read-only immutable history, and device-private scheduled-offer pause/resume; it intentionally has no submission form.
  - `teams/manager-check-ins/ManagerCheckInHistoryList.tsx`: Read-only employee history timeline with fixed-feeling presentation and pagination.
  - `teams/manager-check-ins/ManagerCheckInPauseControls.tsx`: Local scheduled-offer pause/resume controls whose state is not organization-visible.
  - `teams/manager-check-ins/manager-check-ins-state.ts`: Pure renderer helpers for fixed feelings, bounded display state, labels, dates, and history presentation.
- **Pets**: `main.tsx` loads installed pets, companions and catalog v3 pages/search for the Companions and Get pets routes and owns install/import/remove/primary/visibility/rename/roaming actions. Get pets keeps the Motion (Studio) and Classic catalog views.
- `shell/page-kit.tsx`: Shared page building blocks - illustrated `PageHeader` (art from `public/illustrations/*.webp`), `PageTabs`, `SettingsGroup`/`SettingRow`, `Switch`, `Segmented`, the styled `Select` listbox (no native selects), `PageNotice` and `IllustratedEmpty`. Every page composes these.
- `pets/GetPetsPage.tsx`: Get pets - Pet Studio and import cards, an optional Motion row, and the pet gallery (search, All/Featured/Originals chips with catalog counts, cards that open the pet page with a quick Add, pager). Catalog state stays in `main.tsx`.
- `pets/CompanionsPage.tsx`: Companions picker - cards grouped On your desktop / Hidden with an on-desktop switch, and the Add companion dialog (Get pets, Pet Studio, Import pet file). Details are never edited here.
- `pets/PetDetailPage.tsx`: One pet's page - header, equal Preview (selected animation, Motion speed, trick playback) and Outfit panels, and tabs Animations (group-filtered grid), Personality, Behavior (name, primary, wander, remove) and Outfit schedule.
- `pets/use-pet-wardrobe.ts`: Single owner of a pet's wardrobe on the pet page (load, 60s poll, change notifications, serialized mutations through `wardrobe-requests.ts`); `pets/OutfitSchedule.tsx`: always-wear vs schedule and the rule editor; `pets/PersonalityForm.tsx`: per-companion personality saved through `updateCompanion`.
- `pets/wardrobe-requests.ts`: Per-panel read and mutation ownership, including coalesced refreshes and invalidation on panel replacement.
- `plugins/PluginPresenterSetting.tsx`: Optional full-width Advanced presenter disclosure; canonical companion assignment, hidden/unavailable labels, request ownership and retry remain local to this component.
- **Agents** (route `integrations`): Modularized under `integrations/`.
  - `integrations/AgentsPage.tsx`: The Agents page: illustrated header, Coding agents / Connections tabs. Coding agents shows the shared pet-routing and command-source selects, then one row per agent (logo, status chip, one primary Set up / Update action) whose Details expand inline into status text, extras (hooks, instructions), command paths, secondary replace/remove actions and config previews. Connections mounts `ConnectionsPanel`. Styles in `integrations/agents-page.css`.
  - `integrations/IntegrationIcon.tsx`: Brand and tool iconography supporting Claude, OpenCode, Cursor, Devin, Pi, VS Code, and Zed, with a consistent SVG fallback glyph.
  - `integrations/PathField.tsx`: Dedicated executable path input with dirty tracking and inline save action.
  - `integrations/types.ts`: TypeScript contracts for agent setup actions, snapshots, command paths, status descriptors, and integration preload bridge APIs.
  - `integrations/index.ts`: Module entry.
- **Marketplace**: One visible section, using the existing internal `plugins` domain route. **Installed** reads local saved records without awaiting a remote catalog and retains local/broken filters, local load, uninstall, enable/disable, config, commands and runtime/status feedback. **Browse** alone mounts `components/MarketplaceBrowser.tsx` for API discovery, pagination, details, screenshots and install/update actions. No second catalog browser or catalog-only cards remain in Installed. Host-neutral contracts come from `plugin-marketplace-types.ts`; `plugin-marketplace-format.ts` handles Unix-second display dates. Main owns package/permission policy; social/publishing actions open fixed website routes through the narrow bridge.
- **Assistant**: `assistant/AssistantPage.tsx` owns the Assistant route on the shared page kit: an illustrated header naming the primary companion and three tabs. Chat & voice holds the on-pet chat/talk buttons, their position and size, and the global talk/chat shortcuts (`settings/ShortcutRecorder.tsx`, with registration failures shown on the row); Models & voices hosts `settings/providers/`; History hosts `settings/history/`. Deep links target it via `assistantTab` (currently `providers`). Page and section styles live in `assistant/assistant-page.css`.
- **Settings**: `settings/SettingsPage.tsx` owns the Settings route on the shared page kit: an illustrated header and three tabs. General holds launch at login, show pet on launch, language (`Select`), appearance, updates, and local app launchers; Pets on desktop holds everything that applies to every pet (scale, motion speed, HUD scale, gaze, confinement, cross-display, gravity and physics sliders, speech bubble visibility, size, duration, theme and preview, the hide/show shortcut, position reset, the pet pool order); Voice devices hosts `settings/general/`. Option lists of five or fewer render as segmented controls, longer ones as `Select`. Per-pet settings live on the pet page, plugin permissions on Plugins, LAN/Remote on Agents. Styles in `settings/settings-page.css`.
  - `settings/settings-types.ts`: Renderer shapes of the settings snapshot, preference patch, launch-at-login and update status.
  - `settings/ShortcutRecorder.tsx`: Click-to-record global shortcut control shared by Settings and Assistant (styles in `settings/shortcut-recorder.css`).
- `control-center-api.ts`: `controlCenterApi()` returns the preload bridge for self-loading components (Settings, plugin permissions, connections).
- `plugins/PluginPermissionsPanel.tsx`: Self-loading global plugin gates (sound, voice, AI speech, microphone) and the quiet-hours window, mounted by the Plugins page.
- `integrations/ConnectionsPanel.tsx`: Self-loading LAN office-pet status and Remote Agent Control (listener, paired clients, pair/rotate/revoke dialogs); a new token is handed to the root's one-time handoff dialog. Shapes in `integrations/connections-types.ts`, styles in `integrations/connections.css`.
- **General Settings**: Modularized under `settings/general/` for host-wide preferences:
  - `settings/general/AppLaunchersSection.tsx`: Local app management with editable display names, optional icons, availability, replacement, order, and removal through a path-free snapshot API.
  - `settings/general/VoiceDevicesSection.tsx`: Microphone and speaker rows with styled device pickers, disconnected-device, permission and capability notices on the row, and a refresh action.
  - `settings/general/types.ts`: TypeScript contracts for voice device descriptions, resolutions, and snapshots.
  - `settings/general/index.ts`: Module entry.
- **Conversation Archive Settings**: Modularized under `settings/history/` to provide Settings-owned management of the local persisted conversation history:
  - `settings/history/ConversationArchiveSection.tsx`: The Assistant History tab: search, a day-grouped transcript labelled with the primary pet's name, per-message delete, a clear-all confirmation dialog, a one-line local-storage note, and an illustrated empty state.
  - `settings/history/types.ts`: Archive message models and bridge API contracts.
  - `settings/history/index.ts`: Module entry.
- **Provider Settings**: Modularized under `settings/providers/` to present a role-first overview with compact saved profile cards and guided configuration modal:
  - `settings/providers/ProvidersSection.tsx`: Orchestrator connecting the role overview, the provider list and the guided setup modal.
  - `settings/providers/ProviderRoleOverview.tsx`: The single place to assign roles: one row each for Pet Brain (Text), Hearing (STT) and Speech (TTS) with a styled select and status badge (`ProviderStatusBadge.tsx`), plus the derived Realtime voice row.
  - `settings/providers/ProviderLibrary.tsx`: Saved provider rows with the brand logo (`provider-brand.ts`, bundled SVGs in `renderer/public/provider-logos/`), model/voice line, read-only "Used for" roles, key state with an inline key drawer, and edit/delete.
   - `settings/providers/ProviderModal.tsx`: Guided setup modal featuring the canonical preset catalog, adapter-specific model/voice controls, inline credential entry, static request headers, role activation checkboxes, and non-persisting adapter-specific setup tests.
  - `settings/providers/ModelControls.tsx`: Separate normal-text and realtime model fields for OpenAI Realtime profiles.
  - `settings/providers/VoiceControl.tsx`: Curated/custom voice selection for network TTS profiles and system-default voice presentation.
  - `settings/providers/AdvancedConnectionSettings.tsx`: Host-applied custom auth and redacted-header editing controls; opaque credential references are not exposed.
  - `settings/providers/ProviderGatesSection.tsx`: Host capability toggles for audio playback, dynamic speech, voice output, microphone capture, and quiet hours.
  - `settings/providers/presets.ts`: Renderer adapter for the canonical snapshot preset catalog, with a fallback for unavailable snapshots.
  - `settings/providers/types.ts`: TypeScript contracts for provider adapters, roles, snapshots, inputs, and form draft states.
  - `settings/providers/icons.tsx`: Custom SVG icons for provider roles and UI actions.
- **Bridge Contract**: All Control Center data and actions go through `window.openPetsControlCenter`; page snapshots intentionally omit raw install paths and unrelated app state. Manager Check-ins uses this bridge for sync, immutable history, and device-private pause/resume only; explicit submission is owned by the pet preload/card and its host service.

## Key Files

- `main.tsx`: App root and `ControlCenter`: owns route state, the pets/catalog/companion data shared by Companions, Get pets and the pet page, the Remote token-handoff modal, and dispatches every other route to its page component (`plugins/PluginsPage.tsx`, `assistant/AssistantPage.tsx`, `integrations/AgentsPage.tsx`, `teams/TeamsView.tsx`, `settings/SettingsPage.tsx`). Pets catalog-search errors and action errors are displayed and cleared independently.
- `teams/manager-check-ins/`: Control Center's read-only Manager Check-ins management lane. The private weekly action circle and five-feeling submission card live in the default pet renderer (`pet-preload.cjs`), outside this Control Center bundle.
- `pet-preview-state.ts`: Pure 8×9/8×11 preview models that preserve V1 frame animation, select V2's neutral frame, resolve catalog V2 sprite metadata, and retain the configured Classic reaction state/atlas/timing while keeping Motion reaction previews static.
- `catalog-search-state.ts`: Pure search state transition and failure recovery helpers for Control Center catalog search index loading.
- `styles.css`: Tailwind base/components/utilities plus glass-card layout, navigation, galleries, modals, status pills, previews, and notifications.
- `vite-env.d.ts`: Vite/TypeScript renderer environment declarations.
