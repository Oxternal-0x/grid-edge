import { describe, it, expect } from "vitest";
import {
  loadSurprise,
  rateOfChange,
  statistics,
  normalize,
  compute,
  weatherStress,
} from "../packages/signals/src/index";
import { qualityAt, type Signal } from "../packages/domain/src/index";
import {
  observation,
  misoEstDate,
  EiaAdapter,
  MisoAdapter,
  NwsAdapter,
} from "../packages/adapters/src/index";
import { detect } from "../packages/event-engine/src/index";
const now = Date.parse("2026-09-07T20:00:00Z");
const row = (metric: string, value: number, minutes = 0, source = "miso") =>
  observation(
    source,
    metric,
    value,
    new Date(now - minutes * 60000).toISOString(),
    "MW",
  );
describe("deterministic signals", () => {
  it("load surprise uses actual minus forecast and handles zero", () => {
    expect(loadSurprise(77100, 74200).mw).toBe(2900);
    expect(loadSurprise(77100, 74200).percent).toBeCloseTo(3.908);
    expect(loadSurprise(1, 0).percent).toBeNull();
  });
  it("rate respects exact observation intervals", () => {
    expect(
      rateOfChange([row("load.actual", 100, 60), row("load.actual", 110)], 60)
        ?.delta,
    ).toBe(10);
    expect(
      rateOfChange([row("load.actual", 100, 60), row("load.actual", 110)], 10),
    ).toBeNull();
  });
  it("z score requires sufficient nonconstant history", () => {
    expect(statistics([1, 2, 3]).z).toBeNull();
    expect(statistics(Array(24).fill(2)).z).toBeNull();
    expect(statistics(Array.from({ length: 24 }, (_, i) => i)).z).toBeCloseTo(
      1.6613,
      3,
    );
  });
  it("normalization clips extremes", () => {
    expect(normalize(-1, 10)).toBe(0);
    expect(normalize(20, 10)).toBe(100);
    expect(normalize(5, 10)).toBe(50);
  });
  it("composite contributions sum, stale and demo are excluded", () => {
    const result = compute(
      [row("load.actual", 110), row("load.actual", 100, 60)],
      now,
    );
    expect(result.signal.score).toBeCloseTo(100);
    expect(
      result.signal.components.reduce((s, c) => s + c.contribution, 0),
    ).toBeCloseTo(result.signal.score!);
    expect(
      compute([row("load.actual", 110, 300)], now).signal.score,
    ).toBeNull();
    expect(
      compute([{ ...row("load.actual", 110), quality: "DEMO" }], now).signal
        .score,
    ).toBeNull();
  });
  it("never pairs EIA forecast with five-minute MISO actual", () => {
    expect(
      compute(
        [row("load.actual", 110), row("load.forecast", 100, 0, "eia")],
        now,
      ).surprise,
    ).toBeNull();
    expect(
      compute(
        [
          row("load.actual", 110, 0, "eia"),
          row("load.forecast", 100, 0, "eia"),
        ],
        now,
      ).surprise?.mw,
    ).toBe(10);
  });
  it("ordinary weather has no stress", () => {
    expect(weatherStress([row("weather.temperature", 22)]).score).toBe(0);
  });
  it("timestamp age and EST calendar preserve UTC", () => {
    expect(misoEstDate("07-Sep-2026 - Interval 15:45 EST")).toBe("2026-09-07");
    expect(new Date("2026-09-07T15:45:00-05:00").toISOString()).toBe(
      "2026-09-07T20:45:00.000Z",
    );
    expect(qualityAt(row("load.actual", 1, 121), now)).toBe("STALE");
  });
});
const signal = (score: number, t = 0): Signal => ({
  score,
  timestamp: new Date(now + t * 60000).toISOString(),
  confidence: 0.7,
  provisional: true,
  components: ["Load Surprise", "Weather Stress"].map((name) => ({
    name,
    raw: score,
    normalized: score,
    weight: 0.5,
    contribution: score / 2,
    reason: "Test fixture",
  })),
});
describe("event lifecycle", () => {
  it("watches activates resolves and deduplicates", () => {
    expect(detect(signal(39), null)).toBeNull();
    const watching = detect(signal(40), null)!;
    expect(watching.status).toBe("WATCHING");
    expect(detect(signal(40), watching)?.timeline).toHaveLength(1);
    const active = detect(signal(60, 1), watching)!;
    expect(active.id).toBe(watching.id);
    expect(active.status).toBe("ACTIVE");
    expect(detect(signal(20, 2), active)?.status).toBe("RESOLVED");
  });
  it("low confidence cannot open events", () =>
    expect(detect({ ...signal(90), confidence: 0.2 }, null)).toBeNull());
});
describe("adapters", () => {
  it("EIA validates units and normalizes numeric strings", () => {
    const a = new EiaAdapter(undefined);
    const raw = [
      {
        response: {
          data: [
            {
              period: "2026-09-07T19",
              respondent: "MISO",
              type: "D",
              value: "75000",
              "value-units": "megawatthours",
            },
          ],
        },
      },
    ];
    expect(a.normalize(raw)[0].value).toBe(75000);
    expect(() =>
      a.normalize([
        { response: { data: [{ ...raw[0].response.data[0], value: null }] } },
      ]),
    ).toThrow();
  });
  it("MISO parses real payload shape and excludes imports from generation", () => {
    const a = new MisoAdapter();
    const rows = a.normalize({
      load: {
        LoadInfo: {
          RefId: "07-Sep-2026 - Interval 15:45 EST",
          FiveMinTotalLoad: [{ Load: { Time: "01:00", Value: "70000" } }],
        },
      },
      fuel: {
        RefId: "07-Sep-2026 - Interval 15:45 EST",
        Fuel: {
          Type: [
            { CATEGORY: "Natural Gas", ACT: "25000" },
            { CATEGORY: "Imports", ACT: "1000" },
          ],
        },
      },
    });
    expect(rows.map((o) => o.metric)).toEqual([
      "load.actual",
      "generation.gas",
      "flow.imports",
    ]);
  });
  it("NWS rejects malformed schema", () =>
    expect(() => new NwsAdapter("test").normalize({})).toThrow());
});

it("intraday MISO fuel observations retain individual EST timestamps", () => {
  const a = new MisoAdapter();
  const rows = a.normalize({
    load: {
      LoadInfo: {
        RefId: "07-Sep-2026 - Interval 15:45 EST",
        FiveMinTotalLoad: [],
      },
    },
    fuel: {
      RefId: "07-Sep-2026 - Interval 15:45 EST",
      Fuel: {
        Type: [
          {
            CATEGORY: "Wind",
            ACT: "100",
            INTERVALEST: "2026-09-07 12:00:00 AM",
          },
          {
            CATEGORY: "Wind",
            ACT: "200",
            INTERVALEST: "2026-09-07 12:00:00 PM",
          },
        ],
      },
    },
  });
  expect(rows.map((o) => o.sourceTimestamp)).toEqual([
    "2026-09-07T05:00:00.000Z",
    "2026-09-07T17:00:00.000Z",
  ]);
});
it("4-hour changes use historical reference data without treating it as current", () => {
  const result = compute(
    [row("load.actual", 120), row("load.actual", 100, 240)],
    now,
  );
  expect(result.rates.find((r) => r.minutes === 240)?.delta).toBe(20);
  expect(qualityAt(row("load.actual", 100, 240), now)).toBe("STALE");
});
it("future observations are rejected from current signals", () => {
  expect(qualityAt(row("load.actual", 100, -60), now)).toBe("ERROR");
  expect(compute([row("load.actual", 100, -60)], now).actual).toBeUndefined();
});
