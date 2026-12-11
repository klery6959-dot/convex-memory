import type { CaptureIngestRequest } from "../adapters/chatgpt-export";

export type BatchSendStatus = "pending" | "sending" | "succeeded" | "failed" | "unknown";

export type BatchSendState = {
  status: BatchSendStatus;
  detail: string;
  httpStatus?: number;
  insertedMessages?: number;
  duplicateMessages?: number;
};

export type BatchSendResponse = {
  ok: boolean;
  status: number;
  body?: unknown;
};

export type BatchSendTransport = (
  request: CaptureIngestRequest
) => Promise<BatchSendResponse>;

export type BatchStateObserver = (
  index: number,
  state: BatchSendState
) => void;

function responseError(body: unknown): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return "API menolak batch ini.";
}

function numericField(body: unknown, key: string): number | undefined {
  if (!body || typeof body !== "object" || !("data" in body)) return undefined;
  const data = body.data;
  if (!data || typeof data !== "object" || !(key in data)) return undefined;
  const value = (data as Record<string, unknown>)[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/**
 * Sends one batch at a time. A failed or ambiguous batch stops the sequence;
 * retrying it reuses the caller's unchanged request object and event ID.
 */
export async function sendCaptureBatchesSequentially(
  requests: CaptureIngestRequest[],
  initialStates: BatchSendState[],
  sendBatch: BatchSendTransport,
  onStateChange: BatchStateObserver,
  startIndex = 0
): Promise<BatchSendState[]> {
  const states = requests.map((_, index) => ({
    ...(initialStates[index] ?? { status: "pending" as const, detail: "Menunggu." })
  }));

  for (let index = Math.max(0, startIndex); index < requests.length; index += 1) {
    const current = states[index];
    if (current.status === "succeeded") continue;
    if (current.status !== "pending" && current.status !== "failed" && current.status !== "unknown") continue;

    const sending: BatchSendState = { status: "sending", detail: "Menghantar batch ini sahaja." };
    states[index] = sending;
    onStateChange(index, sending);

    try {
      const response = await sendBatch(requests[index]);
      if (!response.ok) {
        const failed: BatchSendState = {
          status: "failed",
          detail: responseError(response.body),
          httpStatus: response.status
        };
        states[index] = failed;
        onStateChange(index, failed);
        break;
      }

      const resultStatus = response.body && typeof response.body === "object" &&
        "data" in response.body && response.body.data && typeof response.body.data === "object" &&
        "status" in response.body.data ? response.body.data.status : undefined;
      const succeeded: BatchSendState = {
        status: "succeeded",
        detail: resultStatus === "duplicate"
          ? "Event idempotent telah pun diterima sebelum ini."
          : "Batch diterima.",
        httpStatus: response.status,
        insertedMessages: numericField(response.body, "inserted_messages"),
        duplicateMessages: numericField(response.body, "duplicate_messages")
      };
      states[index] = succeeded;
      onStateChange(index, succeeded);
    } catch {
      const unknown: BatchSendState = {
        status: "unknown",
        detail: "Tiada respons diterima. Keputusan mungkin belum diketahui; retry mesti menggunakan event ID dan payload yang sama."
      };
      states[index] = unknown;
      onStateChange(index, unknown);
      break;
    }
  }

  return states;
}
