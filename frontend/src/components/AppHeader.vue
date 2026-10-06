<script setup lang="ts">
defineProps<{ user: string | null }>();
</script>

<template>
  <header class="header">
    <RouterLink to="/" class="brand">clyndata</RouterLink>
    <nav>
      <RouterLink to="/">Patients</RouterLink>
      <RouterLink to="/system">System</RouterLink>
    </nav>
    <span class="user">{{ user ?? '—' }}</span>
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
.user {
  color: var(--cd-muted);
  font-size: 0.9rem;
}
</style>
