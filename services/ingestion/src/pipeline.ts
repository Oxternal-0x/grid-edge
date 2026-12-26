import { Adapter } from "../../../packages/adapters/src/index";
import { compute } from "../../../packages/signals/src/index";
import { detect } from "../../../packages/event-engine/src/index";
import { Store } from "./store";
export const log = (event: string, fields: Record<string, unknown> = {}) =>
  console.log(
    JSON.stringify({ timestamp: new Date().toISOString(), event, ...fields }),
  );
export async function ingest(adapter: Adapter, store: Store) {
  const start = Date.now();
  log("fetch.start", { source: adapter.sourceId });
  try {
    const raw = await adapter.fetch();
    const rows = adapter.normalize(raw);
    const validation = adapter.validate(rows);
    if (!validation.valid)
      throw new Error("Normalized records rejected by schema");
    if (!rows.length) throw new Error("Feed returned no usable observations");
    adapter.health = {
      ...adapter.health,
      sourceId: adapter.sourceId,
      status: "LIVE",
      lastSuccess: new Date().toISOString(),
      ingestedAt: new Date().toISOString(),
      sourceTimestamp: rows
        .map((o) => o.sourceTimestamp)
        .sort()
        .at(-1)!,
      accepted: rows.length,
      rejected: 0,
      error: null,
      latency: Date.now() - start,
    };
    await store.save(rows, adapter.health);
    log("fetch.success", {
      source: adapter.sourceId,
      received: rows.length,
      accepted: rows.length,
      latency: Date.now() - start,
    });
  } catch (e) {
    const message =
      e instanceof Error &&
      /^(HTTP \d+|EIA_API_KEY is not configured|Network request failed or timed out|Feed returned no usable observations)$/.test(
        e.message,
      )
        ? e.message
        : "Fetch, normalization, validation or persistence failed";
    adapter.health = {
      ...adapter.health,
      sourceId: adapter.sourceId,
      status: "ERROR",
      error: message,
      accepted: 0,
      rejected: 1,
      latency: Date.now() - start,
    };
    await store.save([], adapter.health);
    log("fetch.failure", { source: adapter.sourceId, error: message });
  }
}
export async function derive(store: Store) {
  const data = compute(await store.observations());
  const previous = (await store.events())[0] ?? null;
  const event = detect(data.signal, previous);
  if (event && event !== previous) {
    const facts = [data.actual, ...data.mix, ...data.weather].filter(
      (o) => o !== undefined,
    );
    event.evidence.unshift(
      ...facts.map((o) => ({
        kind: "OBSERVED FACT" as const,
        text: `${o.sourceName}: ${o.metric} = ${o.value} ${o.units}, observed ${o.sourceTimestamp}; ${o.location}.`,
      })),
    );
  }
  await store.derived(data.signal, event);
  if (event && event.timeline.length !== previous?.timeline.length)
    log("event.transition", { id: event.id, status: event.status });
  return data;
}
