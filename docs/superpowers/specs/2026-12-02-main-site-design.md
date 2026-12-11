# Separate the main storefront from deferred 3D work

> Historical evidence / earlier design. Not the current task entry. Use the [current documentation map](../../README.md); verify behavior against source. Original dated content follows.

The user approved preserving the complete current work and extracting the current storefront into a separate branch. The priority is completing the shop; prepared 3D fitting is deferred.

Approach: checkpoint all three independent repositories on `feat/prepared-try-on`, add a dated recovery tag, and create `codex/main-site` in client and server from those checkpoints. Work in the existing checkout so the owner's launch paths and ignored local settings remain usable. An old `main` checkout would lose newer shop improvements; rewriting or selectively reconstructing the existing feature history would increase recovery risk.

On the client branch, remove the fitting page, product preview integration, dedicated fitting implementation, model/publication assets, fitting QA scripts and Three.js dependencies. Keep the current shop, branding, product photographs, checkout, payments, delivery and local order history. Historical fitting documentation is retained and clearly identified as deferred work.

On the server branch, preserve the current shop implementation and contracts. Fitting is already absent from AppModule and HTTP routes. Keep dormant fitting persistence and applied migrations for database compatibility. Keep the fitting-service repository on its checkpointed feature branch.

Never rewrite main or existing commits, push, deploy, start CLO, modify store data, or add ignored secrets/runtime files. Existing ignored files remain in place. Validate snapshot completeness, branch ancestry, storefront behavior, production build contents and the project's normal checks. Record any pre-existing or environmental check failures accurately.
