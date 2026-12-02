#!/usr/bin/env bash
# Sets up certificate renewal that works while nginx runs.
#
# certbot writes the file Let's Encrypt asks for into WEBROOT; the nginx
# container serves that folder on port 80 (nginx.conf, docker-compose.yml).
# After every renewal nginx reloads its certificate, without downtime.
#
# Run once on the server, as root, after deploying the nginx.conf and
# docker-compose.yml that mount WEBROOT:  sudo ./scripts/setup-certbot-renew.sh
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "This script must be run as root. Use sudo or run as root."
  exit 1
fi

DOMAIN="jost.business"
WORKDIR="/home/projects/jost-business"
WEBROOT="/var/www/certbot"
CERTBOT="$(command -v certbot)"
HOOK="/etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh"
SERVICE_PATH="/etc/systemd/system/certbot-renew.service"
TIMER_PATH="/etc/systemd/system/certbot-renew.timer"

# 1. nginx serves the webroot
mkdir -p "$WEBROOT/.well-known/acme-challenge"
cd "$WORKDIR"
docker compose up -d nginx

probe="probe-$(date +%s)"
echo "ok" > "$WEBROOT/.well-known/acme-challenge/$probe"
if ! curl -fsS "http://$DOMAIN/.well-known/acme-challenge/$probe" > /dev/null; then
  rm -f "$WEBROOT/.well-known/acme-challenge/$probe"
  echo "nginx does not serve $WEBROOT yet. Deploy the current nginx.conf and docker-compose.yml first."
  exit 1
fi
rm -f "$WEBROOT/.well-known/acme-challenge/$probe"
echo "nginx serves the webroot."

# 2. Reload nginx after every renewal (a reload keeps it running)
mkdir -p "$(dirname "$HOOK")"
cat > "$HOOK" <<HOOK_SCRIPT
#!/bin/sh
docker compose -f $WORKDIR/docker-compose.yml exec -T nginx nginx -s reload
HOOK_SCRIPT
chmod 755 "$HOOK"

# 3. Switch the renewal from standalone (needs port 80 for itself, which nginx
#    has) to webroot. This fetches a fresh certificate once and saves the
#    method in /etc/letsencrypt/renewal/$DOMAIN.conf for every renewal after.
"$CERTBOT" certonly --webroot -w "$WEBROOT" -d "$DOMAIN" --cert-name "$DOMAIN" \
  --force-renewal --non-interactive
# The hooks in renewal-hooks/deploy only run for 'certbot renew', not for this
# certonly: load the new certificate by hand this once
"$HOOK"

# 4. Try a renewal without saving anything
"$CERTBOT" renew --dry-run

# 5. Check twice a day; certbot only renews in the last 30 days
cat > "$SERVICE_PATH" <<SERVICE
[Unit]
Description=Renew Let's Encrypt certificates (nginx reloads through the deploy hook)

[Service]
Type=oneshot
ExecStart=$CERTBOT renew --quiet
SERVICE

cat > "$TIMER_PATH" <<'TIMER'
[Unit]
Description=Renew Let's Encrypt certificates twice a day

[Timer]
OnCalendar=*-*-* 03,15:00
RandomizedDelaySec=1h
Persistent=true

[Install]
WantedBy=timers.target
TIMER

systemctl daemon-reload
systemctl enable --now certbot-renew.timer
systemctl list-timers --all | grep certbot || true

echo "Done. The certificate is valid until:"
openssl x509 -noout -enddate -in "/etc/letsencrypt/live/$DOMAIN/fullchain.pem"
