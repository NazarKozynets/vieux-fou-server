# Admin authentication

Import `AdminAuthModule` in `AppModule` to register auth routes. Import it in each
module that owns protected controllers and apply `@UseGuards(AdminAuthGuard)` to
each controller. Set `Cache-Control: no-store` for `/api/admin` in bootstrap
before CORS and body parsing so it also covers responses produced before guards.
Browser requests need to use the CRM origin, with the app and
API under the same site. Serve `/api/admin` over HTTPS. The HTTPS configuration
accepts a TLS connection, an Express connection with explicitly trusted TLS
termination, or a loopback connection from a local TLS proxy. Bind a backend
behind a local proxy to loopback.

Both environment settings are required. Missing or malformed settings return
503 from the auth routes and guarded handlers.

- `ADMIN_ORIGIN` is the browser's exact serialized origin, including its port
  when non-default. Example `https://crm.example.test`. For local development,
  plain HTTP is accepted only for a loopback origin and a loopback peer.
- `ADMIN_PASSWORD_HASH` is the salted scrypt credential. Build with `npm run build`
  and run `node scripts/admin-password-hash.mjs` in a private terminal to generate
  a random owner password and its hash. Save the password in a password manager
  and set only the hash on the server. Keep the single quotes in a `.env` file
  so Compose preserves the `$` separators.
  Replacing the hash invalidates existing sessions on updated processes.

| Method and path                  | Success                         | Other responses                                 |
| -------------------------------- | ------------------------------- | ----------------------------------------------- |
| `POST /api/admin/auth/login`     | 200 `{ "authenticated": true }` | 400 invalid body, 401 wrong password, 429 limit |
| `GET /api/admin/auth/session`    | 200 `{ "authenticated": true }` | 401 missing, expired or revoked session         |
| `DELETE /api/admin/auth/session` | 204 and cookie cleared          | 403 rejected origin or transport                |

Send `{ "password": "…" }` on login. The login and logout routes and all guarded
writes require `Origin` equal to `ADMIN_ORIGIN`. Auth responses set
`Cache-Control: no-store`. The `vf_admin_session` cookie is host-only,
`HttpOnly`, `SameSite=Strict`, scoped to `/api/admin`, and `Secure` for HTTPS.
Sessions expire eight hours after creation. The database stores a keyed digest
of each random token and checks expiry on every authenticated request. Logout
deletes the presented session. Successful login also prunes expired rows.

The database admits five sign-in attempts per minute across all API instances.
Rejected origins and malformed bodies consume no attempts. A 429 response
includes `Retry-After: 60`. Any one client can exhaust this shared budget and
temporarily block new sign-ins. At public ingress, apply per-client limits to
the login endpoint using peer identity verified by the proxy. A request to a
protected controller requires a live session, and both login and logout remain
reachable without one.
