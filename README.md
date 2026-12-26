# Grid Edge

Local-first U.S. electricity-grid telemetry, deterministic stress scoring, and event-timeline intelligence focused on the **Midcontinent ISO (MISO)** footprint.

Grid Edge ingests live public grid and weather feeds (**MISO**, **EIA Open Data v2**, **NOAA/NWS**), validates every batch strictly with **Zod 4**, persists normalized observations transactionally to embedded **PGlite** (zero-config local default) or server **PostgreSQL / Supabase** with Row-Level Security enabled on every table, computes explainable deterministic stress signals, tracks event lifecycles with categorized evidence, and renders a loopback-only **React 19 + TanStack Router + MapLibre GL** dashboard.

---

## Architecture

```mermaid
flowchart LR
    subgraph Feeds["Public Telemetry Feeds"]
        MISO["MISO Public API\n(5m load & fuel mix)"]
        EIA["EIA Open Data v2\n(hourly load, forecast, fuel)"]
        NWS["NOAA / NWS API\n(KSPI weather & IL alerts)"]
    end

    subgraph Ingest["Ingestion & Validation (services/ingestion + packages/adapters)"]
        FETCH["fetchJson\n(20s timeout, bounded 429/5xx retry)"]
        ZOD["Zod 4 Normalization & Validation\n(ObservationSchema + freshness qualityAt)"]
    end

    subgraph Storage["Transactional Storage (supabase/migrations/202609070001_initial.sql)"]
        DB["PostgreSQL / Embedded PGlite\n(7 tables, RLS enabled, anon denied)"]
    end

    subgraph Engine["Deterministic Analytics (packages/signals + packages/event-engine)"]
        SIG["Grid Stress Scoring v0\n(Load Surprise, Gen Shift, Weather, RoC)"]
        EVT["Event Lifecycle Detector\n(WATCHING / ACTIVE / RESOLVED + evidence)"]
    end

    subgraph UI["Loopback Web App (apps/web)"]
        API["Express 5 Read-Only API\n(127.0.0.1:8787 /api/state)"]
        WEB["React 19 + TanStack Router\n+ MapLibre GL Dashboard"]
    end

    MISO --> FETCH
    EIA --> FETCH
    NWS --> FETCH
    FETCH --> ZOD
    ZOD -->|"Transactional upsert\n(idempotent natural key)"| DB
    DB --> SIG
    SIG --> EVT
    EVT -->|"Signals, events,\ntimeline & evidence"| DB
    DB --> API
    API -->|"15s poll, no-store"| WEB
```

Key design properties:

- **Strict schema boundary**: Malformed or unit-mismatched source batches fail validation transactionally; raw exceptions and secret-bearing URLs are never written to source-health records or logs.
- **Single-schema local-to-server parity**: Embedded PGlite (`.data/postgres`) and PostgreSQL/Supabase execute the exact same migration (`supabase/migrations/202609070001_initial.sql`).
- **Server-owned database access**: RLS is enabled on all 7 tables (`data_sources`, `regions`, `observations`, `signals`, `grid_events`, `event_timeline`, `event_evidence`) with no anonymous policies. No database credentials or API keys reach the browser, and the Express API binds strictly to `127.0.0.1` as read-only (`GET /api/state`).

---

## Quickstart (Local Embedded PGlite Mode)

Prerequisites: **Node.js 20+** and **pnpm** (`packageManager: pnpm@11.8.0`). Optional: Docker + Supabase CLI only if you want server PostgreSQL mode.

### 1. Install and run in one local workflow

```bash
pnpm install
cp .env.example .env
pnpm dev
```

With `DATABASE_URL` left blank in `.env`, Grid Edge automatically initializes embedded **PGlite** at `.data/postgres`, runs `supabase/migrations/202609070001_initial.sql`, starts the loopback API/ingestion worker on `http://127.0.0.1:8787`, and launches the Vite web dashboard on `http://127.0.0.1:5173` (proxying `/api` to `127.0.0.1:8787`).

- **MISO** and **NWS** ingest immediately with no API key required.
- **EIA** requires a free key from [EIA Open Data](https://www.eia.gov/opendata/register.php) in `EIA_API_KEY`. When omitted, EIA explicitly reports `ERROR` health (`EIA_API_KEY is not configured`) while MISO and NWS continue operating normally.

### 2. Optional: Single-shot ingestion or production build

```bash
# Run one ingestion + signal/event derivation cycle and exit
pnpm ingest

# Build static frontend to dist/ and serve API + UI on http://127.0.0.1:8787
pnpm build
pnpm start
```

### 3. Optional: Local Supabase / PostgreSQL Mode

```bash
pnpm db:start
# Set DATABASE_URL in .env to your local Postgres connection string, then apply migrations:
pnpm db:migrate
pnpm dev
```

---

## Scripts (`package.json`)

| Script | Command | Purpose |
| --- | --- | --- |
| `pnpm dev` | `concurrently -k "tsx services/ingestion/src/server.ts" "vite --host 127.0.0.1"` | Run local ingestion/API server (`:8787`) and Vite UI (`:5173`) |
| `pnpm ingest` | `tsx services/ingestion/src/once.ts` | Execute one ingestion and derivation pass |
| `pnpm start` | `tsx services/ingestion/src/server.ts` | Serve `/api/state` and built `dist/` bundle on `127.0.0.1:8787` |
| `pnpm build` | `vite build` | Build production web bundle into `dist/` |
| `pnpm test` | `vitest run` | Run deterministic unit and PGlite persistence test suites |
| `pnpm test:e2e` | `playwright test` | Run Playwright browser E2E tests against `tests/e2e/app.spec.ts` |
| `pnpm typecheck` | `tsc --noEmit` | Run strict TypeScript type-checking across all workspaces |
| `pnpm lint` | `eslint .` | Lint repository with ESLint 9 + `typescript-eslint` |
| `pnpm format` | `prettier --write .` | Format source files with Prettier |
| `pnpm db:start` | `supabase start` | Start optional local Supabase PostgreSQL stack |
| `pnpm db:migrate` | `tsx scripts/migrate.ts` | Apply `supabase/migrations/202609070001_initial.sql` |

### Environment Variables (`.env.example`)

| Variable | Default | Notes |
| --- | --- | --- |
| `EIA_API_KEY` | *(empty)* | Required for EIA hourly demand/forecast/fuel ingestion |
| `NWS_USER_AGENT` | `GridEdge/0.1 (local research)` | Identifying `User-Agent` required by `api.weather.gov` |
| `DATABASE_URL` | *(empty)* | Empty uses embedded PGlite (`.data/postgres`); set Postgres URI for server mode |
| `PORT` | `8787` | Loopback (`127.0.0.1`) API port |
| `POLL_SECONDS` | `300` | Minimum polling interval in seconds (per-adapter cadences: MISO 300s, NWS 900s, EIA 3600s) |
| `RETENTION_DAYS` | `30` | Retention window for `observations` and `signals` (enforced minimum: `4` days; events/timelines/evidence retained) |

---

## Methodological Honesty & Scope Boundaries

Grid Edge is designed for transparent, auditable research—not black-box alerts or financial claims:

1. **Uncalibrated v0 baseline thresholds**: Composite Grid Stress weights (`Load Surprise` 0.35 at 8% full-scale, `Generation Shift` 0.25 at 20% full-scale, `Weather Stress` 0.20 at 100 full-scale, `Rate of Change` 0.20 at 10% full-scale) and event lifecycle cutoffs (`WATCHING >= 40`, `ACTIVE >= 60`, `HIGH >= 80`, confidence capped at `0.80` with minimum `0.40` and `>= 2` components) are **configurable, uncalibrated provisional research thresholds**. They are **not** calibrated outage probabilities, reliability declarations, or trading signals, and require retrospective calibration before operational use.
2. **Missing telemetry is never fabricated or interpolated**:
   - Missing composite scores return `null`, never `0`.
   - `STALE`, `ERROR`, `DEMO`, and future-dated (`> 5m` ahead) observations are excluded from current scoring; available component weights are renormalized while confidence is reduced proportionally for missing weight and delayed inputs.
   - Rate-of-change windows (`10m`, `30m`, `60m`, `240m`) require an observation within `±30s` of the target timestamp with **no interpolation**. Z-scores require at least 24 non-constant samples.
   - EIA hourly forecasts are never paired against 5-minute MISO actuals; MISO `"Other"` generation is never decomposed into invented hydro values; imports are stored separately as `flow.imports` and excluded from generation shares.
3. **Explicit geographic and data-coverage limits**:
   - NWS weather currently tracks a single Illinois station (`KSPI`, Springfield) plus active Illinois alerts—explicitly labeled a partial view of MISO.
   - The bundled MISO boundary (`apps/web/public/geo/miso-historical.geojson`, attributed to ORNL/LANL/INL/NGA HSIP via PNNL, source date `2020-06-24`, validated `2021-05-28`) is labeled **HISTORICAL GEOMETRY** on screen and is unsuitable for current membership or asset-impact assertions.
   - Forward-looking domain interfaces (`EconomicAsset`, `MarketPrice`, `MarketDivergence`, `GasBurnPressureInputs` in `packages/domain/src/index.ts`) are reserved type contracts only—no placeholder adapters, prices, or unused tables are seeded.

---

## Verification

### Unit & Persistence Tests (Vitest)

```bash
pnpm test
```

Verified locally (offline, no network calls):

- **`tests/core.test.ts` — 16 tests passed**: deterministic load surprise, exact-interval rate of change, 24-sample z-score guards, normalization clipping, composite weight renormalization, stale/demo/future exclusion, EIA/MISO non-mixing, EST-to-UTC timestamp parsing, Zod 4 adapter normalization/rejection, and event lifecycle transitions/deduplication.
- **`tests/persistence.test.ts` — 1 test passed**: in-memory PGlite idempotent migrations, observation upsert deduplication, secret-redacting failure health (`api_key=...` never persisted to health errors), and transactional event/timeline/evidence persistence.
- **Total**: **2 test files passed, 17 tests passed** (`pnpm typecheck`, `pnpm lint`, and `pnpm build` also pass with zero errors).

### End-to-End UI Tests (Playwright)

```bash
pnpm test:e2e
```

`tests/e2e/app.spec.ts` contains **3 Playwright tests** (using deterministic mocked `/api/state` payloads against a local Vite server on `127.0.0.1:5173`) verifying:

1. Overview and MISO Region views, visible `STALE` source badge, and `"Explain this score"` breakdown.
2. `/events` evidence & timeline inspection and `/sources` telemetry transparency table.
3. `/map` MapLibre GL container and `"Current footprint unverified"` historical-geometry disclosure.

### PostgreSQL / Supabase RLS Anonymous-Denial Verification

Against a running local PostgreSQL / Supabase instance (`pnpm db:start && pnpm db:migrate`):

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/verify-postgres.sql
```

`scripts/verify-postgres.sql` executes inside a single rolled-back transaction (`begin; ... rollback;`) that verifies:
1. Natural-key observation idempotency and revision updates (`on conflict ... do update`).
2. Anonymous RLS denial (`set local role anon` raises an exception if any row in `observations` is visible).

---

## Repository Layout

```text
apps/
  web/                    React 19 + TanStack Router + MapLibre GL dashboard (@grid-edge/web)
    public/geo/           Historical MISO GeoJSON boundary (PNNL / HSIP 2020)
packages/
  adapters/               MISO, EIA v2, and NWS fetch/normalize/Zod 4 validation (@grid-edge/adapters)
  domain/                 Zod 4 ObservationSchema, freshness policy, domain types (@grid-edge/domain)
  signals/                Deterministic load surprise, RoC, gen shift, weather & composite score (@grid-edge/signals)
  event-engine/           Grid stress event lifecycle & categorized evidence builder (@grid-edge/event-engine)
  geo/                    Region-independent MapLibre layer installers (@grid-edge/geo)
  config/, shared/        Reserved workspace packages
services/
  ingestion/              Express 5 loopback API, polling worker, once runner, PGlite/Postgres Store (@grid-edge/ingestion)
supabase/
  config.toml             Local Supabase CLI configuration (seed disabled; no synthetic rows)
  migrations/             202609070001_initial.sql (7 tables + RLS enabled on all tables)
scripts/
  migrate.ts              Applies SQL migration via PGlite or DATABASE_URL
  verify-postgres.sql     Rolled-back idempotency + anon RLS denial verification script
  check-environment.sh    Local toolchain version check
tests/
  core.test.ts            16 deterministic signal, adapter, and event-engine unit tests
  persistence.test.ts     In-memory PGlite migration, upsert, redaction, and event persistence test
  e2e/app.spec.ts         3 Playwright E2E tests
docs/
  architecture.md         System boundaries, storage model, retention, deferred items
  data-sources.md         Upstream API contracts, retry/freshness policies, historical geometry attribution
  signals.md              Mathematical definitions and provisional composite weights
  event-engine.md         Lifecycle thresholds, evidence categories, and known v0 limitations
```

## Documentation

- [Architecture](docs/architecture.md)
- [Data Sources & Attribution](docs/data-sources.md)
- [Deterministic Signals v0](docs/signals.md)
- [Event Detector v0](docs/event-engine.md)
