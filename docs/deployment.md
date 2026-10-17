# Deployment

clyndata grows from one process to many servers without code changes.

## 1. Minimal (single process, no external services)

```bash
npm install
npm run build:frontend      # optional: gateway then serves frontend/dist
npm start
```

- Config store: `config/clyndata.config.sqlite`
- Cache: in-memory LRU
- Only the target dataset is external.

## 2. Standard (replicated all-in-one instances)

```
            ┌──────── load balancer ────────┐
            ▼               ▼               ▼
      clyndata #1     clyndata #2     clyndata #3     (all modules)
            └───────┬───────┴───────┬───────┘
                 Redis (L2)    PostgreSQL (config store)
```

`config/local.json` (or environment variables) on each node:

```json
{
  "mode": "standard",
  "configStore": { "driver": "postgres", "url": "postgres://…/clyndata_config" },
  "cache": { "l2": { "driver": "redis", "url": "redis://redis:6379" } }
}
```

## 3. Distributed (modules split and scaled on their own)

Example: 2 gateways, 6 content-delivery workers, 2 data-connector nodes close
to the database, plus Python analytics workers.

Gateway node:

```json
{
  "mode": "distributed",
  "modules": {
    "enabled": ["gateway", "session-orchestrator"],
    "content-delivery": { "url": "https://content-delivery.internal:8081" }
  }
}
```

Content-delivery node:

```bash
npm run start:module -- content-delivery,cache,schema-mapping
```

with `"data-connector": { "url": "https://data.internal:8082" }` and the shared `internal.token` (or mTLS).

Modules marked with a `url` are resolved as **remote proxies** by the
service registry. Internal endpoints can sit behind their own load
balancers or a service mesh (Kubernetes services, Consul, …).

## TLS

Serve the gateway over HTTPS (`server.tls`) or behind a TLS-terminating
reverse proxy. Use HTTPS and a token or mTLS for module-to-module calls in
distributed setups (`internal`). Set `tls.required` on database connections.
See [security.md](security.md).

## Secure processing environments

clyndata is meant to run inside isolated environments (e.g. a hospital's
secure processing environment) without internet access:

- All frontend libraries (Vue, uPlot, Plotly) are bundled at build time. No
  CDN or external fonts are used at runtime.
- The backend has no outbound calls except to configured connections.
- Build the frontend and install dependencies outside, then copy the result
  (or container images) in. `npm ci --omit=dev` plus `frontend/dist` is enough
  to run.
- Use only synthetic data (`npm run demo:data`) outside the environment.

## Desktop app (planned)

An Electron shell (`desktop/`, later) loads the same frontend from the
gateway URL and adds native windows (multi-monitor) through a preload bridge.
It does not need separate backend changes.

## Containers (planned)

- One image, `clyndata/backend`. Which modules run is set by
  `CLYNDATA_MODULES__ENABLED`.
- One image, `clyndata/frontend` (static nginx) or a CDN upload.
- A Helm chart / docker-compose with profiles: `minimal`, `standard`,
  `distributed`.

## Operational checklist

- Health: `GET /api/health` (aggregated) and per module.
- script-runner: run without network access (sandbox limit, see [items.md](items.md#code-and-sandboxing)).
- Logs: structured JSON in production (`logging.format = "json"`).
- Metrics: Prometheus endpoint (planned).
- Secrets: environment or secret store, never in `clyndata.json`.
- Database users for read-only connections must be **read-only**; only connections marked `writable` get write rights.
