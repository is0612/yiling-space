import { createError, readBody } from "h3";
import type { Prisma } from "../../../src/generated/prisma/client";
import { characterInclude, toCharacterDto } from "../../utils/character-dto";
import { readCharacterBody, readCharacterProfilePatch } from "../../utils/character-profile-input";
import { readChatModelSettingsPatch, validateChatApiBaseUrl } from "../../utils/chat-model-config";
import { normalizeComfyBaseUrl } from "../../utils/comfyui-image";
import { loadWorkflowTemplate } from "../../utils/comfy-workflow-template";
import { readImageProfiles, imageConnectionKey, resolveLocalImagePreset } from "../../../shared/utils/local-image-engine";
import { isImageSizeRatio } from "../../../shared/utils/image-size";
import { API_KEY_FIELDS, applyApiKeyWrites, resolveCharacterVoiceApiKey } from "../../utils/credential-encryption";
import { ASSISTANT_FIELDS, resolveAssistantConnection } from "../../utils/assistant-inheritance";
import { readContextAssistantSettingsPatch, validateContextAssistantEnabledConfig } from "../../utils/context-assistant-config";
import { readKnowledgeAssistantSettingsPatch, validateKnowledgeAssistantEnabledConfig } from "../../utils/knowledge-assistant-config";
import { readSocialRelationshipAssessmentAssistantSettingsPatch, validateSocialRelationshipAssessmentAssistantEnabledConfig } from "../../utils/social-relationship-assessment-config";
import { requireActorUserId } from "../../utils/auth";
import { readTrimmedString, requireUuid } from "../../utils/local-api";
import { MEMORY_ITEM_LIMIT_MAX, MEMORY_ITEM_LIMIT_MIN, RECENT_MESSAGE_LIMIT_MAX, RECENT_MESSAGE_LIMIT_MIN } from "../../utils/memory-retrieval";
import { getPrisma } from "../../utils/prisma";
import { readProactivePatch, resolveProactiveSettings } from "../../utils/proactive-settings";
import { readGroupInitiativePatch, resolveGroupInitiativeSettings } from "../../utils/group-initiative-settings";

export default defineEventHandler(async (event) => {
  const ownerId = await requireActorUserId(event);
  const id = requireUuid(getRouterParam(event, "id") ?? "");
  const body = readCharacterBody(await readBody<unknown>(event));
  const prisma = getPrisma();
  const existing = await prisma.character.findFirst({ where: { id, ownerId } });
  if (!existing) throw createError({ statusCode: 404, statusMessage: "角色不存在。" });

  const config = existing.modelConfig && typeof existing.modelConfig === "object" && !Array.isArray(existing.modelConfig)
    ? existing.modelConfig as Record<string, unknown>
    : {};
  const profile = readCharacterProfilePatch(body);
  const data: Prisma.CharacterUpdateInput = { ...profile.data };

  if (body.status !== undefined) {
    const statusMap: Record<string, "ACTIVE" | "PAUSED" | "ARCHIVED"> = {
      "运行中": "ACTIVE", "已暂停": "PAUSED", "未连接": "ARCHIVED",
    };
    if (typeof body.status !== "string" || !statusMap[body.status]) {
      throw createError({ statusCode: 400, statusMessage: "无效的角色状态。" });
    }
    data.status = statusMap[body.status];
  }

  let contextAssistantPatch;
  try {
    contextAssistantPatch = readContextAssistantSettingsPatch(body);
  } catch (error) {
    throw createError({ statusCode: 400, statusMessage: error instanceof Error ? error.message : "语境助手配置无效。" });
  }
  let knowledgeAssistantPatch;
  try {
    knowledgeAssistantPatch = readKnowledgeAssistantSettingsPatch(body);
  } catch (error) {
    throw createError({ statusCode: 400, statusMessage: error instanceof Error ? error.message : "知识处理助手配置无效。" });
  }
  let socialRelationshipAssessmentAssistantPatch;
  try {
    socialRelationshipAssessmentAssistantPatch = readSocialRelationshipAssessmentAssistantSettingsPatch(body);
  } catch (error) {
    throw createError({ statusCode: 400, statusMessage: error instanceof Error ? error.message : "关系评估助手配置无效。" });
  }
  const modelConfigPatch: Record<string, unknown> = {
    ...profile.modelConfig,
    ...contextAssistantPatch.config,
    ...knowledgeAssistantPatch.config,
    ...socialRelationshipAssessmentAssistantPatch.config,
  };
  /** 语音 Key 的明文只在这里短暂停留，落库前一定加密；不写日志、不回显。 */
  let voiceApiKeyPlain = "";
  let clearVoiceApiKey = false;
  /** 识别专用 Key：合成与识别不是同一家时用，留空则回落到共用的语音 Key。 */
  let asrApiKeyPlain = "";
  let clearAsrApiKey = false;
  /** 页面点过「同语音合成」：服务端把合成那把 Key 复制到识别（Key 不经过浏览器）。 */
  let syncAsrFromVoice = false;
  /** 图片（看图）模型的 Key：与语音同理，几乎必然是另一家服务商，单独一把。 */
  let visionApiKeyPlain = "";
  let clearVisionApiKey = false;
  /** 画图（文生图）的 Key：与看图分开 —— 看图可能在智谱，画图可能在 MiniMax。 */
  let imageApiKeyPlain = "";
  let clearImageApiKey = false;
  /** 记忆助手的 Key 与主聊天模型独立保存，不能互相回落。 */
  let memoryAssistantApiKeyPlain = "";
  let clearMemoryAssistantApiKey = false;
  /** 关系评估助手专用 Key：只在服务端短暂接收明文，落库前加密。 */
  const socialRelationshipAssessmentAssistantApiKeyPlain = socialRelationshipAssessmentAssistantPatch.apiKey;
  const clearSocialRelationshipAssessmentAssistantApiKey = socialRelationshipAssessmentAssistantPatch.clearApiKey;

  if (body.memoryAssistantModel !== undefined) {
    modelConfigPatch.memoryAssistantModel = readTrimmedString(body.memoryAssistantModel, "记忆助手模型名称", 120);
  }
  if (body.memoryAssistantApiBaseUrl !== undefined) {
    if (typeof body.memoryAssistantApiBaseUrl !== "string") {
      throw createError({ statusCode: 400, statusMessage: "记忆助手 API 地址必须是文本。" });
    }
    try {
      const value = body.memoryAssistantApiBaseUrl.trim();
      modelConfigPatch.memoryAssistantApiBaseUrl = value ? validateChatApiBaseUrl(value) : "";
    } catch (error) {
      throw createError({
        statusCode: 400,
        statusMessage: error instanceof Error ? error.message : "记忆助手 API 地址无效。",
      });
    }
  }
  if (body.memoryAssistantApiKey !== undefined) {
    if (typeof body.memoryAssistantApiKey !== "string") {
      throw createError({ statusCode: 400, statusMessage: "记忆助手 API Key 必须是文本。" });
    }
    const key = body.memoryAssistantApiKey.trim();
    if (key.length > 8192) throw createError({ statusCode: 400, statusMessage: "记忆助手 API Key 不能超过 8192 个字符。" });
    if (key) memoryAssistantApiKeyPlain = key;
  }
  if (body.clearMemoryAssistantApiKey !== undefined) {
    if (typeof body.clearMemoryAssistantApiKey !== "boolean") {
      throw createError({ statusCode: 400, statusMessage: "清除记忆助手 API Key 的参数无效。" });
    }
    clearMemoryAssistantApiKey = body.clearMemoryAssistantApiKey;
  }
  if (body.memoryAssistantEnabled !== undefined) {
    if (typeof body.memoryAssistantEnabled !== "boolean") {
      throw createError({ statusCode: 400, statusMessage: "记忆助手开关必须是布尔值。" });
    }
    modelConfigPatch.memoryAssistantEnabled = body.memoryAssistantEnabled;
  }
  const memoryAssistantNumericSettings: Array<[string, string, number, number, boolean]> = [
    ["memoryAssistantTemperature", "记忆助手温度", 0, 2, false],
    ["memoryAssistantMaxInputTokens", "记忆助手最大输入 Token", 4_096, 32_768, true],
    ["memoryAssistantMaxOutputTokens", "记忆助手最大输出 Token", 512, 8_192, true],
  ];
  for (const [key, label, min, max, integerOnly] of memoryAssistantNumericSettings) {
    if (body[key] === undefined) continue;
    const value = typeof body[key] === "number" ? body[key] as number : Number(body[key]);
    if (!Number.isFinite(value) || value < min || value > max || (integerOnly && !Number.isInteger(value))) {
      throw createError({ statusCode: 400, statusMessage: `${label}必须是 ${min} 到 ${max} 之间${integerOnly ? "的整数" : "的数字"}。` });
    }
    modelConfigPatch[key] = value;
  }

  // 额度与预算都是 0 = 不限（预算则回落到默认值），所以允许 0。
  const numericLimits: Array<[string, string, number]> = [
    ["dailyTokenLimit", "每日 token 额度", 100_000_000],
    ["memoryTokenBudget", "记忆 token 预算", 20_000],
    ["snapshotTokenBudget", "快照 token 预算", 20_000],
    // 近期忆泡：0 = 不带（默认），上限和 resolveEventRecentDays 的夹取保持一致。
    ["eventRecentDays", "近期忆泡天数", 14],
  ];
  for (const [key, label, max] of numericLimits) {
    const raw = body[key];
    if (raw === undefined) continue;
    const value = typeof raw === "number" ? raw : Number(raw);
    if (!Number.isFinite(value) || value < 0 || value > max) {
      throw createError({ statusCode: 400, statusMessage: `${label}必须是 0 到 ${max} 之间的数字。` });
    }
    modelConfigPatch[key] = Math.round(value);
  }

  // 最近对话条数：0 不代表「不限」，所以不能塞进上面那个 0 起的循环。
  if (body.recentMessageLimit !== undefined) {
    const value = typeof body.recentMessageLimit === "number" ? body.recentMessageLimit : Number(body.recentMessageLimit);
    if (!Number.isInteger(value) || value < RECENT_MESSAGE_LIMIT_MIN || value > RECENT_MESSAGE_LIMIT_MAX) {
      throw createError({
        statusCode: 400,
        statusMessage: `最近对话条数必须是 ${RECENT_MESSAGE_LIMIT_MIN} 到 ${RECENT_MESSAGE_LIMIT_MAX} 之间的整数。`,
      });
    }
    modelConfigPatch.recentMessageLimit = value;
  }

  // 记忆条数上限：跟回看条数一样，0 不代表「不限」，所以不能塞进上面那个 0 起的循环。
  // 这一项以前只有读、没有写入口 —— 页面上调预算却不见多记，就是因为 12 条先卡住了。
  if (body.memoryItemLimit !== undefined) {
    const value = typeof body.memoryItemLimit === "number" ? body.memoryItemLimit : Number(body.memoryItemLimit);
    if (!Number.isInteger(value) || value < MEMORY_ITEM_LIMIT_MIN || value > MEMORY_ITEM_LIMIT_MAX) {
      throw createError({
        statusCode: 400,
        statusMessage: `记忆条数上限必须是 ${MEMORY_ITEM_LIMIT_MIN} 到 ${MEMORY_ITEM_LIMIT_MAX} 之间的整数。`,
      });
    }
    modelConfigPatch.memoryItemLimit = value;
  }

  if (body.emojiEnabled !== undefined) {
    if (typeof body.emojiEnabled !== "boolean") {
      throw createError({ statusCode: 400, statusMessage: "表情开关必须是布尔值。" });
    }
    modelConfigPatch.emojiEnabled = body.emojiEnabled;
  }

  // 表情额度：「每 N 分钟最多 N 张」。贴图与内置表情共用，按会话分别算。
  // 不设 0 —— 「一张都不许发」应该去关开关，而不是把额度设成 0（那样页面上还开着，只是永远发不出来）。
  const emojiLimits: Array<[string, string, number]> = [
    ["emojiWindowMinutes", "表情额度的分钟数", 1440],
    ["emojiPerWindow", "表情额度里的张数", 20],
  ];
  for (const [key, label, max] of emojiLimits) {
    const raw = body[key];
    if (raw === undefined) continue;
    const value = typeof raw === "number" ? raw : Number(raw);
    if (!Number.isFinite(value) || value < 1 || value > max) {
      throw createError({ statusCode: 400, statusMessage: `${label}必须是 1 到 ${max} 之间的数字。` });
    }
    modelConfigPatch[key] = Math.round(value);
  }

  // 看图开关：和表情开关一样是角色级，只影响 QQ 渠道的被动回复。
  if (body.imageUnderstanding !== undefined) {
    if (typeof body.imageUnderstanding !== "boolean") {
      throw createError({ statusCode: 400, statusMessage: "看图开关必须是布尔值。" });
    }
    modelConfigPatch.imageUnderstanding = body.imageUnderstanding;
  }

  // 偷表情包开关：群里发来的图自动收进她的表情库。角色级，默认关。
  if (body.stickerAutoCollect !== undefined) {
    if (typeof body.stickerAutoCollect !== "boolean") {
      throw createError({ statusCode: 400, statusMessage: "偷表情包开关必须是布尔值。" });
    }
    modelConfigPatch.stickerAutoCollect = body.stickerAutoCollect;
  }

  // 自动捡梗：群聊回复之后顺手扫一次，捡到的先进待确认。默认关 ——
  // 它会在用户不知情时花一次模型调用，得让人自己打开。
  if (body.catchphraseAutoMine !== undefined) {
    if (typeof body.catchphraseAutoMine !== "boolean") {
      throw createError({ statusCode: 400, statusMessage: "自动捡梗开关必须是布尔值。" });
    }
    modelConfigPatch.catchphraseAutoMine = body.catchphraseAutoMine;
  }

  // 语音是两个独立开关：她「能不能说」和「听不听得懂」是两件事，
  // 合成按字符计费、转写按秒计费，合在一起关不掉其中一半。
  if (body.voiceEnabled !== undefined) {
    if (typeof body.voiceEnabled !== "boolean") {
      throw createError({ statusCode: 400, statusMessage: "语音回复开关必须是布尔值。" });
    }
    modelConfigPatch.voiceEnabled = body.voiceEnabled;
  }

  if (body.voiceTranscribe !== undefined) {
    if (typeof body.voiceTranscribe !== "boolean") {
      throw createError({ statusCode: 400, statusMessage: "听懂语音开关必须是布尔值。" });
    }
    modelConfigPatch.voiceTranscribe = body.voiceTranscribe;
  }

  // 发语音的概率：0 = 从不在文字外发语音，100 = 只要是短回复就发。
  if (body.voiceChance !== undefined) {
    const value = typeof body.voiceChance === "number" ? body.voiceChance : Number(body.voiceChance);
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      throw createError({ statusCode: 400, statusMessage: "语音概率必须是 0 到 100 之间的数字。" });
    }
    modelConfigPatch.voiceChance = Math.round(value);
  }

  // 两条语音之间至少隔多少分钟：0 = 不冷却。上限一天，再长等于永久关掉。
  if (body.voiceCooldownMinutes !== undefined) {
    const value = typeof body.voiceCooldownMinutes === "number"
      ? body.voiceCooldownMinutes
      : Number(body.voiceCooldownMinutes);
    if (!Number.isFinite(value) || value < 0 || value > 1440) {
      throw createError({ statusCode: 400, statusMessage: "语音冷却必须是 0 到 1440 分钟之间的数字。" });
    }
    modelConfigPatch.voiceCooldownMinutes = Math.round(value);
  }

  // 语音服务商：地址与模型名都可以在页面上填，不必去改 .env。
  // 空字符串是有效值（= 回落到环境变量 / 角色的聊天地址），所以这里不做「非空」校验。
  for (const [key, label, max] of [
    ["ttsModel", "语音合成模型", 120],
    ["ttsVoice", "语音音色", 100],
    ["asrModel", "语音识别模型", 120],
    // MiniMax 的 GroupId：查询参数，不是密钥但也不是能随便公开的东西。
    ["ttsGroupId", "语音服务 GroupId", 100],
    // Breeze 的演技指令（"声音软软的、带一点气声"），一句话的长度足够。
    ["ttsInstructions", "语音语气指令", 400],
  ] as const) {
    if (body[key] === undefined) continue;
    if (typeof body[key] !== "string") {
      throw createError({ statusCode: 400, statusMessage: `${label}必须是文本。` });
    }
    const value = (body[key] as string).trim();
    if (value.length > max) {
      throw createError({ statusCode: 400, statusMessage: `${label}不能超过 ${max} 个字符。` });
    }
    modelConfigPatch[key] = value;
  }

  /**
   * 语音服务商。空字符串 = 自动判断（看地址里有没有 minimax），
   * 显式写了就必须是认得的那两个 —— 写错了会静默走另一家的协议，报错信息会非常难懂。
   */
  /**
   * 语速。0.5–2.0，缺省 1。
   *
   * 必须能在页面上调：MiniMax 的默认音色本身偏慢，想快一点过去只能改 .env 再重启适配器，
   * 而「重启」这一步在页面上完全没有提示。
   */
  if (body.ttsSpeed !== undefined) {
    const value = typeof body.ttsSpeed === "number" ? body.ttsSpeed : Number(body.ttsSpeed);
    if (!Number.isFinite(value) || value < 0.5 || value > 2) {
      throw createError({ statusCode: 400, statusMessage: "语音语速必须是 0.5 到 2 之间的数字。" });
    }
    modelConfigPatch.ttsSpeed = Math.round(value * 100) / 100;
  }

  /**
   * 语速。0.5–2.0，缺省 1。
   *
   * 必须能在页面上调：MiniMax 的默认音色本身偏慢，想快一点过去只能改 .env 再重启适配器，
   * 而「重启」这一步在页面上完全没有提示。
   */
  if (body.ttsSpeed !== undefined) {
    const value = typeof body.ttsSpeed === "number" ? body.ttsSpeed : Number(body.ttsSpeed);
    if (!Number.isFinite(value) || value < 0.5 || value > 2) {
      throw createError({ statusCode: 400, statusMessage: "语音语速必须是 0.5 到 2 之间的数字。" });
    }
    modelConfigPatch.ttsSpeed = Math.round(value * 100) / 100;
  }

  if (body.ttsProvider !== undefined) {
    if (typeof body.ttsProvider !== "string") {
      throw createError({ statusCode: 400, statusMessage: "语音服务商必须是文本。" });
    }
    const value = body.ttsProvider.trim();
    if (value && value !== "openai" && value !== "minimax" && value !== "breeze") {
      throw createError({
        statusCode: 400,
        statusMessage: "语音服务商只支持 openai（含兼容接口）、minimax 或 breeze。",
      });
    }
    modelConfigPatch.ttsProvider = value;
  }

  if (body.voiceApiBaseUrl !== undefined) {
    if (typeof body.voiceApiBaseUrl !== "string") {
      throw createError({ statusCode: 400, statusMessage: "语音服务地址必须是文本。" });
    }
    try {
      modelConfigPatch.voiceApiBaseUrl = body.voiceApiBaseUrl.trim()
        ? validateChatApiBaseUrl(body.voiceApiBaseUrl)
        : "";
    } catch (error) {
      throw createError({
        statusCode: 400,
        statusMessage: error instanceof Error ? error.message : "语音服务地址无效。",
      });
    }
  }

  if (body.voiceApiKey !== undefined) {
    if (typeof body.voiceApiKey !== "string") {
      throw createError({ statusCode: 400, statusMessage: "语音服务的 API Key 必须是文本。" });
    }
    const key = body.voiceApiKey.trim();
    if (key.length > 8192) throw createError({ statusCode: 400, statusMessage: "API Key 不能超过 8192 个字符。" });
    if (key) voiceApiKeyPlain = key;
  }

  if (body.clearVoiceApiKey !== undefined) {
    if (typeof body.clearVoiceApiKey !== "boolean") {
      throw createError({ statusCode: 400, statusMessage: "清除语音 API Key 的参数无效。" });
    }
    clearVoiceApiKey = body.clearVoiceApiKey;
  }

  if (body.asrProvider !== undefined) {
    if (typeof body.asrProvider !== "string") {
      throw createError({ statusCode: 400, statusMessage: "识别服务商必须是文本。" });
    }
    const value = body.asrProvider.trim();
    // Breeze 只做合成，没有识别端点，所以这里不收它。
    if (value && value !== "openai" && value !== "minimax") {
      throw createError({
        statusCode: 400,
        statusMessage: "识别服务商只支持 openai（含兼容接口）或 minimax。",
      });
    }
    modelConfigPatch.asrProvider = value;
  }

  /**
   * 识别（ASR）单独一份。合成与识别不是同一家时必须能分开填：
   * Breeze 只做合成，把这把 Key 喂给识别服务商只会 401，而报错只写「鉴权失败」。
   * 留空 = 回落到共用的语音 Key（一家全包时的老行为）。
   */
  if (body.asrApiBaseUrl !== undefined) {
    if (typeof body.asrApiBaseUrl !== "string") {
      throw createError({ statusCode: 400, statusMessage: "识别服务地址必须是文本。" });
    }
    try {
      modelConfigPatch.asrApiBaseUrl = body.asrApiBaseUrl.trim()
        ? validateChatApiBaseUrl(body.asrApiBaseUrl)
        : "";
    } catch (error) {
      throw createError({
        statusCode: 400,
        statusMessage: error instanceof Error ? error.message : "识别服务地址无效。",
      });
    }
  }

  if (body.asrApiKey !== undefined) {
    if (typeof body.asrApiKey !== "string") {
      throw createError({ statusCode: 400, statusMessage: "识别服务的 API Key 必须是文本。" });
    }
    const key = body.asrApiKey.trim();
    if (key.length > 8192) throw createError({ statusCode: 400, statusMessage: "API Key 不能超过 8192 个字符。" });
    if (key) asrApiKeyPlain = key;
  }

  if (body.clearAsrApiKey !== undefined) {
    if (typeof body.clearAsrApiKey !== "boolean") {
      throw createError({ statusCode: 400, statusMessage: "清除识别 API Key 的参数无效。" });
    }
    clearAsrApiKey = body.clearAsrApiKey;
  }

  /**
   * 页面上的「同语音合成」：把合成的 Key 在服务端复制一份给识别。
   *
   * Key 明文不回传浏览器，所以复制只能在这里做 —— 前端只送一个开关，
   * 拿不到也传不了 Key。复制过去之后识别就是独立一把，用户改合成那把不会连带影响识别。
   */
  if (body.syncAsrFromVoice !== undefined) {
    if (typeof body.syncAsrFromVoice !== "boolean") {
      throw createError({ statusCode: 400, statusMessage: "同步识别 Key 的参数无效。" });
    }
    syncAsrFromVoice = body.syncAsrFromVoice;
  }

  /**
   * 图片模型：看图（以及以后的生图）用的服务商。
   *
   * 为什么必须能单独填 Key：视觉模型几乎必然不是聊天那一家
   * （DeepSeek 没有视觉接口，gpt-4o-mini 那种“能看但会烧光思考预算”只是兜底），
   * 拿聊天 Key 去打别家地址只会 401，而且错误信息完全指不到这里。
   */
  if (body.visionModel !== undefined) {
    if (typeof body.visionModel !== "string") {
      throw createError({ statusCode: 400, statusMessage: "看图模型的名称必须是文本。" });
    }
    const value = body.visionModel.trim();
    if (value.length > 120) throw createError({ statusCode: 400, statusMessage: "看图模型名称不能超过 120 个字符。" });
    // 空字符串是有效值：表示回落到环境变量 / 对话模型，所以不做「非空」校验。
    modelConfigPatch.visionModel = value;
  }

  if (body.visionApiBaseUrl !== undefined) {
    if (typeof body.visionApiBaseUrl !== "string") {
      throw createError({ statusCode: 400, statusMessage: "看图服务地址必须是文本。" });
    }
    try {
      modelConfigPatch.visionApiBaseUrl = body.visionApiBaseUrl.trim()
        ? validateChatApiBaseUrl(body.visionApiBaseUrl)
        : "";
    } catch (error) {
      throw createError({
        statusCode: 400,
        statusMessage: error instanceof Error ? error.message : "看图服务地址无效。",
      });
    }
  }

  if (body.visionApiKey !== undefined) {
    if (typeof body.visionApiKey !== "string") {
      throw createError({ statusCode: 400, statusMessage: "看图服务的 API Key 必须是文本。" });
    }
    const key = body.visionApiKey.trim();
    if (key.length > 8192) throw createError({ statusCode: 400, statusMessage: "看图 API Key 不能超过 8192 个字符。" });
    if (key) visionApiKeyPlain = key;
  }

  if (body.clearVisionApiKey !== undefined) {
    if (typeof body.clearVisionApiKey !== "boolean") {
      throw createError({ statusCode: 400, statusMessage: "清除看图 API Key 的参数无效。" });
    }
    clearVisionApiKey = body.clearVisionApiKey;
  }

  // Retained image drafts are independent from the active legacy settings.
  if (body.imageProfiles !== undefined) {
    try {
      const profiles = readImageProfiles(body.imageProfiles);
      for (const item of profiles) if (item.apiBaseUrl) {
        item.apiBaseUrl = item.provider === "comfyui" ? normalizeComfyBaseUrl(item.apiBaseUrl) : validateChatApiBaseUrl(item.apiBaseUrl);
      }
      modelConfigPatch.imageProfiles = profiles;
    } catch (error) { throw createError({ statusCode: 400, statusMessage: error instanceof Error ? error.message : "画图预设无效。" }); }
  }
  if (body.imageActiveProfileId !== undefined) {
    if (typeof body.imageActiveProfileId !== "string" || body.imageActiveProfileId.length > 120) throw createError({ statusCode: 400, statusMessage: "画图预设标识无效。" });
    const active = body.imageActiveProfileId.trim();
    const profiles = (modelConfigPatch.imageProfiles ?? config.imageProfiles) as Array<{ id: string }> | undefined;
    if (active && (!Array.isArray(profiles) || !profiles.some(item => item.id === active))) throw createError({ statusCode: 400, statusMessage: "当前画图预设不存在。" });
    modelConfigPatch.imageActiveProfileId = active;
  }
  if (body.imagePreset !== undefined) {
    if (!["auto", "anima", "moss"].includes(String(body.imagePreset))) throw createError({ statusCode: 400, statusMessage: "画图模型预设无效。" });
    modelConfigPatch.imagePreset = body.imagePreset;
  }
  if (body.imageUseVisualProfile !== undefined) {
    if (typeof body.imageUseVisualProfile !== "boolean") throw createError({ statusCode: 400, statusMessage: "「使用形象档案」必须是布尔值。" });
    modelConfigPatch.imageUseVisualProfile = body.imageUseVisualProfile;
  }
  if (body.imagePromptPrefix !== undefined) {
    if (typeof body.imagePromptPrefix !== "string" || body.imagePromptPrefix.length > 1200) throw createError({ statusCode: 400, statusMessage: "提示词触发词无效（最长 1200 字）。" });
    modelConfigPatch.imagePromptPrefix = body.imagePromptPrefix.trim();
  }

  // ── 画图（文生图）────────────────────────────────────────────
  // 和「看图」是两个方向：看图是把群里的图读成文字，画图是把文字变成图。
  // 开关、额度、尺寸都放在这里，凭据单独一把。
  if (body.imageEnabled !== undefined) {
    if (typeof body.imageEnabled !== "boolean") {
      throw createError({ statusCode: 400, statusMessage: "画图开关必须是布尔值。" });
    }
    modelConfigPatch.imageEnabled = body.imageEnabled;
  }

  // 自主配图的概率：0 = 只在她被明确要求时画。被要求时这个概率不参与判定。
  if (body.imageChance !== undefined) {
    const value = typeof body.imageChance === "number" ? body.imageChance : Number(body.imageChance);
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      throw createError({ statusCode: 400, statusMessage: "自主画图概率必须是 0 到 100 之间的数字。" });
    }
    modelConfigPatch.imageChance = Math.round(value);
  }

  // 两张自主配图之间至少隔多少分钟：0 = 不冷却。上限一天。
  if (body.imageCooldownMinutes !== undefined) {
    const value = typeof body.imageCooldownMinutes === "number"
      ? body.imageCooldownMinutes
      : Number(body.imageCooldownMinutes);
    if (!Number.isFinite(value) || value < 0 || value > 1440) {
      throw createError({ statusCode: 400, statusMessage: "画图冷却必须是 0 到 1440 分钟之间的数字。" });
    }
    modelConfigPatch.imageCooldownMinutes = Math.round(value);
  }

  // 每天最多画几张：0 = 不限。上限 200 张 —— 再高就不是「额度」了。
  if (body.imageDailyLimit !== undefined) {
    const value = typeof body.imageDailyLimit === "number" ? body.imageDailyLimit : Number(body.imageDailyLimit);
    if (!Number.isFinite(value) || value < 0 || value > 200) {
      throw createError({ statusCode: 400, statusMessage: "每日画图上限必须是 0 到 200 之间的数字。" });
    }
    modelConfigPatch.imageDailyLimit = Math.round(value);
  }

  // 画面尺寸：本地是比例（1:1 / 2:3 / 9:16 …，和 ComfyUI 的分辨率选择器一致），
  // 云端仍是方 / 竖 / 横。像素由服务端按比例与预算换算，不让人手填宽高。
  if (body.imageSize !== undefined) {
    const value = typeof body.imageSize === "string" ? body.imageSize.trim() : "";
    const semantic = value === "square" || value === "portrait" || value === "landscape";
    if (value && !semantic && !isImageSizeRatio(value)) {
      throw createError({ statusCode: 400, statusMessage: "画面尺寸只支持方/竖/横，或 1:1、2:3、3:2、3:4、4:3、9:16、16:9、21:9。" });
    }
    modelConfigPatch.imageSize = value || "square";
  }

  // 像素预算（百万像素），只有本地引擎按它算宽高。0.5–2，半步。
  if (body.imageMegapixels !== undefined) {
    const value = typeof body.imageMegapixels === "number" ? body.imageMegapixels : Number(body.imageMegapixels);
    if (!Number.isFinite(value) || value < 0.5 || value > 2) {
      throw createError({ statusCode: 400, statusMessage: "像素预算必须是 0.5 到 2 之间的数字（单位：百万像素）。" });
    }
    modelConfigPatch.imageMegapixels = Math.round(value * 2) / 2;
  }

  if (body.imageProvider !== undefined) {
    if (typeof body.imageProvider !== "string") {
      throw createError({ statusCode: 400, statusMessage: "画图服务商必须是文本。" });
    }
    const value = body.imageProvider.trim();
    if (value && value !== "minimax" && value !== "openai" && value !== "comfyui") {
      throw createError({ statusCode: 400, statusMessage: "画图服务商只支持 minimax、openai 或 comfyui（本机引擎）。" });
    }
    modelConfigPatch.imageProvider = value;
  }

  // 出图档位：只有本机引擎（ComfyUI）用得上 —— Turbo 快、Aesthetic 细。
  // 云端服务商按模型名分快慢，存着不影响它们。
  if (body.imageQuality !== undefined) {
    const value = typeof body.imageQuality === "string" ? body.imageQuality.trim() : "";
    if (value && value !== "fast" && value !== "quality") {
      throw createError({ statusCode: 400, statusMessage: "出图档位只支持 fast 或 quality。" });
    }
    modelConfigPatch.imageQuality = value || "fast";
  }

  if (body.imageModel !== undefined) {
    if (typeof body.imageModel !== "string") {
      throw createError({ statusCode: 400, statusMessage: "画图模型名称必须是文本。" });
    }
    // 空字符串是有效值：表示回落到环境变量或默认模型。
    modelConfigPatch.imageModel = body.imageModel.trim().slice(0, 120);
  }

  if (body.imageApiBaseUrl !== undefined) {
    if (typeof body.imageApiBaseUrl !== "string") {
      throw createError({ statusCode: 400, statusMessage: "画图服务地址必须是文本。" });
    }
    /**
     * 本机引擎用另一套校验：`validateChatApiBaseUrl` 为了不让 API Key 流进内网，
     * 生产环境一律拒绝本机和私有地址 —— 而本地引擎恰好就是本机地址，而且没有 Key。
     * 两套规则混用，结果是「打包版里填了 127.0.0.1 就保存不了」。
     */
    const imageProviderForBase = String(modelConfigPatch.imageProvider ?? "").trim();
    try {
      modelConfigPatch.imageApiBaseUrl = body.imageApiBaseUrl.trim()
        ? (imageProviderForBase === "comfyui"
          ? normalizeComfyBaseUrl(body.imageApiBaseUrl)
          : validateChatApiBaseUrl(body.imageApiBaseUrl))
        : "";
    } catch (error) {
      throw createError({
        statusCode: 400,
        statusMessage: error instanceof Error ? error.message : "画图服务地址无效。",
      });
    }
  }

  if (body.imageApiKey !== undefined) {
    if (typeof body.imageApiKey !== "string") {
      throw createError({ statusCode: 400, statusMessage: "画图服务的 API Key 必须是文本。" });
    }
    const key = body.imageApiKey.trim();
    if (key.length > 8192) throw createError({ statusCode: 400, statusMessage: "画图 API Key 不能超过 8192 个字符。" });
    if (key) imageApiKeyPlain = key;
  }

  if (body.clearImageApiKey !== undefined) {
    if (typeof body.clearImageApiKey !== "boolean") {
      throw createError({ statusCode: 400, statusMessage: "清除画图 API Key 的参数无效。" });
    }
    clearImageApiKey = body.clearImageApiKey;
  }

  // 主动找话的设置也挂在 modelConfig 上，但走独立的校验：写入侧宁可报错也不夹取。
  if (body.proactive !== undefined) {
    const current = config.proactive && typeof config.proactive === "object" && !Array.isArray(config.proactive)
      ? config.proactive as Record<string, unknown>
      : {};
    try {
      const patch = readProactivePatch(body.proactive);
      // 存归一化后的完整对象：读的时候就有确定值可对照，不必再猜「这个字段到底存没存过」。
      modelConfigPatch.proactive = resolveProactiveSettings({ proactive: { ...current, ...patch } });
    } catch (error) {
      throw createError({ statusCode: 400, statusMessage: error instanceof Error ? error.message : "主动找话设置无效。" });
    }
  }

  // 群内「冷场了自己找话题」：和主动找话同一套写法，独立的字段与校验。
  if (body.groupInitiative !== undefined) {
    const current = config.groupInitiative && typeof config.groupInitiative === "object" && !Array.isArray(config.groupInitiative)
      ? config.groupInitiative as Record<string, unknown>
      : {};
    try {
      const patch = readGroupInitiativePatch(body.groupInitiative);
      modelConfigPatch.groupInitiative = resolveGroupInitiativeSettings({ groupInitiative: { ...current, ...patch } });
    } catch (error) {
      throw createError({ statusCode: 400, statusMessage: error instanceof Error ? error.message : "群内找话题设置无效。" });
    }
  }

  let settingsPatch;
  try {
    settingsPatch = readChatModelSettingsPatch(body);
  } catch (error) {
    throw createError({ statusCode: 400, statusMessage: error instanceof Error ? error.message : "角色模型参数无效。" });
  }
  const { chatApiKey, clearApiKey, ...safeSettingsPatch } = settingsPatch;
  Object.assign(modelConfigPatch, safeSettingsPatch);

  if (Object.keys(modelConfigPatch).length > 0 || chatApiKey || clearApiKey || voiceApiKeyPlain || clearVoiceApiKey || asrApiKeyPlain || clearAsrApiKey || visionApiKeyPlain || clearVisionApiKey || imageApiKeyPlain || clearImageApiKey || memoryAssistantApiKeyPlain || clearMemoryAssistantApiKey || contextAssistantPatch.apiKey || contextAssistantPatch.clearApiKey || knowledgeAssistantPatch.apiKey || knowledgeAssistantPatch.clearApiKey || socialRelationshipAssessmentAssistantApiKeyPlain || clearSocialRelationshipAssessmentAssistantApiKey) {
    const nextConfig: Record<string, unknown> = { ...config, ...modelConfigPatch };
    if (nextConfig.imageProvider === "comfyui" && !(await loadWorkflowTemplate()) && ["imageModel", "imageProvider", "imagePreset"].some(key => body[key] !== undefined)) {
      const preset = nextConfig.imagePreset === "anima" || nextConfig.imagePreset === "moss" ? nextConfig.imagePreset : "auto";
      if (!resolveLocalImagePreset(String(nextConfig.imageModel ?? ""), preset)) throw createError({ statusCode: 400, statusMessage: "未识别的本地模型，请选择兼容的 Anima 或 MOSS 预设。" });
    }

    /**
     * 八把 Key 一律明文写入。
     *
     * 以前这里逐个 `encryptApiKey()`，于是同一段「清旧密文 / 写新密文」抄了八遍，
     * 漏一把的表现是「保存成功但重启后没了」。现在一张表 + 一个循环，
     * 新增服务商只需在表里加一行。
     *
     * 旧密文字段顺手删掉：同一把 Key 存明文和密文两份，读的时候谁优先就成了一场赌博。
     */
    const keyWrites = [
      { fields: API_KEY_FIELDS.chat, value: chatApiKey, clear: clearApiKey },
      { fields: API_KEY_FIELDS.voice, value: voiceApiKeyPlain, clear: clearVoiceApiKey },
      { fields: API_KEY_FIELDS.vision, value: visionApiKeyPlain, clear: clearVisionApiKey },
      { fields: API_KEY_FIELDS.image, value: imageApiKeyPlain, clear: clearImageApiKey },
      { fields: API_KEY_FIELDS.memoryAssistant, value: memoryAssistantApiKeyPlain, clear: clearMemoryAssistantApiKey },
      { fields: API_KEY_FIELDS.contextAssistant, value: contextAssistantPatch.apiKey, clear: contextAssistantPatch.clearApiKey },
      { fields: API_KEY_FIELDS.knowledgeAssistant, value: knowledgeAssistantPatch.apiKey, clear: knowledgeAssistantPatch.clearApiKey },
      {
        fields: API_KEY_FIELDS.socialRelationshipAssessmentAssistant,
        value: socialRelationshipAssessmentAssistantApiKeyPlain,
        clear: clearSocialRelationshipAssessmentAssistantApiKey,
      },
    ];
    await applyApiKeyWrites(nextConfig, keyWrites);
    // Selecting a retained profile replaces the complete active connection, including an empty key.
    if (body.imageActiveProfileId !== undefined && nextConfig.imageActiveProfileId && Array.isArray(nextConfig.imageProfiles)) {
      const selected = readImageProfiles(nextConfig.imageProfiles).find(item => item.id === nextConfig.imageActiveProfileId);
      if (selected) {
        nextConfig.imageProvider = selected.provider; nextConfig.imageApiBaseUrl = selected.apiBaseUrl;
        nextConfig.imageModel = selected.model; nextConfig.imageSize = selected.size;
        nextConfig.imageQuality = selected.quality; nextConfig.imagePreset = selected.preset;
        delete nextConfig[API_KEY_FIELDS.image.legacy];
        if (selected.apiKey && !clearImageApiKey) nextConfig[API_KEY_FIELDS.image.plain] = selected.apiKey;
        else delete nextConfig[API_KEY_FIELDS.image.plain];
        if (selected.provider === "comfyui" && !resolveLocalImagePreset(selected.model, selected.preset)) throw createError({ statusCode: 400, statusMessage: "未识别的本地模型，请选择兼容的 Anima 或 MOSS 预设。" });
      }
    }

    // 识别是独立一把：合成换成只做合成的服务商之后，共用那把 Key 打识别服务商只会 401。
    // 「同语音合成」：在服务端把合成那把复制过来，用户自己填了识别 Key 时以用户为准。
    delete nextConfig[API_KEY_FIELDS.asr.legacy];
    if (clearAsrApiKey) delete nextConfig[API_KEY_FIELDS.asr.plain];
    else if (asrApiKeyPlain) nextConfig[API_KEY_FIELDS.asr.plain] = asrApiKeyPlain;
    else if (syncAsrFromVoice) {
      const source = await resolveCharacterVoiceApiKey(nextConfig).catch(() => "");
      if (source) nextConfig[API_KEY_FIELDS.asr.plain] = source;
      else console.warn("[voice] 点了「同语音合成」但合成那边没有 Key，识别 Key 保持不变");
    }

    /**
     * 助手默认开启，所以这里**不再**要求「必须有独立的模型名和独立 Key」——
     * 那正是「同一个 Key 填五遍」的来源。改成只有当用户这次**明确打开**时，
     * 才要求能解析出可用连接：留空且地址与对话一致就走继承，够用就放过。
     *
     * 不显式打开时完全不拦：新角色还没有对话模型，拦下来会连角色本身都保存不了。
     * 「配好了没」由 DTO 的 xxxConfigured 布尔告诉页面，由页面提示。
     */
    if (body.memoryAssistantEnabled === true) {
      const connection = await resolveAssistantConnection(nextConfig, ASSISTANT_FIELDS.memory);
      if (!connection.apiKey) {
        throw createError({
          statusCode: 400,
          statusMessage: connection.baseUrlSource === "assistant"
            ? "记忆助手用了单独的 API 地址，必须单独填写它的 API Key（不同服务商不共用同一把 Key）。"
            : "启用记忆助手前，请先配置对话模型的 API Key，或单独填写记忆助手的 Key。",
        });
      }
      try {
        validateChatApiBaseUrl(connection.apiBaseUrl);
      } catch (error) {
        throw createError({
          statusCode: 400,
          statusMessage: error instanceof Error ? error.message : "记忆助手 API 地址无效。",
        });
      }
    }
    // 语境 / 知识 / 关系评估三把 Key 已在上面那张表里统一写过，这里只做配置校验。
    try {
      validateContextAssistantEnabledConfig(nextConfig);
      validateKnowledgeAssistantEnabledConfig(nextConfig);
      validateSocialRelationshipAssessmentAssistantEnabledConfig(nextConfig);
    } catch (error) {
      throw createError({ statusCode: 400, statusMessage: error instanceof Error ? error.message : "助手配置无效。" });
    }
    if (clearImageApiKey && Array.isArray(nextConfig.imageProfiles)) {
      const connection = imageConnectionKey(String(nextConfig.imageProvider ?? ""), String(nextConfig.imageApiBaseUrl ?? ""));
      nextConfig.imageProfiles = readImageProfiles(nextConfig.imageProfiles).map(item => imageConnectionKey(item.provider, item.apiBaseUrl) === connection ? { ...item, apiKey: "" } : item);
    }
    data.modelConfig = nextConfig as Prisma.InputJsonObject;
  }

  const updated = await prisma.character.update({
    where: { id },
    data,
    include: characterInclude,
  });
  return toCharacterDto(updated);
});
