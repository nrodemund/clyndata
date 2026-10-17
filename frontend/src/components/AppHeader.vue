<script setup lang="ts">
import { computed } from 'vue';
import { useSessionStore } from '@/stores/session';
import type { AccessLevel } from '@/api/client';

const session = useSessionStore();
const canStudio = computed(() => ['admin', 'superadmin'].includes(session.session?.maxLevel ?? ''));

function onLevel(event: Event) {
  const value = (event.target as HTMLSelectElement).value;
  session.setMode(value ? (value as AccessLevel) : null);
}
</script>

<template>
  <header class="header" :class="{ config: session.configMode }">
    <RouterLink to="/" class="brand">clyndata</RouterLink>
    <nav>
      <RouterLink to="/">Patients</RouterLink>
      <RouterLink v-if="canStudio" to="/studio/items">Item Studio</RouterLink>
      <RouterLink to="/system">System</RouterLink>
    </nav>
    <label v-if="session.elevatedLevels.length" class="mode">
      <span>{{ session.configMode ? 'Config mode' : 'Normal mode' }}</span>
      <select :value="session.configMode ? session.session?.activeLevel : ''" @change="onLevel">
        <option value="">{{ session.session?.maxLevel === 'viewer' ? 'viewer' : 'contributor' }}</option>
        <option v-for="l in session.elevatedLevels" :key="l" :value="l">{{ l }}</option>
      </select>
    </label>
    <span class="user">{{ session.user ?? '—' }}</span>
  </header>
</template>

<style scoped>
.header {
  display: flex;
  align-items: center;
  gap: 2rem;
  padding: 0.75rem 1.5rem;
  background: var(--cd-surface);
  border-bottom: 1px solid var(--cd-border);
}
.header.config {
  border-bottom: 3px solid var(--cd-config);
}
.brand {
  font-weight: 700;
  text-decoration: none;
  font-size: 1.1rem;
}
nav {
  display: flex;
  gap: 1rem;
  flex: 1;
}
nav a {
  color: var(--cd-muted);
  text-decoration: none;
}
nav a.router-link-exact-active {
  color: var(--cd-text);
}
.mode {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  font-size: 0.9rem;
}
.config .mode span {
  color: var(--cd-config);
  font-weight: 600;
}
.user {
  color: var(--cd-muted);
  font-size: 0.9rem;
}
</style>
