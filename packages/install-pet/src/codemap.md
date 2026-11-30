# packages/install-pet/src/

## Files

- **index.ts**: Main implementation. `installPet()`, `tryInstallThroughRunningApp()`, `installPetDirectly()`, catalog fetching, ZIP download/extraction, state management, locking and validation. Once `domain-v5` exists, offline installation is rejected under the same install lock; v5 installs must use the running app rather than modifying abandoned V1 state.
- **check-install-pet.ts**: Contract validation (excluded from detailed documentation).
- **spritesheet.ts**: Pure shared canonical WebP/SVG filenames, metadata-to-asset/dimensions selection (`getPetSpritesheetSpec`), single-asset package checks, MIME selection, and bounded self-contained static SVG profile validation; exported as `install-pet/spritesheet` for desktop reuse and directly importable as TypeScript by web tooling.
- **check-spritesheet.ts**: Behavioral static SVG and package file-set validation checks.
