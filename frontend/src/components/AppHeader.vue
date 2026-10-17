<script setup lang="ts">
import { computed } from 'vue';
import { useSessionStore } from '@/stores/session';
import type { AccessLevel } from '@/api/client';

const session = useSessionStore();
const canStudio = computed(() => ['admin', 'superadmin'].includes(session.session?.maxLevel ?? ''));
const initials = computed(() => (session.user ?? '?').slice(0, 2).toUpperCase());
const normal = computed(() => (session.session?.maxLevel === 'viewer' ? 'viewer' : 'contributor'));

function onLevel(event: Event) {
  const value = (event.target as HTMLSelectElement).value;
  session.setMode(value ? (value as AccessLevel) : null);
}
</script>

<template>
  <header class="header" :class="{ config: session.configMode }">
    <RouterLink to="/" class="brand">
      <span class="logo"><FaIcon icon="wave-square" /></span>
      <span class="name">clyndata</span>
    </RouterLink>
    <nav>
      <RouterLink to="/" :class="{ active: $route.path === '/' || $route.path.startsWith('/datasources') }">
        <FaIcon icon="hospital-user" /><span>Patients</span>
      </RouterLink>
      <RouterLink v-if="canStudio" to="/studio/items" active-class="active"><FaIcon icon="cubes" /><span>Item Studio</span></RouterLink>
      <RouterLink to="/system" active-class="active"><FaIcon icon="server" /><span>System</span></RouterLink>
    </nav>
    <div class="right">
      <label v-if="session.elevatedLevels.length" class="mode" :title="session.configMode ? 'Config mode is active' : 'Enter config mode'">
        <FaIcon :icon="session.configMode ? 'lock-open' : 'lock'" />
        <select :value="session.configMode ? session.session?.activeLevel : ''" aria-label="Access level" @change="onLevel">
          <option value="">{{ normal }}</option>
          <option v-for="l in session.elevatedLevels" :key="l" :value="l">{{ l }}</option>
        </select>
      </label>
      <span class="avatar" :title="session.user ?? ''">{{ initials }}</span>
    </div>
  </header>
</template>

<style scoped>
.header {
  position: sticky; top: 0; z-index: 50; display: flex; align-items: center; gap: 1.5rem;
  padding: 0.6rem 1.5rem; background: var(--cd-glass); backdrop-filter: saturate(160%) blur(14px);
  -webkit-backdrop-filter: saturate(160%) blur(14px); border-bottom: 1px solid var(--cd-border);
  transition: box-shadow 0.3s;
}
.header.config { box-shadow: inset 0 -2px 0 var(--cd-config), 0 6px 24px -14px var(--cd-config); }
.brand { display: flex; align-items: center; gap: 0.55rem; font-weight: 750; font-size: 1.12rem; color: var(--cd-text); letter-spacing: -0.03em; }
.logo { display: grid; place-items: center; width: 2rem; height: 2rem; border-radius: 9px; background: var(--cd-grad); color: #fff; box-shadow: 0 4px 14px -4px color-mix(in srgb, var(--cd-accent-2) 60%, transparent); }
.name { background: var(--cd-grad); -webkit-background-clip: text; background-clip: text; color: transparent; }
nav { display: flex; gap: 0.25rem; flex: 1; }
nav a { display: flex; align-items: center; gap: 0.5rem; padding: 0.4rem 0.8rem; border-radius: 9px; color: var(--cd-muted); font-weight: 500; transition: background 0.15s, color 0.15s; }
nav a:hover { color: var(--cd-text); background: color-mix(in srgb, var(--cd-text) 5%, transparent); }
nav a.active { color: var(--cd-accent); background: color-mix(in srgb, var(--cd-accent) 11%, transparent); }
.right { display: flex; align-items: center; gap: 0.9rem; }
.mode { display: flex; align-items: center; gap: 0.45rem; padding: 0.15rem 0.2rem 0.15rem 0.65rem; border-radius: 999px; border: 1px solid var(--cd-border); background: var(--cd-surface); color: var(--cd-muted); font-size: 0.85rem; }
.config .mode { border-color: var(--cd-config); color: var(--cd-config); }
.mode select { border: none; background: transparent; padding: 0.2rem 0.4rem; font-weight: 600; color: inherit; box-shadow: none; }
.avatar { display: grid; place-items: center; width: 2rem; height: 2rem; border-radius: 50%; background: var(--cd-grad); color: #fff; font-size: 0.75rem; font-weight: 700; letter-spacing: 0.02em; }
@media (max-width: 720px) {
  .header { gap: 0.75rem; padding: 0.5rem 1rem; }
  nav a span, .name { display: none; }
}
</style>
