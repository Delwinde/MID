/** Usage: npm run import-backup -- path/to/backup.json   (needs DATABASE_URL) */
import { readFileSync } from "node:fs";
import { closePool, q1, tx } from "../lib/db";
import { describeReport, importBackup, parseBackup } from "../lib/import-backup";

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("Give the backup file path: npm run import-backup -- backup.json");
  const { data, hash } = parseBackup(readFileSync(file, "utf8"));
  const branch = await q1<{ id: number }>("SELECT id FROM branches WHERE active ORDER BY id LIMIT 1");
  if (!branch) throw new Error("No branch found.");
  const report = await tx((c) => importBackup(c, data, hash, { branchId: branch.id, userId: null, syncStock: true }));
  console.log(describeReport(report));
}
main()
  .catch((e) => {
    console.error(e.message ?? e);
    process.exitCode = 1;
  })
  .finally(() => closePool());
