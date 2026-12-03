<script setup lang="ts">
import { computed } from "vue";
import { ArrowLeft } from "@element-plus/icons-vue";
import { readTopbarHeading } from "~/utils/topbar";

/**
 * 页面页头 —— 工作台的 .crumb + .page-h。
 * 标题本身不在这里：h1 归顶栏（AppShell 读 route.meta.topbar），页面用 definePageMeta 声明。
 * 这个组件只负责 crumb、一行说明，以及右侧动作。
 *
 * eyebrow 用「A / B」的写法，自动拆成面包屑，最后一段加粗。
 *
 * backTo / backLabel：返回入口放在标题左上角，不再塞进 #actions。
 * 右上角离视线起点太远，而返回是「读这一页之前」的动作，应该出现在第一个落点上。
 */
const props = defineProps<{
  eyebrow?: string;
  description?: string;
  backTo?: string;
  backLabel?: string;
}>();

const route = useRoute();
const crumbs = computed(() => {
  const parts = (props.eyebrow ?? "").split("/").map((part) => part.trim()).filter(Boolean);
  const heading = readTopbarHeading(route.meta);
  const topbarParts = heading ? [...(heading.crumbs ?? []).map((crumb) => crumb.label), heading.title] : [];
  return parts.length === topbarParts.length && parts.every((part, index) => part === topbarParts[index])
    ? []
    : parts;
});
</script>

<template>
  <div>
    <NuxtLink
      v-if="backTo"
      :to="backTo"
      class="ph-back"
    >
      <el-icon><ArrowLeft /></el-icon>{{ backLabel || "返回" }}
    </NuxtLink>

    <div
      v-if="crumbs.length"
      class="crumb"
    >
      <template
        v-for="(part, index) in crumbs"
        :key="`${part}-${index}`"
      >
        <template v-if="index < crumbs.length - 1">
          <span>{{ part }}</span>
          <span
            class="ph-crumb-separator"
            aria-hidden="true"
          >/</span>
        </template>
        <b v-else>{{ part }}</b>
      </template>
    </div>

    <div
      v-if="description || $slots.actions"
      class="page-h"
    >
      <div v-if="description">
        <p
          class="ph-lede"
        >
          {{ description }}
        </p>
      </div>
      <div
        v-if="$slots.actions"
        class="ph-r"
      >
        <slot name="actions" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.ph-back {
  display: inline-flex;
  width: fit-content;
  align-items: center;
  gap: var(--sp-1);
  margin-bottom: var(--sp-2);
  border-radius: var(--radius-sm);
  color: var(--dim);
  font-size: 12px;
  font-weight: 600;
  transition: color .14s var(--ease);
}
.ph-back:hover { color: var(--brand-strong); }
.ph-back:focus-visible { outline: 2px solid var(--brand-strong); outline-offset: 2px; }
.ph-back .el-icon { font-size: 14px; }
.crumb { flex-wrap: wrap; color: var(--dim); overflow-wrap: anywhere; }
.ph-crumb-separator { color: var(--faint); }
.page-h .ph-r { min-width: 0; }
</style>
