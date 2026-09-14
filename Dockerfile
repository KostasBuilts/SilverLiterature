# SilverLiterature — application container.
#
# The database is NOT in here. MySQL runs on the host; this image holds only the
# web app, so it can be rebuilt and replaced without the data ever being at risk.
#
# Built in two stages. The first has the compilers bcrypt needs; the second
# keeps only the finished result, so none of that toolchain ships to production.

# ---------------------------------------------------------------------------
# Stage 1 — install dependencies
# ---------------------------------------------------------------------------
FROM node:20-bookworm-slim AS deps

WORKDIR /app

# bcrypt is a native module. Where no prebuilt binary matches this platform it
# is compiled from source, which needs python and a C++ compiler. They stay in
# this stage and never reach the final image.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# Copied on their own, before the source. Docker caches this layer, so editing a
# route does not trigger a full reinstall on the next build.
COPY package*.json ./

# `npm ci` would be preferable, but it demands a lock file and this project has
# none yet. Run `npm install` once locally and commit package-lock.json, then
# this can become `npm ci` for exactly reproducible builds.
RUN npm install --omit=dev --no-audit --no-fund

# ---------------------------------------------------------------------------
# Stage 2 — the image that actually runs
# ---------------------------------------------------------------------------
FROM node:20-bookworm-slim AS runtime

ENV NODE_ENV=production
WORKDIR /app

# The node image ships a non-root `node` user. Running as root inside a
# container is a needless risk: anything that escapes the app would start out
# with far more power than it needs.
COPY --chown=node:node --from=deps /app/node_modules ./node_modules
COPY --chown=node:node package*.json ./
COPY --chown=node:node index.js ./
COPY --chown=node:node src ./src
COPY --chown=node:node public ./public

# Handy to have inside the image for setting up or checking a database.
COPY --chown=node:node scripts ./scripts
COPY --chown=node:node db ./db

USER node

EXPOSE 3000

# Reports the container unhealthy if the app stops answering, so `docker ps`
# and any restart policy can see the difference between running and working.
# Written with node because this slim image has neither curl nor wget.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:'+(process.env.PORT||3000)+'/login',r=>process.exit(r.statusCode<500?0:1)).on('error',()=>process.exit(1))"

CMD ["node", "index.js"]
