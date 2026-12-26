import { z } from "zod";
export const Quality = z.enum(["LIVE", "DELAYED", "STALE", "ERROR", "DEMO"]);
export type Quality = z.infer<typeof Quality>;
export const ObservationSchema = z.object({
  sourceId: z.string(),
  sourceName: z.string(),
  sourceTimestamp: z.iso.datetime(),
  ingestedAt: z.iso.datetime(),
  regionId: z.string(),
  metric: z.string(),
  value: z.number().finite(),
  units: z.string(),
  quality: Quality,
  location: z.string().default("MISO"),
  metadata: z.record(z.string(), z.unknown()).default({}),
});
export type Observation = z.infer<typeof ObservationSchema>;
export type LoadObservation = Observation & {
  metric: "load.actual" | "load.forecast";
};
export type GenerationObservation = Observation;
export type GenerationMixObservation = Observation;
export type ReserveObservation = Observation;
export type PriceObservation = Observation;
export type PowerFlowObservation = Observation;
export type WeatherObservation = Observation;
export type FireObservation = Observation;
export interface DataSource {
  id: string;
  name: string;
  cadence: number;
  types: string[];
}
export interface Region {
  id: string;
  name: string;
  timezone: string;
}
export interface Health {
  sourceId: string;
  status: Quality;
  lastSuccess: string | null;
  sourceTimestamp: string | null;
  ingestedAt: string | null;
  latency: number | null;
  error: string | null;
  accepted: number;
  rejected: number;
  cadence: number;
}
export interface SignalComponent {
  name: string;
  raw: number;
  normalized: number;
  weight: number;
  contribution: number;
  reason: string;
}
export interface Signal {
  timestamp: string;
  score: number | null;
  components: SignalComponent[];
  confidence: number;
  provisional: true;
}
export interface EventEvidence {
  kind: "OBSERVED FACT" | "CALCULATED SIGNAL" | "INTERPRETATION" | "HYPOTHESIS";
  text: string;
}
export interface GridEvent {
  id: string;
  title: string;
  regionId: string;
  startTime: string;
  endTime: string | null;
  status: "WATCHING" | "ACTIVE" | "RESOLVED";
  severity: string;
  confidence: number;
  eventType: string;
  evidence: EventEvidence[];
  signal: Signal;
  timeline: { timestamp: string; text: string }[];
}
export interface EconomicAsset {
  id: string;
  name: string;
  longitude: number;
  latitude: number;
  regionId: string;
  operationalImpact: "unconfirmed" | "verified";
}
export interface MarketPrice {
  instrument: string;
  timestamp: string;
  value: number;
  currency: string;
  sourceId: string;
}
export interface MarketDivergence {
  eventId: string;
  instrument: string;
  windowMinutes: number;
  magnitude: number;
}
export interface GasBurnPressureInputs {
  gasChange: Observation;
  renewableShortfall: Observation;
  loadSurprise: Observation;
  nuclearLoss: Observation;
  weatherStress: Observation;
}
export const region: Region = {
  id: "MISO",
  name: "Midcontinent ISO",
  timezone: "America/Chicago",
};
export function qualityAt(o: Observation, now = Date.now()): Quality {
  if (o.quality === "DEMO" || o.quality === "ERROR") return o.quality;
  const age = (now - Date.parse(o.sourceTimestamp)) / 60000;
  if (age < -5) return "ERROR";
  const delayed = o.sourceId === "eia" ? 120 : 20;
  const stale = o.sourceId === "eia" ? 240 : 120;
  return age > stale ? "STALE" : age > delayed ? "DELAYED" : "LIVE";
}
