<script setup lang="ts">
import { RefreshRight, WarningFilled } from "@element-plus/icons-vue";

/**
 * 读取失败的错误态：图标 + 标题 + 具体原因 + 辅助说明 + 重新读取。
 *
 * 只负责「失败」这一种状态，不承担空态与加载态；调用方把它放在原本要显示内容的位置。
 * 结构照 tasks / users / 快照已有的错误块（红色图标、16/700 标题、12px 辅助说明）。
 * description 传服务端/具体原因，hint 传「这不是没有 X」这类澄清，retryText 可按页面改。
 */
withDefaults(defineProps<{
  title?: string;
  description?: string;
  hint?: string;
  retryText?: string;
  compact?: boolean;
}>(), {
  title: "读取失败",
  description: "",
  hint: "",
  retryText: "重新读取",
  compact: false,
});

defineEmits<{ retry: [] }>();
</script>

<template>
  <div
    class="error-state"
    :class="{ 'is-compact': compact }"
    role="status"
  >
    <span
      class="error-mark"
      aria-hidden="true"
    ><el-icon><WarningFilled /></el-icon></span>
    <strong class="error-title">{{ title }}</strong>
    <p
      v-if="description"
      class="error-desc"
    >
      {{ description }}
    </p>
    <p
      v-if="hint"
      class="error-hint"
    >
      {{ hint }}
    </p>
    <button
      type="button"
      class="btn error-retry"
      @click="$emit('retry')"
    >
      <el-icon><RefreshRight /></el-icon>{{ retryText }}
    </button>
  </div>
</template>

<style scoped>
.error-state { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 32px 20px; text-align: center; }
.error-state.is-compact { gap: 6px; padding: 18px 12px; }
.error-mark { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 12px; background: var(--red-soft); color: var(--red); font-size: 20px; }
.is-compact .error-mark { width: 34px; height: 34px; border-radius: 10px; font-size: 16px; }
.error-title { color: var(--text); font-size: 16px; font-weight: 700; }
.is-compact .error-title { font-size: 14px; }
.error-desc { margin: 0; color: var(--dim); font-size: 14px; }
.error-hint { margin: 0; color: var(--dim); font-size: 12px; }
.error-retry { margin-top: 4px; }
</style>
