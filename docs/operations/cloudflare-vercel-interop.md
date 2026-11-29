# Cloudflare ↔ Vercel coexistence

**Status:** code scaffold in-repo; dashboard wiring is owner-gated  
**Primary app host:** Vercel Next.js (`mapableau-new`)  
**Edge layer:** Cloudflare Worker `mapable` (`workers/mapable`)

## Roles

| Surface                         | System                      | Responsibility                                                          |
| ------------------------------- | --------------------------- | ----------------------------------------------------------------------- |
| App, auth, APIs, DB             | Vercel                      | Canonical Next.js runtime                                               |
| Edge proxy / edge-native probes | Cloudflare Worker `mapable` | `/_edge/*` + reverse proxy to Vercel                                    |
| DNS for apex (current)          | Owner-controlled            | May stay on Vercel; Worker can use `*.workers.dev` or a subdomain first |

This is **not** an OpenNext / full Cloudflare Pages migration. The Next app stays on Vercel.

## Header contract

When the Worker proxies to Vercel it strips any client-supplied `x-mapable-*`
headers, then sets:

| Header                | Value                              |
| --------------------- | ---------------------------------- |
| `x-mapable-edge`      | `cloudflare`                       |
| `x-mapable-edge-colo` | CF colo (when available)           |
| `x-mapable-client-ip` | Visitor IP from `CF-Connecting-IP` |
| `x-mapable-edge-auth` | Shared secret (when configured)    |
| `x-forwarded-for`     | Same visitor IP                    |
| `x-forwarded-host`    | Host the client used on the Worker |
| `host`                | Host of `ORIGIN_URL` (Vercel)      |

Next helpers: `lib/edge/cloudflare-headers.ts`  
`getClientIp` trusts `x-mapable-client-ip` **only** when `MAPABLE_EDGE_PROXY_SECRET`
matches on both sides. Otherwise it uses platform IP headers
(`x-vercel-forwarded-for` / `x-real-ip` / `x-forwarded-for`).

Path safety: the Worker builds the upstream URL by assigning `pathname`/`search`
onto the configured origin; protocol-relative paths (`//…`) return `400`.

## Smoke endpoints

| URL                    | Where it runs                                     |
| ---------------------- | ------------------------------------------------- |
| `GET /_edge/health`    | Cloudflare only                                   |
| `GET /_edge/whoami`    | Cloudflare only (colo / country)                  |
| `GET /api/health/edge` | Vercel (reports `viaCloudflareEdge` when proxied) |
| `GET /api/health/live` | Vercel (existing liveness)                        |

## Owner: Workers Builds settings

Worker ID: `2c18bddb849d4ac392baba90a8fadcda` (script name `mapable`).

**Preferred Builds settings (dashboard → Worker `mapable` → Builds):**

1. Builds **root directory:** `workers/mapable`
2. **Build command:** `npm ci` (or `npm install`)
3. **Deploy command:** `npx wrangler deploy` (or `npx wrangler versions upload` if using versions)

**Compatibility shim:** root `wrangler.toml` points at `workers/mapable/src/index.ts` so a Builds root of `/` can still deploy the same Worker. Prefer the `workers/mapable` root so Cloudflare stops running the Next `pnpm run build`.

Until Builds is retargeted, GitHub may still show **Workers Builds: mapable** as skipped/failed noise. Options: fix Builds as above, or disconnect GitHub Builds / drop the required check.

## Owner: Worker runtime Variables & Secrets

Set these under **Workers → mapable → Settings → Variables and Secrets** (runtime
bindings the Worker reads via `env.*`). Do **not** put them only in Builds env —
Builds vars are for the CI job, not the deployed Worker. `keep_vars = true` keeps
dashboard runtime vars across `wrangler deploy`.

- `ORIGIN_URL` = a **Vercel-only** HTTPS hostname that is **not** routed to this
  Worker (loop guard returns 508 if hosts match). Prefer:
  - `https://mapableau-new-mapableau.vercel.app`
  - or a production `.vercel.app` alias
  - **Never** use `https://mapable.com.au` (or any host later routed to this Worker)
    as `ORIGIN_URL`
- `MAPABLE_EDGE_PROXY_SECRET` = shared secret (same value on Vercel) so origin
  rate limits can trust Worker-stamped client IPs

## Owner: Vercel

1. Keep Production env complete per [OWNER_ACTION_REQUIRED_OPS.md](../remediation/OWNER_ACTION_REQUIRED_OPS.md) §A — agents must not invent secrets.
2. Set `MAPABLE_EDGE_PROXY_SECRET` to the same value as the Worker secret (required for `viaCloudflareEdge` / trusted edge IP).
3. Optional: set `MAPABLE_EDGE_WORKER_URL` to the public Worker base URL when Vercel needs to call edge-native routes (`/_edge/*`).

## Cutover posture (safe default)

1. Deploy Worker on `*.workers.dev` (or `edge.<domain>`).
2. Leave apex on Vercel; keep `ORIGIN_URL` on a `*.vercel.app` host forever as the fetch target.
3. Verify `/_edge/health` and proxied `/api/health/edge` (`viaCloudflareEdge: true` with secret set).
4. Only then consider a Cloudflare Route on selected public hostnames — still leave
   `ORIGIN_URL` pointing at the Vercel-only hostname (never the Worker route).

Do not point apex at the Worker until Production Vercel env and origin smoke are green.
The Worker translates browser `Origin`/`Referer` to the upstream host and rewrites
upstream `Location` headers back to the public Worker host.

## Out of scope

- Worker `mapable-worker` (Workers AI demo) and `mapable-agent` — separate scripts; not this Builds pipeline.
- D1 / KV / R2 bindings — none required for the proxy.
- Writing Production secrets from agents.
