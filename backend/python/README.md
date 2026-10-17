# Python modules (optional)

Some workloads suit Python better: clinical scores (SOFA, APACHE), analytics,
NLP on notes, ML inference. They run as **separate services** and implement the
clyndata module contract over HTTP, so the Node runtime treats them as
**remote modules**:

| Endpoint | Purpose |
| --- | --- |
| `GET /health` | `{ "status": "ok" \| "degraded" \| "down" }` |
| `POST /internal/v1/services/<service>/<method>` | body `{ "args": [...] }` → `{ "result": ... }` |

Register one in `config/clyndata.json`:

```json
{ "modules": { "scores": { "url": "http://scores.internal:8090" } } }
```

Node modules then call it like a local one: `ctx.services.get('scores').sofa(patientId)`.

Layout (skeleton):

```
python/
├── pyproject.toml
└── clyndata_py/
    ├── __init__.py
    └── module.py      minimal contract server (stdlib only)
```

Run the example: `python -m clyndata_py.module --port 8090`.
