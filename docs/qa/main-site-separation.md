# Main-site separation verification — 2026-12-02

> Historical evidence / earlier design. Not the current task entry. Use the [current documentation map](../README.md); verify behavior against source. Original dated content follows.

The user approved preserving all current work and continuing the main shop separately from deferred 3D fitting. Active client/server branch: `codex/main-site`. Full recovery branch in all three repositories: `feat/prepared-try-on`; recovery tag: `codex/pre-site-split-2026-12-02`.

## Preservation

| Repository      | Recovery commit                            | Files verified against original candidate list |
| --------------- | ------------------------------------------ | ---------------------------------------------- |
| client          | `041ef789285f748dce780a912e618aaf4727bdcb` | 668                                            |
| server          | `8834d6d785f9da1c8e3fa1540e34492e3619c0a2` | 153                                            |
| fitting-service | `9af53655857d196ef10fbbb7aa1071baeda626ac` | 127                                            |

All 948 candidate paths match the committed recovery trees. All 94 dedicated client fitting files removed from the shop branch remain in the recovery commit. Ignored settings, dependencies, generated/runtime data and working store data remain local. Both old `main` refs are unchanged. No push, deployment or CLO run was performed.

## Client verification

- Baseline before separation: 190 tests passed, including fitting tests.
- New route/product regressions were observed failing before the extraction and passing afterwards.
- Current shop: 144 tests passed in 25 files. Fitting-specific tests remain on the deferred branch.
- `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm run check:architecture`, `npm run api:check`, `npm run build`: passed.
- Production output has one shop JavaScript bundle and no GLB files, fitting model folder or try-on publication directory. Three.js and its type dependency are absent from package/lockfile.
- React Doctor 0.9.23: complete analysis of all four changed source files against the recovery tag, zero new errors/warnings, no skipped local checks. Remote score/telemetry and supply-chain requests were disabled.

## Server verification

- 77 tests passed in 16 files, both before and after separation.
- `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm run check:architecture`, `npm run build`, `npm run openapi:check`: passed.
- `npm run test:smoke`, `npm run test:checkout`, `npm run test:admission`, `npm run test:reception`, `npm run test:postgres:local`: passed using disposable databases and synthetic fixtures.
- Compiled Nest graph, HTTP errors/validation, checkout/replay, bank callback fixtures, admission/reception limits, real PostgreSQL migrations, races and restart/retry behavior passed.
- Runtime source, public contracts, dependency lockfile and migrations have zero diff from the recovery commit. Dormant fitting persistence remains compatible; no fitting HTTP module is active.

## Independent read-only review

No Critical or Important findings; ready to commit and keep the local branches. Preservation and deferred-route/product boundaries were independently checked. No requested behavior was declined for review.

Deferred minor findings:

- `src/shared/i18n/messages.ts` retains 72 unused fitting translation keys. They add a little unused text to the shop bundle and do not activate the feature.
- `src/app/App.test.tsx` includes a redundant assertion that the text `Deferred fitting` is absent. The positive storefront assertion already verifies route fallback.

These are optional cleanup, outside the required separation. The shop and 3D recovery paths are documented in [branch guide](../main-site-branches.md).
