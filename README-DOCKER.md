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

A volume is not a backup. The **Backup** page (below) is the easy way. This is
the other way: a copy of the whole database file, user accounts and password
hashes included, written while the app is running and brought out of the
container:

```bash
docker compose exec app node -e "new (require('node:sqlite').DatabaseSync)('data/silverliterature.db').exec(\"VACUUM INTO 'data/backup.db'\")"
docker compose cp app:/app/data/backup.db ./backup.db
docker compose exec app rm data/backup.db
```

## Backup and restore in the app

Administrators have a **Backup** page. It downloads all the data as one file,
and loads such a file back, replacing the data. User accounts and passwords are
never in a backup, so loading one cannot change who can sign in.

Before a restore, the app saves a copy of the whole database in the `backups`
folder of the data volume (`/app/data/backups`), and keeps the newest five. To
undo a restore, stop the app and copy one of them over `silverliterature.db`.

A backup file holds names, addresses and phone numbers. Keep it private.

## Moving data from SQL Server

On the Windows machine that can reach SQL Server:

```powershell
npm install
npm run export:sqlserver
```

It signs in as your Windows account, only reads from SQL Server, and writes
`data/backups/sqlserver-<date>.json`. That folder is ignored by git. Options:
`--server host,port`, `--database name`, `--out file`.

Then sign in to the app as an administrator, open **Backup**, and load the file.
Everything is loaded except user accounts, so add the people who need to sign in
on the **Users** page. Use the same usernames they had in SQL Server and the
packages they prepared are linked to them. Any package whose preparer has no
account here is shown as prepared by the administrator who loaded the file.

There is no export for MySQL. If a MySQL database holds data you need, keep it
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
