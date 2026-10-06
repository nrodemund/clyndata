# Admin console

The **admin console** is a small web console served by the **core process** on
its own port. It has **nothing to do with the frontend**. It does not use the
Vue app, the frontend sessions or the views. Its purpose is:

1. **Basic configuration**: inspect the resolved core config (secrets masked),
   connections and data sources, and test connections.
2. **Profiling and statistics of the backend**: module registry, health,
   request rates and latencies, cache hit rates, slow data definitions.

It is **optional**. Production setups configured through the config file or
environment variables can run without it (`admin.enabled: false`).

## Configuration

```json
"admin": {
  "enabled": true,
  "host": "127.0.0.1",       // localhost only by default
  "port": 8090,
  "token": { "env": "CLYNDATA_ADMIN_TOKEN" }   // required as soon as host is not localhost
}
```

- Access is by **admin token** from the core config file. It is independent
  of frontend users, so the console still works when the config store is
  broken.
- It binds to `127.0.0.1` by default. Expose it only on a management network.

## Content

| Page | Shows |
| --- | --- |
| Overview | instance, mode, uptime, config version, overall health |
| Modules | all registered module instances (local + remote): status, version, endpoint, heartbeat, load |
| Requests | per route: count, errors, p50 / p95 / max latency (rolling window) |
| Data | per data definition / data source: executions, latency, rows, timeouts, slow-query list |
| Cache | L1 / L2 size, hit rate, evictions |
| Config | resolved core config, secrets masked; connection test |

## Metrics

Modules record metrics through the core `metrics` service
(`ctx.services.get('metrics')`):

```js
const metrics = ctx.services.get('metrics');
metrics.count('cache.hit');
metrics.timing('route.GET /datasources', ms);
```

The core keeps lightweight in-memory counters and timing summaries. Remote
modules send theirs with their heartbeats. A Prometheus `/metrics` endpoint
on the admin port is planned.

Status: the skeleton serves an overview page and a JSON endpoint
(`/admin/api/stats`) with health and request timings.
