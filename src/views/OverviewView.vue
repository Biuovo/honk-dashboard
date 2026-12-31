<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { Activity, ArrowDown, ArrowUp, Clock3, Cpu, ListFilter, MemoryStick, Network, RefreshCw, Search, ServerCog, ShieldCheck, Waypoints, Wifi } from 'lucide-vue-next'
import { apiGet, errorText } from '../api/client'
import { useAppStore } from '../stores/app'
import { formatBytes, formatClock, formatDate, formatDuration, formatMs, formatRate, num, numOrNull, percent } from '../utils/format'
import DonutChart from '../components/DonutChart.vue'
import Sparkline from '../components/Sparkline.vue'

const store = useAppStore()
const runtime = ref<any>(null)
const historySamples = ref<any[]>([])
const memory = ref<any>(null)
const memorySamples = ref<any[]>([])
const outboundRows = ref<any[]>([])
const nodes = ref<any[]>([])
const connections = ref<any[]>([])
const entityNames = ref<Record<string, string>>({})
const loading = ref(true)
const errors = ref<string[]>([])
const updatedAt = ref(0)
const downHistory = ref<number[]>([])
const upHistory = ref<number[]>([])
const outboundLive = ref(false)
const outboundEntries = ref<{ key: string; name: string; value: number; active: number; errors: number; totalConnections: number; kind: string }[]>([])
const outboundRecent = ref<Record<string, number>>({})
const outboundSince = ref<string | null>(null)
const outboundLastAt = ref(0)
const ledgerScroller = ref<HTMLElement | null>(null)
const flowScrollable = ref(false)
function wheelLedger(event: WheelEvent) { const el = ledgerScroller.value; if (!el) return; const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX; if (!delta) return; event.preventDefault(); el.scrollLeft += delta }
const prevOutbounds = new Map<string, number>()
let prevAt = 0
let prevSet = false
const flowSamples = new Map<string, { key: string; name: string; samples: number[] }>()
const colors = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)']

function noteError(message: string) { if (message && !errors.value.includes(message)) errors.value.push(message) }
function clearError(message: string) { errors.value = errors.value.filter(e => e !== message) }

async function loadRuntime() {
  if (document.hidden) return
  try {
    const data = await apiGet<any>('/api/v1/runtime?detail=full')
    runtime.value = data; store.runtime = data; updatedAt.value = Date.now()
    const rates = data?.traffic?.rates
    if (rates) {
      const down = numOrNull(rates.download_bytes_per_second), up = numOrNull(rates.upload_bytes_per_second)
      if (down !== null) { downHistory.value.push(down); if (downHistory.value.length > 32) downHistory.value.shift() }
      if (up !== null) { upHistory.value.push(up); if (upHistory.value.length > 32) upHistory.value.shift() }
    }
    clearError('runtime')
  } catch (e) { noteError('runtime'); errors.value = [...errors.value.filter(x => x !== 'runtime'), 'runtime']; store.capabilities && store.toast(`运行状态：${errorText(e)}`, 'error', 5000) }
}
async function loadHistory() {
  if (document.hidden) return
  try {
    const data = await apiGet<any>('/api/v1/runtime/traffic/history?window_seconds=300&max_points=96')
    historySamples.value = Array.isArray(data?.samples) ? data.samples : []
    if (downHistory.value.length < 2 && historySamples.value.length >= 2) {
      const tail = historySamples.value.slice(-32)
      downHistory.value = tail.map((s: any) => numOrNull(s.download_bytes_per_second) ?? 0)
      upHistory.value = tail.map((s: any) => numOrNull(s.upload_bytes_per_second) ?? 0)
    }
  } catch { /* historical buffer optional */ }
}
async function loadMemory() {
  if (document.hidden) return
  try {
    const data = await apiGet<any>('/api/v1/runtime/memory'); memory.value = data
    const rss = numOrNull(data?.process?.rss_bytes); if (rss !== null) { memorySamples.value.push(rss); if (memorySamples.value.length > 32) memorySamples.value.shift() }
  } catch { /* endpoint optional */ }
}
async function loadMemoryHistory() {
  if (document.hidden) return
  try { const data = await apiGet<any>('/api/v1/runtime/memory/history?window_seconds=300&max_points=96'); if (Array.isArray(data?.samples) && data.samples.length > 1) memorySamples.value = data.samples.map((s: any) => numOrNull(s.rss_bytes)).filter((v: number | null): v is number => v !== null) } catch { /* optional */ }
}
function bytesOf(row: any) { return num(row?.upload_bytes) + num(row?.download_bytes) }
function routedRows(rows: any[]) {
  // Official doona semantics: the routed outbound is the group or builtin a route names. Honk also credits each
  // connection's selected node, so node rows repeat the same bytes and must stay out of shares.
  return rows.filter(r => r.kind !== 'node')
}
function ledgerKey(row: any) { return `${row.kind || ''}\0${row.name || ''}` }
function displayName(row: any) { let name = row.name || '未知出站'; if (row.kind === 'builtin') { if (name === 'direct') name = '直连'; else if (name === 'block' || name === 'reject') name = '拦截' } return name }
async function loadOutbounds() {
  if (document.hidden) return
  try {
    const data = await apiGet<any>('/api/v1/runtime/outbounds')
    outboundRows.value = Array.isArray(data?.outbounds) ? data.outbounds : []
    outboundSince.value = data?.counter_since || null
    const rows = routedRows(outboundRows.value)
    const cumulative = new Map<string, { key: string; name: string; value: number; active: number; errors: number; totalConnections: number; kind: string }>()
    for (const row of rows) {
      const bytes = bytesOf(row); if (bytes <= 0) continue
      const key = ledgerKey(row); const prev = cumulative.get(key)
      if (prev) { prev.value += bytes; prev.active += num(row.active_connections); prev.errors += num(row.errors); prev.totalConnections += num(row.total_connections) }
      else cumulative.set(key, { key, name: displayName(row), value: bytes, active: num(row.active_connections), errors: num(row.errors), totalConnections: num(row.total_connections), kind: row.kind })
    }
    outboundEntries.value = [...cumulative.values()].sort((a, b) => b.value - a.value)
    const now = Date.now()
    if (prevAt && prevSet) {
      const seen = new Set<string>()
      for (const row of rows) {
        const key = ledgerKey(row); seen.add(key)
        if (!prevOutbounds.has(key)) continue
        const total = bytesOf(row), before = prevOutbounds.get(key) || 0
        const delta = total >= before ? total - before : Math.max(0, total)
        let entry = flowSamples.get(key); if (!entry) { entry = { key, name: displayName(row), samples: [] }; flowSamples.set(key, entry) }
        entry.name = displayName(row); entry.samples.push(delta); if (entry.samples.length > 12) entry.samples.shift()
      }
      for (const [key, entry] of flowSamples) { if (!seen.has(key)) { entry.samples.push(0); if (entry.samples.length > 12) entry.samples.shift() } }
      outboundLive.value = true
      const recent: Record<string, number> = {}
      for (const entry of flowSamples.values()) { const delta = entry.samples[entry.samples.length - 1] || 0; if (delta > 0) recent[entry.key] = (recent[entry.key] || 0) + delta }
      outboundRecent.value = recent
      outboundLastAt.value = now
    }
    prevOutbounds.clear(); for (const row of rows) prevOutbounds.set(ledgerKey(row), bytesOf(row))
    prevAt = now; prevSet = true
  } catch { /* optional */ }
}
async function loadNodes() {
  if (document.hidden) return
  try { const data = await apiGet<any>('/api/v1/nodes?limit=1000'); nodes.value = Array.isArray(data?.nodes) ? data.nodes : [] } catch { /* optional */ }
}
async function loadConnections() {
  if (document.hidden) return
  try {
    const [data, groupData] = await Promise.all([apiGet<any>('/api/v1/connections?type=all&limit=200&detail=full'), apiGet<any>('/api/v1/groups').catch(() => [])])
    connections.value = [
      ...(Array.isArray(data?.tcp) ? data.tcp : []).map((row: any) => ({ ...row, _protocol: 'TCP' })),
      ...(Array.isArray(data?.udp) ? data.udp : []).map((row: any) => ({ ...row, _protocol: 'UDP' })),
    ]
    const names: Record<string, string> = {}
    for (const node of nodes.value) names[node.id] = node.name || node.id
    for (const group of (Array.isArray(groupData) ? groupData : (groupData?.groups || []))) names[group.id] = group.name || group.id
    entityNames.value = names
  } catch { /* connections are optional for the overview */ }
}
async function loadAll() {
  loading.value = true; errors.value = []
  await Promise.allSettled([loadRuntime(), loadHistory(), loadMemory(), loadMemoryHistory(), loadOutbounds(), loadNodes()])
  await loadConnections(); loading.value = false
}

const lifecycle = computed(() => {
  const state = runtime.value?.lifecycle?.state
  const map: Record<string, string> = { running: '运行中', starting: '启动中', reloading: '重载中', degraded: '降级运行', draining: '正在停止', failed: '运行失败' }
  return { label: map[state] || state || '读取中…', good: state === 'running', state: state || 'unknown' }
})
const uptime = computed(() => formatDuration(runtime.value?.lifecycle?.uptime_seconds))
const rates = computed(() => ({ down: runtime.value?.traffic?.rates?.download_bytes_per_second, up: runtime.value?.traffic?.rates?.upload_bytes_per_second }))
const traffic = computed(() => runtime.value?.traffic || {})
const counts = computed(() => traffic.value.connections || {})
const totalConnections = computed(() => counts.value.total ?? ((numOrNull(counts.value.tcp) || 0) + (numOrNull(counts.value.udp) || 0)))
const cpu = computed(() => numOrNull(runtime.value?.process?.cpu_percent))
const rss = computed(() => memory.value?.process?.rss_bytes)
const cgroup = computed(() => memory.value?.cgroup || null)
const cgroupUsage = computed(() => percent(cgroup.value?.current_bytes, cgroup.value?.limit_bytes))
const memoryValues = computed(() => memorySamples.value.slice(-32))
const historyCount = computed(() => historySamples.value.length)
const lastHistory = computed(() => historySamples.value[historySamples.value.length - 1] || null)
const runtimeCumulative = computed(() => num(runtime.value?.traffic?.bytes?.upload) + num(runtime.value?.traffic?.bytes?.download))
const knownLedgerTotal = computed(() => outboundEntries.value.reduce((s, e) => s + e.value, 0))
const ledgerTolerance = computed(() => Math.max(262144, runtimeCumulative.value * 0.005))
const unattributedBytes = computed(() => {
  if (runtimeCumulative.value <= 0) return 0
  const diff = runtimeCumulative.value - knownLedgerTotal.value
  return diff > ledgerTolerance.value ? diff : 0
})
/** Runtime cumulative is authoritative. Bytes the per-outbound ledger cannot attribute become an explicit bucket, never a guessed node. */
const outboundTotal = computed(() => knownLedgerTotal.value + unattributedBytes.value)
const outboundLedger = computed(() => {
  const rows: { key: string; name: string; kind: string; value: number; active: number; errors: number; totalConnections: number; color: string }[] = outboundEntries.value.map((entry, index) => ({ ...entry, color: colors[index % colors.length] }))
  if (unattributedBytes.value > 0) rows.push({ key: '__unattributed', name: '未归属', kind: 'unattributed', value: unattributedBytes.value, active: 0, errors: 0, totalConnections: 0, color: 'var(--chart-6)' })
  return rows.sort((a, b) => b.value - a.value)
})
const outboundDisplay = computed(() => {
  return outboundLedger.value.map(e => ({ ...e, recent: (e.key === '__unattributed' ? undefined : outboundLive.value ? (outboundRecent.value[e.key] || 0) : null) as number | null | undefined }))
})
const outboundChanged = computed(() => outboundDisplay.value.filter(item => (item.recent || 0) > 0).length)
const ledgerDifference = computed(() => runtimeCumulative.value - knownLedgerTotal.value)
const ledgerReconciled = computed(() => runtimeCumulative.value > 0 && knownLedgerTotal.value > 0 && Math.abs(ledgerDifference.value) <= ledgerTolerance.value)
const ledgerTone = computed(() => unattributedBytes.value > 0 ? 'info' : ledgerReconciled.value ? 'ok' : runtimeCumulative.value > 0 && knownLedgerTotal.value > 0 ? 'warn' : 'info')
const ledgerBadge = computed(() => ledgerTone.value === 'ok' ? '对账一致' : ledgerTone.value === 'warn' ? '口径提示' : unattributedBytes.value > 0 ? '累计构成' : '归属情况')
const ledgerReconcileText = computed(() => {
  if (unattributedBytes.value > 0) {
    if (knownLedgerTotal.value > 0) return `运行累计 ${formatBytes(runtimeCumulative.value)}；账本已归属 ${formatBytes(knownLedgerTotal.value)}，其余 ${formatBytes(unattributedBytes.value)} 单列“未归属”。`
    return `运行累计 ${formatBytes(runtimeCumulative.value)} 暂无可归属的最终出口，全部列为“未归属”。`
  }
  if (runtimeCumulative.value > 0 && knownLedgerTotal.value > 0) {
    if (ledgerReconciled.value) return '已与 Honk 运行累计流量对账一致'
    return `出站账本比运行累计多 ${formatBytes(-ledgerDifference.value)}，两项采样时点不同`
  }
  if (runtimeCumulative.value <= 0 && knownLedgerTotal.value > 0) return '等待 Honk 运行累计样本；当前显示已归属账本'
  return ''
})
const healthNodes = computed(() => nodes.value.map(node => {
  const rows = Array.isArray(node.health) ? node.health.slice() : []
  rows.sort((a: any, b: any) => (Date.parse(b.observed_at || '') || 0) - (Date.parse(a.observed_at || '') || 0))
  const obs = rows.find((r: any) => typeof r.latency_ms === 'number' && r.state === 'healthy') || rows[0]
  let state = 'idle', latency: number | null = null
  if (obs && obs.state === 'healthy' && typeof obs.latency_ms === 'number') { const ms = obs.latency_ms; latency = ms; state = ms <= 100 ? 'great' : ms <= 200 ? 'good' : ms <= 400 ? 'slow' : 'bad' }
  else if (obs && ['unavailable', 'error'].includes(obs.state)) state = 'down'
  return { id: node.id, name: node.name || node.id, protocol: node.protocol || '', latency, state, observed: obs?.observed_at || null }
}).sort((a, b) => {
  const rank = (s: string) => s === 'down' ? 2 : s === 'idle' ? 1 : 0
  if (rank(a.state) !== rank(b.state)) return rank(a.state) - rank(b.state)
  return (a.latency ?? Infinity) - (b.latency ?? Infinity)
}))
const healthCounts = computed(() => ({ good: healthNodes.value.filter(n => ['great', 'good'].includes(n.state)).length, slow: healthNodes.value.filter(n => n.state === 'slow' || n.state === 'bad').length, down: healthNodes.value.filter(n => n.state === 'down').length, idle: healthNodes.value.filter(n => n.state === 'idle').length }))
const datapathLabel = computed(() => { const d = runtime.value?.datapath; if (!d) return '—'; return [d.kind, d.state].filter(Boolean).join(' · ') || '—' })
const hasCgroupLimit = computed(() => numOrNull(cgroup.value?.limit_bytes) !== null && num(cgroup.value?.limit_bytes) > 0)
const liveDownLast = computed(() => lastHistory.value ? numOrNull(lastHistory.value.download_bytes_per_second) : rates.value.down)
const liveUpLast = computed(() => lastHistory.value ? numOrNull(lastHistory.value.upload_bytes_per_second) : rates.value.up)

const flowExitColors = computed<Record<string, string>>(() => Object.fromEntries(outboundEntries.value.map((e, i) => [e.name, colors[i % colors.length]])))

const trafficTab = ref<'connections' | 'rules' | 'exits'>('connections')
const selectedExitKey = ref('')
const exitSearch = ref('')
const exitSort = ref<'bytes' | 'name' | 'recent'>('bytes')
const exitsExpanded = ref(false)
function connectionRuleText(row: any) {
  const expression = typeof row.rule_expression === 'string' ? row.rule_expression.trim() : ''
  if (expression) return expression
  const outbound = row.outbound || ''
  if (row.rule_id) return `规则 #${row.rule_id}${outbound ? ` → ${outbound}` : ''}`
  const source = row.rule_source === 'kernel' ? '内核默认路由' : row.rule_source === 'userspace' ? '用户态默认路由' : '默认路由'
  if (outbound === 'direct') return `${source} · 直连`
  if (outbound === 'block' || outbound === 'reject') return `${source} · 拦截`
  return `${source}${outbound ? ` → ${outbound}` : ''}`
}
const liveConnections = computed(() => connections.value.map((row: any, index: number) => {
  const chain = Array.isArray(row.chain) ? row.chain : []
  const last = chain[chain.length - 1]
  const chainNames = chain.map((id: string) => entityNames.value[id] || id)
  return {
    id: row.id || index,
    target: row.domain || row.dst || '未知目标',
    source: `${row.pname ? row.pname + ' · ' : ''}${row.src || '未知来源'}`,
    protocol: row._protocol || 'TCP',
    rule: connectionRuleText(row),
    exit: (last && entityNames.value[last]) || row.outbound || '未知出口',
    chainLabel: chainNames.length ? chainNames.join(' → ') : (row.outbound || '直连'),
    rawOutbound: String(row.outbound || ''),
    rawChainIds: chain.map(String),
    rawChainNames: chainNames.map(String),
    down: num(row.download_bytes_per_second),
    up: num(row.upload_bytes_per_second),
  }
}).sort((a, b) => (b.down + b.up) - (a.down + a.up)))
const trafficRules = computed(() => {
  const rows = new Map<string, { key: string; rule: string; exit: string; count: number; down: number; up: number }>()
  for (const row of filteredLiveConnections.value) {
    const key = `${row.rule}\0${row.exit}`
    const item = rows.get(key) || { key, rule: row.rule, exit: row.exit, count: 0, down: 0, up: 0 }
    item.count += 1; item.down += row.down; item.up += row.up; rows.set(key, item)
  }
  return [...rows.values()].sort((a, b) => (b.down + b.up) - (a.down + a.up))
})
const selectedExitFilter = computed(() => outboundDisplay.value.find(item => item.key === selectedExitKey.value) || null)
function exitVariants(item: { key: string; name: string }) {
  const rawName = item.key.split('\0')[1] || item.name
  const set = new Set([rawName, item.name].filter(Boolean).map(v => String(v).toLowerCase()))
  for (const v of Array.from(set)) {
    if (v === 'direct' || v === '直连') { set.add('direct'); set.add('直连') }
    if (v === 'block' || v === 'reject' || v === '拦截') { set.add('block'); set.add('reject'); set.add('拦截') }
  }
  return set
}
const filteredLiveConnections = computed(() => {
  const item = selectedExitFilter.value
  if (!item) return liveConnections.value
  if (item.key === '__unattributed' || item.kind === 'unattributed') return []
  const variants = exitVariants(item)
  return liveConnections.value.filter(row =>
    variants.has(row.rawOutbound.toLowerCase()) ||
    row.rawChainIds.some((id: string) => variants.has(id.toLowerCase())) ||
    row.rawChainNames.some((n: string) => variants.has(n.toLowerCase()))
  )
})
const exitRouteQuery = computed(() => {
  const item = selectedExitFilter.value
  if (!item) return ''
  return item.key.split('\0')[1] || item.name
})
function selectExit(name: string) {
  const item = outboundDisplay.value.find(entry => entry.name === name)
  selectedExitKey.value = item ? item.key : ''
  exitSearch.value = ''
  trafficTab.value = 'connections'
}
function toggleExit(name: string) {
  const item = outboundDisplay.value.find(entry => entry.name === name)
  if (item && selectedExitKey.value === item.key) { clearExitFilter(); return }
  selectExit(name)
}
function clearExitFilter() {
  selectedExitKey.value = ''
  exitSearch.value = ''
}
function showAllExits() {
  clearExitFilter()
  trafficTab.value = 'exits'
}
const sortedExits = computed(() => {
  const q = exitSearch.value.trim().toLowerCase()
  return outboundDisplay.value.filter(item => (!selectedExitKey.value || item.key === selectedExitKey.value) && (!q || item.name.toLowerCase().includes(q))).sort((a, b) => {
    if (exitSort.value === 'name') return a.name.localeCompare(b.name)
    if (exitSort.value === 'recent') return (b.recent || 0) - (a.recent || 0)
    return b.value - a.value
  })
})
function exitPercent(item: { value: number }) { return outboundTotal.value > 0 ? item.value / outboundTotal.value * 100 : 0 }
const compositionItems = computed(() => outboundDisplay.value.slice(0, 8).map(item => ({ key: item.key, name: item.name, value: item.value, color: item.color })))
const hoveredExitName = ref('')
// Magnified strip gives tiny exits a wide, readable, clickable segment while the donut keeps exact proportions.
const zoomSegments = computed(() => {
  const items = compositionItems.value.filter(item => item.value > 0)
  const sumValue = items.reduce((s, item) => s + item.value, 0) || 1
  // Dynamic but compressed widths: large exits stand out without becoming long banners; tiny exits stay >= 112px.
  return items.map(item => {
    const share = item.value / sumValue
    const blockWidth = Math.round(Math.min(188, Math.max(112, 96 + Math.sqrt(share) * 100)))
    return { ...item, share, blockWidth }
  })
})

let timers: ReturnType<typeof setInterval>[] = []
onMounted(() => {
  void loadAll()
  timers = [setInterval(loadRuntime, 5000), setInterval(loadHistory, 12000), setInterval(loadMemory, 5000), setInterval(loadMemoryHistory, 15000), setInterval(loadOutbounds, 5000), setInterval(loadNodes, 15000), setInterval(loadConnections, 5000)]
})
onUnmounted(() => { timers.forEach(clearInterval) })
watch(() => store.refreshTick, () => void loadAll())
</script>

<template>
  <div class="overview-view final-overview">
    <section class="kpi-grid final-kpi-grid stagger" aria-label="实时指标">
      <article class="kpi-card panel">
        <div class="kpi-head"><span class="kpi-icon down"><ArrowDown :size="16" /></span><span class="kpi-label">实时下载</span><span class="kpi-badge">DOWN</span></div>
        <div class="kpi-value">{{ formatRate(rates.down) }}</div>
        <Sparkline :values="downHistory" color="var(--accent)" :height="40" />
        <div class="kpi-foot"><span>累计下载</span><b>{{ formatBytes(traffic.bytes?.download) }}</b></div>
      </article>
      <article class="kpi-card panel">
        <div class="kpi-head"><span class="kpi-icon up"><ArrowUp :size="16" /></span><span class="kpi-label">实时上传</span><span class="kpi-badge">UP</span></div>
        <div class="kpi-value">{{ formatRate(rates.up) }}</div>
        <Sparkline :values="upHistory" color="var(--up)" :height="40" />
        <div class="kpi-foot"><span>累计上传</span><b>{{ formatBytes(traffic.bytes?.upload) }}</b></div>
      </article>
      <article class="kpi-card panel">
        <div class="kpi-head"><span class="kpi-icon memory"><MemoryStick :size="16" /></span><span class="kpi-label">内存占用</span><span class="kpi-badge">RSS</span></div>
        <div class="kpi-value">{{ formatBytes(rss) }}</div>
        <Sparkline :values="memoryValues" color="var(--accent-2)" :height="40" />
        <div class="kpi-foot"><span>cgroup {{ formatBytes(cgroup?.current_bytes) }}</span><b v-if="hasCgroupLimit">{{ cgroupUsage.toFixed(1) }}%</b></div>
      </article>
      <RouterLink to="/connections" class="kpi-card panel kpi-conn-card status-link" title="查看全部活跃连接">
        <div class="kpi-head"><span class="kpi-icon conn"><Waypoints :size="16" /></span><span class="kpi-label">活跃连接</span><span class="kpi-badge">LIVE</span></div>
        <div class="kpi-value">{{ totalConnections }}</div>
        <div class="conn-split"><div><span class="split-dot tcp"></span><div><b>{{ counts.tcp ?? '—' }}</b><small>TCP</small></div></div><div><span class="split-dot udp"></span><div><b>{{ counts.udp ?? '—' }}</b><small>UDP</small></div></div></div>
        <div class="kpi-foot"><span>Honk 观察到的用户态连接</span></div>
      </RouterLink>
    </section>

    <div v-if="errors.includes('runtime')" class="banner error overview-error"><RefreshCw :size="14" />暂时无法读取运行状态，下面显示的是上一次成功的数据。</div>

    <section class="panel live-traffic-panel detail-only-panel">
      <section class="live-breakdown">
        <div v-if="outboundDisplay.length" class="composition-strip" :class="{ filtered: !!selectedExitFilter }">
          <div class="composition-donut"><DonutChart :items="compositionItems" :selected-name="selectedExitFilter?.name" :hovered-name="hoveredExitName" :center-value="formatBytes(outboundTotal)" center-label="累计流量" /></div>
          <div class="composition-copy">
            <div class="composition-title"><strong>累计构成</strong><span>圆环看比例 · 色块用来点击筛选</span><button type="button" class="link-btn" @click="showAllExits">查看全部</button></div>
            <div class="zoom-strip" role="group" aria-label="小占比放大色带">
              <button
                v-for="seg in zoomSegments"
                :key="seg.key"
                type="button"
                class="zoom-seg"
                :class="{ selected: selectedExitKey === seg.key, dimmed: (hoveredExitName || selectedExitFilter?.name) && (hoveredExitName || selectedExitFilter?.name) !== seg.name }"
                :style="{ backgroundColor: seg.color, width: `${seg.blockWidth}px` }"
                :title="`${seg.name}：真实占比 ${(seg.share * 100).toFixed(2)}%，${formatBytes(seg.value)}（点击筛选明细）`"
                @mouseenter="hoveredExitName = seg.name"
                @mouseleave="hoveredExitName = ''"
                @click="toggleExit(seg.name)"
              ><span class="zoom-seg-name">{{ seg.name }}</span><b>{{ (seg.share * 100).toFixed(seg.share < 0.0005 ? 2 : 1) }}%</b></button>
            </div>
            <div class="composition-legend">
              <button v-for="item in compositionItems" :key="item.key" type="button" class="composition-chip" :class="{ selected: selectedExitKey === item.key }" :style="{ '--chip-color': item.color }" :title="`查看「${item.name}」的累计明细（真实占比 ${(exitPercent(item)).toFixed(2)}%）`" @mouseenter="hoveredExitName = item.name" @mouseleave="hoveredExitName = ''" @click="toggleExit(item.name)">
                <i></i><span class="chip-name">{{ item.name }}</span><b>{{ exitPercent(item).toFixed(item.value / Math.max(1, outboundTotal) < 0.01 ? 2 : 1) }}%</b><small>{{ formatBytes(item.value) }}</small>
              </button>
            </div>
          </div>
        </div>
        <div class="breakdown-head">
          <div><h3>流量明细</h3><p>{{ selectedExitFilter ? `正在查看经「${selectedExitFilter.name}」出站的实时连接` : trafficTab === 'exits' ? '按策略组或内置出口查看运行累计；点击任一出口查看具体连接' : '看清当前速率来自哪条连接、命中哪条规则' }}</p></div>
          <div class="segmented"><button type="button" :class="{ active: trafficTab === 'connections' }" @click="trafficTab = 'connections'">按连接</button><button type="button" :class="{ active: trafficTab === 'rules' }" @click="trafficTab = 'rules'">按规则</button><button type="button" :class="{ active: trafficTab === 'exits' }" @click="trafficTab = 'exits'">按出口累计</button></div>
        </div>
        <div v-if="selectedExitFilter && trafficTab !== 'exits'" class="exit-context-bar">
          <div class="exit-context-main"><span class="exit-context-dot" :style="{ background: selectedExitFilter.color }"></span><strong>{{ selectedExitFilter.name }}</strong><span class="exit-context-meta">累计 {{ formatBytes(selectedExitFilter.value) }} · 占 {{ exitPercent(selectedExitFilter).toFixed(1) }}%</span><span class="exit-context-count">匹配 {{ filteredLiveConnections.length }} 条实时连接</span></div>
          <div class="exit-context-actions"><RouterLink :to="{ path: '/connections', query: { q: exitRouteQuery } }" class="link-btn">去实时连接页查看</RouterLink><button type="button" class="btn exit-clear-btn" @click="clearExitFilter">× 清除筛选</button></div>
        </div>
        <div v-if="trafficTab === 'connections'" class="traffic-list">
          <div v-for="row in filteredLiveConnections" :key="row.id" class="traffic-row">
            <div class="traffic-target"><strong>{{ row.target }}</strong><small>{{ row.source }} · {{ row.protocol }}</small></div>
            <div><span class="rule-chip" :title="row.rule">{{ row.rule }}</span><small class="traffic-chain" v-if="row.chainLabel !== row.exit">链路：{{ row.chainLabel }}</small></div>
            <span class="traffic-exit" title="最终出站"><i></i>{{ row.exit }}</span>
            <div class="traffic-rate"><strong>↓ {{ formatRate(row.down) }}</strong><small>↑ {{ formatRate(row.up) }}</small></div>
          </div>
          <div v-if="!filteredLiveConnections.length" class="empty compact"><Network :size="22" /><strong>{{ selectedExitFilter ? '该出口当前没有匹配的可见实时连接' : '当前没有活跃连接' }}</strong><span v-if="selectedExitFilter?.kind === 'unattributed'">“未归属”为账本差额，无法对应到具体连接。</span></div>
        </div>
        <div v-else-if="trafficTab === 'rules'" class="traffic-list">
          <div v-for="row in trafficRules" :key="row.key" class="traffic-row">
            <div class="traffic-target"><strong>{{ row.exit }}</strong><small>{{ row.count }} 条活跃连接</small></div>
            <div><span class="rule-chip">{{ row.rule }}</span></div>
            <span class="traffic-exit"><i></i>{{ row.exit }}</span>
            <div class="traffic-rate"><strong>↓ {{ formatRate(row.down) }}</strong><small>↑ {{ formatRate(row.up) }}</small></div>
          </div>
          <div v-if="!trafficRules.length" class="empty compact"><ListFilter :size="22" /><strong>暂无可汇总的规则流量</strong></div>
        </div>
        <div v-else class="exit-ledger" :class="{ 'show-all': exitsExpanded }">
          <div class="exit-ledger-bar">
            <span v-if="selectedExitFilter" class="exit-filter-pill">当前出口：{{ selectedExitFilter.name }}<button type="button" title="清除出口筛选" aria-label="清除出口筛选" @click="selectedExitKey = ''">×</button></span>
            <span v-else class="exit-ledger-total">{{ sortedExits.length }} 个出口 · 累计 {{ formatBytes(outboundTotal) }}</span>
            <div class="destination-tools"><label class="exit-search"><Search :size="14" /><input v-model="exitSearch" placeholder="搜索出口"></label><select v-model="exitSort" aria-label="出口排序"><option value="bytes">按流量</option><option value="name">按名称</option><option value="recent">按近期新增</option></select><button class="btn" type="button" @click="exitsExpanded = !exitsExpanded">{{ exitsExpanded ? '收起列表' : '展开全部' }}</button></div>
          </div>
          <div v-if="sortedExits.length" class="exit-list">
            <article v-for="item in sortedExits" :key="item.key" class="exit-row clickable" :class="{ selected: selectedExitKey === item.key }" title="点击查看该出口的具体实时连接" @click="selectExit(item.name)">
              <div class="exit-name"><i :style="{ background: item.color }"></i><div><strong>{{ item.name }}</strong><small>{{ item.kind === 'builtin' ? '内置出口' : item.kind === 'group' ? '策略组' : '其他出口' }} · {{ item.active }} 条活跃连接</small></div></div>
              <div class="exit-value"><strong>{{ formatBytes(item.value) }}</strong><small>{{ exitPercent(item).toFixed(1) }}%</small></div>
              <div class="exit-share"><span><i :style="{ width: Math.max(.3, exitPercent(item)) + '%', background: item.color }"></i></span><em v-if="item.recent === null">采样中…</em><em v-else-if="item.recent === undefined">无法归因</em><em v-else-if="item.recent > 0">+{{ formatBytes(item.recent) }} / 5 秒</em><em v-else class="idle">近 5 秒无新增</em></div>
            </article>
          </div>
          <div v-else class="empty compact"><Network :size="22" /><strong>{{ exitSearch ? '没有匹配的出口' : '还没有可显示的累计流量' }}</strong></div>
          <div class="destination-foot"><span>{{ selectedExitFilter ? '点击“× 清除筛选”恢复全部连接；也可点圆环中心取消。' : '点击任一出口行即可查看经过它的具体实时连接；出口较多时在列表内部滚动。' }}</span><span>显示 {{ sortedExits.length }} / {{ outboundDisplay.length }}</span></div>
        </div>
      </section>
    </section>
  </div>
</template>
