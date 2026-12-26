import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  Link,
  Outlet,
  useLocation,
} from "@tanstack/react-router";
import "./style.css";
import type { compute } from "../../../packages/signals/src/index";
import {
  qualityAt,
  type GridEvent,
  type Health,
} from "../../../packages/domain/src/index";
type State = ReturnType<typeof compute> & {
  sources: Health[];
  events: GridEvent[];
  updatedAt: string;
};
const fmt = (v: number | null | undefined, d = 1) =>
  v == null ? "—" : v.toLocaleString("en-US", { maximumFractionDigits: d });
const stamp = (s: string | null | undefined) =>
  s
    ? new Date(s).toLocaleString("en-US", {
        timeZone: "America/Chicago",
        timeZoneName: "short",
      })
    : "Unavailable";
const age = (s: string | null | undefined) =>
  s
    ? `${Math.max(0, Math.round((Date.now() - Date.parse(s)) / 60000))}m old`
    : "No observations";
const MapView = React.lazy(() => import("./MapView"));
function Sources({ data }: { data: State }) {
  return (
    <div className="tablewrap">
      <table>
        <thead>
          <tr>
            {[
              "Source",
              "Status",
              "Source timestamp / age",
              "Last success",
              "Cadence",
              "Latency",
              "Accepted / rejected",
              "Error",
            ].map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.sources.map((s) => (
            <tr key={s.sourceId}>
              <td>{s.sourceId.toUpperCase()}</td>
              <td>
                <span className={`badge ${s.status}`}>{s.status}</span>
              </td>
              <td>
                {stamp(s.sourceTimestamp)}
                <small>{age(s.sourceTimestamp)}</small>
              </td>
              <td>
                {stamp(s.lastSuccess)}
                <small>Ingested {stamp(s.ingestedAt)}</small>
              </td>
              <td>{s.cadence / 60}m</td>
              <td>{fmt(s.latency, 0)} ms</td>
              <td>
                {s.accepted} / {s.rejected}
              </td>
              <td>{s.error ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Events({ events }: { events: GridEvent[] }) {
  return (
    <>
      {events.length === 0 ? (
        <p className="empty">
          No detected events. Events require at least two usable components and
          sufficient confidence.
        </p>
      ) : (
        events.map((e) => (
          <details key={e.id} className="event">
            <summary>
              <span className="badge">{e.status}</span> {e.title}{" "}
              <span className="muted">
                {stamp(e.startTime)} · {fmt(e.confidence * 100, 0)}% confidence
              </span>
            </summary>
            <p>
              {e.id} · {e.severity}
            </p>
            {e.evidence.map((x, i) => (
              <p key={i}>
                <b>{x.kind}</b> — {x.text}
              </p>
            ))}
            <p className="muted">
              Last evaluated {stamp(e.timeline.at(-1)?.timestamp)} ·{" "}
              {age(e.timeline.at(-1)?.timestamp)}. Status is historical when
              evidence becomes stale.
            </p>
            <ol>
              {e.timeline.map((t, i) => (
                <li key={i}>
                  {stamp(t.timestamp)} — {t.text}
                </li>
              ))}
            </ol>
          </details>
        ))
      )}
    </>
  );
}
function Score({ data }: { data: State }) {
  return (
    <section>
      <div className="sectionhead">
        <h2>MISO Grid Stress</h2>
        <span className="badge">PROVISIONAL</span>
      </div>
      <div className="score">
        {fmt(data.signal.score, 0)}
        <span>/ 100</span>
      </div>
      <p className="muted">
        {stamp(data.signal.timestamp)} · {age(data.signal.timestamp)} ·
        confidence {fmt(data.signal.confidence * 100, 0)}%
      </p>
      <details>
        <summary>Explain this score</summary>
        <p>
          Available weights are renormalized. Missing inputs are excluded.
          Research thresholds are not calibrated probabilities.
        </p>
        {data.signal.components.map((c) => (
          <p key={c.name}>
            <b>{c.name}</b>: raw {fmt(c.raw)}, normalized {fmt(c.normalized)},
            weight {c.weight}, contribution {fmt(c.contribution)} points.{" "}
            {c.reason}
          </p>
        ))}
      </details>
    </section>
  );
}
function LoadChart({ data }: { data: State }) {
  const values = data.history.map((o) => o.value);
  const min = Math.min(...values),
    max = Math.max(...values);
  return (
    <section>
      <h2>
        Actual load{" "}
        <span className="muted">MW · available intraday history</span>
      </h2>
      {values.length > 1 ? (
        <>
          <svg
            viewBox="0 0 900 150"
            role="img"
            aria-label="Actual load history in megawatts"
          >
            <polyline
              fill="none"
              stroke="#78d8bb"
              strokeWidth="2"
              points={values
                .map(
                  (v, i) =>
                    `${((Date.parse(data.history[i].sourceTimestamp) - Date.parse(data.history[0].sourceTimestamp)) / (Date.parse(data.history.at(-1)!.sourceTimestamp) - Date.parse(data.history[0].sourceTimestamp) || 1)) * 900},${140 - ((v - min) / (max - min || 1)) * 120}`,
                )
                .join(" ")}
            />
          </svg>
          <p className="muted">
            {fmt(min, 0)}–{fmt(max, 0)} MW ·{" "}
            {stamp(data.history[0]?.sourceTimestamp)} →{" "}
            {stamp(data.history.at(-1)?.sourceTimestamp)} ·{" "}
            {data.actual?.sourceName}
          </p>
        </>
      ) : (
        <p>No usable load history.</p>
      )}
    </section>
  );
}
function App() {
  const [data, setData] = useState<State>();
  const [error, setError] = useState("");
  const path = useLocation().pathname;
  useEffect(() => {
    const abort = new AbortController();
    let active = true;
    async function refresh() {
      try {
        const r = await fetch("/api/state", { signal: abort.signal });
        if (!r.ok) throw Error();
        const d = await r.json();
        if (active) {
          setData(d);
          setError("");
        }
      } catch {
        if (active) setError("API unavailable. Displayed values may be stale.");
      }
    }
    void refresh();
    const t = setInterval(refresh, 15000);
    return () => {
      active = false;
      abort.abort();
      clearInterval(t);
    };
  }, []);
  return (
    <div className="layout">
      <aside>
        <Link to="/" className="brand">
          GRID <b>EDGE</b>
        </Link>
        <p className="tagline">ENERGY INTELLIGENCE</p>
        <nav>
          {[
            ["/", "Overview"],
            ["/map", "Map"],
            ["/events", "Events"],
            ["/regions/miso", "MISO Region"],
            ["/sources", "Data Sources"],
          ].map(([to, label]) => (
            <Link
              key={to}
              to={to}
              activeProps={{ className: "active" }}
              activeOptions={{ exact: true }}
            >
              {label}
            </Link>
          ))}
        </nav>
        <div className="future">
          Markets · Planned
          <br />
          Assets · Planned
          <br />
          Research · Planned
          <br />
          Settings · .env configuration
        </div>
        <footer>
          LOCAL FIRST
          <br />
          MISO / ILLINOIS
          <br />
          Deterministic research
        </footer>
      </aside>
      <main>
        <header>
          <div>
            <p className="eyebrow">U.S. ENERGY INTELLIGENCE / MISO</p>
            <h1>
              {(
                {
                  "/": "Overview",
                  "/map": "Grid geography",
                  "/events": "Event timeline",
                  "/regions/miso": "Midcontinent ISO",
                  "/sources": "Data Sources",
                } as Record<string, string>
              )[path] ?? "Grid Edge"}
            </h1>
          </div>
          <span className="badge">
            {error ? "DISCONNECTED" : "LOCAL WORKSPACE"}
          </span>
        </header>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!data ? (
          <p>Loading local observations…</p>
        ) : (
          <>
            {path === "/sources" ? (
              <>
                <Sources data={data} />
                <p className="muted">
                  MISO: load / generation • EIA: hourly actual / forecast / fuel
                  • NWS: Springfield observations, hourly forecast, Illinois
                  alerts.
                </p>
              </>
            ) : path === "/map" ? (
              <React.Suspense fallback={<p>Loading map…</p>}>
                <MapView score={data.signal.score} />
              </React.Suspense>
            ) : path === "/events" ? (
              <Events events={data.events} />
            ) : (
              <>
                <div className="topgrid">
                  <Score data={data} />
                  <section>
                    <h2>Load conditions</h2>
                    <div className="metrics">
                      <div>
                        <small>ACTUAL LOAD · MW</small>
                        <strong>{fmt(data.actual?.value, 0)}</strong>
                      </div>
                      <div>
                        <small>PAIRED EIA FORECAST · MW</small>
                        <strong>{fmt(data.surprise?.forecast, 0)}</strong>
                      </div>
                      <div>
                        <small>HOURLY LOAD SURPRISE</small>
                        <strong>{fmt(data.surprise?.mw, 0)} MW</strong>
                        <small>{fmt(data.surprise?.percent)}%</small>
                      </div>
                    </div>
                    <p className="muted">
                      {data.actual?.sourceName ?? "No electricity source"} ·{" "}
                      {stamp(data.actual?.sourceTimestamp)} ·{" "}
                      {age(data.actual?.sourceTimestamp)} ·{" "}
                      {data.actual ? qualityAt(data.actual) : "UNAVAILABLE"}
                    </p>
                    {!data.surprise && (
                      <p className="muted">
                        Load Surprise unavailable: requires aligned EIA actual
                        and forecast observations.
                      </p>
                    )}
                  </section>
                </div>
                <div className="components">
                  {[
                    "Load Surprise",
                    "Generation Shift",
                    "Weather Stress",
                    "Rate of Change",
                  ].map((name) => (
                    <section key={name}>
                      <small>{name.toUpperCase()}</small>
                      <strong>
                        {fmt(
                          data.signal.components.find((c) => c.name === name)
                            ?.normalized,
                          0,
                        )}
                      </strong>
                      <small>normalized / 100</small>
                    </section>
                  ))}
                </div>
                <section>
                  <h2>Load rate of change</h2>
                  <div className="components">
                    {data.rates.map((r) => (
                      <div key={r.minutes}>
                        <small>Δ{r.minutes}m · MW</small>
                        <strong>{fmt(r.delta, 0)}</strong>
                        <small>
                          {fmt(r.percent)}% · slope {fmt(r.slope)} MW/min ·
                          acceleration {fmt(r.acceleration, 3)} MW/min²
                        </small>
                      </div>
                    ))}
                  </div>
                  <p className="muted">
                    No interpolation across missing intervals. Z-scores require
                    at least 24 samples.
                  </p>
                </section>
                <LoadChart data={data} />
                <div className="topgrid">
                  <section>
                    <h2>Generation mix</h2>
                    {data.mix.length ? (
                      data.mix.map((o) => (
                        <div className="fuel" key={o.metric}>
                          <span>{o.metric.replace("generation.", "")}</span>
                          <meter min="0" max="100" value={o.share ?? 0} />
                          <b>{fmt(o.value, 0)} MW</b>
                          <span>{fmt(o.share)}%</span>
                          <small>
                            Δ60m{" "}
                            {fmt(
                              o.changes.find((c) => c.minutes === 60)?.delta,
                              0,
                            )}{" "}
                            MW
                          </small>
                        </div>
                      ))
                    ) : (
                      <p>No current generation observations.</p>
                    )}
                    <p className="muted">
                      {data.mix[0]?.sourceName} ·{" "}
                      {stamp(data.mix[0]?.sourceTimestamp)} ·{" "}
                      {age(data.mix[0]?.sourceTimestamp)}. Imports excluded.
                    </p>
                  </section>
                  <section>
                    <h2>Illinois weather</h2>
                    {data.weather.map((o) => (
                      <p key={o.metric}>
                        {o.metric.replace("weather.", "")}:{" "}
                        <b>
                          {fmt(o.value)} {o.units}
                        </b>
                        <small>
                          {o.location} · NWS · {stamp(o.sourceTimestamp)} ·{" "}
                          {age(o.sourceTimestamp)} · {qualityAt(o)}
                        </small>
                      </p>
                    ))}
                    {!data.weather.length && (
                      <p>No current weather observations.</p>
                    )}
                    <p className="muted">
                      Partial coverage. Temperature anomaly unavailable without
                      a historical baseline.
                    </p>
                  </section>
                </div>
                <section>
                  <h2>Active and recent events</h2>
                  <Events events={data.events} />
                </section>
                <section>
                  <h2>Data-source health</h2>
                  <Sources data={data} />
                </section>
              </>
            )}
          </>
        )}
        <p className="bottom">
          Observations ≠ causality. No trading signals or verified asset-impact
          claims. All displayed times America/Chicago.
        </p>
      </main>
    </div>
  );
}
const root = createRootRoute({ component: () => <Outlet /> });
const routes = ["/", "/map", "/events", "/regions/miso", "/sources"].map(
  (path) => createRoute({ getParentRoute: () => root, path, component: App }),
);
const router = createRouter({ routeTree: root.addChildren(routes) });
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <RouterProvider router={router} />
  </React.StrictMode>,
);
