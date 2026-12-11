import { useEffect, useState } from "react";

const modules = [
  "Overview",
  "Conversations",
  "Messages",
  "Search",
  "Capture Monitor",
  "Integrity",
  "Sources",
  "Settings"
] as const;

type ModuleName = (typeof modules)[number];
type HealthState = {
  status: string;
  service: string;
  stage: string;
  supabaseConfigured: boolean;
  dataConnected: boolean;
};

function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <section className="empty-state">
      <div className="empty-symbol">—</div>
      <h3>{title}</h3>
      <p>{description}</p>
    </section>
  );
}

export default function App() {
  const [activeModule, setActiveModule] = useState<ModuleName>("Overview");
  const [health, setHealth] = useState<HealthState | null>(null);
  const [healthError, setHealthError] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    let mounted = true;
    fetch("/api/health")
      .then(async (response) => {
        if (!response.ok) throw new Error("Health endpoint unavailable");
        return (await response.json()) as HealthState;
      })
      .then((data) => {
        if (mounted) setHealth(data);
      })
      .catch(() => {
        if (mounted) setHealthError(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const backendLabel = health ? "Backend responding" : healthError ? "Backend unavailable" : "Checking backend";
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

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-row">
          <div className="brand-mark">CM</div>
          <div className="brand-copy">
            <strong>Convex Memory</strong>
            <span>Personal archive</span>
          </div>
        </div>
        <nav aria-label="Main navigation">
          {modules.map((item, index) => (
            <button
              className={activeModule === item ? "nav-item active" : "nav-item"}
              key={item}
              type="button"
              onClick={() => setActiveModule(item)}
              aria-current={activeModule === item ? "page" : undefined}
            >
              <span className="nav-index">{String(index + 1).padStart(2, "0")}</span>
              {item}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">BUILD 0.2 · FOUNDATION</div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <span className="eyebrow">PERSONAL MEMORY SYSTEM</span>
          <span className={healthError ? "status status-error" : "status"}><i />{backendLabel}</span>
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
              <div>
                <h2 id="status-title">Application foundation is active</h2>
                <p>
                  The dashboard navigation and backend health endpoint are now wired.
                  Conversation storage and capture are not connected yet; no records are being fabricated.
                </p>
              </div>
              <span className="pill">DATA NOT CONNECTED</span>
            </section>

            <section className="metrics" aria-label="Archive status">
              <article className="metric-card">
                <span className="metric-label">Capture sources</span>
                <strong>0</strong>
                <small>No authorized adapters connected</small>
              </article>
              <article className="metric-card">
                <span className="metric-label">Archived conversations</span>
                <strong>0</strong>
                <small>Database not connected</small>
              </article>
              <article className="metric-card">
                <span className="metric-label">Integrity checks</span>
                <strong>—</strong>
                <small>Available after ingestion</small>
              </article>
            </section>

            <section className="section-block">
              <div className="section-heading">
                <div><p className="eyebrow">IMPLEMENTATION</p><h2>Foundation progress</h2></div>
                <span className="pill">IN DEVELOPMENT</span>
              </div>
              <div className="progress-list">
                <div><span>Repository and dashboard scaffold</span><b>Ready</b></div>
                <div><span>Database Foundation v1 migration draft</span><b>Prepared</b></div>
                <div><span>Backend health endpoint</span><b>Ready</b></div>
                <div><span>Authentication and data API</span><b>Next build phase</b></div>
                <div><span>Authorized capture adapters</span><b>Pending</b></div>
              </div>
            </section>
          </>
        )}

        {activeModule === "Conversations" && (
          <EmptyState title="No conversations archived" description="Once an authorized import or capture source is connected, conversation records will appear here with their completeness evidence." />
        )}
        {activeModule === "Messages" && (
          <EmptyState title="No messages archived" description="Original message records will appear here in immutable sequence after the ingestion service is implemented." />
        )}
        {activeModule === "Search" && (
          <section className="section-block">
            <label className="field-label" htmlFor="archive-search">Search the archive</label>
            <input id="archive-search" className="search-input" value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Search message content..." />
            <EmptyState title={searchTerm ? "Search is not connected yet" : "Archive search is standing by"} description={searchTerm ? `The query “${searchTerm}” is ready, but the search API and indexed records have not been connected.` : "The search interface is ready. Results will appear after the database and search index are connected."} />
          </section>
        )}
        {activeModule === "Capture Monitor" && (
          <EmptyState title="No capture activity" description="This monitor will show ingestion events, source checkpoints, failures, and evidence-backed completeness. No source adapter is connected." />
        )}
        {activeModule === "Integrity" && (
          <EmptyState title="No integrity reports yet" description="Integrity reports will be generated after messages are ingested and their stored SHA-256 hashes are verified." />
        )}
        {activeModule === "Sources" && (
          <EmptyState title="No authorized sources" description="Source adapters will be listed here after their authentication and ingestion contracts are implemented." />
        )}
        {activeModule === "Settings" && (
          <section className="section-block">
            <div className="section-heading"><div><p className="eyebrow">RUNTIME</p><h2>Environment status</h2></div></div>
            <div className="progress-list">
              <div><span>Dashboard</span><b>Available</b></div>
              <div><span>Backend health endpoint</span><b>{health ? "Responding" : healthError ? "Unavailable" : "Checking"}</b></div>
              <div><span>Supabase environment variables</span><b>{health?.supabaseConfigured ? "Present" : health ? "Missing" : "Unknown"}</b></div>
              <div><span>Database connection</span><b>{health?.dataConnected ? "Connected" : "Not connected"}</b></div>
            </div>
            <p className="settings-note">Environment checks report configuration presence only. They do not expose keys or claim that the hosted database has been migrated.</p>
          </section>
        )}

        <footer className="page-foot">
          <span>CONVEX MEMORY</span>
          <span>BACKEND: {health ? "RESPONDING" : healthError ? "UNAVAILABLE" : "CHECKING"}</span>
        </footer>
      </main>
    </div>
  );
}
