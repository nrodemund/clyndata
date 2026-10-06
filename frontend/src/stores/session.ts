import { defineStore } from 'pinia';
import { ref } from 'vue';
import { api, setToken } from '@/api/client';

export const useSessionStore = defineStore('session', () => {
  const user = ref<string | null>(null);

  async function ensureSession() {
    if (user.value) return;
    const session = await api.login();
    setToken(session.token);
    user.value = session.user;
  }

  return { user, ensureSession };
});
