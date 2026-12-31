# Deployment Guide - Jost Business to Contabo

## Prerequisites

- SSH access to Contabo server (167.86.87.165)
- Ubuntu 20.04 LTS running on server
- Domain `jost.business` pointing to server IP in GoDaddy DNS
- Git installed on local machine
- Docker and Docker Compose installed on Contabo server

## Step 1: Prepare Contabo Server

### SSH into your server

```bash
ssh root@167.86.87.165
```

### Update system

```bash
apt-get update && apt-get upgrade -y
```

### Install Docker

**For Ubuntu 22.04+ (recommended):**

```bash
curl -fsSL https://get.docker.com -o get-docker.sh
sh get-docker.sh
```

**For Ubuntu 20.04 (EOL - manual installation):**

```bash
# Install prerequisites
apt-get install -y ca-certificates curl gnupg lsb-release

# Add Docker's official GPG key
mkdir -p /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg

# Set up the stable repository
echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
  $(lsb_release -cs) stable" | tee /etc/apt/sources.list.d/docker.list > /dev/null

# Install Docker
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
```

**Verify Docker installation:**

```bash
if ! command -v docker &> /dev/null; then
    echo "Docker installation failed. Check logs above."
    exit 1
fi

# Add root to docker group (no sudo needed, already root)
usermod -aG docker root

# Test Docker
docker run hello-world
```

### Install Docker Compose

```bash
curl -L "https://github.com/docker/compose/releases/download/v2.20.0/docker-compose-$(uname -s)-$(uname -m)" -o /usr/local/bin/docker-compose
chmod +x /usr/local/bin/docker-compose
docker-compose --version
```

### Install Certbot for SSL/HTTPS

```bash
sudo apt-get install -y certbot python3-certbot-nginx
```

### Install Git

```bash
sudo apt-get install -y git
```

## Step 2: Clone Your Repository to Server

```bash
mkdir -p /home/projects
cd /home/projects
git clone https://github.com/jost-business/jost-business.git jost-business
cd jost-business
```

Production uses the default `/etc/letsencrypt` mount. No Compose override file or extra flags are required.

## Step 3: Set Up SSL Certificates

### Generate self-signed certificate (for testing)

```bash
mkdir -p /home/projects/jost-business/certs
cd /home/projects/jost-business/certs
openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
  -keyout key.pem -out cert.pem \
  -subj "/C=US/ST=State/L=City/O=Organization/CN=jost.business"
```

### Or use Let's Encrypt (recommended for production)

```bash
# First certificate only, before nginx runs; renewals use the webroot (see below)
sudo certbot certonly --standalone -d jost.business
sudo cp /etc/letsencrypt/live/jost.business/fullchain.pem /home/projects/jost-business/certs/cert.pem
sudo cp /etc/letsencrypt/live/jost.business/privkey.pem /home/projects/jost-business/certs/key.pem
sudo chown root:root /home/projects/jost-business/certs/*
sudo chmod 644 /home/projects/jost-business/certs/*
```

## Step 4: Verify DNS Configuration

```bash
nslookup jost.business
```

Should resolve to your server IP: 167.86.87.165

## Step 5: Build and Run Docker Containers

```bash
cd /home/projects/jost-business

# Build all containers
docker compose build

# Start all services
docker compose up -d

# Verify containers are running
docker compose ps

# View logs
docker-compose logs -f
```

## Step 6: Access Your Application

- **Browser:** Open `http://jost.business` (or `https://jost.business`)
- **Public pages:** `https://jost.business/`, `/products`, `/about` (no login, ADR 0020)
- **Finance app:** `http://jost.business/finance/`
- **Playground app:** `http://jost.business/playground/` (admins only)
- **Learn app:** `https://jost.business/learn/` (login needed; installable as an app)
- **Meals app:** `https://jost.business/meals/` (accounts an admin turned it on for; installable as an app)
- **Admin app:** `https://jost.business/admin/` (admins only: accounts, sets, progress)

## Accounts and admins

There is no sign-up. Accounts are managed by admins on the admin page,
`/admin/` (ADR 0013): create one with a first password, make it an admin,
give it the language sets it learns, set a new password, deactivate or
reactivate it, and see how a learner is doing. A deactivated account is
logged out at once and cannot log in; its sets and progress stay. The last
active admin can be neither deactivated nor lose the role.

The first admin, or a new password when no admin can log in any more, comes
from the command line:

```bash
docker compose exec -it api node apps/api/src/cli/create-user.js someone@example.com "Their Name" [--admin]
```

The password needs at least 9 characters, an uppercase letter and a special
character. `--admin` makes the account an admin (ADR 0012): admins edit
trips, capture cards, manage accounts and open the playground; every other
account only sees and learns its sets. Accounts that existed before
migration 013 all became admins, and those that had cards before migration
014 learn Darija.

Deleting an account for good (with its progress and review log; cards stay
with their set) is for the command line only, after typing the e-mail again:

```bash
docker compose exec -it api node apps/api/src/cli/delete-user.js someone@example.com
```

## Meals

The calorie counter (ADR 0021) needs four things once. Until then it deploys
and runs, but suggests nothing.

1. **Food table.** Downloads the Swiss Food Composition Database and fills the
   table; run it again for a new version. Confirmed meals keep their values.

   ```bash
   docker compose exec api node apps/api/src/cli/import-foods.js
   ```

2. **Hosted model.** Create an API key at <https://platform.claude.com> (prepaid
   credits, auto-reload off, a monthly spend limit) and add it to `.env` on the
   server only. Every photo then goes to Anthropic, without name or account:

   ```bash
   MEAL_ESTIMATORS=hosted
   ANTHROPIC_API_KEY=...
   ```

3. **Local model** (needs 7 GB of free memory; optional). In `.env`:

   ```bash
   MEAL_ESTIMATORS=hosted,ollama
   COMPOSE_PROFILES=local-model
   ```

   The running container has no way to the internet, so a temporary one on the
   same volume downloads the model (3.3 GB):

   ```bash
   docker compose create ollama     # makes the volume
   docker run -d --rm --name meals-pull -v jost-business_ollama_data:/root/.ollama ollama/ollama:0.40.26
   docker exec meals-pull ollama pull qwen3.5:4b
   docker stop meals-pull
   ```

4. **Accounts.** On `/admin/`, open the account and tick _Meals_.

`docker compose up -d` applies a change of `.env`. The first model in
`MEAL_ESTIMATORS` fills the page, the others are compared with it; an empty
value turns them all off. A model that is named but not set up is left out,
and the API's log says so at the start.

### Trying another model

Pull it into the volume like the first one (step 3), then measure both on
twenty public photos of meals that were weighed food by food:

```bash
nohup docker compose exec -T api node apps/api/src/cli/evaluate-models.js qwen3-vl:4b-instruct qwen3.5:4b \
  > ~/models.md 2> ~/models.log < /dev/null &
```

It takes up to an hour per local model and goes on when the connection to the
server ends; `docker compose exec api pkill -f evaluate-models` stops it and
sums up what it has. Measure at a quiet time: photos sent through the app wait
longer, and they make the models look slower than they are. `hosted` as a name
measures Claude too, for about half a cent a photo. The model the app uses
is `OLLAMA_MODEL` in `docker-compose.yml`.
`docker exec jost-business-ollama-1 ollama rm <name>` removes one that lost.

A photo keeps the local model busy for about a minute on four of the six
cores. Before building images on a server short of memory: `docker compose stop ollama`, and
`docker compose start ollama` afterwards. Photos sent meanwhile get no estimate
from it.

## Deploying a new version

```bash
cd /home/projects/jost-business
git pull
docker compose up -d --build
# nginx.conf is mounted, not built into an image: compose does not notice
# when it changes. Recreate nginx so it reads the new file.
docker compose up -d --force-recreate nginx
docker compose ps
```

Without the last step nginx keeps its old configuration, and a new app (such
as `/learn/`) falls through to `location /` and gets the public site's 404 page.

Compose leaves the container of a service that is no longer in
`docker-compose.yml` running (`about-me`, replaced by `site`). Once the new
version works, `docker compose up -d --remove-orphans` removes such containers.

## Useful Docker Compose Commands

```bash
# View logs
docker compose logs -f shell
docker compose logs -f finance
docker compose logs -f nginx

# Stop all services
docker compose stop

# Start all services
docker compose start

# Rebuild specific service
docker compose build shell
docker compose up -d shell

# Remove all containers
docker compose down

# Remove volumes (data) as well
docker compose down -v
```

## Data volumes

What lives outside the images and has to be backed up:

| Volume          | Holds                                                                      |
| --------------- | -------------------------------------------------------------------------- |
| `postgres_data` | the database                                                               |
| `photos_data`   | trip photos, served by nginx                                               |
| `learn_data`    | audio of the learning app (sources and card clips), served only by the API |
| `meals_data`    | photos of meals, served only by the API                                    |
| `ollama_data`   | the local model; no backup needed, it can be downloaded again              |

The learning app's rows and its audio belong together: back up `learn_data`
together with the database, or cards point to clips that are missing. The same
goes for `meals_data` and the meals.

## Backup to your own computer

Nothing on the server backs it up. From time to time, copy everything to your
Windows computer by hand; then a copy lives outside the data centre.

### Once

1. OpenSSH client: in PowerShell, `ssh -V` prints a version. If not:
   _Settings > System > Optional features > Add a feature > OpenSSH Client_.
2. `ssh root@167.86.87.165` must log you in. A key saves typing the password
   twice per backup:
   ```powershell
   ssh-keygen -t ed25519                     # Enter for the defaults; a passphrase is fine
   type $HOME\.ssh\id_ed25519.pub | ssh root@167.86.87.165 "cat >> ~/.ssh/authorized_keys"
   ```
3. Scripts from the internet are blocked by default. Allow your own ones:
   ```powershell
   Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
   ```
4. The script is `tools/backup/pull-backup.ps1` in this repo. Copy it to your
   computer (e.g. `Documents\jost-backup\`), or open it on GitHub and save it.
   If Windows marks the downloaded file, run `Unblock-File .\pull-backup.ps1`.
5. BitLocker on the disk it writes to: the backups hold the users' password
   hashes, the photos (of meals too) and the reels' audio.

### Each time

```powershell
cd $HOME\Documents\jost-backup
.\pull-backup.ps1
```

It ends with `Done: C:\Users\<you>\Backups\jost-business\2026-12-13_2130 (12.3 MB)`.
Each backup is one folder with `db.dump` (the database) and `files.tar.gz`
(photos, learning audio and photos of meals). The newest 10 are kept; `-Keep 20` keeps more,
`-Target D:\Backups\jost` writes elsewhere. The server's site keeps running
meanwhile; nothing is stopped.

### Restoring

Replaces what is live. Only after a disaster, and test it once on purpose
before you need it.

```powershell
$backup = "$HOME\Backups\jost-business\2026-12-13_2130"
scp "$backup\db.dump" "$backup\files.tar.gz" root@167.86.87.165:/tmp/
ssh root@167.86.87.165
```

On the server:

```bash
cd /home/projects/jost-business
docker compose exec -T postgres sh -c 'pg_restore -U $POSTGRES_USER -d $POSTGRES_DB --clean --if-exists' < /tmp/db.dump
docker compose exec -T api tar xzf - -C /data < /tmp/files.tar.gz
docker compose restart api
rm /tmp/db.dump /tmp/files.tar.gz
```

To only look into a backup without touching the server: `tar tzf files.tar.gz`
lists the files (Windows 10/11 have `tar`); the database dump needs
`pg_restore --list db.dump`, e.g. in the dev container.

## SSL Certificate Auto-Renewal (Let's Encrypt)

Renewal runs while nginx keeps port 80: certbot writes the challenge file into
`/var/www/certbot`, which the nginx container serves (see `nginx.conf` and the
nginx volumes in `docker-compose.yml`). A deploy hook reloads nginx after every
renewal. Set it up once, after deploying:

```bash
sudo ./scripts/setup-certbot-renew.sh
```

It checks that nginx serves the webroot, switches the renewal to the webroot
method, tries a dry run and installs a timer that checks twice a day.

Check it later with:

```bash
sudo certbot certificates          # expiry date
sudo certbot renew --dry-run       # would the next renewal work?
systemctl list-timers | grep certbot
```

Do not use `certbot --standalone` for renewals: it needs port 80 itself, which
nginx has, so it fails every time.

## Monitoring & Health Checks

Check if all services are healthy:

```bash
curl http://localhost/health
curl https://jost.business/health
```

Check individual app health (on the server itself; these ports only listen on
127.0.0.1, see below):

```bash
curl http://localhost:3000
curl http://localhost:3001
curl http://localhost:3013
curl http://localhost:3003
```

## Open ports

From outside only nginx answers, on 80 and 443. The app containers, the API
and Postgres bind their ports to 127.0.0.1 in `docker-compose.yml`, so nobody
can reach them past nginx (its rate limits, HTTPS and security headers).

Check from your own computer that they are closed:

```bash
curl -m 5 http://167.86.87.165:3005/trips   # must time out or be refused
```

A firewall for everything else (SSH first, so the session stays open):

```bash
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw enable
ufw status
```

Ports Docker publishes are not filtered by ufw, because Docker writes its own
iptables rules. The 127.0.0.1 binding is what keeps the container ports closed.

## Troubleshooting

### Containers keep restarting

```bash
docker-compose logs -f
# Check for build errors or missing dependencies
```

### Port already in use

```bash
# Check what's running on ports
netstat -tulpn | grep LISTEN

# Kill process using port
sudo kill -9 <PID>
```

### DNS not resolving

```bash
# Verify DNS settings in GoDaddy:
# A record: jost.business -> 167.86.87.165

# Test DNS resolution
dig jost.business
nslookup jost.business
```

### Nginx proxy not working

- Check nginx.conf configuration
- Verify containers are on same Docker network
- Check container names in nginx.conf upstream definitions

### A service worker hangs

learn and meals are PWAs: an Angular service worker answers every request in
`/learn/` (or `/meals/`; what follows works for it the same way). A browser that crashed or was killed during an update can leave it
stuck: the tab loads forever, only that app is affected (the others have no
worker).

**Stuck "activating"** (DevTools → Application → Service workers shows it
activating, a newer version "waiting to activate"): only the browser can
help, nothing the server sends gets past a worker that never finishes
activating. DevTools → Unregister, then delete the `ngsw:/learn/` entries
under Cache storage, or "Clear site data" (also logs out). On a phone: clear
the site's data in the browser settings.

**Active but broken for many visitors** (wrong files, requests that never
answer): serve the kill switch in place of the worker. Browsers fetch it at
their next update check; it deletes learn's caches, unregisters itself, and
learn loads from the network again.

```bash
docker compose cp tools/service-worker-off/ngsw-worker.js learn:/app/dist/ngsw-worker.js
```

The copy lasts until the container is rebuilt: the next
`docker compose up -d --build` brings the normal worker back, which installs
afresh. The playground ships this file in its build for good (it stopped
being a PWA), so old installations of it remove themselves.

### Rebuild and restart everything

```bash
cd /home/projects/jost-business
docker-compose down
docker-compose build --no-cache
docker-compose up -d
```

## Performance Optimization

### Enable compression in Nginx

Already configured in `nginx.conf` with gzip

### Cache static files

Already configured with Nginx caching headers

### Rate limiting

Already configured to prevent abuse

## Security Considerations

- Change default SSH port
- Set up firewall (ufw)
- Regular security updates
- Keep Docker updated
- Use strong SSL certificates
- Monitor logs regularly

## Next Steps

1. Set up continuous deployment (CI/CD)
2. Configure monitoring/alerts
3. Automatic, encrypted off-site backups (today: by hand, see "Backup to your own computer")
4. Implement logging aggregation
5. Add database service if needed
6. Set up email notifications

## Getting Help

- Docker Docs: https://docs.docker.com
- Docker Compose: https://docs.docker.com/compose/
- Nginx: https://nginx.org/en/docs/
- Contabo Support: https://my.contabo.com/support/
