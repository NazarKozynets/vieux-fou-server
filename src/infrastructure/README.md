# Infrastructure ownership

- **Config:** validates environment values once and provides `RuntimeConfig` through the existing Nest token. Keep public defaults and constraints documented.
- **Database:** opens one shared PostgreSQL pool, applies ordered migrations transactionally, and owns shutdown. PostgreSQL's advisory transaction lock serializes migration startup across instances.
- **Sql:** infrastructure-only parameter binding and atomic batches. `batch` owns one connection from BEGIN through COMMIT/ROLLBACK. Its placeholder conversion accepts internal static SQL only; never interpolate user values or pass arbitrary user SQL.
- **HTTP:** write admission protects public write routes independently of domain rules. Its fixed-window counters have explicit expiry, aggregate volume and memory bounds. Forwarding headers are untrusted by default.

Feature adapters implement their application ports; neither controllers nor domain/application code receive database handles. Keep errors distinct: invalid data is a business/transport error, unavailable infrastructure is a failure, and neither authorizes deleting previously valid entities.

Real integration checks cover migration replay, connection restart, atomic winners and rollback after a later batch statement fails. Tests use disposable schemas. DATABASE_URL or complete PG* container credentials are required; no fallback creates a local file.
