import "dotenv/config";
import { Store, openDatabase } from "../services/ingestion/src/store";
const db = await openDatabase();
await new Store(db).migrate();
await db.close();
console.log("Migrations applied");
