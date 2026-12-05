<script setup lang="ts">
import { computed } from "vue";
import { pagerRangeText } from "~/utils/pager-range";

/**
 * 分页的范围文字，只负责这一句，不画控件。
 * 与 PagerBar 里的 .pager-info 同源（都走 pager-range.ts），单位按业务传。
 */
const props = withDefaults(defineProps<{
  page: number;
  pageSize: number;
  total: number;
  unit?: string;
}>(), { unit: "条" });

const text = computed(() => pagerRangeText(props.page, props.pageSize, props.total, props.unit));
</script>

<template>
  <span class="pager-range">{{ text }}</span>
</template>

<style scoped>
/* nowrap：宁可整段换行，也不要在窄栏里把「1–20 / 共 42 条」劈成两半 */
.pager-range { color: var(--dim); font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; }
</style>
