# Health

`GET /api/health` returns `HealthResponseDto` after application/database initialization. It is a cheap process-health endpoint, not an ongoing database probe.

There is no business use case or repository because this response has no business workflow. Keep it available independently of public write budgets. If deployment needs dependency readiness, introduce a separately documented check with a bounded timeout rather than silently making liveness perform expensive I/O.
