#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export function includeProductionScript(scriptsDir, sourcePath) {
  return path.relative(scriptsDir, sourcePath).split(path.sep)
    .every(entry => !/^test-/iu.test(entry) && !/b3[-_]2/iu.test(entry));
}

const isolatedMarkers = /b3[-_]2[-_]isolated|yiling_b3_2_|b3_2_isolation_fixture|YILING_B3_2_ISOLATED_|\breadIsolatedTarget\b/iu;
const inspectedExtension = /\.(?:[cm]?[jt]sx?|prisma|sql)$/iu;

function containsIsolatedMarker(file, buffer) {
  const fd = fs.openSync(file, "r");
  try {
    let trailing = "";
    for (let count; (count = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0;) {
      const text = trailing + buffer.toString("utf8", 0, count);
      if (isolatedMarkers.test(text)) return true;
      // All signature tokens are ASCII and shorter than this overlap.
      trailing = text.slice(-64);
    }
    return false;
  } finally {
    fs.closeSync(fd);
  }
}

export function assertProductionPayload(appDir) {
  const prismaDir = path.join(appDir, "prisma");
  const prismaEntries = fs.readdirSync(prismaDir).sort();
  assert.deepEqual(prismaEntries, ["migrations", "schema.prisma"], "Production Prisma directory must contain only the production schema and migration history");
  assert(fs.lstatSync(path.join(prismaDir, "schema.prisma")).isFile(), "Missing production Prisma schema");
  assert(fs.lstatSync(path.join(prismaDir, "migrations")).isDirectory(), "Missing production migration directory");
  assert(fs.lstatSync(path.join(appDir, "src/generated/prisma/client.ts")).isFile(), "Missing production generated Prisma client");

  const scriptsDir = path.join(appDir, "scripts");
  assert(fs.lstatSync(scriptsDir).isDirectory(), "Missing production scripts directory");
  const generatedDir = path.join(appDir, "src/generated");
  assert.deepEqual(fs.readdirSync(generatedDir), ["prisma"], "Unexpected generated client in production");

  // Check paths throughout application payloads (including the Nitro output). Dependency
  // package internals are supplied by the package manager and are outside the source copy.
  const verifier = path.join(scriptsDir, "verify-production-payload.mjs");
  const buffer = Buffer.alloc(64 * 1024);
  const pending = [appDir];
  while (pending.length) {
    const directory = pending.pop();
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const target = path.join(directory, entry.name);
      assert(!/b3[-_]2/iu.test(entry.name), `Isolated B3-2 artifact in production: ${path.relative(appDir, target)}`);
      assert(!entry.isSymbolicLink(), `Unverified symbolic link in production sources: ${path.relative(appDir, target)}`);
      if (target.startsWith(`${scriptsDir}${path.sep}`)) {
        assert(includeProductionScript(scriptsDir, target), `Test-only script entry in production: ${path.relative(appDir, target)}`);
      }
      if (entry.isFile() && target !== verifier && inspectedExtension.test(entry.name)) {
        assert(!containsIsolatedMarker(target, buffer), `Isolated B3-2 content in production: ${path.relative(appDir, target)}`);
      }
      if (entry.isDirectory() && entry.name !== "node_modules") pending.push(target);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const appDir = path.resolve(process.argv[2] ?? ".");
  assertProductionPayload(appDir);
  console.log("Production payload: Prisma schema, migration history and generated client verified; B3-2 and test scripts excluded.");
}
