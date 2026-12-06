import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'
import PositionStudioView from '@/views/PositionStudio.vue'
import AreaControlView from '@/views/AreaControlView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    { path: '/position', name: 'position-studio', component: PositionStudioView },
    { path: '/area', name: 'area-control', component: AreaControlView },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
