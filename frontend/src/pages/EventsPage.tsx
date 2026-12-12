import { useEffect, useRef, useState } from "react";
import { getEvent, getEvents } from "../services/api";
import { CloseIcon, DownloadIcon, SearchIcon } from "../components/Icons";
import { SecurityEvent } from "../types";
import { useAuth } from "../hooks/useAuth";

const SEVERITY: Record<string, { label: string; key: string }> = {
  HIGH: { label: "High", key: "high" },
  MEDIUM: { label: "Medium", key: "medium" },
  LOW: { label: "Low", key: "low" },
};

const PAGE_SIZE = 10;
const SEARCH_DELAY_MS = 300;

const FILTERS: [string, string][] = [
  ["ALL", "All"],
  ["HIGH", "High"],
  ["MEDIUM", "Medium"],
  ["LOW", "Low"],
];

const formatTime = (timestamp: string) =>
  new Date(timestamp).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function SeverityPill({ severity }: { severity: string }) {
  const s = SEVERITY[severity] ?? { label: severity, key: "low" };
  return <span className={`pill pill-${s.key}`}>{s.label}</span>;
}

export default function EventsPage() {
  const { user } = useAuth();
  // Viewers get no IPs, raw data or export. The API withholds the IPs itself.
  const fullAccess = user?.role === "admin" || user?.role === "analyst";
  const [search, setSearch] = useState("");
  // The search the server was last asked for. It trails the box, so typing does not send a request per key.
  const [query, setQuery] = useState("");
  const [severityFilter, setSeverityFilter] = useState("ALL");
  const [page, setPage] = useState(0);
  const [selectedEvent, setSelectedEvent] = useState<SecurityEvent | null>(null);
  // The row to give keyboard focus back to when the detail panel closes.
  const openedFrom = useRef<string | null>(null);

  const [loaded, setLoaded] = useState<{ key: string; page: number; events: SecurityEvent[]; total: number } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search);
      setPage(0);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const severity = severityFilter === "ALL" ? undefined : severityFilter;
  const key = `${severity}|${query}|${page}`;

  useEffect(() => {
    let stale = false; // an answer to an older request must not replace a newer one
    getEvents({ severity, search: query, limit: PAGE_SIZE, offset: page * PAGE_SIZE })
      .then(({ events, total }) => {
        if (stale) return;
        setError("");
        setLoaded({ key, page, events, total });
      })
      .catch((err: Error) => {
        if (stale) return;
        setError(err.message);
        setLoaded({ key, page, events: [], total: 0 });
      });
    return () => {
      stale = true;
    };
  }, [key, severity, query, page]);

  const loading = loaded?.key !== key;
  const events = loaded?.events ?? [];
  const total = loaded?.total ?? 0;
  const pages = Math.ceil(total / PAGE_SIZE);
  // The pager describes the rows on screen, which trail the page being fetched while it loads.
  const shownPage = loaded?.page ?? 0;
  const from = shownPage * PAGE_SIZE + 1;

  const closeEvent = () => setSelectedEvent(null);

  // Escape closes the detail panel.
  useEffect(() => {
    if (!selectedEvent) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedEvent(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selectedEvent]);

  // After the panel closes, keyboard users continue from the row they opened.
  useEffect(() => {
    if (selectedEvent || !openedFrom.current) return;
    document.querySelector<HTMLElement>(`[data-event-id="${openedFrom.current}"] .row-button`)?.focus();
    openedFrom.current = null;
  }, [selectedEvent]);

  const openEvent = (id: string) => {
    openedFrom.current = id;
    setError("");
    getEvent(id)
      .then(setSelectedEvent)
      .catch((err: Error) => setError(err.message));
  };

  // Everything that matches the filters, not only the page on screen.
  const exportEvents = () =>
    getEvents({ severity, search: query })
      .then(({ events: matching }) => {
        const blob = new Blob([JSON.stringify(matching, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "penguwave_events_export.json";
        a.click();
        URL.revokeObjectURL(url);
      })
      .catch((err: Error) => setError(err.message));

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1 className="page-title">Security Events</h1>
          <p className="page-subtitle">Review and investigate security events across your infrastructure.</p>
        </div>
        {fullAccess && (
          <button className="btn" onClick={exportEvents}>
            <DownloadIcon />
            Export Events (JSON)
          </button>
        )}
      </header>

      {error && <p role="alert" className="alert">{error}</p>}

      <section className="panel">
        <div className="panel-toolbar">
          <div className="segmented" role="group" aria-label="Severity">
            {FILTERS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={severityFilter === value}
                onClick={() => {
                  setSeverityFilter(value);
                  setPage(0);
                }}
              >
                {value !== "ALL" && <span className={`dot dot-${SEVERITY[value].key}`} aria-hidden="true" />}
                {label}
              </button>
            ))}
          </div>
          <div className="search">
            <SearchIcon />
            <input
              className="input"
              type="search"
              aria-label="Search events"
              placeholder="Search events..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {query && (
          <p className="panel-note">
            Showing results for: <strong>{query}</strong> ({total} events)
          </p>
        )}

        {loading && events.length === 0 && <div className="empty">Loading events…</div>}
        {!loading && !error && events.length === 0 && (
          <div className="empty">
            <p className="empty-title">No events found.</p>
            <p>Try another search or severity.</p>
          </div>
        )}

        {events.length > 0 && (
          <div className="table-wrap" aria-busy={loading}>
            <table className="table">
              <thead>
                <tr>
                  <th>Severity</th>
                  <th>Title</th>
                  <th>Asset</th>
                  {fullAccess && <th>Source IP</th>}
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {events.map((event) => (
                  <tr
                    key={event.id}
                    data-event-id={event.id}
                    className={`row-link${selectedEvent?.id === event.id ? " is-selected" : ""}`}
                    onClick={() => openEvent(event.id)}
                  >
                    <td>
                      <SeverityPill severity={event.severity} />
                    </td>
                    <td className="cell-title">
                      {/* Keyboard and screen-reader entry point. Its click bubbles to the row, which opens the details. */}
                      <button type="button" className="row-button" aria-haspopup="true" aria-expanded={selectedEvent?.id === event.id}>
                        {event.title}
                      </button>
                    </td>
                    <td className="cell-mono">{event.assetHostname}</td>
                    {fullAccess && <td className="cell-mono">{event.sourceIp}</td>}
                    <td className="cell-muted">{formatTime(event.timestamp)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pages > 1 && (
          <nav className="pager" aria-label="Pagination">
            <span aria-live="polite">
              Showing {from}–{from + events.length - 1} of {total}
            </span>
            <div className="pager-buttons">
              <button type="button" className="btn btn-sm" disabled={page === 0 || loading} onClick={() => setPage(page - 1)}>
                Previous
              </button>
              <span>
                Page {shownPage + 1} of {pages}
              </span>
              <button type="button" className="btn btn-sm" disabled={page + 1 >= pages || loading} onClick={() => setPage(page + 1)}>
                Next
              </button>
            </div>
          </nav>
        )}
      </section>

      {selectedEvent && (
        <aside className="drawer" aria-label="Event details">
          <div className="drawer-header">
            <div>
              <h2 className="drawer-title">{selectedEvent.title}</h2>
              <div className="drawer-meta">
                <SeverityPill severity={selectedEvent.severity} />
                <span>{formatTime(selectedEvent.timestamp)}</span>
              </div>
            </div>
            <button className="btn btn-icon" onClick={closeEvent} aria-label="Close" autoFocus>
              <CloseIcon />
            </button>
          </div>

          <div className="drawer-body">
            <section>
              <h3 className="section-label">Description</h3>
              {/* Rendered as text: event content can be attacker controlled. */}
              <p className="description">{selectedEvent.description}</p>
            </section>

            <dl className="details-list">
              <dt>Asset</dt>
              <dd className="cell-mono">{selectedEvent.assetHostname}</dd>
              {fullAccess && (
                <>
                  <dt>Asset IP</dt>
                  <dd className="cell-mono">{selectedEvent.assetIp}</dd>
                  <dt>Source IP</dt>
                  <dd className="cell-mono">{selectedEvent.sourceIp}</dd>
                </>
              )}
              <dt>Event ID</dt>
              <dd className="cell-mono">{selectedEvent.id}</dd>
              <dt>Tags</dt>
              <dd className="tags">
                {selectedEvent.tags.map((tag) => (
                  <span key={tag} className="tag">
                    {tag}
                  </span>
                ))}
              </dd>
            </dl>

            {fullAccess && (
              <details className="raw">
                <summary>Raw Event Data</summary>
                <pre>{JSON.stringify(selectedEvent, null, 2)}</pre>
              </details>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
