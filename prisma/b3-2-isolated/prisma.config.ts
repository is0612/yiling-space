import { defineConfig } from "prisma/config";
import { readIsolatedTarget } from "../../scripts/b3-2-isolated/target.mjs";

const [command, configFlag, configPath, ...extra] = process.argv.slice(2);
if (!["validate", "generate"].includes(command) || configFlag !== "--config" || !configPath || extra.length) {
  throw new Error("B3-2 Step 0 Prisma config accepts only validate or generate with explicit --config");
}

export default defineConfig({
  schema: "schema.prisma",
  migrations: { path: "migrations" },
  datasource: { url: readIsolatedTarget(process.env).url },
});
