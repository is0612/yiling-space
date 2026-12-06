/**
 * OneBot v11 forward-WebSocket client. yiling-space connects to a third-party QQ gateway
 * (e.g. SnowLuma) as a WS *client* and receives message events, then calls the gateway's
 * HTTP API to send replies.
 *
 * - Reconnect with exponential backoff (1s → 30s cap).
 * - Liveness probe every 30s (calls get_status); a failed probe triggers a reconnect.
 * - 只把 `post_type === "message"`（私聊/群聊）与「戳一戳」通知往上抛，
 *   其余 notice / request / meta_event 一律忽略。
 */

import { createHash } from "node:crypto";
import { isReadOnlyFriendContent, shouldHideFriendContent, type FriendIdentityKind, type FriendChatPolicy } from "../../friend-chat-policy";
import {
  onebotConversationKey,
  readOnebotCommandText,
  readOnebotDisplayName,
  readOnebotGroupId,
  readOnebotGroupRole,
  readOnebotImages,
  readOnebotMessageId,
  readOnebotMessageText,
  readOnebotMessageParts,
  readOnebotReplyToId,
  readOnebotUserId,
  readOnebotVoices,
  type OnebotGroupRole,
  type OnebotImageRef,
  type OnebotMessageType,
  type OnebotSegment,
  type OnebotVoiceRef,
} from "./types";
import { inspectOnebotRedPacket } from "./red-packet-diagnostics";

/** 出站消息：纯文本，或段数组（表情、图片、@）。 */
export type OnebotOutgoingMessage = string | OnebotSegment[];

export type OnebotConnectionConfig = {
  wsUrl: string;
  httpUrl: string;
  /** WS 鉴权 token，连接时拼成 `?access_token=`；SnowLuma 的 WS token 与 HTTP token 是两个不同的值。 */
  accessToken?: string;
  /** HTTP API auth token. */
  httpToken?: string;
};

export type OnebotResolvedEvent = {
  messageType: OnebotMessageType;
  data: unknown;
  messageId: string;
  userId: string;
  groupId: string;
  /**
   * 临时会话的来源群（`message_type: "private"` + 带 `group_id`）。
   *
   * QQ 里「通过某个群发起临时会话」对 OneBot 也是一条私聊消息，但**回复时必须带上
   * 来源群号**，否则协议端会拒绝（SnowLuma 报「临时会话需要 group_id」一类）。
   * 表现是：她生成了回复、也落了库，消息却发不出去 —— 对方只看到自己说的话。
   * 普通好友私聊这里为空。
   */
  tempGroupId: string;
  conversationKey: string;
  displayName: string;
  content: string;
  /** 这一条消息里带的图。正文里只有 `[图片]`，直链在这里等「看图」旁路来取。 */
  images: OnebotImageRef[];
  /** 这一条消息里带的语音。正文里只有 `[语音]`，直链在这里等「听懂语音」旁路来取。 */
  voices: OnebotVoiceRef[];
  selfId: string;
  /** 群成员身份；私聊或网关未提供时为 member。 */
  senderRole: OnebotGroupRole;
  /**
   * 这条是「戳一戳」而不是一句话。
   *
   * 只有戳的是**她本人**时才会往上抛（别人互戳在解析这一步就丢掉了），
   * 所以下游可以把它当成「有人叫了她一声」，等同于被 @。
   * 正文被统一成 {@link POKE_CONTENT}，模型看到的是一个人做出的动作。
   */
  poke?: OnebotPokeInfo;
};

export type OnebotPokeInfo = {
  /** 被戳的人；解析侧已经确认这就是她自己。 */
  targetId: string;
  /** 网关给的原始动作文案（「拍了拍」/「我的脑袋」），只用来写日志。 */
  action: string;
  suffix: string;
};

type OnebotMessageAssociation = Readonly<Pick<OnebotResolvedEvent,
  "messageType" | "messageId" | "userId" | "groupId" | "tempGroupId" | "conversationKey" | "selfId">>;

const parsedEventAssociations = new WeakMap<OnebotResolvedEvent, {
  kind: "message" | "poke";
  association: OnebotMessageAssociation;
  data: unknown;
  replyToId: string;
  latestImageText?: Readonly<{ commandText: string; fingerprint: string; mentionIds: readonly string[] }>;
}>();

// A3 admits only text and well-formed mentions. Do not use the flattened
// command text to decide whether there was a reply or other protocol segment.
function readLatestImageText(data: unknown, content: string) {
  const payload = data as { message?: unknown; raw_message?: unknown; post_type?: unknown; message_type?: unknown;
    message_id?: unknown; user_id?: unknown; group_id?: unknown; self_id?: unknown; sub_type?: unknown; sender?: { group_id?: unknown } | null } | null;
  const message = payload?.message;
  const raw = payload?.raw_message;
  const mentionIds: string[] = [];
  const validMentionId = (id: string) => id === "all" || /^[1-9]\d*$/u.test(id);
  const readCq = (value: string, ids?: string[]) => {
    for (const match of value.matchAll(/\[CQ:/giu)) {
      const at = /^\[CQ:at,qq=(all|[1-9]\d*)(?:,name=[^\[\],]*)?\]/u.exec(value.slice(match.index));
      if (!at) return false;
      ids?.push(at[1]!);
    }
    return true;
  };
  if (raw !== undefined && (typeof raw !== "string" || !readCq(raw))) return;
  if (typeof message === "string") {
    if (!readCq(message, mentionIds)) return;
  } else if (Array.isArray(message)) {
    for (const item of message) {
      if (!item || typeof item !== "object" || Array.isArray(item)) return;
      const { type, data: fields } = item as OnebotSegment;
      if (!fields || typeof fields !== "object" || Array.isArray(fields)) return;
      if (type === "text") {
        if (typeof fields.text !== "string" || /\[CQ:/iu.test(fields.text)) return;
      } else if (type === "at") {
        const qq = fields.qq;
        if (!(typeof qq === "string" || (typeof qq === "number" && Number.isSafeInteger(qq))) || !validMentionId(String(qq))) return;
        mentionIds.push(String(qq));
      } else return;
    }
  } else return;
  const commandText = readOnebotCommandText(data);
  if (!commandText) return;
  const envelope = [payload?.post_type, payload?.message_type, payload?.message_id, payload?.user_id,
    payload?.group_id, payload?.self_id, payload?.sub_type, payload?.sender?.group_id];
  return Object.freeze({ commandText, mentionIds: Object.freeze(mentionIds),
    fingerprint: createHash("sha256").update(JSON.stringify([envelope, message, raw, content])).digest("hex") });
}

function rememberEventAssociation(event: OnebotResolvedEvent, kind: "message" | "poke"): OnebotResolvedEvent {
  const { messageType, messageId, userId, groupId, tempGroupId, conversationKey, selfId } = event;
  parsedEventAssociations.set(event, {
    kind, association: Object.freeze({ messageType, messageId, userId, groupId, tempGroupId, conversationKey, selfId }),
    data: event.data, replyToId: kind === "message" ? readOnebotReplyToId(event.data) : "",
    latestImageText: kind === "message" ? readLatestImageText(event.data, event.content) : undefined,
  });
  return event;
}

function readEventAssociation(event: OnebotResolvedEvent, kind: "message" | "poke"): OnebotMessageAssociation | undefined {
  const parsed = parsedEventAssociations.get(event);
  if (parsed?.kind !== kind) return;
  const original = parsed.association;
  return (Object.keys(original) as Array<keyof OnebotMessageAssociation>)
    .every(key => event[key] === original[key]) ? original : undefined;
}

/** Only a protocol message can supply a capability message association. */
export function readOnebotMessageAssociation(event: OnebotResolvedEvent): OnebotMessageAssociation | undefined {
  return readEventAssociation(event, "message");
}

/** The original, unchanged text and addressing evidence for an A3 candidate. */
export function readOnebotLatestImageText(event: OnebotResolvedEvent) {
  const parsed = parsedEventAssociations.get(event);
  if (!parsed?.latestImageText || parsed.data !== event.data || !readOnebotMessageAssociation(event) || event.poke
    || (event.messageType === "private" && privateQuoteSource(event.data) !== event.tempGroupId)) return;
  const current = readLatestImageText(event.data, event.content);
  return current?.fingerprint === parsed.latestImageText.fingerprint ? parsed.latestImageText : undefined;
}

export function isParsedOnebotPoke(event: OnebotResolvedEvent): boolean {
  const original = readEventAssociation(event, "poke");
  return !!original && event.poke?.targetId === original.selfId;
}

export type OnebotHandlers = {
  onMessage: (event: OnebotResolvedEvent) => void | Promise<unknown>;
  onStatus?: (status: "connecting" | "ready" | "disconnected" | "error", detail?: string) => void;
};

function isMessageEvent(data: unknown): boolean {
  const record = data as { post_type?: unknown; message_type?: unknown } | null;
  if (record?.post_type !== "message") return false;
  const mt = record.message_type;
  return mt === "private" || mt === "group";
}

/**
 * 戳一戳的正文。
 *
 * 用「动作」而不是「一句话」的写法：模型看到 `member_3: （戳了戳你）` 会当成一个动作，
 * 而不是一句可以接话的台词。带全角括号还有个副作用 —— 不会被当成系统播报
 * （`looksLikeSystemMessage` 要「≥8 字且以句号结尾」），也不会被当成叫到她的名字。
 */
export const POKE_CONTENT = "（戳了戳你）";

/** `post_type=notice` + `notice_type=notify` + `sub_type=poke`，SnowLuma 的群戳/私戳都是这个形状。 */
function isPokeNotice(data: unknown): boolean {
  const record = data as { post_type?: unknown; notice_type?: unknown; sub_type?: unknown } | null;
  return record?.post_type === "notice" && record.notice_type === "notify" && record.sub_type === "poke";
}

/**
 * 把「戳一戳」翻译成一条可处理的入站事件。
 *
 * 为什么要有这一步：QQ 的戳一戳是 notice，不是 message，而这条管道全部按「一条消息」
 * 建模（攒批、闸门、转录、落库）。与其为它在闸门和管道里再开一套旁路，不如在这里
 * 翻译成一条正文为 `（戳了戳你）` 的合成消息 —— 下游一行都不用改，`poke` 字段负责
 * 告诉闸门「这是有人在叫她」。
 *
 * 三条判据，缺一不可：
 *  - 戳的是**她本人**（`target_id === self_id`）：别人互戳是别人的私事，解析阶段就丢掉；
 *  - 有 `self_id`：不知道她是谁就没法判断戳的是不是她，宁可不动；
 *  - 有发件人和会话键：路由靠它。
 *
 * `message_id` 是合成的：notice 事件没有消息 id，而落库的幂等键是
 * `(conversationId, externalMessageId)`。同一秒同一个人戳多次会被合并成一轮（攒批本来就这么做）。
 */
export function resolveOnebotPokeEvent(data: unknown): OnebotResolvedEvent | null {
  if (!isPokeNotice(data)) return null;
  const record = data as {
    self_id?: unknown;
    sender_id?: unknown;
    target_id?: unknown;
    action?: unknown;
    suffix?: unknown;
  } | null;
  const selfId = String(record?.self_id ?? "");
  const targetId = record?.target_id === undefined || record?.target_id === null ? "" : String(record.target_id);
  if (!selfId || targetId !== selfId) return null;

  const groupId = readOnebotGroupId(data);
  const messageType: OnebotMessageType = groupId ? "group" : "private";
  const userId = readOnebotUserId(data) || String(record?.sender_id ?? "");
  const conversationKey = onebotConversationKey(messageType, data);
  if (!userId || !conversationKey) return null;

  return rememberEventAssociation({
    messageType,
    data,
    messageId: `poke:${conversationKey}:${userId}:${Date.now()}`,
    userId,
    groupId,
    // 戳一戳没有临时会话这回事：有 group_id 就是群戳，没有就是好友私戳。
    tempGroupId: "",
    conversationKey,
    // notice 里没有昵称。群聊的显示名由 member 别名表按 QQ 号补，不需要在这里编一个。
    displayName: "",
    content: POKE_CONTENT,
    images: [],
    voices: [],
    selfId,
    senderRole: "member",
    poke: {
      targetId,
      action: typeof record?.action === "string" ? record.action : "",
      suffix: typeof record?.suffix === "string" ? record.suffix : "",
    },
  }, "poke");
}

function safeJson(value: unknown): unknown {
  if (typeof value !== "string") return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

/**
 * 临时会话的来源群号。
 *
 * OneBot v11 里「通过群发起的临时会话」仍是一条 private 消息，群号通常挂在
 * **`sender.group_id`** 上（SnowLuma 就是这么发的：`convertPrivateMessage` 只在
 * `sub_type === "group"` 时写 `sender.group_id`）。有的网关放在顶层 `data.group_id`，
 * 两个位置都看一遍 —— 这个字段读错不会有任何报错，只是「消息永远发不出去」。
 *
 * 2026-11-01 实况：只读顶层 `group_id` 时，临时会话的回复一直按普通私聊发，
 * 网关回 `result=16 发送失败，请先添加对方为好友`，两条 ASSISTANT 记录躺在库里、
 * 对方一条没收到。
 */
function readTempConversationGroupId(data: unknown): string {
  const record = data as {
    group_id?: unknown;
    sender?: { group_id?: unknown } | null;
  } | null;
  const candidates = [record?.sender?.group_id, record?.group_id];
  for (const raw of candidates) {
    if (raw === undefined || raw === null) continue;
    const value = String(raw).trim();
    // 只认非零群号：有些网关会给普通私聊塞一个 0。
    if (value && value !== "0") return value;
  }
  return "";
}

/** Parses a raw WS text frame into a resolved event, or null if it's not a handleable message. */
export function resolveOnebotEvent(data: unknown): OnebotResolvedEvent | null {
  const record = data as { message_type?: unknown; self_id?: unknown } | null;
  const messageType = record?.message_type;
  if (messageType !== "private" && messageType !== "group") return null;

  const content = readOnebotMessageText(data);
  const messageId = readOnebotMessageId(data);
  const userId = readOnebotUserId(data);
  const conversationKey = onebotConversationKey(messageType, data);
  if (!messageId || !conversationKey) return null;

  const event: OnebotResolvedEvent = {
    messageType,
    data,
    messageId,
    userId,
    groupId: messageType === "group" ? String((data as { group_id?: unknown } | null)?.group_id ?? "") : "",
    /**
     * 临时会话：私聊消息里带来源群号（网关用 `sub_type: "group"` 标记这种形状，
     * 群号放在 `sender.group_id`）。普通好友私聊取不到，为空。
     */
    tempGroupId: messageType === "private"
      ? readTempConversationGroupId(data)
      : "",
    conversationKey,
    displayName: readOnebotDisplayName(data),
    content,
    images: readOnebotImages(data),
    voices: readOnebotVoices(data),
    selfId: String(record?.self_id ?? ""),
    senderRole: readOnebotGroupRole(data),
  };
  return isMessageEvent(data) ? rememberEventAssociation(event, "message") : event;
}

export type OnebotPrivateQuote = { messageId: string; content?: string; isSelf?: boolean; image?: import("../../image-facts").GeneratedImageFacts; images?: import("../../image-understanding").ChannelImageRef[]; imageTextParts?: import("../../media-text").ImageTextPart[] };

type QuoteMedia = Pick<OnebotPrivateQuote, "messageId" | "content" | "isSelf" | "images" | "imageTextParts"> & { authorQq?: string; readOnly?: true };

export type VerifiedOnebotQuote = Readonly<{
  messageId: string;
  authorQq: string;
  isSelf: boolean;
  images: readonly Readonly<NonNullable<QuoteMedia["images"]>[number]>[];
  imageTextParts: readonly Readonly<import("../../media-text").ImageTextPart>[];
}>;

type QuoteMediaEntry<T> = Readonly<{ array: T[] | undefined; elements: readonly T[]; snapshot: readonly Readonly<T>[] }>;
const verifiedQuoteSources = new WeakMap<OnebotResolvedEvent, WeakMap<object, {
  evidence: VerifiedOnebotQuote;
  authorQq: string | undefined;
  content: string | undefined;
  readOnly: true | undefined;
  images: QuoteMediaEntry<NonNullable<QuoteMedia["images"]>[number]>;
  parts: QuoteMediaEntry<NonNullable<QuoteMedia["imageTextParts"]>[number]>;
}>>();

function snapshotQuoteMedia<T extends object>(array: T[] | undefined): QuoteMediaEntry<T> {
  const elements = [...(array ?? [])];
  return { array, elements, snapshot: Object.freeze(elements.map(row => Object.freeze({ ...row }))) };
}

function quoteMediaMatches<T extends object>(current: T[] | undefined, recorded: QuoteMediaEntry<T>): boolean {
  return current === recorded.array && (current?.length ?? 0) === recorded.elements.length
    && recorded.elements.every((original, index) => {
      const snapshot = recorded.snapshot[index]!;
      if (current?.[index] !== original) return false;
      const keys = Object.keys(snapshot) as Array<keyof T>;
      return Object.keys(original).length === keys.length
        && keys.every(key => Object.hasOwn(original, key) && Object.is(original[key], snapshot[key]));
    });
}

function matchesQuoteRequest(event: OnebotResolvedEvent, target: string): boolean {
  const parsed = parsedEventAssociations.get(event);
  return !!readOnebotMessageAssociation(event) && parsed?.data === event.data && parsed?.replyToId === target
    && readOnebotReplyToId(event.data) === target
    && (event.messageType !== "private" || privateQuoteSource(event.data) === event.tempGroupId);
}

function rememberVerifiedQuote(event: OnebotResolvedEvent, quote: QuoteMedia, authorQq: string): void {
  const isSelf = authorQq === event.selfId;
  if (!matchesQuoteRequest(event, quote.messageId) || !/^\d+$/u.test(event.selfId) || quote.isSelf !== isSelf) return;
  const images = snapshotQuoteMedia(quote.images);
  const parts = snapshotQuoteMedia(quote.imageTextParts);
  if (!images.snapshot.length && !isSelf) return;
  const evidence: VerifiedOnebotQuote = Object.freeze({ messageId: quote.messageId, authorQq, isSelf,
    images: images.snapshot, imageTextParts: parts.snapshot });
  let byQuote = verifiedQuoteSources.get(event);
  if (!byQuote) verifiedQuoteSources.set(event, byQuote = new WeakMap());
  byQuote.set(quote, { evidence, authorQq: quote.authorQq, content: quote.content, readOnly: quote.readOnly, images, parts });
}

/** A verified target is source evidence only. It never authenticates the requester or grants vision. */
export function readVerifiedOnebotQuote(event: OnebotResolvedEvent, quote: unknown): VerifiedOnebotQuote | undefined {
  if (!quote || typeof quote !== "object") return;
  const recorded = verifiedQuoteSources.get(event)?.get(quote);
  if (!recorded || !matchesQuoteRequest(event, recorded.evidence.messageId)) return;
  const current = quote as QuoteMedia;
  if (current.messageId !== recorded.evidence.messageId || current.isSelf !== recorded.evidence.isSelf
    || current.authorQq !== recorded.authorQq || current.content !== recorded.content || current.readOnly !== recorded.readOnly
    || !quoteMediaMatches(current.images, recorded.images) || !quoteMediaMatches(current.imageTextParts, recorded.parts)) return;
  return recorded.evidence;
}

const isProtocolId = (value: unknown) => typeof value === "string" || (typeof value === "number" && Number.isSafeInteger(value));

/** Stronger media evidence than the compatible textual private quote path. */
function privateQuoteSource(raw: unknown): string | undefined {
  if (!raw || typeof raw !== "object") return;
  const data = raw as { sub_type?: unknown; group_id?: unknown; sender?: { group_id?: unknown } | null };
  const ids = new Set<string>();
  for (const value of [data.sender?.group_id, data.group_id]) {
    if (value === undefined || value === null || value === "" || value === 0 || value === "0") continue;
    if (!isProtocolId(value) || !/^\d+$/u.test(String(value))) return;
    ids.add(String(value));
  }
  if (ids.size > 1 || (data.sub_type === "group" && !ids.size)) return;
  return ids.values().next().value ?? "";
}

/** 回查单条引用；发送者和收件人必须能证明属于当前私聊，缺证据只保留引用 id。 */
export async function resolveOnebotPrivateQuote(
  config: OnebotConnectionConfig,
  event: OnebotResolvedEvent,
  options?: { resolveGeneratedImage?: (messageId: string) => Promise<import("../../image-facts").GeneratedImageFacts | null> },
): Promise<OnebotPrivateQuote | undefined> {
  if (event.messageType !== "private") return undefined;
  const messageId = readOnebotReplyToId(event.data);
  if (!messageId) return undefined;
  const unresolved: OnebotPrivateQuote = { messageId };
  const requestUserId = event.userId, requestSelfId = event.selfId, requestTempGroupId = event.tempGroupId;
  const id = (value: unknown): string =>
    (typeof value === "string" || typeof value === "number") && /^\d+$/.test(String(value)) ? String(value) : "";
  try {
    const raw = await callOnebotAction(config, "get_msg", { message_id: messageId });
    if (!raw || typeof raw !== "object") return unresolved;
    const data = raw as Record<string, unknown>;
    if (data.message_type !== "private") return unresolved;
    if (data.message_id !== undefined && String(data.message_id) !== messageId) return unresolved;
    const peer = id(requestUserId);
    const self = id(requestSelfId);
    if (!peer || !self || peer === self) return unresolved;
    const senderRecord = data.sender && typeof data.sender === "object" ? data.sender as Record<string, unknown> : undefined;
    const sender = id(senderRecord?.user_id) || id(data.user_id);
    const user = id(data.user_id);
    const target = id(data.target_id);
    if (sender !== peer && sender !== self) return unresolved;
    // SnowLuma/get_msg 的 sender 是作者；user_id 可能是作者，也可能是私聊对端。
    // 自己发送的消息必须另有对端证据，只有 sender=self 绝不能证明属于哪一位好友。
    if (sender === self) {
      if (target ? target !== peer : user !== peer) return unresolved;
      if (user && user !== self && user !== peer) return unresolved;
    } else {
      if (target && target !== self) return unresolved;
      if (user && user !== peer) return unresolved;
    }
    const text = readOnebotMessageText(data).trim();
    const senderIsSelf = sender === self;
    if (!text && !senderIsSelf) return unresolved;
    const content = text.length > 2000 ? `${text.slice(0, 1989)}\n[引用原文已截断]` : text;
    const images = readOnebotImages(data);
    const image = senderIsSelf && images.length ? await options?.resolveGeneratedImage?.(messageId).catch(() => null) : null;
    const quote: OnebotPrivateQuote = { messageId, ...(content ? { content } : {}), isSelf: senderIsSelf, ...(image ? { image } : {}), ...(images.length ? { images, imageTextParts: readOnebotMessageParts(data) } : {}) };
    const verified = !Array.isArray(raw) && /^-?\d+$/u.test(messageId) && isProtocolId(data.message_id)
      && (data.sender === undefined || (senderRecord && !Array.isArray(senderRecord)))
      && (senderRecord?.user_id === undefined || (isProtocolId(senderRecord.user_id) && Boolean(id(senderRecord.user_id))))
      && (data.user_id === undefined || (isProtocolId(data.user_id) && Boolean(user)))
      && (data.target_id === undefined || (isProtocolId(data.target_id) && Boolean(target)))
      && requestUserId === event.userId && requestSelfId === event.selfId && requestTempGroupId === event.tempGroupId
      && privateQuoteSource(raw) === requestTempGroupId;
    if (verified) rememberVerifiedQuote(event, quote, sender);
    return text || readVerifiedOnebotQuote(event, quote) ? quote : unresolved;
  } catch {
    return unresolved;
  }
}

export type OnebotGroupQuote = {
  messageId: string; authorQq?: string; speaker?: string; content?: string; isSelf?: boolean;
  kind?: FriendIdentityKind; readOnly?: true; excludeFromGrowth?: true;
  image?: import("../../image-facts").GeneratedImageFacts;
  images?: import("../../image-understanding").ChannelImageRef[];
  imageTextParts?: import("../../media-text").ImageTextPart[];
};
export type OnebotGroupQuoteForTurn = Omit<OnebotGroupQuote, "authorQq"> & { member?: string };

/**
 * 回查一条引用的结果。
 *
 * 失败必须分种类：只有 `fetch` 是**瞬时**的（网关抖动、超时、HTTP 不通），值得重试一次；
 * `shape` / `empty` 是这条消息本身的样子（不存在、形状对不上、只有一张图没有正文），
 * 再问一遍也不会变，`skip` 则是这条消息压根没有引用段。
 *
 * 以前这四种一起揉成 `{ messageId }` 静默返回，于是「他在回谁」会在没有任何记录的情况下
 * 消失 —— 模型看到的只剩一句悬空的问话，很容易当成冲自己来的（2026-11-21 21:31 实测）。
 */
type OnebotGroupQuoteRead =
  | { quote: OnebotGroupQuote; verified?: { groupId: string; selfId: string } }
  | { quote?: undefined; verified?: undefined; messageId?: string; failure: "skip" | "shape" | "empty" | "fetch"; detail?: string };

/** 默认 3 秒对网关冷启动偏紧；重试翻倍，但不越过这个上限。 */
const ONEBOT_QUOTE_RETRY_CAP_MS = 5_000;

async function readOnebotGroupQuote(
  config: OnebotConnectionConfig,
  event: OnebotResolvedEvent,
  options?: { timeoutMs?: number; fallbackSelfId?: string },
): Promise<OnebotGroupQuoteRead> {
  if (event.messageType !== "group") return { failure: "skip" };
  const messageId = readOnebotReplyToId(event.data);
  if (!messageId) return { failure: "skip" };
  const selfId = event.selfId || options?.fallbackSelfId || "";
  const groupId = event.groupId;
  if (!/^-?\d+$/u.test(messageId) || !/^\d+$/u.test(groupId) || !/^\d+$/u.test(selfId)) return { messageId, failure: "shape" };
  try {
    const raw = await callOnebotAction(config, "get_msg", { message_id: messageId }, { timeoutMs: options?.timeoutMs ?? 3_000 });
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { messageId, failure: "shape" };
    const data = raw as Record<string, unknown>;
    if (data.message_type !== "group" || String(data.group_id ?? "") !== groupId
      || String(data.message_id ?? "") !== messageId) return { messageId, failure: "shape" };
    const sender = data.sender && typeof data.sender === "object" && !Array.isArray(data.sender)
      ? data.sender as Record<string, unknown> : {};
    const authorQq = String(sender.user_id ?? data.user_id ?? "");
    if (!/^\d+$/u.test(authorQq) || (data.user_id !== undefined && String(data.user_id) !== authorQq)) return { messageId, failure: "shape" };
    const content = readOnebotMessageText(data).trim();
    const images = readOnebotImages(data);
    const verified = event.selfId === selfId && isProtocolId(data.group_id) && isProtocolId(data.message_id)
      && isProtocolId(sender.user_id ?? data.user_id) && (data.user_id === undefined || isProtocolId(data.user_id));
    if (!content && (!verified || authorQq !== selfId)) return { messageId, failure: "empty" };
    return { ...(verified ? { verified: { groupId, selfId } } : {}), quote: {
      messageId, authorQq, speaker: readOnebotDisplayName(data).slice(0, 80),
      content: content.slice(0, 2000), isSelf: authorQq === selfId,
      ...(images.length ? { images, imageTextParts: readOnebotMessageParts(data) } : {}),
    } };
  } catch (error) {
    return { messageId, failure: "fetch", detail: error instanceof Error ? error.message : String(error) };
  }
}

/** Missing outbound receipts do not prevent a same-room read of a single original message. */
export async function resolveOnebotGroupQuote(
  config: OnebotConnectionConfig,
  event: OnebotResolvedEvent,
  options?: { timeoutMs?: number },
): Promise<OnebotGroupQuote | undefined> {
  const read = await readOnebotGroupQuote(config, event, options);
  if (read.quote) return read.quote;
  return read.messageId ? { messageId: read.messageId } : undefined;
}

/** Resolve unique targets, not the first four message positions; never send here. */
export async function resolveOnebotGroupQuotes(
  config: OnebotConnectionConfig,
  events: readonly OnebotResolvedEvent[],
  options: {
    cached: (messageId: string) => OnebotGroupQuote | undefined;
    canReadAuthor: (authorQq: string) => boolean | Promise<boolean>;
    authorPolicy?: (authorQq: string) => { kind: FriendIdentityKind; policy: FriendChatPolicy } | Promise<{ kind: FriendIdentityKind; policy: FriendChatPolicy }> | undefined;
    formatText: (text: string) => string;
    memberCode: (authorQq: string) => string;
    remember?: (messageId: string, quote: OnebotGroupQuoteForTurn & { authorQq?: string }) => void;
    timeoutMs?: number;
    fallbackSelfId?: string;
    resolveGeneratedImage?: (messageId: string) => Promise<import("../../image-facts").GeneratedImageFacts | null>;
  },
): Promise<Map<string, OnebotGroupQuoteForTurn>> {
  const targets = new Map<string, OnebotResolvedEvent>();
  const result = new Map<string, OnebotGroupQuoteForTurn>();
  const room = events.find(event => event.messageType === "group");
  if (!room) return result;
  const eligible = events.filter(event => event.messageType === "group" && event.groupId === room.groupId
    && (event.selfId || options.fallbackSelfId) === (room.selfId || options.fallbackSelfId));
  for (const event of eligible) {
    const id = readOnebotReplyToId(event.data);
    if (!id) continue;
    result.set(event.messageId, { messageId: id });
    if (!targets.has(id) && targets.size < 4) targets.set(id, event);
  }
  const authors = new Map<string, string>();
  const verifiedTargets = new Map<string, NonNullable<OnebotGroupQuoteRead["verified"]>>();
  const resolved = new Map(await Promise.all([...targets].map(async ([id, event]) => {
    const cached = options.cached(id);
    let read: OnebotGroupQuoteRead;
    const needsVerifiedMedia = Boolean(cached?.isSelf || (cached?.content && /\[(?:图片|表情包)\]/u.test(cached.content) && !cached.images?.length));
    const canUseCachedText = cached?.messageId === id && Boolean(cached.content && cached.authorQq);
    if (cached?.authorQq && !await options.canReadAuthor(cached.authorQq)) return [id, { messageId: id }] as const;
    if (cached && canUseCachedText && !needsVerifiedMedia) {
      read = { quote: cached };
    } else {
      read = await readOnebotGroupQuote(config, event, { timeoutMs: options.timeoutMs, fallbackSelfId: options.fallbackSelfId });
      if (!read.quote && read.failure === "fetch") {
        // 丢的是「他在回谁」，事后无法重建；这条请求只有一次，重试成本远低于答错人。
        const retryTimeoutMs = Math.min(ONEBOT_QUOTE_RETRY_CAP_MS, (options.timeoutMs ?? 3_000) * 2);
        read = await readOnebotGroupQuote(config, event, { timeoutMs: retryTimeoutMs, fallbackSelfId: options.fallbackSelfId });
        if (!read.quote) {
          // 失败必须留下痕迹：否则下一次还是「她突然把别人的话接成自己的」，
          // 而日志里什么都没有。
          console.warn("[onebot] 引用取不到", {
            groupId: event.groupId, messageId: id, attempts: 2,
            reason: read.failure, detail: read.detail,
          });
        }
      }
    }
    const quote = read.quote ?? (canUseCachedText ? cached : undefined);
    if (!quote?.authorQq || (!quote.content && !read.verified) || !await options.canReadAuthor(quote.authorQq)) return [id, { messageId: id }] as const;
    const policy = await options.authorPolicy?.(quote.authorQq);
    if (policy && shouldHideFriendContent(policy.kind, policy.policy)) return [id, { messageId: id }] as const;
    authors.set(id, quote.authorQq);
    if (read.verified) verifiedTargets.set(id, read.verified);
    const image = quote.isSelf ? await options.resolveGeneratedImage?.(id).catch(() => null) ?? quote.image : quote.image;
    return [id, { ...(image ? { image } : {}), ...(quote.images?.length ? { images: quote.images, imageTextParts: quote.imageTextParts?.map(part => part.type === "text" ? { ...part, text: options.formatText(part.text) } : part) } : {}), messageId: id, content: options.formatText(quote.content ?? "").slice(0, 2000),
      ...(policy ? { kind: policy.kind } : {}),
      ...(policy?.kind === "AI" ? { excludeFromGrowth: true as const } : {}),
      ...(policy && isReadOnlyFriendContent(policy.kind, policy.policy) ? { readOnly: true as const } : {}),
      ...(quote.speaker ? { speaker: quote.speaker } : {}), member: options.memberCode(quote.authorQq),
      ...(quote.isSelf !== undefined ? { isSelf: quote.isSelf } : {}),
    }] as const;
  })));
  for (const event of eligible) {
    const id = readOnebotReplyToId(event.data);
    if (resolved.has(id)) {
      const selected: OnebotGroupQuoteForTurn = resolved.get(id)!;
      const author = authors.get(id);
      // Give each requesting event its own projection even when the gateway read was shared.
      const quote: OnebotGroupQuoteForTurn = { ...selected,
        ...(selected.images ? { images: selected.images.map(ref => ({ ...ref })) } : {}),
        ...(selected.imageTextParts ? { imageTextParts: selected.imageTextParts.map(part => ({ ...part })) } : {}),
      };
      const verified = verifiedTargets.get(id);
      if (author && verified?.groupId === event.groupId && verified?.selfId === event.selfId) rememberVerifiedQuote(event, quote, author);
      result.set(event.messageId, quote);
      options.remember?.(event.messageId, { ...quote,
        ...(quote.images ? { images: quote.images.map(ref => ({ ...ref })) } : {}),
        ...(quote.imageTextParts ? { imageTextParts: quote.imageTextParts.map(part => ({ ...part })) } : {}),
        ...(author ? { authorQq: author } : {}),
      });
    }
  }
  return result;
}

/**
 * 补齐图片直链。
 *
 * 网关推送的事件里，`image` 段有时只带 `file`、不带 `url` —— 直链要网关额外问一次 QQ，
 * 能省就省了。而「看图」旁路只认 `url`：空串等于「这条消息没有图」，静默跳过，
 * 用户看到的就是她只回了句 `[图片]`，配置、Key、模型全都对。
 *
 * 同一个 message_id 用 `get_msg` 回查就能拿到完整直链，所以缺的时候补一次。
 * **只在真缺时发请求**：绝大多数事件本来就带 url，不增加开销。
 * 补不上就原样返回 —— 看图只是少一句描述，不能挡住回话。
 */
export async function fillOnebotImageUrls(
  config: OnebotConnectionConfig,
  messageId: string,
  images: OnebotImageRef[],
): Promise<OnebotImageRef[]> {
  if (!images.length || images.every((image) => image.url)) return images;
  let refetched: OnebotImageRef[];
  try {
    const payload = await callOnebotAction(config, "get_msg", { message_id: messageId });
    refetched = readOnebotImages(payload);
  } catch {
    return images;
  }
  // 段数对不上就不猜：错位补出来的直链会把 A 图的描述安到 B 图上，比不补更糟。
  if (refetched.length !== images.length) return images;
  // Refetch only repairs transport URLs. Observation fields retain the original event's provenance.
  return images.map((image, index) =>
    image.url ? image : { ...image, url: refetched[index]?.url ?? "" });
}

/**
 * 把 WS token 拼进 URL 查询串。
 *
 * OneBot v11 两种带法（`Authorization: Bearer` 头与 `?access_token=` 查询参数）SnowLuma 都认，
 * 但 Node 内置的 WebSocket 不支持自定义握手头，所以只能走查询参数。
 * 地址里已经自带 access_token（用户手填或网关给的）就不重复拼。
 * ⚠️ 返回值里含明文 token，只能用来建连接，不许写日志、不许落库。
 */
function withWsAccessToken(url: string, token: string | undefined): string {
  if (!token) return url;
  if (/[?&]access_token=/.test(url)) return url;
  return `${url}${url.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(token)}`;
}

/**
 * Connects to the OneBot gateway and dispatches message events. Resolves with a `close`
 * function once the socket is open; the returned promise rejects on the first connection
 * failure so the supervisor can back off and retry. Abort also cancels a pending handshake;
 * the returned close function waits for onclose before a replacement socket is started.
 */
export function connectOnebot(
  config: OnebotConnectionConfig,
  handlers: OnebotHandlers,
  signal?: AbortSignal,
): Promise<() => Promise<void>> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("ONEBOT_STOPPED"));
      return;
    }
    const socket = new WebSocket(withWsAccessToken(config.wsUrl, config.accessToken));
    let probeTimer: ReturnType<typeof setInterval> | null = null;
    let settled = false;
    let closedByCaller = false;
    let resolveClosed!: () => void;
    const closed = new Promise<void>((done) => { resolveClosed = done; });
    let probeAbort: AbortController | undefined;

    const clearProbe = () => {
      probeAbort?.abort();
      if (probeTimer) {
        clearInterval(probeTimer);
        probeTimer = null;
      }
    };

    const startProbe = () => {
      clearProbe();
      probeTimer = setInterval(async () => {
        try {
          probeAbort?.abort();
          probeAbort = new AbortController();
          await fetch(config.httpUrl + "/get_status", {
            signal: probeAbort.signal,
            headers: config.httpToken ? { authorization: "Bearer " + config.httpToken } : {},
          });
        } catch {
          // Probe failed: the gateway may be down. Close so the caller can reconnect.
          try {
            socket.close();
          } catch {
            // already closing
          }
        }
      }, 30_000);
      probeTimer.unref?.();
    };

    const close = () => {
      closedByCaller = true;
      clearProbe();
      try {
        socket.close();
      } catch {
        // already closing
      }
      return closed;
    };
    const abort = () => { void close(); };
    signal?.addEventListener("abort", abort, { once: true });

    socket.onopen = () => {
      if (closedByCaller) { void close(); return; }
      handlers.onStatus?.("ready");
      startProbe();
      if (!settled) {
        settled = true;
        resolve(close);
      }
    };

    socket.onmessage = async (event) => {
      const text = typeof event.data === "string" ? event.data : Buffer.from(event.data).toString("utf8");
      const payload = safeJson(text);
      // 红包只做结构诊断：不记录消息正文、QQ 号、凭据或完整原始事件。
      const redPacketDiagnostic = inspectOnebotRedPacket(payload);
      if (redPacketDiagnostic) {
        console.info("[onebot] 检测到疑似 QQ 红包事件", redPacketDiagnostic);
      }
      // 消息走原来的解析；戳一戳（notice）翻译成一条合成事件后走同一条路。
      const resolved = isMessageEvent(payload) ? resolveOnebotEvent(payload) : resolveOnebotPokeEvent(payload);
      if (!resolved) return;
      try {
        await handlers.onMessage(resolved);
      } catch (error) {
        handlers.onStatus?.("error", error instanceof Error ? error.message : String(error));
      }
    };

    /**
     * 一个 socket 的 error 可能连发几百次（网关不可达时实测 9 秒 835 次，还能把调用栈打爆）。
     * 只认第一次：close() 里置了 closedByCaller，后续事件直接丢掉，
     * 否则每一发都会写一次状态、刷一行日志，页面上看到的就是状态反复跳。
     *
     * ⚠️ 光丢弃还不够：握手失败时有些运行时不派发 close 事件，socket 卡在 CONNECTING，
     * 这个 Promise 就永远不 settle —— supervisor 会一直等它，再也不重试。
     * 所以这里主动 reject，让退避重连照常进行。
     */
    socket.onerror = () => {
      if (closedByCaller) return;
      handlers.onStatus?.("error", "ONEBOT_WS_ERROR");
      void close();
      if (!settled) {
        settled = true;
        reject(new Error("ONEBOT_WS_ERROR"));
      }
    };

    socket.onclose = (event) => {
      clearProbe();
      signal?.removeEventListener("abort", abort);
      resolveClosed();
      // 带上关闭码：1006 是网络/握手异常，1008 通常是鉴权或策略拒绝，两者排查方向完全不同。
      handlers.onStatus?.("disconnected", `code=${event.code}${event.reason ? ` reason=${event.reason}` : ""}`);
      if (!settled) {
        settled = true;
        reject(new Error("ONEBOT_WS_CLOSED: OneBot WebSocket 在就绪前关闭。"));
      }
      if (!closedByCaller) {
        // Unexpected drop: the caller's reconnect loop will re-invoke connectOnebot.
        handlers.onStatus?.("error", "ONEBOT_WS_CLOSED");
      }
    };
  });
}

export type OnebotSendReceipt = { messageId: string | null; privateSource?: "regular" | "temporary"; refused?: import("../pipeline").ChannelReplyRefusalReason };
export function readOnebotSendReceipt(data: unknown): OnebotSendReceipt {
  const value = data && typeof data === "object" ? (data as { message_id?: unknown }).message_id : undefined;
  return { messageId: typeof value === "string" && /^-?\d+$/u.test(value) ? value
    : typeof value === "number" && Number.isSafeInteger(value) ? String(value) : null };
}

/**
 * 发一条私聊。`message` 是纯文本或段数组（face / image / at），也就是 v11 的 CQ 消息。
 *
 * `tempGroupId` 是**临时会话**的来源群：QQ 里通过群发起的临时会话（非好友），
 * 回复必须带上它，网关才会走 `sendGroupTempMessage`；不带就会按普通好友私聊发，
 * 被拒成 `result=16 发送失败，请先添加对方为好友`。失败是静默的 —— 库里有一条
 * ASSISTANT 记录、对方一条没收到，表现就是「她好像不会回私信」。
 *
 * 带上之后还留一次退回：网关侧的临时会话是**内存态**（`tempSessions`，进程重启即丢），
 * 也可能对方这两天已经把她加成了好友。两种情况都该按普通私聊再试一次 ——
 * 少这一次重试，用户看到的就是「重启网关之后私信全不回」。
 */
export async function sendOnebotPrivateMessage(
  config: OnebotConnectionConfig,
  userId: string,
  message: OnebotOutgoingMessage,
  tempGroupId?: string,
  beforeSubmit?: () => OnebotSendReceipt["refused"],
): Promise<OnebotSendReceipt> {
  const refused = beforeSubmit?.();
  if (refused) return { messageId: null, refused };
  if (!tempGroupId) {
    return { ...readOnebotSendReceipt(await callOnebotAction(config, "send_private_msg", { user_id: Number(userId), message })), privateSource: "regular" };
  }
  try {
    return { ...readOnebotSendReceipt(await callOnebotAction(config, "send_private_msg", {
      user_id: Number(userId),
      group_id: Number(tempGroupId),
      message,
    })), privateSource: "temporary" };
  } catch (tempError) {
    const tempReason = tempError instanceof Error ? tempError.message : String(tempError);
    // An unknown outcome may already have delivered; never duplicate it via the fallback.
    if (!isOnebotSendRejected(tempError)) throw tempError;
    console.warn(
      "[onebot] 临时会话发送失败，退回普通私聊：",
      tempReason,
      JSON.stringify({ userId, tempGroupId }),
    );
    const refused = beforeSubmit?.();
    if (refused) return { messageId: null, refused };
    try {
      return { ...readOnebotSendReceipt(await callOnebotAction(config, "send_private_msg", { user_id: Number(userId), message })), privateSource: "regular" };
    } catch (plainError) {
      // 两条都失败时把两边的理由都带上：只有「请先添加对方为好友」能解释为什么发不出去，
      // 只有「no such temp session」能解释为什么带了群号也没用。
      const plainReason = plainError instanceof Error ? plainError.message : String(plainError);
      throw new AggregateError([tempError, plainError], `ONEBOT_SEND_PRIVATE_FAILED: 临时会话失败（${tempReason}）；普通私聊失败（${plainReason}）。`);
    }
  }
}

/**
 * 发布群公告。SnowLuma 的扩展动作，要求登录的小号在群里是管理员。
 * OneBot v11 标准没有公告接口；换网关时要确认动作名与参数。
 */
export async function sendOnebotGroupNotice(
  config: OnebotConnectionConfig,
  groupId: string,
  content: string,
): Promise<void> {
  await callOnebotAction(config, "_send_group_notice", {
    group_id: Number(groupId),
    content,
  });
}

/** Sends a group message through the OneBot HTTP API. */
export async function sendOnebotGroupMessage(
  config: OnebotConnectionConfig,
  groupId: string,
  message: OnebotOutgoingMessage,
): Promise<OnebotSendReceipt> {
  return readOnebotSendReceipt(await callOnebotAction(config, "send_group_msg", { group_id: Number(groupId), message }));
}

/**
 * 发 QQ 收藏夹里的一张表情（SnowLuma 扩展 action，OneBot 标准里没有）。
 *
 * 与「图片段」的区别不是能不能看见，而是 QQ 怎么对待它：
 * `image` 段是一条聊天图片（长按是「保存图片」），这个走的是原生表情通道
 * （实测 `get_msg` 回来是 `sub_type: 1` + `summary: "[动画表情]"` + `qq_expression` 路径）。
 * 所以能走这条就走这条，本地那 200px 的副本只在 QQ 收藏里没有时才用。
 *
 * `emojiId` 必须是**完整的** `<QQ号>_0_0_0_<md5>_0_0`：
 * 同名的 `mface` 段要的是裸 md5 且字段名是驼峰 `emojiId`，两者别混。
 */
export async function sendOnebotCustomFace(
  config: OnebotConnectionConfig,
  target: { messageType: "group" | "private"; groupId: string; userId: string; tempGroupId?: string },
  emojiId: string,
): Promise<{ messageId: number | null }> {
  const scope = target.messageType === "group" && target.groupId
    ? { group_id: Number(target.groupId) }
    // 临时会话发收藏表情同样要带来源群，理由与 sendOnebotPrivateMessage 相同。
    : {
        user_id: Number(target.userId),
        ...(target.tempGroupId ? { group_id: Number(target.tempGroupId) } : {}),
      };
  const data = await callOnebotAction(config, "send_custom_face", { ...scope, emoji_id: emojiId });
  const messageId = (data as { message_id?: unknown } | null)?.message_id;
  return { messageId: typeof messageId === "number" ? messageId : null };
}

/**
 * 调一次网关 HTTP API 的超时。
 *
 * **必须带超时**：网关抖一下（WS 掉线重连期间）这条请求会一直挂着不返回，
 * 而私聊的发送是在串行队列里 `await` 的 —— 一个挂死的发送会把后面所有私聊堵死，
 * 表现是「她不回我私聊了」，日志里却一条错误都没有（2026-11-06 实测）。
 */
const ONEBOT_ACTION_TIMEOUT_MS = 15_000;

/** Only an explicit protocol rejection proves that retrying cannot duplicate a message. */
export function isOnebotSendRejected(error: unknown): boolean {
  if (error instanceof AggregateError) return error.errors.length === 2 && error.errors.every(item =>
    item instanceof Error && /^ONEBOT_SEND_\d+:/.test(item.message));
  return error instanceof Error && /^ONEBOT_SEND_\d+:/.test(error.message);
}

export async function callOnebotAction(
  config: OnebotConnectionConfig,
  action: string,
  params: Record<string, unknown>,
  options?: { timeoutMs: number },
): Promise<unknown> {
  const requiresSendConfirmation = action === "send_group_msg" || action === "send_private_msg" || action === "send_custom_face";
  const response = await fetch(config.httpUrl + "/" + action, {
    method: "POST",
    ...(requiresSendConfirmation || action === "_send_group_notice" ? { redirect: "error" as const } : {}),
    headers: {
      "content-type": "application/json",
      ...(config.httpToken ? { authorization: "Bearer " + config.httpToken } : {}),
    },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(options ? Math.max(1, Math.min(ONEBOT_ACTION_TIMEOUT_MS, options.timeoutMs)) : ONEBOT_ACTION_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`ONEBOT_SEND_HTTP_${response.status}: 发送 OneBot 消息失败。`);
  }
  // ⚠️ OneBot v11 发送失败时 HTTP 仍是 200，错误藏在 retcode 里（被风控、小号下线、群已解散）。
  // 只看 response.ok 会把「没发出去」当成「发成功」，还要等用户来问「她怎么不回我」。
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    if (requiresSendConfirmation) throw new Error("ONEBOT_SEND_UNCONFIRMED: 网关未确认消息发送结果。");
    return undefined;
  }
  const record = payload as { retcode?: unknown; status?: unknown; wording?: unknown; message?: unknown } | null;
  const retcode = record?.retcode;
  if (typeof retcode === "number" && retcode !== 0) {
    const detail = typeof record?.wording === "string" && record.wording
      ? record.wording
      : typeof record?.message === "string" && record.message
        ? record.message
        : "未知原因";
    throw new Error(`ONEBOT_SEND_${retcode}: 发送 OneBot 消息失败（${detail}）。`);
  }
  if (requiresSendConfirmation && (retcode !== 0 || (record?.status !== undefined && record.status !== "ok"))) {
    throw new Error("ONEBOT_SEND_UNCONFIRMED: 网关未确认消息发送结果。");
  }
  // 返回 data（message_id 之类），目前只有收藏表情要拿它回读校验；其余调用方忽略即可。
  return (payload as { data?: unknown } | null)?.data;
}


/**
 * 发送前实时核验某个 QQ 号是否仍在指定群里。
 *
 * 历史 group_members 只代表「曾经在群里发过言」，不能证明当前仍是群成员。
 * OneBot 查询失败、返回形状不完整或 UID 不匹配时一律返回 false，调用方必须跳过发送。
 */
export async function verifyOnebotGroupMember(
  config: OnebotConnectionConfig,
  groupId: string,
  userId: string,
): Promise<boolean> {
  if (!/^\d{5,15}$/u.test(groupId) || !/^\d{5,15}$/u.test(userId)) return false;
  try {
    const data = await callOnebotAction(config, "get_group_member_info", {
      group_id: Number(groupId),
      user_id: Number(userId),
      no_cache: true,
    });
    if (!data || typeof data !== "object" || Array.isArray(data)) return false;
    const record = data as { group_id?: unknown; user_id?: unknown };
    return String(record.group_id ?? "") === groupId
      && String(record.user_id ?? "") === userId;
  } catch {
    return false;
  }
}
