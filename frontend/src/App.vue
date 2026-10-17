<script setup lang="ts">
import { onMounted } from 'vue';
import AppHeader from '@/components/AppHeader.vue';
import { useSessionStore } from '@/stores/session';

const session = useSessionStore();
onMounted(() => session.ensureSession().catch(() => undefined));
</script>

<template>
  <AppHeader />
  <main class="content">
    <RouterView v-slot="{ Component, route }">
      <Transition name="page" mode="out-in">
        <component :is="Component" :key="route.path" />
      </Transition>
    </RouterView>
  </main>
</template>

<style scoped>
.content { padding: 1.5rem; max-width: 1480px; margin: 0 auto; }
@media (max-width: 640px) { .content { padding: 1rem; } }
</style>
