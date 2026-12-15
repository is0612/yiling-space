import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runCase } from "./b3-2-isolated/bootstrap-docker.mjs";
import { frozen, verifiedBlobs } from "./b3-2-isolated/ordinary-chain-source.mjs";
import { buildReference } from "./b3-2-isolated/test-ordinary-chain.mjs";
import { scenarios, testChange } from "./b3-2-isolated/test-ordinary-update-delete.mjs";

const reviews = new URL("../docs/reviews/",import.meta.url);
frozen(new URL("2026-12-14-B3-2-第二阶段ORDINARY完整事务链隔离实测.md",reviews),
  "0d72e765945bfce7c73dd062975720d21de64d16");
frozen(new URL("2026-12-15-B3-2-第二阶段第五批实施方案独立审核.md",reviews),
  "190e80d6895683479ce56b5491b1fd93c5aa0812");
const scripts = ["test-b32-ordinary-update-delete-docker",...["bootstrap-docker","disposable","paths","test-b0",
  "proof-probe-source","ordinary-chain-source","test-ordinary-chain","test-ordinary-update-delete"]
  .map(name => "b3-2-isolated/"+name)];
const sha256 = Object.fromEntries(scripts.map(name => {
  const file = name+".mjs";
  return [file,createHash("sha256").update(readFileSync(new URL(file,import.meta.url))).digest("hex")];
}));
const inputs = { verifiedBlobs,sha256 };

let reference;
let run = "5A-reference";
try {
  await runCase({ run,experiment:async ctx => { reference = await buildReference(ctx); } });
  for (const scenario of scenarios) {
    for (const trace of [false,"5A"]) {
      run = "5A-"+scenario[0]+(trace ? "-events" : "-plain");
      await runCase({ run,experiment:ctx => testChange(ctx,scenario,trace,reference,inputs) });
    }
  }
  console.log("5A: four committed changes and four exact rejections verified in both builds.");
} catch {
  console.error("5A stopped at",run,"See first failed step and destruction evidence.");
  process.exitCode = 1;
}
