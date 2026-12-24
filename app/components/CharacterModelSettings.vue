<script setup lang="ts">
import { MODEL_PURPOSE_DEFAULTS } from "#shared/utils/model-purpose-defaults";
import { CopyDocument, Promotion, QuestionFilled, Refresh, SetUp, TopRight } from "@element-plus/icons-vue";
import { ElMessage } from "element-plus";
import { DEFAULT_IMAGE_MEGAPIXELS, IMAGE_MEGAPIXEL_OPTIONS, defaultImageSize, imageSizeKind, imageSizeOptions, normalizeImageSize, type ImageSizePreset } from "#shared/utils/image-size";
import { LOCAL_IMAGE_DEFAULT_BASE_URL, LOCAL_IMAGE_MODELS, LOCAL_IMAGE_PROVIDER, localImageQualityLabels, resolveLocalImagePreset, imageConnectionKey, readImageProfiles, type ImageModelProfile, type LocalImageQuality } from "#shared/utils/local-image-engine";
import { isImageGenerationModel } from "#shared/utils/vision-models";
import type { Character } from "~/utils/mock-data";
import { readApiErrorMessage } from "~/utils/api-error";
import { MODEL_PROVIDERS, buildModelOptions, buildVisionModelOptions, providerByBaseUrl, providerByKey } from "~/utils/model-catalog";
import { applyAsrProviderPreset, applyVoiceProviderPreset } from "~/utils/voice-provider-preset";
import { createCharacterSettingsApi } from "~/api/character-settings";

type ModelSection = "chat" | "voice" | "vision";
const props = defineProps<{ characterId: string; section?: ModelSection }>();

const requestApi = useApiRequest();
const api = createCharacterSettingsApi(requestApi);

/**
 * 模型设置：从「角色设置」弹窗里搬出来的。
 * 弹窗要装 9 个字段 + 6 段说明，在 1440×900 的笔记本上一屏放不下，
 * 而 el-dialog 是整层遮罩滚动 —— 打开后连保存按钮都看不到。这里跟「记忆设置」同形态。
 *
 * 页面排序（先分层，再谈样式）：
 *   主角  连接三件套（服务商 → API 地址 → API Key）。错一个整页都白配。
 *   次    模型名称。地址对了但模型选错，照样跑不起来。
 *   再次  五个参数。有「填入推荐值」，不理解也能用。
 *   背景  今日用量 / 说明。只在排查时才看，所以压到右栏。
 * 动作：主 = 保存设置（全页唯一实心按钮）；次 = 保存并测试、获取模型；
 *       三次 = 填入推荐值、刷新用量（文字按钮）。
 * 保存条吸底：这页往下滚两屏才到底，主操作不能跟着滚出视野。
 */
const id = computed(() => props.characterId);
let disposed = false;
let roleVersion = 0;
watch(id, () => {
  roleVersion++;
  // 旧角色在飞的保存 / 测试 / 拉模型都不属于新角色：把忙碌标记归零，
  // 否则新页面会一直转圈（旧请求的 finally 已经不再为自己清零）。
  saving.value = false;
  testing.value = false;
  testingVoice.value = false;
  testingVision.value = false;
  fetchingModels.value = false;
  fetchingVoiceModels.value = false;
  fetchingVisionModels.value = false;
  fetchingImageModels.value = false;
  testingImage.value = false;
  loadingUsage.value = false;
}, { flush: "sync" });
onBeforeUnmount(() => { disposed = true; roleVersion++; });
const modelMessage = {
  success: (value: string) => { if (!disposed) ElMessage.success(value); },
  warning: (value: string) => { if (!disposed) ElMessage.warning(value); },
  error: (value: string | { message: string; duration: number }) => { if (!disposed) ElMessage.error(value); },
  info: (value: string) => { if (!disposed) ElMessage.info(value); },
};
async function modelRequest<T>(call: () => Promise<T>): Promise<T> {
  if (disposed) throw new Error("Model settings panel is no longer active");
  const version = roleVersion;
  const result = await call();
  if (disposed || version !== roleVersion) throw new Error("Model settings role changed");
  return result;
}

/**
 * 请求发起时的代际。回调里只要它变了（换了角色、或组件已卸载），这次结果就不属于当前页面。
 *
 * `modelRequest` 只会对「成功返回但已过期」的响应抛错；网络失败、超时、4xx 仍然原样抛出。
 * 所以调用方不能只看错误文案判断过期 —— 必须拿发起时的版本号比一次，
 * 否则旧角色的失败会在新角色页面上清空数据、弹「加载失败」。 */
function requestGeneration(): number { return roleVersion; }
function isStaleResponse(generation: number): boolean { return disposed || generation !== roleVersion; }


const character = ref<Character | null>(null);
const loading = ref(true);
const saving = ref(false);
const testing = ref(false);
const fetchingModels = ref(false);
const voiceParametersOpen = ref(false);
const generationParametersOpen = ref(false);
watch(() => [props.characterId, props.section], () => { generationParametersOpen.value = false; voiceParametersOpen.value = false; });

const draftChatModel = ref("");
const draftChatTemperature = ref<number>(MODEL_PURPOSE_DEFAULTS.chat.temperature);
const draftChatMaxTokens = ref<number>(MODEL_PURPOSE_DEFAULTS.chat.maxOutputTokens);
const draftChatApiBaseUrl = ref("https://api.openai.com/v1");
const draftChatApiKey = ref("");
const draftProviderKey = ref("openai");
const draftDailyTokenLimit = ref(0);
const draftMemoryTokenBudget = ref(1800);
const draftSnapshotTokenBudget = ref(2500);
/** 一次注入多少条长期记忆。这个值以前写死 12，页面上没有入口，调预算却不见多记就是它卡住的。 */
const draftMemoryItemLimit = ref(20);
const draftRecentMessageLimit = ref(40);
/** 近期忆泡天数：0 = 不带。默认关，打开后每轮多背几百 token。 */
const draftEventRecentDays = ref(0);

// ── 语音模型：从「QQ 渠道 → 角色行为」搬过来的 ──
// 服务商、Key、模型名都属于「模型配置」，跟「她发不发语音」这种行为开关不该混在一个面板里。
// 这里的保存走同一个 PATCH 接口，跟上面对话模型一起「保存设置」。
const draftVoiceProvider = ref("auto");
const draftVoiceApiKey = ref("");
const draftVoiceApiBaseUrl = ref("");
const draftVoiceTtsModel = ref("");
const draftVoiceTtsVoice = ref("");
/** 语速 0.5–2.0；页面里始终是个具体数字，0 只存在于库里（= 用环境变量/默认 1） */
const draftVoiceSpeed = ref<number>(MODEL_PURPOSE_DEFAULTS.voice.speed);
const draftVoiceAsrModel = ref("");
const draftVoiceGroupId = ref("");
/** Breeze 的演技指令：一句话决定她怎么说，不填就用 .env 里的 */
const draftVoiceInstructions = ref("");
// ── 识别（ASR）：和合成是两套配置 ──
// 合成分给 Breeze / MiniMax、识别分给另一家是常态（Breeze 根本没有识别端点），
// 共用一把 Key 只会拿 B 家的 Key 去打 A 家，换回一个看不出原因的 401。
const draftAsrProvider = ref("auto");
const draftAsrApiBaseUrl = ref("");
const draftAsrApiKey = ref("");
/** 点过「同语音合成」：保存时让服务端把合成那把 Key 复制到识别（Key 不回传网页，只能服务端抄）。 */
const syncAsrFromVoice = ref(false);
/** 语音模型下拉里「获取模型」拉回来的清单 */
const fetchedVoiceModels = ref<string[]>([]);
const fetchingVoiceModels = ref(false);
const testingVoice = ref(false);

// ── 图片模型：看图（以后还要生图）用的那一家 ──
// 和语音是同一套理由：视觉模型几乎必然不是聊天那一家（DeepSeek 没有视觉接口），
// 所以地址和 Key 都得能单独存，不能蹭聊天那把。
// 全部留空时的行为不变：回落到「对话模型」，也就是今天的样子。
const draftVisionModel = ref("");
const draftVisionApiBaseUrl = ref("");
const draftVisionApiKey = ref("");

// ── 画图（文生图）：和「看图」是两个方向和两把 Key ──
// 看图把群里的图读成文字（智谱这类便宜视觉模型就够），画图是把文字变成一张图
// （MiniMax / OpenAI）。混成一套配置的结果是：换画图服务商时把看图也弄坏了。
const draftImageProvider = ref("auto");
const draftImageApiBaseUrl = ref("");
const draftImageApiKey = ref("");
const draftImageModel = ref("");
/** 画面尺寸：本地是比例（和 ComfyUI 的分辨率选择器一致），云端是方/竖/横。不含像素。 */
const draftImageSize = ref<ImageSizePreset>("1:1");
/**
 * 像素预算（百万像素）。本地引擎按它和比例一起算宽高：9:16 + 2 MP = 1088 × 1920。
 * 云端服务商不认这个值，但照样保存 —— 换回本地时不用重设。
 */
const draftImageMegapixels = ref<number>(DEFAULT_IMAGE_MEGAPIXELS);
/**
 * 出图档位（只有本地引擎看它）：fast = Turbo 快，quality = Aesthetic 细。
 * 云端服务商按模型名分快慢，这个值对它们没有意义，但照样保存 —— 换回本地时不用重设。
 */
const draftImageQuality = ref<LocalImageQuality>("fast");
/** 本地模型是否使用形象档案（描述与参考图）；默认不勾选，避免与工作流里的角色 LoRA 冲突。 */
const draftImageUseVisualProfile = ref(false);
/** 本地模型固定前置的提示词触发词 / 前缀（如 jnning, an anime girl）。 */
const draftImagePromptPrefix = ref("");
/** 本机工作流模板是否存在：存在时模型文件、兼容预设、出图档位由工作流决定。 */
const hasWorkflowTemplate = ref(false);
type ImageProfileDraft = ImageModelProfile;
const imageProfiles = ref<ImageProfileDraft[]>([]);
const imageActiveProfileId = ref("");
const draftImagePreset = ref<ImageProfileDraft["preset"]>("auto");
let changingImageProfile = false;
let imageProfileSequence = 0;
const imageClearedConnections = new Set<string>();
const imageDraftConnection = (provider: string, url: string) => `${provider}|${imageConnectionUrl(url)}`;
const imageConnectionUrl = (url: string) => { try { return imageConnectionKey("", url); } catch { return url.trim(); } };
const imageProfileProvider = (): ImageProfileDraft["provider"] => ["comfyui", "minimax", "openai"].includes(draftImageProvider.value) ? draftImageProvider.value as ImageProfileDraft["provider"] : "";
function currentImageProfile(): ImageProfileDraft {
  return { id: imageActiveProfileId.value, provider: imageProfileProvider(), apiBaseUrl: draftImageApiBaseUrl.value.trim(), apiKey: draftImageApiKey.value, model: draftImageModel.value.trim(), size: draftImageSize.value, quality: draftImageQuality.value, preset: draftImagePreset.value };
}
function rememberImageProfile(profile = currentImageProfile()) {
  if (!profile.id) profile.id = newImageProfile(profile.provider, profile.apiBaseUrl, profile.model).id;
  if (profile.apiKey.trim()) imageClearedConnections.delete(imageDraftConnection(profile.provider, profile.apiBaseUrl));
  const index = imageProfiles.value.findIndex(item => item.id === profile.id);
  if (index < 0) imageProfiles.value.push({ ...profile });
  else imageProfiles.value[index] = { ...profile };
  for (const item of imageProfiles.value) if (item.provider === profile.provider && imageConnectionUrl(item.apiBaseUrl) === imageConnectionUrl(profile.apiBaseUrl)) item.apiKey = profile.apiKey;
  return profile;
}
function restoreImageProfile(profile: ImageProfileDraft) {
  const connectionChanged = imageDraftConnection(imageProfileProvider(), draftImageApiBaseUrl.value) !== imageDraftConnection(profile.provider, profile.apiBaseUrl);
  changingImageProfile = true;
  imageActiveProfileId.value = profile.id;
  draftImageProvider.value = profile.provider || "auto";
  draftImageApiBaseUrl.value = profile.apiBaseUrl;
  draftImageApiKey.value = profile.apiKey;
  draftImageModel.value = profile.model;
  draftImageSize.value = normalizeImageSize(profile.size, imageProviderKey.value, profile.model, profile.preset);
  draftImageQuality.value = profile.quality;
  draftImagePreset.value = profile.preset;
  pendingKeyClears.value = new Set([...pendingKeyClears.value].filter(key => key !== "image"));
  if (imageClearedConnections.has(imageDraftConnection(profile.provider, profile.apiBaseUrl))) pendingKeyClears.value = new Set([...pendingKeyClears.value, "image"]);
  if (connectionChanged) fetchedImageModels.value = [];
  changingImageProfile = false;
}
function newImageProfile(provider: ImageProfileDraft["provider"], apiBaseUrl: string, model = ""): ImageProfileDraft {
  let profileId: string;
  do { profileId = `image-profile-${++imageProfileSequence}`; } while (imageProfiles.value.some(item => item.id === profileId));
  return { id: profileId, provider, apiBaseUrl, model, apiKey: "", size: defaultImageSize(provider), quality: "fast", preset: "auto" };
}
function changeImageTarget() {
  if (changingImageProfile || loading.value || saving.value || testingImage.value || fetchingImageModels.value || !imageActiveProfileId.value) return;
  const url = draftImageApiBaseUrl.value, model = draftImageModel.value;
  const previous = imageProfiles.value.find(item => item.id === imageActiveProfileId.value);
  if (previous) rememberImageProfile({ ...currentImageProfile(), apiBaseUrl: previous.apiBaseUrl, model: previous.model });
  const provider = imageProfileProvider();
  const match = imageProfiles.value.find(item => item.provider === provider && imageConnectionUrl(item.apiBaseUrl) === imageConnectionUrl(url) && item.model === model.trim());
  const connection = imageProfiles.value.find(item => item.provider === provider && imageConnectionUrl(item.apiBaseUrl) === imageConnectionUrl(url));
  const next = match ?? { ...newImageProfile(provider, url, model), apiKey: connection?.apiKey ?? "" };
  restoreImageProfile(next);
  rememberImageProfile();
}
watch(id, () => {
  changingImageProfile = true;
  imageProfiles.value = []; imageActiveProfileId.value = ""; imageProfileSequence = 0;
  imageClearedConnections.clear();
  draftImageApiKey.value = ""; draftImagePreset.value = "auto";
  changingImageProfile = false;
}, { flush: "sync" });
/** 画图页「获取模型」拉回来的清单；换服务商/地址就作废（两家清单不通用） */
const fetchedImageModels = ref<string[]>([]);
const fetchingImageModels = ref(false);
const testingImage = ref(false);
/** 画图服务商的默认地址与模型；点服务商时一键带过去 */
const IMAGE_PROVIDER_PRESETS: Record<string, { baseUrl: string; model: string }> = {
  minimax: { baseUrl: "https://api.minimaxi.com/v1", model: "MiniMax-H3-Image" },
  openai: { baseUrl: "https://api.openai.com/v1", model: "gpt-image-2.5-flare" },
  // 本地引擎：地址就是 ComfyUI 那个端口；模型留空 = 按档位自动挑（见 LOCAL_IMAGE_MODELS）。
  [LOCAL_IMAGE_PROVIDER]: { baseUrl: LOCAL_IMAGE_DEFAULT_BASE_URL, model: "" },
};

// ── 四个后台助手：默认跟随对话模型 ──
// 2026-11-12 从「四个独立页签 + 四套连接字段」改成「对话模型页里的四个分节」。
// 每个助手仍然可以单独覆写服务商 / 地址 / Key / 模型名，留空就沿用上面的对话模型。
const draftMemoryAssistantEnabled = ref(true);
const draftMemoryAssistantModel = ref("");
const draftMemoryAssistantTemperature = ref<number>(MODEL_PURPOSE_DEFAULTS.memory.temperature);
const draftMemoryAssistantMaxInputTokens = ref<number>(MODEL_PURPOSE_DEFAULTS.memory.maxInputTokens);
const draftMemoryAssistantMaxOutputTokens = ref<number>(MODEL_PURPOSE_DEFAULTS.memory.maxOutputTokens);
const draftMemoryAssistantApiBaseUrl = ref("");
const draftMemoryAssistantApiKey = ref("");

const draftContextAssistantEnabled = ref(true);
const draftContextAssistantModel = ref("");
const draftContextAssistantTemperature = ref<number>(MODEL_PURPOSE_DEFAULTS.context.temperature);
const draftContextAssistantMaxInputTokens = ref<number>(MODEL_PURPOSE_DEFAULTS.context.maxInputTokens);
const draftContextAssistantMaxOutputTokens = ref<number>(MODEL_PURPOSE_DEFAULTS.context.maxOutputTokens);
const draftContextAssistantApiBaseUrl = ref("");
const draftContextAssistantApiKey = ref("");

const draftKnowledgeAssistantEnabled = ref(true);
const draftKnowledgeAssistantModel = ref("");
const draftKnowledgeAssistantTemperature = ref<number>(MODEL_PURPOSE_DEFAULTS.knowledge.temperature);
const draftKnowledgeAssistantMaxInputTokens = ref<number>(MODEL_PURPOSE_DEFAULTS.knowledge.maxInputTokens);
const draftKnowledgeAssistantMaxOutputTokens = ref<number>(MODEL_PURPOSE_DEFAULTS.knowledge.maxOutputTokens);
const draftKnowledgeAssistantApiBaseUrl = ref("");
const draftKnowledgeAssistantApiKey = ref("");
/** 「聊天里自动收集知识候选」：行为开关，不属于模型配置，但一直放在这张卡上最顺手。 */
const draftKnowledgeAutoCollectEnabled = ref(false);
/** 收谁的聊天：ALL 全体，SELECTED 只收在好友档案里标过「作为知识来源」的人。 */
const draftKnowledgeCollectScope = ref<"ALL" | "SELECTED">("ALL");

const draftSocialAssistantEnabled = ref(true);
const draftSocialAssistantModel = ref("");
const draftSocialAssistantTemperature = ref<number>(MODEL_PURPOSE_DEFAULTS.social.temperature);
const draftSocialAssistantMaxInputTokens = ref<number>(MODEL_PURPOSE_DEFAULTS.social.maxInputTokens);
const draftSocialAssistantMaxOutputTokens = ref<number>(MODEL_PURPOSE_DEFAULTS.social.maxOutputTokens);
const draftSocialAssistantApiBaseUrl = ref("");
const draftSocialAssistantApiKey = ref("");

/**
 * 「保存时删除已保存的 Key」。
 *
 * Key 现在是明文回显的：输入框里放的就是库里那把。所以「空着」不能当成删除 ——
 * 空的含义是「不动」，把两者混在一起，正是以前存量 Key 静默消失的那种事故。
 * 用户点一下输入框里的「清除」，这里记一笔；保存时只有记过账、且输入框仍然是空的，
 * 才发 clear*ApiKey（勾了又手打了新值，以新值为准）。
 */
const keyDrafts = {
  chat: draftChatApiKey,
  voice: draftVoiceApiKey,
  asr: draftAsrApiKey,
  vision: draftVisionApiKey,
  image: draftImageApiKey,
  memory: draftMemoryAssistantApiKey,
  context: draftContextAssistantApiKey,
  knowledge: draftKnowledgeAssistantApiKey,
  social: draftSocialAssistantApiKey,
};
type KeyField = keyof typeof keyDrafts;
const pendingKeyClears = ref<ReadonlySet<KeyField>>(new Set());
/** 点了「清除」：先清空输入框，真正的删除等保存时发 clear 字段。 */
function markKeyForClear(field: KeyField) {
  keyDrafts[field].value = "";
  if (field === "image") {
    imageClearedConnections.add(imageDraftConnection(imageProfileProvider(), draftImageApiBaseUrl.value));
    for (const profile of imageProfiles.value) if (profile.provider === imageProfileProvider() && imageConnectionUrl(profile.apiBaseUrl) === imageConnectionUrl(draftImageApiBaseUrl.value)) profile.apiKey = "";
  }
  pendingKeyClears.value = new Set([...pendingKeyClears.value, field]);
}
function sendsKeyClear(field: KeyField) {
  return pendingKeyClears.value.has(field) && !keyDrafts[field].value.trim();
}

/** 四个分节各自可能正在「获取模型 / 测试」，保存按钮要一起禁用。 */
const busyPanelKeys = ref<Set<string>>(new Set());
function setPanelBusy(key: string, busy: boolean) {
  const next = new Set(busyPanelKeys.value);
  if (busy) next.add(key);
  else next.delete(key);
  busyPanelKeys.value = next;
}
const assistantsBusy = computed(() => busyPanelKeys.value.size > 0);

const testingVision = ref(false);
/** 图片页「获取模型」拉回来的清单；换地址就作废（两家清单不通用） */
const fetchedVisionModels = ref<string[]>([]);
const fetchingVisionModels = ref(false);
/** 模型设置页签：对话 / 语音 / 图片。用 v-show 切换，切换不丢已填表单 */
const operationBusy = computed(() => saving.value || testing.value || fetchingModels.value || fetchingVoiceModels.value || testingVoice.value
  || testingVision.value || assistantsBusy.value || fetchingVisionModels.value || fetchingImageModels.value || testingImage.value);
/** 当前页签由父级模型工作台决定 */
const activeTab = computed<ModelSection>(() => props.section ?? "chat");

/** 本页「获取模型」拉回来的列表；换地址就作废 */
const fetchedModels = ref<string[]>([]);

/** 已写入数据库那一份表单的指纹，用来判断「有没有没保存的改动」 */
const savedSignature = ref("");
const lastSavedAt = ref<Date | null>(null);

type DailyUsage = {
  day: string;
  usage: { totalTokens: number; promptTokens: number; completionTokens: number; calls: number; byKind: Record<string, { totalTokens: number; calls: number }> };
  quota: { limit: number; used: number; remaining: number; exceeded: boolean };
};
const dailyUsage = ref<DailyUsage | null>(null);
const loadingUsage = ref(false);
const modelCallLogsOpen = ref(false);
/** 本机工作流模板：和角色无关，是这台机器上 ComfyUI 的设置，但入口放在画图模型这一屏。 */
const workflowTemplateOpen = ref(false);
const workflowTemplateInvalidReason = ref<string | null>(null);
async function loadWorkflowTemplateStatus() {
  try {
    const data = await requestApi<{ exists: boolean; valid?: boolean; state?: "missing" | "valid" | "invalid"; reason?: string | null }>({ url: "/image/workflow-template" });
    if (disposed) return;
    hasWorkflowTemplate.value = data.valid === true;
    workflowTemplateInvalidReason.value = data.state === "invalid" ? (data.reason || "模板内容不合法") : null;
  } catch {
    // 读取失败时保守回退到手动选模型/预设模式。
    if (!disposed) {
      hasWorkflowTemplate.value = false;
      workflowTemplateInvalidReason.value = null;
    }
  }
}
watch(workflowTemplateOpen, (open, prev) => {
  if (prev && !open) void loadWorkflowTemplateStatus();
});

/**
 * 表单指纹：只收「能看出改过没改过」的值。
 *
 * 只在当前组件内比较 Key 的草稿；不上传指纹、不写日志。
 * Key 现在是明文回显的，输入框永远和库里对得上，所以 Key 直接参与指纹，
 * 不需要「排除 Key」的模式 —— 以前那个 clearSavedSecrets 参数就是为了空输入框时代的
 * 误判 dirty 准备的，回显改造后没有任何调用方用到，已删除。
 */
function buildDraftSignature() { return JSON.stringify([
  draftChatModel.value.trim(),
  draftChatTemperature.value,
  draftChatMaxTokens.value,
  draftChatApiBaseUrl.value.trim(),
  draftChatApiKey.value.trim(),
  draftDailyTokenLimit.value,
  draftMemoryTokenBudget.value,
  draftSnapshotTokenBudget.value,
  draftMemoryItemLimit.value,
  draftRecentMessageLimit.value,
  // 语音模型：Key 只参与当前组件内的草稿比较
  draftVoiceApiKey.value.trim(),
  draftAsrApiKey.value.trim(),
  draftVisionApiKey.value.trim(),
  draftVoiceProvider.value,
  draftVoiceApiBaseUrl.value.trim(),
  draftVoiceTtsModel.value.trim(),
  draftVoiceTtsVoice.value.trim(),
  draftVoiceSpeed.value,
  draftVoiceAsrModel.value.trim(),
  draftVoiceGroupId.value.trim(),
  draftVoiceInstructions.value.trim(),
  draftAsrProvider.value,
  draftAsrApiBaseUrl.value.trim(),
  syncAsrFromVoice.value,
  // 图片模型连接信息
  draftVisionModel.value.trim(),
  draftVisionApiBaseUrl.value.trim(),
  // 画图模型：服务商、地址、模型、尺寸、Key（Key 只参与当前组件内的草稿比较）
  draftImageApiKey.value.trim(),
  draftImageProvider.value,
  draftImageApiBaseUrl.value.trim(),
  draftImageModel.value.trim(),
  draftImageSize.value,
  draftImageMegapixels.value,
  draftImageQuality.value,
  draftImagePreset.value,
  draftImageUseVisualProfile.value,
  draftImagePromptPrefix.value.trim(),
  imageActiveProfileId.value,
  imageProfiles.value,
  // 记忆助手：留空沿用已存 Key，草稿变化仍参与未保存检测。
  draftMemoryAssistantModel.value.trim(),
  draftMemoryAssistantTemperature.value,
  draftMemoryAssistantMaxInputTokens.value,
  draftMemoryAssistantMaxOutputTokens.value,
  draftMemoryAssistantApiBaseUrl.value.trim(),
  draftMemoryAssistantApiKey.value.trim(),
  draftMemoryAssistantEnabled.value,
  draftContextAssistantEnabled.value,
  draftContextAssistantModel.value.trim(),
  draftContextAssistantTemperature.value,
  draftContextAssistantMaxInputTokens.value,
  draftContextAssistantMaxOutputTokens.value,
  draftContextAssistantApiBaseUrl.value.trim(),
  draftContextAssistantApiKey.value.trim(),
  draftKnowledgeAssistantEnabled.value,
  draftKnowledgeAutoCollectEnabled.value,
  draftKnowledgeCollectScope.value,
  draftKnowledgeAssistantModel.value.trim(),
  draftKnowledgeAssistantTemperature.value,
  draftKnowledgeAssistantMaxInputTokens.value,
  draftKnowledgeAssistantMaxOutputTokens.value,
  draftKnowledgeAssistantApiBaseUrl.value.trim(),
  draftKnowledgeAssistantApiKey.value.trim(),
  draftSocialAssistantEnabled.value,
  draftSocialAssistantModel.value.trim(),
  draftSocialAssistantTemperature.value,
  draftSocialAssistantMaxInputTokens.value,
  draftSocialAssistantMaxOutputTokens.value,
  draftSocialAssistantApiBaseUrl.value.trim(),
  draftSocialAssistantApiKey.value.trim(),
]); }
const draftSignature = computed(() => buildDraftSignature());
const dirty = computed(() => savedSignature.value !== "" && draftSignature.value !== savedSignature.value);
defineExpose({ busy: operationBusy });

/** 手动刷新的最短加载时长：本地接口几十毫秒就回来了，转圈一闪而过等于没有反馈 */
const USAGE_REFRESH_MIN_MS = 1000;

async function loadUsage(silent = true) {
  if (!id.value || loadingUsage.value) return;
  const generation = requestGeneration();
  loadingUsage.value = true;
  const startedAt = Date.now();
  try {
    dailyUsage.value = await modelRequest(() => api.getDailyUsage(id.value));
  } catch (error) {
    // 旧角色的用量读失败不能把新角色已经显示出来的数字清空。
    if (isStaleResponse(generation)) return;
    // 载入/保存时顺带刷新，读不到不影响改设置；手动点「刷新用量」才提示
    dailyUsage.value = null;
    if (!silent) modelMessage.error(readError(error, "读取用量失败，请稍后重试。"));
  } finally {
    if (!isStaleResponse(generation)) {
      // 只有手动点「刷新用量」才压时长；载入页面和保存后的顺带刷新不该拖着
      if (!silent) {
        const remaining = USAGE_REFRESH_MIN_MS - (Date.now() - startedAt);
        if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
      }
      loadingUsage.value = false;
    }
  }
}

/** 保存条上的状态：说明「现在按下去会写什么」，而不是复述按钮文案 */
const saveStateLabel = computed(() => {
  if (dirty.value) return "有未保存的改动";
  const at = lastSavedAt.value;
  if (!at) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `已保存 ${pad(at.getHours())}:${pad(at.getMinutes())}`;
});

/**
 * 六个 API Key 输入框共用的文案，只在这里定义一次。
 *
 * 之前六处各写各的：同一个状态有的有徽标、有的没有；说明有的写「AES-256-GCM」、
 * 有的写「不会回显原文」、有的两样都不写。用户看到的是六套说法，还以为是六个功能。
 */
const API_KEY_SAVED_PLACEHOLDER = "已加密保存；留空表示保持不变";
const API_KEY_EMPTY_PLACEHOLDER = "填写 API Key";
const API_KEY_HELP =
  "使用本机凭据加密密钥进行 AES-256-GCM 加密保存；留空表示不修改已有 Key，不会回传原文。";

/**
 * 字段上**不再标「必填 / 可选」**（2026-11-06 用户决定）。
 *
 * 理由：这些字段本来就是「要用这个功能就得填」，标「可选」等于暗示不填也能用，
 * 反而要再写一段说明解释回落到哪 —— 越标越乱。哪个字段其实有回落，
 * 直接写在它自己的说明里就够了，不需要一个额外的徽标。
 */

const apiKeySource = computed(() => character.value?.chatApiKeySource ?? "missing");
const apiKeyPlaceholder = computed(() => {
  if (apiKeySource.value === "character") return API_KEY_SAVED_PLACEHOLDER;
  if (apiKeySource.value === "environment") return "当前使用服务端默认 Key；填写可覆盖";
  return API_KEY_EMPTY_PLACEHOLDER;
});

const currentProvider = computed(() => providerByKey(draftProviderKey.value));

// ── 语音模型的计算属性 ──
const voiceKeyConfigured = computed(() => character.value?.voiceApiKeyConfigured === true);
/** 识别专用 Key 是否已保存（和语音那把分开两把） */
const asrKeyConfigured = computed(() => character.value?.asrApiKeyConfigured === true);
/**
 * "auto" 是前端哨兵值，保存时映射回空字符串（= 交给后端按地址推断）。
 * 不能用空串当下拉值：Element Plus 把空串当「未选择」，那个选项会显示不出来。
 */
const voiceUsesMinimax = computed(() => {
  if (draftVoiceProvider.value === "minimax") return true;
  if (draftVoiceProvider.value === "openai") return false;
  return /minimax/i.test(draftVoiceApiBaseUrl.value);
});
/** Breeze 与前两家不是一套协议：地址、音色、语气指令都只在它这里生效。 */
const voiceUsesBreeze = computed(() => {
  if (draftVoiceProvider.value === "breeze") return true;
  if (draftVoiceProvider.value === "minimax" || draftVoiceProvider.value === "openai") return false;
  return /breeze\.blue/i.test(draftVoiceApiBaseUrl.value);
});
const voiceKeyPlaceholder = computed(() => {
  if (voiceKeyConfigured.value) return API_KEY_SAVED_PLACEHOLDER;
  if (voiceUsesBreeze.value) return "brz_...（Breeze 开发者后台创建）";
  return voiceUsesMinimax.value ? "sk-...（MiniMax 接口密钥页创建）" : "sk-...（服务商后台复制）";
});

// ── 图片模型的计算属性 ──
const visionKeyConfigured = computed(() => character.value?.visionApiKeyConfigured === true);
/** 没填地址时按「对话模型那家」算：占位符与开放平台链接都跟着走 */
const visionEffectiveBaseUrl = computed(() => draftVisionApiBaseUrl.value.trim() || draftChatApiBaseUrl.value.trim());
const visionProviderPreset = computed(() => providerByBaseUrl(visionEffectiveBaseUrl.value));
const visionConsoleUrl = computed(() => visionProviderPreset.value?.consoleUrl ?? "");
const visionProviderName = computed(() => visionProviderPreset.value?.name ?? "");
/**
 * 选项 = 服务商真实清单在前，内置视觉清单兜底。
 *
 * 拉回来的 `/models` 不分能不能读图，里面混着聊天模型，所以**不自动选中第一个** ——
 * 「帮你猜一个」在对话页还行，在这里会让人以为配好了一个读不了图的模型。
 */
const visionModelOptions = computed(() => {
  const catalog = buildVisionModelOptions({ baseUrl: visionEffectiveBaseUrl.value, current: "" });
  const merged = [...new Set([...fetchedVisionModels.value, ...catalog])];
  const current = draftVisionModel.value.trim();
  return current && !merged.includes(current) ? [current, ...merged] : merged;
});
/**
 * 看图模型下拉里，生图模型照列但标灰。
 *
 * 不直接过滤掉：它确实在服务商的 `/models` 里，凭空消失会让人以为「获取模型没生效」；
 * 而它偏偏常排在第一位（名字带 image），不标一下就是点一次踩一次 404 —— 2026-11-08
 * 那台中转的 `gpt-image-2` 就是这样被选中的。已保存的值哪怕命中判据也照常显示，
 * 那正是最需要被看见的情况。
 */
function visionModelLabel(model: string): string {
  return isImageGenerationModel(model) ? `${model}（画图模型，不能读图）` : model;
}

const visionKeyPlaceholder = computed(() => {
  if (visionKeyConfigured.value) return API_KEY_SAVED_PLACEHOLDER;
  const name = visionProviderName.value;
  return name ? `sk-...（${name} 后台复制）` : "sk-...（服务商后台复制）";
});
/** 选服务商时只带地址：视觉模型名各家的叫法差太多，替用户猜一个反而要改 */
function applyVisionProvider(key: string) {
  const preset = providerByKey(key);
  if (!preset?.baseUrl) return;
  draftVisionApiBaseUrl.value = preset.baseUrl;
  const model = draftVisionModel.value.trim();
  // 还填着别家的模型名（比如深度求索的 deepseek-flash）就换成这家的第一个视觉模型
  const belongsToOther = MODEL_PROVIDERS.some(
    (provider) => provider.key !== key && provider.models.includes(model),
  );
  if (!model || belongsToOther) draftVisionModel.value = preset.visionModels?.[0] ?? "";
}
/** 换了看图那一家，上一家拉回来的模型清单立刻作废 —— 别让下拉里留着调不通的名字 */
watch(draftVisionApiBaseUrl, () => {
  fetchedVisionModels.value = [];
});
const visionProviderKey = computed(() => providerByBaseUrl(draftVisionApiBaseUrl.value)?.key ?? "custom");

// ── 画图模型的计算属性 ──
const imageKeyConfigured = computed(() => Boolean(draftImageApiKey.value.trim()));
/** "auto" 同样是前端哨兵：保存时映射回空串，交给服务端按地址判断协议。 */
const imageProviderKey = computed(() => {
  if (draftImageProvider.value === "minimax"
    || draftImageProvider.value === "openai"
    || draftImageProvider.value === LOCAL_IMAGE_PROVIDER) return draftImageProvider.value;
  if (/minimax/i.test(draftImageApiBaseUrl.value)) return "minimax";
  // 8188 是 ComfyUI 的默认端口；没显式选服务商时靠它认出来
  if (/:8188\b|comfy/i.test(draftImageApiBaseUrl.value)) return LOCAL_IMAGE_PROVIDER;
  return "custom";
});
/** 本地引擎：不要 Key、模型清单来自引擎、多一个档位。模板里三处按它切换。 */
const isLocalImageProvider = computed(() => imageProviderKey.value === LOCAL_IMAGE_PROVIDER);
/**
 * 档位下拉的文案。步数写在文案里，所以必须跟着已选模型变 ——
 * 挂 MOSS 时还显示「Turbo 12 步」会让人以为自己选错了模型。
 */
const selectedImageFamily = computed(() => resolveLocalImagePreset(draftImageModel.value, draftImagePreset.value));
const imageQualityLabels = computed(() => selectedImageFamily.value ? localImageQualityLabels(selectedImageFamily.value === "moss" ? "moss_image" : "anima-turbo") : { fast: "默认", quality: "高质量" });
const imageCapabilitiesHint = computed(() => selectedImageFamily.value === "moss"
  ? "MOSS 使用自然语言描述；当前接入仅文生图，不使用形象参考图。自定义工作流的实际参数以工作流为准。"
  : selectedImageFamily.value === "anima"
    ? "Anima 使用英文标签；可按当前接入使用形象参考图或角色 LoRA。"
    : "尚未识别此模型的兼容预设。请明确选择兼容类型；不会自动按 Anima 执行。");
/** 档位说明：和 `LOCAL_IMAGE_FAMILY` 里的 steps/cfg 对不上就等于骗人，所以按族写。 */
const imageQualityHint = computed(() => (
  selectedImageFamily.value === "moss"
    ? "MOSS 只有一套权重，两档是同一模型跑不同步数：快速 15 步日常刷图，精修 25 步（官方基准的一半）细节更足。挂上 8 步 DMD 加速 LoRA 后可以再压到 8 步 / CFG 1。"
    : selectedImageFamily.value === "anima" ? "快速与精修使用 Anima 对应的默认参数；耗时随硬件和工作流变化。" : "请先选择已支持的兼容预设。"
));
/** 画图模型候选：内置清单 + 「获取模型」拉回来的那家清单，允许手填。 */
const imageModelOptions = computed(() => {
  const preset = IMAGE_PROVIDER_PRESETS[imageProviderKey.value];
  const retained = imageProfiles.value.filter(profile => profile.provider === imageProfileProvider() && imageConnectionUrl(profile.apiBaseUrl) === imageConnectionUrl(draftImageApiBaseUrl.value)).map(profile => profile.model).filter(Boolean);
  const base = imageProviderKey.value === LOCAL_IMAGE_PROVIDER
    // 两个默认文件名摆出来，是为了让「留空」看起来不像漏填
    ? [LOCAL_IMAGE_MODELS.fast, LOCAL_IMAGE_MODELS.quality]
    : preset
      ? (imageProviderKey.value === "minimax"
        ? ["MiniMax-H3-Image", "MiniMax-H3-Image-Highspeed"]
        : ["gpt-image-2.5-flare", "gpt-image-2.5-sunburst", "gpt-image-1", "dall-e-3"])
      : ["MiniMax-H3-Image", "MiniMax-H3-Image-Highspeed", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst", "gpt-image-1"];
  // 拉回来的排前面：用户点那一下就是为了从这里挑，压在三条内置下面等于没拉
  const fetched = fetchedImageModels.value.filter((model) => !base.includes(model));
  const merged = [...new Set([...retained, ...fetched, ...base])];
  const current = draftImageModel.value.trim();
  return current && !merged.includes(current) ? [current, ...merged] : merged;
});
const imageKeyPlaceholder = computed(() => {
  if (imageKeyConfigured.value) return API_KEY_SAVED_PLACEHOLDER;
  return imageProviderKey.value === "minimax"
    ? "sk-...（MiniMax 接口密钥；和语音同一把也行）"
    : "sk-...（服务商后台复制）";
});
/** 选服务商只带地址与默认模型：自己填过的地址/模型名不该被冲掉。 */
function applyImageProvider(key: string) {
  if (saving.value || testingImage.value || fetchingImageModels.value) return;
  /**
   * 先记下选择本身。以前这里只改地址、不改这个草稿，于是下拉框的选中项跟着地址跑
   * （选 OpenAI 会跳回「自定义」），保存下来的 provider 也一直是空 —— 全靠服务端猜。
   */
  rememberImageProfile();
  const provider = (key === "custom" ? "" : key) as ImageProfileDraft["provider"];
  const existing = [...imageProfiles.value].reverse().find(item => item.provider === provider);
  const defaults = IMAGE_PROVIDER_PRESETS[key];
  restoreImageProfile(existing ?? newImageProfile(provider, defaults?.baseUrl ?? "", defaults?.model ?? ""));
  rememberImageProfile();

}
/**
 * 档位跟着服务商和模型走：OpenAI 那几家不认 864×1152，dall-e-2 更是只有方图。
 * 不可用的档位直接不出现在选项里，也就不存在「选了却 400」。
 */
const IMAGE_SIZE_OPTIONS = computed(() => imageSizeOptions(
  imageProviderKey.value,
  draftImageModel.value,
  draftImagePreset.value,
  draftImageMegapixels.value,
));
watch(IMAGE_SIZE_OPTIONS, (options) => {
  // 换服务商后原来那档没了：按方/竖/横落到最接近的一档（本地切云端时 9:16 会落成「竖图」）。
  if (options.some(option => option.value === draftImageSize.value)) return;
  const kind = imageSizeKind(draftImageSize.value);
  draftImageSize.value = options.some(option => option.value === kind)
    ? kind
    : defaultImageSize(imageProviderKey.value);
});

/**
 * 语音的开放平台入口：和对话模型那块对齐 —— 用户卡住的点不是「填什么」，而是「去哪拿 Key」。
 * 优先按地址认服务商（改了路径也认得出），地址还空着时按下拉框兜底：
 * MiniMax 走 MiniMax，其余（OpenAI 兼容 / 自动判断）跟着占位符那家（硅基流动）。
 */
const voiceProviderPreset = computed(() => {
  const byUrl = providerByBaseUrl(draftVoiceApiBaseUrl.value);
  if (byUrl) return byUrl;
  if (draftVoiceProvider.value === "minimax") return providerByKey("minimax");
  return providerByKey("siliconflow");
});
const voiceConsoleUrl = computed(() => voiceProviderPreset.value?.consoleUrl ?? "");
const voiceProviderName = computed(() => voiceProviderPreset.value?.name ?? "");

/** 三家的默认三件套在 `~/utils/voice-provider-preset` 里（带单测），这里只负责写回输入框 */

/**
 * 选服务商时把地址 / 模型 / 音色一起带过去（规则见 `~/utils/voice-provider-preset`，
 * 那边的「像不像别家」判断有单测，别再在这里分方向写 if）。
 */
function applyVoiceProviderTemplate(provider: string) {
  const next = applyVoiceProviderPreset(
    {
      baseUrl: draftVoiceApiBaseUrl.value,
      model: draftVoiceTtsModel.value,
      voice: draftVoiceTtsVoice.value,
    },
    provider,
  );
  if (!next) return;

  draftVoiceApiBaseUrl.value = next.baseUrl;
  draftVoiceTtsModel.value = next.model;
  draftVoiceTtsVoice.value = next.voice;

  // 换了一家用，「获取模型」上一家拉回来的清单就不作数了
  fetchedVoiceModels.value = [];
}

/** 识别侧选服务商：带出地址和模型（和合成同一套规则） */
function applyAsrProviderTemplate(provider: string) {
  const next = applyAsrProviderPreset(
    { baseUrl: draftAsrApiBaseUrl.value, model: draftVoiceAsrModel.value },
    provider,
  );
  if (!next) return;
  draftAsrApiBaseUrl.value = next.baseUrl;
  draftVoiceAsrModel.value = next.model;
  // 换了服务商，之前点过「同语音合成」的意图就不成立了
  syncAsrFromVoice.value = false;
}

/**
 * 「同语音合成」：把合成的服务商/地址抄过来，并让服务端保存时把 Key 也复制一份。
 * Key 本身不回传网页，所以复制只能发生在服务端 —— 前端只送一个开关。
 */
function useSameAsVoice() {
  if (voiceUsesBreeze.value) {
    modelMessage.warning("合成用的是 Breeze，它只有合成、没有识别端点；识别得单独配一家。");
    return;
  }
  // 服务商取合成的；「自动判断」时按地址认，认不出来就算 OpenAI 兼容
  const provider = voiceUsesMinimax.value || /minimax/i.test(draftVoiceApiBaseUrl.value)
    ? "minimax"
    : "openai";
  draftAsrProvider.value = provider;
  draftAsrApiBaseUrl.value = draftVoiceApiBaseUrl.value.trim();
  draftAsrApiKey.value = "";
  syncAsrFromVoice.value = true;
  // 识别模型不能抄合成的（breeze-tts-2 拿去做识别只会 400），按服务商给默认
  const next = applyAsrProviderPreset({ baseUrl: draftAsrApiBaseUrl.value, model: "" }, provider);
  if (next) draftVoiceAsrModel.value = next.model;
}

/** 语音模型下拉选项：已保存的值 + 拉回来的清单，去重 */
const voiceModelOptions = computed(() => {
  const set = new Set<string>(fetchedVoiceModels.value);
  if (draftVoiceTtsModel.value.trim()) set.add(draftVoiceTtsModel.value.trim());
  return Array.from(set);
});

async function fetchVoiceModels() {
  if (fetchingVoiceModels.value || saving.value || testingVoice.value || !character.value) return;
  const generation = requestGeneration();
  fetchingVoiceModels.value = true;
  try {
    const saved = await save(true);
    if (!saved) return;
    const result = await modelRequest(() => api.getVoiceModels(id.value));
    if (!result.ok) {
      if (result.unsupported) modelMessage.warning(result.message);
      else modelMessage.error(result.message);
      return;
    }
    fetchedVoiceModels.value = result.models;
    if (!draftVoiceTtsModel.value.trim() && result.models.length) {
      draftVoiceTtsModel.value = result.models[0] ?? "";
    }
    modelMessage.success(result.message);
  } catch (error) {
    if (isStaleResponse(generation)) return;
    modelMessage.error(readError(error, "获取语音模型列表失败。"));
  } finally {
    if (!isStaleResponse(generation)) fetchingVoiceModels.value = false;
  }
}

async function testVoice() {
  if (testingVoice.value || saving.value || fetchingVoiceModels.value || !character.value) return;
  const generation = requestGeneration();
  testingVoice.value = true;
  try {
    const saved = await save(true);
    if (!saved) return;
    const result = await modelRequest(() => api.testVoiceConnection(id.value));
    if (result.ok) {
      modelMessage.success(result.message + (result.elapsedMs !== undefined ? `（${result.elapsedMs} ms）` : ""));
    } else {
      modelMessage.error(result.message);
    }
  } catch (error) {
    if (isStaleResponse(generation)) return;
    modelMessage.error(readError(error, "语音合成测试失败，请检查服务商、Key、合成模型与音色。"));
  } finally {
    if (!isStaleResponse(generation)) testingVoice.value = false;
  }
}

/**
 * 测试看图：服务端会现画一张「上红 / 中绿 / 下蓝」的图，
 * 答对三种颜色才算真的能看见 —— 只测文本连通性测不出「收到图但没看」。
 */
async function testVision() {
  if (testingVision.value || saving.value || !character.value) return;
  const generation = requestGeneration();
  testingVision.value = true;
  try {
    const saved = await save(true);
    if (!saved) return;
    const result = await modelRequest(() => api.testVisionConnection(id.value));
    if (result.ok) {
      modelMessage.success(result.message + (result.elapsedMs !== undefined ? `（${result.elapsedMs} ms）` : ""));
    } else {
      // 服务商原文跟着一起显示：429 / 403 这类状态码单看没有任何信息量
      modelMessage.error({ message: result.message + (result.detail ? `｜${result.detail.slice(0, 120)}` : ""), duration: 8000 });
    }
  } catch (error) {
    if (isStaleResponse(generation)) return;
    modelMessage.error(readError(error, "看图测试失败，请检查地址、Key 与模型名。"));
  } finally {
    if (!isStaleResponse(generation)) testingVision.value = false;
  }
}

const providerLabel = computed(() => currentProvider.value?.name ?? "自定义");
/** 开放平台入口：跟着当前服务商走；自定义没有固定入口，链接就不出现 */
const consoleUrl = computed(() => currentProvider.value?.consoleUrl ?? "");
const modelOptions = computed(() => buildModelOptions({
  baseUrl: draftChatApiBaseUrl.value,
  current: draftChatModel.value,
  fetched: fetchedModels.value,
}));

const readError = readApiErrorMessage;

function applyProvider(key: string) {
  draftProviderKey.value = key;
  const preset = providerByKey(key);
  if (preset?.baseUrl) draftChatApiBaseUrl.value = preset.baseUrl;

  // 换了一家，模型名不能还停在上一家的清单里（deepseek-flash 配通义的地址必然调不通）。
  // 只换「空着」或「属于别家内置清单」的值：自己手填的名字、以及新家没有内置清单
  // （硅基流动、自定义）时都不动 —— 那种情况本来就得先「获取模型」再看。
  const model = draftChatModel.value.trim();
  const belongsToOther = MODEL_PROVIDERS.some(
    (provider) => provider.key !== key && provider.models.includes(model),
  );
  const nextModel = preset?.models[0] ?? "";
  if (nextModel && (!model || belongsToOther)) draftChatModel.value = nextModel;
  else if (belongsToOther) modelMessage.info(`${preset?.name ?? "这家"}没有内置模型清单，点「获取模型」拉一份再选。`);

  // 上一家「获取模型」拉回来的清单跟着作废
  fetchedModels.value = [];
}

function resetRecommendedGenerationSettings() {
  draftChatTemperature.value = MODEL_PURPOSE_DEFAULTS.chat.temperature;
  draftChatMaxTokens.value = MODEL_PURPOSE_DEFAULTS.chat.maxOutputTokens;
  modelMessage.success("已恢复对话推荐参数，点击保存设置后生效。");
}
function resetRecommendedMemoryAssistantSettings() {
  draftMemoryAssistantTemperature.value = MODEL_PURPOSE_DEFAULTS.memory.temperature;
  draftMemoryAssistantMaxInputTokens.value = MODEL_PURPOSE_DEFAULTS.memory.maxInputTokens;
  draftMemoryAssistantMaxOutputTokens.value = MODEL_PURPOSE_DEFAULTS.memory.maxOutputTokens;
  modelMessage.success("已恢复记忆筛选推荐参数，点击保存设置后生效。");
}
function resetRecommendedContextAssistantSettings() {
  draftContextAssistantTemperature.value = MODEL_PURPOSE_DEFAULTS.context.temperature;
  draftContextAssistantMaxInputTokens.value = MODEL_PURPOSE_DEFAULTS.context.maxInputTokens;
  draftContextAssistantMaxOutputTokens.value = MODEL_PURPOSE_DEFAULTS.context.maxOutputTokens;
  modelMessage.success("已恢复语境分析推荐参数，点击保存设置后生效。");
}
function resetRecommendedVoiceSettings() {
  draftVoiceSpeed.value = MODEL_PURPOSE_DEFAULTS.voice.speed;
  modelMessage.success("已恢复标准语速，音色、模型和服务商保持原值。点击保存后生效。");
}

/** 地址能反推服务商：直接把地址粘进来时下拉要跟着对上，否则一直停在「自定义」 */
watch(draftChatApiBaseUrl, (value) => {
  const nextKey = providerByBaseUrl(value)?.key ?? "custom";
  if (nextKey === draftProviderKey.value) return;
  draftProviderKey.value = nextKey;
  fetchedModels.value = [];
});

async function loadCharacter() {
  const generation = requestGeneration();
  loading.value = true;
  try {
    const data = await modelRequest(() => api.getCharacter(id.value));
    character.value = data;
    draftChatModel.value = data.chatModel ?? "";
    draftChatTemperature.value = data.chatTemperature ?? MODEL_PURPOSE_DEFAULTS.chat.temperature;
    draftChatMaxTokens.value = data.chatMaxTokens ?? MODEL_PURPOSE_DEFAULTS.chat.maxOutputTokens;
    draftChatApiBaseUrl.value = data.chatApiBaseUrl || "https://api.openai.com/v1";
    // Key 现在明文回显：输入框默认暗文，至少能看出「配了没有、几位」。
    draftChatApiKey.value = data.chatApiKey ?? "";
    draftDailyTokenLimit.value = data.dailyTokenLimit ?? 0;
    draftMemoryTokenBudget.value = data.memoryTokenBudget ?? 1800;
    draftSnapshotTokenBudget.value = data.snapshotTokenBudget ?? 2500;
    draftMemoryItemLimit.value = data.memoryItemLimit ?? 20;
    draftRecentMessageLimit.value = data.recentMessageLimit ?? 40;
    draftEventRecentDays.value = data.eventRecentDays ?? 0;
    draftProviderKey.value = providerByBaseUrl(draftChatApiBaseUrl.value)?.key ?? "custom";
    // 语音模型
    draftVoiceProvider.value = data.ttsProvider || "auto";
    draftVoiceApiKey.value = data.voiceApiKey ?? "";
    draftVoiceApiBaseUrl.value = data.voiceApiBaseUrl ?? "";
    draftVoiceTtsModel.value = data.ttsModel ?? "";
    draftVoiceTtsVoice.value = data.ttsVoice ?? "";
    draftVoiceSpeed.value = data.ttsSpeed && data.ttsSpeed > 0 ? data.ttsSpeed : MODEL_PURPOSE_DEFAULTS.voice.speed;
    draftVoiceAsrModel.value = data.asrModel ?? "";
    draftVoiceGroupId.value = data.ttsGroupId ?? "";
    draftVoiceInstructions.value = data.ttsInstructions ?? "";
    draftAsrProvider.value = data.asrProvider || "auto";
    draftAsrApiBaseUrl.value = data.asrApiBaseUrl ?? "";
    draftAsrApiKey.value = data.asrApiKey ?? "";
    syncAsrFromVoice.value = false;
    // 图片模型
    draftVisionModel.value = data.visionModel ?? "";
    draftVisionApiBaseUrl.value = data.visionApiBaseUrl ?? "";
    draftVisionApiKey.value = data.visionApiKey ?? "";
    // 画图模型
    draftImageProvider.value = data.imageProvider || "auto";
    draftImageApiBaseUrl.value = data.imageApiBaseUrl ?? "";
    draftImageApiKey.value = data.imageApiKey ?? "";
    draftImageModel.value = data.imageModel ?? "";
    draftImageQuality.value = data.imageQuality === "quality" ? "quality" : "fast";
    draftImagePreset.value = data.imagePreset === "moss" || data.imagePreset === "anima" ? data.imagePreset : "auto";
    draftImageUseVisualProfile.value = data.imageUseVisualProfile === true;
    draftImagePromptPrefix.value = data.imagePromptPrefix ?? "";
    draftImageSize.value = normalizeImageSize(data.imageSize, imageProviderKey.value, data.imageModel ?? "", draftImagePreset.value);
    draftImageMegapixels.value = data.imageMegapixels && data.imageMegapixels > 0 ? data.imageMegapixels : DEFAULT_IMAGE_MEGAPIXELS;
    imageProfiles.value = data.imageProfiles?.length ? readImageProfiles(data.imageProfiles) : [];
    imageClearedConnections.clear();
    imageProfileSequence = 0;
    while (imageProfiles.value.some(item => item.id === `image-profile-${imageProfileSequence + 1}`)) imageProfileSequence++;
    imageActiveProfileId.value = data.imageActiveProfileId || `image-profile-${++imageProfileSequence}`;
    rememberImageProfile();
    void loadWorkflowTemplateStatus();

    // 四个助手：空字符串 = 跟随对话模型，所以原样读进来即可，不做 fallback。
    draftMemoryAssistantEnabled.value = data.memoryAssistantEnabled !== false;
    draftMemoryAssistantModel.value = data.memoryAssistantModel ?? "";
    draftMemoryAssistantTemperature.value = data.memoryAssistantTemperature ?? MODEL_PURPOSE_DEFAULTS.memory.temperature;
    draftMemoryAssistantMaxInputTokens.value = data.memoryAssistantMaxInputTokens ?? MODEL_PURPOSE_DEFAULTS.memory.maxInputTokens;
    draftMemoryAssistantMaxOutputTokens.value = data.memoryAssistantMaxOutputTokens ?? MODEL_PURPOSE_DEFAULTS.memory.maxOutputTokens;
    draftMemoryAssistantApiBaseUrl.value = data.memoryAssistantApiBaseUrl ?? "";
    draftMemoryAssistantApiKey.value = data.memoryAssistantApiKey ?? "";

    draftContextAssistantEnabled.value = data.contextAssistantEnabled !== false;
    draftContextAssistantModel.value = data.contextAssistantModel ?? "";
    draftContextAssistantTemperature.value = data.contextAssistantTemperature ?? MODEL_PURPOSE_DEFAULTS.context.temperature;
    draftContextAssistantMaxInputTokens.value = data.contextAssistantMaxInputTokens ?? MODEL_PURPOSE_DEFAULTS.context.maxInputTokens;
    draftContextAssistantMaxOutputTokens.value = data.contextAssistantMaxOutputTokens ?? MODEL_PURPOSE_DEFAULTS.context.maxOutputTokens;
    draftContextAssistantApiBaseUrl.value = data.contextAssistantApiBaseUrl ?? "";
    draftContextAssistantApiKey.value = data.contextAssistantApiKey ?? "";

    draftKnowledgeAssistantEnabled.value = data.knowledgeAssistantEnabled !== false;
    draftKnowledgeAutoCollectEnabled.value = data.knowledgeAutoCollectEnabled === true;
    draftKnowledgeCollectScope.value = data.knowledgeCollectScope === "SELECTED" ? "SELECTED" : "ALL";
    draftKnowledgeAssistantModel.value = data.knowledgeAssistantModel ?? "";
    draftKnowledgeAssistantTemperature.value = data.knowledgeAssistantTemperature ?? MODEL_PURPOSE_DEFAULTS.knowledge.temperature;
    draftKnowledgeAssistantMaxInputTokens.value = data.knowledgeAssistantMaxInputTokens ?? MODEL_PURPOSE_DEFAULTS.knowledge.maxInputTokens;
    draftKnowledgeAssistantMaxOutputTokens.value = data.knowledgeAssistantMaxOutputTokens ?? MODEL_PURPOSE_DEFAULTS.knowledge.maxOutputTokens;
    draftKnowledgeAssistantApiBaseUrl.value = data.knowledgeAssistantApiBaseUrl ?? "";
    draftKnowledgeAssistantApiKey.value = data.knowledgeAssistantApiKey ?? "";

    draftSocialAssistantEnabled.value = data.socialRelationshipAssessmentAssistantEnabled !== false;
    draftSocialAssistantModel.value = data.socialRelationshipAssessmentAssistantModel ?? "";
    draftSocialAssistantTemperature.value = data.socialRelationshipAssessmentAssistantTemperature ?? MODEL_PURPOSE_DEFAULTS.social.temperature;
    draftSocialAssistantMaxInputTokens.value = data.socialRelationshipAssessmentAssistantMaxInputTokens ?? MODEL_PURPOSE_DEFAULTS.social.maxInputTokens;
    draftSocialAssistantMaxOutputTokens.value = data.socialRelationshipAssessmentAssistantMaxOutputTokens ?? MODEL_PURPOSE_DEFAULTS.social.maxOutputTokens;
    draftSocialAssistantApiBaseUrl.value = data.socialRelationshipAssessmentAssistantApiBaseUrl ?? "";
    draftSocialAssistantApiKey.value = data.socialRelationshipAssessmentAssistantApiKey ?? "";

    fetchedModels.value = [];
    savedSignature.value = draftSignature.value;
    // 新角色的草稿来自服务端回显，上一个角色点过的「清除」不能带过来。
    pendingKeyClears.value = new Set();
    lastSavedAt.value = data.updatedAt ? new Date(data.updatedAt) : null;
    await loadUsage();
  } catch {
    // 切角色 / 卸载后才回来的加载：既不是「角色不存在」，也不该把新角色的数据清空。
    if (isStaleResponse(generation)) return;
    character.value = null;
    modelMessage.error("加载角色失败，请确认角色仍存在且本地数据库已初始化。");
  } finally {
    if (!isStaleResponse(generation)) loading.value = false;
  }
}

/**
 * 保存成功后把服务端那份明文 Key 回填到输入框。
 *
 * 以前 Key 不回传，保存后要把输入框清空（否则「已保存」和输入框里的内容会让人以为是两把）。
 * 现在明文回显，清空反而制造偏差：用户看不到自己刚配的那把，还以为没存上。
 */
function syncKeysFromCharacter(data: Character) {
  draftChatApiKey.value = data.chatApiKey ?? "";
  draftVoiceApiKey.value = data.voiceApiKey ?? "";
  draftAsrApiKey.value = data.asrApiKey ?? "";
  draftVisionApiKey.value = data.visionApiKey ?? "";
  draftImageApiKey.value = data.imageApiKey ?? "";
  draftMemoryAssistantApiKey.value = data.memoryAssistantApiKey ?? "";
  draftContextAssistantApiKey.value = data.contextAssistantApiKey ?? "";
  draftKnowledgeAssistantApiKey.value = data.knowledgeAssistantApiKey ?? "";
  draftSocialAssistantApiKey.value = data.socialRelationshipAssessmentAssistantApiKey ?? "";
}

/** silent：测试连接和拉取模型都要先保存，那两步不该再弹一次「已保存」 */
async function save(silent = false): Promise<boolean> {
  if (saving.value || !character.value) return false;
  rememberImageProfile();
  if (sendsKeyClear("image")) {
    for (const profile of imageProfiles.value) if (profile.provider === imageProfileProvider() && imageConnectionUrl(profile.apiBaseUrl) === imageConnectionUrl(draftImageApiBaseUrl.value)) profile.apiKey = "";
  }
  try { readImageProfiles(imageProfiles.value); } catch (error) {
    modelMessage.warning(error instanceof Error ? error.message : "请检查画图预设。");
    return false;
  }
  if (draftChatModel.value.trim().length > 120) {
    modelMessage.warning("模型名称不能超过 120 个字符。");
    return false;
  }
  // 提交那一刻的签名，以及每个 Key 输入框的内容：PATCH 在飞的时候用户可能还在打字，
  // 回来时要能判断「哪些框是用户自己新敲的」，不能拿服务端回显把它们冲掉。
  const submittedSignature = buildDraftSignature();
  const submittedKeys = [
    draftChatApiKey, draftVoiceApiKey, draftAsrApiKey, draftVisionApiKey, draftImageApiKey,
    draftMemoryAssistantApiKey, draftContextAssistantApiKey, draftKnowledgeAssistantApiKey, draftSocialAssistantApiKey,
  ].map((field) => ({ field, value: field.value }));
  const generation = requestGeneration();
  saving.value = true;
  try {
    const updated = await modelRequest(() => api.updateCharacter(id.value, {
        chatModel: draftChatModel.value.trim(),
        chatTemperature: draftChatTemperature.value,
        chatMaxTokens: draftChatMaxTokens.value,
        chatApiBaseUrl: draftChatApiBaseUrl.value.trim(),
        // 输入框里是回显的明文 Key：空着 = 不动；点了「清除」才发 clearApiKey。
        chatApiKey: draftChatApiKey.value,
        ...(sendsKeyClear("chat") ? { clearApiKey: true } : {}),
        dailyTokenLimit: draftDailyTokenLimit.value,
        memoryTokenBudget: draftMemoryTokenBudget.value,
        snapshotTokenBudget: draftSnapshotTokenBudget.value,
        memoryItemLimit: draftMemoryItemLimit.value,
        recentMessageLimit: draftRecentMessageLimit.value,
        eventRecentDays: draftEventRecentDays.value,
        // 语音模型
        voiceApiBaseUrl: draftVoiceApiBaseUrl.value.trim(),
        ttsModel: draftVoiceTtsModel.value.trim(),
        ttsVoice: draftVoiceTtsVoice.value.trim(),
        ttsSpeed: draftVoiceSpeed.value,
        asrModel: draftVoiceAsrModel.value.trim(),
        ttsProvider: draftVoiceProvider.value === "auto" ? "" : draftVoiceProvider.value,
        ttsGroupId: draftVoiceGroupId.value.trim(),
        ttsInstructions: draftVoiceInstructions.value.trim(),
        asrProvider: draftAsrProvider.value === "auto" ? "" : draftAsrProvider.value,
        asrApiBaseUrl: draftAsrApiBaseUrl.value.trim(),
        ...(draftAsrApiKey.value.trim() ? { asrApiKey: draftAsrApiKey.value.trim() } : {}),
        ...(sendsKeyClear("asr") ? { clearAsrApiKey: true } : {}),
        ...(syncAsrFromVoice.value ? { syncAsrFromVoice: true } : {}),
        ...(draftVoiceApiKey.value.trim() ? { voiceApiKey: draftVoiceApiKey.value.trim() } : {}),
        ...(sendsKeyClear("voice") ? { clearVoiceApiKey: true } : {}),
        // 图片模型
        visionModel: draftVisionModel.value.trim(),
        visionApiBaseUrl: draftVisionApiBaseUrl.value.trim(),
        ...(draftVisionApiKey.value.trim() ? { visionApiKey: draftVisionApiKey.value.trim() } : {}),
        ...(sendsKeyClear("vision") ? { clearVisionApiKey: true } : {}),
        // 画图模型
        imageModel: draftImageModel.value.trim(),
        imageApiBaseUrl: draftImageApiBaseUrl.value.trim(),
        imageProvider: draftImageProvider.value === "auto" ? "" : draftImageProvider.value,
        imageSize: draftImageSize.value,
        imageMegapixels: draftImageMegapixels.value,
        imageQuality: draftImageQuality.value,
        imagePreset: draftImagePreset.value,
        imageUseVisualProfile: draftImageUseVisualProfile.value,
        imagePromptPrefix: draftImagePromptPrefix.value.trim(),
        imageProfiles: imageProfiles.value.map(profile => ({ ...profile })),
        imageActiveProfileId: imageActiveProfileId.value,
        ...(draftImageApiKey.value.trim() ? { imageApiKey: draftImageApiKey.value.trim() } : {}),
        ...(sendsKeyClear("image") ? { clearImageApiKey: true } : {}),
        // 四个助手：空字符串就是「跟随对话模型」，所以原样发过去，不做 fallback。
        memoryAssistantEnabled: draftMemoryAssistantEnabled.value,
        memoryAssistantModel: draftMemoryAssistantModel.value.trim(),
        memoryAssistantTemperature: draftMemoryAssistantTemperature.value,
        memoryAssistantMaxInputTokens: draftMemoryAssistantMaxInputTokens.value,
        memoryAssistantMaxOutputTokens: draftMemoryAssistantMaxOutputTokens.value,
        memoryAssistantApiBaseUrl: draftMemoryAssistantApiBaseUrl.value.trim(),
        memoryAssistantApiKey: draftMemoryAssistantApiKey.value.trim(),
        ...(sendsKeyClear("memory") ? { clearMemoryAssistantApiKey: true } : {}),

        contextAssistantEnabled: draftContextAssistantEnabled.value,
        contextAssistantModel: draftContextAssistantModel.value.trim(),
        contextAssistantTemperature: draftContextAssistantTemperature.value,
        contextAssistantMaxInputTokens: draftContextAssistantMaxInputTokens.value,
        contextAssistantMaxOutputTokens: draftContextAssistantMaxOutputTokens.value,
        contextAssistantApiBaseUrl: draftContextAssistantApiBaseUrl.value.trim(),
        contextAssistantApiKey: draftContextAssistantApiKey.value.trim(),
        ...(sendsKeyClear("context") ? { clearContextAssistantApiKey: true } : {}),

        knowledgeAssistantEnabled: draftKnowledgeAssistantEnabled.value,
        knowledgeAutoCollectEnabled: draftKnowledgeAutoCollectEnabled.value,
        knowledgeCollectScope: draftKnowledgeCollectScope.value,
        knowledgeAssistantModel: draftKnowledgeAssistantModel.value.trim(),
        knowledgeAssistantTemperature: draftKnowledgeAssistantTemperature.value,
        knowledgeAssistantMaxInputTokens: draftKnowledgeAssistantMaxInputTokens.value,
        knowledgeAssistantMaxOutputTokens: draftKnowledgeAssistantMaxOutputTokens.value,
        knowledgeAssistantApiBaseUrl: draftKnowledgeAssistantApiBaseUrl.value.trim(),
        knowledgeAssistantApiKey: draftKnowledgeAssistantApiKey.value.trim(),
        ...(sendsKeyClear("knowledge") ? { clearKnowledgeAssistantApiKey: true } : {}),

        socialRelationshipAssessmentAssistantEnabled: draftSocialAssistantEnabled.value,
        socialRelationshipAssessmentAssistantModel: draftSocialAssistantModel.value.trim(),
        socialRelationshipAssessmentAssistantTemperature: draftSocialAssistantTemperature.value,
        socialRelationshipAssessmentAssistantMaxInputTokens: draftSocialAssistantMaxInputTokens.value,
        socialRelationshipAssessmentAssistantMaxOutputTokens: draftSocialAssistantMaxOutputTokens.value,
        socialRelationshipAssessmentAssistantApiBaseUrl: draftSocialAssistantApiBaseUrl.value.trim(),
        socialRelationshipAssessmentAssistantApiKey: draftSocialAssistantApiKey.value.trim(),
        ...(sendsKeyClear("social") ? { clearSocialRelationshipAssessmentAssistantApiKey: true } : {}),
    }));
    // 请求期间用户改过的草稿不能被回显吞掉，也不能被算成「已保存」。
    const editedDuringFlight = submittedKeys.some(({ field, value }) => field.value !== value) || buildDraftSignature() !== submittedSignature;
    // 回显会覆盖输入框，先把用户此刻敲的内容留一份，等下按字段还回去。
    const liveValues = submittedKeys.map(({ field }) => field.value);
    character.value = updated;
    const liveImageKey = draftImageApiKey.value;
    // 保存成功后把服务端那份明文 Key 回填：否则输入框会停在用户刚敲的内容上，
    // 和「库里到底是什么」产生偏差。
    syncKeysFromCharacter(updated);
    draftImageApiKey.value = liveImageKey;
    if (editedDuringFlight) {
      submittedKeys.forEach(({ field, value }, index) => {
        if (liveValues[index] !== value) field.value = liveValues[index]!;
      });
    }
    // 没有并发编辑时，回显后的当前状态就是「已保存」；有并发编辑时，已保存的只有提交的那份。
    savedSignature.value = editedDuringFlight ? submittedSignature : buildDraftSignature();
    // 提交的 clear 字段已经落库：账本必须翻页，否则「之后手动清空输入框」会被误判成又一次清除。
    pendingKeyClears.value = new Set();
    lastSavedAt.value = new Date();
    if (!silent) modelMessage.success("模型设置已保存。");
    await loadUsage();
    return true;
  } catch (error) {
    // 保存响应回来时已经换了角色：这次保存对当前页面无效，别弹「保存失败」误导人。
    if (isStaleResponse(generation)) return false;
    modelMessage.error(readError(error, "保存失败，请稍后重试。"));
    return false;
  } finally {
    if (!isStaleResponse(generation)) saving.value = false;
  }
}

/** 传给四个助手分节：拉模型 / 测试前先落库，那两个接口读的是已保存的配置。 */
const requestSave = () => save(true);

/** 服务端只认已保存的配置，所以步调统一为「先存再测 / 先存再拉」 */
async function testConnection() {
  if (testing.value || saving.value || fetchingModels.value || !character.value) return;
  const generation = requestGeneration();
  testing.value = true;
  try {
    const saved = await save(true);
    if (!saved) return;
    const result = await modelRequest(() => api.testChatConnection(id.value));
    if (result.ok) {
      modelMessage.success(result.message + (result.elapsedMs !== undefined ? `（${result.elapsedMs} ms）` : ""));
    } else {
      modelMessage.error(result.message || "API 连通性测试失败。");
    }
  } catch (error) {
    if (isStaleResponse(generation)) return;
    modelMessage.error(readError(error, "API 连通性测试失败，请检查地址、Key 和模型名称。"));
  } finally {
    if (!isStaleResponse(generation)) testing.value = false;
  }
}

async function fetchModels() {
  if (fetchingModels.value || saving.value || testing.value || !character.value) return;
  const generation = requestGeneration();
  fetchingModels.value = true;
  try {
    const saved = await save(true);
    if (!saved) return;
    const result = await modelRequest(() => api.getChatModels(id.value));
    if (!result.ok) {
      if (result.unsupported) modelMessage.warning(result.message);
      else modelMessage.error(result.message);
      return;
    }
    fetchedModels.value = result.models;
    if (!draftChatModel.value.trim() && result.models.length) {
      draftChatModel.value = result.models[0] ?? "";
    }
    modelMessage.success(result.message);
  } catch (error) {
    if (isStaleResponse(generation)) return;
    modelMessage.error(readError(error, "获取模型列表失败，请稍后重试。"));
  } finally {
    if (!isStaleResponse(generation)) fetchingModels.value = false;
  }
}

/**
 * 图片页的「获取模型」：拉的是**看图那一家**的清单（`?target=vision`）。
 *
 * 和对话页那条的区别只有两点：
 *   1. 不自动选中第一个 —— `/models` 不分能不能读图，第一个多半是聊天模型；
 *   2. 拉失败时把服务商原文显示出来（429 / 403 光看状态码没有信息量）。
 */
async function fetchVisionModels() {
  if (fetchingVisionModels.value || saving.value || testing.value || testingVision.value || !character.value) return;
  const generation = requestGeneration();
  fetchingVisionModels.value = true;
  try {
    const saved = await save(true);
    if (!saved) return;
    const result = await modelRequest(() => api.getVisionModels(id.value));
    if (!result.ok) {
      if (result.unsupported) modelMessage.warning(result.message);
      else modelMessage.error(result.message);
      return;
    }
    fetchedVisionModels.value = result.models;
    // 生图模型混在同一个清单里，且名字最像「看图」—— 顺手报一下有几个被标灰，
    // 否则用户只看到「获取成功」，下拉里那个灰掉的选项会像界面出错。
    const imageGenCount = result.models.filter(isImageGenerationModel).length;
    modelMessage.success(
      `${result.message}从里面挑一个能读图的。`
      + (imageGenCount ? `（其中 ${imageGenCount} 个是画图模型，已标灰：它们只生成图片，不能读图）` : ""),
    );
  } catch (error) {
    if (isStaleResponse(generation)) return;
    modelMessage.error(readError(error, "获取模型列表失败，请稍后重试。"));
  } finally {
    if (!isStaleResponse(generation)) fetchingVisionModels.value = false;
  }
}

/**
 * 画图页的「获取模型」：拉的是**画图那一家**（`/image/models`）。
 *
 * 和看图那条同一个取舍：不自动选中第一个 —— 服务商的清单里混着聊天模型，
 * 手滑选中那个，测试会回一句「这不是生图模型」，白等一轮。
 */
async function fetchImageModels() {
  if (fetchingImageModels.value || saving.value || testing.value || testingImage.value || !character.value) return;
  const generation = requestGeneration();
  fetchingImageModels.value = true;
  try {
    const saved = await save(true);
    if (!saved) return;
    const result = await modelRequest(() => api.getImageModels(id.value));
    if (!result.ok) {
      if (result.unsupported) modelMessage.warning(result.message);
      else modelMessage.error(result.message);
      return;
    }
    fetchedImageModels.value = result.models;
    // 内置清单 / 全量兜底都不算失败，别用报错色吓人
    if (result.unsupported) modelMessage.info(`${result.message}从里面挑一个；挑好点「测试」确认它真能画。`);
    else modelMessage.success(`${result.message}从里面挑一个。`);
  } catch (error) {
    if (isStaleResponse(generation)) return;
    modelMessage.error(readError(error, "获取模型列表失败，请稍后重试。"));
  } finally {
    if (!isStaleResponse(generation)) fetchingImageModels.value = false;
  }
}

/**
 * 测试画图：服务端会真的让服务商画一张小图 —— **这一下按张计费**，
 * 图不落盘。只测「请求发得出去」不够：MiniMax 一张失败也回 200，
 * `data: []` 只有真画一次才看得见。
 */
async function testImage() {
  if (testingImage.value || saving.value || !character.value) return;
  const generation = requestGeneration();
  testingImage.value = true;
  try {
    const saved = await save(true);
    if (!saved) return;
    const result = await modelRequest(() => api.testImageConnection(id.value));
    if (result.ok) {
      modelMessage.success(result.message + (result.elapsedMs !== undefined ? `（${result.elapsedMs} ms）` : ""));
    } else {
      // 服务商原文跟着一起显示：402 / 422 / 429 单看状态码猜不出修法
      modelMessage.error({ message: result.message + (result.detail ? `｜${result.detail.slice(0, 120)}` : ""), duration: 8000 });
    }
  } catch (error) {
    if (isStaleResponse(generation)) return;
    modelMessage.error(readError(error, "画图测试失败，请检查地址、Key 与模型名。"));
  } finally {
    if (!isStaleResponse(generation)) testingImage.value = false;
  }
}

onMounted(() => void loadCharacter());
watch(id, () => void loadCharacter());
</script>

<template>
  <div class="page-wrap ms-a">
    <ModelCallLogsDialog
      v-model="modelCallLogsOpen"
      :character-id="id"
    />
    <WorkflowTemplateDialog v-model="workflowTemplateOpen" />

    <div
      v-if="!loading && !character"
      class="empty-block"
    >
      <h4>读不到这个角色</h4>
      <p>角色可能已被删除，或本地数据库还没迁移。返回列表重新选择一个。</p>
      <el-button @click="navigateTo('/characters')">
        返回角色列表
      </el-button>
    </div>

    <div
      v-else
      v-loading="loading"
      class="ms-grid"
    >
      <div class="ms-main">
        <div
          v-show="activeTab === 'chat'"
          class="model-pane"
        >
          <!-- ① 连接：三件套共同决定「能不能调通」，放同一块砖里 -->
          <section class="brick">
            <div class="brick-head">
              <div class="brick-head-txt">
                <div class="brick-heading">
                  <h2 class="brick-title">
                    对话模型
                  </h2>
                </div>
              </div>
              <el-button
                :disabled="saving || testing || fetchingModels || assistantsBusy"
                @click="generationParametersOpen = true"
              >
                生成参数
              </el-button>
            </div>

            <div class="fields">
              <div class="field">
                <div class="field-head">
                  <span class="field-label">服务商</span>
                </div>
                <el-select
                  :model-value="draftProviderKey"
                  class="field-ctl"
                  aria-label="服务商"
                  placeholder="选择服务商，自动填好地址与常用模型"
                  @change="applyProvider"
                >
                  <el-option
                    v-for="preset in MODEL_PROVIDERS"
                    :key="preset.key"
                    :label="preset.name"
                    :value="preset.key"
                  />
                </el-select>
              </div>

              <div class="field">
                <!-- 标签行右侧挂开放平台入口：用户卡住的点不是「填什么」，而是「去哪拿 Key」 -->
                <div class="field-head">
                  <span class="field-label">API 地址</span>
                  <a
                    v-if="consoleUrl"
                    class="field-link"
                    :href="consoleUrl"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    去 {{ providerLabel }} 开放平台取 Key
                    <el-icon><TopRight /></el-icon>
                  </a>
                </div>
                <el-input
                  v-model="draftChatApiBaseUrl"
                  maxlength="500"
                  aria-label="API 地址"
                  placeholder="https://api.deepseek.com/v1"
                />
              </div>

              <div class="field">
                <div class="field-head">
                  <span class="field-label">API Key</span>
                  <span
                    class="pill"
                    :class="apiKeySource === 'missing' ? 'pill-rose' : 'pill-green'"
                  >{{ apiKeySource === "character" ? "已保存" : apiKeySource === "environment" ? "服务端默认" : "未填写" }}</span>
                </div>
                <ApiKeyInput
                  v-model="draftChatApiKey"
                  aria-label="API Key"
                  :placeholder="apiKeyPlaceholder"
                  clearable
                  @clear="markKeyForClear('chat')"
                />
              </div>

              <!-- 模型和「服务商 / 地址 / Key」本来是同一件事：连接通不通取决于这四项配套。
                   以前单独一块砖，看起来像两个独立步骤，实际选完服务商就要在这里选模型 -->
              <div class="field">
                <div class="field-head">
                  <span class="field-label">模型名称</span>
                </div>
                <div class="model-row">
                  <el-select
                    v-model="draftChatModel"
                    class="model-select"
                    filterable
                    allow-create
                    default-first-option
                    aria-label="模型名称"
                    placeholder="选择，或直接输入模型名"
                  >
                    <el-option
                      v-for="model in modelOptions"
                      :key="model"
                      :label="model"
                      :value="model"
                    />
                  </el-select>
                  <el-button
                    :loading="fetchingModels"
                    :disabled="saving || testing || assistantsBusy"
                    @click="fetchModels"
                  >
                    <el-icon><Refresh /></el-icon>{{ fetchingModels ? "获取中…" : "获取模型" }}
                  </el-button>
                  <el-button
                    :loading="testing"
                    :disabled="saving || fetchingModels || assistantsBusy"
                    @click="testConnection"
                  >
                    <el-icon><Promotion /></el-icon>{{ testing ? "测试中…" : "测试" }}
                  </el-button>
                </div>
              </div>
            </div>
          </section>

          <ModelGenerationDialog
            v-model="generationParametersOpen"
            v-model:chat-temperature="draftChatTemperature"
            v-model:chat-max-tokens="draftChatMaxTokens"
            v-model:daily-token-limit="draftDailyTokenLimit"
            v-model:recent-message-limit="draftRecentMessageLimit"
            v-model:event-recent-days="draftEventRecentDays"
            v-model:memory-token-budget="draftMemoryTokenBudget"
            v-model:memory-item-limit="draftMemoryItemLimit"
            v-model:snapshot-token-budget="draftSnapshotTokenBudget"
            @reset="resetRecommendedGenerationSettings"
          />

          <!--
            四个后台助手。
            默认全部跟随上面的对话模型 —— 想换一家再展开填，留空就沿用。
          -->
          <AssistantOverridePanel
            v-model:model="draftMemoryAssistantModel"
            v-model:api-base-url="draftMemoryAssistantApiBaseUrl"
            v-model:api-key="draftMemoryAssistantApiKey"
            v-model:temperature="draftMemoryAssistantTemperature"
            v-model:max-input-tokens="draftMemoryAssistantMaxInputTokens"
            v-model:max-output-tokens="draftMemoryAssistantMaxOutputTokens"
            title="记忆助手"
            hint="从历史候选里挑出可靠来源，给需要回忆的问题提供依据。只有判断上下文不够时才会多调一次模型。"
            :chat-model="draftChatModel"
            :chat-api-base-url="draftChatApiBaseUrl"
            :chat-api-key-configured="character?.chatApiKeyConfigured === true"
            :character-id="id"
            assistant="memory"
            :request-save="requestSave"
            :disabled="saving"
            clearable
            @busy-change="setPanelBusy('memory', $event)"
            @clear="markKeyForClear('memory')"
          />

          <AssistantOverridePanel
            v-model:model="draftContextAssistantModel"
            v-model:api-base-url="draftContextAssistantApiBaseUrl"
            v-model:api-key="draftContextAssistantApiKey"
            v-model:temperature="draftContextAssistantTemperature"
            v-model:max-input-tokens="draftContextAssistantMaxInputTokens"
            v-model:max-output-tokens="draftContextAssistantMaxOutputTokens"
            title="语境助手"
            hint="读懂群聊里谁在对谁说话，判断要不要补记忆或知识。只做判断，不代替角色发言。"
            :chat-model="draftChatModel"
            :chat-api-base-url="draftChatApiBaseUrl"
            :chat-api-key-configured="character?.chatApiKeyConfigured === true"
            :character-id="id"
            assistant="context"
            :request-save="requestSave"
            :disabled="saving"
            clearable
            @busy-change="setPanelBusy('context', $event)"
            @clear="markKeyForClear('context')"
          />

          <AssistantOverridePanel
            v-model:model="draftKnowledgeAssistantModel"
            v-model:api-base-url="draftKnowledgeAssistantApiBaseUrl"
            v-model:api-key="draftKnowledgeAssistantApiKey"
            v-model:temperature="draftKnowledgeAssistantTemperature"
            v-model:max-input-tokens="draftKnowledgeAssistantMaxInputTokens"
            v-model:max-output-tokens="draftKnowledgeAssistantMaxOutputTokens"
            title="知识处理助手"
            hint="整理知识候选、辨别重复与冲突。它给出的建议仍要你确认后才会写进知识库。"
            :chat-model="draftChatModel"
            :chat-api-base-url="draftChatApiBaseUrl"
            :chat-api-key-configured="character?.chatApiKeyConfigured === true"
            :character-id="id"
            assistant="knowledge"
            :request-save="requestSave"
            :disabled="saving"
            clearable
            @busy-change="setPanelBusy('knowledge', $event)"
            @clear="markKeyForClear('knowledge')"
          >
            <div class="field">
              <div class="field-head">
                <span class="field-label">聊天里自动收集知识候选</span>
              </div>
              <el-switch
                v-model="draftKnowledgeAutoCollectEnabled"
                aria-label="聊天里自动收集知识候选"
              />
              <p class="field-help">
                打开后，群里出现可复用的概念或纠正时会先记成候选，不会直接入库。
              </p>
            </div>
            <div
              v-if="draftKnowledgeAutoCollectEnabled"
              class="field"
            >
              <div class="field-head">
                <span class="field-label">收谁的聊天</span>
              </div>
              <el-select
                v-model="draftKnowledgeCollectScope"
                class="field-ctl"
                aria-label="知识候选收谁的聊天"
              >
                <el-option
                  label="所有人"
                  value="ALL"
                />
                <el-option
                  label="仅指定成员"
                  value="SELECTED"
                />
              </el-select>
              <p class="field-help">
                选「仅指定成员」后，只有好友档案里打开「作为知识来源」的人（以及主人自己）说的话才会变成候选。知识一旦入库仍是整个角色共用，不影响检索。
              </p>
            </div>
          </AssistantOverridePanel>

          <AssistantOverridePanel
            v-model:model="draftSocialAssistantModel"
            v-model:api-base-url="draftSocialAssistantApiBaseUrl"
            v-model:api-key="draftSocialAssistantApiKey"
            v-model:temperature="draftSocialAssistantTemperature"
            v-model:max-input-tokens="draftSocialAssistantMaxInputTokens"
            v-model:max-output-tokens="draftSocialAssistantMaxOutputTokens"
            title="关系评估助手"
            hint="根据共同经历提出关系变化建议。它只产出建议，不会自动改动任何关系状态。"
            :chat-model="draftChatModel"
            :chat-api-base-url="draftChatApiBaseUrl"
            :chat-api-key-configured="character?.chatApiKeyConfigured === true"
            :character-id="id"
            assistant="social"
            :request-save="requestSave"
            :disabled="saving"
            clearable
            @busy-change="setPanelBusy('social', $event)"
            @clear="markKeyForClear('social')"
          />
        </div>

        <div
          v-show="activeTab === 'voice'"
          class="model-pane"
        >
          <section class="brick">
            <div class="brick-head">
              <div class="brick-head-txt">
                <div class="brick-heading">
                  <h2 class="brick-title">
                    语音合成
                  </h2>
                  <el-tooltip
                    content="合成回复语音，使用独立的语音服务、模型与音色。推荐语速 1.0。"
                    placement="top"
                    :show-after="150"
                  >
                    <button
                      type="button"
                      class="help-trigger"
                      aria-label="查看说明"
                    >
                      <el-icon><QuestionFilled /></el-icon>
                    </button>
                  </el-tooltip>
                </div>
              </div>
              <el-button
                :disabled="operationBusy"
                @click="voiceParametersOpen = true"
              >
                生成参数
              </el-button>
            </div>

            <div class="fields">
              <div class="field">
                <div class="field-head">
                  <span class="field-label">服务商</span>
                </div>
                <el-select
                  v-model="draftVoiceProvider"
                  class="field-ctl"
                  aria-label="语音服务商"
                  @change="applyVoiceProviderTemplate"
                >
                  <el-option
                    label="自动判断（看下面的地址）"
                    value="auto"
                  />
                  <el-option
                    label="OpenAI 兼容（硅基流动 / OpenAI）"
                    value="openai"
                  />
                  <el-option
                    label="MiniMax（中文女声好、延迟 1-3 秒）"
                    value="minimax"
                  />
                  <el-option
                    label="Breeze（可写语气指令、要克隆音色）"
                    value="breeze"
                  />
                </el-select>
              </div>

              <!-- 顺序与右边的对话模型一致：服务商 → API 地址 → API Key。
                   填地址的人八成手里还没有 Key，所以先把「去哪拿」摆在这一行 -->
              <div class="field">
                <div class="field-head">
                  <span class="field-label">API 地址</span>
                  <a
                    v-if="voiceConsoleUrl"
                    class="field-link"
                    :href="voiceConsoleUrl"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    去 {{ voiceProviderName }} 开放平台取 Key
                    <el-icon><TopRight /></el-icon>
                  </a>
                </div>
                <el-input
                  v-model="draftVoiceApiBaseUrl"
                  maxlength="500"
                  aria-label="语音 API 地址"
                  :placeholder="voiceUsesBreeze ? 'https://api.breeze.blue' : voiceUsesMinimax ? 'https://api.minimaxi.com/v1' : 'https://api.siliconflow.cn/v1'"
                />
              </div>

              <div class="field">
                <div class="field-head">
                  <span class="field-label">API Key</span>
                  <span
                    class="pill"
                    :class="voiceKeyConfigured ? 'pill-green' : 'pill-rose'"
                  >{{ voiceKeyConfigured ? "已保存" : "未填写" }}</span>
                </div>
                <ApiKeyInput
                  v-model="draftVoiceApiKey"
                  aria-label="语音 API Key"
                  :placeholder="voiceKeyPlaceholder"
                  clearable
                  @clear="markKeyForClear('voice')"
                />
              </div>

              <div
                v-if="voiceUsesMinimax"
                class="field"
              >
                <div class="field-head">
                  <span class="field-label">MiniMax 空间 ID（GID）</span>
                </div>
                <el-input
                  v-model="draftVoiceGroupId"
                  maxlength="100"
                  aria-label="MiniMax 空间 ID（GID）"
                  placeholder="留空即可；报 GroupId 不匹配时再填"
                />
              </div>

              <div class="field">
                <div class="field-head">
                  <span class="field-label">合成模型</span>
                </div>
                <div class="model-row">
                  <el-select
                    v-model="draftVoiceTtsModel"
                    class="model-select"
                    filterable
                    allow-create
                    default-first-option
                    aria-label="语音合成模型"
                    :placeholder="voiceUsesMinimax ? 'speech-2.5-turbo-preview' : 'FunAudioLLM/CosyVoice2-0.5B'"
                  >
                    <el-option
                      v-for="model in voiceModelOptions"
                      :key="model"
                      :label="model"
                      :value="model"
                    />
                  </el-select>
                  <el-button
                    :loading="fetchingVoiceModels"
                    :disabled="saving || testingVoice"
                    @click="fetchVoiceModels"
                  >
                    <el-icon><Refresh /></el-icon>{{ fetchingVoiceModels ? "获取中…" : "获取模型" }}
                  </el-button>
                  <el-button
                    :loading="testingVoice"
                    :disabled="saving || fetchingVoiceModels"
                    @click="testVoice"
                  >
                    <el-icon><Promotion /></el-icon>{{ testingVoice ? "测试中…" : "测试" }}
                  </el-button>
                </div>
              </div>
            </div>
          </section>

          <el-dialog
            v-model="voiceParametersOpen"
            title="语音合成 · 生成参数"
            width="min(640px, calc(100vw - 32px))"
            class="ms-a generation-dialog"
            append-to-body
          >
            <div class="fields">
              <div class="field">
                <div class="field-head">
                  <span class="field-label">音色</span>
                </div>
                <el-input
                  v-model="draftVoiceTtsVoice"
                  maxlength="100"
                  aria-label="语音音色"
                  :placeholder="voiceUsesBreeze ? 'voc_...（Breeze 里克隆出来的音色 id）' : voiceUsesMinimax ? 'female-shaonv' : 'FunAudioLLM/CosyVoice2-0.5B:claire'"
                />
              </div>

              <div class="field">
                <div class="field-head">
                  <span class="field-label">语速</span>
                </div>
                <div class="knob-ctl">
                  <el-slider
                    v-model="draftVoiceSpeed"
                    class="knob-slider"
                    :min="0.5"
                    :max="2"
                    :step="0.05"
                    aria-label="语音语速"
                  />
                  <el-input-number
                    v-model="draftVoiceSpeed"
                    class="knob-number narrow"
                    :min="0.5"
                    :max="2"
                    :step="0.05"
                    :precision="2"
                    :controls="false"
                    aria-label="语音语速数值"
                  />
                </div>
              </div>

              <!-- Breeze 独有：语气是「写出来」的，不是靠音色自带 -->
              <div
                v-if="voiceUsesBreeze"
                class="field"
              >
                <div class="field-head">
                  <span class="field-label">语气指令</span>
                </div>
                <el-input
                  v-model="draftVoiceInstructions"
                  type="textarea"
                  :rows="2"
                  maxlength="400"
                  show-word-limit
                  aria-label="语音语气指令"
                  placeholder="例：声音软软的、轻轻的，带一点气声，说话有点黏，语气温柔"
                />
              </div>
            </div>
            <template #footer>
              <span class="parameter-save-note">修改保留在草稿中，保存设置后生效。</span>
              <el-button
                :disabled="operationBusy"
                @click="resetRecommendedVoiceSettings"
              >
                恢复标准语速
              </el-button>
              <el-button @click="voiceParametersOpen = false">
                完成
              </el-button>
            </template>
          </el-dialog>

          <!-- 识别和合成是两套配置：Breeze 只做合成，共用一把 Key 只会 401 -->
          <section class="brick">
            <div class="brick-head">
              <div class="brick-head-txt">
                <div class="brick-heading">
                  <h2 class="brick-title">
                    语音识别
                  </h2>
                  <el-tooltip
                    content="将收到的语音转为文字，识别与合成可以使用不同服务；「同语音合成」仅同步语音配置，不使用对话模型配置。"
                    placement="top"
                    :show-after="150"
                  >
                    <button
                      type="button"
                      class="help-trigger"
                      aria-label="查看说明"
                    >
                      <el-icon><QuestionFilled /></el-icon>
                    </button>
                  </el-tooltip>
                </div>
              </div>
              <el-button
                :disabled="saving"
                @click="useSameAsVoice"
              >
                <el-icon><CopyDocument /></el-icon>同语音合成
              </el-button>
            </div>

            <div class="fields">
              <div class="field">
                <div class="field-head">
                  <span class="field-label">服务商</span>
                </div>
                <el-select
                  v-model="draftAsrProvider"
                  class="field-ctl"
                  aria-label="识别服务商"
                  placeholder="自动判断（看下面的地址）"
                  @change="applyAsrProviderTemplate"
                >
                  <el-option
                    label="自动判断（看下面的地址）"
                    value="auto"
                  />
                  <el-option
                    label="OpenAI 兼容（硅基流动 / OpenAI whisper）"
                    value="openai"
                  />
                  <el-option
                    label="MiniMax（asr-1.0，中文识别好）"
                    value="minimax"
                  />
                </el-select>
              </div>

              <div class="field">
                <div class="field-head">
                  <span class="field-label">API 地址</span>
                </div>
                <el-input
                  v-model="draftAsrApiBaseUrl"
                  maxlength="500"
                  aria-label="识别 API 地址"
                  placeholder="https://api.minimaxi.com/v1"
                />
              </div>

              <div class="field">
                <div class="field-head">
                  <span class="field-label">API Key</span>
                  <span
                    class="pill"
                    :class="asrKeyConfigured || syncAsrFromVoice ? 'pill-green' : 'pill-rose'"
                  >{{ syncAsrFromVoice ? "保存后同步" : asrKeyConfigured ? "已保存" : "未填写" }}</span>
                </div>
                <ApiKeyInput
                  v-model="draftAsrApiKey"
                  aria-label="识别 API Key"
                  :placeholder="asrKeyConfigured ? API_KEY_SAVED_PLACEHOLDER : API_KEY_EMPTY_PLACEHOLDER"
                  clearable
                  @clear="markKeyForClear('asr')"
                />
              </div>

              <div class="field">
                <div class="field-head">
                  <span class="field-label">识别模型</span>
                </div>
                <el-input
                  v-model="draftVoiceAsrModel"
                  maxlength="120"
                  aria-label="语音识别模型"
                  placeholder="留空 = 用服务商默认（MiniMax 是 asr-1.0）"
                />
              </div>
            </div>
          </section>
        </div>

        <div
          v-show="activeTab === 'vision'"
          class="model-pane"
        >
          <section class="brick">
            <div class="brick-head">
              <div class="brick-head-txt">
                <div class="brick-heading">
                  <h2 class="brick-title">
                    看图模型
                  </h2>
                  <el-tooltip
                    content="看懂别人发来的图：请选择支持视觉理解的模型，不要选择生图模型。"
                    placement="top"
                    :show-after="150"
                  >
                    <button
                      type="button"
                      class="help-trigger"
                      aria-label="查看说明"
                    >
                      <el-icon><QuestionFilled /></el-icon>
                    </button>
                  </el-tooltip>
                </div>
              </div>
            </div>

            <div class="fields">
              <div class="field">
                <div class="field-head">
                  <span class="field-label">服务商</span>
                </div>
                <el-select
                  :model-value="visionProviderKey"
                  class="field-ctl"
                  aria-label="图片服务商"
                  @change="applyVisionProvider"
                >
                  <el-option
                    v-for="provider in MODEL_PROVIDERS"
                    :key="provider.key"
                    :label="provider.name"
                    :value="provider.key"
                  />
                </el-select>
              </div>

              <div class="field">
                <div class="field-head">
                  <span class="field-label">API 地址</span>
                  <a
                    v-if="visionConsoleUrl"
                    class="field-link"
                    :href="visionConsoleUrl"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    去 {{ visionProviderName }} 开放平台取 Key
                    <el-icon><TopRight /></el-icon>
                  </a>
                </div>
                <el-input
                  v-model="draftVisionApiBaseUrl"
                  maxlength="500"
                  aria-label="图片 API 地址"
                  placeholder="填写图片服务的 API 地址"
                />
              </div>

              <div class="field">
                <div class="field-head">
                  <span class="field-label">API Key</span>
                  <span
                    class="pill"
                    :class="visionKeyConfigured ? 'pill-green' : 'pill-rose'"
                  >{{ visionKeyConfigured ? "已保存" : "未填写" }}</span>
                </div>
                <ApiKeyInput
                  v-model="draftVisionApiKey"
                  aria-label="图片 API Key"
                  :placeholder="visionKeyPlaceholder"
                  clearable
                  @clear="markKeyForClear('vision')"
                />
              </div>

              <div class="field">
                <div class="field-head">
                  <span class="field-label">看图模型</span>
                </div>
                <div class="model-row">
                  <el-select
                    v-model="draftVisionModel"
                    class="model-select"
                    filterable
                    allow-create
                    default-first-option
                    aria-label="看图模型"
                    placeholder="选择或输入支持视觉理解的模型名称"
                  >
                    <el-option
                      v-for="model in visionModelOptions"
                      :key="model"
                      :label="visionModelLabel(model)"
                      :value="model"
                      :disabled="isImageGenerationModel(model)"
                    />
                  </el-select>
                  <el-button
                    :loading="fetchingVisionModels"
                    :disabled="saving || testing || testingVision || testingVoice"
                    @click="fetchVisionModels"
                  >
                    <el-icon><Refresh /></el-icon>{{ fetchingVisionModels ? "获取中…" : "获取模型" }}
                  </el-button>
                  <el-button
                    :loading="testingVision"
                    :disabled="saving || fetchingVisionModels"
                    @click="testVision"
                  >
                    <el-icon><Promotion /></el-icon>{{ testingVision ? "测试中…" : "测试" }}
                  </el-button>
                </div>
              </div>
            </div>
          </section>

          <section class="brick">
            <div class="brick-head">
              <div class="brick-head-txt">
                <div class="brick-heading">
                  <h2 class="brick-title">
                    画图模型
                  </h2>
                  <el-tooltip
                    content="把文字变成一张图。和上面的「看图模型」是两个方向：那个是看懂别人发的图，这个是她自己画。"
                    placement="top"
                    :show-after="150"
                  >
                    <button
                      type="button"
                      class="help-trigger"
                      aria-label="查看说明"
                    >
                      <el-icon><QuestionFilled /></el-icon>
                    </button>
                  </el-tooltip>
                </div>
                <p class="brick-desc">
                  这组只负责「她画图」。开关和频率在「QQ 渠道 → 角色行为 → 画图」，这里留空不会启用任何东西。
                  本地模型经 ComfyUI 出图；切换连接或模型会保留各自草稿，统一保存后生效。
                </p>
              </div>
            </div>

            <div class="fields">
              <div class="field">
                <div class="field-head">
                  <span class="field-label">服务商</span>
                </div>
                <el-select
                  :model-value="imageProviderKey"
                  :disabled="saving || testingImage || fetchingImageModels"
                  class="field-ctl"
                  aria-label="画图服务商"
                  @change="applyImageProvider"
                >
                  <el-option
                    label="MiniMax"
                    value="minimax"
                  />
                  <el-option
                    label="OpenAI 兼容"
                    value="openai"
                  />
                  <el-option
                    label="本地模型（ComfyUI）"
                    value="comfyui"
                  />
                  <el-option
                    label="自定义（按地址判断）"
                    value="custom"
                  />
                </el-select>
              </div>

              <div class="field">
                <div class="field-head">
                  <span class="field-label">{{ isLocalImageProvider ? "引擎地址" : "API 地址" }}</span>
                  <span class="field-help">{{ isLocalImageProvider ? "ComfyUI 的端口，一般不用改" : "留空 = 用环境变量或 MiniMax 默认地址" }}</span>
                </div>
                <el-input
                  v-model="draftImageApiBaseUrl"
                  :disabled="saving || testingImage || fetchingImageModels"
                  @change="changeImageTarget"
                  maxlength="500"
                  aria-label="画图 API 地址"
                  :placeholder="isLocalImageProvider ? LOCAL_IMAGE_DEFAULT_BASE_URL : 'https://api.minimaxi.com/v1'"
                />
                <p
                  v-if="isLocalImageProvider"
                  class="field-help"
                >
                  请先启动装好模型的 ComfyUI，再填它的监听地址。本地出图不按张计费，耗时取决于模型、工作流与硬件。
                </p>
              </div>

              <div
                v-if="!isLocalImageProvider"
                class="field"
              >
                <div class="field-head">
                  <span class="field-label">API Key</span>
                  <span
                    class="pill"
                    :class="imageKeyConfigured ? 'pill-green' : 'pill-rose'"
                  >{{ imageKeyConfigured ? "已保存" : "未填写" }}</span>
                </div>
                <ApiKeyInput
                  v-model="draftImageApiKey"
                  aria-label="画图 API Key"
                  :placeholder="imageKeyPlaceholder"
                  clearable
                  @clear="markKeyForClear('image')"
                />
              </div>

              <div
                v-if="!(isLocalImageProvider && hasWorkflowTemplate)"
                class="field"
              >
                <div class="field-head">
                  <span class="field-label">{{ isLocalImageProvider ? "模型文件（选填）" : "画图模型" }}</span>
                </div>
                <div class="model-row">
                  <el-select
                    v-model="draftImageModel"
                    :disabled="saving || testingImage || fetchingImageModels"
                    @change="changeImageTarget"
                    class="model-select"
                    filterable
                    allow-create
                    default-first-option
                    aria-label="画图模型"
                    :placeholder="isLocalImageProvider ? '留空 = 按档位自动选' : '选择或输入生图模型名称'"
                  >
                    <el-option
                      v-for="model in imageModelOptions"
                      :key="model"
                      :label="model"
                      :value="model"
                    />
                  </el-select>
                  <el-button
                    :loading="fetchingImageModels"
                    :disabled="saving || testing || testingImage"
                    @click="fetchImageModels"
                  >
                    <el-icon><Refresh /></el-icon>{{ fetchingImageModels ? "获取中…" : "获取模型" }}
                  </el-button>
                  <el-button
                    :loading="testingImage"
                    :disabled="saving || fetchingImageModels"
                    @click="testImage"
                  >
                    <el-icon><Promotion /></el-icon>{{ testingImage ? "测试中…" : "测试" }}
                  </el-button>
                </div>
                <p
                  v-if="isLocalImageProvider"
                  class="field-help"
                >
                  留空 = 按档位自动选；也可以填已安装的模型文件名。测试会真的出一张图，自定义工作流的尺寸与步数以工作流为准。
                </p>
                <p
                  v-else
                  class="field-help"
                >
                  Highspeed 是同一模型的高速版，参数完全一样，只改这一个词。测试会真的画一张（按张计费，图不落盘）。
                </p>
              </div>

              <div
                v-if="isLocalImageProvider && !hasWorkflowTemplate"
                class="field-grid"
              >
                <div class="field">
                  <div class="field-head">
                    <span class="field-label">兼容预设</span>
                  </div>
                  <el-select
                    v-model="draftImagePreset"
                    class="field-ctl"
                    aria-label="本地模型兼容预设"
                    :disabled="saving || testingImage || fetchingImageModels"
                  >
                    <el-option
                      label="自动识别（已支持的模型）"
                      value="auto"
                    />
                    <el-option
                      label="Anima 兼容"
                      value="anima"
                    />
                    <el-option
                      label="MOSS 兼容"
                      value="moss"
                    />
                  </el-select>
                  <p class="field-help">
                    {{ imageCapabilitiesHint }}
                  </p>
                </div>
                <div class="field">
                  <div class="field-head">
                    <span class="field-label">出图档位</span>
                    <el-tooltip
                      :content="imageQualityHint"
                      placement="top"
                      popper-class="ms-help-tip"
                      :show-after="150"
                    >
                      <button
                        type="button"
                        class="help-trigger"
                        aria-label="查看档位说明"
                      >
                        <el-icon><QuestionFilled /></el-icon>
                      </button>
                    </el-tooltip>
                  </div>
                  <el-select
                    v-model="draftImageQuality"
                    class="field-ctl"
                    aria-label="出图档位"
                    :disabled="saving || testingImage || fetchingImageModels || !selectedImageFamily"
                  >
                    <el-option
                      v-for="(label, value) in imageQualityLabels"
                      :key="value"
                      :label="label"
                      :value="value"
                    />
                  </el-select>
                </div>
              </div>
              <div
                v-if="!(isLocalImageProvider && hasWorkflowTemplate)"
                :class="isLocalImageProvider ? 'field-grid' : ''"
              >
                <div class="field">
                  <div class="field-head">
                    <span class="field-label">画面尺寸</span>
                  </div>
                  <el-select
                    v-model="draftImageSize"
                    class="field-ctl"
                    aria-label="画面尺寸"
                  >
                    <el-option
                      v-for="option in IMAGE_SIZE_OPTIONS"
                      :key="option.value"
                      :label="option.label"
                      :value="option.value"
                    />
                  </el-select>
                  <p class="field-help">
                    {{ isLocalImageProvider
                      ? "比例和 ComfyUI 的「分辨率选择器」一致；括号里的宽高是按右边预算算出来的，就是引擎会用的尺寸。"
                      : "档位随服务商与模型变化，不支持的那一档不会出现。" }}
                  </p>
                </div>
                <div
                  v-if="isLocalImageProvider"
                  class="field"
                >
                  <div class="field-head">
                    <span class="field-label">像素预算</span>
                  </div>
                  <el-select
                    v-model="draftImageMegapixels"
                    class="field-ctl"
                    aria-label="像素预算"
                    :disabled="saving || testingImage || fetchingImageModels"
                  >
                    <el-option
                      v-for="value in IMAGE_MEGAPIXEL_OPTIONS"
                      :key="value"
                      :label="`${value} MP`"
                      :value="value"
                    />
                  </el-select>
                  <p class="field-help">
                    总像素。2 MP 下 9:16 就是 1088 × 1920，和你手动选的一致；调大更清晰，也更慢更吃显存。
                  </p>
                </div>
              </div>

              <div
                v-if="isLocalImageProvider"
                class="field"
              >
                <div class="field-head">
                  <span class="field-label">工作流模板</span>
                  <span class="field-help">调好的 ComfyUI 工序单</span>
                </div>
                <div class="template-entry">
                  <el-button
                    :disabled="saving"
                    @click="workflowTemplateOpen = true"
                  >
                    <el-icon><SetUp /></el-icon>查看 / 替换模板
                  </el-button>
                  <el-button
                    v-if="hasWorkflowTemplate"
                    :loading="testingImage"
                    :disabled="saving || fetchingImageModels"
                    @click="testImage"
                  >
                    <el-icon><Promotion /></el-icon>{{ testingImage ? "测试中…" : "测试" }}
                  </el-button>
                  <span class="field-help">
                    {{ hasWorkflowTemplate
                      ? "已载入本地工作流模板：模型文件、兼容预设、出图档位、画面尺寸与像素预算均由工作流决定，无需在此选择。"
                      : workflowTemplateInvalidReason
                        ? `工作流模板不可用（${workflowTemplateInvalidReason}），当前已退回现拼模式。`
                        : "模板存在数据目录里，不跟着仓库和角色卡走；保存后下一次出图生效。" }}
                  </span>
                </div>
              </div>
              <div
                v-if="isLocalImageProvider"
                class="field"
              >
                <div class="field-head">
                  <span class="field-label">形象档案</span>
                </div>
                <el-checkbox
                  v-model="draftImageUseVisualProfile"
                  :disabled="saving"
                >
                  使用形象档案
                </el-checkbox>
                <p class="field-help">
                  默认不调用（避免与本地工作流里的角色 LoRA 冲突，或导致参考图覆盖画幅与动作）。勾选后才会注入形象档案描述与参考图。
                </p>
              </div>
              <div
                v-if="isLocalImageProvider"
                class="field"
              >
                <div class="field-head">
                  <span class="field-label">提示词触发词 / 前缀（选填）</span>
                </div>
                <el-input
                  v-model="draftImagePromptPrefix"
                  type="textarea"
                  :rows="3"
                  class="field-ctl"
                  maxlength="1200"
                  show-word-limit
                  :disabled="saving"
                  aria-label="提示词触发词或前缀"
                  placeholder="例如：jnning, an anime girl, ..."
                />
                <p class="field-help">
                  每次本地出图时会自动前置到正向提示词最前面（按逗号标签去重），适合搭配工作流里的角色 LoRA 使用。
                </p>
              </div>
            </div>
          </section>
        </div>

        <!-- 吸底操作条：只留保存。测试按钮跟在各自的模型下面，不再从这里统一触发 -->
        <div class="act-bar">
          <span
            class="act-state"
            :class="{ dirty }"
          >{{ saveStateLabel }}</span>
          <el-button
            type="primary"
            :loading="saving"
            :disabled="testing || assistantsBusy || fetchingModels"
            @click="save(false)"
          >
            {{ saving ? "保存中…" : "保存设置" }}
          </el-button>
        </div>
      </div>

      <ModelUsageAside
        :character="character"
        :provider-label="providerLabel"
        :api-key-source="apiKeySource"
        :daily-usage="dailyUsage"
        :loading-usage="loadingUsage"
        @refresh="loadUsage(false)"
        @logs="modelCallLogsOpen = true"
      />
    </div>
  </div>
</template>

<style scoped>
/* ══════════════════════════════════════════════════════════════
   沿用 A 套「色块平铺」：白砖、零描边、零阴影，
   层次只靠明度差 + 间距。需要盖掉全局类的地方带 `.ms-a` 前缀（(0,3,0)），
   Element 内部结构走 :deep()，两条都靠组件样式晚于 main.css 加载取胜。
   取值只从 token 取：间距 --sp-1..7、圆角 10/8/6、
   字号 12 / 14 / 16 / 22（六档里的四档）、正文色 text / text-2 / dim。
   --faint（2.52:1）只留给序号和分隔符，不承载信息。
   ══════════════════════════════════════════════════════════════ */

.ms-grid { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: var(--sp-5); align-items: start; }
.ms-main { display: flex; min-width: 0; flex-direction: column; gap: var(--sp-4); }
/* 页签内容：一块 pane 就是一组 brick，v-show 切换不丢已填的表单 */
.model-pane { display: flex; min-width: 0; flex-direction: column; gap: var(--sp-4); }

/* 一块砖 = 一组「同一件事」的字段。砖与砖 16，砖内字段也 16，
   但砖头（标题 + 说明）靠字号与颜色差就能认出来，不再多画一条分隔线 */
.ms-a .brick { border-radius: 10px; background: var(--surface); padding: var(--sp-5); }

.help-trigger { display: inline-flex; align-items: center; justify-content: center; border: 0; border-radius: 4px; padding: 2px; background: transparent; color: var(--dim); font-size: 16px; cursor: help; }
.help-trigger:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
.brick-head { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-4); }
.brick-desc { max-width: 44em; margin: var(--sp-1) 0 0; color: var(--dim); font-size: 12px; line-height: 1.65; }
/* 行宽用 em 不用 ch：中文一个字也是 1em，62ch 只够放 ~31 个汉字 */
.ms-a .field-help { max-width: 44em; margin: 0; color: var(--dim); font-size: 12px; line-height: 1.7; }
.knob .field-help { grid-area: help; }
.brick-head-txt { min-width: 0; flex: 1; }
.purpose-note { margin: 12px 0 0; color: var(--dim); font-size: 14px; line-height: 1.7; }
.brick-heading { display: flex; align-items: center; gap: var(--sp-2); }
.brick-title { margin: 0; color: var(--text); font-size: 16px; font-weight: 700; letter-spacing: -.01em; line-height: 1.4; }
.head-act { flex: none; }

/* ── 字段（竖排：标签 → 控件 → 一句解释） ───────────── */
.fields { display: flex; flex-direction: column; gap: var(--sp-4); margin-top: var(--sp-4); }
/* 短控件并排：全宽 800px 的下拉装三个字，纵向还多占两行 */
.field-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-4); }
.field { display: flex; min-width: 0; flex-direction: column; gap: var(--sp-2); }
/* 一个按钮 + 一句说明：说明折行时按钮不能被挤窄 */
.template-entry { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1) var(--sp-3); }
.template-entry .el-button { flex: none; }
/* 标签行：左标签 + 右侧开放平台入口。基线对齐，链接不能比标签高出一截 */
.field-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-1) var(--sp-2); }
.field-label { color: var(--text-2); font-size: 14px; font-weight: 600; line-height: 1.5; }
/* 12px 文字链接只能用 --brand-strong（#bf3a63）：--brand 只有 3.2:1，不到 AA */
.field-link {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-left: auto;
  border-radius: var(--radius-xs);
  color: var(--brand-strong);
  font-size: 12px;
  font-weight: 600;
  text-decoration: none;
  transition: color .14s var(--ease);
}
.field-link:hover { color: var(--brand-btn-h); text-decoration: underline; }
.field-link:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
.field-link .el-icon { font-size: 14px; }
.field-ctl { width: 100%; }

/* 模型下拉 + 「获取模型」同行：select 吃掉剩余宽度，按钮不吃 */
.model-row { display: flex; width: 100%; align-items: center; gap: var(--sp-2); }
.model-select { min-width: 180px; flex: 1; }
.model-row > .el-button { margin-left: 0; flex: none; }
.generation-dialog :deep(.el-dialog__body) { max-height: 65vh; overflow-y: auto; }
.generation-dialog .knob-group { margin-top: 16px; }
.parameter-save-note { margin-right: 12px; color: var(--dim); font-size: 12px; line-height: 1.7; }

/* 语音的验证条：按钮 + 一句成本提示，与字段区用上边框隔开 */
.voice-test-bar, .vision-test-bar { display: flex; align-items: center; gap: var(--sp-3); margin-top: var(--sp-2); border-top: 1px solid var(--surface-3); padding-top: var(--sp-4); }

/* ── 参数（横排：左边说「调它有什么用」，右边落控件） ── */
/* 分两列改成一行一条：说明在半个卡片宽里会折成五六行，把控件挤出视线；
   换成行之后所有控件落在同一条竖线上，扫一眼就知道当前值 */
.knob-group { margin-top: var(--sp-4); border-top: 1px solid var(--surface-3); padding-top: var(--sp-4); }
.knob-group + .knob-group { margin-top: var(--sp-5); }
.knob-group-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-1) var(--sp-3); }
.knob-group-title { margin: 0; color: var(--text); font-size: 14px; font-weight: 700; }
.knob-group-note { color: var(--dim); font-size: 12px; }
.knob {
  display: grid;
  grid-template-areas:
    "label ctl"
    "help  help";
  grid-template-columns: minmax(0, 1fr) 268px;
  align-items: start;
  gap: var(--sp-2) var(--sp-5);
  padding: var(--sp-3) 0;
}
.knob-label { grid-area: label; color: var(--text-2); font-size: 14px; font-weight: 600; line-height: 1.5; }
.knob-ctl { display: flex; grid-area: ctl; align-items: center; gap: var(--sp-2); }
.knob + .knob { border-top: 1px solid var(--surface-3); }
.knob-slider { min-width: 88px; flex: 1; }
.knob-number { width: 100%; }
.knob-number.narrow { width: 84px; flex: none; }
.knob-ctl :deep(.el-input-number .el-input__inner) { text-align: left; font-variant-numeric: tabular-nums; }
.ms-a :deep(.el-slider) { --el-slider-height: 4px; }
.ms-a :deep(.el-slider__button) { width: 14px; height: 14px; border-width: 2px; }

/* ── 吸底操作条 ─────────────────────────────────── */
/* 页面要滚两屏多，主操作必须留在视线里。--bg 不透明垫底，
   上方补 16px 渐隐，避免控件「贴边被切断」的错觉 */
.act-bar {
  position: sticky;
  bottom: 0;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  background: var(--bg);
  padding: var(--sp-3) 0 var(--sp-4);
}
.act-bar::before {
  content: "";
  position: absolute;
  right: 0;
  bottom: 100%;
  left: 0;
  height: var(--sp-4);
  background: linear-gradient(to bottom, rgba(244, 246, 249, 0), var(--bg));
  pointer-events: none;
}
.act-state { margin-right: auto; color: var(--dim); font-size: 12px; font-weight: 600; }
.act-state.dirty { color: var(--brand-strong); }

/* 按钮：36px 与输入框同高；主按钮用 --brand-btn 实色（--brand 只做图标/焦点环） */
.ms-a :deep(.el-button) {
  height: var(--ctl-h);
  border-radius: var(--radius-sm);
  padding: 0 var(--sp-4);
  font-size: 14px;
  font-weight: 600;
}
.ms-a :deep(.el-button--primary) { background: var(--brand-btn); border-color: var(--brand-btn); }
.ms-a :deep(.el-button--primary:hover),
.ms-a :deep(.el-button--primary:focus-visible) { background: var(--brand-btn-h); border-color: var(--brand-btn-h); }
.ms-a :deep(.el-button.is-text) { padding: 0 6px; color: var(--brand-strong); }
.ms-a :deep(.el-button.is-text:hover) { background: var(--brand-soft); color: var(--brand-btn-h); }
.ms-a :deep(.el-button .el-icon) { font-size: 14px; }

/* ── 右栏 ───────────────────────────────────────── */
.ms-side { display: flex; flex-direction: column; gap: var(--sp-4); }
.ms-a .pill { border: 0; }


/* 空态：一句话 + 一颗按钮，不围虚线框 */
.empty-block { border-radius: 10px; background: var(--surface); padding: var(--sp-6) var(--sp-5); }
.empty-block h4 { margin: 0 0 6px; color: var(--text); font-size: 16px; font-weight: 600; }
.empty-block p { max-width: 34em; margin: 0 0 var(--sp-4); color: var(--dim); font-size: 14px; line-height: 1.7; }

/* 1050 以下右栏掉到主内容下面：先读配置，再看数据 */
@media (max-width: 1050px) {
  .ms-grid { grid-template-columns: minmax(0, 1fr); }
  .ms-side { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-4); }
}
@media (max-width: 720px) {
  .ms-a .brick { padding: var(--sp-4); }
  .field-grid { grid-template-columns: minmax(0, 1fr); }
  .knob {
    grid-template-areas: "label" "ctl" "help";
    grid-template-columns: minmax(0, 1fr);
  }
  .knob-ctl { justify-content: flex-start; }
  .knob-number { max-width: 200px; }
  .model-row { flex-wrap: wrap; }
}
@media (max-width: 640px) {
  .ms-side { grid-template-columns: minmax(0, 1fr); }
  .field-link { margin-left: 0; }
  .act-bar { flex-wrap: wrap; }
  .act-state { width: 100%; }
}
</style>
