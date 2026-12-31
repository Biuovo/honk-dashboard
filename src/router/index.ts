import { createRouter, createWebHashHistory } from 'vue-router'
import OverviewView from '../views/OverviewView.vue'

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: '/overview' },
    { path: '/overview', name: 'overview', component: OverviewView, meta: { title: '总览', subtitle: '一目了然地掌握网络状态', eyebrow: 'Overview' } },
    { path: '/proxies', name: 'proxies', component: () => import('../views/ProxiesView.vue'), meta: { title: '代理与节点', subtitle: '选择出口，查看延迟与节点状态', eyebrow: 'Proxies' } },
    { path: '/connections', name: 'connections', component: () => import('../views/ConnectionsView.vue'), meta: { title: '实时连接', subtitle: '查看每一条会话及其流量去向', eyebrow: 'Connections' } },
    { path: '/rules', name: 'rules', component: () => import('../views/RulesView.vue'), meta: { title: '路由规则', subtitle: '管理路由、DNS 策略与模拟追踪', eyebrow: 'Rules' } },
    { path: '/dns', name: 'dns', component: () => import('../views/DnsView.vue'), meta: { title: 'DNS', subtitle: '查询诊断、缓存与解析日志', eyebrow: 'DNS' } },
    { path: '/logs', name: 'logs', component: () => import('../views/LogsView.vue'), meta: { title: '运行日志', subtitle: '原生日志流与运行时诊断', eyebrow: 'Logs' } },
    { path: '/settings', name: 'settings', component: () => import('../views/SettingsView.vue'), meta: { title: '设置与维护', subtitle: '外观、连接、配置与系统维护', eyebrow: 'Settings' } },
    { path: '/:pathMatch(.*)*', redirect: '/overview' },
  ],
  scrollBehavior() { return { top: 0 } },
})

router.afterEach((to) => {
  const title = typeof to.meta.title === 'string' ? to.meta.title : 'Dashboard'
  document.title = `${title} · Honk Dashboard`
})
