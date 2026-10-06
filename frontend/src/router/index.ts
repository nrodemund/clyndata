import { createRouter, createWebHistory } from 'vue-router';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'patients', component: () => import('@/views/PatientListView.vue') },
    {
      path: '/datasources/:dataSource/patients/:patientId',
      name: 'patient',
      component: () => import('@/views/PatientView.vue'),
      props: true,
    },
    { path: '/system', name: 'system', component: () => import('@/views/SystemView.vue') },
  ],
});
