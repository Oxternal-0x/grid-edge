import { PGlite } from "@electric-sql/pglite";
import postgres from "postgres";
import { readFile, mkdir } from "node:fs/promises";
import type {
  Observation,
  Health,
  GridEvent,
  Signal,
} from "../../../packages/domain/src/index";
export interface Database {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<unknown>;
  close(): Promise<void>;
}
export async function openDatabase(
  url = process.env.DATABASE_URL,
  memory = false,
): Promise<Database> {
  if (url) {
    const sql = postgres(url, { max: 1 });
    return {
      query: async <T>(q: string, p: unknown[] = []) => ({
        rows: (await sql.unsafe(q, p as never[])) as unknown as T[],
      }),
      exec: async (q) => {
        await sql.unsafe(q);
      },
      close: async () => sql.end(),
    };
  }
  if (!memory) await mkdir(".data", { recursive: true });
  return new PGlite(memory ? undefined : ".data/postgres") as Database;
}
export class Store {
  constructor(public db: Database) {}
  async migrate() {
    await this.db.exec(
      await readFile("supabase/migrations/202609070001_initial.sql", "utf8"),
    );
  }
  async save(rows: Observation[], health: Health) {
    await this.db.exec("BEGIN");
    try {
      await this.db.query(
        "insert into data_sources(id,name,health) values($1,$2,$3) on conflict(id) do update set health=excluded.health",
        [
          health.sourceId,
          health.sourceId.toUpperCase(),
          JSON.stringify(health),
        ],
      );
      for (const o of rows)
        await this.db.query(
          `insert into observations(source_id,region_id,source_timestamp,ingested_at,metric,location,value,units,quality,metadata) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict(source_id,region_id,source_timestamp,metric,location) do update set value=excluded.value,ingested_at=excluded.ingested_at,quality=excluded.quality,metadata=excluded.metadata`,
          [
            o.sourceId,
            o.regionId,
            o.sourceTimestamp,
            o.ingestedAt,
            o.metric,
            o.location,
            o.value,
            o.units,
            o.quality,
            JSON.stringify(o.metadata),
          ],
        );
      await this.db.exec("COMMIT");
    } catch (e) {
      await this.db.exec("ROLLBACK");
      throw e;
    }
  }
  async observations(): Promise<Observation[]> {
    const { rows } = await this.db.query<any>(
      "select o.*,s.name from observations o join data_sources s on s.id=o.source_id where source_timestamp > now() - interval '4 days' order by source_timestamp desc",
    );
    return rows.map((r) => ({
      sourceId: r.source_id,
      sourceName: r.name,
      regionId: r.region_id,
      sourceTimestamp: new Date(r.source_timestamp).toISOString(),
      ingestedAt: new Date(r.ingested_at).toISOString(),
      metric: r.metric,
      location: r.location,
      value: r.value,
      units: r.units,
      quality: r.quality,
      metadata: r.metadata,
    }));
  }
  async health() {
    return (
      await this.db.query<{ health: Health }>(
        "select health from data_sources order by id",
      )
    ).rows.map((r) => r.health);
  }
  async events() {
    return (
      await this.db.query<{ payload: GridEvent }>(
        "select payload from grid_events order by start_time desc limit 100",
      )
    ).rows.map((r) => r.payload);
  }
  async derived(signal: Signal, event: GridEvent | null) {
    await this.db.exec("BEGIN");
    try {
      await this.db.query(
        "insert into signals(region_id,timestamp,payload) values($1,$2,$3) on conflict(region_id,timestamp) do update set payload=excluded.payload",
        ["MISO", signal.timestamp, JSON.stringify(signal)],
      );
      if (event) {
        await this.db.query(
          "insert into grid_events(id,region_id,start_time,status,payload) values($1,$2,$3,$4,$5) on conflict(id) do update set status=excluded.status,payload=excluded.payload",
          [
            event.id,
            event.regionId,
            event.startTime,
            event.status,
            JSON.stringify(event),
          ],
        );
        for (const t of event.timeline)
          await this.db.query(
            "insert into event_timeline values($1,$2,$3) on conflict do nothing",
            [event.id, t.timestamp, t.text],
          );
        for (const [i, e] of event.evidence.entries())
          await this.db.query(
            "insert into event_evidence values($1,$2,$3,$4) on conflict(event_id,ordinal) do update set kind=excluded.kind,text=excluded.text",
            [event.id, i, e.kind, e.text],
          );
      }
      await this.db.exec("COMMIT");
    } catch (e) {
      await this.db.exec("ROLLBACK");
      throw e;
    }
  }
  async retain(days: number) {
    if (!Number.isInteger(days) || days < 4)
      throw new Error("Retention must be >=4 days");
    await this.db.query(
      "delete from observations where source_timestamp < now() - $1 * interval '1 day'",
      [days],
    );
    await this.db.query(
      "delete from signals where timestamp < now() - $1 * interval '1 day'",
      [days],
    );
  }
}
