# Local infrastructure

This repository is an independent Node 24 API. It serves `/api/*`; the client repository serves the storefront. The templates build images locally and contain no registry login, publishing, remote creation, or deployment steps.

## Run on the host

Use Node 24 and this repository's lockfile:

```powershell
Copy-Item .env.example .env
npm ci
npm run build
npm run db:migrate
npm start
```

The host scripts load `.env`. The default API address is `http://127.0.0.1:3000`; `GET /api/health` returns `{"status":"ok"}`. `HOST` and `PORT` control the listener. Startup also applies the selected database's migrations, so `db:migrate` is useful for running them explicitly before starting the API.

SQLite is the default driver. `DATA_DIRECTORY=./data` stores `vieux-fou.sqlite` outside public files. For a host PostgreSQL instance, set `DATABASE_DRIVER=postgres`, provide `DATABASE_URL` with that instance's host/credentials/database, then run the same migration and startup commands. `DB_POOL_SIZE` defaults to 10. `CORS_ORIGINS` is a comma-separated allowlist; its local defaults cover http://localhost:3001 and http://127.0.0.1:3001. The storefront proxies /api to this internal server.

## Run the API container with SQLite

Use Docker with Linux containers and Docker Compose 2.20 or newer. From this repository:

```powershell
Copy-Item .env.example .env
docker compose config
docker compose up --build -d
docker compose ps
```

The container runs as the `node` user, listens on `0.0.0.0:3000` internally, and publishes only `127.0.0.1:3000` on the host. Set `API_PORT` to change the published host port. The image healthcheck calls `/api/health`. The `sqlite-data` named volume is mounted at `/app/data`; container replacement keeps its contents. Host `./data` and the Docker volume are separate datasets.

`docker compose down` stops and removes containers while retaining database volumes. `docker compose down --volumes` also removes those volumes and their data.

## Opt in to PostgreSQL

In the copied `.env`, change these values; the URL below matches the local placeholder credentials in the example:

```dotenv
DATABASE_DRIVER=postgres
DATABASE_URL=postgres://vieux_fou:local_compose_password@postgres:5432/vieux_fou
```

Then run:

```powershell
docker compose --profile postgres config
docker compose --profile postgres up --build -d
docker compose ps
```

The profile starts `postgres:17-alpine`, waits for `pg_isready`, and starts the API against it. SQLite does not require PostgreSQL or its profile. The PostgreSQL container uses its own `postgres-data` volume and publishes its port only on `127.0.0.1`; `POSTGRES_PORT` changes that host port. The API connects through the Compose service name `postgres` and its internal port 5432. `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB` initialize a fresh database volume, so changing them does not rewrite an existing volume's credentials. Switching drivers selects a different dataset; it does not convert SQLite data.

For host integration tests, point `TEST_DATABASE_URL` at a separate disposable PostgreSQL database, then run `npm run build` followed by `npm run test:postgres`. That command requires the variable and exercises the real PostgreSQL adapter. The CI job creates `vieux_fou_test` with local test credentials for that purpose.

## Backups

For a consistent SQLite volume backup, briefly stop writes and copy the whole data directory outside the repository:

```powershell
New-Item -ItemType Directory -Force ../backups | Out-Null
docker compose stop api
docker compose cp api:/app/data ../backups/server-sqlite
docker compose start api
```

Choose a new backup destination for each snapshot. For the optional PostgreSQL service, create a binary dump inside the container and then copy it; this also avoids PowerShell redirect encoding changes:

```powershell
docker compose --profile postgres exec -T postgres pg_dump -U vieux_fou -d vieux_fou -Fc -f /tmp/vieux-fou.dump
docker compose --profile postgres cp postgres:/tmp/vieux-fou.dump ../backups/vieux-fou.dump
```

Adjust the dump user/database when using different local values. Keep databases, dumps, and `.env` outside Git. The templates provide local HTTP and placeholder credentials; domains, TLS, production credentials, and production backup retention belong to the eventual hosting setup.

## Both repositories together

The optional parent `compose.yaml` assumes sibling `client/` and `server/` checkouts. From their parent directory, run `docker compose up --build -d`. It serves the client at `http://127.0.0.1:3001` by default, proxies `/api` to `http://server:3000`, and gives the API a separate SQLite volume under the `vieux-fou-local` Compose project.

To use PostgreSQL in the combined stack, first configure the server's `.env` as above, then run from the parent directory:

```powershell
docker compose --env-file server/.env --profile postgres config
docker compose --env-file server/.env --profile postgres up --build -d
```

Run one stack at a time when using the default host ports. Each repository's own Compose file remains usable without the sibling checkout.

## CI and verification

`.github/workflows/ci.yml` runs on pull requests, pushes to `main`, and manual dispatch. It installs with `npm ci`, runs lint, types, architecture checks, unit/SQLite tests, OpenAPI consistency, build and HTTP smoke tests, and builds the Docker image without pushing it. A separate job tests PostgreSQL 17. The workflow has only `contents: read` permission and needs no configured secrets. Action major versions were checked against the official [checkout](https://github.com/actions/checkout) and [setup-node](https://github.com/actions/setup-node) READMEs.

The original template preparation verified Compose models while the Linux Docker daemon was unavailable. The 2026-11-02 [quality review](quality-review-2026-11-02.md) subsequently built both images, exercised real Nginx/API/container behavior and ran PostgreSQL 17 integration tests locally. GitHub Actions itself was not dispatched and no image was published. CI now also checks formatting, write admission and real incomplete-request reception.
