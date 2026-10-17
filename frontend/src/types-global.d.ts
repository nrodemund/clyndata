import type ElementRenderer from './viewengine/ElementRenderer.vue';

declare module 'vue' {
  interface GlobalComponents {
    CdElement: typeof ElementRenderer;
  }
}
export {};
