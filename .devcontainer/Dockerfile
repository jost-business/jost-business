# Development image: everything the repo needs, so the host needs nothing
# but Docker. Same Node major as CI and the production images.
# Debian rather than Alpine: Playwright's Chromium needs glibc.
# Build context is the repo root (see devcontainer.json).
FROM node:26-bookworm

# Same major as the postgres image in docker-compose.yml
ARG POSTGRES_MAJOR=17

# Tools, ffmpeg for the learn app's audio, and PostgreSQL from its own
# repository (Debian's is older than production). The repository key comes
# over HTTPS from postgresql.org, as in its official instructions; apt reads
# the armored .asc directly, so gnupg is not needed.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git less procps ffmpeg \
  && install -d /usr/share/postgresql-common/pgdg \
  && curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
  && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
  && apt-get update \
  && apt-get install -y --no-install-recommends postgresql-${POSTGRES_MAJOR} \
  && rm -rf /var/lib/apt/lists/*

ENV PATH="/usr/lib/postgresql/${POSTGRES_MAJOR}/bin:${PATH}"

# Chromium's system libraries for the Playwright version in the lockfile, the
# same one `npm ci` installs and `npx playwright install chromium` fetches a
# browser for. Its own layer: only a lockfile change rebuilds it.
COPY package-lock.json /tmp/package-lock.json
RUN version=$(node -p "require('/tmp/package-lock.json').packages['node_modules/@playwright/test'].version") \
  && apt-get update \
  && npx -y "playwright@${version}" install-deps chromium \
  && rm -rf /var/lib/apt/lists/* /root/.npm /tmp/package-lock.json

# Folders that get named volumes, and ~/.config itself. Created here and owned
# by `node`, so a new volume starts with the right owner (Docker copies it from
# the image). `install -d` gives only the last folder the owner, hence each one.
RUN install -d -o node -g node \
  /home/node/.claude \
  /home/node/.config \
  /home/node/.config/gh \
  /home/node/pgdata \
  /data/photos

COPY .devcontainer/start-postgres.sh /usr/local/bin/start-postgres
RUN chmod 755 /usr/local/bin/start-postgres

USER node
