<script setup lang="ts">
import { computed } from 'vue'
const props = defineProps<{ items: { name: string; value: number; color: string }[]; centerValue: string; centerLabel: string; selectedName?: string }>()
defineEmits<{ select: [name: string]; clear: [] }>()
const R = 68, C = 2 * Math.PI * R
const total = computed(() => props.items.reduce((sum, item) => sum + item.value, 0))
const slices = computed(() => {
  const active = props.items.filter(item => item.value > 0)
  const gap = active.length > 1 ? 2.8 : 0
  // Guarantee tiny slices a visible, clickable minimum arc; tooltip labels the true share.
  const minArc = active.length <= 10 ? Math.min(0.045 * C, (C - gap * (active.length - 1)) / active.length) : 0
  let lengths = props.items.map(item => {
    if (item.value <= 0 || total.value <= 0) return 0
    const fraction = item.value / total.value
    return Math.max(fraction * C, minArc) - gap
  })
  const sum = lengths.reduce((a, b) => a + b, 0)
  if (sum > C - gap * Math.max(0, active.length - 1)) {
    const scale = (C - gap * Math.max(0, active.length - 1)) / sum
    lengths = lengths.map(l => l * scale)
  }
  let offset = 0
  const result = props.items.map((item, idx) => {
    const length = Math.max(0, lengths[idx])
    const slice = { ...item, length, offset: -offset, widened: item.value > 0 && total.value > 0 && item.value / total.value * C < minArc }
    offset += length + gap
    return slice
  }).filter(s => s.length > 0)
  return result
})
</script>

<template>
  <div class="donut">
    <svg viewBox="0 0 180 180" role="img" aria-label="出站流量占比">
      <circle class="track" cx="90" cy="90" :r="R" />
      <g v-for="s in slices" :key="s.name" class="donut-slice" style="cursor:pointer" @click="$emit('select', s.name)">
        <circle class="donut-hit" cx="90" cy="90" :r="R" :stroke-dasharray="`${s.length.toFixed(2)} ${(C - s.length).toFixed(2)}`" :stroke-dashoffset="s.offset.toFixed(2)"><title>{{ s.name }}{{ s.widened ? '（小占比已加宽显示）' : '' }}</title></circle>
        <circle class="donut-arc" cx="90" cy="90" :r="R" :stroke="s.color" :stroke-dasharray="`${s.length.toFixed(2)} ${(C - s.length).toFixed(2)}`" :stroke-dashoffset="s.offset.toFixed(2)" :opacity="selectedName && selectedName !== s.name ? 0.38 : 1" />
      </g>
    </svg>
    <div class="donut-center" :class="{ clearable: !!selectedName }" :title="selectedName ? '点击取消筛选，显示全部出口' : undefined" @click="$emit('clear')">
      <strong>{{ centerValue }}</strong><span>{{ centerLabel }}</span><small v-if="selectedName" class="donut-clear-hint">取消筛选</small>
    </div>
  </div>
</template>
<style scoped>
circle { stroke-linecap: butt; transition: stroke-dasharray .35s ease; }
.donut-hit { fill: none; stroke: transparent; stroke-width: 30; pointer-events: stroke; }
.donut-arc { pointer-events: none; }
.donut-center.clearable { cursor: pointer; border-radius: 50%; }
.donut-clear-hint { display:block; margin-top:3px; color:var(--accent); font-size:10px; font-weight:600; line-height:1; }
.donut-center.clearable:hover .donut-clear-hint { text-decoration:underline; }
</style>
