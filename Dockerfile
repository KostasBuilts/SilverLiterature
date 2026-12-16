# SilverLiterature — application container.
#
# The database is a SQLite file in /app/data. Mount a volume there (compose does)
# so the data outlives the container.

FROM node:24-bookworm-slim

ENV NODE_ENV=production \
    PORT=3000 \
    DB_PATH=/app/data/silverliterature.db

WORKDIR /app

# Copied on their own, before the source. Docker caches this layer, so editing a
# route does not trigger a full reinstall on the next build. bcrypt ships ready
# built for Linux, so no compiler is needed.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY index.js ./
COPY src ./src
COPY public ./public
COPY scripts ./scripts
COPY db ./db

# A new volume mounted on this folder takes its ownership from the image, so it
# has to be handed to the user before switching to it.
RUN mkdir data && chown node:node data

# Running as root inside a container is a needless risk.
USER node

EXPOSE 3000

# Reports the container unhealthy if the app stops answering. Written with node
# because this slim image has neither curl nor wget. The certificate is not
# checked: this only asks whether the app is up.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "const s=process.env.SSL_CERT_FILE?'https':'http';require(s).get(s+'://127.0.0.1:'+process.env.PORT+'/login',{rejectUnauthorized:false},r=>process.exit(r.statusCode<500?0:1)).on('error',()=>process.exit(1))"

# Run node directly, not through npm, so "docker stop" reaches the app and it
# can close the database cleanly.
CMD ["node", "index.js"]
