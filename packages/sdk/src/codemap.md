# packages/sdk/src/

## Responsibility

Source for SDK4 (npm major 5), portable companion semantics and its test harness.

## Design/Patterns

- **Public Contract Module**: `index.ts` defines permissions, manifest-adjacent types, `OpenPetsContext`, namespace APIs, descriptor shapes, handles, and the ambient `OpenPetsPlugin` global.
- **Mock Runtime Module**: `testing.ts` builds a deterministic SDK runtime with fake time, canonical companion listings, permission checks, events and recorded effects. `testing-companion.ts` owns modeled presentation routing, tokens, finite queues, deadlines and watchdogs.
- **Contract Check**: `check-plugin-sdk.ts` compiles/runs a representative plugin against the test harness to detect SDK/test-kit drift.

## Data & Control Flow

1. Plugin source references `/// <reference types="@open-pets/plugin-sdk" />` or imports exported types from `index.ts`.
2. Plugin tests import `createTestHarness` from `testing.ts` and pass the plugin's `register` function.
3. The harness creates a mock `ctx`, starts the plugin, then exposes helpers such as `clock.advance`, `emit`, `runCommand`, `fireBubbleAction`, and assertion helpers (`expectSpoke`, `expectBubble`, `expectScheduled`, etc.).
4. Desktop implementation changes should update `index.ts`, `testing.ts`, and bridge conformance checks together.

## Integration Points

- **Desktop bridge**: Mirrors `apps/desktop/src/plugin-sdk-bridge.ts` plus namespace modules.
- **CLI scaffolding**: Consumed by plugin templates generated from `packages/cli/src/plugin-templates.ts`.
- **Official plugins**: Used by `plugins/official/*/test.js`.

## Files

- `index.ts`: Public SDK4 namespace contract; full primary/secondary handles expose the same operations without public artwork or role aliases.
- `companion.ts`: Dependency-free semantic states, action IDs, capabilities, results, state handles and action identity validation.
- `testing-companion.ts`: Deterministic per-companion state claims, target pinning and controllable finite playback.
- `testing.ts`: Deterministic mock context, fake clock, event/config/storage/bus subscriptions, external bus injection for plugin tests, network/AI/files/auth/voice/system mocks, panel messaging, command runner, and recorded pet effects, accessories, fetch launches, and movement claims including cursor runs. Companion snapshots can carry a recognized care trait.
- `check-plugin-sdk.ts`: Runtime/compile contract check for the SDK mock context.
