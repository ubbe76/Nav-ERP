import { db } from "@navet/db";
import { runDemoDataCli } from "../modules/demo/service/demo-data-cli.js";
import { createDemoDataService } from "../modules/demo/service/demo-data.service.js";

// Entry for `nav exempeldata`: bundled as dist/exempeldata.js (build.mjs) and
// run inside the api container, where DATABASE_URL points at the database:
//   docker compose exec api node apps/api/dist/exempeldata.js
// In development: npm run exempeldata (apps/api, DATABASE_URL in the env).
runDemoDataCli(createDemoDataService(db), (line) => console.log(line)).then(
  (code) => process.exit(code),
  (err) => {
    console.error("Exempeldata kunde inte skapas:", err);
    process.exit(1);
  }
);
