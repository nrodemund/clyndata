import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { api, setToken, ACCESS_LEVELS, type AccessLevel, type Session } from '@/api/client';

export const useSessionStore = defineStore('session', () => {
  const session = ref<Session | null>(null);

  const user = computed(() => session.value?.user ?? null);
  const configMode = computed(() => session.value?.configMode ?? false);
  /** Levels above the normal level that the user may switch to in config mode. */
  const elevatedLevels = computed<AccessLevel[]>(() => {
    if (!session.value) return [];
    const max = ACCESS_LEVELS.indexOf(session.value.maxLevel);
    return ACCESS_LEVELS.slice(ACCESS_LEVELS.indexOf('editor'), max + 1);
  });

  async function ensureSession() {
    if (session.value) return;
    const { token, ...s } = await api.login();
    setToken(token);
    session.value = s;
  }

  /** The backend enforces the active level; this only mirrors it. */
  async function setMode(level: AccessLevel | null) {
    session.value = await api.setMode(level);
  }

  /** True if the active level is at least `level`. */
  const can = (level: AccessLevel) =>
    !!session.value && ACCESS_LEVELS.indexOf(session.value.activeLevel) >= ACCESS_LEVELS.indexOf(level);

  return { session, user, configMode, elevatedLevels, ensureSession, setMode, can };
});
