<script setup lang="ts">
import type { Component } from "vue";
import {
  ArrowRight,
  ArrowDown,
  Avatar,
  Calendar,
  ChatDotRound,
  Collection,
  DataAnalysis,
  ChatLineRound,
  DataBoard,
  MagicStick,
  Memo,
  Refresh,
  Search,
  Setting,
  SwitchButton,
  TrendCharts,
  User,
  UserFilled,
  Reading,
  View,
  Picture,
} from "@element-plus/icons-vue";
import { ElMessage } from "element-plus";
import { readTopbarHeading, type TopbarHeading } from "~/utils/topbar";
import { readApiErrorMessage } from "~/utils/api-error";

const route = useRoute();
const { displayName, logout, isLocalDevIdentity, isAdmin } = useAuthSession();
const {
  enabled: desktopIdentityEnabled,
  bound: desktopIdentityBound,
  canBind: desktopIdentityCanBind,
  busy: desktopIdentityBusy,
  bindCurrentAccount,
  reconnectIdentity,
  quit: quitDesktopApp,
} = useDesktopIdentity();
const loggingOut = ref(false);
const exiting = ref(false);
const bindingIdentity = ref(false);
const avatarLetter = computed(() => (displayName.value || "管").slice(0, 1));

/**
 * 页面标题放顶栏：路由解析时就能拿到，服务端首屏直接带出来，不会先闪一下再归位。
 * 没声明的页面（还没搬过来的）左侧留空，右侧那组用户信息照旧贴右。
 */
const heading = computed<TopbarHeading | null>(() => readTopbarHeading(route.meta));

const refreshing = ref(false);
async function handleTopbarRefresh() {
  if (refreshing.value) return;
  refreshing.value = true;
  try {
    await refreshNuxtData();
  } finally {
    refreshing.value = false;
  }
}

async function handleLogout() {
  if (loggingOut.value) return;
  loggingOut.value = true;
  try {
    await logout();
  } finally {
    loggingOut.value = false;
  }
}

/** 安装版：退出应用只走主进程，不在网页里清会话；源码/网页保持原退出登录。 */
const exitLabel = computed(() => (desktopIdentityEnabled.value ? "退出应用" : "退出"));
async function handleExit() {
  if (exiting.value) return;
  if (!desktopIdentityEnabled.value) {
    await handleLogout();
    return;
  }
  exiting.value = true;
  try {
    await quitDesktopApp();
  } finally {
    exiting.value = false;
  }
}

async function handleReconnectIdentity() {
  if (desktopIdentityBusy.value) return;
  try {
    const result = await reconnectIdentity();
    if (!result.ok) {
      ElMessage.warning("重新连接本机身份失败，请重新登录。");
      return;
    }
    ElMessage.success("已重新连接本机身份。");
    await navigateTo("/");
  } catch (error) {
    ElMessage.error(readApiErrorMessage(error, "重新连接本机身份失败，请重新登录。"));
  }
}

async function handleBindIdentity() {
  if (bindingIdentity.value) return;
  bindingIdentity.value = true;
  try {
    const result = await bindCurrentAccount();
    if (result.ok) ElMessage.success("已绑定当前账号为本机主人。");
    else if (result.cancelled) ElMessage.info("已取消绑定。");
    else ElMessage.warning("未完成本机绑定。");
  } catch (error) {
    ElMessage.error(readApiErrorMessage(error, "未完成本机绑定。"));
  } finally {
    bindingIdentity.value = false;
  }
}

function handleIdentityCommand(command: string) {
  if (command === "bind-identity") void handleBindIdentity();
  else if (command === "reconnect-identity") void handleReconnectIdentity();
  else if (command === "exit") void handleExit();
}
type NavigationItem = {
  key: string;
  label: string;
  href: string;
  icon: Component;
  count?: string;
  /** 只按完整路径高亮：分组默认入口（如 /growth）不能被 /growth/xxx 一起点亮 */
  exact?: boolean;
};

/** 分组：工作空间与成长系统是同级，系统管理仅管理员可见 */
type NavigationSection = {
  key: string;
  label: string;
  items: NavigationItem[];
  /** 可折叠分组：标题可点，展开状态只记在本次会话里 */
  collapsible?: boolean;
};

// 首屏就取到角色列表：角色管理页的卡片要用，别在这里等第二次请求。
await useCharacterListData();
const characters = useCharacterList();
const characterListError = useCharacterListError();
const {
  id: activeCharacterId,
  character: activeCharacter,
  go: goToCharacter,
} = useCharacterSelection(route.path);

async function handleCharacterSwitch(nextId: string) {
  if (!nextId || nextId === activeCharacterId.value) return;
  // 角色详情/设置页本身带有角色 ID，切换时同步替换路径参数；
  // 其他菜单页保留当前路由，只更新共享的 ?c= 与 cookie。
  const characterRoute = /^\/characters\/[^/]+/.exec(route.path);
  const targetPath = characterRoute
    ? route.path.replace(/^\/characters\/[^/]+/, `/characters/${encodeURIComponent(nextId)}`)
    : route.path;
  await goToCharacter(nextId, targetPath);
}

/**
 * 角色级页面从侧栏共享当前角色；各页面通过同一份 query/cookie 状态读取数据。
 */
const workspaceNavigation: NavigationItem[] = [
  { key: "home", label: "总览", href: "/", icon: DataBoard },
  { key: "chat", label: "聊天", href: "/chat", icon: ChatDotRound },
  { key: "characters", label: "角色管理", href: "/characters", icon: User },
  { key: "visual-profile", label: "形象档案", href: "/visual-profile", icon: Picture },
  { key: "daily-life", label: "日常生活", href: "/daily-life", icon: Calendar },
  {
    key: "journal",
    label: "日记手账",
    href: "/journal",
    icon: Reading,
  },
  { key: "roleplay", label: "角色扮演", href: "/roleplay", icon: MagicStick },
];

/**
 * 成长系统：各模块按阶段接入；角色级页面通过全局角色选择器共享上下文。
 * 菜单只登记入口，不自行读取角色或拉取业务接口。
 */
const growthNavigation: NavigationItem[] = [
  { key: "growth", label: "总览", href: "/growth", icon: TrendCharts, exact: true },
  { key: "growth-memory", label: "记忆系统", href: "/growth/memory", icon: Collection },
  { key: "growth-social", label: "社交系统", href: "/growth/social", icon: Avatar },
  { key: "growth-language", label: "语言系统", href: "/growth/language", icon: ChatDotRound },
  { key: "growth-reflection", label: "反思系统", href: "/growth/reflection", icon: MagicStick },
  { key: "growth-knowledge", label: "知识系统", href: "/growth/knowledge", icon: Memo },
  { key: "growth-self-understanding", label: "自我认知", href: "/growth/self-understanding", icon: View },
];

const adminNavigation = computed<NavigationItem[]>(() => {
  if (!isAdmin.value) return [];
  return [
    { key: "qq", label: "QQ 渠道", href: "/qq", icon: ChatLineRound },
    { key: "tasks", label: "任务监控", href: "/tasks", icon: DataAnalysis },
    { key: "local-observe", label: "本地观察", href: "/local-observe", icon: Search },
    { key: "users", label: "用户管理", href: "/users", icon: UserFilled },
    { key: "settings", label: "系统设置", href: "/settings", icon: Setting },
  ];
});

const navigation = computed<NavigationSection[]>(() => {
  const sections: NavigationSection[] = [
    { key: "workspace", label: "工作空间", items: workspaceNavigation },
    { key: "growth", label: "成长系统", items: growthNavigation, collapsible: true },
  ];
  if (adminNavigation.value.length) {
    sections.push({ key: "system", label: "系统管理", items: adminNavigation.value });
  }
  return sections;
});

function isGrowthPath(path: string) {
  return path === "/growth" || path.startsWith("/growth/");
}

/**
 * 九个入口默认全展开：一进门就要能看见它们。
 * 收起只在用户点了分组标题之后发生；一旦进到成长系统的任意页面（含刷新、直接输 URL），
 * 再打开一次，保证「当前页的菜单在侧栏里看得见」。
 */
const growthOpen = ref(true);
watch(
  () => route.path,
  (path) => {
    if (isGrowthPath(path)) growthOpen.value = true;
  },
);

function isActive(item: NavigationItem) {
  const path = route.path;
  if (item.exact) return path === item.href;
  switch (item.key) {
    case "home":
      return path === "/";
    case "characters":
      // 角色设置（模型 / 记忆周期 / 表情包 / 梗语录）都挂在 /characters/:id 下面，
      // 进到这些子页时侧栏仍应停在「角色管理」这一项
      return path === "/characters" || path.startsWith("/characters/");
    default:
      return path === item.href || path.startsWith(`${item.href}/`);
  }
}
</script>

<template>
  <div class="app-grid">
    <aside class="sidebar">
      <div class="sidebar-top">
        <NuxtLink
          to="/"
          class="brand"
        >
          <div
            class="brand-mark"
            aria-hidden="true"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
            >
              <rect
                x="3"
                y="4"
                width="13"
                height="11"
                rx="4"
                fill="currentColor"
              />
              <rect
                x="8"
                y="9"
                width="13"
                height="11"
                rx="4"
                fill="currentColor"
                fill-opacity="0.55"
              />
            </svg>
          </div>
          <div class="brand-wordmark">
            <div class="brand-title">
              忆灵空间 <span>Yiling</span>
            </div>
            <div class="brand-subtitle">
              AI CHARACTER HUB
            </div>
          </div>
        </NuxtLink>
      </div>

      <nav
        class="sidebar-nav"
        aria-label="主导航"
      >
        <template
          v-for="section in navigation"
          :key="section.key"
        >
          <button
            v-if="section.collapsible"
            type="button"
            class="sidebar-group"
            :class="{ 'is-open': growthOpen }"
            :aria-expanded="growthOpen"
            :aria-controls="`sidebar-nav-${section.key}`"
            @click="growthOpen = !growthOpen"
          >
            <span>{{ section.label }}</span>
            <el-icon><ArrowRight /></el-icon>
          </button>
          <div
            v-else
            class="sidebar-section"
          >
            {{ section.label }}
          </div>
          <div
            :id="`sidebar-nav-${section.key}`"
            class="sidebar-group-body"
            :class="{ 'is-collapsed': section.collapsible && !growthOpen }"
          >
            <NuxtLink
              v-for="item in section.items"
              :key="item.href"
              :to="item.href"
              class="sidebar-link"
              :class="{ active: isActive(item) }"
              :aria-current="isActive(item) ? 'page' : undefined"
              :aria-label="item.label"
              :title="item.label"
            >
              <el-icon><component :is="item.icon" /></el-icon>
              <span class="sidebar-label">{{ item.label }}</span>
              <span
                v-if="item.count"
                class="nav-count"
              >{{ item.count }}</span>
            </NuxtLink>
          </div>
        </template>
      </nav>

      <div class="sidebar-bottom">
        <el-dropdown
          v-if="characters.length"
          class="character-switcher-dropdown"
          trigger="click"
          placement="top-start"
          :teleported="false"
          max-height="min(50dvh, 320px)"
          popper-class="character-switcher-menu"
          @command="handleCharacterSwitch"
        >
          <button
            type="button"
            class="character-switcher-trigger"
            :aria-label="`当前角色：${activeCharacter?.name || '未选择'}，切换角色`"
            :title="activeCharacter?.name"
          >
            <span
              class="character-switcher-avatar"
              aria-hidden="true"
            >
              {{ activeCharacter?.avatar || activeCharacter?.name.slice(0, 1) || "忆" }}
            </span>
            <span class="character-switcher-copy">
              <span class="character-switcher-name">{{ activeCharacter?.name || "选择角色" }}</span>
              <span class="character-switcher-note">当前角色 · 共 {{ characters.length }} 个</span>
            </span>
            <el-icon
              class="character-switcher-arrow"
              aria-hidden="true"
            >
              <ArrowDown />
            </el-icon>
          </button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item
                v-for="item in characters"
                :key="item.id"
                :command="item.id"
                :aria-current="item.id === activeCharacter?.id ? 'true' : undefined"
              >
                <span
                  class="character-switcher-avatar"
                  aria-hidden="true"
                >{{ item.avatar || item.name.slice(0, 1) }}</span>
                <span class="character-switcher-option-name">{{ item.name }}</span>
                <span
                  v-if="item.id === activeCharacter?.id"
                  class="status-pill tone-brand"
                  aria-hidden="true"
                >当前</span>
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <NuxtLink
          v-else-if="!characterListError"
          to="/characters"
          class="character-switcher-trigger character-switcher-empty"
          aria-label="还没有角色 · 去创建"
        >
          <span
            class="character-switcher-avatar"
            aria-hidden="true"
          >＋</span>
          <span class="character-switcher-name">还没有角色 · 去创建</span>
        </NuxtLink>
        <p
          v-if="characterListError"
          class="character-switcher-error"
          role="status"
        >
          {{ characterListError }}
        </p>
        <div class="sidebar-version">
          <span>Yiling Space · 预览版</span><span>v0.1</span>
        </div>
      </div>
    </aside>

    <div class="app-main">
      <header class="topbar">
        <div
          v-if="heading"
          class="topbar-head"
        >
          <nav
            v-if="heading.crumbs?.length"
            class="topbar-crumbs"
            aria-label="所在位置"
          >
            <template
              v-for="(crumb, index) in heading.crumbs"
              :key="`${crumb.label}-${index}`"
            >
              <NuxtLink
                v-if="crumb.to"
                :to="crumb.to"
                class="topbar-crumb"
              >
                {{ crumb.label }}
              </NuxtLink>
              <span
                v-else
                class="topbar-crumb is-plain"
              >{{ crumb.label }}</span>
              <span
                class="topbar-crumb-sep"
                aria-hidden="true"
              >/</span>
            </template>
          </nav>
          <h1>{{ heading.title }}</h1>
        </div>
        <div class="topbar-right">
          <button
            v-if="heading?.refreshable"
            class="topbar-refresh"
            type="button"
            :disabled="refreshing"
            @click="handleTopbarRefresh"
          >
            <el-icon><Refresh /></el-icon>{{ refreshing ? "刷新中" : "刷新" }}
          </button>
          <el-dropdown
            trigger="click"
            placement="bottom-end"
            @command="handleIdentityCommand"
          >
            <button
              type="button"
              class="user-pill user-pill-btn"
              :title="displayName"
              :aria-label="`${displayName}，打开账号菜单`"
            >
              <el-avatar :size="26">
                {{ avatarLetter }}
              </el-avatar>
              <span class="user-pill-name">{{ displayName }}</span>
              <span
                class="env-dot"
                aria-hidden="true"
              />
              <el-icon
                class="user-pill-arrow"
                aria-hidden="true"
              >
                <ArrowDown />
              </el-icon>
            </button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item disabled>
                  <span class="env-dot" />{{ isLocalDevIdentity ? "本地开发" : "已登录" }}
                </el-dropdown-item>
                <el-dropdown-item
                  v-if="desktopIdentityCanBind"
                  command="bind-identity"
                  :disabled="bindingIdentity"
                >
                  绑定当前账号为本机主人
                </el-dropdown-item>
                <el-dropdown-item
                  v-if="desktopIdentityBound"
                  command="reconnect-identity"
                  :disabled="desktopIdentityBusy"
                >
                  <el-icon><Refresh /></el-icon>重新连接本机身份
                </el-dropdown-item>
                <el-dropdown-item
                  command="exit"
                  divided
                  :disabled="loggingOut || exiting"
                >
                  <el-icon><SwitchButton /></el-icon>{{ exitLabel }}
                </el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>
      </header>
      <main><slot /></main>
      <!-- 记忆任务的进度挂在壳上：任务在服务端跑，切页面不该让它「消失」。 -->
      <MemoryProgressPanel />
    </div>
  </div>
</template>
