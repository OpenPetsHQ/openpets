# apps/desktop/checks/

## Responsibility

Non-runtime packaging validation scripts, SDK conformance checks, and agent integration setup checks for `@open-pets/desktop`. Compiled separately via `tsconfig.checks.json` into `.checks-dist/checks/` so test and packaging validators never ship inside `dist/` or `app.asar`.

## Key Files

- `check-packaging-contract.ts`: Validates Electron builder config, bundled official plugins, unpacked `@open-pets/*` integration runtimes, CSP/asset rules, `app.asar` renderer completeness, and absence of non-runtime `dist/check-*.js` entries.
- `packaging-contract.ts`: Bundled official plugin manifest/asset/locale and unpacked integration-runtime assertions (including OpenCode V2 `setup` export smoke and target Sharp native bindings).
- `packaging-output-contract.ts`: Pure packaged-output tree validator rejecting unowned collateral and sensitive files without blocking dependency directories.
- `appimage-payload.ts`: Pure ELF64 parser locating the Type-2 AppImage SquashFS payload offset.
- `artifact-payload.ts`: Cross-platform release artifact extractor (`dmg`, `deb`, `rpm`, `AppImage`, `tar.gz`, `zip`, `exe`) used by local release verification scripts and tests.
- `check-plugin-sdk-conformance.ts`: Type- and VM-level drift guard verifying `dist/preloads/plugin-sdk-preload.cjs` routes and `@open-pets/plugin-sdk` contract alignment.
- `check-opencode-desktop-setup.ts`: Bundled OpenCode desktop setup preview and JSONC preservation check.
- `check-zed-desktop.ts`: Desktop Zed settings path, preview entry, targeted write, and removal preservation check.
