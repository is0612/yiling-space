<script setup lang="ts">
/**
 * 空态的统一形态（C3-b 底座）。
 *
 * 只负责「没有内容」这一种状态：
 *   - 加载中不归它管（用 v-loading / el-skeleton）；
 *   - 读取失败不归它管（用 ErrorState）；
 *   - 业务文案、操作入口、可见性判断全部由调用方决定，组件不改写、不请求、不判断状态。
 *
 * 三档只差徽章尺寸与字号，不改变语义：
 *   inline 44 —— 侧栏、抽屉、行内小节（说明 12px）
 *   panel  52 —— 卡片主体、对话框主体（说明 14px，min-height 200）
 *   hero   64 —— 整页唯一内容区，每页最多一处（说明 14px，min-height 300，渐变徽章）
 *
 * 为什么不用 el-empty：它只有一句 description，标题与说明不分层，操作也没有语义槽；
 * 默认 160px 灰插画与全站的 44px 徽章体系对不上。新档位走这个组件，el-empty 原地不动。
 */
import { Box } from "@element-plus/icons-vue";
import type { Component } from "vue";

withDefaults(defineProps<{
  /** 三档之一，决定徽章尺寸、字号与留白。 */
  tier?: "inline" | "panel" | "hero";
  /** 空态的主句（16/700，inline 为 14/600）。不传就不渲染标题节点。 */
  title?: string;
  /** 一句解释（panel/hero 14px，inline 12px）。不传就不渲染。 */
  description?: string;
  /** 补充说明，例如「这不是『没有 X』」这类澄清（12px）。不传就不渲染。 */
  hint?: string;
  /** 覆盖默认图标；默认用 Box。装饰性图标，对读屏隐藏。 */
  icon?: Component;
}>(), {
  tier: "inline",
  title: "",
  description: "",
  hint: "",
  icon: undefined,
});
</script>

<template>
  <div
    class="empty-state"
    :class="`is-${tier}`"
    role="status"
  >
    <span
      class="empty-mark"
      aria-hidden="true"
    >
      <slot name="icon">
        <el-icon><component :is="icon || Box" /></el-icon>
      </slot>
    </span>
    <div
      v-if="title || description || hint"
      class="empty-copy"
    >
      <strong
        v-if="title"
        class="empty-title"
      >{{ title }}</strong>
      <p
        v-if="description"
        class="empty-desc"
      >
        {{ description }}
      </p>
      <p
        v-if="hint"
        class="empty-hint"
      >
        {{ hint }}
      </p>
    </div>
    <div
      v-if="$slots.default"
      class="empty-actions"
    >
      <slot />
    </div>
  </div>
</template>

<style scoped>
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--sp-2);
  padding: var(--sp-4) var(--sp-3);
  /* main.css 里有个历史遗留的全局 .empty-state（40px 内边距 / 12px 字号）还在给别的页面用。
     这里显式声明字号，避免插槽里的裸文本被那条规则按 12px 继承下去。 */
  color: var(--dim);
  font-size: 14px;
  text-align: center;
}
.empty-mark {
  display: grid;
  flex: none;
  width: 44px;
  height: 44px;
  place-items: center;
  border-radius: 12px;
  background: var(--surface-2);
  color: var(--brand-strong);
  font-size: 20px;
}
.empty-copy {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  max-width: 460px;
}
.empty-title {
  color: var(--text);
  font-size: 16px;
  font-weight: 700;
}
.empty-desc {
  margin: 0;
  color: var(--dim);
  font-size: 14px;
  line-height: 1.7;
}
.empty-hint {
  margin: 0;
  color: var(--dim);
  font-size: 12px;
  line-height: 1.7;
}
.empty-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--sp-2);
}

/* ── inline 44：侧栏、抽屉、行内小节 ── */
.is-inline {
  gap: var(--sp-2);
  padding: var(--sp-4) var(--sp-3);
  font-size: 12px;
}
.is-inline .empty-title {
  font-size: 14px;
  font-weight: 600;
}
.is-inline .empty-desc {
  font-size: 12px;
}

/* ── panel 52：卡片主体、对话框主体 ── */
.is-panel {
  gap: var(--sp-3);
  min-height: 200px;
  padding: var(--sp-5) var(--sp-4);
}
.is-panel .empty-mark {
  width: 52px;
  height: 52px;
  border-radius: 14px;
  background: var(--brand-soft);
  font-size: 22px;
}

/* ── hero 64：整页唯一内容区，每页最多一处 ── */
.is-hero {
  gap: var(--sp-3);
  min-height: 300px;
  padding: var(--sp-6) var(--sp-5);
}
.is-hero .empty-mark {
  width: 64px;
  height: 64px;
  border-radius: 16px;
  background: var(--grad-brand);
  color: var(--on-brand);
  font-size: 26px;
}
</style>
