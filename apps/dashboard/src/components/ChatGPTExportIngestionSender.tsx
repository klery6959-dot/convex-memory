import { useState } from "react";
import type { Session } from "@supabase/supabase-js";
import {
  buildChatGPTIngestionRequests
} from "@convex-memory/core/adapters/chatgpt-export";
import type {
  CaptureIngestRequest,
  ChatGPTExportPreview
} from "@convex-memory/core/adapters/chatgpt-export";

type CaptureSource = {
  id: string;
  display_name: string;
  source_key: string;
  adapter_type: string;
  is_enabled: boolean;
};

type BatchStatus = "pending" | "sending" | "succeeded" | "failed" | "unknown";
type BatchState = {
  status: BatchStatus;
  detail: string;
  httpStatus?: number;
  insertedMessages?: number;
  duplicateMessages?: number;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default function ChatGPTExportIngestionSender({
  preview,
  session
}: {
  preview: ChatGPTExportPreview;
  session: Session;
}) {
  const [sources, setSources] = useState<CaptureSource[]>([]);
  const [sourcesLoaded, setSourcesLoaded] = useState(false);
  const [sourcesBusy, setSourcesBusy] = useState(false);
  const [sourcesError, setSourcesError] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [requests, setRequests] = useState<CaptureIngestRequest[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [prepareError, setPrepareError] = useState("");
  const [finalAcknowledged, setFinalAcknowledged] = useState(false);
  const [batchStates, setBatchStates] = useState<BatchState[]>([]);
  const [sending, setSending] = useState(false);

  const selectedSource = sources.find((source) => source.id === sourceId);
  const validSource = Boolean(
    selectedSource &&
    selectedSource.is_enabled &&
    UUID_PATTERN.test(selectedSource.id) &&
    selectedSource.adapter_type === "export_import"
  );

  async function loadSources() {
    setSourcesBusy(true);
    setSourcesError("");
    try {
      const response = await fetch("/api/capture/sources?enabled=true&limit=100", {
        headers: { authorization: `Bearer ${session.access_token}` },
        cache: "no-store"
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error || "Unable to load registered capture sources.");
      const rows = Array.isArray(body?.data) ? body.data as CaptureSource[] : [];
      setSources(rows.filter((item) =>
        item &&
        typeof item.id === "string" &&
        UUID_PATTERN.test(item.id) &&
        item.is_enabled === true &&
        item.adapter_type === "export_import"
      ));
      setSourcesLoaded(true);
      setSourceId("");
      setRequests([]);
      setBatchStates([]);
      setFinalAcknowledged(false);
    } catch (cause) {
      setSourcesError(cause instanceof Error ? cause.message : "Unable to load registered capture sources.");
    } finally {
      setSourcesBusy(false);
    }
  }

  async function prepareBatches() {
    if (!validSource) {
      setPrepareError("Pilih source ID UUID yang sah, berdaftar, aktif dan bertipe export_import.");
      return;
    }
    setPreparing(true);
    setPrepareError("");
    setRequests([]);
    setBatchStates([]);
    setFinalAcknowledged(false);
    try {
      const built = await buildChatGPTIngestionRequests(sourceId, preview);
      if (built.length === 0) throw new Error("Tiada batch mesej untuk dihantar.");
      setRequests(built);
      setBatchStates(built.map(() => ({ status: "pending", detail: "Menunggu pengesahan akhir." })));
    } catch (cause) {
      setPrepareError(cause instanceof Error ? cause.message : "Unable to prepare ingestion batches.");
    } finally {
      setPreparing(false);
    }
  }

  async function sendSequentially(startIndex = 0) {
    if (!validSource || requests.length === 0 || sending) return;
    setSending(true);
    for (let index = startIndex; index < requests.length; index += 1) {
      const current = batchStates[index];
      if (current?.status === "succeeded") continue;
      if (current && current.status !== "pending" && current.status !== "failed" && current.status !== "unknown") continue;

      setBatchStates((items) => items.map((item, i) =>
        i === index ? { status: "sending", detail: "Menghantar batch ini sahaja." } : item
      ));
      try {
        const response = await fetch("/api/capture/ingest", {
          method: "POST",
          headers: {
            authorization: `Bearer ${session.access_token}`,
            "content-type": "application/json"
          },
          body: JSON.stringify(requests[index])
        });
        const body = await response.json().catch(() => null);
        if (!response.ok) {
          const message = typeof body?.error === "string" ? body.error : "API menolak batch ini.";
          setBatchStates((items) => items.map((item, i) =>
            i === index ? {
              status: "failed",
              detail: message,
              httpStatus: response.status
            } : item
          ));
          break;
        }
        const result = body?.data ?? {};
        setBatchStates((items) => items.map((item, i) =>
          i === index ? {
            status: "succeeded",
            detail: result.status === "duplicate" ? "Event idempotent telah pun diterima sebelum ini." : "Batch diterima.",
            httpStatus: response.status,
            insertedMessages: Number.isFinite(result.inserted_messages) ? result.inserted_messages : undefined,
            duplicateMessages: Number.isFinite(result.duplicate_messages) ? result.duplicate_messages : undefined
          } : item
        ));
      } catch {
        setBatchStates((items) => items.map((item, i) =>
          i === index ? {
            status: "unknown",
            detail: "Tiada respons diterima. Keputusan mungkin belum diketahui; retry menggunakan event ID dan payload yang sama adalah idempotent."
          } : item
        ));
        break;
      }
    }
    setSending(false);
  }

  const totalBatchMessages = requests.reduce((sum, request) => sum + request.messages.length, 0);
  const completedCount = batchStates.filter((item) => item.status === "succeeded").length;

  return (
    <section className="ingestion-sender">
      <div className="import-review-divider">
        <span className="import-step">03 / EXPLICIT INGESTION</span>
        <span className="completeness">No source auto-registration</span>
      </div>
      <div className="import-limitations">
        <strong>Penghantaran ialah tindakan berasingan daripada pengesahan review.</strong>
        <ul>
          <li>Hanya source yang sudah wujud, aktif dan bertipe <code>export_import</code> boleh dipilih.</li>
          <li>Source ID tidak dicipta atau didaftarkan secara automatik.</li>
          <li>Tiada batch dihantar sehingga pengesahan akhir dibuat di bawah.</li>
          <li>Batch dihantar satu demi satu. Proses berhenti pada kegagalan atau keputusan rangkaian yang tidak diketahui.</li>
        </ul>
      </div>

      <div className="ingestion-source-row">
        <div>
          <strong>Registered source</strong>
          <p>Load the current account's enabled source registry, then select an existing UUID.</p>
        </div>
        <button className="small-action" type="button" onClick={() => void loadSources()} disabled={sourcesBusy || sending}>
          {sourcesBusy ? "Loading sources..." : sourcesLoaded ? "Refresh sources" : "Load registered sources"}
        </button>
      </div>
      {sourcesError && <p className="inline-error" role="alert">{sourcesError}</p>}
      {sourcesLoaded && (
        sources.length === 0 ? (
          <p className="detail-placeholder">Tiada source export_import yang aktif dan sah. Daftarkan source melalui aliran pengurusan sumber yang berasingan; import ini tidak akan mendaftarkannya.</p>
        ) : (
          <label className="ingestion-source-select">
            <span>Source ID</span>
            <select value={sourceId} disabled={sending || preparing} onChange={(event) => {
              setSourceId(event.target.value);
              setRequests([]);
              setBatchStates([]);
              setFinalAcknowledged(false);
              setPrepareError("");
            }}>
              <option value="">Select an enabled registered source</option>
              {sources.map((source) => (
                <option value={source.id} key={source.id}>{source.display_name} · {source.id}</option>
              ))}
            </select>
          </label>
        )
      )}
      {selectedSource && validSource && (
        <p className="search-hint">Validated source: {selectedSource.display_name} ({selectedSource.source_key}) · {selectedSource.id}</p>
      )}
      {prepareError && <p className="inline-error" role="alert">{prepareError}</p>}
      <button className="small-action" type="button" disabled={!validSource || preparing || sending} onClick={() => void prepareBatches()}>
        {preparing ? "Preparing..." : "Prepare sequential batches"}
      </button>

      {requests.length > 0 && (
        <>
          <div className="import-metrics ingestion-metrics">
            <article><span>Prepared batches</span><strong>{requests.length}</strong></article>
            <article><span>Messages in batches</span><strong>{totalBatchMessages.toLocaleString()}</strong></article>
            <article><span>Successful batches</span><strong>{completedCount} / {requests.length}</strong></article>
          </div>
          <div className="ingestion-final-confirm">
            <strong>Final transmission confirmation</strong>
            <p>Source: {selectedSource?.display_name} ({sourceId})</p>
            <p>This action will transmit {requests.length} sequential batch(es), containing {totalBatchMessages.toLocaleString()} parsed messages, to this account's capture API. Parser diagnostics: {preview.diagnostics.length}; skipped messages: {preview.skipped_message_count}. Completeness remains unknown.</p>
            <label className="import-acknowledgement">
              <input type="checkbox" checked={finalAcknowledged} disabled={sending || completedCount === requests.length} onChange={(event) => setFinalAcknowledged(event.target.checked)} />
              <span>Saya mengesahkan penghantaran berasingan ini. Saya telah menyemak source ID, jumlah batch, jumlah mesej dan diagnostik. Saya faham data akan dihantar ke arkib akaun ini.</span>
            </label>
            <button
              className="import-confirm-button"
              type="button"
              disabled={!finalAcknowledged || sending || completedCount === requests.length}
              onClick={() => void sendSequentially(0)}
            >
              {sending ? "Sending sequentially..." : "AUTHORIZE & SEND BATCHES"}
            </button>
          </div>
          <div className="ingestion-batch-list">
            <div className="import-subheading"><h3>Per-batch status</h3><span>{completedCount} succeeded · {requests.length - completedCount} remaining</span></div>
            {requests.map((request, index) => {
              const state = batchStates[index];
              return (
                <article className="ingestion-batch" key={request.external_event_id}>
                  <div className="ingestion-batch-heading">
                    <strong>Batch {index + 1} of {requests.length}</strong>
                    <span className={`batch-status batch-status-${state.status}`}>{state.status}</span>
                  </div>
                  <p>{request.conversation.title || "Untitled conversation"} · {request.messages.length} messages · chunk {Number(request.event_metadata.chunk_index) + 1}/{request.event_metadata.chunk_count as number}</p>
                  <small>Event ID: {request.external_event_id}</small>
                  <small>{state.detail}{state.httpStatus ? ` · HTTP ${state.httpStatus}` : ""}</small>
                  {(state.status === "failed" || state.status === "unknown") && !sending && (
                    <button className="small-action" type="button" onClick={() => void sendSequentially(index)}>
                      Retry this batch (same idempotency key)
                    </button>
                  )}
                  {state.status === "succeeded" && (
                    <small>Inserted: {state.insertedMessages ?? 0} · Duplicate: {state.duplicateMessages ?? 0}</small>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
