# Newsletter

**Owns:** explicit consent, normalized email and idempotent subscription persistence. It currently sends no email and has no external delivery job.

`NewsletterController` validates `NewsletterRequestDto`, delegates to `SubscribeNewsletterUseCase` and documents `NewsletterResponseDto`. The application port has one capability, `subscribe`; SQLite/PostgreSQL adapters enforce uniqueness without exposing general mutation methods.

Email is trimmed/lowercased and consent must be true. Repeated subscriptions produce the same public success response and one row. Errors from the database remain failures. No public subscriber-list endpoint exists.

Verify consent/format errors, normalization, duplicate writes and database failure. An eventual mailing integration needs an explicit delivery/retention design rather than a network call inside the current write transaction.
