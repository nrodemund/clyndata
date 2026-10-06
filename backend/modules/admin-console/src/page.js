// Self-contained admin page (no frontend build involved).
export const PAGE = /* html */ `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>clyndata admin</title>
<style>
  :root { --bg:#f8fafc; --fg:#0f172a; --muted:#64748b; --line:#e2e8f0; --card:#fff; --ok:#15803d; --bad:#b91c1c; --warn:#b45309; }
  @media (prefers-color-scheme: dark) { :root { --bg:#0b1220; --fg:#e2e8f0; --muted:#94a3b8; --line:#1e293b; --card:#111a2e; --ok:#4ade80; --bad:#f87171; --warn:#fbbf24; } }
  body { margin:0; font:14px/1.45 system-ui,sans-serif; background:var(--bg); color:var(--fg); }
  header { padding:12px 16px; border-bottom:1px solid var(--line); display:flex; gap:16px; align-items:center; flex-wrap:wrap; }
  main { padding:16px; display:grid; gap:16px; grid-template-columns:repeat(auto-fit,minmax(340px,1fr)); }
  section { background:var(--card); border:1px solid var(--line); border-radius:8px; padding:12px 16px; overflow:auto; }
  h1 { font-size:16px; margin:0; } h2 { font-size:13px; text-transform:uppercase; letter-spacing:.04em; color:var(--muted); margin:0 0 8px; }
  table { border-collapse:collapse; width:100%; } td,th { text-align:left; padding:4px 8px 4px 0; border-bottom:1px solid var(--line); font-variant-numeric:tabular-nums; }
  .ok{color:var(--ok)} .down{color:var(--bad)} .degraded{color:var(--warn)} .muted{color:var(--muted)}
  pre { margin:0; font-size:12px; } input,button { font:inherit; }
</style>
</head>
<body>
<header>
  <h1>clyndata admin</h1>
  <span id="status" class="muted">loading…</span>
  <span style="flex:1"></span>
  <label class="muted">token <input id="token" type="password" size="16"></label>
  <button id="refresh">Refresh</button>
</header>
<main>
  <section><h2>Instance</h2><table id="instance"></table></section>
  <section><h2>Modules</h2><table id="modules"></table></section>
  <section><h2>Requests &amp; data (rolling)</h2><table id="timings"></table></section>
  <section><h2>Counters</h2><table id="counters"></table></section>
  <section style="grid-column:1/-1"><h2>Core config (secrets masked)</h2><pre id="config"></pre></section>
</main>
<script>
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c]));
const row = (cells) => '<tr>' + cells.map((c) => '<td>' + c + '</td>').join('') + '</tr>';
try { $('token').value = sessionStorage.getItem('cd-admin-token') || ''; } catch {}
async function get(path) {
  const token = $('token').value;
  try { sessionStorage.setItem('cd-admin-token', token); } catch {}
  const res = await fetch(path, { headers: token ? { authorization: 'Bearer ' + token } : {} });
  if (!res.ok) throw new Error(path + ': HTTP ' + res.status);
  return res.json();
}
async function load() {
  try {
    const [s, config] = await Promise.all([get('/admin/api/stats'), get('/admin/api/config')]);
    $('status').innerHTML = '<span class="' + s.health.status + '">' + s.health.status + '</span> · ' + esc(s.info.instanceId);
    $('instance').innerHTML = [
      ['mode', s.info.mode], ['started', s.info.startedAt], ['uptime', s.process.uptimeSeconds + ' s'],
      ['node', s.process.node], ['rss', Math.round(s.process.memory.rss / 1048576) + ' MB'],
    ].map(([k, v]) => row([k, esc(v)])).join('');
    $('modules').innerHTML = row(['<b>module</b>', '<b>status</b>', '<b>details</b>']) + Object.entries(s.health.modules)
      .map(([name, m]) => { const { status, ...rest } = m; return row([esc(name), '<span class="' + status + '">' + status + '</span>', '<span class="muted">' + esc(JSON.stringify(rest)) + '</span>']); }).join('');
    $('timings').innerHTML = row(['<b>name</b>', '<b>count</b>', '<b>err</b>', '<b>p50 ms</b>', '<b>p95 ms</b>', '<b>max ms</b>']) +
      Object.entries(s.metrics.timings).map(([n, t]) => row([esc(n), t.count, t.errors, t.p50, t.p95, t.max])).join('');
    $('counters').innerHTML = Object.entries(s.metrics.counters).map(([n, v]) => row([esc(n), v])).join('') || row(['<span class="muted">none</span>']);
    $('config').textContent = JSON.stringify(config, null, 2);
  } catch (e) {
    $('status').innerHTML = '<span class="down">' + esc(e.message) + '</span>';
  }
}
$('refresh').onclick = load;
load();
setInterval(load, 5000);
</script>
</body>
</html>`;
