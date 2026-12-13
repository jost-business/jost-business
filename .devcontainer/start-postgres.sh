#!/bin/sh
# Starts the development database inside the dev container (run on every
# container start). The data lives in a volume, so it survives rebuilds.
# Listens on localhost only, and devcontainer.json keeps VS Code from
# forwarding the port to the host.
# User, password and database are all "jost": development values, not secrets.
set -eu

DATA=/home/node/pgdata
ready() { pg_isready --host=localhost --quiet; }

if [ ! -f "$DATA/PG_VERSION" ]; then
  PWFILE=$(mktemp)
  echo jost > "$PWFILE"
  initdb --pgdata="$DATA" --username=jost --pwfile="$PWFILE" --auth=scram-sha-256 --encoding=UTF8 >/dev/null
  rm -f "$PWFILE"
fi

if ! ready; then
  # Stopping the container kills Postgres without a clean shutdown, so a
  # postmaster.pid from the last run is still there. Nothing answers on the
  # port, so it is stale; left in place, its PID could match some other
  # process in the new container and Postgres would refuse to start.
  rm -f "$DATA/postmaster.pid"
  # The log lives outside the volume, so it starts empty with every container
  pg_ctl start --pgdata="$DATA" --log=/tmp/postgres.log --wait \
    -o "-c listen_addresses=localhost -c unix_socket_directories=/tmp" >/dev/null
fi

PGPASSWORD=jost psql --host=localhost --username=jost --dbname=postgres --quiet --tuples-only \
  --command="SELECT 1 FROM pg_database WHERE datname = 'jost'" | grep -q 1 \
  || PGPASSWORD=jost createdb --host=localhost --username=jost jost

echo "Postgres is up: postgres://jost:jost@localhost:5432/jost"
