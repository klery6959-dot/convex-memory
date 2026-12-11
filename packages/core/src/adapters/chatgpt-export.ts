/**
 * Authorized ChatGPT export adapter.
 *
 * This adapter only parses files explicitly selected by the user. It never
 * authenticates to ChatGPT, fetches remote data, or uploads content itself.
 * The caller must explicitly send the returned batches to the capture API.
 */

export const CHATGPT_EXPORT_ADAPTER_TYPE = "chatgpt_export" as const;
export const CHATGPT_EXPORT_ADAPTER_VERSION = "1.0.0" as const;

export type CaptureCompleteness = "complete" | "partial" | "unknown";

export interface ChatGPTExportFile {
  name: string;
  text: string;
}

export interface AdapterDiagnostic {
  code: "UNSUPPORTED_MESSAGE_CONTENT" | "MISSING_MESSAGE_ID" | "MISSING_TIMESTAMP";
  file: string;
  conversationId: string;
  nodeId: string;
  detail: string;
}

export interface NormalizedChatGPTMessage {
  source_message_id: string;
  source_created_at?: string;
  role: string;
  content: string;
  metadata: Record<string, unknown>;
}

export interface NormalizedChatGPTConversation {
  source_conversation_id: string;
  title: string;
  started_at?: string;
  metadata: Record<string, unknown>;
  messages: NormalizedChatGPTMessage[];
  snapshot_sha256: string;
}

export interface ChatGPTExportPreview {
  adapter_type: typeof CHATGPT_EXPORT_ADAPTER_TYPE;
  adapter_version: typeof CHATGPT_EXPORT_ADAPTER_VERSION;
  source_files: string[];
  conversation_count: number;
  imported_message_count: number;
  skipped_message_count: number;
  completeness: CaptureCompleteness;
  diagnostics: AdapterDiagnostic[];
  conversations: NormalizedChatGPTConversation[];
}

export interface CaptureIngestRequest {
  source_id: string;
  external_event_id: string;
  source_occurred_at?: string;
  event_metadata: Record<string, unknown>;
  source_cursor: Record<string, unknown>;
  conversation: {
    source_conversation_id: string;
    title: string;
    started_at?: string;
    metadata: Record<string, unknown>;
  };
  messages: Array<{
    source_message_id: string;
    source_created_at?: string;
    role: string;
    content: string;
    metadata: Record<string, unknown>;
  }>;
}

export interface AuthorizedCaptureAdapter<Input, Output> {
  readonly type: string;
  readonly version: string;
  parse(input: Input): Promise<Output>;
}

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asFiniteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function epochSecondsToIso(value: unknown): string | undefined {
  const seconds = asFiniteNumber(value);
  if (seconds === undefined) return undefined;
  const date = new Date(seconds * 1000);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (isObject(value)) {
    return Object.fromEntries(
      Object.keys(value).sort().map((key) => [key, canonicalize(value[key])])
    );
  }
  return value;
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function extractTextParts(content: unknown): string[] | null {
  if (!isObject(content) || !Array.isArray(content.parts)) return null;
  if (!content.parts.every((part) => typeof part === "string")) return null;
  return content.parts as string[];
}

function parseConversation(
  raw: unknown,
  fileName: string,
  diagnostics: AdapterDiagnostic[]
): Promise<NormalizedChatGPTConversation> {
  return (async () => {
    if (!isObject(raw) || typeof raw.id !== "string" || raw.id.length === 0) {
      throw new Error(`Invalid conversation record in ${fileName}: missing string id.`);
    }
    if (!isObject(raw.mapping)) {
      throw new Error(`Invalid conversation ${raw.id} in ${fileName}: missing mapping object.`);
    }

    const nodes = Object.entries(raw.mapping)
      .filter((entry): entry is [string, JsonObject] => isObject(entry[1]))
      .map(([nodeId, node]) => ({ nodeId, node }))
      .sort((a, b) => {
        const aTime = asFiniteNumber(isObject(a.node.message) ? a.node.message.create_time : undefined) ?? Number.POSITIVE_INFINITY;
        const bTime = asFiniteNumber(isObject(b.node.message) ? b.node.message.create_time : undefined) ?? Number.POSITIVE_INFINITY;
        return aTime - bTime || a.nodeId.localeCompare(b.nodeId);
      });

    const messages: NormalizedChatGPTMessage[] = [];
    for (const { nodeId, node } of nodes) {
      const message = node.message;
      if (!isObject(message) || !isObject(message.author)) continue;

      const role = typeof message.author.role === "string" ? message.author.role : "unknown";
      const parts = extractTextParts(message.content);
      if (parts === null) {
        diagnostics.push({
          code: "UNSUPPORTED_MESSAGE_CONTENT",
          file: fileName,
          conversationId: raw.id,
          nodeId,
          detail: "Message content is not a parts array containing only strings; it was not silently converted."
        });
        continue;
      }

      const messageId = typeof message.id === "string" && message.id.length > 0
        ? message.id
        : nodeId;
      if (messageId === nodeId) {
        diagnostics.push({
          code: "MISSING_MESSAGE_ID",
          file: fileName,
          conversationId: raw.id,
          nodeId,
          detail: "Node ID is used as the stable fallback source message ID."
        });
      }

      const sourceCreatedAt = epochSecondsToIso(message.create_time);
      if (!sourceCreatedAt) {
        diagnostics.push({
          code: "MISSING_TIMESTAMP",
          file: fileName,
          conversationId: raw.id,
          nodeId,
          detail: "Source timestamp is absent or invalid."
        });
      }

      messages.push({
        source_message_id: messageId,
        ...(sourceCreatedAt ? { source_created_at: sourceCreatedAt } : {}),
        role,
        // Text parts are concatenated without adding separators. Original parts
        // are also retained in metadata so their boundaries remain inspectable.
        content: parts.join(""),
        metadata: {
          export_node_id: nodeId,
          export_parent_id: typeof node.parent === "string" ? node.parent : null,
          export_children: Array.isArray(node.children) ? node.children.filter((v): v is string => typeof v === "string") : [],
          export_message_id: typeof message.id === "string" ? message.id : null,
          export_content_parts: parts,
          export_content_type: isObject(message.content) && typeof message.content.content_type === "string"
            ? message.content.content_type
            : null,
          export_ordering: "create_time_ascending_then_node_id"
        }
      });
    }

    const snapshotSha256 = await sha256(JSON.stringify(canonicalize(raw)));
    const startedAt = epochSecondsToIso(raw.create_time);
    return {
      source_conversation_id: raw.id,
      title: typeof raw.title === "string" ? raw.title : "Untitled conversation",
      ...(startedAt ? { started_at: startedAt } : {}),
      metadata: {
        export_source: "chatgpt_data_export",
        export_current_node: typeof raw.current_node === "string" ? raw.current_node : null,
        export_update_time: epochSecondsToIso(raw.update_time) ?? null,
        ordering_strategy: "all mapped message nodes sorted by create_time ascending, then node id",
        branch_semantics: "Alternative branches are retained as mapped nodes and linearized deterministically; this is not a claim of a single canonical transcript."
      },
      messages,
      snapshot_sha256: snapshotSha256
    };
  })();
}

export class ChatGPTExportAdapter implements AuthorizedCaptureAdapter<ChatGPTExportFile[], ChatGPTExportPreview> {
  readonly type = CHATGPT_EXPORT_ADAPTER_TYPE;
  readonly version = CHATGPT_EXPORT_ADAPTER_VERSION;

  async parse(files: ChatGPTExportFile[]): Promise<ChatGPTExportPreview> {
    if (!Array.isArray(files) || files.length === 0) {
      throw new Error("Select at least one extracted ChatGPT conversations JSON file.");
    }

    const diagnostics: AdapterDiagnostic[] = [];
    const conversations: NormalizedChatGPTConversation[] = [];
    const seenIds = new Set<string>();

    for (const file of files) {
      if (!file || typeof file.name !== "string" || typeof file.text !== "string") {
        throw new Error("Each selected file must provide a name and UTF-8 text.");
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(file.text);
      } catch {
        throw new Error(`Invalid JSON in selected file: ${file.name}`);
      }

      const records = Array.isArray(parsed) ? parsed : [parsed];
      for (const record of records) {
        const conversation = await parseConversation(record, file.name, diagnostics);
        if (seenIds.has(conversation.source_conversation_id)) {
          throw new Error(`Duplicate conversation ID across selected files: ${conversation.source_conversation_id}`);
        }
        seenIds.add(conversation.source_conversation_id);
        conversations.push(conversation);
      }
    }

    return {
      adapter_type: this.type,
      adapter_version: this.version,
      source_files: files.map((file) => file.name),
      conversation_count: conversations.length,
      imported_message_count: conversations.reduce((total, item) => total + item.messages.length, 0),
      skipped_message_count: diagnostics.filter((item) => item.code === "UNSUPPORTED_MESSAGE_CONTENT").length,
      completeness: "unknown",
      diagnostics,
      conversations
    };
  }
}

/**
 * Convert a reviewed preview into bounded ingestion requests.
 * This function is pure with respect to network and storage: it does not send
 * requests, register a source, or persist the selected export.
 */
export async function buildChatGPTIngestionRequests(
  sourceId: string,
  preview: ChatGPTExportPreview
): Promise<CaptureIngestRequest[]> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sourceId)) {
    throw new Error("A registered capture source UUID is required.");
  }

  const requests: CaptureIngestRequest[] = [];
  for (const conversation of preview.conversations) {
    const chunks: NormalizedChatGPTMessage[][] = [];
    for (let offset = 0; offset < conversation.messages.length; offset += 100) {
      chunks.push(conversation.messages.slice(offset, offset + 100));
    }
    if (chunks.length === 0) continue;

    for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex += 1) {
      const messages = chunks[chunkIndex];
      const externalEventId = `chatgpt-export:v1:${await sha256(conversation.source_conversation_id)}:${conversation.snapshot_sha256}:${chunkIndex}`;
      requests.push({
        source_id: sourceId,
        external_event_id: externalEventId,
        ...(messages[0].source_created_at ? { source_occurred_at: messages[0].source_created_at } : {}),
        event_metadata: {
          adapter_type: preview.adapter_type,
          adapter_version: preview.adapter_version,
          export_snapshot_sha256: conversation.snapshot_sha256,
          chunk_index: chunkIndex,
          chunk_count: chunks.length,
          completeness: "unknown"
        },
        source_cursor: {
          export_snapshot_sha256: conversation.snapshot_sha256,
          conversation_snapshot_sha256: conversation.snapshot_sha256,
          chunk_index: chunkIndex,
          chunk_count: chunks.length
        },
        conversation: {
          source_conversation_id: conversation.source_conversation_id,
          title: conversation.title,
          ...(conversation.started_at ? { started_at: conversation.started_at } : {}),
          metadata: conversation.metadata
        },
        messages
      });
    }
  }
  return requests;
}
