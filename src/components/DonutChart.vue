<script setup lang="ts">
import { computed } from 'vue'
const props = defineProps<{ items: { name: string; value: number; color: string }[]; centerValue: string; centerLabel: string; selectedName?: string }>()
const emit = defineEmits<{ select: [name: string]; clear: [] }>()
const R = 68, C = 2 * Math.PI * R
const total = computed(() => props.items.reduce((sum, item) => sum + item.value, 0))
const activeCount = computed(() => props.items.filter(item => item.value > 0).length)

// Visual slices follow the real proportions (only a 2px floor so ultra-tiny exits remain visible).
const slices = computed(() => {
  const gap = activeCount.value > 1 ? 2.2 : 0
  let offset = 0
  const result = props.items.filter(item => item.value > 0 && total.value > 0).map(item => {
    const fraction = item.value / total.value
    const length = Math.max(fraction * C - gap, 2)
    const slice = { ...item, length, offset: -offset, fraction }
    offset += fraction * C
    return slice
  })
  return result
})

// Click zones keep true order but guarantee each tiny exit a minimum clickable arc band.
const hitZones = computed(() => {
  const active = props.items.filter(item => item.value > 0 && total.value > 0)
  if (!active.length) return []
  const minZone = active.length <= 12 ? 0.055 : 0.04
  const weights = active.map(item => Math.max(item.value / total.value, minZone))
  const sum = weights.reduce((a, b) => a + b, 0)
  let acc = 0
  return active.map((item, i) => {
    const start = acc / sum
    acc += weights[i]
    return { name: item.name, start, end: acc / sum }
  })
})

function onSvgClick(event: MouseEvent) {
  const svg = event.currentTarget as SVGSVGElement | null
  if (!svg) return
  const ctm = svg.getScreenCTM()
  if (!ctm) return
  const pt = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse())
  const dx = pt.x - 90, dy = pt.y - 90
  const dist = Math.hypot(dx, dy)
  // Clicking inside the ring hole cancels any selected exit.
  if (dist < 50) { emit('clear'); return }
  let frac = (Math.atan2(dy, dx) / (2 * Math.PI)) % 1
  if (frac < 0) frac += 1
  const zone = hitZones.value.find(z => frac >= z.start && frac <= z.end) || hitZones.value[hitZones.value.length - 1]
  if (zone) emit('select', zone.name)
}
</script>

<template>
  <div class="donut">
    <svg viewBox="0 0 180 180" role="img" aria-label="出站流量占比" @click="onSvgClick">
      <circle class="track" cx="90" cy="90" :r="R" />
      <circle
        v-for="s in slices"
        :key="s.name"
        class="donut-arc"
        cx="90"
        cy="90"
        :r="R"
        :stroke="s.color"
        :stroke-dasharray="`${s.length.toFixed(2)} ${(C - s.length).toFixed(2)}`"
        :stroke-dashoffset="s.offset.toFixed(2)"
        :opacity="selectedName && selectedName !== s.name ? 0.35 : 1"
        style="pointer-events:none"
      ><title>{{ s.name }} · {{ (s.fraction * 100).toFixed(1) }}%</title></circle>
    </svg>
    <div class="donut-center" :class="{ clearable: !!selectedName }" :title="selectedName ? '点击取消筛选，显示全部出口' : undefined" @click.stop="$emit('clear')">
      <strong>{{ centerValue }}</strong><span>{{ centerLabel }}</span><small v-if="selectedName" class="donut-clear-hint">取消筛选</small>
    </div>
  </div>
</template>
<style scoped>
circle { stroke-linecap: butt; transition: stroke-dasharray .35s ease, opacity .2s ease; }
.donut-arc { pointer-events: none; }
.donut-center.clearable { cursor: pointer; border-radius: 50%; pointer-events: auto !important; }
.donut-clear-hint { display:block; margin-top:3px; color:var(--accent); font-size:10px; font-weight:600; line-height:1; }
.donut-center.clearable:hover .donut-clear-hint { text-decoration:underline; }
</style>
