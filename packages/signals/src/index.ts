import {
  qualityAt,
  type Observation,
  type Signal,
  type SignalComponent,
} from "../../domain/src/index";
export const normalize = (value: number, threshold: number) =>
  Math.max(0, Math.min(100, (value / threshold) * 100));
export function statistics(values: number[]) {
  if (!values.length)
    return { mean: null, std: null, z: null, percentile: null };
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const std = Math.sqrt(
    values.reduce((s, x) => s + (x - mean) ** 2, 0) / values.length,
  );
  const last = values.at(-1)!;
  return {
    mean,
    std,
    z: values.length >= 24 && std > 0 ? (last - mean) / std : null,
    percentile:
      values.length >= 24
        ? (values.filter((x) => x <= last).length / values.length) * 100
        : null,
  };
}
export function loadSurprise(actual: number, forecast: number) {
  return {
    mw: actual - forecast,
    percent: forecast > 0 ? ((actual - forecast) / forecast) * 100 : null,
  };
}
export function rateOfChange(series: Observation[], minutes: number) {
  const rows = [...series].sort(
    (a, b) => Date.parse(a.sourceTimestamp) - Date.parse(b.sourceTimestamp),
  );
  const last = rows.at(-1);
  if (!last) return null;
  const target = Date.parse(last.sourceTimestamp) - minutes * 60000;
  const previous = rows.find(
    (o) => Math.abs(Date.parse(o.sourceTimestamp) - target) <= 30000,
  );
  if (!previous) return null;
  const delta = last.value - previous.value;
  return {
    delta,
    percent:
      previous.value !== 0 ? (delta / Math.abs(previous.value)) * 100 : null,
    slope: delta / minutes,
  };
}
export function rateFeatures(series: Observation[], minutes: number) {
  const current = rateOfChange(series, minutes);
  const cutoff = series.at(-1)
    ? Date.parse(series.at(-1)!.sourceTimestamp) - minutes * 60000
    : 0;
  const prior = rateOfChange(
    series.filter((o) => Date.parse(o.sourceTimestamp) <= cutoff),
    minutes,
  );
  return {
    ...current,
    acceleration:
      current && prior ? (current.slope - prior.slope) / minutes : null,
    ...statistics(series.map((o) => o.value)),
  };
}
export function weatherStress(rows: Observation[]) {
  const temp = rows.find((o) => o.metric === "weather.temperature");
  const wind = rows.find((o) => o.metric === "weather.wind");
  const alert = rows.find((o) => o.metric === "weather.alerts");
  const alerts = (alert?.metadata.alerts ?? []) as {
    event: string;
    severity: string;
  }[];
  const important = alerts.filter((a) =>
    /heat|cold|freeze|wind|thunderstorm|tornado|ice|flood|winter|blizzard/i.test(
      a.event,
    ),
  );
  const alertScore = Math.max(
    0,
    ...important.map((a) =>
      a.severity === "Extreme"
        ? 100
        : a.severity === "Severe"
          ? 75
          : a.severity === "Moderate"
            ? 40
            : 0,
    ),
  );
  const thermal = temp
    ? Math.max(normalize(temp.value - 32, 10), normalize(-10 - temp.value, 15))
    : 0;
  return {
    score: Math.max(
      thermal,
      wind ? normalize(wind.value - 50, 50) : 0,
      alertScore,
    ),
    reason: `Illinois coverage: ${important.length} grid-relevant alerts; thermal stress above 32°C / below −10°C; wind above 50 km/h. Not a MISO-wide estimate.`,
  };
}
export function compute(rows: Observation[], now = Date.now()) {
  const sorted = [...rows]
    .filter((o) => Date.parse(o.sourceTimestamp) <= now)
    .sort(
      (a, b) => Date.parse(b.sourceTimestamp) - Date.parse(a.sourceTimestamp),
    );
  const history = sorted.filter(
    (o) => o.quality !== "DEMO" && o.quality !== "ERROR",
  );
  const usable = sorted.filter((o) =>
    ["LIVE", "DELAYED"].includes(qualityAt(o, now)),
  );
  const latest = (metric: string) => usable.find((o) => o.metric === metric);
  const actual = latest("load.actual");
  const components: SignalComponent[] = [];
  const add = (
    name: string,
    raw: number,
    normalized: number,
    weight: number,
    reason: string,
  ) =>
    components.push({ name, raw, normalized, weight, contribution: 0, reason });
  const pairs = history
    .filter((o) => o.sourceId === "eia" && o.metric === "load.actual")
    .flatMap((a) => {
      const f = history.find(
        (f) =>
          f.sourceId === a.sourceId &&
          f.metric === "load.forecast" &&
          f.sourceTimestamp === a.sourceTimestamp,
      );
      return f
        ? [
            {
              ...loadSurprise(a.value, f.value),
              timestamp: a.sourceTimestamp,
              actual: a.value,
              forecast: f.value,
            },
          ]
        : [];
    });
  const surprise =
    pairs[0] && now - Date.parse(pairs[0].timestamp) <= 4 * 3600000
      ? pairs[0]
      : null;
  if (surprise?.percent !== null && surprise)
    add(
      "Load Surprise",
      surprise.percent,
      normalize(Math.max(0, surprise.percent), 8),
      0.35,
      "Positive hourly actual minus same-hour EIA forecast; 8% maps to 100.",
    );
  const roc = actual
    ? rateOfChange(
        history.filter(
          (o) => o.metric === "load.actual" && o.sourceId === actual.sourceId,
        ),
        60,
      )
    : null;
  if (roc?.percent !== null && roc)
    add(
      "Rate of Change",
      roc.percent,
      normalize(Math.max(0, roc.percent), 10),
      0.2,
      "Positive 60-minute load change; 10% maps to 100.",
    );
  const generationSource = usable.find((o) =>
    o.metric.startsWith("generation."),
  )?.sourceId;
  const generationTime = usable.find(
    (o) =>
      o.sourceId === generationSource && o.metric.startsWith("generation."),
  )?.sourceTimestamp;
  const generation = usable.filter(
    (o) =>
      o.sourceId === generationSource &&
      o.sourceTimestamp === generationTime &&
      o.metric.startsWith("generation."),
  );
  const total = generation.reduce((s, o) => s + Math.max(0, o.value), 0);
  const mix = generation.map((o) => ({
    ...o,
    share: total > 0 ? (Math.max(0, o.value) / total) * 100 : null,
    changes: [10, 30, 60].map((m) => ({
      minutes: m,
      ...rateOfChange(
        history.filter(
          (r) => r.sourceId === o.sourceId && r.metric === o.metric,
        ),
        m,
      ),
    })),
  }));
  const changes = mix.map(
    (o) => o.changes.find((c) => c.minutes === 60)?.delta,
  );
  if (total > 0 && changes.length && changes.every((c) => c !== undefined)) {
    const shift = (changes.reduce((s, c) => s + Math.abs(c!), 0) / total) * 100;
    add(
      "Generation Shift",
      shift,
      normalize(shift, 20),
      0.25,
      "Sum of absolute fuel changes / current generation over 60m; 20% maps to 100. Association only.",
    );
  }
  const weather = [
    "weather.temperature",
    "weather.wind",
    "weather.alerts",
    "weather.forecast",
  ].flatMap((m) => (latest(m) ? [latest(m)!] : []));
  if (weather.length) {
    const ws = weatherStress(weather);
    add("Weather Stress", ws.score, ws.score, 0.2, ws.reason);
  }
  const weight = components.reduce((s, c) => s + c.weight, 0);
  for (const c of components)
    c.contribution = (c.normalized * c.weight) / weight;
  const timestamps = [
    actual?.sourceTimestamp,
    generationTime,
    ...weather.map((o) => o.sourceTimestamp),
  ].filter((x): x is string => !!x);
  const signal: Signal = {
    timestamp: timestamps.sort().at(-1) ?? new Date(now).toISOString(),
    score: components.length
      ? components.reduce((s, c) => s + c.contribution, 0)
      : null,
    components,
    confidence:
      Math.min(0.8, weight * 0.8) *
      ([actual, ...generation, ...weather].some(
        (o) => o && qualityAt(o, now) === "DELAYED",
      )
        ? 0.9
        : 1),
    provisional: true,
  };
  return {
    signal,
    actual,
    surprise,
    surpriseRollingChange: pairs.length > 1 ? pairs[0].mw - pairs[1].mw : null,
    surpriseHistory: statistics(pairs.map((p) => p.mw).reverse()),
    mix,
    weather,
    rates: actual
      ? [10, 30, 60, 240].map((minutes) => ({
          minutes,
          ...rateFeatures(
            history
              .filter(
                (o) =>
                  o.metric === "load.actual" && o.sourceId === actual.sourceId,
              )
              .reverse(),
            minutes,
          ),
        }))
      : [],
    history: sorted
      .filter(
        (o) => o.metric === "load.actual" && o.sourceId === actual?.sourceId,
      )
      .slice(0, 288)
      .reverse(),
  };
}
