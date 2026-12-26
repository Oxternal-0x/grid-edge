import { randomUUID } from "node:crypto";
import type { GridEvent, Signal } from "../../domain/src/index";
export function detect(
  signal: Signal,
  previous: GridEvent | null,
): GridEvent | null {
  const score = signal.score;
  if (score === null || signal.components.length < 2 || signal.confidence < 0.4)
    return previous;
  if (previous?.timeline.at(-1)?.timestamp === signal.timestamp)
    return previous;
  const status = score >= 60 ? "ACTIVE" : score >= 40 ? "WATCHING" : "RESOLVED";
  if (!previous && status === "RESOLVED") return null;
  if (previous?.status === "RESOLVED" && status === "RESOLVED") return previous;
  const base = previous && previous.status !== "RESOLVED" ? previous : null;
  const evidence: GridEvent["evidence"] = [
    ...signal.components.map((c) => ({
      kind: "CALCULATED SIGNAL" as const,
      text: `${c.name}: ${c.raw.toFixed(2)}; normalized ${c.normalized.toFixed(1)}. ${c.reason}`,
    })),
    {
      kind: "INTERPRETATION",
      text: "Available indicators crossed provisional research thresholds; this is not an outage or reliability declaration.",
    },
    {
      kind: "HYPOTHESIS",
      text: "If elevated load persists, reliance on dispatchable generation may increase; operational cause unverified.",
    },
  ];
  return {
    id: base?.id ?? randomUUID(),
    title: "MISO Grid Stress Event",
    regionId: "MISO",
    startTime: base?.startTime ?? signal.timestamp,
    endTime: status === "RESOLVED" ? signal.timestamp : null,
    status,
    severity: score >= 80 ? "HIGH" : score >= 60 ? "MODERATE" : "LOW",
    confidence: signal.confidence,
    eventType: "GRID_STRESS",
    evidence,
    signal,
    timeline: [
      ...(base?.timeline ?? []),
      {
        timestamp: signal.timestamp,
        text: `${status}: Grid Stress ${score.toFixed(1)}`,
      },
    ],
  };
}
