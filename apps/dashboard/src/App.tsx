import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./lib/supabase";

const modules = ["Overview", "Conversations", "Messages", "Search", "Capture Monitor", "Integrity", "Sources", "Settings"] as const;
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

  const pageDescriptions: Record<ModuleName, string> = {
    Overview: "A structured archive for original messages, capture evidence, and verifiable integrity.",
    Conversations: "Browse archived conversation records and their capture completeness.",
    Messages: "Inspect original message content in its stored sequence.",
    Search: "Search indexed message content without duplicating the original archive.",
    "Capture Monitor": "Track authorized source adapters, ingestion events, and capture evidence.",
    Integrity: "Review SHA-256 verification results for archived messages.",
    Sources: "Manage the authorized systems that are allowed to provide archive data.",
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
        <div className="sidebar-foot">BUILD 0.3 · AUTH + DATA API</div>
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
              <div><h2 id="status-title">Authenticated workspace</h2><p>The dashboard now supports Supabase email sign-in and owner-scoped conversation and search APIs. Capture ingestion is still not connected.</p></div>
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
                    <div><h3>{conversation.title || "Untitled conversation"}</h3><p>Updated {new Date(conversation.updated_at).toLocaleString()}</p></div>
                    <span className={`completeness completeness-${conversation.completeness}`}>{conversation.completeness}</span>
                  </article>
                ))}
              </div>
            )}
            {conversationCursor && <button className="load-more" type="button" onClick={() => void loadConversations(conversationCursor)} disabled={conversationLoading}>{conversationLoading ? "Loading..." : "Load more"}</button>}
          </section>
        )}

        {activeModule === "Messages" && <EmptyState title="Select a conversation first" description="Message detail browsing will be enabled with the transcript viewer in the next interface increment." />}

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
