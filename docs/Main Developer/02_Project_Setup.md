# 02: Project Setup

## Purpose

Get a working local development environment running end to end: Node app + MySQL, migrated and seeded, so you can make a change and see it work before you touch real code.

> **New concept — "local development environment":** a copy of the application running on your own computer, talking to a database also running on your own computer, completely separate from the real system the congregation will eventually use. Nothing you do here affects anyone else.

## Prerequisites

- **Node.js** (LTS version, 20.x or later) — this is the program that actually runs the JavaScript backend code. Check it's installed with `node -v` in your terminal; it should print a version number starting with `v20` or higher.
- **MySQL 8.0+** — the database server. It needs to be running (either on your own machine or reachable over a network) before the app can start.
- **Git**, and access to this repository.

> **New concept — terminal / command line:** a text-based way to run programs, as opposed to clicking icons. Every instruction below that starts with `$` (which you don't type) is meant to be typed into a terminal window and run with Enter.

## Steps

1. **Clone and install.**
   ```bash
   git clone <repo-url>
   cd SilverLiterature
   npm install
   ```
   `git clone` downloads the repository. `npm install` reads the project's `package.json` file (a list of every external library the app depends on — see the "dependency" callout in [01_Role.md](01_Role.md)) and downloads all of them into a `node_modules/` folder. You'll only need to re-run `npm install` when the list of dependencies changes.

2. **Configure environment variables.**

   > **New concept — environment variable:** a named value (like a database password) that lives outside the code itself, so secrets are never typed directly into a file that gets committed to Git. The app reads these at startup.

   Copy `.env.example` to a new file named `.env` and fill in your local MySQL credentials, a random `SESSION_SECRET` (any long random string works locally), and `NODE_ENV=development`. See [../10_Deployment.md](../10_Deployment.md) for the full variable list. **Never commit `.env`** — it's already excluded from Git via `.gitignore`, and that's intentional.

3. **Create the database.**

   Open a MySQL client (e.g., the `mysql` command-line tool, or a GUI like MySQL Workbench/TablePlus if you prefer a visual tool) and run:
   ```sql
   CREATE DATABASE silverliterature_dev CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
   ```
   This is your first line of real SQL. `CREATE DATABASE` does exactly what it says — it makes a new, empty database with the given name. `CHARACTER SET utf8mb4` just tells MySQL to correctly store any language's text (including Greek, given this project's motivating use case) rather than a more limited character set. You don't need to understand SQL syntax deeply yet to run this one command — [05_Database_Implementation.md](05_Database_Implementation.md) builds up SQL from here.

4. **Run migrations.**
   ```bash
   node src/db/migrate.js
   ```
   This runs a small script that creates every table described in [../03_Database_Design.md](../03_Database_Design.md), in order, inside the empty database you just created. It also seeds (pre-fills) the `roles` table and, if a seed script is provided, a starter `admin` user and a single `congregations` row. You only run this once per fresh database — if you run it again, it does nothing (it keeps track of what it already applied).

5. **Start the app.**
   ```bash
   npm run dev
   ```
   This starts the Express server (the program that listens for web browser requests and responds with pages) with auto-reload, meaning it restarts itself automatically whenever you save a code change. Visit the URL it prints (something like `http://localhost:3000`) in your browser and confirm the login page renders.

6. **Log in** with the seeded admin credentials (check the repository's seed script output, or the project's setup notes, for the exact starter credentials — never assume a hardcoded password without checking, since seed credentials are meant to be changed immediately in any real environment).

7. **Run the test suite** to confirm your environment is sound before you start changing anything:
   ```bash
   npm test
   ```
   This runs every automated test in the project (see [../09_Testing.md](../09_Testing.md) for what a test actually is and why they matter) and tells you, in a few seconds, whether everything still works as expected.

## Common Setup Problems

| Symptom | Likely Cause |
|---|---|
| App exits immediately at startup with a config error | A required environment variable is missing — check the message; [`config/env.js`](../01_System_Architecture.md) fails fast and tells you which one. |
| Migration runner errors on a foreign key | Migrations must run in order from an empty schema; don't hand-create tables before running the runner. (A "foreign key" is explained in [05_Database_Implementation.md](05_Database_Implementation.md) — for now, just don't create tables manually.) |
| Login always fails | Confirm you're using the seeded credentials exactly, and that your environment's `bcrypt` cost factor matches what the seed script used (`bcrypt` is the tool that scrambles passwords for storage — see [../06_Security.md](../06_Security.md)). |

## Acceptance Criteria

- You can log in locally, and `npm test` passes with zero setup beyond the steps above.

## Related

- [03_Coding_Standards.md](03_Coding_Standards.md) — before you write your first line of code.
- [../10_Deployment.md](../10_Deployment.md) — the full environment variable reference.
