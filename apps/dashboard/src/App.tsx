import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./lib/supabase";
import ChatGPTExportImportReview from "./components/ChatGPTExportImportReview";
import OAuthConsent from "./components/OAuthConsent";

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
type CaptureSource = {
  id: string;
  source_key: string;
  adapter_type: string;
  adapter_version: string | null;
  display_name: string;
  is_enabled: boolean;
  last_received_at: string | null;
  created_at: string;
  updated_at: string;
};
const SOURCE_PAGE_LIMIT = 100;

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
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [authMode, setAuthMode] = useState<"sign-in" | "forgot" | "recovery">("sign-in");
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
  const [sources, setSources] = useState<CaptureSource[]>([]);
  const [sourcesLoaded, setSourcesLoaded] = useState(false);
  const [sourcesLoading, setSourcesLoading] = useState(false);
  const [sourcesError, setSourcesError] = useState("");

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
    if (window.location.hash.includes("type=recovery")) setAuthMode("recovery");
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (event === "PASSWORD_RECOVERY") setAuthMode("recovery");
    });
    return () => subscription.unsubscribe();
  }, []);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !email.trim() || !password) return;
    setAuthBusy(true);
    setAuthMessage("");
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      setAuthMessage(error ? error.message : "");
    } catch {
      setAuthMessage("Unable to sign in right now. Please try again.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function requestPasswordReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !email.trim()) return;
    setAuthBusy(true);
    setAuthMessage("");
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: window.location.origin
      });
      setAuthMessage(error ? error.message : "If an account exists for that email, a password reset link has been sent.");
    } catch {
      setAuthMessage("Unable to request a password reset right now. Please try again.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || password.length < 8) {
      setAuthMessage("Use a password with at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setAuthMessage("The passwords do not match.");
      return;
    }
    setAuthBusy(true);
    setAuthMessage("");
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        setAuthMessage(error.message);
      } else {
        setPassword("");
        setConfirmPassword("");
        setAuthMode("sign-in");
        setAuthMessage("Password updated successfully.");
      }
    } catch {
      setAuthMessage("Unable to update the password right now. Please try again.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function signOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
    setConversations([]);
    setConversationCursor(null);
    setSearchResults([]);
    setSources([]);
    setSourcesLoaded(false);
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

  async function loadSources() {
    if (!session) return;
    setSourcesLoading(true);
    setSourcesError("");
    try {
      const response = await fetch(`/api/capture/sources?limit=${SOURCE_PAGE_LIMIT}`, {
        headers: { authorization: `Bearer ${session.access_token}` },
        cache: "no-store"
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error || "Unable to load the source registry.");
      setSources(Array.isArray(body?.data) ? body.data as CaptureSource[] : []);
      setSourcesLoaded(true);
    } catch (error) {
      setSourcesError(error instanceof Error ? error.message : "Unable to load the source registry.");
    } finally {
      setSourcesLoading(false);
    }
  }

  useEffect(() => {
    if ((activeModule === "Overview" || activeModule === "Sources") && session) {
      void loadSources();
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
  const enabledSourceCount = sources.filter((source) => source.is_enabled).length;
  const sourceCountLabel = sources.length >= SOURCE_PAGE_LIMIT ? `${sources.length}+` : String(sources.length);
  const sourceMetric = sourcesError
    ? { value: "Unavailable", note: "The source registry could not be loaded." }
    : !sourcesLoaded
      ? { value: "—", note: sourcesLoading ? "Loading source registry…" : "Not loaded yet" }
      : { value: sourceCountLabel, note: sources.length === 0 ? "No sources registered for this account" : `${enabledSourceCount} enabled · from the source registry` };
  const conversationMetric = conversations.length > 0
    ? { value: conversationCursor ? `${conversations.length}+` : String(conversations.length), note: conversationCursor ? "Loaded so far · more pages available" : "All conversation records loaded" }
    : { value: "—", note: "Not loaded · open Conversations to load records" };
  const backendLabel = health ? "Backend responding" : healthError ? "Backend unavailable" : "Checking backend";

  if (!authReady) {
    return <main className="auth-screen"><div className="auth-card"><div className="brand-mark">CM</div><h1>Convex Memory</h1><p>Preparing your private archive...</p></div></main>;
  }

  if (window.location.pathname === "/oauth/consent" && session) {
    return <OAuthConsent />;
  }

  if (!supabase || !session || authMode === "recovery") {
    const recoveryMode = authMode === "recovery" && Boolean(session);
    return (
      <main className="auth-screen">
        <section className="auth-card">
          <div className="brand-mark">CM</div>
          <p className="eyebrow">PERSONAL MEMORY SYSTEM</p>
          <h1>{!supabase ? "Connect Supabase Auth" : recoveryMode ? "Set a new password" : authMode === "forgot" ? "Reset your password" : "Sign in to your archive"}</h1>
          {!supabase ? (
            <p className="auth-copy">Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to the dashboard environment to activate authentication.</p>
          ) : recoveryMode ? (
            <>
              <p className="auth-copy">Choose a new password for your Convex Memory account.</p>
              <form className="auth-form" onSubmit={updatePassword}>
                <label htmlFor="new-password">New password</label>
                <input id="new-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} />
                <label htmlFor="confirm-password">Confirm new password</label>
                <input id="confirm-password" type="password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
                <button type="submit" disabled={authBusy}>{authBusy ? "Updating..." : "Update password"}</button>
              </form>
            </>
          ) : authMode === "forgot" ? (
            <>
              <p className="auth-copy">Enter the email address associated with your account. We will send a password reset link if the account exists.</p>
              <form className="auth-form" onSubmit={requestPasswordReset}>
                <label htmlFor="email">Email address</label>
                <input id="email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" />
                <button type="submit" disabled={authBusy}>{authBusy ? "Sending..." : "Send reset link"}</button>
                <button className="auth-secondary-button" type="button" onClick={() => { setAuthMode("sign-in"); setAuthMessage(""); }}>Back to sign in</button>
              </form>
            </>
          ) : (
            <>
              <p className="auth-copy">Sign in with your email address and password.</p>
              <form className="auth-form" onSubmit={signIn}>
                <label htmlFor="email">Email address</label>
                <input id="email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" />
                <label htmlFor="password">Password</label>
                <input id="password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
                <button type="submit" disabled={authBusy}>{authBusy ? "Signing in..." : "Sign in"}</button>
                <button className="auth-secondary-button" type="button" onClick={() => { setAuthMode("forgot"); setAuthMessage(""); }}>Forgot password?</button>
              </form>
            </>
          )}
          {authMessage && <p className="auth-message" role="status">{authMessage}</p>}
          <p className="auth-foot">Sessions are securely persisted by Supabase on this browser. Only authenticated sessions can access archive APIs; database row-level security remains enforced.</p>
        </section>
      </main>
    );
  }

  return (
    <div className="story-shell">
      <main className="story-frame">
        <header className="story-topbar">
          <div className="story-brand">
            <div className="story-mark" aria-hidden="true">CM</div>
            <div className="story-brand-copy">
              <strong>Convex Memory</strong>
              <span>Personal archive</span>
            </div>
          </div>
          <div className="story-account">
            <span className={healthError ? "story-status is-error" : "story-status"}>
              <i />{backendLabel}
            </span>
            <span className="story-account-email">{session.user.email}</span>
            <button className="story-icon-button" type="button" onClick={signOut} aria-label="Sign out" title="Sign out">↗</button>
          </div>
        </header>

        <nav className="story-tabs" aria-label="Main navigation">
          {modules.map((item, index) => (
            <button
              className={activeModule === item ? "story-tab is-active" : "story-tab"}
              key={item}
              type="button"
              onClick={() => setActiveModule(item)}
              aria-current={activeModule === item ? "page" : undefined}
            >
              <span>{String(index + 1).padStart(2, "0")}</span>{item}
            </button>
          ))}
        </nav>

        <div className="story-content">
          <section className="story-heading">
            <p className="eyebrow">{activeModule === "Overview" ? "YOUR LIBRARY" : activeModule.toUpperCase()}</p>
            <h1>{activeModule === "Overview" ? <>Your conversations,<br /><em>kept with their history.</em></> : activeModule}</h1>
            <p className="intro">{pageDescriptions[activeModule]}</p>
          </section>

          {activeModule === "Overview" && (
            <>
              <section className="story-welcome-card">
                <div className="story-welcome-copy">
                  <span className="story-kicker">PRIVATE WORKSPACE</span>
                  <h2>Your memory, in one place.</h2>
                  <p>Browse original conversations, inspect message provenance, and review the evidence behind your archive.</p>
                  <button className="story-primary-button" type="button" onClick={() => setActiveModule("Conversations")}>Browse conversations <span aria-hidden="true">→</span></button>
                </div>
                <div className="story-welcome-symbol" aria-hidden="true"><span>CM</span><i>✳</i></div>
              </section>

              <div className="story-section-heading">
                <div><p className="eyebrow">ARCHIVE STATUS</p><h2>Workspace overview</h2></div>
                <span className="story-status-label"><i />{backendLabel}</span>
              </div>
              <section className="story-metrics" aria-label="Archive status">
                <article className="story-metric">
                  <span>Registered sources</span><strong className={sourceMetric.value === "Unavailable" ? "is-unavailable" : undefined}>{sourceMetric.value}</strong><small>{sourceMetric.note}</small>
                </article>
                <article className="story-metric">
                  <span>Archived conversations</span><strong>{conversationMetric.value}</strong><small>{conversationMetric.note}</small>
                </article>
                <article className="story-metric">
                  <span>Integrity reports</span><strong className="is-unavailable">Unavailable</strong><small>No integrity report API yet · per-message SHA-256 is shown in the inspector</small>
                </article>
              </section>

              <section className="story-card story-progress-card">
                <div className="story-section-heading">
                  <div><p className="eyebrow">SYSTEM FOUNDATION</p><h2>Platform readiness</h2></div>
                  <span className="story-neutral-chip">In development</span>
                </div>
                <div className="progress-list">
                  <div><span>Supabase email authentication</span><b>Implemented</b></div>
                  <div><span>Owner-scoped conversation API</span><b>Implemented</b></div>
                  <div><span>Full-text message search API</span><b>Implemented</b></div>
                  <div><span>Read-only transcript and message inspector</span><b>Implemented</b></div>
                  <div><span>Capture source registry</span><b>Implemented</b></div>
                  <div><span>Local export review and explicit ingestion</span><b>Implemented</b></div>
                  <div><span>Integrity reports</span><b>Not available yet</b></div>
                </div>
              </section>
            </>
          )}

          {activeModule === "Conversations" && (
            <section className="story-card story-library">
              <div className="story-section-heading">
                <div><p className="eyebrow">ARCHIVE LIBRARY</p><h2>All conversations</h2><p className="story-muted-copy">Your preserved conversation records, in one list.</p></div>
                <button className="story-secondary-button" type="button" onClick={() => void loadConversations(null)} disabled={conversationLoading}>{conversationLoading ? "Loading…" : "↻ Refresh"}</button>
              </div>
              {conversationError && <p className="inline-error" role="alert">{conversationError}</p>}
              {conversationLoading && conversations.length === 0 && <p className="story-loading">Loading conversations…</p>}
              {conversations.length === 0 && !conversationLoading && !conversationError ? (
                <EmptyState title="Your library is empty" description="No conversation records are currently visible to this account. Once an authorized import is completed, your conversations will appear here." />
              ) : (
                <div className="story-conversation-list">
                  {conversations.map((conversation, index) => (
                    <article className="story-conversation-row" key={conversation.id}>
                      <div className="story-row-index">{String(index + 1).padStart(2, "0")}</div>
                      <button className="story-row-main" type="button" onClick={() => void openTranscript(conversation)}>
                        <strong>{conversation.title || "Untitled conversation"}</strong>
                        <span>Updated {new Date(conversation.updated_at).toLocaleString()}</span>
                      </button>
                      <span className={"completeness completeness-" + conversation.completeness}>{conversation.completeness}</span>
                      <button className="story-open-button" type="button" onClick={() => void openTranscript(conversation)} aria-label="Open transcript">→</button>
                    </article>
                  ))}
                </div>
              )}
              {conversationCursor && <button className="load-more" type="button" onClick={() => void loadConversations(conversationCursor)} disabled={conversationLoading}>{conversationLoading ? "Loading…" : "Load more conversations"}</button>}
            </section>
          )}

          {activeModule === "Messages" && (
            selectedConversation ? (
              <section className="story-card story-reader">
                <div className="story-reader-header">
                  <button className="story-back-button" type="button" onClick={() => setActiveModule("Conversations")}>← <span>All conversations</span></button>
                  <span className={"completeness completeness-" + selectedConversation.completeness}>{selectedConversation.completeness}</span>
                </div>
                <div className="story-reader-title">
                  <p className="eyebrow">READ-ONLY TRANSCRIPT</p>
                  <h2>{selectedConversation.title || "Untitled conversation"}</h2>
                  <p>Original message sequence · {transcriptMessages.length} messages loaded</p>
                </div>
                {transcriptError && <p className="inline-error" role="alert">{transcriptError}</p>}
                {transcriptMessages.length === 0 && !transcriptLoading && !transcriptError ? (
                  <EmptyState title="No messages in this conversation" description="This conversation record currently has no visible archived messages." />
                ) : (
                  <div className="story-transcript-layout">
                    <div className="story-transcript-list" aria-label="Conversation messages">
                      {transcriptMessages.map((message) => (
                        <button
                          className={selectedMessage?.id === message.id ? "story-message is-selected" : "story-message"}
                          type="button"
                          key={message.id}
                          onClick={() => void openMessageDetail(message.id)}
                        >
                          <span className="story-message-topline"><b>{message.role}</b><span>#{message.sequence}</span><time>{new Date(message.captured_at).toLocaleString()}</time></span>
                          <span className="story-message-content">{message.content}</span>
                        </button>
                      ))}
                    </div>
                    <aside className="story-detail-panel" aria-live="polite">
                      <div className="story-section-heading"><div><p className="eyebrow">MESSAGE INSPECTOR</p><h3>Message details</h3></div></div>
                      {detailLoading && <p className="search-hint">Loading message details…</p>}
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
                {transcriptLoading && <p className="search-hint">Loading transcript…</p>}
                {transcriptHasMore && transcriptAfter !== null && <button className="load-more" type="button" disabled={transcriptLoading} onClick={() => void loadTranscript(selectedConversation.id, transcriptAfter, true)}>{transcriptLoading ? "Loading…" : "Load next messages"}</button>}
              </section>
            ) : <EmptyState title="Choose a conversation" description="Open a conversation from the archive library to inspect its original message sequence." />
          )}

          {activeModule === "Search" && (
            <section className="story-card story-search">
              <div className="story-section-heading"><div><p className="eyebrow">FIND IN ARCHIVE</p><h2>Search messages</h2><p className="story-muted-copy">Search indexed message content without changing the original archive.</p></div></div>
              <label className="field-label" htmlFor="archive-search">Search phrase</label>
              <input id="archive-search" className="search-input" value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Enter at least 2 characters…" />
              {searchLoading && <p className="search-hint">Searching indexed messages…</p>}
              {searchError && <p className="inline-error" role="alert">{searchError}</p>}
              {searchTerm.trim().length < 2 ? <EmptyState title="Search is ready" description="Enter at least two characters to search indexed messages." /> : !searchLoading && searchResults.length === 0 && !searchError ? <EmptyState title="No matching messages" description="No indexed message matched this query." /> : (
                <div className="search-results">
                  {searchResults.map((message) => (
                    <article className="search-result" key={message.id}>
                      <div className="result-meta"><b>{message.role}</b><span>Message #{message.sequence}</span><span>{new Date(message.captured_at).toLocaleString()}</span></div>
                      <p>{message.content}</p>
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}

          {activeModule === "Capture Monitor" && <section className="story-card"><EmptyState title="No capture activity" description="The monitor will show ingestion events, source checkpoints, failures, and evidence-backed completeness when authorized adapters are implemented." /></section>}
          {activeModule === "Integrity" && <section className="story-card"><EmptyState title="No integrity reports yet" description="Integrity reports will be generated after messages are ingested and their stored SHA-256 hashes are verified." /></section>}
          {activeModule === "Sources" && (
            <section className="story-card story-library">
              <div className="story-section-heading">
                <div><p className="eyebrow">SOURCE REGISTRY</p><h2>Registered sources</h2><p className="story-muted-copy">Read-only view of the capture sources registered to this account.</p></div>
                <button className="story-secondary-button" type="button" onClick={() => void loadSources()} disabled={sourcesLoading}>{sourcesLoading ? "Loading…" : "↻ Refresh"}</button>
              </div>
              {sourcesError && <p className="inline-error" role="alert">{sourcesError}</p>}
              {sourcesLoading && !sourcesLoaded && <p className="story-loading">Loading source registry…</p>}
              {sourcesLoaded && sources.length === 0 && !sourcesError ? (
                <EmptyState title="No registered sources" description="No capture sources are registered for this account. Local Import does not register sources automatically." />
              ) : (
                <div className="story-conversation-list">
                  {sources.map((source) => (
                    <article className="story-conversation-row story-source-row" key={source.id}>
                      <div className="story-row-index" aria-hidden="true">{source.adapter_type.slice(0, 2).toUpperCase()}</div>
                      <div className="story-row-main is-static">
                        <strong>{source.display_name}</strong>
                        <span>{source.source_key} · {source.adapter_type}{source.adapter_version ? ` ${source.adapter_version}` : ""}</span>
                        <span>{source.last_received_at ? `Last received ${new Date(source.last_received_at).toLocaleString()}` : "No captures received yet"}</span>
                      </div>
                      <span className={source.is_enabled ? "completeness completeness-complete" : "completeness"}>{source.is_enabled ? "enabled" : "disabled"}</span>
                    </article>
                  ))}
                </div>
              )}
              {sources.length >= SOURCE_PAGE_LIMIT && <p className="search-hint">Showing the first {SOURCE_PAGE_LIMIT} registered sources.</p>}
            </section>
          )}

          {activeModule === "Local Import" && <section className="story-card story-import"><ChatGPTExportImportReview session={session} /></section>}

          {activeModule === "Settings" && (
            <section className="story-card story-settings">
              <div className="story-section-heading"><div><p className="eyebrow">PREFERENCES & RUNTIME</p><h2>Environment status</h2></div></div>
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

          {activeModule === "Settings" && (
            <section className="story-card story-settings story-mcp-settings">
              <div className="story-section-heading"><div><p className="eyebrow">CHATGPT INTEGRATION</p><h2>MCP connection</h2></div><span className="story-neutral-chip">OAuth setup pending</span></div>
              <div className="detail-meta"><span>Streamable HTTP endpoint</span><b>{window.location.origin + "/mcp"}</b></div>
              <div className="detail-meta"><span>Authentication</span><b>Supabase OAuth 2.1 · user-scoped access token</b></div>
              <div className="detail-meta"><span>Available read-only tools</span><b>list_conversations · get_conversation · search_messages · list_sources</b></div>
              <p className="settings-note">The endpoint is protected by Supabase user authentication and database RLS. Before connecting an MCP client, enable Supabase OAuth Server, configure the authorization path as /oauth/consent, review dynamic client registration, and verify asymmetric JWT signing. Do not share access tokens manually.</p>
            </section>
          )}

          <footer className="story-footer"><span>CONVEX MEMORY</span><span>BACKEND · {health ? "RESPONDING" : healthError ? "UNAVAILABLE" : "CHECKING"}</span></footer>
        </div>
      </main>
    </div>
  );
}
