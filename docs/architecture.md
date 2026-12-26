# Architecture

The web app renders only API output. Adapters fetch/normalize/validate independently of the UI. The ingestion service persists observations transactionally, derives signals, and records events. `packages/domain` owns contracts, `signals` deterministic mathematics, `event-engine` lifecycle rules, and `geo` map-layer installation. Reserved shared/config packages remain small until actual shared behavior requires them.

Observations are normalized into one metric table instead of duplicating common fields across subtype tables. Unique source/region/time/metric/location keys make retries idempotent and allow revisions. Signals store immutable calculation context per evaluation timestamp; events retain JSON evidence snapshots plus queryable evidence and timeline tables. A future model-version column is needed before historical multi-model research.

PGlite and server PostgreSQL execute the same SQL migration. PGlite is single-process. Full Supabase is optional. Its PostgreSQL migration, idempotent persistence and anonymous RLS denial have been verified on this host. Server credentials never cross into the browser. RLS denies anonymous access; the trusted server owns database access. The API is loopback-only, read-only, with no ingestion trigger exposed to clients.

Retention removes observations and ordinary signal snapshots older than a configurable window. Significant event snapshots/evidence/timelines are retained. Backups and downsampling are not implemented; local directory copies require stopping the embedded database first.

Future markets and assets have interfaces, not fabricated adapters, prices, or tables without a consumer. PostGIS is deferred until real spatial joins exist. The map layer contract is region-independent. Supabase Realtime is deferred in favor of a 15-second local state refresh.
