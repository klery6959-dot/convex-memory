export type CaptureCompleteness = "complete" | "partial" | "unknown";

export interface ConversationSummary {
  id: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
  completeness: CaptureCompleteness;
}

export interface OriginalMessage {
  id: string;
  conversationId: string;
  role: string;
  content: string;
  sequence: number;
  sourceEventId: string | null;
  receivedAt: string;
  contentHash: string;
}

/**
 * A source event envelope. The content field must be persisted exactly as received:
 * do not trim, normalize line endings, or normalize Unicode.
 */
export interface CaptureMessageInput {
  sourceId: string;
  externalConversationId: string;
  externalEventId: string;
  role: string;
  content: string;
  sourceSequence: number | null;
  sourceCreatedAt: string | null;
}
