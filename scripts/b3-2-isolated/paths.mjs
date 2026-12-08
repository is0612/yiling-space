import { fileURLToPath } from "node:url";

// Shared by the explicit Prisma config and the session-bound SQL runner.
const directory = new URL("../../prisma/b3-2-isolated/", import.meta.url);
export const isolationPaths = Object.freeze({
  config: fileURLToPath(new URL("prisma.config.ts", directory)),
  schema: fileURLToPath(new URL("schema.prisma", directory)),
  migrations: fileURLToPath(new URL("migrations/", directory)),
});
export const foundationMigration = "20261208231500_coordination_foundation";
export const migrationRole = "b3_2_migrator";
