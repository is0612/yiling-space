import assert from "node:assert/strict";

export async function testFoundationConstraints(db) {
  const id = n => `'00000000-0000-4000-8000-${String(n).padStart(12, "0")}'`;
  const hash = `repeat('a',64)`;
  const obj = `'{}'::jsonb`;
  const now = "CURRENT_TIMESTAMP";
  // Phase is deliberately free text in foundation; the semantic domain is batch 2.
  const proofPhase = "'A'";
  const fixtures = {
    egress_management_operations: `${id(1)},${id(2)},${obj},'DELETE',1,${hash},${obj},${obj},${obj},NULL,'FROZEN',NULL,NULL,NULL,${now},${now}`,
    egress_management_scopes: `${id(1)},'source','character','slot',1,${id(2)},true`,
    egress_accounts: `${id(3)},'qq','fixture',1,1`,
    egress_account_epochs: `${id(3)},1,'FROZEN',1,1,${now},${id(1)},'session','gateway','outlet',1,${id(4)}`,
    egress_management_epochs: `${id(1)},${id(3)},1,1,${now},'fixture',0`,
    egress_natural_keys: `'character','slot',1,${id(2)}`,
    egress_natural_key_tombstones: `'character','slot',1,${id(2)}`,
    egress_permits: `${id(5)},${id(6)},${id(3)},1,${obj},${obj},${hash},'prepared'`,
    egress_acceptances: `${id(5)},${id(3)},1,1,${now},${id(7)},'worker',${id(8)}`,
    egress_management_audit: `${id(1)},${id(9)},${id(2)},${obj},${now}`,
    egress_management_evidence: `${id(10)},${id(1)},'evidence','fixture','fixture',${id(3)},1,${id(5)},${hash},decode('aa','hex'),${now}`,
    egress_evidence_verifications: `${id(11)},${id(10)},'verifier',1,'VERIFIED',${hash},${now}`,
    egress_transcription_settlements: `${id(6)},${obj},'fixture',NULL,${now}`,
    egress_pending_inbound: `'qq','event','instance',${obj},${now},decode('aa','hex'),'key',${hash},true,'pending',${now}`,
    egress_private_transaction_proofs: `${id(12)},1,'1'::xid8,${id(1)},${proofPhase},${obj}`,
  };
  const insert = (table, values = fixtures[table]) => `INSERT INTO public.${table} VALUES (${values})`;
  const reject = (sql, code) => assert.rejects(db.query(sql), typeof code === "string" ? { code } : code, sql);
  for (const table of Object.keys(fixtures)) await db.query(insert(table));
  const checks = [
    ['egress_fixed_gate','2'],
    ['egress_accounts',`${id(20)},'qq','other',0,1`],
    ['egress_account_epochs',fixtures.egress_account_epochs.replace(',1,\'FROZEN\',1,1,',",2,'FROZEN',1,0,")],
    ['egress_management_epochs',fixtures.egress_management_epochs.replace(/,0$/u, ',2')],
    ['egress_acceptances',fixtures.egress_acceptances.replace(',1,1,', ',1,0,')],
    ['egress_natural_keys',"'character','other',0,NULL"],
    ['egress_natural_key_tombstones',"'character','slot',0,NULL".replace('NULL', id(2))],
    ['egress_management_operations',fixtures.egress_management_operations.replace(hash,"'bad'")],
    ['egress_permits',fixtures.egress_permits.replace(hash,"'bad'")],
    ['egress_management_evidence',fixtures.egress_management_evidence.replace(hash,"'bad'")],
    ['egress_evidence_verifications',fixtures.egress_evidence_verifications.replace(hash,"'bad'")],
    ['egress_pending_inbound',fixtures.egress_pending_inbound.replace(hash,"'bad'")],
    ['egress_pending_inbound',fixtures.egress_pending_inbound.replace("decode('aa','hex')", "decode('','hex')")],
  ];
  const { rows } = await db.query(`SELECT conrelid::regclass::text AS name, count(*)::int AS n FROM pg_constraint
    WHERE contype='c' AND convalidated AND connamespace='public'::regnamespace GROUP BY 1`);
  const required = new Map();
  for (const [table] of checks) required.set(table, (required.get(table) ?? 0) + 1);
  const actual = new Map(rows.map(({ name, n }) => [name, n]));
  for (const [table, n] of required) assert((actual.get(table) ?? 0) >= n, `${table}: missing validated CHECKs`);
  for (const [table, values] of checks) await reject(insert(table, values), "23514");
  const proof = fixtures.egress_private_transaction_proofs.replace(id(12), id(13));
  await reject(insert("egress_private_transaction_proofs", proof.replace(proofPhase, "NULL")), { code: "23502", column: "phase" });
  const unknownPhase = proof.replace(proofPhase, "'not_a_batch2_phase'");
  await db.query(insert("egress_private_transaction_proofs", unknownPhase));
  // Unknown non-null text is currently accepted. Do not mistake this for an authorized phase.
  const scope = fixtures.egress_management_scopes.replace("'source'", "'target'");
  await reject(insert("egress_management_scopes", scope), { code: "23505", constraint: "egress_management_scopes_occupied" });
  await db.query(insert("egress_management_scopes", scope.replace(/true$/u, "false")));
  const guards = {
    egress_permits: ["target = '{\"changed\":true}'", /immutable permit/],
    egress_acceptances: ['"forwardToken" = NULL, "forwardInstance" = NULL', /immutable acceptance/],
    egress_accounts: ['"bindingVersion" = 0', /immutable account/],
    egress_natural_keys: ['version = 1', /nonmonotonic/],
    egress_management_operations: ['normalization = 2', /immutable management operation/],
    egress_account_epochs: ['"finalH" = 0', /immutable epoch history/],
    egress_management_scopes: ['version = 2', /immutable scope snapshot/],
    egress_management_epochs: ['"finalH" = 0', /immutable epoch freeze snapshot/],
  };
  for (const [table, [set, error]] of Object.entries(guards)) {
    await reject(`UPDATE public.${table} SET ${set}`, error);
    await reject(`DELETE FROM public.${table}`, /coordination history cannot be removed/);
    await reject(`TRUNCATE public.${table} CASCADE`, /immutable isolation evidence/);
  }
  for (const table of ["egress_fixed_gate", "egress_management_evidence", "egress_evidence_verifications", "egress_management_audit", "egress_natural_key_tombstones", "egress_transcription_settlements", "egress_pending_inbound", "egress_private_transaction_proofs"]) {
    await reject(`DELETE FROM public.${table}`, /immutable isolation evidence/);
    await reject(`TRUNCATE public.${table} CASCADE`, /immutable isolation evidence/);
  }
  await reject("TRUNCATE public.egress_pending_inbound", /immutable isolation evidence/);
  await reject("TRUNCATE public.egress_private_transaction_proofs", /immutable isolation evidence/);
  await reject("TRUNCATE public.egress_management_evidence, public.egress_evidence_verifications", /immutable isolation evidence/);
  for (const set of ['"originalRoute" = \'{}\'', "ciphertext = decode('bb','hex')", "digest = repeat('b',64)", '"keyId" = \'other\'', "state = 'other'"])
    await reject(`UPDATE public.egress_pending_inbound SET ${set}`, /immutable isolation evidence/);
  await reject("UPDATE public.egress_private_transaction_proofs SET phase = 'C'", /immutable isolation evidence/);
  await db.query("UPDATE public.egress_account_epochs SET state = 'CLOSED'");
  await reject("UPDATE public.egress_account_epochs SET state = 'FROZEN'", /immutable epoch history/);
  await db.query("UPDATE public.egress_management_operations SET status = 'COMMITTED'");
  await reject("UPDATE public.egress_management_operations SET status = 'FROZEN'", /immutable management operation/);
  await reject("UPDATE public.egress_management_scopes SET occupies = true WHERE NOT occupies", /immutable scope snapshot/);
  console.log(`Foundation constraints passed: ${checks.length} catalog CHECKs, partial uniqueness, all history branches and state protection`);
}
