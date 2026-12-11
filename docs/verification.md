# Verification — 2026-10-31

> Historical evidence / earlier design. Not the current task entry. Use the [current documentation map](README.md); verify behavior against source. Original dated content follows.

Verified on Windows with Node 24.21.0. The old parent workspace manifests, packages and node_modules were archived before independently reinstalling both repositories.

- Server: independent `npm ci`, ESLint, TypeScript, 15 behavioral/real-SQLite tests, dependency-boundary analysis, build, OpenAPI freshness and compiled HTTP/SQLite smoke all passed.
- Client: independent `npm ci`, ESLint, TypeScript, 16 tests, dependency-boundary analysis, offline API type freshness, build and formatting all passed. React Doctor reported 90/100; its remaining native dialog backdrop warning was manually checked against Escape/close behavior.
- Fresh development startup was tested in an isolated source copy without `dist`. `npm run dev` compiled the application, copied migrations and served healthy HTTP. SQL changes require restarting the watcher.
- Browser verification through the independent Vite proxy covered the real logo/CLO catalog, product front/back gallery, size selection, shipping from `/api/store-config` and successful saved demo checkout for 1,950 UAH. The cart cleared only after a receipt was returned.
- Online SQLite backup passed integrity/row-count checks. Original two order rows and two subscriber rows were compared after migration and remained unchanged. Browser verification added one separate synthetic demo order. Data is ignored by Git.
- Independent review found and resolved development migration copying and documentation command ordering. Final review reported no remaining material findings.
- Production dependency audits reported zero known vulnerabilities in both repositories. Full audits retain moderate development-tool transitive minimatch findings; no forced breaking dependency upgrades were applied.

Compose configurations and CI YAML structures were checked statically. Docker image builds, live Nginx, real PostgreSQL integration and GitHub Actions execution were not performed: the local Linux Docker daemon was unavailable, and nothing was published. A dedicated CI PostgreSQL service/job is prepared for when this repository is uploaded. Explicit `test:postgres` fails without `TEST_DATABASE_URL` rather than silently skipping.
