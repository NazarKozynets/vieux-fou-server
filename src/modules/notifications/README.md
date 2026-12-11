# Owner notifications and realtime

Register `NotificationsModule` in the admin module list and call
`attachRealtime(app.getHttpServer(), app.get(RealtimeService))` on the Nest HTTP server.
`GET /api/admin/notifications` lists owner history. `kind`, `q` and `read` filter the items and total.
Search is case-insensitive and literal. Results sort by creation time and ID, newest first by
default. The unread count covers the whole history, including when a filter matches no items.
`PATCH /api/admin/notifications/:id/read` is idempotent.

Use `recordChange` on the transaction client that changes catalog or orders. An optional
notification shares that transaction and uses a globally unique deduplication key within the
store schema. PostgreSQL publishes the invalidations on commit. The dedicated `LISTEN`
connection is one extra connection per API process, independent of the request pool.

The server sends only `{ type }` invalidations. `/api/realtime` sends `catalog.changed`.
`/api/admin/realtime` sends `catalog.changed`, `orders.changed` and `notifications.changed`.
The owner upgrade requires the configured `ADMIN_ORIGIN` and a live `vf_admin_session`
cookie. Logout triggers a cross-process recheck on commit. A live owner session is checked
before delivery and every five seconds while idle to pick up natural expiry. The server closes the
owner stream if PostgreSQL cannot confirm its session within five seconds.

Use the corresponding HTTP endpoint to read state when the socket opens, after each relevant
invalidation and on reconnect. If the server loses its PostgreSQL listener, it closes the streams
and resubscribes with backoff. The history remains in PostgreSQL even when nobody is connected.
Forward WebSocket Upgrade through the same-origin `/api` proxy. Allow the server's 15-second
heartbeat through long-lived connections.

After a clean build, run `node src/modules/notifications/realtime-smoke.mjs` on disposable
PostgreSQL. The script uses synthetic credentials, a disposable schema and ephemeral loopback ports.
