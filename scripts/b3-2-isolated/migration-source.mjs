import { createHash } from "node:crypto";
import { lstat, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { foundationMigration, isolationPaths } from "./paths.mjs";

const folderPattern = /^\d{14}_[a-z0-9]+(?:_[a-z0-9]+)*$/u;
const marker = "B3-2-ISOLATED-MIGRATION";
const invalid = reason => new Error(`Invalid isolated migration source: ${reason}`);

async function markedText(file, prefix) {
  const stat = await lstat(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) throw invalid("expected unlinked regular file");
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await readFile(file));
  const [firstLine] = text.split(/\r?\n/u, 1);
  if (text.includes("\0") || firstLine !== `${prefix} ${marker}` || !text.slice(firstLine.length).trim()) throw invalid("missing marker or body");
  return text;
}

export async function discoverMigrations(directory = isolationPaths.migrations) {
  const root = await lstat(directory);
  if (!root.isDirectory() || root.isSymbolicLink()) throw invalid("expected real migration directory");
  const entries = await readdir(directory, { withFileTypes: true });
  const migrations = [];
  const stamps = new Set();
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.name === "migration_lock.toml") {
      await markedText(path, "#");
      continue;
    }
    if (!entry.isDirectory() || entry.isSymbolicLink() || !folderPattern.test(entry.name)) throw invalid("invalid directory name or type");
    const stamp = entry.name.slice(0, 14);
    const iso = `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}T${stamp.slice(8, 10)}:${stamp.slice(10, 12)}:${stamp.slice(12)}.000Z`;
    const timestamp = new Date(iso);
    if (!Number.isFinite(+timestamp) || timestamp.toISOString() !== iso || stamps.has(stamp)) throw invalid("invalid or duplicate timestamp");
    stamps.add(stamp);
    const files = await readdir(path);
    if (files.length !== 1 || files[0] !== "migration.sql") throw invalid("expected only migration.sql");
    const sql = await markedText(join(path, "migration.sql"), "--");
    migrations.push({ name: entry.name, sql, checksum: createHash("sha256").update(sql).digest("hex") });
  }
  migrations.sort((a, b) => a.name < b.name ? -1 : 1);
  if (migrations[0]?.name !== foundationMigration) throw invalid("missing or out-of-order foundation");
  return migrations;
}
