// Copied into the app inside the image. It reads the site into the database once.
// The imports below belong to the app, not to this repo.
import { pool } from "@bootcamp/db";
import { seedSite } from "./agent/index-site";
import { countPages } from "./db/queries";

if ((await countPages()) === 0) await seedSite();
await pool.end();
