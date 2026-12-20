# Deploying the server

One Linux VM with Docker, a domain name pointing at it, and ports 80 and 443 open. The server must run as a single instance.

## 1. Start it
```
git clone https://github.com/redcode333/Hussh.git && cd Hussh
cp server/.env.example server/.env
```
Fill in `server/.env`:
```
SERVER_MASTER_KEY=<output of: openssl rand -hex 32>
ADMIN_PASSWORD_HASH=<see below, keep the single quotes>
ENROLMENT_CODE=<output of: openssl rand -hex 12>
POSTGRES_PASSWORD=<output of: openssl rand -hex 16>
TRUST_PROXY=true
```
The password hash, without installing Node on the VM:
```
docker compose --env-file server/.env build server
docker compose --env-file server/.env run --rm --no-deps server node scripts/hash-password.ts
docker compose --env-file server/.env up -d --wait
curl http://127.0.0.1:8080/healthz
```
Keep a copy of `SERVER_MASTER_KEY` somewhere other than the VM. Without it the database cannot be used.

## 2. HTTPS with Caddy
The server listens on `127.0.0.1:8080` only. Install [Caddy](https://caddyserver.com/docs/install) and write `/etc/caddy/Caddyfile`:
```
hussh.example.com {
    reverse_proxy 127.0.0.1:8080
}
```
`sudo systemctl reload caddy`. Caddy gets and renews the certificate. Watchtower is then at `https://hussh.example.com`.

`TRUST_PROXY=true` lets the server count rate limits per laptop instead of for the proxy. Use it only behind a proxy: without one, anybody can claim any address.

## 3. Backups
Three things: the database, the anchor file (which makes a rewritten audit log detectable) and `server/.env`.
```
docker compose --env-file server/.env exec -T postgres pg_dump -U hussh hussh > hussh.sql
docker compose --env-file server/.env cp server:/data/anchors.log anchors.log
```
Keep them off the VM, and the master key apart from the database copy.

### Restore
Into an empty installation (`server/.env` in place):
```
docker compose --env-file server/.env up -d --wait postgres
docker compose --env-file server/.env exec -T postgres psql -q -v ON_ERROR_STOP=1 -U hussh hussh < hussh.sql
docker compose --env-file server/.env create server
docker compose --env-file server/.env cp anchors.log server:/data/anchors.log
docker compose --env-file server/.env run --rm --no-deps -u root server chown node:node /data/anchors.log
docker compose --env-file server/.env up -d --wait
```
Then check Watchtower, Audit log, "Verify chain".

## 4. Rotating SERVER_MASTER_KEY
The key seals the organisation's own key, the judge's API key and the company words. Rotating it re-seals them; laptops and fingerprints are not affected. Back up first.
```
export NEW_SERVER_MASTER_KEY=$(openssl rand -hex 32)
docker compose --env-file server/.env stop server
docker compose --env-file server/.env run --rm -e NEW_SERVER_MASTER_KEY server node scripts/rotate-key.ts
sed -i "s/^SERVER_MASTER_KEY=.*/SERVER_MASTER_KEY=$NEW_SERVER_MASTER_KEY/" server/.env
docker compose --env-file server/.env up -d --wait
```
If it is interrupted, run it again with the same new key. A leaked key together with a leaked database also exposes the organisation key; rotating does not change that one.

## 5. Enrolling laptops
1. Install `Hussh-Setup-0.1.0.exe` (no admin rights; SmartScreen: More info → Run anyway).
2. Tray icon, Settings. Server address `https://hussh.example.com`, enrolment code, "Register this laptop".
3. Optional: "Start Hussh when I sign in" and "Install Agent Guard for Claude Code".

The laptop count shows in Watchtower's sidebar. Changing `ENROLMENT_CODE` (then `up -d`) stops new registrations with the old one; registered laptops keep working. There is no way yet to remove a single laptop.

## Updating
```
git pull && docker compose --env-file server/.env up -d --build --wait
```
There are no database migrations yet: read `CHANGELOG.md` first.
