# Documentation review — 2026-12-11

Scope: parent application documentation, current client/server AGENTS, module/feature READMEs, current task guides and historical indexes. The sibling fitting preparation service was excluded. Source behavior was inspected where documentation contradicted it; no application implementation changed.

## Confirmed problems corrected

- Frontend AGENTS mixed universal rules with 13.6 KB of detailed sprite/UI instructions; detailed rules now load by task.
- Native-select advice conflicted with implemented shared Dropdown consumers in development/checkout documentation.
- Orders README claimed demo-only behavior despite purchase checkout and payments/delivery modules.
- Current motion instructions contained both 1780/1920 and 2080/2220ms timing; current guide now matches scene.ts. Older versions remain historical evidence.
- Payment README forced readers through provider configuration, callbacks and incident recovery; entry and detailed task references are now separate.
- Old verification reports described SQLite/old ports and stale verification limits without a prominent historical marker. History is now indexed and labeled, without deleting evidence.
- Launch gaps were left as optional future requirements; the canonical server roadmap now includes catalog/availability, seller operations, activation, notifications, operations and release acceptance, plus both owner ideas.

- Frontend architecture incorrectly allowed a new request key after ambiguous failures/conflicts; it now follows the current recovery path.
- Language documentation still placed locale controls in dialogs and omitted current Golos catalog typography; current rules and dated verification are now separated.

## Maintenance

Keep a single owner per current rule and link to detail. Do not promote a historical plan into a current requirement, infer live acceptance from fixture tests, or mark future features implemented. Formatting/local-link checks are documentation verification, not a new runtime or provider certification.
