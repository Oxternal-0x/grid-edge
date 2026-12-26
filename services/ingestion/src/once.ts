import "dotenv/config";
import {
  EiaAdapter,
  MisoAdapter,
  NwsAdapter,
} from "../../../packages/adapters/src/index";
import { Store, openDatabase } from "./store";
import { ingest, derive } from "./pipeline";
const s = new Store(await openDatabase());
await s.migrate();
for (const a of [
  new EiaAdapter(process.env.EIA_API_KEY),
  new MisoAdapter(),
  new NwsAdapter(process.env.NWS_USER_AGENT ?? "GridEdge/0.1"),
])
  await ingest(a, s);
await derive(s);
await s.db.close();
