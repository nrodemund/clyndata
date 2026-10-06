# config/

This folder holds all clyndata configuration. See
[docs/configuration.md](../docs/configuration.md).

| File | Purpose | In git |
| --- | --- | --- |
| `clyndata.json` | bootstrap config (defaults for minimal mode) | yes |
| `local.json` | local overrides, deep-merged over `clyndata.json` | no |
| `clyndata.config.sqlite` | default config store, created on first start | no |
| `profiles/*.json` | data-model profiles shipped with clyndata | yes |

Move the folder with `CLYNDATA_CONFIG_DIR=/etc/clyndata` or `--config <dir>`.
