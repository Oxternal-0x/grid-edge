import "dotenv/config";
import express from "express";
import { resolve } from "node:path";
import {
  EiaAdapter,
  MisoAdapter,
  NwsAdapter,
} from "../../../packages/adapters/src/index";
import { qualityAt } from "../../../packages/domain/src/index";
import { compute } from "../../../packages/signals/src/index";
import { openDatabase, Store } from "./store";
import { ingest, derive, log } from "./pipeline";
const store = new Store(await openDatabase());
await store.migrate();
const adapters = [
  new EiaAdapter(process.env.EIA_API_KEY),
  new MisoAdapter(),
  new NwsAdapter(process.env.NWS_USER_AGENT ?? "GridEdge/0.1 (local research)"),
];
const previous = await store.health();
for (const a of adapters) {
  a.health = previous.find((h) => h.sourceId === a.sourceId) ?? {
    ...a.health,
    sourceId: a.sourceId,
  };
  await store.save([], a.health);
}
const app = express();
app.disable("x-powered-by");
app.get("/api/state", async (_req, res) => {
  try {
    const observations = await store.observations();
    const sources = (await store.health()).map((h) => {
      const latest = new Map<string, (typeof observations)[number]>();
      for (const o of observations.filter((o) => o.sourceId === h.sourceId))
        if (!latest.has(o.metric)) latest.set(o.metric, o);
      const states = [...latest.values()].map((o) => qualityAt(o));
      const status =
        h.status === "ERROR"
          ? "ERROR"
          : states.includes("ERROR")
            ? "ERROR"
            : states.includes("STALE")
              ? "STALE"
              : states.includes("DELAYED")
                ? "DELAYED"
                : states.length
                  ? "LIVE"
                  : "ERROR";
      return { ...h, status };
    });
    res.set("Cache-Control", "no-store").json({
      ...compute(observations),
      sources,
      events: await store.events(),
      updatedAt: new Date().toISOString(),
    });
  } catch {
    res.status(503).json({ error: "Database unavailable" });
  }
});
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Unknown API route" });
});
app.use(express.static(resolve("dist")));
app.get("/{*path}", (_req, res) => res.sendFile(resolve("dist/index.html")));
const server = app.listen(Number(process.env.PORT ?? 8787), "127.0.0.1", () =>
  log("api.ready", { port: Number(process.env.PORT ?? 8787) }),
);
let stopping = false;
let timer: ReturnType<typeof setTimeout>;
let running: Promise<void> | null = null;
const due = new Map<string, number>();
async function tick() {
  for (const a of adapters) {
    if (stopping) break;
    if (Date.now() >= (due.get(a.sourceId) ?? 0)) {
      await ingest(a, store);
      due.set(
        a.sourceId,
        Date.now() +
          Math.max(a.health.cadence, Number(process.env.POLL_SECONDS) || 300) *
            1000,
      );
    }
  }
  try {
    await derive(store);
    await store.retain(Number(process.env.RETENTION_DAYS ?? 30));
  } catch {
    log("derive.failure", {
      error: "Calculation or database operation failed",
    });
  }
  if (!stopping) timer = setTimeout(runTick, 30000);
}
function runTick() {
  running = tick().catch(() =>
    log("worker.failure", { error: "Ingestion cycle failed" }),
  );
}
runTick();
for (const s of ["SIGINT", "SIGTERM"])
  process.on(s, async () => {
    if (stopping) return;
    stopping = true;
    clearTimeout(timer);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await running;
    await store.db.close();
  });
