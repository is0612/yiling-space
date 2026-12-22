// M0 §8.4 (Blob fabe8dbf). Canonical s0/r0 are the only M1 synthetic namespaces.
// id, roles, RFQ states, terminal, arity, parameter types, LF SHA-256, single SQL.
import { createHash } from 'node:crypto'

const dictionary = String.raw`ID	ALL	II	SELECT 1	0	-	01be8a9ee81d607b4d4ebe634d3cd14b8512282ba723a4311e1c3a63359b393c	SELECT session_user, current_user, pg_catalog.pg_backend_pid()
TIME	ALL	II	SELECT 1	0	-	93aab19f98c04cebb603d29c0d02f93cbd0638fdbf7d23c8e57f121678532044	SELECT pg_catalog.current_setting('statement_timeout')
PATH	ALL	II	SELECT 1	0	-	3f46114f8989a733589efa1e7ac6f5822e220ee7ea1848cf4155af0dfc7924fc	SELECT pg_catalog.current_setting('search_path')
S0	ALL	II	SET	0	-	3ee5e28e87d99b079cf563907f1c14c464b0082bbd47b3b6fccc601a1e0825e1	SET client_encoding = 'UTF8'
Q0	ALL	II	SELECT 1	0	-	331992b69f41247a4e77bbbdcba59e683a580448e5543e6f2dbb5b7e153a6dc3	SELECT pg_catalog.current_setting('client_encoding')
S1	ALL	II	SET	0	-	334504f777321072c84aab491bdd09058d1a7fd26fc25d360e2ac3179d77e7f3	SET TimeZone = 'UTC'
Q1	ALL	II	SELECT 1	0	-	2769334d12820da9b6fa8a5351871c78e140a0e89cbc2a94fdaed4034a8dc388	SELECT pg_catalog.current_setting('TimeZone')
S2	ALL	II	SET	0	-	5e7ed831787c44b9438645cd56f2a6a9e301000d82199ba707e406a3b0da658d	SET DateStyle = 'ISO, YMD'
Q2	ALL	II	SELECT 1	0	-	b1e36dc6e5ddbac3b4518a6488e8032eebb46cd390c70fe53f3b1efaf137da21	SELECT pg_catalog.current_setting('DateStyle')
S3	ALL	II	SET	0	-	9a42824e989b90c86210b8f47e1dda35938c21c5a990bf34b90dab48b65328cc	SET bytea_output = 'hex'
Q3	ALL	II	SELECT 1	0	-	79988ae20b2ecedb4ae88c8e33c5fd0dd90b8ad38f6d07046802468e4c5a6bc7	SELECT pg_catalog.current_setting('bytea_output')
S4	ALL	II	SET	0	-	00e79f572961009e534d7913c0512ce52d8f8bc7b55e4da88aa56b98575d5c3a	SET client_min_messages = 'notice'
Q4	ALL	II	SELECT 1	0	-	a351efca0d1ea7b90904a48fa9e6598cf43d022cecf08d69641fe7dd1e76c7b9	SELECT pg_catalog.current_setting('client_min_messages')
B	OML	IT	BEGIN	0	-	a8402858d4f1e1d27afee976520485ebb4b96a5387355b823f0d0b8079729032	BEGIN
BD	OMLTW	TT	SELECT 1	0	-	64e57d61c17eae71ade228c3faacd84e786da3c7c38a6e0905798cc1657cae2c	SELECT session_user, current_user, pg_catalog.pg_backend_pid(), pg_catalog.pg_current_xact_id_if_assigned(), pg_catalog.transaction_timestamp(), pg_catalog.current_setting('transaction_isolation')
XI	OMT	TT	SELECT 1	0	-	1d2f1c3eb7c968f3fbb34d52e0d9bacd742c9a3874ab0d270bf96c7164dbb29b	SELECT pg_catalog.pg_current_xact_id()
RO	V	IT	BEGIN	0	-	e487b14298f12ff08e6ee4aafcd02957542cdf76d9adbd5166956b5f05807e58	BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY
VB	V	TT	SELECT 1	0	-	6b9939d76df49d1c5e4f5129bc7fd6008bcaf32903b0fa9e1470d71e416dbeb5	SELECT session_user, current_user, pg_catalog.pg_backend_pid(), pg_catalog.pg_current_xact_id_if_assigned(), pg_catalog.transaction_timestamp(), pg_catalog.current_setting('transaction_isolation'), pg_catalog.current_setting('transaction_read_only')
RT	LVW	TT	SET	0	-	e04bc52107fe7a03fa15bd87bc685bfd5402dd84caf42d7f8796d72a0331088b	SET LOCAL ROLE b3_2_table_owner
RW	LT	TT	SET	0	-	dcab745edeed226a0bda2d4c7b2dacbf4967faab9ce030a5a88ccb2d30885637	SET LOCAL ROLE b3_2_writer
RST	TW	TT	RESET	0	-	60d79c6a1a7556c2e04b80d919517df27b66b3f972537c31bd95481427ec6c91	RESET ROLE
C	OMLTV	TI	COMMIT	0	-	79663c1d3b43ceaf9ee728e501c64b57ae2e4d6cb36ff5c65eddcda1de27342f	COMMIT
K	O	TT	SET CONSTRAINTS	0	-	11bd90418a1000de688748966e9008e4f70ad3cbd2563da0544a0135fda5fee2	SET CONSTRAINTS ALL IMMEDIATE
Z	OTL	TI	ROLLBACK	0	-	587fa628a9fe4642ac0e22825a97e81d388af674f7251a9fb699f96901dcb710	ROLLBACK
ZE	OTL	EI	ROLLBACK	0	-	587fa628a9fe4642ac0e22825a97e81d388af674f7251a9fb699f96901dcb710	ROLLBACK
Sa	O	TT	SAVEPOINT	0	-	98b81ca0643b3b9735b7cdba3b8db7bf89b3715618921b3730c6302115f0f468	SAVEPOINT a6_execute
Ra	O	TT	ROLLBACK	0	-	832b96177f2381c6d67a15aec02ddbc85ccb95254cec9fc14329966ed3dd63d8	ROLLBACK TO SAVEPOINT a6_execute
Ea	O	ET	ROLLBACK	0	-	832b96177f2381c6d67a15aec02ddbc85ccb95254cec9fc14329966ed3dd63d8	ROLLBACK TO SAVEPOINT a6_execute
La	O	TT	RELEASE	0	-	ec2be69e3349273857f3ca53989b222bf6adc1fbdee345a7f36dedcc13e14e1b	RELEASE SAVEPOINT a6_execute
Sf	O	TT	SAVEPOINT	0	-	2307fe1d23a1b6bfaa48b33460750d1e2301f349ce5474ae384cfdb80097575e	SAVEPOINT f_check
Rf	O	TT	ROLLBACK	0	-	77d1659038a97db6c524a07fff8370f89e75a4d2f8c92e7ad6c48a1b656bf909	ROLLBACK TO SAVEPOINT f_check
Lf	O	TT	RELEASE	0	-	f9695860ec8ead8ddfa04479cff8488c7a71319ae24b86ecafd0ccd010fdecdb	RELEASE SAVEPOINT f_check
Sp	O	TT	SAVEPOINT	0	-	d4cf0f82940613bc2a593903f2674cbe525b8165e3a4e5d70d58b72f261df06f	SAVEPOINT f_append
Ep	O	ET	ROLLBACK	0	-	18777dd09b50583965e39126bcbc3c0e711353285b4caf23cbf106b6d4a5eef3	ROLLBACK TO SAVEPOINT f_append
Lp	O	TT	RELEASE	0	-	181214004326081910b9d3d98d717a93cba0d34a9cacf307d33cb60b0010ac27	RELEASE SAVEPOINT f_append
H	O	TT	SELECT 1	1	jsonb	b77d33893e47a4ef0e4875a0da0b2df1fe398855cefed54198455128d244e9e1	SELECT s0.b3_2_ordinary_proof_head_fixture($1::jsonb)
P	O	TT	SELECT 1	7	text,text,text,jsonb,text,text,text	13ca5ed30196f8afbcff54601d748df3e221fe9aea56542f0c0214615f92a422	SELECT s0.b3_2_ordinary_prepare_fixture($1::text, $2::text, $3::text, $4::jsonb, $5::text, $6::text, $7::text)
S	O	TT	SELECT 1	0	-	b756dae34d152da3a0d5fde77bf98b3058866d7f0389ecc693d556132beba0fe	SELECT s0.b3_2_ordinary_seal_fixture()
X	O	TT	SELECT 1	0	-	d1e0c49d1084e6b3668e60a51749f601e12b110128cefa7e652c82f34240574d	SELECT s0.b3_2_ordinary_execute_fixture()
MS	M	TT	SELECT 1	0	-	590be87e1e7137a3bc79d26aa7d1f6699f683c065c1ed378790883c9fb51e756	SELECT s0.b3_2_operation_fixture_seed()
MH	M	TT	SELECT 1	1	uuid	d9f11f302f81b7a24f76f55ba65e933e048176e0a2664880ddd0cde2162539a3	SELECT s0.b3_2_managec_proof_head_fixture($1::uuid)
MU	M	TT	SELECT 1	1	uuid	2d6d04a6d2e8aa60dedf8a20caa2bf141af0b0eb43e255a58607e08059dd774b	SELECT s0.b3_2_operation_fixture_commit_probe($1::uuid)
FB	O	TT	SELECT 1	0	-	9bfc8ac48264f2a968dd5f625fb1fa113bb3bbde3e8370810ca970e4e63882cf	SELECT s0.build_ordinary_gate_fixture()
FA	O	TT	SELECT 1	0	-	a6fbec4c36fcf76f5b81acbc49f79a2f2ea2513bc63a1cb9a7c9f3206ca90e02	SELECT s0.append_extra_plan()
EDGE0	T	TT	INSERT 0 1	3	uuid,jsonb,int8	0350b6218f79362d2747c10fa602b11e6cd293c30ccb92c8c6f07701aaaeb662	INSERT INTO s0.b32_synthetic_protected_rows ("id", "payload", "version") VALUES ($1::uuid, $2::jsonb, $3::int8)
EDGE1	T	TT	INSERT 0 1	3	uuid,jsonb,int8	875fd92947dd03e36ec42fc75f338d214fcd3e5d0092eeabbfafca22c6018b36	INSERT INTO s0.b32_synthetic_protected_rows_alt ("id", "payload", "version") VALUES ($1::uuid, $2::jsonb, $3::int8)
PH	T	TT	INSERT 0 1	2	uuid,jsonb	a42f4e98315abaf15e116a4b73e41bc3b5abc8276e6e37aa757b6b3c74a0e2d8	INSERT INTO s0.egress_private_transaction_proofs ("id", "backendPid", "transactionId", "operationId", "phase", "sessionRole", "writerRole", "createdAt", "projectionVersion", "digestVersion", "proofSchemaVersion", "rowIdEncodingVersion", "fixtureTargets") VALUES ($1::uuid, pg_catalog.pg_backend_pid(), pg_catalog.pg_current_xact_id(), NULL, 'ORDINARY', 'b3_2_stage2_ordinary_fixture', 'b3_2_writer', pg_catalog.transaction_timestamp(), 1, 1, 1, 1, $2::jsonb)
PP	T	TT	INSERT 0 1	4	uuid,int8,text?,text	7bcd56f8e90933ee055690a8b90a011bc9f277a4235e0f50fdf90b2452ab607b	INSERT INTO s0.egress_private_write_set_items ("proofId", "ordinal", "tableId", "action", "rowId", "operationId", "oldRowExisted", "beforeImageVersion", "oldKey", "oldDigest", "newKey", "newDigest", "projectionVersion", "digestVersion", "rowIdEncodingVersion", "newPayload") VALUES ($1::uuid, $2::int8, 'synthetic_protected_rows', 'INSERT', $3::text, NULL, false, 1, NULL, NULL, $4::text, pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.jsonb_build_object('tableId', 'synthetic_protected_rows', 'rowId', $4::text, 'payload', '{}'::jsonb)::text, 'UTF8')), 1, 1, 1, '{}'::jsonb)
V_FIXED_GATE	VT	TT	SELECT 1	0	-	4bd7f73ec75fd7ff73844d1aebea6e0866d4e44273b18e9ff13349645f569914	SELECT id FROM s0.egress_fixed_gate ORDER BY id
NS	L	TT	CREATE SCHEMA	0	-	0a0f7d21943c0d3a9485f1e62169adf94e9829719ee67fedae0d39eb7f1f48c0	CREATE SCHEMA s0 AUTHORIZATION b3_2_table_owner
NR	L	TT	CREATE SCHEMA	0	-	95a54f543694725cad11ebf537065270457e610c14f47164f75a760dabc2d190	CREATE SCHEMA r0 AUTHORIZATION b3_2_table_owner
PUB	T	TT	REVOKE	0	-	2cedf0819900f34074766ca34acefe2a71e5337317ffae147d4114dbb63202d7	REVOKE ALL ON SCHEMA s0, r0 FROM PUBLIC
DR	T	TT	DROP SCHEMA	0	-	710e01fed613589f559257b5ae1f034967e5b392de4e7d85a9e13ec1bb467278	DROP SCHEMA r0 RESTRICT
UGO	T	TT	GRANT	0	-	4e853288dad63fe707bb868e499806f472a9f316e997fb74e21e2467395285d8	GRANT USAGE ON SCHEMA r0 TO b3_2_stage2_ordinary_fixture
URO	T	TT	REVOKE	0	-	c9e5fd706fa550bc5938a9d9ad77f9cb6d9fd3cbbb7b3b622c3a3d3770daf2bc	REVOKE USAGE ON SCHEMA r0 FROM b3_2_stage2_ordinary_fixture
UGM	T	TT	GRANT	0	-	97d1d50fd0930ab1f27b34c7eb9d98bdd5bf38d4fe756a046fc3b4179ce593fa	GRANT USAGE ON SCHEMA r0 TO b3_2_stage2_fixture
URM	T	TT	REVOKE	0	-	080b93033d533e7290b55ed245203f88aabe1c2b5dd7dccd0bc5ad1c6ab06353	REVOKE USAGE ON SCHEMA r0 FROM b3_2_stage2_fixture
V1	VT	TT	SELECT n	0	-	d96f4d75c27f8fa56118bad707bc84e383fddcda31a695c4eefbe490f395da90	SELECT p.* FROM s0.egress_management_operations AS p ORDER BY p."id"
DENY1	OM	II	!42501	0	-	21c3433957034c774d6850c14b620141ca73193228394609e97bea81a570ebae	SELECT * FROM r0.read_egress_management_operations()
A1	OM	TT	SELECT n	0	-	21c3433957034c774d6850c14b620141ca73193228394609e97bea81a570ebae	SELECT * FROM r0.read_egress_management_operations()
D1	OM	II	!42501	0	-	1c3a8465707d1b52aec2c15d047ffc41669121632e0dbf9675f8b6f4d6dd7fc7	SELECT * FROM s0.egress_management_operations
F1	T	TT	CREATE FUNCTION	0	-	f15dff2bb9a12192c94535c41d02f01aab58cf2d6a6557a75dcd827047594222	CREATE FUNCTION r0.read_egress_management_operations() RETURNS SETOF s0.egress_management_operations LANGUAGE sql VOLATILE PARALLEL UNSAFE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $reader$SELECT p.* FROM s0.egress_management_operations AS p ORDER BY p."id"$reader$
N1	T	TT	REVOKE	0	-	b6044cdf7b36c4c2084f3da23a2c30713f49bd0b58a0585cd06cbd8f89e01a46	REVOKE ALL ON FUNCTION r0.read_egress_management_operations() FROM PUBLIC, b3_2_table_owner
Y1	T	TT	DROP FUNCTION	0	-	6f7672fda987942814b9ee8be65c09a4572ac87efbac7f4db033c41dbf3bc477	DROP FUNCTION r0.read_egress_management_operations() RESTRICT
GO1	T	TT	GRANT	0	-	5094a1d19b14c623a157b5361fed932d3b8f7f11699287589a1f41f89d8de321	GRANT EXECUTE ON FUNCTION r0.read_egress_management_operations() TO b3_2_stage2_ordinary_fixture
UO1	T	TT	REVOKE	0	-	da223752e04d5b19a0a6e12ff40faaf724a5c8778b1da705c52af62b3347ebab	REVOKE EXECUTE ON FUNCTION r0.read_egress_management_operations() FROM b3_2_stage2_ordinary_fixture
GM1	T	TT	GRANT	0	-	b1537ed236c0c0e5c1a1e89ff0767e1199e597ceb230be24de02af0eecc70267	GRANT EXECUTE ON FUNCTION r0.read_egress_management_operations() TO b3_2_stage2_fixture
UM1	T	TT	REVOKE	0	-	fa9afa0e3f252887131f2a84bfa0344654ae29b68a3cacfb52c4dab1274fc1f6	REVOKE EXECUTE ON FUNCTION r0.read_egress_management_operations() FROM b3_2_stage2_fixture
V2	VT	TT	SELECT n	0	-	c04fc13e6e4e071de3c913b73305c8578ed86c50537f6b9c9d2605992704549c	SELECT p.* FROM s0.egress_private_transaction_proofs AS p ORDER BY p."id"
DENY2	OM	II	!42501	0	-	e582cbd3c58293afcf99a84ae4208848a0c17aef9cbd66d1d50f6e6525d7ba13	SELECT * FROM r0.read_egress_private_transaction_proofs()
A2	OM	TT	SELECT n	0	-	e582cbd3c58293afcf99a84ae4208848a0c17aef9cbd66d1d50f6e6525d7ba13	SELECT * FROM r0.read_egress_private_transaction_proofs()
D2	OM	II	!42501	0	-	d2574af3fab5ba2d540da6f79cf59e62fa240c5838334cffc0961cd6a0a8fcd9	SELECT * FROM s0.egress_private_transaction_proofs
F2	T	TT	CREATE FUNCTION	0	-	e439bf39c21bd7faf8224916b14f02bfd99d5e0a0ef8aa2e2bf9e582c8b4132e	CREATE FUNCTION r0.read_egress_private_transaction_proofs() RETURNS SETOF s0.egress_private_transaction_proofs LANGUAGE sql VOLATILE PARALLEL UNSAFE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $reader$SELECT p.* FROM s0.egress_private_transaction_proofs AS p ORDER BY p."id"$reader$
N2	T	TT	REVOKE	0	-	a47e9cd68f2d199682503089a7a0556eac5cb88f82ea1f8d0ed931614eb6c403	REVOKE ALL ON FUNCTION r0.read_egress_private_transaction_proofs() FROM PUBLIC, b3_2_table_owner
Y2	T	TT	DROP FUNCTION	0	-	6b6b4e9c2fea2252a4ea94d82056f904ddea2ff5ea605fcf484130040d5b1976	DROP FUNCTION r0.read_egress_private_transaction_proofs() RESTRICT
GO2	T	TT	GRANT	0	-	8d8b03ca875c32dbed28f043aada68018e5bec0090686dc75a121d8639268113	GRANT EXECUTE ON FUNCTION r0.read_egress_private_transaction_proofs() TO b3_2_stage2_ordinary_fixture
UO2	T	TT	REVOKE	0	-	a1537d81eec6cc332c80006d3e108f3e3256f135f6118cc79013e3ff7156969e	REVOKE EXECUTE ON FUNCTION r0.read_egress_private_transaction_proofs() FROM b3_2_stage2_ordinary_fixture
GM2	T	TT	GRANT	0	-	1a67bd972a0b6f611f6ef0604cf649069acf9ad600ea74aeb9d744d7a66d8084	GRANT EXECUTE ON FUNCTION r0.read_egress_private_transaction_proofs() TO b3_2_stage2_fixture
UM2	T	TT	REVOKE	0	-	7ec6d70e981ccd0b51a19ba277281d10f53335d067f2177a699a13b9c61bcb5d	REVOKE EXECUTE ON FUNCTION r0.read_egress_private_transaction_proofs() FROM b3_2_stage2_fixture
V3	VT	TT	SELECT n	0	-	beddce0d3856da7ebec1a80b1b64171c33f3ef960c6c8577a3731533d6f85a12	SELECT p.* FROM s0.egress_private_write_set_items AS p ORDER BY p."proofId", p."ordinal"
DENY3	OM	II	!42501	0	-	216eca6faf9f9d814fc32b51cf2e49537afc5c55c2575e0b5fe2ab981d4caf33	SELECT * FROM r0.read_egress_private_write_set_items()
A3	OM	TT	SELECT n	0	-	216eca6faf9f9d814fc32b51cf2e49537afc5c55c2575e0b5fe2ab981d4caf33	SELECT * FROM r0.read_egress_private_write_set_items()
D3	OM	II	!42501	0	-	1ee7c4d0d49d24a329d082aae8626f2229aeaebc4a1440c8dbcfcc0fa4679f7b	SELECT * FROM s0.egress_private_write_set_items
F3	T	TT	CREATE FUNCTION	0	-	24cadf60cab905f28975d886eb17af147c7a16c29c120efcafba705d174725b7	CREATE FUNCTION r0.read_egress_private_write_set_items() RETURNS SETOF s0.egress_private_write_set_items LANGUAGE sql VOLATILE PARALLEL UNSAFE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $reader$SELECT p.* FROM s0.egress_private_write_set_items AS p ORDER BY p."proofId", p."ordinal"$reader$
N3	T	TT	REVOKE	0	-	94a4b7998315b88bf5880e093fe5b97b876b8de1201213aa4917d8f2c2b9b6eb	REVOKE ALL ON FUNCTION r0.read_egress_private_write_set_items() FROM PUBLIC, b3_2_table_owner
Y3	T	TT	DROP FUNCTION	0	-	6072e148e455a0cb7780fff41384105994a5d3de99d9a158d2e7fa120fd50433	DROP FUNCTION r0.read_egress_private_write_set_items() RESTRICT
GO3	T	TT	GRANT	0	-	73a4ec458667b6400d15d7520660c80a80b68c2a4265980d374e967e80d14486	GRANT EXECUTE ON FUNCTION r0.read_egress_private_write_set_items() TO b3_2_stage2_ordinary_fixture
UO3	T	TT	REVOKE	0	-	f6ad96f29d99c059a69b18e232f5e1ffa9708b1b5d954a12e15ceacae50bd83d	REVOKE EXECUTE ON FUNCTION r0.read_egress_private_write_set_items() FROM b3_2_stage2_ordinary_fixture
GM3	T	TT	GRANT	0	-	dff65e38e64e087863683086dcd01e2c70fedde1e172ebcb7a6251f54381697e	GRANT EXECUTE ON FUNCTION r0.read_egress_private_write_set_items() TO b3_2_stage2_fixture
UM3	T	TT	REVOKE	0	-	e6a1aa7d3e2424f5b529d750ae7977aabfb396ebb6a18ad27cbb90d58b26c370	REVOKE EXECUTE ON FUNCTION r0.read_egress_private_write_set_items() FROM b3_2_stage2_fixture
V4	VT	TT	SELECT n	0	-	f4c02eef87d3f1bad5669aff8fa6bb41b622173e3c8eeecbb6fcbfea3c813c29	SELECT p.* FROM s0.egress_private_write_set_seals AS p ORDER BY p."proofId"
DENY4	OM	II	!42501	0	-	d3aba6f125fd772619c38b4d19eca80461fe66d4e304d4b05d52ef6d2a896591	SELECT * FROM r0.read_egress_private_write_set_seals()
A4	OM	TT	SELECT n	0	-	d3aba6f125fd772619c38b4d19eca80461fe66d4e304d4b05d52ef6d2a896591	SELECT * FROM r0.read_egress_private_write_set_seals()
D4	OM	II	!42501	0	-	ba0b637f0b735494b33ef6bb9e44ce55dabee7231c14dbcf259a3e6e86990c84	SELECT * FROM s0.egress_private_write_set_seals
F4	T	TT	CREATE FUNCTION	0	-	dda518a6a03337bbe64d873afba8e2cc4837bec98770907297e1b8b467d32f14	CREATE FUNCTION r0.read_egress_private_write_set_seals() RETURNS SETOF s0.egress_private_write_set_seals LANGUAGE sql VOLATILE PARALLEL UNSAFE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $reader$SELECT p.* FROM s0.egress_private_write_set_seals AS p ORDER BY p."proofId"$reader$
N4	T	TT	REVOKE	0	-	c37672d0efd246eeb80990c3800fd8c35727fad44b36fdc252892b7a1cb60912	REVOKE ALL ON FUNCTION r0.read_egress_private_write_set_seals() FROM PUBLIC, b3_2_table_owner
Y4	T	TT	DROP FUNCTION	0	-	336789c9d0824883efad149663d153717813aa9fa458d90f3bf0532916a83fbe	DROP FUNCTION r0.read_egress_private_write_set_seals() RESTRICT
GO4	T	TT	GRANT	0	-	e9aaaa24fc88407adb97ac6c4dbd063729a8dbccce0d3e8c2e9f2ddca54677c5	GRANT EXECUTE ON FUNCTION r0.read_egress_private_write_set_seals() TO b3_2_stage2_ordinary_fixture
UO4	T	TT	REVOKE	0	-	3ce1ea71a61459b9478afc2be11f1556a5f19ff6f7310fbd6965e4f67fa1b4f6	REVOKE EXECUTE ON FUNCTION r0.read_egress_private_write_set_seals() FROM b3_2_stage2_ordinary_fixture
GM4	T	TT	GRANT	0	-	97d6f172e996e50a7608b1ce83bf7046bcbd242d12f5afbb88aafa0d8b3c9f59	GRANT EXECUTE ON FUNCTION r0.read_egress_private_write_set_seals() TO b3_2_stage2_fixture
UM4	T	TT	REVOKE	0	-	8a80eeed54c574bcf3e5f65b75164e38a480d19e3e250352983f739df47b78bd	REVOKE EXECUTE ON FUNCTION r0.read_egress_private_write_set_seals() FROM b3_2_stage2_fixture
V5	VT	TT	SELECT n	0	-	e6464fe8443c43921a43399661ecb3b16768dda832ddcd8b69af31424985235b	SELECT p.* FROM s0.egress_private_write_consumptions AS p ORDER BY p."proofId", p."ordinal"
DENY5	OM	II	!42501	0	-	5bd389a5835b5de7208bea9b09980ab62f61223e5cb9949788344caa8c25e701	SELECT * FROM r0.read_egress_private_write_consumptions()
A5	OM	TT	SELECT n	0	-	5bd389a5835b5de7208bea9b09980ab62f61223e5cb9949788344caa8c25e701	SELECT * FROM r0.read_egress_private_write_consumptions()
D5	OM	II	!42501	0	-	ec44aa0dd5ed3a527a92186bbde8520098dd458c195916e4e1ac84fa2b54e98c	SELECT * FROM s0.egress_private_write_consumptions
F5	T	TT	CREATE FUNCTION	0	-	d71dc07c11b0c9c1a9be89a395bfa4b493c8e2daaabace780476cbac64834ff6	CREATE FUNCTION r0.read_egress_private_write_consumptions() RETURNS SETOF s0.egress_private_write_consumptions LANGUAGE sql VOLATILE PARALLEL UNSAFE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $reader$SELECT p.* FROM s0.egress_private_write_consumptions AS p ORDER BY p."proofId", p."ordinal"$reader$
N5	T	TT	REVOKE	0	-	637963f92f75654aa15d03a97747c94a14c887b336db86e609044baae1712b0f	REVOKE ALL ON FUNCTION r0.read_egress_private_write_consumptions() FROM PUBLIC, b3_2_table_owner
Y5	T	TT	DROP FUNCTION	0	-	41bf1b0b6900cae584dc6c27599d77acdab936b125df2aea8ec5f428a1b9ba11	DROP FUNCTION r0.read_egress_private_write_consumptions() RESTRICT
GO5	T	TT	GRANT	0	-	2593d8d309c10ec59b7d2ced077d7a386ffc40603566d14dde04173c2d728053	GRANT EXECUTE ON FUNCTION r0.read_egress_private_write_consumptions() TO b3_2_stage2_ordinary_fixture
UO5	T	TT	REVOKE	0	-	fce66b9c7f9b43eac1033e8de600f57cc1348635289ecddd5eb18918a5b6064f	REVOKE EXECUTE ON FUNCTION r0.read_egress_private_write_consumptions() FROM b3_2_stage2_ordinary_fixture
GM5	T	TT	GRANT	0	-	b393712cc31b192b5c9b56eeb42ed1ad001846484da9448e49415f0424838ffe	GRANT EXECUTE ON FUNCTION r0.read_egress_private_write_consumptions() TO b3_2_stage2_fixture
UM5	T	TT	REVOKE	0	-	5eee6386b6db2a9bc8c48636e259d5ee28a2a292fb8a3d199662a82731d692be	REVOKE EXECUTE ON FUNCTION r0.read_egress_private_write_consumptions() FROM b3_2_stage2_fixture
V6	VT	TT	SELECT n	0	-	27cdc764c0c36baf50f4b382ddee76d9ddc99f658383725392d6b4e35e2d44dd	SELECT p.* FROM s0.egress_private_write_finalizations AS p ORDER BY p."proofId", p."ordinal"
DENY6	OM	II	!42501	0	-	2bc3e308aa548e3552d8895f7d5ee2e2fa2ac2b33459c029cb05a05175fc3fb3	SELECT * FROM r0.read_egress_private_write_finalizations()
A6	OM	TT	SELECT n	0	-	2bc3e308aa548e3552d8895f7d5ee2e2fa2ac2b33459c029cb05a05175fc3fb3	SELECT * FROM r0.read_egress_private_write_finalizations()
D6	OM	II	!42501	0	-	5af671dbd6d46fcbcde43a8717478f1e49ab5618d0718a0ba7c839bf20889fc2	SELECT * FROM s0.egress_private_write_finalizations
F6	T	TT	CREATE FUNCTION	0	-	f1da15cb0812ad233850ac1468d2258e0c302bf20873fa219e1f4f52dc2c9521	CREATE FUNCTION r0.read_egress_private_write_finalizations() RETURNS SETOF s0.egress_private_write_finalizations LANGUAGE sql VOLATILE PARALLEL UNSAFE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $reader$SELECT p.* FROM s0.egress_private_write_finalizations AS p ORDER BY p."proofId", p."ordinal"$reader$
N6	T	TT	REVOKE	0	-	06ee8f4e4177f85f12a0e04a8d9b80a871de52a5cace01f362d740079c4c5add	REVOKE ALL ON FUNCTION r0.read_egress_private_write_finalizations() FROM PUBLIC, b3_2_table_owner
Y6	T	TT	DROP FUNCTION	0	-	eef4f24d7ea89a0a18a988f738dfe84a8d8f552e0483ddac243b2d0fe717a248	DROP FUNCTION r0.read_egress_private_write_finalizations() RESTRICT
GO6	T	TT	GRANT	0	-	36020f75981fcd3b08fd5b54eda36d5738883af156b39dd1b61eb938f0b30694	GRANT EXECUTE ON FUNCTION r0.read_egress_private_write_finalizations() TO b3_2_stage2_ordinary_fixture
UO6	T	TT	REVOKE	0	-	f0555ceb6a461e4e298bde655ff44bb423087033fbb9dc9997835b597220617e	REVOKE EXECUTE ON FUNCTION r0.read_egress_private_write_finalizations() FROM b3_2_stage2_ordinary_fixture
GM6	T	TT	GRANT	0	-	5a0f45181150b8b045f3cbe774e7662b182583c11bdda36f13faeac88d1cc1ab	GRANT EXECUTE ON FUNCTION r0.read_egress_private_write_finalizations() TO b3_2_stage2_fixture
UM6	T	TT	REVOKE	0	-	4d6c59d22cc058a6e9492c39c7ba787bd229e4a1105c994afda5bdbad4e44556	REVOKE EXECUTE ON FUNCTION r0.read_egress_private_write_finalizations() FROM b3_2_stage2_fixture
V7	VT	TT	SELECT n	0	-	36ccb3b8c13c7b5105f5050ababd24c5e57e854de7004877cd0ee95fc3e2b08d	SELECT p.* FROM s0.b32_synthetic_protected_rows AS p ORDER BY p."id"
DENY7	OM	II	!42501	0	-	64f20b6b19c8224e338bc1bc44b22c061b17c7a381abf032b06d9c02c484f7a0	SELECT * FROM r0.read_b32_synthetic_protected_rows()
A7	OM	TT	SELECT n	0	-	64f20b6b19c8224e338bc1bc44b22c061b17c7a381abf032b06d9c02c484f7a0	SELECT * FROM r0.read_b32_synthetic_protected_rows()
D7	OM	II	!42501	0	-	bd0250bf90242b5e0319b3d7326fc2066a9e13a2f805d04601569f932347c7c5	SELECT * FROM s0.b32_synthetic_protected_rows
F7	T	TT	CREATE FUNCTION	0	-	2c49e1b3cdb1f188ab65f9b75e33a5ea53b2306ec6f0422d05000f9fc798b910	CREATE FUNCTION r0.read_b32_synthetic_protected_rows() RETURNS SETOF s0.b32_synthetic_protected_rows LANGUAGE sql VOLATILE PARALLEL UNSAFE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $reader$SELECT p.* FROM s0.b32_synthetic_protected_rows AS p ORDER BY p."id"$reader$
N7	T	TT	REVOKE	0	-	0289d08f2eef9e5621bdf52b479ddaa3195cff337c8e456a4c0fac91433f04d9	REVOKE ALL ON FUNCTION r0.read_b32_synthetic_protected_rows() FROM PUBLIC, b3_2_table_owner
Y7	T	TT	DROP FUNCTION	0	-	e6079f2af08ebaab3d3614a403642a216cd69b11e5c243dd5220290f58f6aefb	DROP FUNCTION r0.read_b32_synthetic_protected_rows() RESTRICT
GO7	T	TT	GRANT	0	-	e9bd2691304ea1fb1eeb697b8863816bf5bcfc291a552ff964e2502b5e64ac67	GRANT EXECUTE ON FUNCTION r0.read_b32_synthetic_protected_rows() TO b3_2_stage2_ordinary_fixture
UO7	T	TT	REVOKE	0	-	6a6517388bab193a0ea07d54e240c3249fe8f067b4e85cd82d9017dd06fa08d7	REVOKE EXECUTE ON FUNCTION r0.read_b32_synthetic_protected_rows() FROM b3_2_stage2_ordinary_fixture
GM7	T	TT	GRANT	0	-	f881dcaebf9ab07aefd323efefe5dfb156c03c046019954cc7358566b089f25d	GRANT EXECUTE ON FUNCTION r0.read_b32_synthetic_protected_rows() TO b3_2_stage2_fixture
UM7	T	TT	REVOKE	0	-	384b670f9949c116fb24e2905475a2e0f1d21cdc43a4f4275eca6b4aa6404913	REVOKE EXECUTE ON FUNCTION r0.read_b32_synthetic_protected_rows() FROM b3_2_stage2_fixture
V8	VT	TT	SELECT n	0	-	1ca443524bcdf748899e31b8e4e4a5fa2b36ea42c9a8c077d22d4864eec20807	SELECT p.* FROM s0.b32_synthetic_protected_rows_alt AS p ORDER BY p."id"
DENY8	OM	II	!42501	0	-	cacc9fe382a39d9a73345d66ae5997eaea3f7200d79d6373dc1208317d8cc7b9	SELECT * FROM r0.read_b32_synthetic_protected_rows_alt()
A8	OM	TT	SELECT n	0	-	cacc9fe382a39d9a73345d66ae5997eaea3f7200d79d6373dc1208317d8cc7b9	SELECT * FROM r0.read_b32_synthetic_protected_rows_alt()
D8	OM	II	!42501	0	-	651b1c0bea36563427a0a17d53866dded7019e1d52158bb78be3c835e1d7a8ec	SELECT * FROM s0.b32_synthetic_protected_rows_alt
F8	T	TT	CREATE FUNCTION	0	-	7b2dd383a34f8cf463dc44d47b9ac85994e585bf516a4f2ac84c93145d1e6302	CREATE FUNCTION r0.read_b32_synthetic_protected_rows_alt() RETURNS SETOF s0.b32_synthetic_protected_rows_alt LANGUAGE sql VOLATILE PARALLEL UNSAFE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $reader$SELECT p.* FROM s0.b32_synthetic_protected_rows_alt AS p ORDER BY p."id"$reader$
N8	T	TT	REVOKE	0	-	f0822d1ce2b187380aafed2ec81d392bc258972e59072250aaaf6c371dac4a82	REVOKE ALL ON FUNCTION r0.read_b32_synthetic_protected_rows_alt() FROM PUBLIC, b3_2_table_owner
Y8	T	TT	DROP FUNCTION	0	-	312b70d23f3eec18c9c6563e5012f4a3381c10fe40e4cc18a4ac194b6e830b72	DROP FUNCTION r0.read_b32_synthetic_protected_rows_alt() RESTRICT
GO8	T	TT	GRANT	0	-	3167bc955bee1ece93b17db6041f7ce53d5207b2e849ddfe5bda75c827d90901	GRANT EXECUTE ON FUNCTION r0.read_b32_synthetic_protected_rows_alt() TO b3_2_stage2_ordinary_fixture
UO8	T	TT	REVOKE	0	-	f15ed4a107aec1e56e6fc20a3742ddd55c5dfbb3e0367d519c2da7bcdd5f86ac	REVOKE EXECUTE ON FUNCTION r0.read_b32_synthetic_protected_rows_alt() FROM b3_2_stage2_ordinary_fixture
GM8	T	TT	GRANT	0	-	b054276db1e3876ee417de124ef3805b194062bbd9d6d71f3073338e83bc3c60	GRANT EXECUTE ON FUNCTION r0.read_b32_synthetic_protected_rows_alt() TO b3_2_stage2_fixture
UM8	T	TT	REVOKE	0	-	b76975c19bd47b79b08b3baef72da44533eb844f53c10e98613d64c7ec9be08c	REVOKE EXECUTE ON FUNCTION r0.read_b32_synthetic_protected_rows_alt() FROM b3_2_stage2_fixture
V9	VT	TT	SELECT n	0	-	a9945b92cd6334693ce44d5911d3445353b71e896cf98a3e795645bd61dcf44f	SELECT p.* FROM s0.b3_2_version_registry AS p ORDER BY p."kind", p."version"
DENY9	OM	II	!42501	0	-	4644f86e555c5323a6d705a7bf6203012fe8948849a0166821d33fd3c995d926	SELECT * FROM r0.read_b3_2_version_registry()
A9	OM	TT	SELECT n	0	-	4644f86e555c5323a6d705a7bf6203012fe8948849a0166821d33fd3c995d926	SELECT * FROM r0.read_b3_2_version_registry()
D9	OM	II	!42501	0	-	4f11ad8c413e04fceed4f229eb669d4a1ecb16c1d00b0b95271dafc0da91981f	SELECT * FROM s0.b3_2_version_registry
F9	T	TT	CREATE FUNCTION	0	-	688343af34d370432ca427bc41104fa213c2cdf8be0e6e0eb6cc8728e5cbab13	CREATE FUNCTION r0.read_b3_2_version_registry() RETURNS SETOF s0.b3_2_version_registry LANGUAGE sql VOLATILE PARALLEL UNSAFE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $reader$SELECT p.* FROM s0.b3_2_version_registry AS p ORDER BY p."kind", p."version"$reader$
N9	T	TT	REVOKE	0	-	dabec4f27f137503c17fe34546a1e0c4335f728c115dc6aa80c661c3edf43ff7	REVOKE ALL ON FUNCTION r0.read_b3_2_version_registry() FROM PUBLIC, b3_2_table_owner
Y9	T	TT	DROP FUNCTION	0	-	cecfe064ddd77300da8348c5e0296e772ffa187d4abf0933bbae242d6beed11a	DROP FUNCTION r0.read_b3_2_version_registry() RESTRICT
GO9	T	TT	GRANT	0	-	19901f6451a374f9b0238904b0d5f32bca09c35d6111906fcc9b6eaecd494be8	GRANT EXECUTE ON FUNCTION r0.read_b3_2_version_registry() TO b3_2_stage2_ordinary_fixture
UO9	T	TT	REVOKE	0	-	87132f7ccdc7f40f2c1c43dca549e91df79eeba398e568fe70efed8e60eec66b	REVOKE EXECUTE ON FUNCTION r0.read_b3_2_version_registry() FROM b3_2_stage2_ordinary_fixture
GM9	T	TT	GRANT	0	-	453ca79b4275c2548f00512f2fb649d1a56cfa70a3ad5c403be43ead05e92048	GRANT EXECUTE ON FUNCTION r0.read_b3_2_version_registry() TO b3_2_stage2_fixture
UM9	T	TT	REVOKE	0	-	da1adf821ee497bada243383d255b1ad7cb9d4ac125acfd6f56cd6a68e9eb89a	REVOKE EXECUTE ON FUNCTION r0.read_b3_2_version_registry() FROM b3_2_stage2_fixture
FG0	T	TT	GRANT	0	-	fb0274c14ce07da1eeee9fe79394e9eca614054b2ecb7b878586d7b8112d6d09	GRANT EXECUTE ON FUNCTION s0.build_ordinary_gate_fixture() TO b3_2_stage2_ordinary_fixture
FU0	T	TT	REVOKE	0	-	9aac05733c21a27cefab23d74a91f3c080d919c95af36dd1f83e31a6b2025776	REVOKE EXECUTE ON FUNCTION s0.build_ordinary_gate_fixture() FROM b3_2_stage2_ordinary_fixture
FD0	O	II	!42501	0	-	77a330659db10ab589aeb301a4361b23c6e71740db12a5dce53618defe8972ee	SELECT * FROM s0.build_ordinary_gate_fixture()
FG1	T	TT	GRANT	0	-	40db31785f04bda9baf6c491982ae377f61b3fadfe3593141610e73ad151fd5b	GRANT EXECUTE ON FUNCTION s0.append_extra_plan() TO b3_2_stage2_ordinary_fixture
FU1	T	TT	REVOKE	0	-	258c1a211e5b780a9d9ef5fb11c079c61d7d2162e870b713101de5b4e3897dbf	REVOKE EXECUTE ON FUNCTION s0.append_extra_plan() FROM b3_2_stage2_ordinary_fixture
FD1	O	II	!42501	0	-	c4fbd39fbbb1e43ab17cc97c9b64f9582466ee94f0ad0acc7ae7d17e2be5baf8	SELECT * FROM s0.append_extra_plan()
FH	O	II	!42501	0	-	fd54c696d36a1e69984207f891258a7f017e59d787c2d2500ece4bb730137620	SELECT * FROM s0.b3_2_ordinary_scope_helper(NULL::uuid)
FS	T	TT	REVOKE	0	-	04cd1dbf97c720a4921c04ab8b410cfe86963c83a4f33811b1d7081546afc431	REVOKE USAGE ON SCHEMA s0 FROM b3_2_stage2_ordinary_fixture
HF	T	TT	REVOKE	0	-	77fa1606a60bc5345eb6492ea9ea65e360d81f38668b759e9c31b740f23f5a78	REVOKE EXECUTE ON FUNCTION s0.b3_2_ordinary_scope_helper(uuid) FROM b3_2_writer
DT	T	TT	DROP TRIGGER	0	-	e86b508aab8286505879f5b09c56f552899aab38bfc67965bb4192c7df427b11	DROP TRIGGER b32_proof_commit_gate ON s0.egress_private_transaction_proofs RESTRICT
DG	W	TT	DROP FUNCTION	0	-	d7cb06873d0fea6a72f224c8cede34e2d1864910f727c52260cffdb0a8a9d5bc	DROP FUNCTION s0.b32_proof_commit_gate() RESTRICT
WS	T	TT	REVOKE	0	-	309a99d72f3a291554af950e160303c114d4ed2c12ac9b8f90c8978aee676645	REVOKE USAGE ON SCHEMA s0 FROM b3_2_writer
DF	T	TT	DROP FUNCTION	0	-	443aa8bae8f5b5f6d2be77ab4ac2299b8ec8f220da9a84e30be1bd8252779b21	DROP FUNCTION s0.b3_2_ordinary_scope_helper(uuid), s0.build_ordinary_gate_fixture(), s0.append_extra_plan() RESTRICT
JSINGLE	L	TT	SELECT 1	1	jsonb?	6aa23afdce26121f11a8b6988c434bffd2e39a5dd26c852e709a5d896d253e5d	SELECT $1::jsonb::text
JPAIR	L	TT	SELECT 1	1	text[]	678e64d4c9de25346b5bfd667acb57c21083e76594c9775360cc7850fbbb23ee	SELECT a::text, b::text, a = b FROM (SELECT ($1::text[])[1]::jsonb AS a, ($1::text[])[2]::jsonb AS b) AS pair
CAT_attributes	LT	TT	SELECT n	1	name	8fe35c25e1509303d8a5cf8da76c4239930cde6f47366c65d4ad8897ed7d8aab	SELECT c.relname, c.reltype, c.relnamespace, a.attrelid, a.attnum, a.attname,\n  a.atttypid, a.attnotnull, a.atttypmod, a.attcollation, a.attisdropped, a.attacl::text,\n  t.oid, t.typname, t.typnamespace, t.typtype, t.typlen, t.typcategory, t.typcollation,\n  format_type(a.atttypid,a.atttypmod) AS formatted,\n  array_position(i.indkey::smallint[],a.attnum) AS "primaryPosition"\n  FROM pg_namespace n JOIN pg_class c ON c.relnamespace=n.oid\n  JOIN pg_type r ON r.oid=c.reltype AND r.typrelid=c.oid AND r.typtype='c'\n    AND r.typnamespace=n.oid AND r.typname=c.relname\n  JOIN pg_index i ON i.indrelid=c.oid AND i.indisprimary AND i.indisvalid AND i.indisready\n  JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0\n  LEFT JOIN pg_type t ON t.oid=a.atttypid\n  WHERE n.nspname=$1 AND c.relkind='r' AND c.relname IN (\n    'egress_management_operations','egress_private_transaction_proofs',\n    'egress_private_write_set_items','egress_private_write_set_seals',\n    'egress_private_write_consumptions','egress_private_write_finalizations',\n    'b32_synthetic_protected_rows','b32_synthetic_protected_rows_alt',\n    'b3_2_version_registry','egress_fixed_gate') ORDER BY c.relname,a.attnum
CAT_labels	LT	TT	SELECT n	1	name	ff20f33beefcd3b69894e94504223e4b5d4616379f7edea4cdb92e4b949c3353	SELECT e.enumtypid,e.enumlabel,e.enumsortorder,t.typtype,n.oid AS namespace\n  FROM pg_namespace n JOIN pg_type t ON t.typnamespace=n.oid JOIN pg_enum e ON e.enumtypid=t.oid\n  WHERE n.nspname=$1 AND t.typname='ManagementState' ORDER BY e.enumsortorder
CAT_locale	LT	TT	SELECT n	0	-	ace8e364e042ade7153b02de5c6fb33a04b0c9e50a8248127b47ea714074ea45	SELECT c.oid,c.collname,c.collprovider,c.collcollate,c.collctype,c.colliculocale,\n  pg_encoding_to_char(d.encoding) AS encoding,d.datcollate,d.datctype,d.datlocprovider\n  FROM pg_collation c CROSS JOIN pg_database d WHERE c.oid=100 AND d.datname=current_database()
CAT_mirrorRelations	LT	TT	SELECT n	1	regnamespace	c831b57412291a53e77ca1ce134dce6de723878bab8d8e6f8b2850635db9bd5a	SELECT oid,relname,relkind,relowner,relacl FROM pg_class WHERE relnamespace=$1::regnamespace
CAT_mirrorFunctions	LT	TT	SELECT n	1	regnamespace	7cac6a63dec3eaaebbc1d1d8d8037ec79bc6cd2c8a4e8e49c59d8b1027eff7c6	SELECT oid,proname FROM pg_proc WHERE pronamespace=$1::regnamespace
CAT_mirrorTriggers	LT	TT	SELECT n	1	regnamespace	f26e9282304b43ae965ec7635fa12dd12a64582ed1b984f42aa7b1de789b1dde	SELECT oid,tgfoid,tgrelid,tgname,tgisinternal FROM pg_trigger\n  WHERE tgrelid IN (SELECT oid FROM pg_class WHERE relnamespace=$1::regnamespace)
JB	L	IT	BEGIN	0	-	d85f85aa1fb0cac606e5d5ab004b27bd78e8fd5137b504e2ba5878975e620cf4	BEGIN READ ONLY
JR	L	TT	SHOW	0	-	da69ed32429a7730953ed4d9476d39925e381027a839a8eda4a77edb8389243d	SHOW transaction_read_only
ACL	LT	TT	SELECT n	1	regnamespace	1fc5865c37b07eb9589595d2d0d29d98cca01315c90efe8467f37daac0972e14	SELECT p.oid,p.pronamespace,p.proname,p.proowner,p.prorettype,p.proretset,p.proargtypes,p.prolang,p.provolatile,p.proparallel,p.prosecdef,p.proisstrict,p.proconfig,p.proacl,p.prosrc FROM pg_catalog.pg_proc p WHERE p.pronamespace=$1::regnamespace ORDER BY p.oid
TR	LT	TT	SELECT n	1	regnamespace	cbbc6e100a936be2603543b8e2b7374e6e2efabb4499c7487565a31ba8d38a87	SELECT t.oid,t.tgname,t.tgfoid,t.tgrelid,t.tgtype,t.tgenabled,t.tgisinternal,t.tgconstraint,t.tgdeferrable,t.tginitdeferred,t.tgnargs,t.tgargs FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid WHERE c.relnamespace=$1::regnamespace ORDER BY t.oid
PR	LT	TT	SELECT n	1	regnamespace	3db0565821f763410d22056c436e1fd037c2e435e8c7891952288baa1101bd3f	SELECT r.oid,p.oid,pg_catalog.has_schema_privilege(r.oid,p.pronamespace,'USAGE'),pg_catalog.has_function_privilege(r.oid,p.oid,'EXECUTE') FROM pg_catalog.pg_roles r CROSS JOIN pg_catalog.pg_proc p WHERE p.pronamespace=$1::regnamespace ORDER BY r.oid,p.oid
CK	LT	TT	SELECT n	1	regnamespace	047eec3c1f02218d5eca7584c1296b881162fa83474289eb0ebe00aedd2533ec	SELECT c.oid,c.conname,c.conrelid,c.confrelid,c.contype,c.conkey,c.confkey,c.condeferrable,c.condeferred,c.convalidated,pg_catalog.pg_get_constraintdef(c.oid) FROM pg_catalog.pg_constraint c WHERE c.connamespace=$1::regnamespace ORDER BY c.oid
PATH0	T	TT	SET	0	-	a5bef29b2b300c84ef5add790b3de24164365e3bab71f8ad9d07c8d4c598f63e	SET LOCAL search_path = pg_catalog, s0
GSO	T	TT	GRANT	0	-	dd476b8d66be54509e01b74a5ea166f43f6f1bf7b7aa3f82b36719f18155ff40	GRANT USAGE ON SCHEMA s0 TO b3_2_stage2_ordinary_fixture
GSL	T	TT	GRANT	0	-	6926993fce9a43b03503775cc6a46692eb7c92a8c2be487b473175274ccfc134	GRANT USAGE ON SCHEMA s0 TO b3_2_migrator, b3_2_stage2_ordinary_fixture, b3_2_stage2_fixture
RL	T	TT	REVOKE	0	-	7421944e556fd917b3f5bc1f5bb6f0656aaf644b594ed9a672b732483dfb6cd9	REVOKE SELECT ON s0.egress_private_transaction_proofs, s0.egress_management_operations, s0.egress_fixed_gate FROM b3_2_migrator
WG1	T	TT	GRANT	0	-	0eb3e546fe67fdf0b2c67fc88438ce76890c8b775732a84b752bb567fe4b26eb	GRANT SELECT ("id", "status", "initiatorLoginRole", "commitProofId") ON s0.egress_management_operations TO b3_2_writer
WU1	T	TT	REVOKE	0	-	30f25d66c8c4fb924c8a928f7c5266699c7d229b70604e395661a2ea4087f01c	REVOKE SELECT ("id", "status", "initiatorLoginRole", "commitProofId") ON s0.egress_management_operations FROM b3_2_writer
WG2	T	TT	GRANT	0	-	486eb50595fc1e0cda80cbe8a0aa3029d7b85fb5acdec0bf8188e73478855fba	GRANT SELECT ("id", "backendPid", "transactionId", "operationId", "phase", "sessionRole", "writerRole", "createdAt", "projectionVersion", "digestVersion", "proofSchemaVersion", "rowIdEncodingVersion", "fixtureTargets") ON s0.egress_private_transaction_proofs TO b3_2_writer
WU2	T	TT	REVOKE	0	-	84076089a9986f30e2c258a17f1d67b23319384cfe80e460665c6a656563d2ad	REVOKE SELECT ("id", "backendPid", "transactionId", "operationId", "phase", "sessionRole", "writerRole", "createdAt", "projectionVersion", "digestVersion", "proofSchemaVersion", "rowIdEncodingVersion", "fixtureTargets") ON s0.egress_private_transaction_proofs FROM b3_2_writer
WG3	T	TT	GRANT	0	-	4956f4565019b46d9aa58542f25c88d8af122cf01f070eee2d34001d096f4672	GRANT SELECT ("proofId", "ordinal", "tableId", "action", "rowId", "operationId", "oldRowExisted", "beforeImageVersion", "oldKey", "oldDigest", "newKey", "newDigest", "projectionVersion", "digestVersion", "rowIdEncodingVersion", "newPayload") ON s0.egress_private_write_set_items TO b3_2_writer
WU3	T	TT	REVOKE	0	-	af049ca865e05003399015496fd1b2e675293194a3399258b9505731857912ef	REVOKE SELECT ("proofId", "ordinal", "tableId", "action", "rowId", "operationId", "oldRowExisted", "beforeImageVersion", "oldKey", "oldDigest", "newKey", "newDigest", "projectionVersion", "digestVersion", "rowIdEncodingVersion", "newPayload") ON s0.egress_private_write_set_items FROM b3_2_writer
WG4	T	TT	GRANT	0	-	9f3f1494f3d4dcc4db98952744e2e3312c2692f0c7edd16dcaff27163fc75ee2	GRANT SELECT ("proofId", "planCount", "planDigest", "digestVersion", "sealDigestAlgorithmVersion", "sealedAt") ON s0.egress_private_write_set_seals TO b3_2_writer
WU4	T	TT	REVOKE	0	-	e240551eafef09a134929678c8529759491f970dab6c8dd3d9902d384f24e308	REVOKE SELECT ("proofId", "planCount", "planDigest", "digestVersion", "sealDigestAlgorithmVersion", "sealedAt") ON s0.egress_private_write_set_seals FROM b3_2_writer
WG5	T	TT	GRANT	0	-	186d75804be63c197945a1cf0c1f874d6273736767fb75bd696595e6842cd2e8	GRANT SELECT ("proofId", "ordinal", "tableId", "rowId", "action", "operationId", "oldDigest", "newDigest", "projectionVersion", "digestVersion", "consumedAt") ON s0.egress_private_write_consumptions TO b3_2_writer
WU5	T	TT	REVOKE	0	-	ea1fda49902be15f91bcbb3b497c2731ea91e44ddebb5930c6efbdf643829140	REVOKE SELECT ("proofId", "ordinal", "tableId", "rowId", "action", "operationId", "oldDigest", "newDigest", "projectionVersion", "digestVersion", "consumedAt") ON s0.egress_private_write_consumptions FROM b3_2_writer
WG6	T	TT	GRANT	0	-	a4c70bb280e6a4d20c760fcd1a93b4b15490efa9fcba969e32c0091f0397a130	GRANT SELECT ("proofId", "ordinal", "tableId", "rowId", "action", "actualDigest", "rowExists", "projectionVersion", "digestVersion", "finalizedAt") ON s0.egress_private_write_finalizations TO b3_2_writer
WU6	T	TT	REVOKE	0	-	0c020179b5239b7c188558568527e12200a2dfc6cd9a4f3f12c4792576019402	REVOKE SELECT ("proofId", "ordinal", "tableId", "rowId", "action", "actualDigest", "rowExists", "projectionVersion", "digestVersion", "finalizedAt") ON s0.egress_private_write_finalizations FROM b3_2_writer
WG7	T	TT	GRANT	0	-	b1fa5a84b1622ddb86be5541ec38914ea66cb556e4a000d7f67680731d9f7b24	GRANT SELECT ("kind", "version", "implementation") ON s0.b3_2_version_registry TO b3_2_writer
WU7	T	TT	REVOKE	0	-	9a1d5a9612fae00d2e7c8f3b374af61dc22e698ae332ad8728bcfc3b82abf56b	REVOKE SELECT ("kind", "version", "implementation") ON s0.b3_2_version_registry FROM b3_2_writer
WG8	T	TT	GRANT	0	-	4c849d897aa28c89ce6bedba505558e53e3d767a120d831e8326e612e35f72ac	GRANT SELECT ("id", "payload", "version") ON s0.b32_synthetic_protected_rows TO b3_2_writer
WU8	T	TT	REVOKE	0	-	6b1a6d6b1db7398ef735a2d83de17c782a3ab2776a113ef662fca15f52f16310	REVOKE SELECT ("id", "payload", "version") ON s0.b32_synthetic_protected_rows FROM b3_2_writer
WG9	T	TT	GRANT	0	-	439f4ecccc7ff81ca9fc7dd46ef69037907a23b12b01ebb105a677e825f18112	GRANT SELECT ("id", "payload", "version") ON s0.b32_synthetic_protected_rows_alt TO b3_2_writer
WU9	T	TT	REVOKE	0	-	f0d82bec2be5be711f276c894657a6fc027b57b5505fdfc00ae527f8b40e0a45	REVOKE SELECT ("id", "payload", "version") ON s0.b32_synthetic_protected_rows_alt FROM b3_2_writer
acl.roles	LT	TT	SELECT n	0	-	05ccbd27fce47cad6c2f69aaa5f108b025d83b2484457a9a861fe059e4d53d94	SELECT rolname,oid,rolcanlogin,rolsuper,rolinherit,rolcreaterole,rolcreatedb,rolreplication,rolbypassrls, pg_has_role(oid,'b3_2_table_owner','SET'),pg_has_role(oid,'b3_2_writer','SET') FROM pg_roles WHERE rolname !~ '^pg_' AND NOT rolsuper ORDER BY rolname
acl.members	LT	TT	SELECT n	0	-	02cc8b7b621644c52fcd6250d6131de85b80c44144ffcfb08a10f638e81af7dc	SELECT m.member::regrole,m.roleid::regrole,m.grantor::regrole,m.admin_option,m.inherit_option,m.set_option FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname !~ '^pg_' AND NOT r.rolsuper ORDER BY 1::text
acl.schema	LT	TT	SELECT n	0	-	ecb60a9c721db4725e7404539ad4ea23ea01e98b8df9e2cd3b4dd9ea5d07868c	SELECT n.nspname,x.grantor::regrole,x.grantee::regrole,x.privilege_type,x.is_grantable FROM pg_namespace n CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) x WHERE n.nspname IN ('r0','s0')
acl.schemaAccess	LT	TT	SELECT n	0	-	f3df0f0149e445ceab9da0703badd39fc6848d6b3ba5cb7e3e97f70836ab156d	SELECT n.nspname,r.rolname,has_schema_privilege(r.oid,n.oid,'USAGE'),has_schema_privilege(r.oid,n.oid,'CREATE') FROM pg_namespace n CROSS JOIN pg_roles r WHERE n.nspname IN ('r0','s0') AND r.rolname !~ '^pg_' AND NOT r.rolsuper
acl.function	LT	TT	SELECT n	0	-	4b3c11774ba6ff3e6630391b468888518cebdc35883feb35c0949f07ef3187ab	SELECT n.nspname,p.proname,x.grantor::regrole,x.grantee::regrole,x.privilege_type,x.is_grantable FROM pg_proc p JOIN pg_namespace n ON p.pronamespace=n.oid CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x WHERE n.nspname IN ('r0','s0')
acl.functionAccess	LT	TT	SELECT n	0	-	7f851020211ddcbad86f6687054ab72b4247c158f4c94ac6958c7192166d63ea	SELECT n.nspname,p.proname,r.rolname,has_function_privilege(r.oid,p.oid,'EXECUTE') FROM pg_proc p JOIN pg_namespace n ON p.pronamespace=n.oid CROSS JOIN pg_roles r WHERE n.nspname IN ('r0','s0') AND r.rolname !~ '^pg_' AND NOT r.rolsuper
acl.table	LT	TT	SELECT n	0	-	14a97e80d67407707130eaa1c3ea49d2652f7c34dc64b146752cb6660f9df0ee	SELECT cl.relname,x.grantor::regrole,x.grantee::regrole,x.privilege_type,x.is_grantable FROM pg_class cl CROSS JOIN LATERAL aclexplode(coalesce(cl.relacl,acldefault('r',cl.relowner))) x WHERE cl.relnamespace='s0'::regnamespace AND cl.relkind='r' AND cl.relname IN ('egress_management_operations','egress_private_transaction_proofs','egress_private_write_set_items','egress_private_write_set_seals','egress_private_write_consumptions','egress_private_write_finalizations','b32_synthetic_protected_rows','b32_synthetic_protected_rows_alt','b3_2_version_registry','egress_fixed_gate')
acl.tableAccess	LT	TT	SELECT n	0	-	0424c0d4dc93ae787869087d8b34971963b0c170e8a04dc14a0d044a36f63aad	SELECT cl.relname,r.rolname,has_table_privilege(r.oid,cl.oid,'SELECT'), has_table_privilege(r.oid,cl.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') FROM pg_class cl CROSS JOIN pg_roles r WHERE cl.relnamespace='s0'::regnamespace AND cl.relkind='r' AND cl.relname IN ('egress_management_operations','egress_private_transaction_proofs','egress_private_write_set_items','egress_private_write_set_seals','egress_private_write_consumptions','egress_private_write_finalizations','b32_synthetic_protected_rows','b32_synthetic_protected_rows_alt','b3_2_version_registry','egress_fixed_gate') AND r.rolname !~ '^pg_' AND NOT r.rolsuper
acl.columnAccess	LT	TT	SELECT n	0	-	cefe4b7c428bfd7c326233f1e01a5cb600e4c6cd2e381be4f3d9e32c0fdf08e6	SELECT cl.relname,a.attname,r.rolname,has_column_privilege(r.oid,cl.oid,a.attnum,'SELECT'), has_column_privilege(r.oid,cl.oid,a.attnum,'INSERT'),has_column_privilege(r.oid,cl.oid,a.attnum,'UPDATE'),has_column_privilege(r.oid,cl.oid,a.attnum,'REFERENCES') FROM pg_class cl JOIN pg_attribute a ON cl.oid=a.attrelid CROSS JOIN pg_roles r WHERE cl.relnamespace='s0'::regnamespace AND cl.relkind='r' AND cl.relname IN ('egress_management_operations','egress_private_transaction_proofs','egress_private_write_set_items','egress_private_write_set_seals','egress_private_write_consumptions','egress_private_write_finalizations','b32_synthetic_protected_rows','b32_synthetic_protected_rows_alt','b3_2_version_registry','egress_fixed_gate') AND a.attnum>0 AND NOT a.attisdropped AND r.rolname IN ('b3_2_stage2_ordinary_fixture','b3_2_stage2_fixture','b3_2_writer')
acl.column	LT	TT	SELECT n	0	-	4cc01c924a0c7513393c5e900fe4c4440a5fa6904e06c0f4749aed509b48e392	SELECT cl.relname,a.attname,x.grantor::regrole,x.grantee::regrole,x.privilege_type,x.is_grantable FROM pg_class cl JOIN pg_attribute a ON cl.oid=a.attrelid CROSS JOIN LATERAL aclexplode(a.attacl) x WHERE cl.relnamespace='s0'::regnamespace AND cl.relkind='r' AND cl.relname IN ('egress_management_operations','egress_private_transaction_proofs','egress_private_write_set_items','egress_private_write_set_seals','egress_private_write_consumptions','egress_private_write_finalizations','b32_synthetic_protected_rows','b32_synthetic_protected_rows_alt','b3_2_version_registry','egress_fixed_gate')
EMPTY	T	TT	SELECT 1	0	-	abba1b1d8a61444741ab76d6a04046d08d99dcdbe64e7f05edb88cca60db0d7b	SELECT NOT EXISTS (SELECT FROM s0.egress_management_operations) AND NOT EXISTS (SELECT FROM s0.egress_private_transaction_proofs)
ABSENT	T	TT	SELECT 1	0	-	1312aa512a92b9705ed3d905af9b66863b51ca45e6549eb6cc1672ac938371d9	SELECT pg_catalog.to_regnamespace('r0')
IX	LT	TT	SELECT n	1	regnamespace	9f0844da92710338b46045af2db6cdb7490bfcee595f5380524ba903a3fdb522	SELECT i.indrelid,i.indexrelid,pg_catalog.pg_get_indexdef(i.indexrelid),i.indisvalid,i.indisready FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class c ON i.indrelid=c.oid WHERE c.relnamespace=$1::regnamespace ORDER BY i.indexrelid`

// M0 §8.1. Keep the independent period and connection totals as cross-checks.
const paths = `A	01	W H0 @S Sa X @X1 Ra @R La X @redo K:g C	+	1	2	69	145
B	03	W H0 @S Sa X @X1 Ra @R C!miss	=	1	2	55	131
C1	05	W H0 @S Sa X @X1 K!scope Ea @R C!miss	=	1	2	56	132
C2	07	W H0 X @S Sa K:g @KS Ra @R La @L1 C:g	+	1	2	68	144
C3-rollback	09	W @S Sa H0 X K:g @KS Ra @R La @L1 C	=	1	2	68	144
C3-release	11	W @S Sa H0 X K:g @KS La @L1 C:d	+	1	2	56	132
C4	13	W H0 @S Sa X @X1 La @L1 C!scope	=	1	2	55	131
C5	15	W H0 @S Sa X @X1 K:g @KS Ra @R C!miss	=	1	2	67	143
D-rollback	17	W @S Sa H0 @queued Ra @R K La C	=	1	2	56	132
D-no-rollback	19	W @S Sa H0 @queued K!miss ZE	=	1	2	43	119
E-main	21	U I W H:reverse @head P:a P:b S @S Sa X!partial Ea @R Z	=	3	4	129	281
E-alt	23	U I W H:reverse @head P:a P:b S @S Sa X!partial Ea @R Z	=	3	4	129	281
E-positive-main	25	W H:b @head P:max S @sealed X:e @X1 C:g	max	1	2	42	118
E-positive-alt	27	W H:b @head P:max S @sealed X:e @X1 C:g	max	1	2	42	118
F1	29	W H @head P:f S X @S Sf K:g Rf Lf @R Sp P!dup Ep Lp @R2 C:g	+	1	2	61	137
F2	31	W FB @S Sf K:g Rf Lf @R FA:f @append C!count	=	1	2	44	120
F-extra	33	W H0 X K:g @S Sa Ra @R C	+	1	2	45	121
5B-M	35	Mseed W MH @head MU:m @updated C!empty	=	2	2	35	124
probe1	002	T0 PH PP:a Q Z	=	1	2	21	97
probe2	003	T0 PH PP:a Q PP:b Q C	1/2	1	2	34	110
probe3	004	T0 PH PP:a Q PP!null ZE Next T0 PH PP:a Q PP!key ZE	=,=	2	3	44	158`

export const events = Object.freeze([
  'gate_enter',
  'gate_done',
  'gate_head_source_ok',
  'gate_3_empty',
  'gate_4_phase_check',
  'gate_5_seal_read',
  'gate_5_decl_count_mismatch',
  'gate_6_enter',
  'gate_6_evidence_missing',
  'gate_6_scope_check',
  'gate_6_scope_mismatch',
  'gate_6_scope_pass',
  'scope_read_enter',
  'scope_read_done',
  'gate_7_enter',
  'gate_7_read_finalization',
  'gate_7_count_main',
  'gate_7_count_alt',
  'gate_7_read_main',
  'gate_7_read_alt',
  'gate_7_count_deleted_main',
  'gate_7_count_deleted_alt',
  'prepare_repeat',
  'prepare_plan_bound_check',
  'prepare_seal_read',
  'prepare_plan_insert',
  'mirror_append_one',
  'execute_row_count',
  'execute_counted',
  'row_before',
  'row_after',
  'consumed_one',
  'finalized_one',
  'b32_a3_commit_update_verified',
])

const registry = new Map()
const digest = text => createHash('sha256').update(text).digest('hex')
function requireTemplate(ok) {
  if (!ok) throw new Error('E_VECTOR')
}
for (const row of dictionary.split('\n')) {
  const [id, roles, states, terminal, count, params, hash, raw] = row.split('\t')
  const sql = raw.replaceAll('\\n', '\n')
  const types = params === '-' ? [] : params.split(',')
  requireTemplate(!registry.has(id) && digest(sql) === hash && !sql.includes(';') &&
    types.length === Number(count) && Math.max(0, ...Array.from(sql.matchAll(/\$(\d+)/gu), m => Number(m[1]))) === types.length)
  registry.set(id, Object.freeze({ id, roles, states, terminal, types: Object.freeze(types), hash, sql }))
}
requireTemplate(registry.size === 218)
export const admission = 'ID TIME PATH S0 Q0 S1 Q1 S2 Q2 S3 Q3 S4 Q4'
export const roles = Object.freeze({
  O: 'b3_2_stage2_ordinary_fixture', M: 'b3_2_stage2_fixture', L: 'b3_2_migrator',
  T: 'b3_2_table_owner', W: 'b3_2_writer',
})
const errors = {
  'K!scope': 'PZ004/set_mismatch', 'K!miss': 'PZ004/set_mismatch',
  'C!scope': 'PZ004/set_mismatch', 'C!miss': 'PZ004/set_mismatch',
  'C!count': 'PZ004/set_mismatch', 'C!empty': 'PZ004/empty_plan',
  'P!dup': 'PZ002/plan_state', 'X!partial': 'PZ003/consumption_mismatch',
  'PP!null': '23502/rowId', 'PP!key': '23505/b32_plan_proof_table_row_key',
}
const gate = [1, 3, 5, 6, 8, 10, 13, 14, 12, 15, 16, 17, 19, 2]
const missing = [1, 3, 5, 6, 8, 9]
const mismatch = [1, 3, 5, 6, 8, 10, 13, 14, 11]
const execute = [30, 32, 31, 33, 28, 29]
const sequences = {
  'K:g': gate, 'C:g': gate, 'C:d': gate,
  'K!scope': mismatch, 'C!scope': mismatch, 'K!miss': missing, 'C!miss': missing,
  'C!count': [1, 3, 5, 6, 7], 'C!empty': [1, 3, 4], 'P:f': [24, 25, 26],
  'P!dup': [23], 'FA:f': [27], 'X:e': execute, 'X!partial': [...execute, 28], 'MU:m': [34],
}
export function notices(token, scenario, build, oid) {
  requireTemplate(Number.isInteger(oid) && oid > 0 && oid <= 4294967295)
  if (build === 'original' && token !== 'MU:m') return []
  const alt = scenario.endsWith('-alt')
  return (sequences[token] ?? []).map((n, i) => {
    const name = events[(alt && (n === 17 || n === 19) ? n + 1 : n) - 1]
    if (n === 13 || n === 14) return name + ' read t t'
    if (n <= 22) return name + ' ' + oid + (scenario === '5B-M' ? ' t t f t' : ' t t t f')
    if (n >= 28 && n <= 33) return name + (i === 6 ? ' 2 zero ' : ' 1 one ') + (alt ? 'alt' : 'main')
    return name
  })
}

const specs = new Map(paths.split('\n').map(line => {
  const [scenario, slot, program, outcome, writes, reads, count, total] = line.split('\t')
  return [scenario, { slot, program, outcome, writes, reads, count, total }]
}))
export const scenarios = Object.freeze([...specs.keys()])
const readers = 'BD A1 A2 A3 A4 A5 A6 A7 A8 A9 BD'
const direct = 'V1 V2 V3 V4 V5 V6 V7 V8 V9 V_FIXED_GATE'
const post = 'RO VB RT VB ' + direct.split(' ').join(' VB ') + ' VB C'
const macros = {
  W: 'B BD XI BD', H0: 'H @head P S', T0: 'B BD RT BD XI BD', Q: 'BD ' + direct + ' BD',
  U: 'W H:b @head P:max S @sealed X:e @X1 C:g', I: 'W H:a @head P:insert S @sealed X:e @X1 C:g',
  Mseed: 'W MS C',
}
function expand(program) {
  return program.split(' ').flatMap(word => {
    if (word.startsWith('@')) return readers.split(' ').map(token => ({ token, snapshot: word }))
    return Object.hasOwn(macros, word) ? expand(macros[word]) : [{ token: word }]
  })
}
const a = 'v1:uuid:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const b = 'v1:uuid:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const uuid = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
function parameters(token, scenario) {
  if (token === 'ACL' || token === 'PR') return ['s0']
  const tableId = 'synthetic_protected_rows' + (scenario.endsWith('-alt') ? '_alt' : '')
  const entry = (rowId, action) => ({ tableId, rowId, action })
  const head = (...targets) => JSON.stringify(targets)
  switch (token) {
    case 'MH': case 'MU:m': return [uuid]
    case 'H': case 'H:a': return [head(entry(a, 'INSERT'))]
    case 'H:b': return [head(entry(b, 'UPDATE'))]
    case 'H:reverse': return [head(entry(b, 'UPDATE'), entry(a, 'UPDATE'))]
    case 'PH': return [uuid, head(entry(a, 'INSERT'), entry(b, 'INSERT'))]
    case 'PP:a': return [uuid, '1', a, a]
    case 'PP:b': return [uuid, '2', b, b]
    case 'PP!null': return [uuid, '2', null, b]
    case 'PP!key': return [uuid, '2', a, a]
    case 'P': case 'P:f': case 'P!dup': return [tableId, 'INSERT', a, '{}', '1', '1', '1']
    case 'P:a': case 'P:b': case 'P:max': case 'P:insert': {
      const kind = token.slice(2)
      const payload = { a: 'ordinary-after', b: 'edge-after', max: 'edge-max', insert: 'ordinary-before' }[kind]
      return [tableId, kind === 'insert' ? 'INSERT' : 'UPDATE', kind === 'b' || kind === 'max' ? b : a,
        JSON.stringify({ e: payload }), '1', '1', '1']
    }
    default: return []
  }
}


// Generate capabilities only for complete registered programs. No caller SQL or bindings.
function connection(scenario, build, purpose, login, commands, oid) {
  let state = 'I', role = login, savepoint = null
  const program = [...expand(admission), ...commands]
  const steps = program.map(({ token, snapshot }, index) => {
    const id = token.split(/[!:]/u)[0]
    const spec = registry.get(id)
    const params = parameters(token, scenario)
    requireTemplate(spec && (spec.roles === 'ALL' || spec.roles.includes(role) ||
      (purpose === 'V' && spec.roles.includes('V'))) && spec.states[0] === state &&
      spec.types.length === params.length && params.every((p, i) => typeof p === 'string' || (p === null && spec.types[i].endsWith('?'))))
    const error = errors[token] ?? (spec.terminal === '!42501' ? '42501/insufficient_privilege' : null)
    const after = error && id !== 'C' && state === 'T' ? 'E' : spec.states[1]
    const step = Object.freeze({ ...spec, scenario, build, purpose, login, role, token, snapshot, ordinal: index + 1,
      before: state, after, savepoint, error, params: Object.freeze(params), next: program[index + 1]?.token ?? null,
      notices: Object.freeze(notices(token, scenario, build, oid)), observed: token === 'C:d' && build === 'event' })
    if (id === 'RT') role = 'T'
    if (id === 'RW') role = 'W'
    if (id === 'RST' || after === 'I') role = login
    if (spec.terminal === 'SAVEPOINT') savepoint = spec.sql.split(' ').at(-1)
    if (spec.terminal === 'RELEASE' || spec.sql.startsWith('ROLLBACK TO')) {
      requireTemplate(savepoint && spec.sql.endsWith(' ' + savepoint))
    }
    if (spec.terminal === 'RELEASE' || after === 'I') savepoint = null
    state = after
    return step
  })
  requireTemplate(state === 'I')
  return Object.freeze(steps)
}

export function plan(scenario, build, oid) {
  const spec = specs.get(scenario)
  requireTemplate(spec && (build === 'original' || (build === 'event' && !scenario.startsWith('probe'))))
  const login = scenario === '5B-M' ? 'M' : scenario.startsWith('probe') ? 'L' : 'O'
  const programs = spec.program.split(/ Next |(?<=^U|^U I|^Mseed) /u)
  const writers = programs.map((program, i) => connection(scenario, build, 'W' + i, login, expand(program), oid))
  const verifier = connection(scenario, build, 'V', 'L', expand(Array(+spec.reads).fill(post).join(' ')), oid)
  const count = writers.reduce((n, w) => n + w.length, 0)
  requireTemplate(writers.length === +spec.writes && count - writers.length * 13 === +spec.count && count + verifier.length === +spec.total)
  return { writers, verifier }
}

const numbers = prefix => Array.from({ length: 9 }, (_, i) => prefix + (i + 1)).join(' ')
const maintenance = {
  catalog: 'B BD RT BD ACL PR C',
  revoke: 'B BD RT BD ' + numbers('UO') + ' C',
  deny: numbers('DENY'),
  cleanup: 'B BD RT BD URO ' + numbers('Y') + ' DR C',
  helpers: 'B BD RT BD FG0 FG1 C',
  ungrant: 'B BD RT BD FU0 FU1 C',
  forbidden: 'FD0 FD1 FH',
}
export function aclPlan(name, oid) {
  requireTemplate(Object.hasOwn(maintenance, name))
  const login = ['deny', 'forbidden'].includes(name) ? 'O' : 'L'
  return connection('F2', 'original', name, login, expand(maintenance[name]), oid)
}


export function emergency(step, reason) {
  requireTemplate(step.id === 'C' && reason === 'unsent')
  const rollback = registry.get(step.before === 'T' ? 'Z' : 'ZE')
  requireTemplate(rollback.roles.includes(step.role))
  return Object.freeze({ ...step, ...rollback, token: rollback.id, next: null, error: null,
    observed: false, notices: Object.freeze([]), after: 'I', ordinal: step.ordinal + 1 })
}
export function unexpectedPrepare(oid) {
  const words = specs.get('F1').program.replace('P!dup Ep Lp @R2 C:g', 'P:f @unexpected Lp C:g')
  return connection('F1', 'event', 'W0', 'O', expand(words), oid)
}
