import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import { router } from './router';
import './styles.css';
import ElementRenderer from './viewengine/ElementRenderer.vue';
import { registerBuiltinElements } from './viewengine/elements';

registerBuiltinElements();

const app = createApp(App).use(createPinia()).use(router);
// <CdElement> renders any configured element; registered globally so containers can recurse.
app.component('CdElement', ElementRenderer);
app.mount('#app');
