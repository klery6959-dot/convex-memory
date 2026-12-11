import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./lib/supabase";
import ChatGPTExportImportReview from "./components/ChatGPTExportImportReview";

const modules = ["Overview", "Conversations", "Messages", "Search", "Capture Monitor", "Integrity", "Sources", "Local Import", "Settings"] as const;
type ModuleName = (typeof modules)[number];
type HealthState = {
  status: string;
  stage: string;
  supabaseConfigured: boolean;
  cursorSigningConfigured: boolean;
  dataConnected: boolean;
};
type Conversation = {
  id: string;
  title: string | null;
  created_at: string;
  updated_at: string;
  completeness: "complete" | "partial" | "unknown";
  completeness_evidence: Record<string, unknown>;
  started_at: string | null;
  last_message_at: string | null;
};
type SearchMessage = {
  id: string;
  conversation_id: string;
  sequence: number;
  role: string;
  content: string;
  captured_at: string;
};

type TranscriptMessage = SearchMessage & {
  content_sha256: string;
  source_message_id: string | null;
  source_created_at: string | null;
  metadata: Record<string, unknown>;
};
type MessageDetail = TranscriptMessage & {
  captured_at: string;
};

function EmptyState({ title, description }: { title: string; description: string }) {
  return <section className="empty-state"><div className="empty-symbol">—</div><h3>{title}</h3><p>{description}</p></section>;
}

export default function App() {
  const [activeModule, setActiveModule] = useState<ModuleName>("Overview");
  const [health, setHealth] = useState<HealthState | null>(null);
  const [healthError, setHealthError] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [email, setEmail] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationCursor, setConversationCursor] = useState<string | null>(null);
  const [conversationLoading, setConversationLoading] = useState(false);
  const [conversationError, setConversationError] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState<SearchMessage[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null);
  const [transcriptMessages, setTranscriptMessages] = useState<TranscriptMessage[]>([]);
  const [transcriptAfter, setTranscriptAfter] = useState<number | null>(null);
  const [transcriptHasMore, setTranscriptHasMore] = useState(false);
  const [transcriptLoading, setTranscriptLoading] = useState(false);
  const [transcriptError, setTranscriptError] = useState("");
  const [selectedMessage, setSelectedMessage] = useState<MessageDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");

  useEffect(() => {
    let mounted = true;
    fetch("/api/health")
      .then(async (response) => {
        if (!response.ok) throw new Error("Health endpoint unavailable");
        return (await response.json()) as HealthState;
      })
      .then((data) => { if (mounted) setHealth(data); })
      .catch(() => { if (mounted) setHealthError(true); });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });
    return () => subscription.unsubscribe();
  }, []);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !email.trim()) return;
    setAuthBusy(true);
    setAuthMessage("");
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: window.location.origin }
    });
    setAuthMessage(error ? error.message : "Sign-in link sent. Check your email to continue.");
    setAuthBusy(false);
  }

  async function signOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
    setConversations([]);
    setSearchResults([]);
    setActiveModule("Overview");
  }

  async function loadConversations(cursor?: string | null) {
    if (!session) return;
    setConversationLoading(true);
    setConversationError("");
    try {
      const query = new URLSearchParams({ limit: "50" });
      if (cursor) query.set("cursor", cursor);
      const response = await fetch(`/api/conversations?${query.toString()}`, {
        headers: { authorization: `Bearer ${session.access_token}` }
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Unable to load conversations.");
      setConversations((current) => cursor ? [...current, ...body.data] : body.data);
      setConversationCursor(body.page.nextCursor);
    } catch (error) {
      setConversationError(error instanceof Error ? error.message : "Unable to load conversations.");
    } finally {
      setConversationLoading(false);
    }
  }

  useEffect(() => {
    if (activeModule === "Conversations" && session) {
      setConversations([]);
      setConversationCursor(null);
      void loadConversations(null);
    }
  }, [activeModule, session?.access_token]);

  useEffect(() => {
    if (activeModule !== "Search" || !session) return;
    if (searchTerm.trim().length < 2) {
      setSearchResults([]);
      setSearchError("");
      return;
    }
    const timer = window.setTimeout(async () => {
      setSearchLoading(true);
      setSearchError("");
      try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(searchTerm.trim())}`, {
          headers: { authorization: `Bearer ${session.access_token}` }
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Search failed.");
        setSearchResults(body.data);
      } catch (error) {
        setSearchError(error instanceof Error ? error.message : "Search failed.");
      } finally {
        setSearchLoading(false);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [activeModule, searchTerm, session?.access_token]);


  async function openTranscript(conversation: Conversation) {
    setSelectedConversation(conversation);
    setTranscriptMessages([]);
    setTranscriptAfter(null);
    setTranscriptHasMore(false);
    setTranscriptError("");
    setSelectedMessage(null);
    setDetailError("");
    setActiveModule("Messages");
    await loadTranscript(conversation.id, 0, false);
  }

  async function loadTranscript(conversationId: string, after = 0, append = false) {
    if (!session) return;
    setTranscriptLoading(true);
    setTranscriptError("");
    try {
      const query = new URLSearchParams({ limit: "100", after: String(after) });
      const response = await fetch(
        `/api/conversations/${encodeURIComponent(conversationId)}/messages?${query.toString()}`,
        { headers: { authorization: `Bearer ${session.access_token}` } }
      );
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Unable to load transcript.");
      setSelectedConversation(body.conversation);
      setTranscriptMessages((current) => append ? [...current, ...body.data] : body.data);
      setTranscriptAfter(body.page.nextAfter);
      setTranscriptHasMore(body.page.hasMore);
    } catch (error) {
      setTranscriptError(error instanceof Error ? error.message : "Unable to load transcript.");
    } finally {
      setTranscriptLoading(false);
    }
  }

  async function openMessageDetail(messageId: string) {
    if (!session) return;
    setDetailLoading(true);
    setDetailError("");
    setSelectedMessage(null);
    try {
      const response = await fetch(`/api/messages/${encodeURIComponent(messageId)}`, {
        headers: { authorization: `Bearer ${session.access_token}` }
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Unable to load message details.");
      setSelectedMessage(body.data);
    } catch (error) {
      setDetailError(error instanceof Error ? error.message : "Unable to load message details.");
    } finally {
      setDetailLoading(false);
    }
  }

  const pageDescriptions: Record<ModuleName, string> = {
    Overview: "A structured archive for original messages, capture evidence, and verifiable integrity.",
    Conversations: "Browse archived conversation records and their capture completeness.",
    Messages: "Inspect original message content in its stored sequence.",
    Search: "Search indexed message content without duplicating the original archive.",
    "Capture Monitor": "Track authorized source adapters, ingestion events, and capture evidence.",
    Integrity: "Review SHA-256 verification results for archived messages.",
    Sources: "Manage the authorized systems that are allowed to provide archive data.",
    "Local Import": "Review an explicitly selected ChatGPT export locally before any ingestion is authorized.",
    Settings: "Review application configuration and environment readiness."
  };
  const backendLabel = health ? "Backend responding" : healthError ? "Backend unavailable" : "Checking backend";

  if (!authReady) {
    return <main className="auth-screen"><div className="auth-card"><div className="brand-mark">CM</div><h1>Convex Memory</h1><p>Preparing your private archive...</p></div></main>;
  }

  if (!supabase || !session) {
    return (
      <main className="auth-screen">
        <section className="auth-card">
          <div className="brand-mark">CM</div>
          <p className="eyebrow">PERSONAL MEMORY SYSTEM</p>
          <h1>{supabase ? "Sign in to your archive" : "Connect Supabase Auth"}</h1>
          {!supabase ? (
            <p className="auth-copy">Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to the dashboard environment to activate email sign-in.</p>
          ) : (
            <>
              <p className="auth-copy">Enter your email. Supabase will send a secure sign-in link.</p>
              <form className="auth-form" onSubmit={signIn}>
                <label htmlFor="email">Email address</label>
                <input id="email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" />
                <button type="submit" disabled={authBusy}>{authBusy ? "Sending link..." : "Send sign-in link"}</button>
              </form>
              {authMessage && <p className="auth-message" role="status">{authMessage}</p>}
            </>
          )}
          <p className="auth-foot">Only authenticated sessions can access archive APIs. Row-level security remains enforced by the database.</p>
        </section>
      </main>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-row">
          <div className="brand-mark">CM</div>
          <div className="brand-copy"><strong>Convex Memory</strong><span>Personal archive</span></div>
        </div>
        <nav aria-label="Main navigation">
          {modules.map((item, index) => (
            <button className={activeModule === item ? "nav-item active" : "nav-item"} key={item} type="button" onClick={() => setActiveModule(item)} aria-current={activeModule === item ? "page" : undefined}>
              <span className="nav-index">{String(index + 1).padStart(2, "0")}</span>{item}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">BUILD 0.4 · TRANSCRIPT READ API</div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <span className="eyebrow">PERSONAL MEMORY SYSTEM</span>
          <div className="account-tools"><span className={healthError ? "status status-error" : "status"}><i />{backendLabel}</span><span className="account-email">{session.user.email}</span><button className="signout-button" type="button" onClick={signOut}>Sign out</button></div>
        </header>

        <section className="welcome">
          <p className="eyebrow">{activeModule.toUpperCase()}</p>
          <h1>{activeModule === "Overview" ? <>Your conversations,<br /><em>preserved with provenance.</em></> : activeModule}</h1>
          <p className="intro">{pageDescriptions[activeModule]}</p>
        </section>

        {activeModule === "Overview" && (
          <>
            <section className="notice" aria-labelledby="status-title">
              <div className="notice-icon">i</div>
              <div><h2 id="status-title">Authenticated workspace</h2><p>The dashboard now supports Supabase email sign-in, owner-scoped conversation and search APIs, and read-only transcript/message inspection. Capture ingestion is still not connected.</p></div>
              <span className="pill">AUTHENTICATED</span>
            </section>
            <section className="metrics" aria-label="Archive status">
              <article className="metric-card"><span className="metric-label">Capture sources</span><strong>0</strong><small>No authorized adapters connected</small></article>
              <article className="metric-card"><span className="metric-label">Archived conversations</span><strong>—</strong><small>Open Conversations to load records</small></article>
              <article className="metric-card"><span className="metric-label">Integrity checks</span><strong>—</strong><small>Available after ingestion</small></article>
            </section>
            <section className="section-block">
              <div className="section-heading"><div><p className="eyebrow">IMPLEMENTATION</p><h2>Foundation progress</h2></div><span className="pill">IN DEVELOPMENT</span></div>
              <div className="progress-list">
                <div><span>Interactive dashboard modules</span><b>Ready</b></div>
                <div><span>Supabase email authentication</span><b>Implemented</b></div>
                <div><span>Owner-scoped conversation API</span><b>Implemented</b></div>
                <div><span>Full-text message search API</span><b>Implemented</b></div>
                <div><span>Transcript and message detail viewer</span><b>Implemented</b></div>
                <div><span>Capture ingestion and MCP tools</span><b>Next build phase</b></div>
              </div>
            </section>
          </>
        )}

        {activeModule === "Conversations" && (
          <section className="section-block">
            <div className="section-heading"><div><p className="eyebrow">ARCHIVE</p><h2>Conversations</h2></div><button className="small-action" type="button" onClick={() => void loadConversations(null)} disabled={conversationLoading}>{conversationLoading ? "Loading..." : "Refresh"}</button></div>
            {conversationError && <p className="inline-error" role="alert">{conversationError}</p>}
            {conversations.length === 0 && !conversationLoading && !conversationError ? <EmptyState title="No conversations archived" description="No conversation records are currently visible to this account." /> : (
              <div className="conversation-list">
                {conversations.map((conversation) => (
                  <article className="conversation-row" key={conversation.id}>
                    <div className="conversation-main"><h3>{conversation.title || "Untitled conversation"}</h3><p>Updated {new Date(conversation.updated_at).toLocaleString()}</p></div>
                    <span className={`completeness completeness-${conversation.completeness}`}>{conversation.completeness}</span>
                    <button className="small-action" type="button" onClick={() => void openTranscript(conversation)}>Open transcript</button>
                  </article>
                ))}
              </div>
            )}
            {conversationCursor && <button className="load-more" type="button" onClick={() => void loadConversations(conversationCursor)} disabled={conversationLoading}>{conversationLoading ? "Loading..." : "Load more"}</button>}
          </section>
        )}

        {activeModule === "Messages" && (
          selectedConversation ? (
            <section className="section-block transcript-section">
              <div className="section-heading transcript-heading">
                <div><p className="eyebrow">READ-ONLY TRANSCRIPT</p><h2>{selectedConversation.title || "Untitled conversation"}</h2><p className="transcript-subtitle">Completeness: {selectedConversation.completeness}</p></div>
                <button className="small-action" type="button" onClick={() => setActiveModule("Conversations")}>Back to conversations</button>
              </div>
              {transcriptError && <p className="inline-error" role="alert">{transcriptError}</p>}
              {transcriptMessages.length === 0 && !transcriptLoading && !transcriptError ? <EmptyState title="No messages in this conversation" description="This conversation record currently has no visible archived messages." /> : (
                <div className="transcript-layout">
                  <div className="transcript-list" aria-label="Conversation messages">
                    {transcriptMessages.map((message) => (
                      <button
                        className={selectedMessage?.id === message.id ? "transcript-message selected" : "transcript-message"}
                        type="button"
                        key={message.id}
                        onClick={() => void openMessageDetail(message.id)}
                      >
                        <span className="transcript-message-meta"><b>{message.role}</b><span>#{message.sequence}</span><span>{new Date(message.captured_at).toLocaleString()}</span></span>
                        <span className="transcript-message-content">{message.content}</span>
                      </button>
                    ))}
                  </div>
                  <aside className="message-detail-panel" aria-live="polite">
                    <p className="eyebrow">MESSAGE DETAIL</p>
                    {detailLoading && <p className="search-hint">Loading message details...</p>}
                    {detailError && <p className="inline-error" role="alert">{detailError}</p>}
                    {!selectedMessage && !detailLoading && !detailError && <p className="detail-placeholder">Select a message to inspect its source metadata and stored SHA-256 digest.</p>}
                    {selectedMessage && (
                      <>
                        <div className="detail-meta"><span>Role</span><b>{selectedMessage.role}</b></div>
                        <div className="detail-meta"><span>Sequence</span><b>{selectedMessage.sequence}</b></div>
                        <div className="detail-meta"><span>Captured</span><b>{new Date(selectedMessage.captured_at).toLocaleString()}</b></div>
                        <div className="detail-meta"><span>Source message ID</span><b>{selectedMessage.source_message_id || "Not provided"}</b></div>
                        <div className="detail-hash"><span>SHA-256</span><code>{selectedMessage.content_sha256}</code></div>
                        <div className="detail-content"><span>Original content</span><p>{selectedMessage.content}</p></div>
                      </>
                    )}
                  </aside>
                </div>
              )}
              {transcriptLoading && <p className="search-hint">Loading transcript...</p>}
              {transcriptHasMore && transcriptAfter !== null && <button className="load-more" type="button" disabled={transcriptLoading} onClick={() => void loadTranscript(selectedConversation.id, transcriptAfter, true)}>{transcriptLoading ? "Loading..." : "Load next messages"}</button>}
            </section>
          ) : <EmptyState title="Select a conversation first" description="Open a conversation from the Conversations module to inspect its original message sequence." />
        )}

        {activeModule === "Search" && (
          <section className="section-block">
            <label className="field-label" htmlFor="archive-search">Search the archive</label>
            <input id="archive-search" className="search-input" value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Enter at least 2 characters..." />
            {searchLoading && <p className="search-hint">Searching indexed messages...</p>}
            {searchError && <p className="inline-error" role="alert">{searchError}</p>}
            {searchTerm.trim().length < 2 ? <EmptyState title="Archive search is ready" description="Enter at least two characters to search indexed messages." /> : !searchLoading && searchResults.length === 0 && !searchError ? <EmptyState title="No matching messages" description="No indexed message matched this query." /> : (
              <div className="search-results">
                {searchResults.map((message) => <article className="search-result" key={message.id}><div className="result-meta"><b>{message.role}</b><span>Message #{message.sequence}</span><span>{new Date(message.captured_at).toLocaleString()}</span></div><p>{message.content}</p></article>)}
              </div>
            )}
          </section>
        )}

        {activeModule === "Capture Monitor" && <EmptyState title="No capture activity" description="The monitor will show ingestion events, source checkpoints, failures, and evidence-backed completeness when authorized adapters are implemented." />}
        {activeModule === "Integrity" && <EmptyState title="No integrity reports yet" description="Integrity reports will be generated after messages are ingested and their stored SHA-256 hashes are verified." />}
        {activeModule === "Sources" && <EmptyState title="No authorized sources" description="Source adapters will be listed here after their authentication and ingestion contracts are implemented." />}

        {activeModule === "Local Import" && <ChatGPTExportImportReview session={session} />}

        {activeModule === "Settings" && (
          <section className="section-block">
            <div className="section-heading"><div><p className="eyebrow">RUNTIME</p><h2>Environment status</h2></div></div>
            <div className="progress-list">
              <div><span>Dashboard session</span><b>Authenticated</b></div>
              <div><span>Backend health endpoint</span><b>{health ? "Responding" : healthError ? "Unavailable" : "Checking"}</b></div>
              <div><span>Supabase environment variables</span><b>{health?.supabaseConfigured ? "Present" : health ? "Missing" : "Unknown"}</b></div>
              <div><span>Cursor signing secret</span><b>{health?.cursorSigningConfigured ? "Present" : health ? "Missing" : "Unknown"}</b></div>
              <div><span>Database connection</span><b>{health?.dataConnected ? "Connected" : "Not connected"}</b></div>
            </div>
            <p className="settings-note">The backend uses the signed-in user's access token and the database's RLS policies. The service-role key is not used by the browser.</p>
          </section>
        )}

        <footer className="page-foot"><span>CONVEX MEMORY</span><span>BACKEND: {health ? "RESPONDING" : healthError ? "UNAVAILABLE" : "CHECKING"}</span></footer>
      </main>
    </div>
  );
}
