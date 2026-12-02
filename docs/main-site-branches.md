# Main site and deferred 3D work

As of 2026-12-02 the active shop branch is `codex/main-site`. Continue shop development here, preserving the current design, catalog, gallery, wishlist, bag, checkout and order history.

The full pre-separation version is saved on `feat/prepared-try-on` and tagged `codex/pre-site-split-2026-12-02` at `8834d6d785f9da1c8e3fa1540e34492e3619c0a2`. This checkpoint includes all previously uncommitted tracked and non-ignored files. Ignored local settings, dependencies, runtime/generated data and working store data remain local and were not added to Git. The older `main` branch was not changed.

The client main-site branch has no fitting page, product preview request/link, GLB/publication delivery assets or Three.js dependency. The old `/fitting-preview` address falls back to the storefront. Historical fitting notes and QA evidence are retained for later work; their paths and instructions refer to the deferred branch.

The server fitting persistence is dormant: no fitting module is registered in AppModule and there are no fitting HTTP routes. Existing persistence code and applied migrations are retained for database compatibility. Shop API contracts are unchanged by this separation.

`D:/vieux-fou/fitting-service` stays on `feat/prepared-try-on`, checkpoint `9af53655857d196ef10fbbb7aa1071baeda626ac`. CLO was not started.

To resume 3D later, first commit any shop work, then switch both client and server to `feat/prepared-try-on`. Switching restores the dedicated client source/models/publications saved in that branch. Reinstall client dependencies from its lockfile with `npm ci` when changing between branches. Integrate subsequent shop changes deliberately; the feature branch is the preserved checkpoint, not an automatically synchronized copy.

No push or deployment was performed. These recovery references are local.
