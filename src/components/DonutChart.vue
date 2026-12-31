<script setup lang="ts">
import { computed } from 'vue'
const props = defineProps<{ items: { name: string; value: number; color: string }[]; centerValue: string; centerLabel: string; selectedName?: string; hoveredName?: string }>()
const R = 68, C = 2 * Math.PI * R
const total = computed(() => props.items.reduce((sum, item) => sum + item.value, 0))
const activeCount = computed(() => props.items.filter(item => item.value > 0).length)
const highlight = computed(() => props.hoveredName || props.selectedName || '')

// Purely visual ring: exact proportions (2px floor keeps hairline slivers visible).
const slices = computed(() => {
  const gap = activeCount.value > 1 ? 2.2 : 0
  let offset = 0
  return props.items.filter(item => item.value > 0 && total.value > 0).map(item => {
    const fraction = item.value / total.value
    const length = Math.max(fraction * C - gap, 2)
    const slice = { ...item, length, offset: -offset, fraction }
    offset += fraction * C
    return slice
  })
})
</script>

<template>
  <div class="donut display-only" aria-label="累计流量真实比例圆环">
    <svg viewBox="0 0 180 180" role="img" aria-label="出站流量占比">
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
        :opacity="highlight && highlight !== s.name ? 0.3 : 1"
      ><title>{{ s.name }} · {{ (s.fraction * 100).toFixed(2) }}%</title></circle>
    </svg>
    <div class="donut-center"><strong>{{ centerValue }}</strong><span>{{ centerLabel }}</span></div>
  </div>
</template>
<style scoped>
circle { stroke-linecap: butt; transition: stroke-dasharray .35s ease, opacity .2s ease; }
.donut.display-only { pointer-events: none; user-select: none; }
.donut-center { pointer-events: none; }
.donut-center strong { font-size:15px; }
</style>
