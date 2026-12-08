import { defineConfig } from "prisma/config";
import { isolationPaths } from "../../scripts/b3-2-isolated/paths.mjs";
import { readIsolatedTarget } from "../../scripts/b3-2-isolated/target.mjs";

const args = process.argv.slice(2);
const [command, configFlag, configPath, ...extra] = args;
const offline = ["validate", "generate"].includes(command) && configFlag === "--config" && configPath === isolationPaths.config && !extra.length;
const compare = args.length === 8 && args[0] === "migrate" && args[1] === "diff"
  && args[2] === "--from-config-datasource" && args[3] === "--to-schema" && args[4] === isolationPaths.schema
  && args[5] === "--exit-code" && args[6] === "--config" && args[7] === isolationPaths.config;
if (!offline && !compare) throw new Error("B3-2 Prisma config accepts only validate, generate or read-only diff with explicit --config");

export default defineConfig({
  schema: isolationPaths.schema,
  migrations: { path: isolationPaths.migrations },
  datasource: { url: readIsolatedTarget(process.env).url },
});
