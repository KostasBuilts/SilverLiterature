# Running the app in a container

MySQL stays on the host. Only the web app is containerised, so you can rebuild,
replace or delete the container as often as you like and the data is never at
risk.

```
┌─────────── host machine ───────────┐
│                                    │
│   MySQL  :3306                     │
│      ▲                             │
│      │ host.docker.internal        │
│   ┌──┴──────────────────────┐      │
│   │ container               │      │
│   │   SilverLiterature :3000│◄─────┼── browser
│   └─────────────────────────┘      │
└────────────────────────────────────┘
```

## 1. Let MySQL accept connections from the container

This is the step that catches people out. A container is not "localhost" as far
as MySQL is concerned — it arrives looking like a machine on the network, and a
default MySQL install refuses that twice over.

**Listen beyond localhost.** Most installs bind to `127.0.0.1`, which nothing
outside the host can reach. In `my.cnf` (`/etc/mysql/my.cnf`,
`/etc/my.cnf`, or `$(brew --prefix)/etc/my.cnf` on macOS):

```ini
[mysqld]
bind-address = 0.0.0.0
```

Then restart MySQL. Check it took effect:

```bash
ss -lntp | grep 3306      # Linux
lsof -nP -iTCP:3306 -sTCP:LISTEN   # macOS
```

You want `0.0.0.0:3306`, not `127.0.0.1:3306`.

> Binding to `0.0.0.0` means anything that can reach the machine can reach
> MySQL. On a development VM that is fine. On anything exposed to a wider
> network, either bind to the Docker bridge address only (`172.17.0.1` by
> default on Linux) or put a firewall rule in front of port 3306.

**Let the user in from outside.** A grant for `'user'@'localhost'` will not
match a connection from a container. Create the account for any host:

```sql
CREATE DATABASE IF NOT EXISTS silverliterature
  CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

CREATE USER 'silverliterature'@'%' IDENTIFIED BY 'a-strong-password';
GRANT ALL PRIVILEGES ON silverliterature.* TO 'silverliterature'@'%';
FLUSH PRIVILEGES;
```

Use a real password and put the same one in `.env`. `'%'` means "from anywhere";
to be stricter, use the Docker subnet instead, e.g. `'silverliterature'@'172.%'`.

## 2. Load the schema

```bash
mysql -u silverliterature -p silverliterature < db/schema.sql
```

## 3. Configure

```bash
cp .env.example .env
```

Fill in `DB_NAME`, `DB_USER`, `DB_PASSWORD`, and generate a session secret:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Leave `DB_HOST` as it is — compose overrides it with `host.docker.internal`
automatically.

## 4. Start it

```bash
docker compose up -d --build
docker compose logs -f
```

Open `http://localhost:3000`. From another machine, use the host's IP address.

## 5. Create the first administrator

```bash
docker compose exec app npm run create-admin
```

It asks for a username and password at the prompt.

## Everyday commands

| What | Command |
|---|---|
| Start | `docker compose up -d` |
| Stop | `docker compose down` |
| Rebuild after a code change | `docker compose up -d --build` |
| Logs | `docker compose logs -f` |
| Check the database connection | `docker compose exec app npm run test:connection` |
| Check the schema matches the code | `docker compose exec app sh -c 'echo skip'` (run `db/check-schema.sql` against MySQL on the host instead) |
| A shell inside the container | `docker compose exec app sh` |

## When it will not connect

Run the built-in check first — it reports the real error rather than a blank page:

```bash
docker compose exec app npm run test:connection
```

| Message | Cause |
|---|---|
| `ECONNREFUSED` | MySQL is not listening beyond localhost. See step 1. |
| `ETIMEDOUT` | A firewall is blocking 3306, or `host.docker.internal` does not resolve. On Linux confirm the `extra_hosts` line in `docker-compose.yml` is present. |
| `Access denied for user` | The grant is for `@'localhost'` only. See step 1. |
| `Unknown database` | The database has not been created, or `DB_NAME` is wrong. |
| `ER_NOT_SUPPORTED_AUTH_MODE` | An older client against MySQL 8's default auth. `mysql2` handles this, so it usually means something else is connecting — check you are not pointing at an old MSSQL setting. |

To see what the container can actually reach:

```bash
docker compose exec app sh -c "getent hosts host.docker.internal"
```

## A note on time

The container runs in UTC, and the app stores every timestamp in UTC
deliberately. Dates shown in the app are UTC, which may differ from your local
clock by a few hours. That is intended — it keeps a timestamp meaning the same
thing no matter which machine reads it.
