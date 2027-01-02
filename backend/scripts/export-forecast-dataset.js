// Exports a frozen, read-only snapshot of the forecasting data (daily demand,
// stock-outs and covering events) for model training in ai-service.
//
// Usage (from backend/):  node --env-file=.env scripts/export-forecast-dataset.js [synthetic_seed|pos|all]
// Output: ai-service/data/forecasting/datasets/<id>.json (git-ignored) and its sha256.

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const supabase = require("../src/config/supabase");
const { loadDataset } = require("../src/forecasting/prepare");

async function main() {
  const which = process.argv[2] ?? "synthetic_seed";
  const provenance = which === "all" ? ["synthetic_seed", "pos"] : [which];
  const data = await loadDataset(supabase, { provenance });
  if (!data.series.length) {
    throw new Error(`No usable series (provenance ${provenance.join(", ")}). Skipped: ${JSON.stringify(data.skipped)}`);
  }
  const id = `forecast_${which}_${data.generated_at.replace(/[-:]/g, "").slice(0, 15)}Z`;
  const outDir = path.resolve(__dirname, "../../ai-service/data/forecasting/datasets");
  fs.mkdirSync(outDir, { recursive: true });
  const body = JSON.stringify({ dataset_id: id, ...data });
  const file = path.join(outDir, `${id}.json`);
  fs.writeFileSync(file, body);
  const sha = crypto.createHash("sha256").update(body).digest("hex");
  fs.writeFileSync(`${file}.sha256`, `${sha}  ${id}.json\n`);
  console.log(`wrote ${file}`);
  console.log(`series ${data.series.length}, events ${data.events.length}, history ${data.history_start}..${data.history_end}, provenance ${data.provenance.join("+")}`);
  console.log(`skipped ${JSON.stringify(data.skipped)}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
