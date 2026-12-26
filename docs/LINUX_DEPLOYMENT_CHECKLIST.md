# ContextOS — Ubuntu Linux Docker Deployment Checklist (Stage 7.1)

## 1. Pre-Deployment Security & Secret Rotation

### A. Move Local Google OAuth Secret Out of the Project
Move (do **not** commit or copy into Docker):
```powershell
New-Item -ItemType Directory -Force -Path "$HOME\Documents\contextos-secrets" | Out-Null
Move-Item "E:\Nxtwave\client_secret_*.json" "$HOME\Documents\contextos-secrets\"
```
*(Both `.gitignore` and `.dockerignore` already exclude `client_secret*.json` and `.env`.)*

### B. Rotate Exposed Credentials Before Going Live
1. **Gemini API Key:**
   - Open Google AI Studio → API Keys (`https://aistudio.google.com/apikey`).
   - Delete/revoke the previously shared key.
   - Create a new API key and place it only in the server's `.env` (`GEMINI_API_KEY=...`).
2. **Google OAuth 2.0 Credentials:**
   - Open Google Cloud Console → APIs & Services → Credentials.
   - Open your OAuth 2.0 Client ID → **Reset Secret** (or create a new Web Application Client ID for production).
   - Add your production origin to **Authorized JavaScript origins** (e.g., `https://contextos.yourdomain.com`).
   - Copy only the public `GOOGLE_CLIENT_ID` into the server's `.env` (ContextOS backend uses ID-token verification and does **not** require `client_secret`).

### C. Generate Strong Production Secrets (Run on Server)
Never store real values in Git or documentation:
```bash
# SECRET_KEY (>=32 chars, recommended 64+)
python3 -c "import secrets; print(secrets.token_urlsafe(48))"

# POSTGRES_PASSWORD
python3 -c "import secrets; print(secrets.token_urlsafe(24))"

# DEFAULT_ADMIN_PASSWORD (>=12 chars)
python3 -c "import secrets; print(secrets.token_urlsafe(20))"
```

---

## 2. Ubuntu 22.04 / 24.04 Server Setup

### Install Docker Engine & Compose Plugin
```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] \
  https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker $USER
```
Log out and back in, then confirm: `docker --version && docker compose version`.

### Configure UFW Firewall (Only SSH + HTTP + HTTPS)
```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status
```
*Do **not** open `5432` (PostgreSQL), `6379` (Redis), or `8000` (FastAPI).*

---

## 3. Environment & Persistent Storage Setup

1. Clone or copy project files to `/opt/contextos` (excluding `.env`, `client_secret*.json`, and `backend/data/`).
2. Create `/opt/contextos/.env` with `chmod 600 /opt/contextos/.env`:
   - `APP_ENV=production`
   - `DEBUG=false`
   - `APP_PORT=8080`
   - `CORS_ORIGINS=https://contextos.yourdomain.com`
   - `SECRET_KEY=<generated>`
   - `POSTGRES_DB=contextos`
   - `POSTGRES_USER=contextos`
   - `POSTGRES_PASSWORD=<generated>`
   - `DEFAULT_ADMIN_EMAIL=<your-admin-email>`
   - `DEFAULT_ADMIN_PASSWORD=<generated>`
   - `LLM_PROVIDER=gemini`
   - `GEMINI_API_KEY=<rotated-key>`
   - `GEMINI_MODEL=gemini-flash-lite-latest`
   - `GOOGLE_CLIENT_ID=<your-prod-client-id>`
   - `RATE_LIMIT_AUTH_FAIL_CLOSED=true`
   - `TRUSTED_PROXY_IPS=172.16.0.0/12,10.0.0.0/8,127.0.0.1`
3. Bind `frontend` to localhost only if Caddy runs on the same host (set `APP_PORT=127.0.0.1:8080` or adjust `docker-compose.yml` port mapping before exposing publicly).

---

## 4. DNS & HTTPS / TLS Termination (Caddy)

1. Point DNS `A` record for `contextos.yourdomain.com` → server public IPv4.
2. Install Caddy:
   ```bash
   sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl
   curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
   curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
   sudo apt-get update && sudo apt-get install -y caddy
   ```
3. Configure `/etc/caddy/Caddyfile`:
   ```caddyfile
   contextos.yourdomain.com {
       reverse_proxy 127.0.0.1:8080 {
           flush_interval -1
       }
   }
   ```
4. Reload: `sudo systemctl reload caddy`. Caddy automatically provisions TLS certificates and redirects HTTP → HTTPS.

---

## 5. Build, Launch & Live Verification

```bash
cd /opt/contextos
docker compose config
docker compose up --build -d
docker compose ps
```

Verify all of the following (see `docs/DEPLOYMENT_AND_BACKUP.md` for full commands):
- `GET https://contextos.yourdomain.com/health` returns `"status": "ok"` and `"rate_limiter": {"configured": true, "connected": true, "backend": "redis"}`.
- All 4 public demo questions return `HTTP 200` (`gemini` ×3, `verifier` ×1).
- Unauthenticated protected endpoints return `401`.
- 13 rapid demo requests trigger `429` with `X-RateLimit-Backend: redis` and `Retry-After`.
- Stopping `redis` causes `/api/v1/auth/login` to return `503` (fail-closed); restart `redis` afterwards.
- Restarting `postgres` and `backend` preserves uploaded documents and ChromaDB vectors.

---

## 6. Backups & Monitoring

- **Nightly Cron:** Run `pg_dump` and tar backup of `contextos_chroma_data` + `contextos_upload_data` to encrypted off-host storage (e.g., S3 / Backblaze B2).
- **Uptime Monitoring:** Poll `GET https://contextos.yourdomain.com/health` every 60s; alert on non-200 or `connected: false` for Redis.
- **Log Monitoring:** Review `docker compose logs -f backend` for `provider_fallback` warnings or `503` auth errors.
