import { it, expect } from "vitest";
import { Store, openDatabase } from "../services/ingestion/src/store";
import { Adapter, observation } from "../packages/adapters/src/index";
import { ingest } from "../services/ingestion/src/pipeline";
import { detect } from "../packages/event-engine/src/index";
it("migrations, observation upsert, failure health, event timelines persist", async () => {
  const db = await openDatabase(undefined, true);
  const store = new Store(db);
  try {
    await store.migrate();
    await store.migrate();
    class Fixture extends Adapter {
      sourceId = "test";
      async fetch() {
        return [];
      }
      normalize() {
        return [
          observation(
            "test",
            "load.actual",
            100,
            new Date().toISOString(),
            "MW",
          ),
        ];
      }
    }
    const a = new Fixture();
    const rows = a.normalize();
    await store.save(rows, { ...a.health, sourceId: "test" });
    await store.save(rows, { ...a.health, sourceId: "test" });
    expect(await store.observations()).toHaveLength(1);
    a.fetch = async () => {
      throw Error("secret api_key=not-for-logs");
    };
    await ingest(a, store);
    expect((await store.health())[0].error).not.toContain("secret");
    expect((await store.health())[0].status).toBe("ERROR");
    expect(await store.observations()).toHaveLength(1);
    const signal = {
      score: 70,
      timestamp: new Date().toISOString(),
      confidence: 0.7,
      provisional: true as const,
      components: [
        {
          name: "Load",
          raw: 7,
          normalized: 70,
          weight: 0.5,
          contribution: 35,
          reason: "Fixture",
        },
        {
          name: "Weather",
          raw: 70,
          normalized: 70,
          weight: 0.5,
          contribution: 35,
          reason: "Fixture",
        },
      ],
    };
    const event = detect(signal, null);
    await store.derived(signal, event);
    await store.derived(signal, event);
    expect(await store.events()).toHaveLength(1);
    expect((await db.query("select * from event_timeline")).rows).toHaveLength(
      1,
    );
    expect(
      (await db.query("select * from event_evidence")).rows.length,
    ).toBeGreaterThan(1);
  } finally {
    await db.close();
  }
});
