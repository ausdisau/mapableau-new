# Worker `mapable` — Cloudflare edge proxy for Vercel

Vercel remains the primary Next.js host. This Worker is the Cloudflare edge
layer that **coexists** with that origin: native `/_edge/*` routes stay on
Cloudflare; everything else reverse-proxies to `ORIGIN_URL`.

## Local

```bash
cp .dev.vars.example .dev.vars
# edit ORIGIN_URL
npm install
npm run dev
```

## Deploy (after Builds root is `workers/mapable`)

```bash
npm install
npx wrangler deploy
```

Set `ORIGIN_URL` in the Cloudflare dashboard (Worker → Settings → Variables).
Do not put production secrets in `wrangler.toml`.

## Smoke

```bash
curl -sS https://<worker-host>/_edge/health
curl -sS https://<worker-host>/api/health/edge   # via proxy → Vercel
```

See [docs/operations/cloudflare-vercel-interop.md](../../docs/operations/cloudflare-vercel-interop.md).
