# ContextOS Production Deployment, Verification & Backup Guide

## 1. Required `.env` Variables (Do Not Commit)
Generate strong secrets before starting Docker Compose:

```bash
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Required variables in `.env`:
- `POSTGRES_DB=contextos`
- `POSTGRES_USER=contextos`
- `POSTGRES_PASSWORD=<strong-random-password>`
- `SECRET_KEY=<>=32-char-random-string>`
- `CORS_ORIGINS=https://your-domain.example` (no `*` wildcards)
- `DEFAULT_ADMIN_PASSWORD=<>=12-char-strong-password>`
- `LLM_PROVIDER=gemini` (and `GEMINI_API_KEY=<key>`)
- `APP_ENV=production`
- `DEBUG=false`
- `RATE_LIMIT_AUTH_FAIL_CLOSED=true`

## 2. Validate & Start Stack
```bash
docker compose config
docker compose up --build -d
docker compose ps
```

Only the `frontend` (Nginx) container exposes a host port (`${APP_PORT:-8080}:8080`). `postgres`, `redis`, and `backend` stay on the internal Docker bridge network.

## 3. Live Verification Checklist (Run on Docker Host)
1. **Health & Redis connectivity:**
   ```bash
   curl -s http://localhost:8080/health
   # Expect: "rate_limiter": {"configured": true, "connected": true, "backend": "redis"}
   ```
2. **Public demo endpoints via Nginx:**
   ```bash
   curl -s http://localhost:8080/api/v1/chat/demo/questions
   curl -s -X POST http://localhost:8080/api/v1/chat/demo \
     -H "Content-Type: application/json" \
     -d '{"question_id":"foreclosure_conflict"}'
   ```
3. **Distributed rate-limit check across workers:**
   Send 13 requests to `POST /api/v1/chat/demo` and verify headers show `X-RateLimit-Backend: redis` and request 13 returns `429` with `Retry-After`.
4. **Fail-closed auth check when Redis is down:**
   ```bash
   docker compose stop redis
   curl -i -X POST http://localhost:8080/api/v1/auth/login \
     -H "Content-Type: application/json" \
     -d '{"email":"nobody@example.com","password":"wrong"}'
   # Expect: HTTP 503
   docker compose start redis
   ```
5. **Streaming SSE check (unbuffered):**
   Verify `POST /api/v1/chat/stream` with a valid Bearer token streams `data: {"type": "token"...}` chunks immediately.

## 4. Backup & Restore

### PostgreSQL
```bash
# Backup
docker compose exec -T postgres pg_dump -U "${POSTGRES_USER:-contextos}" "${POSTGRES_DB:-contextos}" > contextos_pg_backup.sql

# Restore
docker compose exec -T postgres psql -U "${POSTGRES_USER:-contextos}" "${POSTGRES_DB:-contextos}" < contextos_pg_backup.sql
```

### ChromaDB Vector Store & Uploads
```bash
# Backup volumes
docker run --rm -v contextos_chroma_data:/data -v "$(pwd)":/backup alpine \
  tar czf /backup/chroma_backup.tar.gz -C /data .

# Restore volumes
docker run --rm -v contextos_chroma_data:/data -v "$(pwd)":/backup alpine \
  tar xzf /backup/chroma_backup.tar.gz -C /data
```

### Redis Persistence
Redis runs with AOF (`--appendonly yes`) backed by the `redis_data` named volume. Rate-limit counters are ephemeral and safe to lose on full disaster recovery.

## 5. HTTPS / TLS Termination & HTTP→HTTPS Redirect
Do **not** expose port `8080` directly to the public internet. Place a TLS-terminating reverse proxy in front of `frontend:8080`:

- **Option A — Caddy (automatic Let's Encrypt):**
  ```caddyfile
  your-domain.example {
      reverse_proxy 127.0.0.1:8080 {
          flush_interval -1
      }
  }
  ```
  Caddy automatically provisions/renews TLS certificates, redirects HTTP (`:80`) → HTTPS (`:443`), and flushes SSE streams immediately (`flush_interval -1`).
- **Option B — Cloud Load Balancer / Cloudflare:** Terminate TLS at the edge, enforce Always Use HTTPS, restrict origin ingress on `:8080` to the LB/Cloudflare IP ranges, and add those ranges to `TRUSTED_PROXY_IPS`.

## 6. Health Monitoring & Alerting
- Poll `GET /health` every `30s` (must return HTTP `200`, `"status": "ok"`, and `"rate_limiter": {"connected": true, "backend": "redis"}`).
- Alert on elevated `503` responses on `/api/v1/auth/*` (indicates Redis outage under fail-closed mode) or `provider_fallback` warnings in backend structured JSON logs.

## 7. Rollback Procedure
1. Tag each release image before deploying (`docker tag contextos-backend:latest contextos-backend:prev`).
2. If a release fails health checks, restore the previous image tag and restart without touching named volumes:
   ```bash
   docker compose up -d --no-build
   ```
3. Only restore PostgreSQL/ChromaDB backups if a schema or index migration was destructive.
4. Always verify `GET /health` and the 4 public demo questions after rollback.
