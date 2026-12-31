<script setup lang="ts">
import { computed } from 'vue'
import { formatBytes, formatClock, numOrNull } from '../utils/format'
import { smoothPath } from '../utils/chart'

const props = withDefaults(defineProps<{ samples: any[]; compact?: boolean }>(), { compact: false })
const W = 760
const H = computed(() => props.compact ? 112 : 238)
const left = computed(() => props.compact ? 46 : 48)
const right = computed(() => props.compact ? 12 : 16)
const top = computed(() => props.compact ? 10 : 15)
const bottom = computed(() => props.compact ? 22 : 27)
const parsed = computed(() => props.samples.map((s: any) => ({
  down: numOrNull(s.download_bytes_per_second) ?? 0,
  up: numOrNull(s.upload_bytes_per_second) ?? 0,
  at: s.sampled_at || s.time || s.observed_at || '',
})).filter(s => s.down !== null || s.up !== null))
const maxValue = computed(() => {
  const m = Math.max(1, ...parsed.value.map(s => Math.max(s.down, s.up)))
  const mag = Math.pow(10, Math.floor(Math.log10(m)))
  const step = mag >= 1 ? Math.pow(10, Math.floor(Math.log10(m))) : 1
  return Math.ceil(m / step) * step
})
const ticks = computed(() => (props.compact ? [1, .5, 0] : [1, .75, .5, .25, 0]).map(frac => ({ value: maxValue.value * frac, y: top.value + (1 - frac) * (H.value - top.value - bottom.value) })))
function pointsFor(key: 'down' | 'up') {
  const n = parsed.value.length
  if (n < 2) return []
  return parsed.value.map((s, i) => ({ x: left.value + i * (W - left.value - right.value) / (n - 1), y: top.value + (1 - s[key] / maxValue.value) * (H.value - top.value - bottom.value) }))
}
const downPts = computed(() => pointsFor('down')), upPts = computed(() => pointsFor('up'))
const downLine = computed(() => smoothPath(downPts.value)), upLine = computed(() => smoothPath(upPts.value))
const baseline = computed(() => H.value - bottom.value)
const downArea = computed(() => downPts.value.length ? `${downLine.value} L ${downPts.value[downPts.value.length - 1].x} ${baseline.value} L ${downPts.value[0].x} ${baseline.value} Z` : '')
const upArea = computed(() => upPts.value.length ? `${upLine.value} L ${upPts.value[upPts.value.length - 1].x} ${baseline.value} L ${upPts.value[0].x} ${baseline.value} Z` : '')
const lastDown = computed(() => downPts.value[downPts.value.length - 1] || null)
const lastUp = computed(() => upPts.value[upPts.value.length - 1] || null)
const xLabels = computed(() => {
  const n = parsed.value.length
  if (!n) return []
  const indexes = n <= 3 ? parsed.value.map((_, i) => i) : (props.compact ? [0, Math.floor((n - 1) / 2), n - 1] : [0, Math.floor((n - 1) / 3), Math.floor((n - 1) * 2 / 3), n - 1])
  return [...new Set(indexes)].map(i => ({ text: formatClock(parsed.value[i].at), x: left.value + i * (W - left.value - right.value) / Math.max(1, n - 1) }))
})
function axisLabel(v: number) { return v === 0 ? (props.compact ? '0' : '0 B/s') : `${formatBytes(v, 0)}${props.compact ? '' : '/s'}` }
</script>

<template>
  <div v-if="parsed.length >= 2" class="traffic-chart" :style="{ height: H + 'px' }" role="img" aria-label="最近流量趋势">
    <svg class="traffic-svg" :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none">
      <defs>
        <linearGradient id="v2DownFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--accent)" stop-opacity=".22" /><stop offset="100%" stop-color="var(--accent)" stop-opacity="0" /></linearGradient>
        <linearGradient id="v2UpFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--up)" stop-opacity=".16" /><stop offset="100%" stop-color="var(--up)" stop-opacity="0" /></linearGradient>
      </defs>
      <g v-for="tick in ticks" :key="tick.y">
        <line class="grid-line" :x1="left" :x2="W - right" :y1="tick.y" :y2="tick.y" />
        <text class="axis-text" :x="left - 8" :y="tick.y + 3" text-anchor="end">{{ axisLabel(tick.value) }}</text>
      </g>
      <text v-for="label in xLabels" :key="label.x" class="axis-text" :x="label.x" :y="H - 6" :text-anchor="label.x === left ? 'start' : label.x === W - right ? 'end' : 'middle'">{{ label.text }}</text>
      <path :d="downArea" fill="url(#v2DownFill)" />
      <path :d="upArea" fill="url(#v2UpFill)" />
      <path class="line up" :d="upLine" />
      <path class="line down" :d="downLine" />
      <circle v-if="lastDown" class="dot" :cx="lastDown.x" :cy="lastDown.y" r="3.4" fill="var(--accent)" />
      <circle v-if="lastUp" class="dot" :cx="lastUp.x" :cy="lastUp.y" r="3.2" fill="var(--up)" />
    </svg>
  </div>
  <div v-else class="chart-empty" :style="{ height: H + 'px' }"><span>正在等待后端流量历史…</span></div>
</template>
<style scoped>.traffic-chart { width:100%; } .traffic-svg { width:100%; height:100%; } .chart-empty { display:grid; place-items:center; color:var(--faint); font-size:11.5px; }</style>
