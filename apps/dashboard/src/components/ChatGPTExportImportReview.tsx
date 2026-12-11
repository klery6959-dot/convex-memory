import { useRef, useState } from "react";
import type { ChangeEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import ChatGPTExportIngestionSender from "./ChatGPTExportIngestionSender";
import { ChatGPTExportAdapter } from "@convex-memory/core/adapters/chatgpt-export";
import type { ChatGPTExportPreview } from "@convex-memory/core/adapters/chatgpt-export";

const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_TOTAL_BYTES = 200 * 1024 * 1024;

const diagnosticLabels: Record<string, string> = {
  UNSUPPORTED_MESSAGE_CONTENT: "Unsupported message content",
  MISSING_MESSAGE_ID: "Message ID missing; node ID used",
  MISSING_TIMESTAMP: "Timestamp missing or invalid"
};

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function ChatGPTExportImportReview({ session }: { session: Session }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<ChatGPTExportPreview | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<string[]>([]);
  const [selectedBytes, setSelectedBytes] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  async function readSelectedFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    setPreview(null);
    setSelectedFiles([]);
    setSelectedBytes(0);
    setAcknowledged(false);
    setConfirmed(false);
    setError("");

    if (files.length === 0) return;
    if (files.some((file) => !file.name.toLowerCase().endsWith(".json"))) {
      setError("Pilih fail .json sahaja. ZIP perlu diekstrak secara setempat dahulu.");
      return;
    }
    if (files.some((file) => file.size > MAX_FILE_BYTES)) {
      setError("Satu atau lebih fail melebihi had 50 MB setiap fail.");
      return;
    }
    const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
    if (totalBytes > MAX_TOTAL_BYTES) {
      setError("Jumlah fail melebihi had 200 MB untuk satu sesi preview.");
      return;
    }

    setBusy(true);
    setSelectedFiles(files.map((file) => file.name));
    setSelectedBytes(totalBytes);
    try {
      const adapter = new ChatGPTExportAdapter();
      const input = await Promise.all(files.map(async (file) => ({
        name: file.name,
        text: await file.text()
      })));
      const result = await adapter.parse(input);
      setPreview(result);
    } catch (cause) {
      setSelectedFiles([]);
      setSelectedBytes(0);
      setError(cause instanceof Error ? cause.message : "Fail eksport tidak dapat dibaca.");
    } finally {
      setBusy(false);
    }
  }

  function resetReview() {
    setPreview(null);
    setSelectedFiles([]);
    setSelectedBytes(0);
    setAcknowledged(false);
    setConfirmed(false);
    setError("");
    if (inputRef.current) inputRef.current.value = "";
  }

  return (
    <section className="section-block import-review">
      <div className="section-heading">
        <div>
          <p className="eyebrow">LOCAL-ONLY PROCESSING</p>
          <h2>ChatGPT export review</h2>
        </div>
        <span className="pill">NO AUTO-UPLOAD</span>
      </div>

      <div className="import-privacy-note">
        <strong>Fail diproses dalam browser ini sahaja.</strong>
        <p>Tiada login ChatGPT, tiada sambungan akaun sumber, dan tiada permintaan ingestion dibuat pada peringkat review ini. Pilih fail JSON eksport yang telah diekstrak daripada ZIP.</p>
      </div>

      <div className="import-picker">
        <div className="import-picker-copy">
          <span className="import-step">01 / SELECT FILES</span>
          <strong>Pilih conversations.json atau fail JSON bernombor</strong>
          <small>Sehingga 50 MB setiap fail · 200 MB jumlah setiap sesi</small>
        </div>
        <label className="import-file-button" htmlFor="chatgpt-export-files">
          {busy ? "Membaca fail..." : "Pilih fail JSON"}
        </label>
        <input
          ref={inputRef}
          id="chatgpt-export-files"
          className="visually-hidden"
          type="file"
          accept=".json,application/json"
          multiple
          disabled={busy}
          onChange={(event) => void readSelectedFiles(event)}
        />
      </div>

      {error && <p className="inline-error" role="alert">{error}</p>}
      {busy && <p className="search-hint" role="status">Membaca dan memproses fail secara setempat. Fail besar mungkin mengambil sedikit masa.</p>}

      {selectedFiles.length > 0 && (
        <div className="import-file-summary">
          <div><span className="import-label">Selected files</span><strong>{selectedFiles.length} files · {formatBytes(selectedBytes)}</strong></div>
          <ul>{selectedFiles.map((name) => <li key={name}>{name}</li>)}</ul>
        </div>
      )}

      {preview && (
        <>
          <div className="import-review-divider">
            <span className="import-step">02 / REVIEW PREVIEW</span>
            <span className="completeness">Completeness: unknown</span>
          </div>
          <div className="import-metrics">
            <article><span>Conversations</span><strong>{preview.conversation_count.toLocaleString()}</strong></article>
            <article><span>Messages parsed</span><strong>{preview.imported_message_count.toLocaleString()}</strong></article>
            <article><span>Messages skipped</span><strong>{preview.skipped_message_count.toLocaleString()}</strong></article>
          </div>

          <div className="import-subsection">
            <div className="import-subheading"><h3>Conversation preview</h3><span>{preview.conversations.length} records</span></div>
            {preview.conversations.length === 0 ? (
              <p className="detail-placeholder">Tiada conversation ditemui dalam fail terpilih.</p>
            ) : (
              <div className="import-conversation-list">
                {preview.conversations.slice(0, 12).map((conversation) => (
                  <article className="import-conversation" key={conversation.source_conversation_id}>
                    <div><strong>{conversation.title || "Untitled conversation"}</strong><small>{conversation.source_conversation_id}</small></div>
                    <span>{conversation.messages.length.toLocaleString()} messages</span>
                  </article>
                ))}
                {preview.conversations.length > 12 && <p className="search-hint">Menunjukkan 12 daripada {preview.conversations.length} conversations.</p>}
              </div>
            )}
          </div>

          <div className="import-subsection">
            <div className="import-subheading"><h3>Diagnostics</h3><span>{preview.diagnostics.length} findings</span></div>
            {preview.diagnostics.length === 0 ? (
              <p className="import-no-diagnostics">Tiada diagnostik parser ditemui. Ini bukan bukti bahawa eksport lengkap.</p>
            ) : (
              <div className="import-diagnostics" role="list">
                {preview.diagnostics.slice(0, 30).map((item, index) => (
                  <article className="import-diagnostic" role="listitem" key={`${item.file}:${item.nodeId}:${index}`}>
                    <span className="diagnostic-code">{diagnosticLabels[item.code] ?? item.code}</span>
                    <p>{item.detail}</p>
                    <small>{item.file} · {item.conversationId} · {item.nodeId}</small>
                  </article>
                ))}
                {preview.diagnostics.length > 30 && <p className="search-hint">Menunjukkan 30 daripada {preview.diagnostics.length} diagnostik.</p>}
              </div>
            )}
          </div>

          <div className="import-limitations">
            <strong>Perkara yang perlu difahami sebelum pengesahan</strong>
            <ul>
              <li>Eksport ialah snapshot, bukan aliran perubahan masa nyata.</li>
              <li>Cabang alternatif dikekalkan tetapi disusun secara deterministik untuk paparan arkib.</li>
              <li>Kandungan multimodal yang tidak disokong dilangkau dan disenaraikan dalam diagnostik.</li>
              <li>Completeness kekal <code>unknown</code>; preview tidak membuktikan semua sejarah akaun telah dieksport.</li>
            </ul>
          </div>

          <div className="import-confirmation">
            <label className="import-acknowledgement">
              <input type="checkbox" checked={acknowledged} onChange={(event) => { setAcknowledged(event.target.checked); setConfirmed(false); }} />
              <span>Saya telah menyemak ringkasan dan diagnostik. Saya faham ini hanya pengesahan review, bukan arahan untuk menghantar data.</span>
            </label>
            <div className="import-confirm-actions">
              <button className="small-action" type="button" onClick={resetReview}>Clear local preview</button>
              <button className="import-confirm-button" type="button" disabled={!acknowledged || confirmed} onClick={() => setConfirmed(true)}>
                {confirmed ? "Review confirmed" : "Confirm review"}
              </button>
            </div>
            {confirmed && <p className="import-confirmed-message" role="status">Review disahkan. Belum ada data dihantar. Langkah ingestion di bawah memerlukan pemilihan source berdaftar dan pengesahan akhir yang berasingan.</p>}
          </div>
          {confirmed && <ChatGPTExportIngestionSender preview={preview} session={session} />}
        </>
      )}
    </section>
  );
}
