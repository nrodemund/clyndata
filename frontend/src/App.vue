<script setup lang="ts">
import { onMounted } from 'vue';
import AppHeader from '@/components/AppHeader.vue';
import { useSessionStore } from '@/stores/session';

const session = useSessionStore();
onMounted(() => session.ensureSession().catch(() => undefined));
</script>

<template>
  <AppHeader :user="session.user" />
  <main class="content">
    <RouterView />
  </main>
</template>

<style scoped>
.content {
  padding: 1.5rem;
  max-width: 1400px;
  margin: 0 auto;
}
</style>
