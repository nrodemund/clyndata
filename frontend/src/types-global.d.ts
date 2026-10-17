import type ElementRenderer from './viewengine/ElementRenderer.vue';
import type { FontAwesomeIcon } from '@fortawesome/vue-fontawesome';

declare module 'vue' {
  interface GlobalComponents {
    CdElement: typeof ElementRenderer;
    FaIcon: typeof FontAwesomeIcon;
  }
}
export {};
