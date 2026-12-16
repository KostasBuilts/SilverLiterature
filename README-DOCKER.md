# Running the app in a container

The app and its SQLite database run in one container. There is no database
server to install or configure. The database file is kept in a Docker volume,
outside the container, so you can rebuild, replace or delete the container and
the data stays.

## 1. Configure

```bash
cp .env.example .env
```

Set `SESSION_SECRET`. Generate one with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

If you are bringing data over from SQL Server, do that next (see below) before
starting the app.

## 2. Start it

```bash
docker compose up -d --build
docker compose logs -f
```

Open `http://localhost:3000`. From another machine, use the host's IP address.
The tables are created on the first start.

## 3. Create the first administrator

```bash
docker compose exec app npm run create-admin
```

It asks for a username and password at the prompt.

## HTTPS

Point `SSL_KEY_FILE` and `SSL_CERT_FILE` in `.env` at the certificate files on
this machine (see `README-SSL.md`), then add the second compose file:

```bash
docker compose -f docker-compose.yml -f docker-compose.https.yml up -d --build
```

The container runs as an unprivileged user, so on Linux the key file must be
readable by user id 1000.

## Where the data is

In the volume `silverliterature_data`. Stopping, restarting, rebuilding and
`docker compose down` all keep it. **`docker compose down -v` deletes it.**

## Backing up

A volume is not a backup. This writes a consistent copy while the app is
running and brings it out of the container:

```bash
docker compose exec app node -e "new (require('node:sqlite').DatabaseSync)('data/silverliterature.db').exec(\"VACUUM INTO 'data/backup.db'\")"
docker compose cp app:/app/data/backup.db ./backup.db
docker compose exec app rm data/backup.db
```

## Moving data from SQL Server

On the Windows machine that can reach SQL Server, do this **before the
container is first started**. The import signs in as your Windows account and
only reads from SQL Server.

```powershell
npm install
$env:DB_PATH = 'data/import.db'
node scripts/import-from-sqlserver.js
Remove-Item Env:DB_PATH
docker compose build
docker compose run --rm -v "./data/import.db:/import.db:ro" app sh -c "test ! -e data/silverliterature.db && cp /import.db data/silverliterature.db && echo Imported || echo 'A database is already there. Nothing was changed.'"
docker compose up -d
```

There is no importer for MySQL. If a MySQL database holds data you need, keep it
until that has been copied.

## Everyday commands

| What | Command |
|---|---|
| Start | `docker compose up -d` |
| Stop | `docker compose down` |
| Rebuild after a code change | `docker compose up -d --build` |
| Logs | `docker compose logs -f` |
| Check the database | `docker compose exec app npm run test:connection` |
| A shell inside the container | `docker compose exec app sh` |

## A note on time

The app stores and shows every timestamp in UTC, which may differ from your
local clock by a few hours.
