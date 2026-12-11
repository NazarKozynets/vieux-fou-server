# Server quality review — 2026-11-02

> Historical evidence / earlier design. Not the current task entry. Use the [current documentation map](README.md); verify behavior against source. Original dated content follows.

Cleanup follow-up: at the user's explicit request, the temporary pre-edit snapshots, raw measurements/security artifacts, local QA tools, build outputs and review Docker image tags were deleted. The results below record the checks as performed; raw workspace artifacts are no longer retained. Test scripts and application source remain available for reproduction after rebuilding/reinstalling the required QA runtime.

Scope: this repository's current working state, including existing uncommitted configuration changes. The sibling local preparation service was excluded. Pre-edit text snapshots were saved separately; changes remain unstaged and no store database was used for tests.

## Confirmed problems addressed

| Priority | Evidence / consequence                                                                                                                                                                                          | Change and proof                                                                                                                                                                                                                                                          |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1       | `CreateOrderUseCase` resolved current catalog products before checking an already saved request. Product removal, unavailable sizes or catalog failure prevented a valid retry from returning its saved receipt | Split requested-line normalization from current pricing/availability. Look up saved requests first and compare against saved facts. Three new regressions failed before the fix, then passed; legacy fingerprint shape and concurrent-winner comparison remain compatible |
| P2       | Anonymous order/subscription writes had no application admission budget; JSON parsing relied on the larger default and reception timing was implicit                                                            | Add bounded per-peer/process write budgets, 16 KiB JSON cap and 10/15-second header/request configuration. HTTP tests verify 413/429, Retry-After, CORS on rejection, forwarding-header spoof resistance and independent reads                                            |
| P2       | Real PostgreSQL test expected one migration even though two are shipped, so its assertion failed against a real database                                                                                        | Verify both migration versions. Run actual PostgreSQL 17 race/restart/replay tests and later-statement rollback in a disposable container                                                                                                                                 |
| P2       | HTTP methods relied on inferred output types and the dependency check did not explicitly prohibit persistence imports from HTTP presentation                                                                    | Annotate response contracts and add the boundary rule. Compile the actual Nest graph and check the generated OpenAPI document                                                                                                                                             |
| P3       | Repeated SQLite requests recompiled identical SQL; formatting and method/property layout were inconsistent                                                                                                      | Own prepared statements per repository connection. Keep real adapter/reconnect/failure tests. Add shared-style Prettier, braces/member spacing and CI gates                                                                                                               |

Comments were added at compatibility, transaction, migration-lock, statement-lifetime and admission-control boundaries. Ordinary CRUD was not annotated line by line. The existing use-case/port/adapter composition was retained; no new generic repository hierarchy, event bus or deployment boundary was introduced. Error/warning logging is enabled without introducing request-body logging.

## Verification

- Typecheck, lint, formatting, dependency boundaries, production build and OpenAPI freshness passed.
- 31 Vitest tests passed, including real SQLite migration/restart/atomic-write/batch-rollback behavior.
- Compiled HTTP/SQLite smoke passed: validation, API errors, contract, authoritative prices, saved-order replay and subscription deduplication.
- Admission smoke passed: body limit, per-peer rejection, CORS/Retry-After, mixed-case route coverage, untrusted forwarding headers and available reads.
- Real incomplete-header/body sockets received HTTP 408 while ordinary health requests remained available. Node checks reception expiry periodically; the configured timeout is not an exact response deadline to the millisecond.
- Real PostgreSQL 17 tests passed: eight concurrent requests converge on one receipt, changed content conflicts, restart preserves replay, migrations apply once, and batch failure rolls earlier writes back.
- The server Docker image built successfully. End-to-end container verification results are recorded with the client review.
- A fresh independent reviewer read the complete custom implementation diff against pre-edit snapshots and found no actionable introduced regressions. This is a diff review, not a substitute for the blocked security scan.

## Local capacity measurements

Production Nest graph, disposable SQLite directory, loopback traffic, Node 24.21.0 / Windows 10.0.26200 / Intel i5-12400F (12 logical CPUs). Write admission was explicitly disabled only in that test child. Default durability was retained. Separate read, write and 80/15/5 mixed profiles used 1/5/10/25/50/100/200 clients, 10 seconds warmup and 30 seconds measurement, repeating the highest successful level three times.

27 measured runs completed with **3,709,549 requests and zero request errors**. Maximum sampled target RSS was about **191 MiB**. At 200 clients, medians across three measured runs were:

| Profile | Requests/s |    p95 |    p99 |
| ------- | ---------: | -----: | -----: |
| Read    |      9,155 |  40 ms |  58 ms |
| Write   |      1,047 | 265 ms | 487 ms |
| Mixed   |      3,524 | 117 ms | 271 ms |

Results varied substantially with host contention: read throughput at 200 clients ranged roughly 4.7k–13.4k/s. This was a single-machine closed-loop experiment alongside other development activity. It did not find the ultimate saturation point, establish a production SLO or measure PostgreSQL capacity. The short before/after runs are not grounds for a blanket throughput improvement claim. Statement reuse removes redundant SQL preparation; SQLite's synchronous durable writer remains the principal write-scaling limit.

Raw checkpoints are under the local parent `.runtime/quality-review/load-before.json` and `load-final.json`. Reproduce using [development instructions](development.md). The later CORS/logging changes were verified separately; this is a measured build snapshot rather than a production deployment certification.

## Security coverage and remaining limits

Manual review traced active public routes, DTOs, price/receipt ownership, errors, configuration, parameterized database access, persistence/migrations and container topology. No public customer/order-list or subscriber-list route exists. CORS is not authentication, and process-local peer budgets are not distributed quotas. With the current default untrusted-proxy policy, clients behind one proxy share a peer bucket. Production topology/proxy trust, TLS, retention and restore policy are still hosting decisions.

Current `npm audit --omit=dev` reports **zero known production vulnerabilities**. Full audit reports moderate development-tool advisories rooted in `minimatch` (`GHSA-g3hv-75wg-m249`, affected `<11.0.1`). npm's proposed fixes include incompatible downgrades; no forced fix or unsafe major override was applied. These affect tooling, not the deployed production dependency graph. Keep them visible until compatible upstream fixes are available.

The official `@openai/codex-security` 0.8.2 CLI and its bundled plugin were installed and authentication succeeded. Native app tools/shared references were unavailable. Standard scan **`3c09176e-b978-438a-b8e5-8e6428e67a43`** failed during preflight with native exit **3221225477**. The client attempt also reproduced a native setup failure with the app executable; see its report. No completed automated source-security verdict or sealed report exists. Retain the registered scan and logs; do not interpret zero recorded findings from failed preflight as a clean scan.

The server attempt reported **76,665 partially measured tokens** including cache reads; in-flight usage may be absent. Raw security artifacts remain under the private parent runtime directory. Resolving this Windows runtime failure and completing an automated scan is an explicit outstanding external blocker.
