import { sanitizeGeneratedImageFacts, type GeneratedImageFacts } from "./image-facts";

/** Server-written on a channel USER row together with its public body. Not a summary version. */
export const PUBLIC_HISTORY_BODY_VERSION = 1;
export type PublicHistorySurface = "qq-group" | "qq-private" | "web" | "other";
export type PublicGeneratedImageFacts = Pick<GeneratedImageFacts, "origin" | "mode" | "generatedAt" | "requestedDescription">;

type StoredHistoryRow = { role: string; content: string; metadata?: unknown; externalMessageId?: string | null };
const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const unavailable = "[历史原文不可用]";
const index = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** History serializers copy generation facts only; neither state nor description is public history. */
export function readPublicGeneratedImageFacts(value: unknown): PublicGeneratedImageFacts | undefined {
  const source = record(value);
  const safe = sanitizeGeneratedImageFacts({ origin: source.origin, mode: source.mode, generatedAt: source.generatedAt,
    requestedDescription: source.requestedDescription, visual: { status: "not_requested" } });
  if (!safe) return;
  const { origin, mode, generatedAt, requestedDescription } = safe;
  return { origin, mode, ...(generatedAt ? { generatedAt } : {}), ...(requestedDescription ? { requestedDescription } : {}) };
}

function imagePlaceholder(media: readonly unknown[]): string {
  const images = media.map(record).filter(item => item.source === "image");
  if (!images.length) return unavailable;
  if (images.every(item => item.kind === "sticker")) return "[表情包]";
  return "[图片]";
}

function completeNoObservation(metadata: Record<string, unknown>, media: readonly unknown[]): boolean {
  // The writer caps the list at 100. Exactly 100 is ambiguous if an old write omitted the omission marker.
  if (!media.length || media.length >= 100 || Object.hasOwn(metadata, "mediaOmitted")) return false;
  let previousSegment = -1;
  let expectedImage = 0;
  for (const entry of media) {
    const item = record(entry);
    if (!index(item.segmentIndex) || item.segmentIndex <= previousSegment) return false;
    previousSegment = item.segmentIndex;
    const vision = record(item.vision);
    if (item.source === "image") {
      if (item.imageIndex !== expectedImage++ || !["image", "sticker", "unknown"].includes(String(item.kind))) return false;
      if (vision.status === "failed" ? vision.reason !== "description_unavailable"
        : vision.status !== "skipped" || !["not_processed", "not_enabled", "limit", "no_url", "sticker_policy"].includes(String(vision.reason))) return false;
    } else if (item.source === "mface" || item.source === "marketface") {
      if (item.imageIndex !== undefined || vision.status !== "skipped" || vision.reason !== "unsupported_segment") return false;
    } else return false;
  }
  return true;
}

/**
 * Project before any text truncation. Surface is the server-queried conversation provenance,
 * never a user field. Legacy offsets cannot be reconstructed from caption-shaped strings.
 */
export function projectStoredHistoryContent(row: StoredHistoryRow, surface: PublicHistorySurface): string {
  const metadata = record(row.metadata);
  if (row.role === "ASSISTANT") {
    if (surface === "web") return metadata.platform === "qq-onebot" || metadata.source === "channel" ? unavailable : row.content;
    if (surface !== "qq-group" && surface !== "qq-private") return unavailable;
    const delivery = record(metadata.replyDelivery);
    const text = record(delivery.text);
    const refused = record(delivery.refused);
    const expected = index(metadata.replySegments) && metadata.replySegments > 0 ? metadata.replySegments : 1;
    if ((index(text.sent) && text.sent < expected) || refused.sent === 0) return unavailable;
    if (metadata.currentTurnVisualReply === true && (!index(text.sent) || text.sent < expected)) return unavailable;
    return row.content;
  }
  if (row.role !== "USER") return unavailable;
  if (surface === "web") {
    // The web reader selects an owned conversation disconnected from channel bindings.
    return metadata.platform === "qq-onebot" || metadata.source === "channel" ? unavailable : row.content;
  }
  if (surface !== "qq-group" && surface !== "qq-private") return unavailable;
  if (metadata.source !== "channel" || metadata.platform !== "qq-onebot" || !row.externalMessageId) return unavailable;
  if (metadata.publicHistoryBodyVersion === PUBLIC_HISTORY_BODY_VERSION) return row.content;
  // These historical group writes record event.content directly and never enter private sync.
  if (surface === "qq-group" && ["context", "ambient", "mentioned"].includes(String(metadata.storedReason))) return row.content;
  const media: unknown[] = Array.isArray(metadata.media) ? metadata.media : [];
  // Older private writers could commit content before the metadata update. A previous
  // not_processed marker is not a completion receipt for the text currently in that row.
  if (surface === "qq-group" && ["replied", "silent"].includes(String(metadata.storedReason))
    && completeNoObservation(metadata, media)) return row.content;
  return imagePlaceholder(media);
}
