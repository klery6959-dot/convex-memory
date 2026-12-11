const modules = [
  "Overview",
  "Conversations",
  "Messages",
  "Search",
  "Capture Monitor",
  "Integrity",
  "Sources",
  "Settings"
];

export default function App() {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-mark">CM</div>
        <div className="brand-copy">
          <strong>Convex Memory</strong>
          <span>Personal archive</span>
        </div>
        <nav aria-label="Main navigation">
          {modules.map((item, index) => (
            <button className={index === 0 ? "nav-item active" : "nav-item"} key={item} type="button">
              <span className="nav-index">{String(index + 1).padStart(2, "0")}</span>
              {item}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">LOCAL SCAFFOLD · V0.1</div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <span className="eyebrow">PERSONAL MEMORY SYSTEM</span>
          <span className="status"><i /> Planning environment</span>
        </header>

        <section className="welcome">
          <p className="eyebrow">OVERVIEW</p>
          <h1>Your conversations,<br /><em>preserved with provenance.</em></h1>
          <p className="intro">
            A structured archive for original messages, capture evidence, and verifiable integrity.
          </p>
        </section>

        <section className="notice" aria-labelledby="status-title">
          <div className="notice-icon">i</div>
          <div>
            <h2 id="status-title">Foundation scaffold is in place</h2>
            <p>
              This interface is a starting point. No conversation data is connected, captured,
              or stored yet. The next phase is backend and database implementation.
            </p>
          </div>
          <span className="pill">NOT CONNECTED</span>
        </section>

        <section className="metrics" aria-label="Project status">
          <article className="metric-card">
            <span className="metric-label">Capture sources</span>
            <strong>0</strong>
            <small>No adapters connected</small>
          </article>
          <article className="metric-card">
            <span className="metric-label">Archived conversations</span>
            <strong>0</strong>
            <small>No records stored</small>
          </article>
          <article className="metric-card">
            <span className="metric-label">Integrity checks</span>
            <strong>—</strong>
            <small>Not yet available</small>
          </article>
        </section>

        <footer className="page-foot">
          <span>CONVEX MEMORY</span>
          <span>DATA STATUS: NOT CONNECTED</span>
        </footer>
      </main>
    </div>
  );
}
