import { z } from "zod";
import {
  ObservationSchema,
  qualityAt,
  type Observation,
  type Health,
} from "../../domain/src/index";
export interface DataAdapter<Raw = unknown, Normalized = Observation> {
  sourceId: string;
  fetch(): Promise<Raw>;
  normalize(raw: Raw): Normalized[];
  validate(data: Normalized[]): { valid: boolean; errors: string[] };
  getHealth(): Promise<Health>;
}
export async function fetchJson(
  url: string,
  headers: Record<string, string> = {},
  attempt = 0,
): Promise<unknown> {
  try {
    const res = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
      if ((res.status === 429 || res.status >= 500) && attempt < 2) {
        const retry = Math.min(
          30,
          Number(res.headers.get("retry-after")) || 2 ** (attempt + 1),
        );
        await new Promise((r) => setTimeout(r, retry * 1000));
        return fetchJson(url, headers, attempt + 1);
      }
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("HTTP")) throw e;
    if (attempt < 2) {
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      return fetchJson(url, headers, attempt + 1);
    }
    throw new Error("Network request failed or timed out");
  }
}
export abstract class Adapter implements DataAdapter {
  abstract sourceId: string;
  abstract fetch(): Promise<unknown>;
  abstract normalize(raw: unknown): Observation[];
  health: Health = {
    sourceId: "",
    status: "ERROR",
    lastSuccess: null,
    sourceTimestamp: null,
    ingestedAt: null,
    latency: null,
    error: "Not fetched",
    accepted: 0,
    rejected: 0,
    cadence: 300,
  };
  validate(data: Observation[]) {
    const errors = data.flatMap((o, i) =>
      ObservationSchema.safeParse(o).success
        ? []
        : [`Invalid observation ${i}`],
    );
    return { valid: errors.length === 0, errors };
  }
  async getHealth() {
    return { ...this.health, sourceId: this.sourceId };
  }
}
export function observation(
  sourceId: string,
  metric: string,
  value: number,
  timestamp: string,
  units: string,
  metadata: Record<string, unknown> = {},
  location = "MISO",
): Observation {
  const o = ObservationSchema.parse({
    sourceId,
    sourceName: sourceId === "nws" ? "NOAA / NWS" : sourceId.toUpperCase(),
    sourceTimestamp: timestamp,
    ingestedAt: new Date().toISOString(),
    regionId: "MISO",
    metric,
    value,
    units,
    quality: "LIVE",
    metadata,
    location,
  });
  return { ...o, quality: qualityAt(o) };
}
const numeric = z
  .union([z.number(), z.string().regex(/^-?\d+(\.\d+)?$/)])
  .transform(Number)
  .pipe(z.number().finite());
const eiaRow = z.object({
  period: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}$/),
  respondent: z.literal("MISO"),
  type: z.string().optional(),
  fueltype: z.string().optional(),
  value: numeric,
  "value-units": z.string(),
});
export class EiaAdapter extends Adapter {
  sourceId = "eia";
  constructor(private key: string | undefined) {
    super();
    this.health.cadence = 3600;
  }
  async fetch() {
    if (!this.key) throw new Error("EIA_API_KEY is not configured");
    const results = [];
    for (const route of ["region-data", "fuel-type-data"]) {
      const u = new URL(
        `https://api.eia.gov/v2/electricity/rto/${route}/data/`,
      );
      Object.entries({
        api_key: this.key,
        frequency: "hourly",
        "data[0]": "value",
        "facets[respondent][]": "MISO",
        "sort[0][column]": "period",
        "sort[0][direction]": "desc",
        length: "5000",
        start: new Date(Date.now() - 4 * 86400000).toISOString().slice(0, 13),
      }).forEach(([k, v]) => u.searchParams.set(k, v));
      results.push(await fetchJson(u.toString()));
    }
    return results;
  }
  normalize(raw: unknown) {
    const pages = z
      .array(z.object({ response: z.object({ data: z.array(z.unknown()) }) }))
      .parse(raw);
    return pages.flatMap((p) =>
      p.response.data.flatMap((row) => {
        const r = eiaRow.parse(row);
        if (r["value-units"] !== "megawatthours")
          throw new Error("Unexpected EIA unit");
        const metric =
          r.type === "D"
            ? "load.actual"
            : r.type === "DF"
              ? "load.forecast"
              : r.fueltype
                ? `generation.${({ NG: "gas", COL: "coal", NUC: "nuclear", WND: "wind", SUN: "solar", WAT: "hydro", OTH: "other", OIL: "oil" } as Record<string, string>)[r.fueltype] ?? r.fueltype.toLowerCase()}`
                : null;
        return metric
          ? [
              observation("eia", metric, r.value, r.period + ":00:00Z", "MW", {
                originalUnits: r["value-units"],
                conversion: "Hourly MWh / 1h = average MW",
                intervalMinutes: 60,
                reference: "https://www.eia.gov/electricity/gridmonitor/",
              }),
            ]
          : [];
      }),
    );
  }
}
export function misoEstDate(ref: string) {
  const m = /^(\d{2})-([A-Za-z]{3})-(\d{4})/.exec(ref);
  if (!m) throw new Error("Invalid MISO date");
  const month =
    [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ].indexOf(m[2]) + 1;
  if (!month) throw new Error("Invalid MISO month");
  return `${m[3]}-${String(month).padStart(2, "0")}-${m[1]}`;
}
export class MisoAdapter extends Adapter {
  sourceId = "miso";
  async fetch() {
    return {
      load: await fetchJson(
        "https://public-api.misoenergy.org/api/RealTimeTotalLoad",
      ),
      fuel: await fetchJson(
        "https://public-api.misoenergy.org/api/FuelMix/Today",
      ),
    };
  }
  normalize(raw: unknown) {
    const r = z
      .object({
        load: z.object({
          LoadInfo: z.object({
            RefId: z.string(),
            FiveMinTotalLoad: z.array(
              z.object({
                Load: z.object({ Time: z.string(), Value: numeric }),
              }),
            ),
          }),
        }),
        fuel: z.object({
          RefId: z.string(),
          Fuel: z.object({
            Type: z.array(
              z.object({
                CATEGORY: z.string(),
                ACT: numeric,
                INTERVALEST: z.string().optional(),
              }),
            ),
          }),
        }),
      })
      .parse(raw);
    const day = misoEstDate(r.load.LoadInfo.RefId);
    const now = Date.now();
    const out = r.load.LoadInfo.FiveMinTotalLoad.flatMap(({ Load: l }) => {
      if (!/^\d{2}:\d{2}$/.test(l.Time)) throw new Error("Invalid load time");
      const ts = new Date(`${day}T${l.Time}:00-05:00`).toISOString();
      return Date.parse(ts) <= now && l.Value > 0
        ? [
            observation("miso", "load.actual", l.Value, ts, "MW", {
              intervalMinutes: 5,
              reference:
                "https://public-api.misoenergy.org/api/RealTimeTotalLoad",
            }),
          ]
        : [];
    });
    const clock = /Interval (\d{2}:\d{2}) EST/.exec(r.fuel.RefId);
    if (!clock) throw new Error("Unrecognized MISO interval");
    const ts = new Date(
      `${misoEstDate(r.fuel.RefId)}T${clock[1]}:00-05:00`,
    ).toISOString();
    for (const f of r.fuel.Fuel.Type) {
      let timestamp = ts;
      if (f.INTERVALEST) {
        const m =
          /^(\d{4}-\d{2}-\d{2}) (\d{1,2}):(\d{2}):(\d{2}) (AM|PM)$/.exec(
            f.INTERVALEST,
          );
        if (!m || Number(m[2]) < 1 || Number(m[2]) > 12)
          throw new Error("Invalid MISO fuel timestamp");
        const hour = (Number(m[2]) % 12) + (m[5] === "PM" ? 12 : 0);
        timestamp = new Date(
          `${m[1]}T${String(hour).padStart(2, "0")}:${m[3]}:${m[4]}-05:00`,
        ).toISOString();
      }
      if (Date.parse(timestamp) > now) continue;
      const name =
        (
          { "Natural Gas": "gas", "Battery Storage": "storage" } as Record<
            string,
            string
          >
        )[f.CATEGORY] ?? f.CATEGORY.toLowerCase();
      out.push(
        observation(
          "miso",
          name === "imports" ? "flow.imports" : `generation.${name}`,
          f.ACT,
          timestamp,
          "MW",
          {
            intervalMinutes: 5,
            reference: "https://public-api.misoenergy.org/api/FuelMix/Today",
          },
        ),
      );
    }
    return out;
  }
}
export class NwsAdapter extends Adapter {
  sourceId = "nws";
  constructor(private userAgent: string) {
    super();
    this.health.cadence = 900;
  }
  async fetch() {
    const h = { "User-Agent": this.userAgent };
    const point = z
      .object({ properties: z.object({ forecastHourly: z.string().url() }) })
      .parse(
        await fetchJson("https://api.weather.gov/points/39.8441,-89.6779", h),
      );
    if (!point.properties.forecastHourly.startsWith("https://api.weather.gov/"))
      throw new Error("Unexpected forecast host");
    return {
      observation: await fetchJson(
        "https://api.weather.gov/stations/KSPI/observations/latest",
        h,
      ),
      forecast: await fetchJson(point.properties.forecastHourly, h),
      alerts: await fetchJson(
        "https://api.weather.gov/alerts/active?area=IL",
        h,
      ),
    };
  }
  normalize(raw: unknown) {
    const r = z
      .object({
        observation: z.object({
          properties: z.object({
            timestamp: z.iso.datetime({ offset: true }),
            temperature: z.object({
              value: z.number().nullable(),
              unitCode: z.literal("wmoUnit:degC"),
            }),
            windSpeed: z.object({
              value: z.number().nullable(),
              unitCode: z.string(),
            }),
          }),
        }),
        forecast: z.object({
          properties: z.object({
            generatedAt: z.string(),
            periods: z.array(
              z.object({
                startTime: z.string(),
                temperature: z.number(),
                temperatureUnit: z.enum(["F", "C"]),
              }),
            ),
          }),
        }),
        alerts: z.object({
          features: z.array(
            z.object({
              properties: z.object({
                id: z.string(),
                event: z.string(),
                severity: z.string(),
                sent: z.string(),
                expires: z.string().nullable(),
                areaDesc: z.string(),
              }),
            }),
          ),
        }),
      })
      .parse(raw);
    const p = r.observation.properties;
    const ts = new Date(p.timestamp).toISOString();
    const out: Observation[] = [];
    if (p.temperature.value !== null)
      out.push(
        observation(
          "nws",
          "weather.temperature",
          p.temperature.value,
          ts,
          "°C",
          {},
          "Springfield IL / KSPI",
        ),
      );
    const f = r.forecast.properties.periods.find(
      (p) => Date.parse(p.startTime) >= Date.now(),
    );
    if (f)
      out.push(
        observation(
          "nws",
          "weather.forecast",
          f.temperatureUnit === "F"
            ? ((f.temperature - 32) * 5) / 9
            : f.temperature,
          new Date(r.forecast.properties.generatedAt).toISOString(),
          "°C",
          { validTime: f.startTime },
          "Springfield IL / forecast grid",
        ),
      );
    const alerts = r.alerts.features
      .map((f) => f.properties)
      .filter((p) => !p.expires || Date.parse(p.expires) > Date.now());
    out.push(
      observation(
        "nws",
        "weather.alerts",
        alerts.length,
        new Date().toISOString(),
        "count",
        {
          alerts,
          coverage: "Illinois only",
          timestampMeaning: "Active-alert query time",
        },
        "Illinois",
      ),
    );
    if (p.windSpeed.value !== null && p.windSpeed.unitCode === "wmoUnit:km_h-1")
      out.push(
        observation(
          "nws",
          "weather.wind",
          p.windSpeed.value,
          ts,
          "km/h",
          {},
          "Springfield IL / KSPI",
        ),
      );
    return out;
  }
}
