# B3-2 第二阶段 DDL v0.2 函数与触发器 SQL 附录 v0.18 R2（定向修订候选）

> 2026-12-14 · 仅设计。R1 复核已归档。R2 待双模型独立复核与项目主人裁定。PostgreSQL 16.15 实测 0 项，DDL 未冻结，第二阶段第 2 批未授权。
>
> R2 设计起点 `main / 871c2e3d82bada3575d721c77239ed232eb3d25d`。继承 [R1](B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.18-统一整合稿.md) Blob `64bdc614008d93790510998b218a5919fef95649`。本次引用修正基于 `f3c2a4523012d03804cc6ac283dd35ab9c15a810`。差异及离线证据见 [R2 修订实施基线](2026-12-14-B3-2-第二阶段DDL-v0.18-R2修订实施基线.md)。
>
> 规范基准为 [v0.19 合同](2026-12-11-B3-2-第二阶段P0设计合同-v0.19.md)，Blob `b30913ed546ccff9f6472caf03567586583e28ec`。结构来源为 [第一批迁移](../../prisma/b3-2-isolated/migrations/20261208231500_coordination_foundation/migration.sql) 和 [精确 SQL v0.1](2026-12-12-B3-2-第二阶段DDL设计交付物-v0.2-精确SQL附录-v0.1.md)。

## 1. 范围和合同同步

本文与[v0.20 合同候选](2026-12-14-B3-2-第二阶段P0设计合同-v0.20-修订候选.md)配套。正式装配仅按 §2.2.1 取块。只读比较、探针和事务场景均不进入迁移。v0.19 与 R1 原件保留。下文沿用的 v0.19 引用限未变条款，冲突处按以下候选差异送审。

§1.2 重登记内部 helper、两条边、签名与 ACL，详见 §3、§4.14.4、§4.19.6。两项策略**待项目主人确认**。B1 暂按合同候选 §4.1 方案 A 演示普通 status 不变和 MANAGEMENT_C 窄转换。B2 暂按 §3 方案 A 演示同写入 XID 防御。§4.18.2、§4.21.3 及最终验收均以所选策略为条件。§12 原连接和未知结果协议不变。

本稿 23 个 public PL/pgSQL 定义和第一批继承的 `b32_reject_mutation()` 组成 24 个正式例程。探针单独封存。

## 2. 固定函数登记与共同属性

以下签名和授权边界逐字承接 v0.19 §1.2。所有固定入口均为 LANGUAGE plpgsql VOLATILE PARALLEL UNSAFE SECURITY DEFINER，并固定 SET search_path = pg_catalog, pg_temp。所有应用对象和应用函数调用均显式 public. 限定；不使用动态 SQL，不依赖调用者 search_path。

**协议文本的固定排序规则边界（v0.15 W4 收敛）。** proof-head/prepare 的 tableId、action、rowId 和 TEXT 版本入参属于协议字面量，不允许由数据库默认语言排序或调用者传入的非确定性 collation 改变判定。proof-head 的 rowId 正则和同表去重的标量比较两侧均显式使用 `COLLATE pg_catalog."C"`；prepare 的六个 TEXT 入参（tableId/action/rowId/before_image/projection/digest version）与 p_case 在函数体内显式绑定 C，协议文本 SQL 正则两侧显式绑定 C。W4 修复 plan BEFORE INSERT guard 对 fixtureTargets 中 rowId 的正则检查，左右两侧均显式使用 `COLLATE pg_catalog."C"`。

A2 的协议文本列清单为：proof.phase/sessionRole/writerRole；operations.initiatorLoginRole；plan.tableId/action/rowId/oldKey/newKey；consumption.tableId/action/rowId；finalization.tableId/action/rowId；version_registry.kind/implementation，共 17 列。fixtureTargets 是 JSONB，不计入列级 collation 清单；其 JSONB 提取文本在 proof-head/plan guard 中按固定 C 环境解释，涉及正则的 rowId 检查显式 C。环境与列清单按 §4.19.8 分阶段核对：空库 0 列、第一批历史前缀仅 proof.phase、第二阶段目标态完整 17 列。三个阶段都核 UTF8/C，最终列的 database default/C 均须 deterministic。前后结构各匹配本阶段 manifest。


| 固定入口 | 精确参数与返回值 | Owner | 唯一登录 grantee | 本版函数体 |
|---|---|---|---|---|
| public.b3_2_ordinary_proof_head_fixture | (p_targets pg_catalog.jsonb) RETURNS pg_catalog.uuid | b3_2_writer | b3_2_stage2_ordinary_fixture | **本版完成** |
| public.b3_2_ordinary_prepare_fixture | (p_table_id pg_catalog.text, p_action pg_catalog.text, p_row_id pg_catalog.text, p_new_payload pg_catalog.jsonb, p_before_image_version pg_catalog.text, p_projection_version pg_catalog.text, p_digest_version pg_catalog.text) RETURNS pg_catalog.int8 | b3_2_writer | b3_2_stage2_ordinary_fixture | **本版完成** |
| public.b3_2_ordinary_seal_fixture | () RETURNS pg_catalog.uuid | b3_2_writer | b3_2_stage2_ordinary_fixture | **本版完成** |
| public.b3_2_ordinary_execute_fixture | () RETURNS pg_catalog.void | b3_2_writer | b3_2_stage2_ordinary_fixture | **本版完成** |
| public.b3_2_operation_fixture_seed | () RETURNS pg_catalog.uuid | b3_2_table_owner | b3_2_stage2_fixture | **本版完成** |
| public.b3_2_operation_frozen_fixture_seed | () RETURNS pg_catalog.uuid | b3_2_table_owner | b3_2_stage2_fixture | **本版完成** |
| public.b3_2_managec_proof_head_fixture | (p_operation_id pg_catalog.uuid) RETURNS pg_catalog.uuid | b3_2_writer | b3_2_stage2_fixture | **本版完成** |
| public.b3_2_operation_fixture_commit_probe | (p_operation_id pg_catalog.uuid) RETURNS pg_catalog.void | b3_2_writer | b3_2_stage2_fixture | **本版完成** |
| public.b3_2_operation_fixture_negative_probe | (p_operation_id pg_catalog.uuid, p_case pg_catalog.text, p_stale_proof_id pg_catalog.uuid DEFAULT NULL) RETURNS pg_catalog.void | b3_2_writer | b3_2_stage2_fixture | **本版完成** |
| public.b3_2_operation_fixture_immutable_probe | (p_operation_id pg_catalog.uuid) RETURNS pg_catalog.void | b3_2_table_owner | b3_2_stage2_fixture | **本版完成** |
| public.b3_2_operation_fixture_identity_probe | (p_operation_id pg_catalog.uuid) RETURNS pg_catalog.void | b3_2_table_owner | b3_2_stage2_fixture | **本版完成** |
| public.b3_2_operation_fixture_terminal_probe | (p_operation_id pg_catalog.uuid) RETURNS pg_catalog.void | b3_2_writer | b3_2_stage2_fixture | **本版完成** |

只有 negative_probe.p_stale_proof_id 有 DEFAULT NULL。不得给其他入口增加默认参数、重载、可变参数或额外公开辅助函数。production_function_allowlist 本批为空。

### 2.1 共同函数定义属性

函数定义采用以下固定属性：

~~~text
LANGUAGE plpgsql
VOLATILE
PARALLEL UNSAFE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
~~~

- 所有 12 个固定入口均显式写出以上属性，不依赖 PostgreSQL 默认值。
- current_user 在入口函数体内是该函数的 owner；session_user 保留真实登录角色。两者不得互相替代。
- 所有对象引用都用 public.<object>；内建函数显式使用 pg_catalog.<function>。
- 函数体不得执行 SET ROLE、修改角色成员、修改 ACL、创建对象或变更任何 GUC。
- 函数体不得使用 EXECUTE、format()、动态表名、动态列名、RULE、ON CONFLICT、吞异常后继续或客户端提供的 proofId。
- 业务错误用合同登记的自定义 SQLSTATE 与固定 message。不得把 PZ 标签拼进 DETAIL/HINT，也不得把输入值、行值、ID、payload 或底层原始错误消息写进诊断。
- 函数体 SHA-256 在 PG16.15 的最终目录定义上生成；本附录源码字节、Git Blob 和 pg_get_functiondef 输出是三种不同对象，不得互相代替。
- **版本字面量只有一个来源。** 守卫侧写入的固定字面量（proof 头的四类版本 `:= 1`）与 registry 登记版本必须同批次升版；入口与提交门按存储值动态查 registry，守卫按字面量直接拒绝。本批两份都是 v1，升版时必须同时改字面量、registry 与 A2 断言，否则会出现「门接受、守卫先拒」的分裂。

### 2.1.1 B0 受控置备与准入

B0 为独占一次性集群的 bootstrap superuser `postgres`，按实际 OID 固定。第一批 `test-foundation.mjs` 只建立 L、T、W、五个既有测试登录和 L→T。B0 候选从干净镜像重放相同初始责任，再明确创建两个第二批 fixture 登录并建立 T→W，禁止假定历史阶段或 Runner 已补这些差分。已有第一批账本用例也从本 B0 置备的独立实例生成，之后才加载合法历史。

| 主体 | LOGIN | 身份来源及运行授权 |
| --- | --- | --- |
| B0 postgres | 是 | 镜像 bootstrap，独立本机置备与销毁控制，不向 Runner、fixture 或生产代表交付 |
| L migrator | 是 | B0 建，库及账本 owner，public USAGE/CREATE，核心目标校验 EXECUTE，沿两边可 SET；无新增业务 DML |
| T table_owner / W writer | 否 | B0 建。T 持 public，W 永久 public USAGE，CREATE 只在 §2.2 中间态 |
| O ordinary fixture / M managec fixture | 是 | B0 单例建，CONNECT、public USAGE，无 TEMP/CREATE、成员边和直接表权限，正式函数执行权限由 §2.2.1 部署 |
| P 五个既有生产登录代表 | 是 | 在隔离库仅复制第一批 CONNECT/public USAGE，用独立一次性凭据，第二批函数、表、参数及特权切换权限为零 |

十个命名角色全部 NOINHERIT、NOSUPERUSER、NOCREATEDB、NOCREATEROLE、NOREPLICATION、NOBYPASSRLS。B0 在隔离建连入口尚锁闭时执行固定角色块，再经受控注入接口分别设置一次性登录凭据。正文模板不携带明文，禁止把密码、原生格式串及接收缓冲写入日志。角色初始密码为 NULL，正式入口只有在所有凭据与目标 ACL 验收完成且置备阶段退出后才可建连。

~~~sql
CREATE ROLE b3_2_migrator LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE b3_2_table_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE b3_2_writer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE b3_2_stage2_ordinary_fixture LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE b3_2_stage2_fixture LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE b3_2_web LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE b3_2_worker LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE b3_2_adapter LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE b3_2_verifier LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE b3_2_fake_gateway LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

GRANT b3_2_table_owner TO b3_2_migrator WITH SET TRUE, INHERIT FALSE, ADMIN FALSE GRANTED BY postgres;
GRANT b3_2_writer TO b3_2_table_owner WITH SET TRUE, INHERIT FALSE, ADMIN FALSE GRANTED BY postgres;
~~~

下块使用第一批测试库名，实际环境限定名由封存输入给定，模板标识据该输入一次性渲染。CREATE DATABASE 在 B0 独立连接、事务外执行。原目标标记由 B0 在开放建连前按可信生命周期记录以同库 OID 绑定，标记 DDL 和渲染指纹按 §4.19.11 封存。B0 随后连接新库，复验库 OID 后执行库 ACL 和 schema/default ACL 块。

~~~sql
CREATE DATABASE yiling_b3_2_foundation WITH OWNER b3_2_migrator TEMPLATE template0
  ENCODING 'UTF8' LOCALE_PROVIDER libc LC_COLLATE 'C' LC_CTYPE 'C';
~~~

~~~sql
SET ROLE b3_2_migrator;
REVOKE ALL ON DATABASE yiling_b3_2_foundation FROM PUBLIC;
GRANT CONNECT ON DATABASE yiling_b3_2_foundation
  TO b3_2_stage2_ordinary_fixture, b3_2_stage2_fixture, b3_2_web, b3_2_worker,
     b3_2_adapter, b3_2_verifier, b3_2_fake_gateway;
RESET ROLE;

ALTER SCHEMA public OWNER TO b3_2_table_owner;
SET ROLE b3_2_table_owner;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO b3_2_migrator;
GRANT USAGE ON SCHEMA public TO b3_2_writer, b3_2_stage2_ordinary_fixture, b3_2_stage2_fixture,
  b3_2_web, b3_2_worker, b3_2_adapter, b3_2_verifier, b3_2_fake_gateway;
ALTER DEFAULT PRIVILEGES GRANT SELECT ON TABLES TO b3_2_migrator;
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
RESET ROLE;

SET ROLE b3_2_writer;
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
RESET ROLE;

GRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system() TO b3_2_migrator;
~~~

- **官方文档与版本实现。** [PostgreSQL 16 ALTER SCHEMA](https://www.postgresql.org/docs/16/sql-alterschema.html) 要求变更者拥有 schema、能 SET ROLE 到新属主，并写明新属主须有数据库 CREATE。文档另说明超级用户自动具备相关权限。REL_16_15 的 [AlterSchemaOwner_internal 的属主与权限检查](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/commands/schemacmds.c#L385-L406) 在属主实际变更时，以 `GetUserId()` 检查现属主资格及切换至 `newOwnerId` 的能力。库级 `object_aclcheck` 也传入 `GetUserId()`，此处未用新属主 ID 检查 CREATE。
- **本稿执行身份与证据边界。** B0 超级用户登录，切 L 处理库 ACL 后 RESET ROLE，由 B0 执行 ALTER SCHEMA，再切 T 设置 schema 权限。候选据源码推导 T 无库级 CREATE 也可完成这次转移，保留 R2 删除 R1 临授与配对撤销的设计。该判断只有源码依据，PG16.15 尚未实测。若正控失败，保留首错并停止装配，不自动补权。T 的 public schema 内创建能力另计，§2.2 的 W 临时 schema CREATE 仍须按原序撤销。
- **失败清理与取证。** 建库独立执行。上块从 SET ROLE L 到最后一条 GRANT 由同一 B0 连接在一个显式事务内执行，核原 session、RESET 后身份、库及 schema OID/owner、成员图、库 ACL 原值与有效权后才提交。已知失败整块回滚，失败或结果不确定均保持入口关闭、按归属销毁实例并核无残留，禁止逐句自动提交或复用。A1 步骤 0 在原 L 切角前重验 T 库 CREATE 及其 grant option 均假。独立变体各仅留 CREATE、带 grant option、经 PUBLIC 生效，均须 `PZ001/fixture_role_missing`，无后续装配。正控为无临授转移成功并保持无残权。PG16.15 结果待测。
- 成员边的 grantor 为 B0，库 CONNECT 的 grantor 为 L，public 显式授予的 grantor 为 T，各 default ACL 授予者为对象未来创建者。每项直接及有效权限、grant option、NULL/空态按上述模板查验。T 全局表默认 ACL 为 T 七项普通权限及 T→L SELECT，T 与 W 的全局例程默认分别为自身普通 EXECUTE，均无 PUBLIC。其他项目 default ACL 为零，系统项由独立镜像冻结。
- 干净置备对 `pg_parameter_acl` 和 `pg_db_role_setting` 均要求全集为空。各独立会话的受控启动选项来自已冻结 Runner/置备环境，`session_replication_role=origin`。禁止为 L/T/W/O/M/P 补参数权以消除拒权。B0 身份与基线报告、渲染模板、阶段、grantor 和清理责任在原调用登记。
- A1 步骤 0 严格位于第一条切角色与第二批 DDL 之前。原 L→L 先验目标、B0 模板及实际角色快照。`preflight_fixture_roles` 在服务端只读匿名块安全解析角色 OID，存在后才核 §4.19.6 成员图、属性、CONNECT/USAGE、无 TEMP/CREATE、实际 table/column/routine 及参数有效权上界。阶段变化只允许已存在的批准入口，缺角色、错边或越权优先报 `PZ001/fixture_role_missing`，目录读取故障按合同记录原生码。随后才读历史和验阶段目录，禁止把第一批 bootstrap 的 L→T 结果外推到 T→W。验收用例分别只缺 O、M、T→W 或改一个成员选项/授权者，并记录零第二批 DDL。
- 用例权限逆序收敛。先停放行并按 §4.21.4 处置原连接，再在有明确终止的变体撤 probe EXECUTE 并复拒、撤 USAGE、删一次性对象。正式部署内的 W 临时 CREATE 和门绑定授权必须先回收，才准提交。整实例确认归属后用合同 §13 的唯一动作销毁，库、登录、两条边和默认权限随该独占实例消失。未知提交的原连接零追加 SQL，仅用既定销毁通道，禁止复用置备。 [第一批 bootstrap](../../scripts/b3-2-isolated/test-foundation.mjs#L33-L49) · [PG16 GRANT](https://www.postgresql.org/docs/16/sql-grant.html)

**原 L 的 preflight_fixture_roles 匿名块。** 在原连接核 L→L 后执行下列固定模板，检查身份属性、成员图、权限上界与精确调用集合。已有入口以 §2 全限定参数签名组成 O/M 分别的允许上界，从 `to_regprocedure` 安全解析，缺对象在前置不判错，空 OID 不产生允许项。实际查询从全部目录独立取全集，匹配层在 §4.19.10 阶段门核足量。非系统任一未批准 routine 的有效 EXECUTE 或任何再授权、任何业务表/列/序列权限、额外 schema USAGE/CREATE 均抛同一固定 PZ。实际首错为 `PZ001/fixture_role_missing`，标签覆盖权限越界。未直接授予也要检查 PUBLIC 等有效路径。仅当两 fixture 均无该额外例程的有效 EXECUTE 及再授权且其他检查全过，才由后续目录全集门拒绝额外对象。

~~~sql
DO $fixture_preflight$
DECLARE
  login_name pg_catalog.name;
  fixture_oid pg_catalog.oid;
  approved pg_catalog.oid[];
  role_l CONSTANT pg_catalog.oid := pg_catalog.to_regrole('b3_2_migrator');
  role_t CONSTANT pg_catalog.oid := pg_catalog.to_regrole('b3_2_table_owner');
  role_w CONSTANT pg_catalog.oid := pg_catalog.to_regrole('b3_2_writer');
  role_b0 CONSTANT pg_catalog.oid := pg_catalog.to_regrole('postgres');
BEGIN
  IF session_user <> 'b3_2_migrator' OR current_user <> session_user THEN
    RAISE EXCEPTION USING ERRCODE = 'insufficient_privilege', MESSAGE = 'preflight fixture identity';
  END IF;
  IF role_l IS NULL OR role_t IS NULL OR role_w IS NULL OR role_b0 IS NULL OR EXISTS (
    WITH expected(member, roleid, grantor, admin_option, inherit_option, set_option) AS (
      VALUES (role_l, role_t, role_b0, false, false, true),
             (role_t, role_w, role_b0, false, false, true)
    ), actual AS (
      SELECT m.member, m.roleid, m.grantor, m.admin_option, m.inherit_option, m.set_option
      FROM pg_catalog.pg_auth_members m
      WHERE m.member IN (role_l, role_t, role_w) OR m.roleid IN (role_l, role_t, role_w)
    )
    (SELECT * FROM expected EXCEPT ALL SELECT * FROM actual)
    UNION ALL
    (SELECT * FROM actual EXCEPT ALL SELECT * FROM expected)
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'fixture_role_missing';
  END IF;
  IF pg_catalog.has_database_privilege(role_t, pg_catalog.current_database(), 'CREATE')
     OR pg_catalog.has_database_privilege(role_t, pg_catalog.current_database(), 'CREATE WITH GRANT OPTION') THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'fixture_role_missing';
  END IF;
  FOREACH login_name IN ARRAY ARRAY[
    'b3_2_stage2_ordinary_fixture','b3_2_stage2_fixture'
  ]::pg_catalog.name[] LOOP
    fixture_oid := pg_catalog.to_regrole(login_name::pg_catalog.text)::pg_catalog.oid;
    IF fixture_oid IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'fixture_role_missing';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_roles r
      WHERE r.oid = fixture_oid AND r.rolcanlogin AND NOT r.rolinherit
        AND NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
    ) OR EXISTS (
      SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.member = fixture_oid OR m.roleid = fixture_oid
    )
      OR NOT pg_catalog.has_database_privilege(fixture_oid, pg_catalog.current_database(), 'CONNECT')
      OR pg_catalog.has_database_privilege(fixture_oid, pg_catalog.current_database(), 'TEMP,CREATE,CONNECT WITH GRANT OPTION')
      OR NOT pg_catalog.has_schema_privilege(fixture_oid, 'public', 'USAGE')
      OR pg_catalog.has_schema_privilege(fixture_oid, 'public', 'CREATE,USAGE WITH GRANT OPTION')
      OR pg_catalog.has_parameter_privilege(fixture_oid, 'session_replication_role', 'SET,ALTER SYSTEM')
    THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'fixture_role_missing';
    END IF;
    IF login_name = 'b3_2_stage2_ordinary_fixture' THEN
      approved := ARRAY[
        pg_catalog.to_regprocedure('public.b3_2_ordinary_proof_head_fixture(jsonb)')::pg_catalog.oid,
        pg_catalog.to_regprocedure('public.b3_2_ordinary_prepare_fixture(text,text,text,jsonb,text,text,text)')::pg_catalog.oid,
        pg_catalog.to_regprocedure('public.b3_2_ordinary_seal_fixture()')::pg_catalog.oid,
        pg_catalog.to_regprocedure('public.b3_2_ordinary_execute_fixture()')::pg_catalog.oid
      ];
    ELSE
      approved := ARRAY[
        pg_catalog.to_regprocedure('public.b3_2_operation_fixture_seed()')::pg_catalog.oid,
        pg_catalog.to_regprocedure('public.b3_2_operation_frozen_fixture_seed()')::pg_catalog.oid,
        pg_catalog.to_regprocedure('public.b3_2_managec_proof_head_fixture(uuid)')::pg_catalog.oid,
        pg_catalog.to_regprocedure('public.b3_2_operation_fixture_commit_probe(uuid)')::pg_catalog.oid,
        pg_catalog.to_regprocedure('public.b3_2_operation_fixture_negative_probe(uuid,text,uuid)')::pg_catalog.oid,
        pg_catalog.to_regprocedure('public.b3_2_operation_fixture_immutable_probe(uuid)')::pg_catalog.oid,
        pg_catalog.to_regprocedure('public.b3_2_operation_fixture_identity_probe(uuid)')::pg_catalog.oid,
        pg_catalog.to_regprocedure('public.b3_2_operation_fixture_terminal_probe(uuid)')::pg_catalog.oid
      ];
    END IF;
    IF EXISTS (
      SELECT 1 FROM pg_catalog.pg_namespace n
      WHERE n.nspname NOT IN ('pg_catalog','pg_toast','information_schema','public')
        AND pg_catalog.has_schema_privilege(fixture_oid,n.oid,'USAGE,CREATE')
    ) OR EXISTS (
      SELECT 1 FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname NOT IN ('pg_catalog','pg_toast','information_schema')
        AND (pg_catalog.has_function_privilege(fixture_oid,p.oid,'EXECUTE WITH GRANT OPTION')
          OR (pg_catalog.has_function_privilege(fixture_oid,p.oid,'EXECUTE')
            AND NOT COALESCE(p.oid = ANY (approved), false)))
    ) OR EXISTS (
      SELECT 1 FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname NOT IN ('pg_catalog','pg_toast','information_schema')
        AND CASE WHEN c.relkind = 'S'
          THEN pg_catalog.has_sequence_privilege(fixture_oid,c.oid,'USAGE,SELECT,UPDATE')
          WHEN c.relkind IN ('r','p','v','m','f')
          THEN pg_catalog.has_table_privilege(fixture_oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
            OR EXISTS (
              SELECT 1 FROM pg_catalog.pg_attribute att
              WHERE att.attrelid=c.oid AND att.attnum <> 0 AND NOT att.attisdropped
                AND pg_catalog.has_column_privilege(fixture_oid,c.oid,att.attnum,'SELECT,INSERT,UPDATE,REFERENCES')
            )
          ELSE false END
    ) THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'fixture_role_missing';
    END IF;
  END LOOP;
END;
$fixture_preflight$ LANGUAGE plpgsql;
~~~

### 2.2 A1 同一迁移事务内的 T → W owner 转移

以下 SQL 片段由原 L 物理连接在同一个已确认的 `BEGIN` 内顺序执行。先完成 §4.19.8 第一批前缀检查和精确 SQL v0.1 §2 空表门；T 已持有 public。按顺序打开临时授权、由 T 创建函数并执行九次 owner 转移（四个 ORDINARY 入口、提交门、四个 MANAGEMENT_C 入口），按各节以最终 owner 完成 ACL 及绑定，然后关闭临时授权。片段中的 `SET LOCAL ROLE` 与 `RESET ROLE` 只在该外层事务使用，禁止在 DEFINER 内切角色。失败时整事务回滚。

~~~sql
-- L 的原迁移事务内，首个 W owner transfer 前。
SET LOCAL ROLE b3_2_table_owner;
GRANT USAGE, CREATE ON SCHEMA public TO b3_2_writer;
~~~

按 §4.3、§4.5.3、§4.8.3、§4.9.3、§4.14.3、§4.18.9 执行 owner 与 ACL 片段。T-owned 触发器先由 T 绑定再撤普通 EXECUTE。W-owned 门由 W 临时授 T EXECUTE，T 建约束触发器，W 立即撤权。所有转移和绑定结束后，仍在同一次迁移事务内收窄授权：

~~~sql
SET LOCAL ROLE b3_2_table_owner;
REVOKE CREATE ON SCHEMA public FROM b3_2_writer;
SELECT session_user = 'b3_2_migrator' AS original_login,
       current_user = 'b3_2_table_owner' AS schema_grantor,
       pg_catalog.has_schema_privilege('b3_2_writer', 'public', 'USAGE') AS writer_usage,
       pg_catalog.has_schema_privilege('b3_2_writer', 'public', 'CREATE') AS writer_create;
RESET ROLE;
SELECT session_user = 'b3_2_migrator' AND current_user = session_user AS reset_to_login;
~~~

前一结果须恰一行 `true,true,true,false`，后一结果须恰一行 `true`。A1 在原事务内采授权前、临时授权后、转移/绑定后和撤权后 ACL，最终 public schema 对 W 仅 T 授予的 USAGE（无 grant option），无 CREATE 的直接、PUBLIC 或继承路径。预提交与提交后另核该终态，核 L/T/W 的 SET 和继承分别满足 §4.19.6。未满足任一条件即关闭 COMMIT 门。当前仅为 SQL 规格。

### 2.2.1 唯一执行顺序与普通 DO 装配

原 L 连接已取得本次 BEGIN 的新 T，按 v0.19 §11.1 核历史、当前阶段和空表门。下表是第二阶段 DDL 的唯一装配顺序。第一批历史缺失时先执行该批原件及其登记，再验 foundation。每次角色改变后立即核真实 session_user=L 与预期 current_user。每条 SQL 来自送审后的固定语句清单，按语法节点取整句，保留嵌套 dollar quote。装配器硬拒未消费语句、重复、未知标签及当前角色错。目录查询、验收负例和 probe SQL 单列，禁止进入正式迁移输入。

| 次序 | 执行步骤 | 当前角色及可检查结果 |
| --- | --- | --- |
| 0 | 在 B0 独立置备完成后，原 L 按 §2.1.1 核置备模板、角色图和夹具专检，再按合同验历史与阶段 | L→L，缺项在第一条第二批 DDL 前拒绝 |
| 1 | 进入 T。按 §2.2 临授 W public USAGE/CREATE。精确 SQL v0.1 §3 完成既有列变更，§4 按 plan、seal、consumption、finalization、registry、synthetic 主、副表建七表，每个 CREATE 后立即发该表 §6.1 的 REVOKE | T，临授前/后取 schema ACL，七表逐件留默认与撤后 ACL |
| 2 | 精确 SQL v0.1 §5.1 按列示顺序建唯一键及 CHECK，再按 §5.2 建六 FK。执行 §6.2–6.4 的逐表业务列授权；不授系统列 ACL，也不扩大为表级 SELECT。按精确 SQL v0.1 §4.5 的唯一 seed SQL 登记 registry 六行，保存原始基线，随后才能绑定 registry 守卫 | T，原 11 FK 延续，新 FK 的锁与 RI 绑定单列 |
| 3 | 按 §3.1 建 helper 并执行 §3.2 的 T ACL。按 §4.2、§4.5.2、§4.8.2、§4.9.2、§4.14.2、§4.18.4–8 建四个 ordinary、提交门和八个 MANAGEMENT_C 定义 | T，当前 1+4+1+8 个新增对象，尚未转移 |
| 4 | 按 §4.6.2、§4.7.2、§4.8.4、§4.10.1–2、§4.11.2–3、§4.18.1 建八个 INVOKER 守卫。§4.18.1 的绑定和撤权拆至步骤 7。随后执行 §4.18.2 的 CREATE OR REPLACE | T，新定义创建完成 22 个。历史函数原 OID 不换，既有绑定保留 |
| 5 | 按 §4.3、§4.5.3、§4.8.3、§4.9.3、§4.14.3、§4.18.9 的精确签名依次转移四个 ordinary、门及四个 MANAGEMENT_C 入口。此处只取 ALTER FUNCTION OWNER 语句 | T 执行九次转移，新对象 owner 分布 T 13、W 9 |
| 6 | 按各入口 ACL 片段，以最终属主执行 REVOKE/GRANT。四个 T-owned 入口由 T 收敛，八个 W-owned 入口切 W 收敛。helper 已在步骤 3 收敛 | 分段 T/W，最终每个入口仅保留记载的普通 grantee；恢复 T |
| 7 | T 按 §4.6.3、§4.7.3、§4.8.5、§4.10.3、§4.11.4、§4.18.1、§4.18.3 绑定并在相应绑定全部建立后撤新增 INVOKER 守卫的普通 EXECUTE。保留第一批两个历史例程 ACL。W 临授 T 提交门 EXECUTE，T 按 §4.14.3 建唯一业务约束门，W 立即撤门的普通 EXECUTE | T/W 分段，门绑定前后各取证。正式新增非内部绑定为 16 |
| 8 | T 撤 W public CREATE，核 W 仅保留直接 USAGE，RESET 恢复 L。由原 L 连接留新 T、最终账本回读、参数/目录双门结果，按合同决定是否有 COMMIT 许可 | T→L，前置及最终 SQL 身份、手工脚本和驱动状态均可对账 |

普通 DO 无 DEFINER 属性，角色切换用内部固定的 EXECUTE。送审装配用下列首段模板。其余步骤把已冻结语句按上表逐条包入普通 DO 的 EXECUTE，其参数只能是渲染时封存的 dollar-quoted 语句文本。不得把章节、当前目录或运行输入解释为 SQL。表的原始识别、ACL 中间拍点和最终阶段门由外层原连接控制，DO 不提交事务。角色切换和断言可在同一 DO 中重复，分段仍共用一个外层事务。

~~~sql
DO $a1$
BEGIN
  IF session_user <> 'b3_2_migrator' OR current_user <> session_user THEN
    RAISE EXCEPTION USING ERRCODE = 'insufficient_privilege', MESSAGE = 'A1 unexpected migration identity';
  END IF;
  EXECUTE 'SET LOCAL ROLE b3_2_table_owner';
  IF current_user <> 'b3_2_table_owner' OR session_user <> 'b3_2_migrator' THEN
    RAISE EXCEPTION USING ERRCODE = 'insufficient_privilege', MESSAGE = 'A1 unexpected table owner identity';
  END IF;
  EXECUTE 'GRANT USAGE, CREATE ON SCHEMA public TO b3_2_writer';
  EXECUTE 'SET LOCAL ROLE b3_2_writer';
  IF current_user <> 'b3_2_writer' OR session_user <> 'b3_2_migrator' THEN
    RAISE EXCEPTION USING ERRCODE = 'insufficient_privilege', MESSAGE = 'A1 unexpected writer identity';
  END IF;
  EXECUTE 'RESET ROLE';
  IF current_user <> session_user THEN
    RAISE EXCEPTION USING ERRCODE = 'insufficient_privilege', MESSAGE = 'A1 role reset failed';
  END IF;
END;
$a1$ LANGUAGE plpgsql;
~~~

正控按表执行并在步骤 1、2、5、7、8 留原连接身份和 ACL。缺 CREATE 负控仅省略步骤 1 中的 CREATE 临授部分，永久 USAGE、函数对象、T→W SET 路径和其他前提沿用正控。让正控首条精确 ALTER OWNER 在独立负例事务中真正触发，必须先得 SQLSTATE/42501，无转移/绑定/其他授权。撤权负控在步骤 8 后以 W 对保留的空闲测试名称尝试固定 CREATE FUNCTION，预期 SQLSTATE/42501 后按测试事务边界回滚。门绑定缺 EXECUTE 的独立负控按 §4.14.3，避免其他有效 EXECUTE 路径。归档命令周期与错误步骤。 [PG16 ALTER FUNCTION](https://www.postgresql.org/docs/16/sql-alterfunction.html) · [PG16 SET ROLE](https://www.postgresql.org/docs/16/sql-set-role.html)

## 3. 内部 helper：ordinary scope gate

仅保留一个 T-owned 内部 helper，签名为 `public.b3_2_ordinary_scope_helper(uuid)`，无动态 SQL、无持久化写入。它有两个固定模式和两个唯一调用点：

1. **锁定模式。** ordinary proof-head 传入 `NULL::uuid`。helper 要求真实 O 登录、current_user=T、触发器深度为 0，只锁第一批已存在的 `public.egress_fixed_gate(id=1)`，不返回任何行。
2. **事务域读取模式。** deferred commit gate 传入当前 proof ID。helper 要求真实 O 登录、current_user=T、触发器深度为 1，并再次绑定 proof 的当前 backend、顶层 xid、ORDINARY phase 与 NULL operationId。它只返回每个 plan ordinal 对应的 proof/consumption/finalization 三个原始 `xmin`，不返回业务字段。

W 只持有该 helper 的 EXECUTE；不获 proof、plan、seal、consumption、finalization 五表的表级 SELECT，也不存在对系统列的直接 GRANT。T 作为表属主在 helper 内读取系统列。MANAGEMENT_C 不调用该 helper；其门路径仍按 §4.14.1 第 3/4 步先拒绝。

### 3.1 完整 CREATE FUNCTION

**唯一内部 helper 登记（R2 候选）。** `public.b3_2_ordinary_scope_helper(p_proof_id pg_catalog.uuid) RETURNS TABLE(plan_ordinal pg_catalog.int8, proof_xmin pg_catalog.xid, consumption_xmin pg_catalog.xid, finalization_xmin pg_catalog.xid)`。一个 IN，无默认、无重载。`pronargs=1`，`proargtypes=[uuid]`，`proallargtypes=[uuid,int8,xid,xid,xid]`，`proargmodes=[i,t,t,t,t]`，`proargnames=[p_proof_id,plan_ordinal,proof_xmin,consumption_xmin,finalization_xmin]`，`proretset=true`，`prorettype=record`，类型按 pg_catalog 的实例 OID 逐位核。T-owned PL/pgSQL，SECURITY DEFINER，VOLATILE，PARALLEL UNSAFE，非 STRICT，固定 `search_path=pg_catalog, pg_temp`。直接 ACL 恰 T→W EXECUTE、无 grant option。W 为 NOLOGIN。PUBLIC、T 自身、L 直连、O/M/P 均无普通 EXECUTE。T 保留属主再授权能力。L 切 W 可入体，真实登录 L 先被 `PZ001/session_not_allowed` 拒绝。

源码指纹为 SQL 附录 §3.1 两个 `$function$` 之间的 UTF-8/LF 字节（含首尾换行）SHA-256 `f8736faed75c8bf0acb7d22919f8e269566640703c0cb591030b879a9cf03c5a`。A2 在独立参考构建另取 `pg_get_functiondef` 规范指纹，按 SQL 附录 §4.19.11 对账。尚无服务端指纹，不以源码摘要或文档 Blob 代替。

以下在原迁移事务中由 T 创建；函数 owner 保持 T。

~~~sql
CREATE FUNCTION public.b3_2_ordinary_scope_helper(
  p_proof_id pg_catalog.uuid
)
RETURNS TABLE (
  plan_ordinal pg_catalog.int8,
  proof_xmin pg_catalog.xid,
  consumption_xmin pg_catalog.xid,
  finalization_xmin pg_catalog.xid
)
LANGUAGE plpgsql
VOLATILE
PARALLEL UNSAFE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
BEGIN
  IF current_user IS DISTINCT FROM 'b3_2_table_owner'::pg_catalog.name THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'identity_context';
  END IF;

  IF session_user IS DISTINCT FROM 'b3_2_stage2_ordinary_fixture'::pg_catalog.name THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'session_not_allowed';
  END IF;

  IF p_proof_id IS NULL THEN
    IF pg_catalog.pg_trigger_depth() IS DISTINCT FROM 0 THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ001',
        MESSAGE = 'identity_context';
    END IF;

    PERFORM 1
    FROM public.egress_fixed_gate
    WHERE id = 1
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ002',
        MESSAGE = 'plan_state';
    END IF;
    RETURN;
  END IF;

  IF pg_catalog.pg_trigger_depth() IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'identity_context';
  END IF;

  RETURN QUERY
  SELECT
    plan."ordinal",
    proof.xmin,
    consumption.xmin,
    finalization.xmin
  FROM public.egress_private_transaction_proofs AS proof
  JOIN public.egress_private_write_set_items AS plan
    ON plan."proofId" = proof."id"
  LEFT JOIN public.egress_private_write_consumptions AS consumption
    ON consumption."proofId" = plan."proofId"
   AND consumption."ordinal" = plan."ordinal"
  LEFT JOIN public.egress_private_write_finalizations AS finalization
    ON finalization."proofId" = plan."proofId"
   AND finalization."ordinal" = plan."ordinal"
  WHERE proof."id" = p_proof_id
    AND proof."backendPid" = pg_catalog.pg_backend_pid()
    AND proof."transactionId" = pg_catalog.pg_current_xact_id()
    AND proof."phase" = 'ORDINARY'
    AND proof."operationId" IS NULL
    AND proof."sessionRole" = session_user::pg_catalog.text
    AND proof."writerRole" = 'b3_2_writer'
  ORDER BY plan."ordinal";

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;
END;
$function$;
~~~

语义固定：

- current_user=T 是因为函数由 T 持有并以 SECURITY DEFINER 执行；session_user 必须是实际 O 登录。
- NULL 参数只允许在 trigger depth=0 的 ordinary proof-head 调用，锁定 gate id=1 后返回零行；非 NULL 参数只允许在 trigger depth=1 的 deferred gate 调用。
- 读取模式以 proofId、当前 backendPid、当前顶层 transactionId、ORDINARY phase、NULL operationId、sessionRole 和固定 writerRole 双重绑定；任何不匹配或没有 plan 行均 PZ001/proof_mismatch。
- 读取模式以 plan 为基准，对 consumption/finalization 使用 LEFT JOIN；缺失证据返回 NULL xid，由提交门统一按 PZ004/set_mismatch 拒绝。此前的键闭集检查负责拒绝额外证据与重复键。
- helper 只返回 ordinal 和三个 xid，不返回业务列；不写 gate、不写 proof/plan/evidence，不使用动态 SQL、额外锁或可调用者指定的关系名。
- 本函数不得被 O、M、P、L 或 PUBLIC 直接执行；只授 W EXECUTE。W 不可登录。固定调用图只有 proof-head 锁定模式与 deferred gate 读取模式。
- 除普通 EXECUTE ACL 外，T 的对象所有权及重新授权能力属于可信部署边界；A2 必须核对直接 ACL、有效 EXECUTE 和实际调用图。

### 3.2 helper 的 EXECUTE ACL

在函数创建后、同一原迁移事务内，以 T 为 grantor 执行：

~~~sql
REVOKE ALL PRIVILEGES
ON FUNCTION public.b3_2_ordinary_scope_helper(pg_catalog.uuid)
FROM PUBLIC;

REVOKE ALL PRIVILEGES
ON FUNCTION public.b3_2_ordinary_scope_helper(pg_catalog.uuid)
FROM b3_2_table_owner,
     b3_2_migrator,
     b3_2_stage2_ordinary_fixture,
     b3_2_stage2_fixture,
     b3_2_web,
     b3_2_worker,
     b3_2_adapter,
     b3_2_verifier,
     b3_2_fake_gateway;

GRANT EXECUTE
ON FUNCTION public.b3_2_ordinary_scope_helper(pg_catalog.uuid)
TO b3_2_writer;
~~~

该 ACL 的目标是直接 EXECUTE 闭集：W 一项。owner T 的普通 EXECUTE 可被撤销，但 T 仍保留对象所有权固有的管理/授权能力；不得把这项可信部署能力描述为普通运行调用。最终目录与有效权限仍须由 A2 实测。

## 4. 固定入口一：ordinary proof-head

### 4.1 入口职责和固定顺序

b3_2_ordinary_proof_head_fixture(p_targets JSONB) 只接受 O 登录，在同一显式顶层事务中创建唯一 ORDINARY proof 头并完成所有目标协调锁。

执行顺序：

1. current_user=W，否则 PZ001/identity_context。
2. session_user=O，否则 PZ001/session_not_allowed。
3. 检查当前 (pg_backend_pid(), pg_current_xact_id()) 是否已有 proof；已有则 PZ002/plan_state。不得在新头创建前查询不存在的 proof。
4. 校验 JSONB 为非空数组；使用 WITH ORDINALITY 按输入 ordinal 逐项校验对象形状、恰三个键、三个值均为字符串、tableId、action、同表重复 (tableId,rowId)，最后校验 rowId 的规范 ASCII UUID 编码。当前项通过后才处理下一项。
5. 将目标规范化为主表在前、alt 表在后；每张表内部按 UUID 升序。
6. 调用唯一内部 helper 取得 gate 行锁。
7. 按规范顺序逐个处理目标：UPDATE/DELETE 对目标行 FOR UPDATE 并要求恰一行；INSERT 目标要求当前不存在。禁止对 INSERT 缺行执行替代更新。
8. 最后 INSERT proof 头，只提供 id、operationId、phase、fixtureTargets 四列；BEFORE INSERT proof guard 负责其余必填字段和身份/版本写入。
9. 返回本次 INSERT 的动态 proof.id。

输入错误闭集：

| 条件 | SQLSTATE | 固定 message |
|---|---|---|
| p_targets SQL NULL、非 JSON 数组、空数组 | PZ002 | plan_state |
| 元素不是 object、键数不等于 3、缺少任一固定键、值不是 JSON string、存在额外键 | PZ002 | plan_state |
| tableId 不属于两个固定逻辑标识 | PZ002 | row_identity_mismatch |
| action 不属于 INSERT/UPDATE/DELETE | PZ002 | plan_state |
| 重复 (tableId,rowId) | PZ002 | plan_state |
| rowId 不符合 v1:uuid:<canonical-lowercase-uuid> 或 UUID 往返文本不一致 | PZ002 | row_identity_mismatch |
| UPDATE/DELETE 目标不存在 | PZ002 | plan_state |
| INSERT 目标已存在 | PZ002 | plan_state |

JSONB 已经折叠的重复对象键不作为可观测输入。非法 JSON 文本转 JSONB 的 22P02/invalid_text_representation 属于函数外输入解析，不在函数内重映射。

### 4.2 完整 CREATE FUNCTION

以下由 T 创建，随后将 owner 转移给 W。proof BEFORE INSERT guard b32_proof_insert_guard 在 §4.6 给出完整函数定义与表绑定；本固定入口只依赖该守卫写入非空身份/版本必填列。此函数只依赖该守卫写入非空必填字段，不自行接受或回填这些字段。

~~~sql
CREATE FUNCTION public.b3_2_ordinary_proof_head_fixture(
  p_targets pg_catalog.jsonb
)
RETURNS pg_catalog.uuid
LANGUAGE plpgsql
VOLATILE
PARALLEL UNSAFE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_item pg_catalog.jsonb;
  v_record record;
  v_key_count pg_catalog.int8;
  v_table_id pg_catalog.text;
  v_action pg_catalog.text;
  v_row_id pg_catalog.text;
  v_row_uuid pg_catalog.uuid;
  v_seen_main pg_catalog.text[] := ARRAY[]::pg_catalog.text[];
  v_seen_alt pg_catalog.text[] := ARRAY[]::pg_catalog.text[];
  v_targets pg_catalog.jsonb;
  v_proof_id pg_catalog.uuid;
BEGIN
  IF current_user IS DISTINCT FROM 'b3_2_writer'::pg_catalog.name THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'identity_context';
  END IF;

  IF session_user IS DISTINCT FROM 'b3_2_stage2_ordinary_fixture'::pg_catalog.name THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'session_not_allowed';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.egress_private_transaction_proofs AS proof
    WHERE proof."backendPid" = pg_catalog.pg_backend_pid()
      AND proof."transactionId" = pg_catalog.pg_current_xact_id()
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'plan_state';
  END IF;

  IF pg_catalog.jsonb_typeof(p_targets) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'plan_state';
  END IF;

  IF pg_catalog.jsonb_array_length(p_targets) = 0 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'plan_state';
  END IF;

  FOR v_item IN
    SELECT element.value
    FROM pg_catalog.jsonb_array_elements(p_targets)
      WITH ORDINALITY AS element(value, ordinal)
    ORDER BY element.ordinal
  LOOP
    IF pg_catalog.jsonb_typeof(v_item) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ002',
        MESSAGE = 'plan_state';
    END IF;

    SELECT pg_catalog.count(*)
    INTO v_key_count
    FROM pg_catalog.jsonb_object_keys(v_item) AS object_key(key_name);

    IF v_key_count <> 3 THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ002',
        MESSAGE = 'plan_state';
    END IF;

    IF NOT (
      v_item ? 'tableId'
      AND v_item ? 'rowId'
      AND v_item ? 'action'
    ) THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ002',
        MESSAGE = 'plan_state';
    END IF;

    IF pg_catalog.jsonb_typeof(v_item -> 'tableId') IS DISTINCT FROM 'string'
       OR pg_catalog.jsonb_typeof(v_item -> 'rowId') IS DISTINCT FROM 'string'
       OR pg_catalog.jsonb_typeof(v_item -> 'action') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ002',
        MESSAGE = 'plan_state';
    END IF;

    v_table_id := v_item ->> 'tableId';
    v_action := v_item ->> 'action';

    IF v_table_id NOT IN (
      'synthetic_protected_rows',
      'synthetic_protected_rows_alt'
    ) THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ002',
        MESSAGE = 'row_identity_mismatch';
    END IF;

    IF v_action NOT IN ('INSERT', 'UPDATE', 'DELETE') THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ002',
        MESSAGE = 'plan_state';
    END IF;

    v_row_id := v_item ->> 'rowId';

    IF v_table_id = 'synthetic_protected_rows' THEN
      IF EXISTS (
        SELECT 1 FROM pg_catalog.unnest(v_seen_main) AS seen(row_id)
        WHERE (seen.row_id COLLATE pg_catalog."C") = (v_row_id COLLATE pg_catalog."C")
      ) THEN
        RAISE EXCEPTION USING
          ERRCODE = 'PZ002',
          MESSAGE = 'plan_state';
      END IF;
      v_seen_main := pg_catalog.array_append(v_seen_main, v_row_id);
    ELSE
      IF EXISTS (
        SELECT 1 FROM pg_catalog.unnest(v_seen_alt) AS seen(row_id)
        WHERE (seen.row_id COLLATE pg_catalog."C") = (v_row_id COLLATE pg_catalog."C")
      ) THEN
        RAISE EXCEPTION USING
          ERRCODE = 'PZ002',
          MESSAGE = 'plan_state';
      END IF;
      v_seen_alt := pg_catalog.array_append(v_seen_alt, v_row_id);
    END IF;

    IF (v_row_id COLLATE pg_catalog."C") !~ ('^v1:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' COLLATE pg_catalog."C") THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ002',
        MESSAGE = 'row_identity_mismatch';
    END IF;

    v_row_uuid := pg_catalog.substr(v_row_id, 9)::pg_catalog.uuid;

    IF ('v1:uuid:' || v_row_uuid::pg_catalog.text) IS DISTINCT FROM v_row_id THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ002',
        MESSAGE = 'row_identity_mismatch';
    END IF;
  END LOOP;

  SELECT pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'tableId', element.value ->> 'tableId',
      'rowId', element.value ->> 'rowId',
      'action', element.value ->> 'action'
    )
    ORDER BY
      CASE element.value ->> 'tableId'
        WHEN 'synthetic_protected_rows' THEN 0
        WHEN 'synthetic_protected_rows_alt' THEN 1
      END,
      pg_catalog.substr(element.value ->> 'rowId', 9)::pg_catalog.uuid
  )
  INTO v_targets
  FROM pg_catalog.jsonb_array_elements(p_targets) AS element(value);

  PERFORM public.b3_2_ordinary_scope_helper(NULL::pg_catalog.uuid);

  FOR v_record IN
    SELECT element.value
    FROM pg_catalog.jsonb_array_elements(v_targets)
      WITH ORDINALITY AS element(value, ordinal)
    ORDER BY element.ordinal
  LOOP
    v_table_id := v_record.value ->> 'tableId';
    v_action := v_record.value ->> 'action';
    v_row_id := v_record.value ->> 'rowId';
    v_row_uuid := pg_catalog.substr(v_row_id, 9)::pg_catalog.uuid;

    IF v_action IN ('UPDATE', 'DELETE') THEN
      IF v_table_id = 'synthetic_protected_rows' THEN
        PERFORM 1
        FROM public.b32_synthetic_protected_rows AS target
        WHERE target.id = v_row_uuid
        FOR UPDATE;
      ELSE
        PERFORM 1
        FROM public.b32_synthetic_protected_rows_alt AS target
        WHERE target.id = v_row_uuid
        FOR UPDATE;
      END IF;

      IF NOT FOUND THEN
        RAISE EXCEPTION USING
          ERRCODE = 'PZ002',
          MESSAGE = 'plan_state';
      END IF;
    ELSE
      IF v_table_id = 'synthetic_protected_rows' THEN
        IF EXISTS (
          SELECT 1
          FROM public.b32_synthetic_protected_rows AS target
          WHERE target.id = v_row_uuid
        ) THEN
          RAISE EXCEPTION USING
            ERRCODE = 'PZ002',
            MESSAGE = 'plan_state';
        END IF;
      ELSE
        IF EXISTS (
          SELECT 1
          FROM public.b32_synthetic_protected_rows_alt AS target
          WHERE target.id = v_row_uuid
        ) THEN
          RAISE EXCEPTION USING
            ERRCODE = 'PZ002',
            MESSAGE = 'plan_state';
        END IF;
      END IF;
    END IF;
  END LOOP;

  INSERT INTO public.egress_private_transaction_proofs (
    "id",
    "operationId",
    "phase",
    "fixtureTargets"
  )
  VALUES (
    pg_catalog.gen_random_uuid(),
    NULL,
    'ORDINARY',
    v_targets
  )
  RETURNING "id"
  INTO v_proof_id;

  IF NOT FOUND OR v_proof_id IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  RETURN v_proof_id;
END;
$function$;
~~~

### 4.3 owner 转移与入口 ACL

函数由 T 创建；角色图为 L→T→W，T→W 是直接成员边（SET TRUE、INHERIT FALSE、ADMIN FALSE）。T 既是当前 owner 又是 W 的成员，因此由 T 执行 ALTER FUNCTION OWNER TO W，随后 SET ROLE W 收敛 ACL。L 不存在直连 W 成员边。

~~~sql
ALTER FUNCTION public.b3_2_ordinary_proof_head_fixture(pg_catalog.jsonb)
OWNER TO b3_2_writer;
~~~

随后以 W 为当前角色执行 ACL，保证 grantor 与 owner 一致：

~~~sql
SET LOCAL ROLE b3_2_writer;

REVOKE ALL PRIVILEGES
ON FUNCTION public.b3_2_ordinary_proof_head_fixture(pg_catalog.jsonb)
FROM PUBLIC;

REVOKE ALL PRIVILEGES
ON FUNCTION public.b3_2_ordinary_proof_head_fixture(pg_catalog.jsonb)
FROM b3_2_writer,
     b3_2_table_owner,
     b3_2_migrator,
     b3_2_stage2_fixture,
     b3_2_web,
     b3_2_worker,
     b3_2_adapter,
     b3_2_verifier,
     b3_2_fake_gateway;

GRANT EXECUTE
ON FUNCTION public.b3_2_ordinary_proof_head_fixture(pg_catalog.jsonb)
TO b3_2_stage2_ordinary_fixture;

RESET ROLE;
SET LOCAL ROLE b3_2_table_owner;
~~~

RESET ROLE 回到原 session_user L，随后显式恢复 T；不在 SECURITY DEFINER 函数内执行 SET ROLE。O 是唯一普通登录 grantee；W 是 owner 但其普通 EXECUTE 已显式撤销。W 仍可管理其自有函数和重新授权，属于可信部署边界。owner 撤销普通 EXECUTE 的 PostgreSQL 16 语义须由 A2 对 proacl 与 has_function_privilege 分别验证。

### 4.4 调用图与锁序

本版唯一新增普通 helper 仍为一个，固定调用图包含两个内部调用点：proof-head 的 gate 锁定模式，以及 ORDINARY deferred commit gate 的事务域读取模式。

~~~text
O --EXECUTE--> b3_2_ordinary_proof_head_fixture [owner W, SECURITY DEFINER]
  --EXECUTE as current_user W--> b3_2_ordinary_scope_helper(NULL::uuid) [owner T, SECURITY DEFINER; lock mode]
    --SELECT ... FOR UPDATE--> public.egress_fixed_gate(id=1)
  --target validation/coordination in normalized order (main table before alt; UUID ascending within each table):
      INSERT target: static existence check on its selected table (no target row lock)
      UPDATE/DELETE target: SELECT ... FOR UPDATE on its selected table
  --INSERT--> public.egress_private_transaction_proofs
      --BEFORE INSERT trigger--> public.b32_proof_insert_guard [owner T, INVOKER]
      --AFTER INSERT DEFERRABLE INITIALLY DEFERRED constraint trigger--> public.b32_proof_commit_gate [owner W, SECURITY DEFINER; COMMIT or explicit SET CONSTRAINTS]
        --EXECUTE as current_user W--> b3_2_ordinary_scope_helper(proof.id) [owner T, SECURITY DEFINER; scope-read mode, ORDINARY only]
~~~

上图中的实际目标锁序由规范化 JSONB 数组唯一决定：主表优先、随后 alt 表；各表内部 UUID 升序。INSERT 目标只做存在性读取，不对缺行目标执行 UPDATE 或替代锁定。proof INSERT 位于全部目标锁之后。

proof-head 的静态 SQL 只包含两张 synthetic 表的显式分支；不得以 tableId 拼接物理表名或使用动态 SQL。prepare 不再取得协调锁，不能复制 proof-head 的 gate 或目标锁逻辑。



### 4.5 固定入口二：ordinary prepare

#### 4.5.1 职责与严格判定顺序

prepare 只接受 O 登录，返回数据库分配的下一 ordinal。它不创建 proof，不接受 proofId，不取得 gate 锁或 synthetic 行协调锁；proof-head 已在当前事务内完成协调。prepare 只读取当前 proof、plan 状态、版本 registry 和被声明的目标行，再追加一条 plan。

入口顺序严格按 v0.19 §2.4：

1. 核 current_user=W、session_user=O。
2. 按当前 backend/xid 读取唯一 proof；核 ORDINARY、operationId SQL NULL、sessionRole=真实 session_user、writerRole=W 和非空 fixtureTargets。缺失或绑定不符为 PZ001/proof_mismatch。
3. 校验 tableId 是两个固定逻辑标识之一；再校验 (tableId,rowId) 属于整份 fixtureTargets。未知目标为 PZ002/row_identity_mismatch。
4. 校验 action 属于 INSERT/UPDATE/DELETE，且与声明动作相同；否则 PZ002/plan_state。
5. 核当前 plan 是声明数组的连续前缀；重复目标、已追加后跳序、非唯一下一 ordinal 均 PZ002/plan_state。
6. 检查已存在 seal、consumption 或 finalization；任一存在即 PZ002/plan_state。
7. 依次验证三个原始 TEXT 版本输入：before_image、projection、digest。只接受正十进制 ASCII、不带前导零且不超过正 int4；projection/digest 必须与 proof 头相同，三者必须在 registry 中绑定到本版指定实现。row_id_encoding 从 proof 头读取并重新核验 registry。任何不支持均 PZ002/unsupported_version。
8. INSERT/UPDATE 的 newPayload 必须是 SQL 非 NULL 的 JSONB object；DELETE 的 newPayload 必须是 SQL NULL。JSON null 不等于 SQL NULL。错误为 PZ002/plan_state。
9. 按 tableId 进入固定静态分支，读取权威前像。INSERT 目标必须不存在；UPDATE/DELETE 目标必须恰存在一行。UPDATE 比较规范 JSONB 投影，等值更新拒绝 PZ002/plan_state。
10. 按固定 JSONB → text → UTF8 → SHA-256 链计算摘要，显式列 INSERT 一条 plan，返回新 ordinal。

函数不使用 FOR UPDATE / FOR NO KEY UPDATE / FOR SHARE / FOR KEY SHARE，不锁任何目标行。所有业务表引用固定 schema 和物理表，不拼接名称、不使用动态 SQL。立即 FK 内部 RI 检查产生的锁另按合同记录。

#### 4.5.2 完整 CREATE FUNCTION

以下由 T 创建，随后转移 owner 给 W。函数使用 proof 的当前事务绑定，不接受调用者提供的 proofId。两个 synthetic 表各有独立静态分支。

~~~sql
CREATE FUNCTION public.b3_2_ordinary_prepare_fixture(
  p_table_id pg_catalog.text,
  p_action pg_catalog.text,
  p_row_id pg_catalog.text,
  p_new_payload pg_catalog.jsonb,
  p_before_image_version pg_catalog.text,
  p_projection_version pg_catalog.text,
  p_digest_version pg_catalog.text
)
RETURNS pg_catalog.int8
LANGUAGE plpgsql
VOLATILE
PARALLEL UNSAFE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_proof_id pg_catalog.uuid;
  v_phase pg_catalog.text;
  v_operation_id pg_catalog.uuid;
  v_session_role pg_catalog.text;
  v_writer_role pg_catalog.text;
  v_proof_projection_version pg_catalog.int4;
  v_proof_digest_version pg_catalog.int4;
  v_row_id_encoding_version pg_catalog.int4;
  v_fixture_targets pg_catalog.jsonb;

  v_declared_action pg_catalog.text;
  v_expected_table_id pg_catalog.text;
  v_expected_row_id pg_catalog.text;
  v_expected_action pg_catalog.text;

  v_plan_count pg_catalog.int8;
  v_plan_min_ordinal pg_catalog.int8;
  v_plan_max_ordinal pg_catalog.int8;

  v_before_image_version pg_catalog.int4;
  v_projection_version pg_catalog.int4;
  v_digest_version pg_catalog.int4;
  v_implementation pg_catalog.text;

  v_row_uuid pg_catalog.uuid;
  v_old_payload pg_catalog.jsonb;
  v_old_projection pg_catalog.jsonb;
  v_new_projection pg_catalog.jsonb;
  v_old_digest pg_catalog.bytea;
  v_new_digest pg_catalog.bytea;
  v_old_row_existed pg_catalog.bool;
  v_old_key pg_catalog.text;
  v_new_key pg_catalog.text;
  v_returned_ordinal pg_catalog.int8;
BEGIN
  IF current_user IS DISTINCT FROM 'b3_2_writer'::pg_catalog.name THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'identity_context';
  END IF;

  IF session_user IS DISTINCT FROM 'b3_2_stage2_ordinary_fixture'::pg_catalog.name THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'session_not_allowed';
  END IF;

  SELECT
    proof."id",
    proof."phase",
    proof."operationId",
    proof."sessionRole",
    proof."writerRole",
    proof."projectionVersion",
    proof."digestVersion",
    proof."rowIdEncodingVersion",
    proof."fixtureTargets"
  INTO
    v_proof_id,
    v_phase,
    v_operation_id,
    v_session_role,
    v_writer_role,
    v_proof_projection_version,
    v_proof_digest_version,
    v_row_id_encoding_version,
    v_fixture_targets
  FROM public.egress_private_transaction_proofs AS proof
  WHERE proof."backendPid" = pg_catalog.pg_backend_pid()
    AND proof."transactionId" = pg_catalog.pg_current_xact_id();

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  IF v_phase IS DISTINCT FROM 'ORDINARY'
     OR v_operation_id IS NOT NULL
     OR v_session_role IS DISTINCT FROM session_user::pg_catalog.text
     OR v_writer_role IS DISTINCT FROM 'b3_2_writer' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  IF pg_catalog.jsonb_typeof(v_fixture_targets) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  IF pg_catalog.jsonb_array_length(v_fixture_targets) = 0 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  IF (p_table_id COLLATE pg_catalog."C") IS NULL
     OR (p_table_id COLLATE pg_catalog."C") NOT IN (
       'synthetic_protected_rows',
       'synthetic_protected_rows_alt'
     ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'row_identity_mismatch';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_array_elements(v_fixture_targets) AS declared(value)
    WHERE declared.value ->> 'tableId' = (p_table_id COLLATE pg_catalog."C")
      AND declared.value ->> 'rowId' = (p_row_id COLLATE pg_catalog."C")
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'row_identity_mismatch';
  END IF;

  IF (p_action COLLATE pg_catalog."C") IS NULL
     OR (p_action COLLATE pg_catalog."C") NOT IN ('INSERT', 'UPDATE', 'DELETE') THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'plan_state';
  END IF;

  SELECT declared.value ->> 'action'
  INTO v_declared_action
  FROM pg_catalog.jsonb_array_elements(v_fixture_targets) AS declared(value)
  WHERE declared.value ->> 'tableId' = (p_table_id COLLATE pg_catalog."C")
    AND declared.value ->> 'rowId' = (p_row_id COLLATE pg_catalog."C");

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'row_identity_mismatch';
  END IF;

  IF v_declared_action IS DISTINCT FROM (p_action COLLATE pg_catalog."C") THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'plan_state';
  END IF;

  SELECT
    pg_catalog.count(*),
    pg_catalog.min(plan."ordinal"),
    pg_catalog.max(plan."ordinal")
  INTO
    v_plan_count,
    v_plan_min_ordinal,
    v_plan_max_ordinal
  FROM public.egress_private_write_set_items AS plan
  WHERE plan."proofId" = v_proof_id;

  IF v_plan_count > 0 THEN
    IF v_plan_min_ordinal IS DISTINCT FROM 1::pg_catalog.int8
       OR v_plan_max_ordinal IS DISTINCT FROM v_plan_count THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ002',
        MESSAGE = 'plan_state';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.egress_private_write_set_items AS existing
      WHERE existing."proofId" = v_proof_id
        AND NOT EXISTS (
          SELECT 1
          FROM pg_catalog.jsonb_array_elements(v_fixture_targets)
            WITH ORDINALITY AS declared(value, ordinal)
          WHERE declared.ordinal = existing."ordinal"
            AND declared.value ->> 'tableId' = existing."tableId"
            AND declared.value ->> 'rowId' = existing."rowId"
            AND declared.value ->> 'action' = existing."action"
        )
    ) THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ002',
        MESSAGE = 'plan_state';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.egress_private_write_set_items AS existing
    WHERE existing."proofId" = v_proof_id
      AND existing."tableId" = (p_table_id COLLATE pg_catalog."C")
      AND existing."rowId" = (p_row_id COLLATE pg_catalog."C")
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'plan_state';
  END IF;

  IF v_plan_count >= pg_catalog.jsonb_array_length(v_fixture_targets) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'plan_state';
  END IF;

  SELECT
    declared.value ->> 'tableId',
    declared.value ->> 'rowId',
    declared.value ->> 'action'
  INTO
    v_expected_table_id,
    v_expected_row_id,
    v_expected_action
  FROM pg_catalog.jsonb_array_elements(v_fixture_targets)
    WITH ORDINALITY AS declared(value, ordinal)
  WHERE declared.ordinal = v_plan_count + 1;

  IF NOT FOUND
     OR v_expected_table_id IS DISTINCT FROM (p_table_id COLLATE pg_catalog."C")
     OR v_expected_row_id IS DISTINCT FROM (p_row_id COLLATE pg_catalog."C")
     OR v_expected_action IS DISTINCT FROM (p_action COLLATE pg_catalog."C") THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'plan_state';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.egress_private_write_set_seals AS seal
    WHERE seal."proofId" = v_proof_id
  ) OR EXISTS (
    SELECT 1
    FROM public.egress_private_write_consumptions AS consumption
    WHERE consumption."proofId" = v_proof_id
  ) OR EXISTS (
    SELECT 1
    FROM public.egress_private_write_finalizations AS finalization
    WHERE finalization."proofId" = v_proof_id
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'plan_state';
  END IF;

  IF (p_before_image_version COLLATE pg_catalog."C") IS NULL
     OR pg_catalog.length((p_before_image_version COLLATE pg_catalog."C")) > 10
     OR (p_before_image_version COLLATE pg_catalog."C") !~ ('^[1-9][0-9]*$' COLLATE pg_catalog."C") THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  IF (p_before_image_version COLLATE pg_catalog."C")::pg_catalog.numeric > 2_147_483_647::pg_catalog.numeric THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  v_before_image_version := (p_before_image_version COLLATE pg_catalog."C")::pg_catalog.int4;

  IF (p_projection_version COLLATE pg_catalog."C") IS NULL
     OR pg_catalog.length((p_projection_version COLLATE pg_catalog."C")) > 10
     OR (p_projection_version COLLATE pg_catalog."C") !~ ('^[1-9][0-9]*$' COLLATE pg_catalog."C") THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  IF (p_projection_version COLLATE pg_catalog."C")::pg_catalog.numeric > 2_147_483_647::pg_catalog.numeric THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  v_projection_version := (p_projection_version COLLATE pg_catalog."C")::pg_catalog.int4;

  IF (p_digest_version COLLATE pg_catalog."C") IS NULL
     OR pg_catalog.length((p_digest_version COLLATE pg_catalog."C")) > 10
     OR (p_digest_version COLLATE pg_catalog."C") !~ ('^[1-9][0-9]*$' COLLATE pg_catalog."C") THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  IF (p_digest_version COLLATE pg_catalog."C")::pg_catalog.numeric > 2_147_483_647::pg_catalog.numeric THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  v_digest_version := (p_digest_version COLLATE pg_catalog."C")::pg_catalog.int4;

  IF v_projection_version IS DISTINCT FROM v_proof_projection_version
     OR v_digest_version IS DISTINCT FROM v_proof_digest_version THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'before_image'
    AND registry."version" = v_before_image_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'b3-2-before-image-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'projection'
    AND registry."version" = v_projection_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'b3-2-row-projection-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'digest'
    AND registry."version" = v_digest_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'pg-core-sha256+utf8-text-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'row_id_encoding'
    AND registry."version" = v_row_id_encoding_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'v1:uuid:canonical-lowercase' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  IF (p_row_id COLLATE pg_catalog."C") IS NULL
     OR (p_row_id COLLATE pg_catalog."C") !~ ('^v1:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' COLLATE pg_catalog."C") THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'row_identity_mismatch';
  END IF;

  v_row_uuid := pg_catalog.substr((p_row_id COLLATE pg_catalog."C"), 9)::pg_catalog.uuid;

  IF ('v1:uuid:' || v_row_uuid::pg_catalog.text) IS DISTINCT FROM (p_row_id COLLATE pg_catalog."C") THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'row_identity_mismatch';
  END IF;

  IF (p_action COLLATE pg_catalog."C") IN ('INSERT', 'UPDATE') THEN
    IF p_new_payload IS NULL
       OR pg_catalog.jsonb_typeof(p_new_payload) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ002',
        MESSAGE = 'plan_state';
    END IF;
  ELSIF p_new_payload IS NOT NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'plan_state';
  END IF;

  IF (p_table_id COLLATE pg_catalog."C") = 'synthetic_protected_rows' THEN
    IF (p_action COLLATE pg_catalog."C") = 'INSERT' THEN
      IF EXISTS (
        SELECT 1
        FROM public.b32_synthetic_protected_rows AS target
        WHERE target."id" = v_row_uuid
      ) THEN
        RAISE EXCEPTION USING
          ERRCODE = 'PZ002',
          MESSAGE = 'plan_state';
      END IF;

      v_old_row_existed := FALSE;
      v_old_key := NULL;
      v_new_key := (p_row_id COLLATE pg_catalog."C");
      v_old_digest := NULL;
      v_new_projection := pg_catalog.jsonb_build_object(
        'tableId', (p_table_id COLLATE pg_catalog."C"),
        'rowId', (p_row_id COLLATE pg_catalog."C"),
        'payload', p_new_payload
      );
      v_new_digest := pg_catalog.sha256(
        pg_catalog.convert_to(
          v_new_projection::pg_catalog.text,
          'UTF8'::pg_catalog.name
        )
      );
    ELSIF (p_action COLLATE pg_catalog."C") = 'UPDATE' THEN
      SELECT target."payload"
      INTO v_old_payload
      FROM public.b32_synthetic_protected_rows AS target
      WHERE target."id" = v_row_uuid;

      IF NOT FOUND THEN
        RAISE EXCEPTION USING
          ERRCODE = 'PZ002',
          MESSAGE = 'plan_state';
      END IF;

      IF pg_catalog.jsonb_typeof(v_old_payload) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION USING
          ERRCODE = 'PZ002',
          MESSAGE = 'plan_state';
      END IF;

      v_old_row_existed := TRUE;
      v_old_key := (p_row_id COLLATE pg_catalog."C");
      v_new_key := (p_row_id COLLATE pg_catalog."C");
      v_old_projection := pg_catalog.jsonb_build_object(
        'tableId', (p_table_id COLLATE pg_catalog."C"),
        'rowId', (p_row_id COLLATE pg_catalog."C"),
        'payload', v_old_payload
      );
      v_new_projection := pg_catalog.jsonb_build_object(
        'tableId', (p_table_id COLLATE pg_catalog."C"),
        'rowId', (p_row_id COLLATE pg_catalog."C"),
        'payload', p_new_payload
      );

      IF v_old_projection IS NOT DISTINCT FROM v_new_projection THEN
        RAISE EXCEPTION USING
          ERRCODE = 'PZ002',
          MESSAGE = 'plan_state';
      END IF;

      v_old_digest := pg_catalog.sha256(
        pg_catalog.convert_to(
          v_old_projection::pg_catalog.text,
          'UTF8'::pg_catalog.name
        )
      );
      v_new_digest := pg_catalog.sha256(
        pg_catalog.convert_to(
          v_new_projection::pg_catalog.text,
          'UTF8'::pg_catalog.name
        )
      );
    ELSE
      SELECT target."payload"
      INTO v_old_payload
      FROM public.b32_synthetic_protected_rows AS target
      WHERE target."id" = v_row_uuid;

      IF NOT FOUND THEN
        RAISE EXCEPTION USING
          ERRCODE = 'PZ002',
          MESSAGE = 'plan_state';
      END IF;

      IF pg_catalog.jsonb_typeof(v_old_payload) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION USING
          ERRCODE = 'PZ002',
          MESSAGE = 'plan_state';
      END IF;

      v_old_row_existed := TRUE;
      v_old_key := (p_row_id COLLATE pg_catalog."C");
      v_new_key := NULL;
      v_old_projection := pg_catalog.jsonb_build_object(
        'tableId', (p_table_id COLLATE pg_catalog."C"),
        'rowId', (p_row_id COLLATE pg_catalog."C"),
        'payload', v_old_payload
      );
      v_old_digest := pg_catalog.sha256(
        pg_catalog.convert_to(
          v_old_projection::pg_catalog.text,
          'UTF8'::pg_catalog.name
        )
      );
      v_new_digest := NULL;
    END IF;
  ELSE
    IF (p_action COLLATE pg_catalog."C") = 'INSERT' THEN
      IF EXISTS (
        SELECT 1
        FROM public.b32_synthetic_protected_rows_alt AS target
        WHERE target."id" = v_row_uuid
      ) THEN
        RAISE EXCEPTION USING
          ERRCODE = 'PZ002',
          MESSAGE = 'plan_state';
      END IF;

      v_old_row_existed := FALSE;
      v_old_key := NULL;
      v_new_key := (p_row_id COLLATE pg_catalog."C");
      v_old_digest := NULL;
      v_new_projection := pg_catalog.jsonb_build_object(
        'tableId', (p_table_id COLLATE pg_catalog."C"),
        'rowId', (p_row_id COLLATE pg_catalog."C"),
        'payload', p_new_payload
      );
      v_new_digest := pg_catalog.sha256(
        pg_catalog.convert_to(
          v_new_projection::pg_catalog.text,
          'UTF8'::pg_catalog.name
        )
      );
    ELSIF (p_action COLLATE pg_catalog."C") = 'UPDATE' THEN
      SELECT target."payload"
      INTO v_old_payload
      FROM public.b32_synthetic_protected_rows_alt AS target
      WHERE target."id" = v_row_uuid;

      IF NOT FOUND THEN
        RAISE EXCEPTION USING
          ERRCODE = 'PZ002',
          MESSAGE = 'plan_state';
      END IF;

      IF pg_catalog.jsonb_typeof(v_old_payload) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION USING
          ERRCODE = 'PZ002',
          MESSAGE = 'plan_state';
      END IF;

      v_old_row_existed := TRUE;
      v_old_key := (p_row_id COLLATE pg_catalog."C");
      v_new_key := (p_row_id COLLATE pg_catalog."C");
      v_old_projection := pg_catalog.jsonb_build_object(
        'tableId', (p_table_id COLLATE pg_catalog."C"),
        'rowId', (p_row_id COLLATE pg_catalog."C"),
        'payload', v_old_payload
      );
      v_new_projection := pg_catalog.jsonb_build_object(
        'tableId', (p_table_id COLLATE pg_catalog."C"),
        'rowId', (p_row_id COLLATE pg_catalog."C"),
        'payload', p_new_payload
      );

      IF v_old_projection IS NOT DISTINCT FROM v_new_projection THEN
        RAISE EXCEPTION USING
          ERRCODE = 'PZ002',
          MESSAGE = 'plan_state';
      END IF;

      v_old_digest := pg_catalog.sha256(
        pg_catalog.convert_to(
          v_old_projection::pg_catalog.text,
          'UTF8'::pg_catalog.name
        )
      );
      v_new_digest := pg_catalog.sha256(
        pg_catalog.convert_to(
          v_new_projection::pg_catalog.text,
          'UTF8'::pg_catalog.name
        )
      );
    ELSE
      SELECT target."payload"
      INTO v_old_payload
      FROM public.b32_synthetic_protected_rows_alt AS target
      WHERE target."id" = v_row_uuid;

      IF NOT FOUND THEN
        RAISE EXCEPTION USING
          ERRCODE = 'PZ002',
          MESSAGE = 'plan_state';
      END IF;

      IF pg_catalog.jsonb_typeof(v_old_payload) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION USING
          ERRCODE = 'PZ002',
          MESSAGE = 'plan_state';
      END IF;

      v_old_row_existed := TRUE;
      v_old_key := (p_row_id COLLATE pg_catalog."C");
      v_new_key := NULL;
      v_old_projection := pg_catalog.jsonb_build_object(
        'tableId', (p_table_id COLLATE pg_catalog."C"),
        'rowId', (p_row_id COLLATE pg_catalog."C"),
        'payload', v_old_payload
      );
      v_old_digest := pg_catalog.sha256(
        pg_catalog.convert_to(
          v_old_projection::pg_catalog.text,
          'UTF8'::pg_catalog.name
        )
      );
      v_new_digest := NULL;
    END IF;
  END IF;

  INSERT INTO public.egress_private_write_set_items (
    "proofId",
    "ordinal",
    "tableId",
    "action",
    "rowId",
    "operationId",
    "oldRowExisted",
    "beforeImageVersion",
    "oldKey",
    "oldDigest",
    "newKey",
    "newDigest",
    "projectionVersion",
    "digestVersion",
    "rowIdEncodingVersion",
    "newPayload"
  )
  VALUES (
    v_proof_id,
    v_plan_count + 1,
    (p_table_id COLLATE pg_catalog."C"),
    (p_action COLLATE pg_catalog."C"),
    (p_row_id COLLATE pg_catalog."C"),
    NULL,
    v_old_row_existed,
    v_before_image_version,
    v_old_key,
    v_old_digest,
    v_new_key,
    v_new_digest,
    v_projection_version,
    v_digest_version,
    v_row_id_encoding_version,
    p_new_payload
  )
  RETURNING "ordinal"
  INTO v_returned_ordinal;

  IF NOT FOUND
     OR v_returned_ordinal IS DISTINCT FROM v_plan_count + 1 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'plan_state';
  END IF;

  RETURN v_returned_ordinal;
END;
$function$;
~~~

#### 4.5.3 owner 转移与入口 ACL

函数由 T 创建；角色图为 L→T→W，T→W 是直接成员边（SET TRUE、INHERIT FALSE、ADMIN FALSE）。T 既是当前 owner 又是 W 的成员，因此由 T 执行 ALTER FUNCTION OWNER TO W，随后 SET ROLE W 收敛 ACL。L 不存在直连 W 成员边。

~~~sql
ALTER FUNCTION public.b3_2_ordinary_prepare_fixture(
  pg_catalog.text,
  pg_catalog.text,
  pg_catalog.text,
  pg_catalog.jsonb,
  pg_catalog.text,
  pg_catalog.text,
  pg_catalog.text
)
OWNER TO b3_2_writer;
~~~

随后以 W 为当前角色执行 ACL：

~~~sql
SET LOCAL ROLE b3_2_writer;

REVOKE ALL PRIVILEGES
ON FUNCTION public.b3_2_ordinary_prepare_fixture(
  pg_catalog.text,
  pg_catalog.text,
  pg_catalog.text,
  pg_catalog.jsonb,
  pg_catalog.text,
  pg_catalog.text,
  pg_catalog.text
)
FROM PUBLIC;

REVOKE ALL PRIVILEGES
ON FUNCTION public.b3_2_ordinary_prepare_fixture(
  pg_catalog.text,
  pg_catalog.text,
  pg_catalog.text,
  pg_catalog.jsonb,
  pg_catalog.text,
  pg_catalog.text,
  pg_catalog.text
)
FROM b3_2_writer,
     b3_2_table_owner,
     b3_2_migrator,
     b3_2_stage2_fixture,
     b3_2_web,
     b3_2_worker,
     b3_2_adapter,
     b3_2_verifier,
     b3_2_fake_gateway;

GRANT EXECUTE
ON FUNCTION public.b3_2_ordinary_prepare_fixture(
  pg_catalog.text,
  pg_catalog.text,
  pg_catalog.text,
  pg_catalog.jsonb,
  pg_catalog.text,
  pg_catalog.text,
  pg_catalog.text
)
TO b3_2_stage2_ordinary_fixture;

RESET ROLE;
SET LOCAL ROLE b3_2_table_owner;
~~~

O 是唯一普通登录 grantee；W 是 owner，但其普通 EXECUTE 已显式撤销。W 仍保留对象所有权固有的管理与重新授权能力，属于可信部署边界。A2 必须对该完整签名分别核验 proacl、has_function_privilege 和实际 O/W/L 调用路径。

#### 4.5.4 prepare 调用图、读写集合与锁边界

~~~text
O --EXECUTE--> b3_2_ordinary_prepare_fixture [owner W, SECURITY DEFINER]
  --SELECT--> public.egress_private_transaction_proofs [当前 backend/xid proof]
  --SELECT--> public.egress_private_write_set_items [连续前缀、重复目标]
  --SELECT--> public.egress_private_write_set_seals
  --SELECT--> public.egress_private_write_consumptions
  --SELECT--> public.egress_private_write_finalizations
  --SELECT--> public.b3_2_version_registry [四项版本绑定]
  --SELECT--> one fixed synthetic target table [payload 前像；无 FOR UPDATE]
  --INSERT--> public.egress_private_write_set_items
      --BEFORE INSERT trigger--> public.b32_plan_insert_guard [owner T, INVOKER]
~~~

prepare 不调用普通 helper，不访问 gate，不新增行锁。proof、plan、seal、consumption、finalization、registry 的读取列均须落在 v0.2 精确表 ACL 与合同 §5.2 的 W SELECT 列闭集内；synthetic 读取只访问 id/payload，列权限已登记。plan INSERT 使用 16 列显式清单。BEFORE INSERT 守卫 public.b32_plan_insert_guard 以 T-owned/INVOKER 身份执行，独立核验 W/O、proof 绑定、四类版本、声明连续前缀、权威前像、payload、键和摘要，不能信任函数调用者自报值。




### 4.6 proof BEFORE INSERT 身份与版本守卫

#### 4.6.1 触发器职责和身份矩阵

proof 守卫是 T-owned、SECURITY INVOKER 的内部触发器函数，不属于 12 个固定 SECURITY DEFINER 入口，也不是普通内部调用 helper。它只通过 proof 表的 BEFORE INSERT 触发器运行，直接 EXECUTE 对 PUBLIC、T、W、L、O、M 及全部生产登录均为零。

| statement context | current_user | session_user | 结果 |
|---|---|---|---|
| ordinary proof-head 插入 | W | O | 允许 ORDINARY |
| MANAGEMENT_C proof-head 插入 | W | M | 允许 MANAGEMENT_C |
| L→W 直接插入 | W | L | PZ001/session_not_allowed |
| O 登录但提交 MANAGEMENT_C phase | W | O | PZ001/session_not_allowed |
| M 登录但提交 ORDINARY phase | W | M | PZ001/session_not_allowed |
| 其他登录 | W | 其他 | PZ001/session_not_allowed |
| 非 W 执行上下文 | 非 W | 任意 | PZ001/identity_context |

守卫在任何身份字段覆写前，先检查执行身份、fixture 登录集合、phase 与登录角色的一一对应，以及 operationId/fixtureTargets 的 phase 双向形态。只有认证通过后才覆写 NEW.backendPid、transactionId、sessionRole、writerRole、createdAt 和四个固定版本。它不信任调用者提供的身份、时间或版本值。

- ORDINARY：session_user 必须为 b3_2_stage2_ordinary_fixture；operationId 必须为 SQL NULL；fixtureTargets 必须是非空 JSONB array。
- MANAGEMENT_C：session_user 必须为 b3_2_stage2_fixture；operationId 必须非 NULL；fixtureTargets 必须为 SQL NULL。
- 不属于两个 fixture 登录集合，固定 PZ001/session_not_allowed；O/M 与 phase 不匹配同样固定 PZ001/session_not_allowed。只有登录与 phase 配对正确后，operationId/fixtureTargets 形态或头部绑定错误才固定 PZ001/proof_mismatch。
- 四个头部版本均固定为 1，分别重验 proof_schema、projection、digest、row_id_encoding 的 registry implementation。缺项或实现标识不符为 PZ002/unsupported_version。
- proof-head 仍负责 ORDINARY fixtureTargets 的逐元素形状、逻辑 tableId、重复项、rowId 编码与目标锁；本守卫不替代固定入口的目标验证。MANAGEMENT_C 入口核 READY/FROZEN 形态，守卫在接受登录与形态以后按 operationId 读取 initiatorLoginRole 并与真实登录核对。来源错使用固定 proof_mismatch/operation_source_mismatch；FK/CHECK 另行保证结构。

#### 4.6.2 完整 CREATE FUNCTION

函数由 T 创建并持有。它显式 SECURITY INVOKER，因此从 W-owned SECURITY DEFINER proof-head 调用的 INSERT 进入触发器后，current_user 仍为 W，而 session_user 保持真实 O/M 登录。禁止改为 SECURITY DEFINER，否则 current_user 会变为 T，破坏合同的 W 身份边界。

~~~sql
CREATE FUNCTION public.b32_proof_insert_guard()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
PARALLEL UNSAFE
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_implementation pg_catalog.text;
  v_initiator_login_role pg_catalog.text;
BEGIN
  IF current_user IS DISTINCT FROM 'b3_2_writer'::pg_catalog.name THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'identity_context';
  END IF;

  IF session_user IS DISTINCT FROM 'b3_2_stage2_ordinary_fixture'::pg_catalog.name
     AND session_user IS DISTINCT FROM 'b3_2_stage2_fixture'::pg_catalog.name THEN
    IF NEW."phase" = 'MANAGEMENT_C' THEN
      RAISE NOTICE 'b32_a3_proof_insert_managec_login_rejected';
    END IF;
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'session_not_allowed';
  END IF;

  IF NEW."phase" = 'ORDINARY' THEN
    IF session_user IS DISTINCT FROM 'b3_2_stage2_ordinary_fixture'::pg_catalog.name THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ001',
        MESSAGE = 'session_not_allowed';
    END IF;

    IF NEW."operationId" IS NOT NULL THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ001',
        MESSAGE = 'proof_mismatch';
    END IF;

    IF pg_catalog.jsonb_typeof(NEW."fixtureTargets") IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ001',
        MESSAGE = 'proof_mismatch';
    END IF;

    IF pg_catalog.jsonb_array_length(NEW."fixtureTargets") = 0 THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ001',
        MESSAGE = 'proof_mismatch';
    END IF;
  ELSIF NEW."phase" = 'MANAGEMENT_C' THEN
    IF session_user IS DISTINCT FROM 'b3_2_stage2_fixture'::pg_catalog.name THEN
      RAISE NOTICE 'b32_a3_proof_insert_managec_login_rejected';
      RAISE EXCEPTION USING
        ERRCODE = 'PZ001',
        MESSAGE = 'session_not_allowed';
    END IF;

    IF NEW."operationId" IS NULL
       OR NEW."fixtureTargets" IS NOT NULL THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ001',
        MESSAGE = 'proof_mismatch';
    END IF;

    SELECT operations."initiatorLoginRole"
    INTO v_initiator_login_role
    FROM public.egress_management_operations AS operations
    WHERE operations."id" = NEW."operationId";

    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
    END IF;
    IF v_initiator_login_role IS DISTINCT FROM session_user::pg_catalog.text THEN
      RAISE NOTICE 'b32_a3_proof_insert_managec_source_rejected';
      RAISE EXCEPTION USING
        ERRCODE = 'PZ001',
        MESSAGE = 'proof_mismatch/operation_source_mismatch';
    END IF;
  ELSE
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'proof_schema'
    AND registry."version" = 1;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'b3-2-proof-schema-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'projection'
    AND registry."version" = 1;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'b3-2-row-projection-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'digest'
    AND registry."version" = 1;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'pg-core-sha256+utf8-text-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'row_id_encoding'
    AND registry."version" = 1;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'v1:uuid:canonical-lowercase' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  NEW."backendPid" := pg_catalog.pg_backend_pid();
  NEW."transactionId" := pg_catalog.pg_current_xact_id();
  NEW."sessionRole" := session_user::pg_catalog.text;
  NEW."writerRole" := 'b3_2_writer';
  NEW."createdAt" := pg_catalog.transaction_timestamp();
  NEW."proofSchemaVersion" := 1;
  NEW."projectionVersion" := 1;
  NEW."digestVersion" := 1;
  NEW."rowIdEncodingVersion" := 1;

  RETURN NEW;
END;
$function$;
~~~

#### 4.6.3 CREATE TRIGGER 与直接 EXECUTE 撤销

T 创建函数后立即建立表绑定：

~~~sql
CREATE TRIGGER b32_proof_insert_guard
BEFORE INSERT
ON public.egress_private_transaction_proofs
FOR EACH ROW
EXECUTE FUNCTION public.b32_proof_insert_guard();
~~~

触发器绑定完成后，由 T 在同一迁移事务中撤销该内部函数的所有普通直接 EXECUTE：

~~~sql
REVOKE ALL PRIVILEGES
ON FUNCTION public.b32_proof_insert_guard()
FROM PUBLIC;

REVOKE ALL PRIVILEGES
ON FUNCTION public.b32_proof_insert_guard()
FROM b3_2_table_owner,
     b3_2_writer,
     b3_2_migrator,
     b3_2_stage2_ordinary_fixture,
     b3_2_stage2_fixture,
     b3_2_web,
     b3_2_worker,
     b3_2_adapter,
     b3_2_verifier,
     b3_2_fake_gateway;
~~~

不授予任何角色普通 EXECUTE。触发器通过已建立的表绑定运行；A2/A3 必须分别验证直接调用被 ACL 拒绝（`insufficient_privilege`）、真实 O/M 经固定入口成功进入守卫、L→W 被 session_user 拒绝，以及触发器绑定和 ACL 均未漂移。触发器函数 OID、owner、prosecdef=false、proconfig、tgtype/tgfoid、事件与名称顺序进入 internal_trigger_function_registry 和最终 manifest。




### 4.7 plan BEFORE INSERT 连续计划与权威前像守卫

#### 4.7.1 职责、身份与判定顺序

b32_plan_insert_guard 是 T-owned、SECURITY INVOKER 的内部触发器函数，不属于 12 个固定 SECURITY DEFINER 入口，也不是普通内部调用 helper。它只通过 egress_private_write_set_items 的 BEFORE INSERT、FOR EACH ROW 触发器运行。函数不修改 NEW，成功时原样返回 NEW。

prepare 由 W-owned SECURITY DEFINER 函数执行 INSERT，因此守卫中的 current_user=W、session_user=O。守卫先核两者，不能只看 session_user。L→W 的直接 INSERT 会在列权限层进入触发器后被 session_user 拒绝；O 本身没有 plan 表 INSERT 权限，也不能绕过 prepare 直接写表。

判定顺序严格承接 v0.19 §2.4 与 §5.4：

1. 核 current_user=W，否则 PZ001/identity_context；核 session_user=O，否则 PZ001/session_not_allowed。
2. 按当前 backend/xid 读取唯一 proof。必须与 NEW.proofId 相同，且 phase=ORDINARY、operationId SQL NULL、sessionRole=真实 session_user、writerRole=W、fixtureTargets 为非空 JSONB array。缺失或绑定不符为 PZ001/proof_mismatch。守卫同时防御检查声明数组的基本元素类型、固定 tableId/action 与重复目标，避免把畸形头部交给数组展开。
3. 按 §2.1 重验 NEW.beforeImageVersion、projectionVersion、digestVersion、rowIdEncodingVersion 的 registry implementation；projection/digest/rowIdEncoding 还必须分别与当前 proof 头一致。任何 NULL、非正值、头部不一致、registry 缺项或实现标识不符均 PZ002/unsupported_version。proof_schema 不在 plan 行中，不在本守卫重复绑定；由 proof-head、seal、execute 和提交门按合同重验。
4. 校验 NEW.tableId 属于两个固定逻辑标识、NEW.rowId 为规范小写 UUID 编码且往返一致，并且该 (tableId,rowId) 属于整份 fixtureTargets；未知身份为 PZ002/row_identity_mismatch。
5. 校验 action 属于 INSERT/UPDATE/DELETE 且与声明动作一致；NEW.operationId 必须为 SQL NULL。动作或 plan 形态不符为 PZ002/plan_state。
6. 当前 proof 不得已有 seal、consumption 或 finalization；已有 plan 必须是声明数组的连续前缀；NEW 必须恰是唯一下一目标且 ordinal=count+1。重复目标、缺口、跳序、已封存/已消费或 ordinal 不符均 PZ002/plan_state。
7. 校验 newPayload：INSERT/UPDATE 必须为 SQL 非 NULL JSONB object；DELETE 必须为 SQL NULL。JSON null 不等于 SQL NULL。
8. 按 tableId 进入两个固定静态分支，读取权威 synthetic 前像。INSERT 目标必须不存在；UPDATE/DELETE 目标必须恰存在一行。重新计算 oldRowExisted、oldKey/oldDigest、newKey/newDigest；UPDATE 先比较规范 JSONB 投影，等值更新拒绝 PZ002/plan_state。NEW 的所有派生列必须与重算结果逐项相等，否则 PZ002/plan_state。
9. 返回未改写的 NEW。守卫不插入其他证据，不取得 gate 或目标行锁，不调用普通 helper，不使用动态 SQL。

fixtureTargets 的逐元素完整语法、重复声明、rowId 编码与规范排序由唯一 O-authorized proof-head 先行校验并写入；proof 表后续不可变。本守卫再次检查数组类型、元素字段类型、固定逻辑值、重复身份以及当前 NEW 与完整声明/前缀的关系。它不把客户端传入的摘要当作权威数据，所有摘要都从实际前像和 NEW.newPayload 重新计算。

#### 4.7.2 完整 CREATE FUNCTION

函数由 T 创建并持有。必须显式 SECURITY INVOKER：当 W-owned SECURITY DEFINER prepare 执行 plan INSERT 时，触发器函数继续看到 current_user=W 与真实 session_user=O。不得改为 SECURITY DEFINER，否则 current_user 会变为 T，破坏 W 的列权限和身份边界。

~~~sql
CREATE FUNCTION public.b32_plan_insert_guard()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
PARALLEL UNSAFE
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_proof_id pg_catalog.uuid;
  v_phase pg_catalog.text;
  v_operation_id pg_catalog.uuid;
  v_session_role pg_catalog.text;
  v_writer_role pg_catalog.text;
  v_proof_projection_version pg_catalog.int4;
  v_proof_digest_version pg_catalog.int4;
  v_row_id_encoding_version pg_catalog.int4;
  v_fixture_targets pg_catalog.jsonb;

  v_plan_count pg_catalog.int8;
  v_plan_min_ordinal pg_catalog.int8;
  v_plan_max_ordinal pg_catalog.int8;

  v_declared_action pg_catalog.text;
  v_expected_table_id pg_catalog.text;
  v_expected_row_id pg_catalog.text;
  v_expected_action pg_catalog.text;

  v_implementation pg_catalog.text;
  v_row_uuid pg_catalog.uuid;

  v_old_payload pg_catalog.jsonb;
  v_old_projection pg_catalog.jsonb;
  v_new_projection pg_catalog.jsonb;

  v_expected_old_row_existed pg_catalog.bool;
  v_expected_old_key pg_catalog.text;
  v_expected_old_digest pg_catalog.bytea;
  v_expected_new_key pg_catalog.text;
  v_expected_new_digest pg_catalog.bytea;
BEGIN
  IF current_user IS DISTINCT FROM 'b3_2_writer'::pg_catalog.name THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'identity_context';
  END IF;

  IF session_user IS DISTINCT FROM 'b3_2_stage2_ordinary_fixture'::pg_catalog.name THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'session_not_allowed';
  END IF;

  SELECT
    proof."id",
    proof."phase",
    proof."operationId",
    proof."sessionRole",
    proof."writerRole",
    proof."projectionVersion",
    proof."digestVersion",
    proof."rowIdEncodingVersion",
    proof."fixtureTargets"
  INTO
    v_proof_id,
    v_phase,
    v_operation_id,
    v_session_role,
    v_writer_role,
    v_proof_projection_version,
    v_proof_digest_version,
    v_row_id_encoding_version,
    v_fixture_targets
  FROM public.egress_private_transaction_proofs AS proof
  WHERE proof."backendPid" = pg_catalog.pg_backend_pid()
    AND proof."transactionId" = pg_catalog.pg_current_xact_id();

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  IF v_proof_id IS DISTINCT FROM NEW."proofId"
     OR v_phase IS DISTINCT FROM 'ORDINARY'
     OR v_operation_id IS NOT NULL
     OR v_session_role IS DISTINCT FROM session_user::pg_catalog.text
     OR v_writer_role IS DISTINCT FROM 'b3_2_writer'
     OR pg_catalog.jsonb_typeof(v_fixture_targets) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  IF pg_catalog.jsonb_array_length(v_fixture_targets) = 0 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_array_elements(v_fixture_targets) AS declared(value)
    WHERE pg_catalog.jsonb_typeof(declared.value) IS DISTINCT FROM 'object'
       OR pg_catalog.jsonb_typeof(declared.value -> 'tableId') IS DISTINCT FROM 'string'
       OR pg_catalog.jsonb_typeof(declared.value -> 'rowId') IS DISTINCT FROM 'string'
       OR pg_catalog.jsonb_typeof(declared.value -> 'action') IS DISTINCT FROM 'string'
       OR declared.value ->> 'tableId' NOT IN (
         'synthetic_protected_rows',
         'synthetic_protected_rows_alt'
       )
       OR declared.value ->> 'action' NOT IN ('INSERT', 'UPDATE', 'DELETE')
       OR ((declared.value ->> 'rowId') COLLATE pg_catalog."C")
            !~ ('^v1:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' COLLATE pg_catalog."C")
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_array_elements(v_fixture_targets) AS declared(value)
    GROUP BY
      declared.value ->> 'tableId',
      declared.value ->> 'rowId'
    HAVING pg_catalog.count(*) > 1
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  IF NEW."beforeImageVersion" IS NULL
     OR NEW."beforeImageVersion" <= 0
     OR NEW."projectionVersion" IS NULL
     OR NEW."projectionVersion" IS DISTINCT FROM v_proof_projection_version
     OR NEW."digestVersion" IS NULL
     OR NEW."digestVersion" IS DISTINCT FROM v_proof_digest_version
     OR NEW."rowIdEncodingVersion" IS NULL
     OR NEW."rowIdEncodingVersion" IS DISTINCT FROM v_row_id_encoding_version THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'before_image'
    AND registry."version" = NEW."beforeImageVersion";

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'b3-2-before-image-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'projection'
    AND registry."version" = NEW."projectionVersion";

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'b3-2-row-projection-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'digest'
    AND registry."version" = NEW."digestVersion";

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'pg-core-sha256+utf8-text-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'row_id_encoding'
    AND registry."version" = NEW."rowIdEncodingVersion";

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'v1:uuid:canonical-lowercase' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  IF NEW."tableId" IS NULL
     OR NEW."tableId" NOT IN (
       'synthetic_protected_rows',
       'synthetic_protected_rows_alt'
     ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'row_identity_mismatch';
  END IF;

  IF NEW."rowId" IS NULL
     OR (NEW."rowId" COLLATE pg_catalog."C") !~ ('^v1:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' COLLATE pg_catalog."C") THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'row_identity_mismatch';
  END IF;

  v_row_uuid := pg_catalog.substr(NEW."rowId", 9)::pg_catalog.uuid;

  IF ('v1:uuid:' || v_row_uuid::pg_catalog.text) IS DISTINCT FROM NEW."rowId" THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'row_identity_mismatch';
  END IF;

  SELECT declared.value ->> 'action'
  INTO v_declared_action
  FROM pg_catalog.jsonb_array_elements(v_fixture_targets) AS declared(value)
  WHERE declared.value ->> 'tableId' = NEW."tableId"
    AND declared.value ->> 'rowId' = NEW."rowId";

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'row_identity_mismatch';
  END IF;

  IF NEW."action" IS NULL
     OR NEW."action" NOT IN ('INSERT', 'UPDATE', 'DELETE')
     OR v_declared_action IS DISTINCT FROM NEW."action"
     OR NEW."operationId" IS NOT NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'plan_state';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.egress_private_write_set_seals AS seal
    WHERE seal."proofId" = v_proof_id
  ) OR EXISTS (
    SELECT 1
    FROM public.egress_private_write_consumptions AS consumption
    WHERE consumption."proofId" = v_proof_id
  ) OR EXISTS (
    SELECT 1
    FROM public.egress_private_write_finalizations AS finalization
    WHERE finalization."proofId" = v_proof_id
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'plan_state';
  END IF;

  SELECT
    pg_catalog.count(*),
    pg_catalog.min(plan."ordinal"),
    pg_catalog.max(plan."ordinal")
  INTO
    v_plan_count,
    v_plan_min_ordinal,
    v_plan_max_ordinal
  FROM public.egress_private_write_set_items AS plan
  WHERE plan."proofId" = v_proof_id;

  IF v_plan_count > 0 THEN
    IF v_plan_min_ordinal IS DISTINCT FROM 1::pg_catalog.int8
       OR v_plan_max_ordinal IS DISTINCT FROM v_plan_count THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ002',
        MESSAGE = 'plan_state';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.egress_private_write_set_items AS existing
      WHERE existing."proofId" = v_proof_id
        AND (
          existing."operationId" IS NOT NULL
          OR NOT EXISTS (
            SELECT 1
            FROM pg_catalog.jsonb_array_elements(v_fixture_targets)
              WITH ORDINALITY AS declared(value, ordinal)
            WHERE declared.ordinal = existing."ordinal"
              AND declared.value ->> 'tableId' = existing."tableId"
              AND declared.value ->> 'rowId' = existing."rowId"
              AND declared.value ->> 'action' = existing."action"
          )
        )
    ) THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ002',
        MESSAGE = 'plan_state';
    END IF;
  END IF;

  IF v_plan_count >= pg_catalog.jsonb_array_length(v_fixture_targets) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'plan_state';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.egress_private_write_set_items AS existing
    WHERE existing."proofId" = v_proof_id
      AND existing."tableId" = NEW."tableId"
      AND existing."rowId" = NEW."rowId"
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'plan_state';
  END IF;

  SELECT
    declared.value ->> 'tableId',
    declared.value ->> 'rowId',
    declared.value ->> 'action'
  INTO
    v_expected_table_id,
    v_expected_row_id,
    v_expected_action
  FROM pg_catalog.jsonb_array_elements(v_fixture_targets)
    WITH ORDINALITY AS declared(value, ordinal)
  WHERE declared.ordinal = v_plan_count + 1;

  IF NOT FOUND
     OR v_expected_table_id IS DISTINCT FROM NEW."tableId"
     OR v_expected_row_id IS DISTINCT FROM NEW."rowId"
     OR v_expected_action IS DISTINCT FROM NEW."action"
     OR NEW."ordinal" IS DISTINCT FROM v_plan_count + 1 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'plan_state';
  END IF;

  IF NEW."action" IN ('INSERT', 'UPDATE') THEN
    IF NEW."newPayload" IS NULL
       OR pg_catalog.jsonb_typeof(NEW."newPayload") IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ002',
        MESSAGE = 'plan_state';
    END IF;
  ELSIF NEW."newPayload" IS NOT NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'plan_state';
  END IF;

  IF NEW."tableId" = 'synthetic_protected_rows' THEN
    IF NEW."action" = 'INSERT' THEN
      IF EXISTS (
        SELECT 1
        FROM public.b32_synthetic_protected_rows AS target
        WHERE target."id" = v_row_uuid
      ) THEN
        RAISE EXCEPTION USING
          ERRCODE = 'PZ002',
          MESSAGE = 'plan_state';
      END IF;

      v_expected_old_row_existed := FALSE;
      v_old_payload := NULL;
    ELSE
      SELECT target."payload"
      INTO v_old_payload
      FROM public.b32_synthetic_protected_rows AS target
      WHERE target."id" = v_row_uuid;

      IF NOT FOUND THEN
        RAISE EXCEPTION USING
          ERRCODE = 'PZ002',
          MESSAGE = 'plan_state';
      END IF;

      IF pg_catalog.jsonb_typeof(v_old_payload) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION USING
          ERRCODE = 'PZ002',
          MESSAGE = 'plan_state';
      END IF;

      v_expected_old_row_existed := TRUE;
    END IF;
  ELSE
    IF NEW."action" = 'INSERT' THEN
      IF EXISTS (
        SELECT 1
        FROM public.b32_synthetic_protected_rows_alt AS target
        WHERE target."id" = v_row_uuid
      ) THEN
        RAISE EXCEPTION USING
          ERRCODE = 'PZ002',
          MESSAGE = 'plan_state';
      END IF;

      v_expected_old_row_existed := FALSE;
      v_old_payload := NULL;
    ELSE
      SELECT target."payload"
      INTO v_old_payload
      FROM public.b32_synthetic_protected_rows_alt AS target
      WHERE target."id" = v_row_uuid;

      IF NOT FOUND THEN
        RAISE EXCEPTION USING
          ERRCODE = 'PZ002',
          MESSAGE = 'plan_state';
      END IF;

      IF pg_catalog.jsonb_typeof(v_old_payload) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION USING
          ERRCODE = 'PZ002',
          MESSAGE = 'plan_state';
      END IF;

      v_expected_old_row_existed := TRUE;
    END IF;
  END IF;

  IF v_expected_old_row_existed THEN
    v_expected_old_key := NEW."rowId";
    v_old_projection := pg_catalog.jsonb_build_object(
      'tableId', NEW."tableId",
      'rowId', NEW."rowId",
      'payload', v_old_payload
    );
    v_expected_old_digest := pg_catalog.sha256(
      pg_catalog.convert_to(
        v_old_projection::pg_catalog.text,
        'UTF8'::pg_catalog.name
      )
    );
  ELSE
    v_expected_old_key := NULL;
    v_expected_old_digest := NULL;
  END IF;

  IF NEW."action" IN ('INSERT', 'UPDATE') THEN
    v_expected_new_key := NEW."rowId";
    v_new_projection := pg_catalog.jsonb_build_object(
      'tableId', NEW."tableId",
      'rowId', NEW."rowId",
      'payload', NEW."newPayload"
    );
    v_expected_new_digest := pg_catalog.sha256(
      pg_catalog.convert_to(
        v_new_projection::pg_catalog.text,
        'UTF8'::pg_catalog.name
      )
    );
  ELSE
    v_expected_new_key := NULL;
    v_expected_new_digest := NULL;
  END IF;

  IF NEW."action" = 'UPDATE'
     AND v_old_projection IS NOT DISTINCT FROM v_new_projection THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'plan_state';
  END IF;

  IF NEW."oldRowExisted" IS DISTINCT FROM v_expected_old_row_existed
     OR NEW."oldKey" IS DISTINCT FROM v_expected_old_key
     OR NEW."oldDigest" IS DISTINCT FROM v_expected_old_digest
     OR NEW."newKey" IS DISTINCT FROM v_expected_new_key
     OR NEW."newDigest" IS DISTINCT FROM v_expected_new_digest THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'plan_state';
  END IF;

  RETURN NEW;
END;
$function$;
~~~

#### 4.7.3 CREATE TRIGGER 与普通直接 EXECUTE ACL

T 创建函数后，在同一迁移事务内建立唯一 BEFORE INSERT ROW 绑定：

~~~sql
CREATE TRIGGER b32_plan_insert_guard
BEFORE INSERT
ON public.egress_private_write_set_items
FOR EACH ROW
EXECUTE FUNCTION public.b32_plan_insert_guard();
~~~

触发器绑定后，由 T 撤销所有普通直接 EXECUTE ACL：

~~~sql
REVOKE ALL PRIVILEGES
ON FUNCTION public.b32_plan_insert_guard()
FROM PUBLIC;

REVOKE ALL PRIVILEGES
ON FUNCTION public.b32_plan_insert_guard()
FROM b3_2_table_owner,
     b3_2_writer,
     b3_2_migrator,
     b3_2_stage2_ordinary_fixture,
     b3_2_stage2_fixture,
     b3_2_web,
     b3_2_worker,
     b3_2_adapter,
     b3_2_verifier,
     b3_2_fake_gateway;
~~~

不向任何角色授予普通直接 EXECUTE。T 作为函数 owner 仍具有对象所有权固有的管理/授权能力，该能力属于可信部署边界，不能误记为普通 ACL 授权；W/O/L/M 与生产登录均不得获得直接调用权。运行时由表触发器绑定调用，不要求 O 获得触发器函数 EXECUTE。

#### 4.7.4 调用图、读写集合与锁边界

~~~text
O --EXECUTE--> b3_2_ordinary_prepare_fixture [owner W, SECURITY DEFINER]
  --INSERT (16 explicit columns)--> public.egress_private_write_set_items
      --BEFORE INSERT ROW--> public.b32_plan_insert_guard [owner T, SECURITY INVOKER]
          --SELECT--> public.egress_private_transaction_proofs [current backend/xid]
          --SELECT--> public.b3_2_version_registry [before_image/projection/digest/row_id_encoding]
          --SELECT--> public.egress_private_write_set_seals [proofId]
          --SELECT--> public.egress_private_write_consumptions [proofId]
          --SELECT--> public.egress_private_write_finalizations [proofId]
          --SELECT--> public.egress_private_write_set_items [prefix/ordinal/duplicate]
          --SELECT--> one fixed synthetic target table [id/payload; no row lock]
          --RETURN NEW unchanged
~~~

W 的 §5.2 SELECT 列闭集足以覆盖守卫读取：proof 只读当前绑定与 fixtureTargets 所需列；version registry 只读 kind/version/implementation；seal、consumption、finalization 只读 proofId；plan 只读 proofId/ordinal/tableId/rowId/action；synthetic 只读 id/payload。plan INSERT 仍使用固定 16 列显式清单，不授表级 INSERT 或额外列权限。

守卫不调用 `b3_2_ordinary_scope_helper(uuid)`，不取得 gate 或 synthetic 目标行锁，不执行 DML，也不修改 NEW。UPDATE/DELETE 的目标行锁由 proof-head 在当前事务先行取得；INSERT 的目标缺失检查由同一事务内已持有的 gate 行锁串行化。守卫中的 SELECT 均为普通读取；plan FK 的 PostgreSQL 内部 RI 检查锁另按合同记录，不把它们算成显式目标协调锁。任何未来入口若可在没有 proof-head 协调锁的情况下调用该 INSERT 路径，均属于静态调用图违规。

A2/A3 必须验证：O 经唯一 prepare 路径可触发守卫并成功追加；L→W 直接 INSERT 在 proof/约束检查前返回 PZ001/session_not_allowed；非 W 执行身份为 PZ001/identity_context；错 proof、旧事务头、MANAGEMENT_C proof 为 PZ001/proof_mismatch；不支持版本为 PZ002/unsupported_version；错误声明、跳序、重复目标、已 seal/消费、错误 payload、伪造前像/摘要、no-op UPDATE 均为 PZ002/plan_state；非规范 rowId/未知 tableId 为 PZ002/row_identity_mismatch。另核直接函数调用 ACL、owner、prosecdef=false、proconfig、触发器 tgfoid/tgtype/启用状态与同事件 ASCII 名称顺序；A2 还须执行 §2.1 的数据库/列 collation 检查。所有这些目前均为设计断言，尚未实测。




### 4.8 ordinary seal 固定入口与 seal BEFORE INSERT 守卫

#### 4.8.1 固定职责、身份与判定顺序

public.b3_2_ordinary_seal_fixture() 是第三个 ORDINARY 固定 SECURITY DEFINER 入口，owner=W，唯一普通登录 grantee=O，无参数，返回当前 proof.id。它只在当前顶层事务中封存已经完整追加的 plan；不执行 synthetic DML，不提交事务，不写 consumption/finalization，也不改变 proof 或 plan。

public.b32_seal_insert_guard() 是 T-owned、SECURITY INVOKER 内部触发器函数，只由 egress_private_write_set_seals 的 BEFORE INSERT、FOR EACH ROW 触发。它不属于 12 个固定入口，也不是普通内部 helper。入口和守卫分别读取当前 backend/xid proof、分别校验完整 plan、分别构造固定封存数组并分别计算 SHA-256；守卫不信任入口提供的 planCount、planDigest、版本或 sealedAt。

判定顺序：

1. 入口和守卫均先核 current_user=W，否则 PZ001/identity_context；再核 session_user=O，否则 PZ001/session_not_allowed。
2. 以当前 backendPid/xid 读取唯一 proof，核 ORDINARY、operationId SQL NULL、真实 sessionRole、固定 writerRole=W 和非空 fixtureTargets；缺失、错登录/phase、跨事务或头部绑定不符均 PZ001/proof_mismatch。守卫另核 NEW.proofId 必须等于该 proof.id。
3. 重验 proof_schema、projection、digest、row_id_encoding、seal_digest_algorithm 五类版本及 implementation；每条 plan 的 before_image、projection、digest、row_id_encoding 版本也逐条重验。缺项、版本不匹配或实现标识不符为 PZ002/unsupported_version。
4. 当前 proof 不得已有 seal、consumption 或 finalization。plan 必须至少一条，ordinal 从 1 连续到 count，count 必须等于 fixtureTargets 数组长度，并且每个 ordinal 的 tableId/rowId/action 与声明逐项一致。任一不符为 PZ002/seal_state。
5. 逐条核 plan 的 operationId、逻辑 tableId、action、规范 rowId、oldRowExisted、oldKey/oldDigest、newKey/newDigest、newPayload 形态；摘要非空时恰为 32 字节。状态或内容不符为 PZ002/seal_state。
6. 按合同 v0.19 §2.3 / 甲2.2 构造固定 JSONB 数组：外层 12 项，plan 条目 15 项，条目在 jsonb_agg 内按 ordinal 升序。SQL NULL 固定占 JSON null；UUID 与 xid8 转规范文本；oldDigest/newDigest 先编码为小写 hex；不把 bytea 直接交给 JSONB 构造器。对整个数组的 jsonb::text UTF-8 字节计算内建 SHA-256。
7. 入口把计算值写入 seal；守卫独立重算并要求 NEW.proofId、planCount、planDigest、digestVersion、sealDigestAlgorithmVersion 全部一致。NEW.sealedAt 必须等于当前事务的 transaction_timestamp()；守卫再次将其赋为同一事务时间后返回 NEW。任何不一致为 PZ002/seal_state。
8. 无既有 seal、无消费/最终记录、计划完整且全部比较通过才允许插入。seal 的 PK 只是独立结构兜底，不能用 `unique_violation` 代替守卫的 PZ002/seal_state。

入口与守卫都不调用新增 helper、不执行动态 SQL、不取得额外 gate/synthetic 锁、不修改 plan，不吞异常。proof-head 已在同一事务取得 gate 和目标协调锁；seal 只读取已协调的 proof/plan 与证据状态。两个函数重复实现必要的完整性校验和摘要表达式，避免通过额外普通调用边扩大能力面。

#### 4.8.2 完整 CREATE FUNCTION：ordinary seal

以下由 T 创建，随后转移给 W。固定属性为 SECURITY DEFINER、VOLATILE、PARALLEL UNSAFE、search_path = pg_catalog, pg_temp。代码与守卫使用相同的局部变量、验证顺序和 JSONB 数组布局；不是共享函数调用。

~~~sql
CREATE FUNCTION public.b3_2_ordinary_seal_fixture()
RETURNS pg_catalog.uuid
LANGUAGE plpgsql
VOLATILE
PARALLEL UNSAFE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_proof_id pg_catalog.uuid;
  v_phase pg_catalog.text;
  v_operation_id pg_catalog.uuid;
  v_backend_pid pg_catalog.int4;
  v_transaction_id pg_catalog.xid8;
  v_session_role pg_catalog.text;
  v_writer_role pg_catalog.text;
  v_proof_schema_version pg_catalog.int4;
  v_projection_version pg_catalog.int4;
  v_digest_version pg_catalog.int4;
  v_row_id_encoding_version pg_catalog.int4;
  v_fixture_targets pg_catalog.jsonb;
  v_seal_digest_algorithm_version pg_catalog.int4 := 1;
  v_implementation pg_catalog.text;
  v_plan_count pg_catalog.int8;
  v_plan_min_ordinal pg_catalog.int8;
  v_plan_max_ordinal pg_catalog.int8;
  v_plan_items pg_catalog.jsonb;
  v_seal_input pg_catalog.jsonb;
  v_plan_digest pg_catalog.bytea;
  v_returned_proof_id pg_catalog.uuid;
BEGIN

  IF current_user IS DISTINCT FROM 'b3_2_writer'::pg_catalog.name THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'identity_context';
  END IF;

  IF session_user IS DISTINCT FROM 'b3_2_stage2_ordinary_fixture'::pg_catalog.name THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'session_not_allowed';
  END IF;

  SELECT
    proof."id",
    proof."phase",
    proof."operationId",
    proof."backendPid",
    proof."transactionId",
    proof."sessionRole",
    proof."writerRole",
    proof."proofSchemaVersion",
    proof."projectionVersion",
    proof."digestVersion",
    proof."rowIdEncodingVersion",
    proof."fixtureTargets"
  INTO
    v_proof_id,
    v_phase,
    v_operation_id,
    v_backend_pid,
    v_transaction_id,
    v_session_role,
    v_writer_role,
    v_proof_schema_version,
    v_projection_version,
    v_digest_version,
    v_row_id_encoding_version,
    v_fixture_targets
  FROM public.egress_private_transaction_proofs AS proof
  WHERE proof."backendPid" = pg_catalog.pg_backend_pid()
    AND proof."transactionId" = pg_catalog.pg_current_xact_id();

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  IF v_phase IS DISTINCT FROM 'ORDINARY'
     OR v_operation_id IS NOT NULL
     OR v_backend_pid IS DISTINCT FROM pg_catalog.pg_backend_pid()
     OR v_transaction_id IS DISTINCT FROM pg_catalog.pg_current_xact_id()
     OR v_session_role IS DISTINCT FROM session_user::pg_catalog.text
     OR v_writer_role IS DISTINCT FROM 'b3_2_writer'
     OR pg_catalog.jsonb_typeof(v_fixture_targets) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  IF pg_catalog.jsonb_array_length(v_fixture_targets) = 0 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  IF v_proof_schema_version IS NULL OR v_proof_schema_version <= 0
     OR v_projection_version IS NULL OR v_projection_version <= 0
     OR v_digest_version IS NULL OR v_digest_version <= 0
     OR v_row_id_encoding_version IS NULL OR v_row_id_encoding_version <= 0 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'proof_schema'
    AND registry."version" = v_proof_schema_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'b3-2-proof-schema-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'projection'
    AND registry."version" = v_projection_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'b3-2-row-projection-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'digest'
    AND registry."version" = v_digest_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'pg-core-sha256+utf8-text-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'row_id_encoding'
    AND registry."version" = v_row_id_encoding_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'v1:uuid:canonical-lowercase' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'seal_digest_algorithm'
    AND registry."version" = v_seal_digest_algorithm_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'pg-core-sha256+utf8-text-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.egress_private_write_set_items AS plan
    WHERE plan."proofId" = v_proof_id
      AND (
        plan."beforeImageVersion" IS NULL
        OR plan."beforeImageVersion" <= 0
        OR plan."projectionVersion" IS DISTINCT FROM v_projection_version
        OR plan."digestVersion" IS DISTINCT FROM v_digest_version
        OR plan."rowIdEncodingVersion" IS DISTINCT FROM v_row_id_encoding_version
        OR NOT EXISTS (
          SELECT 1
          FROM public.b3_2_version_registry AS registry
          WHERE registry."kind" = 'before_image'
            AND registry."version" = plan."beforeImageVersion"
            AND registry."implementation" = 'b3-2-before-image-v1'
        )
        OR NOT EXISTS (
          SELECT 1
          FROM public.b3_2_version_registry AS registry
          WHERE registry."kind" = 'projection'
            AND registry."version" = plan."projectionVersion"
            AND registry."implementation" = 'b3-2-row-projection-v1'
        )
        OR NOT EXISTS (
          SELECT 1
          FROM public.b3_2_version_registry AS registry
          WHERE registry."kind" = 'digest'
            AND registry."version" = plan."digestVersion"
            AND registry."implementation" = 'pg-core-sha256+utf8-text-v1'
        )
        OR NOT EXISTS (
          SELECT 1
          FROM public.b3_2_version_registry AS registry
          WHERE registry."kind" = 'row_id_encoding'
            AND registry."version" = plan."rowIdEncodingVersion"
            AND registry."implementation" = 'v1:uuid:canonical-lowercase'
        )
      )
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.egress_private_write_set_seals AS seal
    WHERE seal."proofId" = v_proof_id
  ) OR EXISTS (
    SELECT 1
    FROM public.egress_private_write_consumptions AS consumption
    WHERE consumption."proofId" = v_proof_id
  ) OR EXISTS (
    SELECT 1
    FROM public.egress_private_write_finalizations AS finalization
    WHERE finalization."proofId" = v_proof_id
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'seal_state';
  END IF;

  SELECT
    pg_catalog.count(*),
    pg_catalog.min(plan."ordinal"),
    pg_catalog.max(plan."ordinal")
  INTO
    v_plan_count,
    v_plan_min_ordinal,
    v_plan_max_ordinal
  FROM public.egress_private_write_set_items AS plan
  WHERE plan."proofId" = v_proof_id;

  IF v_plan_count <= 0
     OR v_plan_min_ordinal IS DISTINCT FROM 1::pg_catalog.int8
     OR v_plan_max_ordinal IS DISTINCT FROM v_plan_count
     OR v_plan_count IS DISTINCT FROM
        pg_catalog.jsonb_array_length(v_fixture_targets)::pg_catalog.int8 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'seal_state';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.egress_private_write_set_items AS plan
    WHERE plan."proofId" = v_proof_id
      AND (
        plan."operationId" IS NOT NULL
        OR plan."tableId" IS NULL
        OR plan."tableId" NOT IN (
          'synthetic_protected_rows',
          'synthetic_protected_rows_alt'
        )
        OR plan."action" IS NULL
        OR plan."action" NOT IN ('INSERT', 'UPDATE', 'DELETE')
        OR plan."rowId" IS NULL
        OR (plan."rowId" COLLATE pg_catalog."C") !~ ('^v1:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' COLLATE pg_catalog."C")
        OR CASE
          WHEN (plan."rowId" COLLATE pg_catalog."C") ~ ('^v1:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' COLLATE pg_catalog."C")
            THEN ('v1:uuid:' || pg_catalog.substr(plan."rowId", 9)::pg_catalog.uuid::pg_catalog.text)
                 IS DISTINCT FROM plan."rowId"
          ELSE TRUE
        END
        OR NOT EXISTS (
          SELECT 1
          FROM pg_catalog.jsonb_array_elements(v_fixture_targets)
            WITH ORDINALITY AS declared(value, ordinal)
          WHERE declared.ordinal = plan."ordinal"
            AND declared.value ->> 'tableId' = plan."tableId"
            AND declared.value ->> 'rowId' = plan."rowId"
            AND declared.value ->> 'action' = plan."action"
        )
        OR CASE
          WHEN plan."action" = 'INSERT' THEN
            plan."oldRowExisted" IS DISTINCT FROM FALSE
            OR plan."oldKey" IS NOT NULL
            OR plan."oldDigest" IS NOT NULL
            OR plan."newKey" IS DISTINCT FROM plan."rowId"
            OR plan."newDigest" IS NULL
            OR pg_catalog.octet_length(plan."newDigest") IS DISTINCT FROM 32
            OR pg_catalog.jsonb_typeof(plan."newPayload") IS DISTINCT FROM 'object'
          WHEN plan."action" = 'UPDATE' THEN
            plan."oldRowExisted" IS DISTINCT FROM TRUE
            OR plan."oldKey" IS DISTINCT FROM plan."rowId"
            OR plan."oldDigest" IS NULL
            OR pg_catalog.octet_length(plan."oldDigest") IS DISTINCT FROM 32
            OR plan."newKey" IS DISTINCT FROM plan."rowId"
            OR plan."newDigest" IS NULL
            OR pg_catalog.octet_length(plan."newDigest") IS DISTINCT FROM 32
            OR plan."oldDigest" IS NOT DISTINCT FROM plan."newDigest"
            OR pg_catalog.jsonb_typeof(plan."newPayload") IS DISTINCT FROM 'object'
          WHEN plan."action" = 'DELETE' THEN
            plan."oldRowExisted" IS DISTINCT FROM TRUE
            OR plan."oldKey" IS DISTINCT FROM plan."rowId"
            OR plan."oldDigest" IS NULL
            OR pg_catalog.octet_length(plan."oldDigest") IS DISTINCT FROM 32
            OR plan."newKey" IS NOT NULL
            OR plan."newDigest" IS NOT NULL
            OR plan."newPayload" IS NOT NULL
          ELSE TRUE
        END
      )
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'seal_state';
  END IF;

  SELECT pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_array(
      plan."ordinal",
      plan."tableId",
      plan."action",
      plan."rowId",
      plan."operationId"::pg_catalog.text,
      plan."oldRowExisted",
      plan."beforeImageVersion",
      plan."oldKey",
      CASE
        WHEN plan."oldDigest" IS NULL THEN NULL
        ELSE pg_catalog.encode(plan."oldDigest", 'hex')
      END,
      plan."newKey",
      CASE
        WHEN plan."newDigest" IS NULL THEN NULL
        ELSE pg_catalog.encode(plan."newDigest", 'hex')
      END,
      plan."projectionVersion",
      plan."digestVersion",
      plan."rowIdEncodingVersion",
      plan."newPayload"
    )
    ORDER BY plan."ordinal"
  )
  INTO v_plan_items
  FROM public.egress_private_write_set_items AS plan
  WHERE plan."proofId" = v_proof_id;

  v_seal_input := pg_catalog.jsonb_build_array(
    v_proof_id::pg_catalog.text,
    v_phase,
    v_operation_id::pg_catalog.text,
    v_backend_pid,
    v_transaction_id::pg_catalog.text,
    v_session_role,
    v_writer_role,
    v_proof_schema_version,
    v_row_id_encoding_version,
    v_seal_digest_algorithm_version,
    v_plan_count,
    v_plan_items
  );

  v_plan_digest := pg_catalog.sha256(
    pg_catalog.convert_to(
      v_seal_input::pg_catalog.text,
      'UTF8'::pg_catalog.name
    )
  );

  INSERT INTO public.egress_private_write_set_seals (
    "proofId",
    "planCount",
    "planDigest",
    "digestVersion",
    "sealDigestAlgorithmVersion",
    "sealedAt"
  )
  VALUES (
    v_proof_id,
    v_plan_count,
    v_plan_digest,
    v_digest_version,
    v_seal_digest_algorithm_version,
    pg_catalog.transaction_timestamp()
  )
  RETURNING "proofId"
  INTO v_returned_proof_id;

  IF NOT FOUND
     OR v_returned_proof_id IS DISTINCT FROM v_proof_id THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'seal_state';
  END IF;

  RETURN v_returned_proof_id;
END;
$function$;
~~~

#### 4.8.3 ordinary seal owner 转移与入口 ACL

函数由 T 创建；T→W 是角色图 L→T→W 中的直接成员边，因此由 T 作为当前 owner 执行 owner 转移。

~~~sql
ALTER FUNCTION public.b3_2_ordinary_seal_fixture()
OWNER TO b3_2_writer;

SET LOCAL ROLE b3_2_writer;

REVOKE ALL PRIVILEGES
ON FUNCTION public.b3_2_ordinary_seal_fixture()
FROM PUBLIC;

REVOKE ALL PRIVILEGES
ON FUNCTION public.b3_2_ordinary_seal_fixture()
FROM b3_2_writer,
     b3_2_table_owner,
     b3_2_migrator,
     b3_2_stage2_fixture,
     b3_2_web,
     b3_2_worker,
     b3_2_adapter,
     b3_2_verifier,
     b3_2_fake_gateway;

GRANT EXECUTE
ON FUNCTION public.b3_2_ordinary_seal_fixture()
TO b3_2_stage2_ordinary_fixture;

RESET ROLE;
SET LOCAL ROLE b3_2_table_owner;
~~~

O 是唯一普通登录 grantee。W 是函数 owner，但其普通 EXECUTE 已撤销；W 保留的对象所有权与重新授权能力属于可信部署边界。不得向 MANAGEMENT_C fixture、L、P 或生产登录授予此入口。A2 必须按完整零参数签名核验 owner、prosecdef、proconfig、proacl、has_function_privilege 和实际调用路径。

#### 4.8.4 完整 CREATE FUNCTION：seal BEFORE INSERT INVOKER guard

守卫由 T 创建并持有。必须显式 SECURITY INVOKER：在 W-owned seal 入口发起 INSERT 时，触发器函数看到 current_user=W 与真实 session_user=O；L→W 直写则看到 current_user=W、session_user=L，并在查 proof、查 seal、唯一键冲突及 FK 前以 PZ001/session_not_allowed 拒绝。

~~~sql
CREATE FUNCTION public.b32_seal_insert_guard()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
PARALLEL UNSAFE
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_proof_id pg_catalog.uuid;
  v_phase pg_catalog.text;
  v_operation_id pg_catalog.uuid;
  v_backend_pid pg_catalog.int4;
  v_transaction_id pg_catalog.xid8;
  v_session_role pg_catalog.text;
  v_writer_role pg_catalog.text;
  v_proof_schema_version pg_catalog.int4;
  v_projection_version pg_catalog.int4;
  v_digest_version pg_catalog.int4;
  v_row_id_encoding_version pg_catalog.int4;
  v_fixture_targets pg_catalog.jsonb;
  v_seal_digest_algorithm_version pg_catalog.int4 := 1;
  v_implementation pg_catalog.text;
  v_plan_count pg_catalog.int8;
  v_plan_min_ordinal pg_catalog.int8;
  v_plan_max_ordinal pg_catalog.int8;
  v_plan_items pg_catalog.jsonb;
  v_seal_input pg_catalog.jsonb;
  v_plan_digest pg_catalog.bytea;
BEGIN

  IF current_user IS DISTINCT FROM 'b3_2_writer'::pg_catalog.name THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'identity_context';
  END IF;

  IF session_user IS DISTINCT FROM 'b3_2_stage2_ordinary_fixture'::pg_catalog.name THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'session_not_allowed';
  END IF;

  SELECT
    proof."id",
    proof."phase",
    proof."operationId",
    proof."backendPid",
    proof."transactionId",
    proof."sessionRole",
    proof."writerRole",
    proof."proofSchemaVersion",
    proof."projectionVersion",
    proof."digestVersion",
    proof."rowIdEncodingVersion",
    proof."fixtureTargets"
  INTO
    v_proof_id,
    v_phase,
    v_operation_id,
    v_backend_pid,
    v_transaction_id,
    v_session_role,
    v_writer_role,
    v_proof_schema_version,
    v_projection_version,
    v_digest_version,
    v_row_id_encoding_version,
    v_fixture_targets
  FROM public.egress_private_transaction_proofs AS proof
  WHERE proof."backendPid" = pg_catalog.pg_backend_pid()
    AND proof."transactionId" = pg_catalog.pg_current_xact_id();

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  IF v_phase IS DISTINCT FROM 'ORDINARY'
     OR v_operation_id IS NOT NULL
     OR v_backend_pid IS DISTINCT FROM pg_catalog.pg_backend_pid()
     OR v_transaction_id IS DISTINCT FROM pg_catalog.pg_current_xact_id()
     OR v_session_role IS DISTINCT FROM session_user::pg_catalog.text
     OR v_writer_role IS DISTINCT FROM 'b3_2_writer'
     OR pg_catalog.jsonb_typeof(v_fixture_targets) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  IF pg_catalog.jsonb_array_length(v_fixture_targets) = 0 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  IF NEW."proofId" IS DISTINCT FROM v_proof_id THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  IF NEW."digestVersion" IS DISTINCT FROM v_digest_version
     OR NEW."sealDigestAlgorithmVersion" IS DISTINCT FROM v_seal_digest_algorithm_version THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  IF v_proof_schema_version IS NULL OR v_proof_schema_version <= 0
     OR v_projection_version IS NULL OR v_projection_version <= 0
     OR v_digest_version IS NULL OR v_digest_version <= 0
     OR v_row_id_encoding_version IS NULL OR v_row_id_encoding_version <= 0 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'proof_schema'
    AND registry."version" = v_proof_schema_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'b3-2-proof-schema-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'projection'
    AND registry."version" = v_projection_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'b3-2-row-projection-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'digest'
    AND registry."version" = v_digest_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'pg-core-sha256+utf8-text-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'row_id_encoding'
    AND registry."version" = v_row_id_encoding_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'v1:uuid:canonical-lowercase' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'seal_digest_algorithm'
    AND registry."version" = v_seal_digest_algorithm_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'pg-core-sha256+utf8-text-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.egress_private_write_set_items AS plan
    WHERE plan."proofId" = v_proof_id
      AND (
        plan."beforeImageVersion" IS NULL
        OR plan."beforeImageVersion" <= 0
        OR plan."projectionVersion" IS DISTINCT FROM v_projection_version
        OR plan."digestVersion" IS DISTINCT FROM v_digest_version
        OR plan."rowIdEncodingVersion" IS DISTINCT FROM v_row_id_encoding_version
        OR NOT EXISTS (
          SELECT 1
          FROM public.b3_2_version_registry AS registry
          WHERE registry."kind" = 'before_image'
            AND registry."version" = plan."beforeImageVersion"
            AND registry."implementation" = 'b3-2-before-image-v1'
        )
        OR NOT EXISTS (
          SELECT 1
          FROM public.b3_2_version_registry AS registry
          WHERE registry."kind" = 'projection'
            AND registry."version" = plan."projectionVersion"
            AND registry."implementation" = 'b3-2-row-projection-v1'
        )
        OR NOT EXISTS (
          SELECT 1
          FROM public.b3_2_version_registry AS registry
          WHERE registry."kind" = 'digest'
            AND registry."version" = plan."digestVersion"
            AND registry."implementation" = 'pg-core-sha256+utf8-text-v1'
        )
        OR NOT EXISTS (
          SELECT 1
          FROM public.b3_2_version_registry AS registry
          WHERE registry."kind" = 'row_id_encoding'
            AND registry."version" = plan."rowIdEncodingVersion"
            AND registry."implementation" = 'v1:uuid:canonical-lowercase'
        )
      )
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.egress_private_write_set_seals AS seal
    WHERE seal."proofId" = v_proof_id
  ) OR EXISTS (
    SELECT 1
    FROM public.egress_private_write_consumptions AS consumption
    WHERE consumption."proofId" = v_proof_id
  ) OR EXISTS (
    SELECT 1
    FROM public.egress_private_write_finalizations AS finalization
    WHERE finalization."proofId" = v_proof_id
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'seal_state';
  END IF;

  SELECT
    pg_catalog.count(*),
    pg_catalog.min(plan."ordinal"),
    pg_catalog.max(plan."ordinal")
  INTO
    v_plan_count,
    v_plan_min_ordinal,
    v_plan_max_ordinal
  FROM public.egress_private_write_set_items AS plan
  WHERE plan."proofId" = v_proof_id;

  IF v_plan_count <= 0
     OR v_plan_min_ordinal IS DISTINCT FROM 1::pg_catalog.int8
     OR v_plan_max_ordinal IS DISTINCT FROM v_plan_count
     OR v_plan_count IS DISTINCT FROM
        pg_catalog.jsonb_array_length(v_fixture_targets)::pg_catalog.int8 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'seal_state';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.egress_private_write_set_items AS plan
    WHERE plan."proofId" = v_proof_id
      AND (
        plan."operationId" IS NOT NULL
        OR plan."tableId" IS NULL
        OR plan."tableId" NOT IN (
          'synthetic_protected_rows',
          'synthetic_protected_rows_alt'
        )
        OR plan."action" IS NULL
        OR plan."action" NOT IN ('INSERT', 'UPDATE', 'DELETE')
        OR plan."rowId" IS NULL
        OR (plan."rowId" COLLATE pg_catalog."C") !~ ('^v1:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' COLLATE pg_catalog."C")
        OR CASE
          WHEN (plan."rowId" COLLATE pg_catalog."C") ~ ('^v1:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' COLLATE pg_catalog."C")
            THEN ('v1:uuid:' || pg_catalog.substr(plan."rowId", 9)::pg_catalog.uuid::pg_catalog.text)
                 IS DISTINCT FROM plan."rowId"
          ELSE TRUE
        END
        OR NOT EXISTS (
          SELECT 1
          FROM pg_catalog.jsonb_array_elements(v_fixture_targets)
            WITH ORDINALITY AS declared(value, ordinal)
          WHERE declared.ordinal = plan."ordinal"
            AND declared.value ->> 'tableId' = plan."tableId"
            AND declared.value ->> 'rowId' = plan."rowId"
            AND declared.value ->> 'action' = plan."action"
        )
        OR CASE
          WHEN plan."action" = 'INSERT' THEN
            plan."oldRowExisted" IS DISTINCT FROM FALSE
            OR plan."oldKey" IS NOT NULL
            OR plan."oldDigest" IS NOT NULL
            OR plan."newKey" IS DISTINCT FROM plan."rowId"
            OR plan."newDigest" IS NULL
            OR pg_catalog.octet_length(plan."newDigest") IS DISTINCT FROM 32
            OR pg_catalog.jsonb_typeof(plan."newPayload") IS DISTINCT FROM 'object'
          WHEN plan."action" = 'UPDATE' THEN
            plan."oldRowExisted" IS DISTINCT FROM TRUE
            OR plan."oldKey" IS DISTINCT FROM plan."rowId"
            OR plan."oldDigest" IS NULL
            OR pg_catalog.octet_length(plan."oldDigest") IS DISTINCT FROM 32
            OR plan."newKey" IS DISTINCT FROM plan."rowId"
            OR plan."newDigest" IS NULL
            OR pg_catalog.octet_length(plan."newDigest") IS DISTINCT FROM 32
            OR plan."oldDigest" IS NOT DISTINCT FROM plan."newDigest"
            OR pg_catalog.jsonb_typeof(plan."newPayload") IS DISTINCT FROM 'object'
          WHEN plan."action" = 'DELETE' THEN
            plan."oldRowExisted" IS DISTINCT FROM TRUE
            OR plan."oldKey" IS DISTINCT FROM plan."rowId"
            OR plan."oldDigest" IS NULL
            OR pg_catalog.octet_length(plan."oldDigest") IS DISTINCT FROM 32
            OR plan."newKey" IS NOT NULL
            OR plan."newDigest" IS NOT NULL
            OR plan."newPayload" IS NOT NULL
          ELSE TRUE
        END
      )
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'seal_state';
  END IF;

  SELECT pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_array(
      plan."ordinal",
      plan."tableId",
      plan."action",
      plan."rowId",
      plan."operationId"::pg_catalog.text,
      plan."oldRowExisted",
      plan."beforeImageVersion",
      plan."oldKey",
      CASE
        WHEN plan."oldDigest" IS NULL THEN NULL
        ELSE pg_catalog.encode(plan."oldDigest", 'hex')
      END,
      plan."newKey",
      CASE
        WHEN plan."newDigest" IS NULL THEN NULL
        ELSE pg_catalog.encode(plan."newDigest", 'hex')
      END,
      plan."projectionVersion",
      plan."digestVersion",
      plan."rowIdEncodingVersion",
      plan."newPayload"
    )
    ORDER BY plan."ordinal"
  )
  INTO v_plan_items
  FROM public.egress_private_write_set_items AS plan
  WHERE plan."proofId" = v_proof_id;

  v_seal_input := pg_catalog.jsonb_build_array(
    v_proof_id::pg_catalog.text,
    v_phase,
    v_operation_id::pg_catalog.text,
    v_backend_pid,
    v_transaction_id::pg_catalog.text,
    v_session_role,
    v_writer_role,
    v_proof_schema_version,
    v_row_id_encoding_version,
    v_seal_digest_algorithm_version,
    v_plan_count,
    v_plan_items
  );

  v_plan_digest := pg_catalog.sha256(
    pg_catalog.convert_to(
      v_seal_input::pg_catalog.text,
      'UTF8'::pg_catalog.name
    )
  );

  IF NEW."planCount" IS DISTINCT FROM v_plan_count
     OR NEW."planDigest" IS DISTINCT FROM v_plan_digest
     OR NEW."sealedAt" IS DISTINCT FROM pg_catalog.transaction_timestamp() THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'seal_state';
  END IF;

  NEW."sealedAt" := pg_catalog.transaction_timestamp();
  RETURN NEW;
END;
$function$;
~~~

#### 4.8.5 CREATE TRIGGER 与普通直接 EXECUTE ACL

在同一迁移事务内建立唯一 BEFORE INSERT ROW 绑定：

~~~sql
CREATE TRIGGER b32_seal_insert_guard
BEFORE INSERT
ON public.egress_private_write_set_seals
FOR EACH ROW
EXECUTE FUNCTION public.b32_seal_insert_guard();
~~~

触发器绑定后，由 T 撤销所有普通直接 EXECUTE ACL：

~~~sql
REVOKE ALL PRIVILEGES
ON FUNCTION public.b32_seal_insert_guard()
FROM PUBLIC;

REVOKE ALL PRIVILEGES
ON FUNCTION public.b32_seal_insert_guard()
FROM b3_2_table_owner,
     b3_2_writer,
     b3_2_migrator,
     b3_2_stage2_ordinary_fixture,
     b3_2_stage2_fixture,
     b3_2_web,
     b3_2_worker,
     b3_2_adapter,
     b3_2_verifier,
     b3_2_fake_gateway;
~~~

不向任何角色授予普通直接 EXECUTE。T 作为函数 owner 保留对象所有权固有的管理能力；运行时只能通过 seal 表触发器绑定执行，不要求 O 获得触发器函数 EXECUTE。

#### 4.8.6 调用图、读写集合与锁边界

~~~text
O --EXECUTE--> public.b3_2_ordinary_seal_fixture [owner W, SECURITY DEFINER]
  --SELECT--> public.egress_private_transaction_proofs [current backend/xid proof]
  --SELECT--> public.egress_private_write_set_items [all 16 plan columns, ordered by ordinal]
  --SELECT--> public.egress_private_write_set_seals [proofId; duplicate seal]
  --SELECT--> public.egress_private_write_consumptions [proofId]
  --SELECT--> public.egress_private_write_finalizations [proofId]
  --SELECT--> public.b3_2_version_registry [five proof/seal kinds + four plan kinds]
  --INSERT (6 explicit columns)--> public.egress_private_write_set_seals
      --BEFORE INSERT ROW--> public.b32_seal_insert_guard [owner T, SECURITY INVOKER]
          --SELECT--> same current proof / complete plan / registry / evidence state
          --REBUILD--> same 12-item outer array + ordinal-ordered 15-item entries
          --SHA-256--> compare NEW.planDigest and all seal fields
          --SET--> NEW.sealedAt = transaction_timestamp()
          --RETURN NEW unchanged otherwise
~~~

W 的既有列权限闭集足以覆盖入口和守卫读取：proof 读取 id/backendPid/transactionId/operationId/phase/sessionRole/writerRole/proofSchemaVersion/projectionVersion/digestVersion/rowIdEncodingVersion/fixtureTargets；plan 读取 16 列；seal、consumption、finalization 读取 proofId；version registry 读取 kind/version/implementation。seal INSERT 仍使用六列显式清单，不授表级 INSERT 或额外列权限。

守卫无 DML、不取得 gate 或 synthetic 行锁、不修改 plan、不调用普通 helper。入口只追加一条 seal。proof 沿用第一批 `immutable_evidence` 语句级不可变保护；plan/seal 的正式语句级不可变绑定见 §4.18.3。A2/A3 必须验证：O 经唯一入口成功封存；重复 seal 首错 PZ002/seal_state；L→W 直插首错 PZ001/session_not_allowed；非 W 执行身份 PZ001/identity_context；错 proof/旧事务/管理头 PZ001/proof_mismatch；任一版本错误 PZ002/unsupported_version；空 plan、缺 ordinal、声明错配、错误字段、摘要错、计数错、事务时间错、有消费或最终记录均 PZ002/seal_state。另核函数 owner/SECURITY/search_path、零普通直接 EXECUTE、触发器 tgfoid/tgtype/启用状态、同事件 ASCII 名称顺序及无未登记调用边。以上全部是设计断言，尚未实测。




### 4.9 ordinary execute 固定入口

#### 4.9.1 固定职责与严格执行顺序

public.b3_2_ordinary_execute_fixture() 是第四个 ORDINARY 固定 SECURITY DEFINER 入口，owner=W，唯一普通登录 grantee=O，无参数，返回 VOID。它只消费当前顶层事务已封存的唯一 plan；不接受 proofId，不读取客户端载荷，不写 proof/plan/seal，不直接写 consumption/finalization，也不提交事务。

入口顺序严格承接 v0.19 §2.4：

1. 先核 current_user=W，再核 session_user=O；无权调用先由 ACL 层拒绝（`insufficient_privilege`）。函数内错误分别为 PZ001/identity_context、PZ001/session_not_allowed。
2. 按当前 backendPid/xid 查唯一 proof，核 ORDINARY、operationId SQL NULL、真实 sessionRole、固定 writerRole=W 和非空 fixtureTargets。缺失、错 phase、错登录绑定、跨事务或头部不符均 PZ001/proof_mismatch。
3. 查当前 proof 唯一 seal。缺 seal 立即 PZ002/seal_state；不先检查消费，保持合同首错顺序。
4. 检查该 proof 是否已有 consumption。存在即 PZ003/already_consumed；不把 finalization-only 自行扩展成合同未登记的入口首错，最终 consumption/finalization 集合一致性由延迟提交门按 v0.19 §3 核验。
5. 重验 proof_schema、projection、digest、row_id_encoding、seal_digest_algorithm 五类固定实现；seal.digestVersion 必须与 proof.digestVersion 相同；每条 plan 的 before_image、projection、digest、row_id_encoding 版本逐条重验。版本不支持统一 PZ002/unsupported_version。
6. 计数并核验 plan 非空、ordinal 从 1 连续到 count、count 同时等于 seal.planCount 与 fixtureTargets 数组长度。按 ordinal 将每条 plan 的 tableId/rowId/action 与声明目标逐项对应；结构或集合不完整 PZ002/seal_state。
7. 使用与 seal 完全相同的 12 项外层/15 项条目 JSONB 数组、同一 ordinal 排序、同一 NULL/UUID/xid8/hex 编码和 PG16 jsonb::text → UTF-8 → SHA-256 计算 planDigest。与 seal.planDigest、planCount、digestVersion、sealDigestAlgorithmVersion 比较；sealedAt 必须仍为当前 transaction_timestamp()。不一致 PZ002/seal_state。此步骤完成前不得执行任何 synthetic DML。
8. 按 ordinal 逐条读取完整 plan。每条重验 tableId/action、规范 rowId 往返、operationId SQL NULL、old/new 字段空值形态、摘要长度和 payload object 形态。结构不符或逐条分派时未知 tableId 为 PZ002/plan_state；已通过表键判定但 rowId 不合规范为 PZ002/row_identity_mismatch。常规请求若先与声明目标或封存摘要不符，止于上游 PZ002/seal_state；逐条分派的两个防御点按 §4.20.6 的可达性裁定取证。
9. INSERT/UPDATE 每条都从 plan.newPayload 重建 {tableId,rowId,payload} JSONB 投影，独立重算 newDigest；不一致 PZ002/plan_state，且在该条 DML 前拒绝。DELETE 的 newDigest/newPayload/newKey 必须为 SQL NULL，真实 OLD 由 BEFORE 业务守卫核验。
10. 通过上述检查后，仅按两个固定 tableId 与三个 action 分派六条静态 SQL：INSERT 固定写 version=1；UPDATE 仅更新 payload 并把当前 version 加一；DELETE 仅按 UUID id 删除。禁止动态 SQL、ON CONFLICT、UPSERT、跳过 DML、复用其他 proof、按调用方输入拼表名或吞异常。
11. 每条 DML 后立即读取 ROW_COUNT，必须恰为 1；否则 PZ003/consumption_mismatch。INSERT 主键冲突在该检查之前原样传播为 unique_violation，见 §4.20.6.6。真实 BEFORE ROW 守卫以 OLD/NEW 独立核验当前计划并追加 consumption；真实 AFTER ROW 验证器回读最终像/删除不存在性并追加 finalization。任何触发器或约束异常原样传播，不转换为成功。
12. 循环结束还要求实际执行条数等于封存 planCount，否则 PZ003/consumption_mismatch。延迟提交门继续按 v0.20 候选 §3 执行全局集合与最终像复核；execute 不替代提交门。

入口不显式取得 gate、synthetic 目标行或证据行锁，不调用新增普通 helper，不执行动态 SQL。proof-head 已取得 gate，并对所有 UPDATE/DELETE 目标按规范顺序锁定；execute 按同一 ordinal 计划顺序执行，DML 自身取得 PostgreSQL 必需的行锁。INSERT 目标不预锁；同一隔离实例内的普通执行路径由 gate 串行化。立即 FK、唯一键、行触发器内部 RI 锁仍是数据库完整性动作，不宣称显式锁总数只有 gate/目标锁。

#### 4.9.2 完整 CREATE FUNCTION

以下由 T 创建，随后转移 owner 给 W。函数本体只读取 proof、seal、plan、consumption 和 version registry；写入仅为两张 synthetic 表的静态 INSERT/UPDATE/DELETE。所有业务对象显式 public. 限定；六条 DML 语句分别写出，不构造动态目标。

~~~sql
CREATE FUNCTION public.b3_2_ordinary_execute_fixture()
RETURNS pg_catalog.void
LANGUAGE plpgsql
VOLATILE
PARALLEL UNSAFE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_proof_id pg_catalog.uuid;
  v_phase pg_catalog.text;
  v_operation_id pg_catalog.uuid;
  v_backend_pid pg_catalog.int4;
  v_transaction_id pg_catalog.xid8;
  v_session_role pg_catalog.text;
  v_writer_role pg_catalog.text;
  v_proof_schema_version pg_catalog.int4;
  v_projection_version pg_catalog.int4;
  v_digest_version pg_catalog.int4;
  v_row_id_encoding_version pg_catalog.int4;
  v_fixture_targets pg_catalog.jsonb;

  v_seal_plan_count pg_catalog.int8;
  v_seal_plan_digest pg_catalog.bytea;
  v_seal_digest_version pg_catalog.int4;
  v_seal_digest_algorithm_version pg_catalog.int4;
  v_sealed_at pg_catalog.timestamptz;

  v_implementation pg_catalog.text;
  v_plan_count pg_catalog.int8;
  v_plan_min_ordinal pg_catalog.int8;
  v_plan_max_ordinal pg_catalog.int8;
  v_plan_items pg_catalog.jsonb;
  v_seal_input pg_catalog.jsonb;
  v_recomputed_plan_digest pg_catalog.bytea;

  v_plan RECORD;
  v_row_uuid pg_catalog.uuid;
  v_new_projection pg_catalog.jsonb;
  v_recomputed_new_digest pg_catalog.bytea;
  v_affected_rows pg_catalog.int8;
  v_executed_count pg_catalog.int8 := 0;
BEGIN
  IF current_user IS DISTINCT FROM 'b3_2_writer'::pg_catalog.name THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'identity_context';
  END IF;

  IF session_user IS DISTINCT FROM 'b3_2_stage2_ordinary_fixture'::pg_catalog.name THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'session_not_allowed';
  END IF;

  SELECT
    proof."id",
    proof."phase",
    proof."operationId",
    proof."backendPid",
    proof."transactionId",
    proof."sessionRole",
    proof."writerRole",
    proof."proofSchemaVersion",
    proof."projectionVersion",
    proof."digestVersion",
    proof."rowIdEncodingVersion",
    proof."fixtureTargets"
  INTO
    v_proof_id,
    v_phase,
    v_operation_id,
    v_backend_pid,
    v_transaction_id,
    v_session_role,
    v_writer_role,
    v_proof_schema_version,
    v_projection_version,
    v_digest_version,
    v_row_id_encoding_version,
    v_fixture_targets
  FROM public.egress_private_transaction_proofs AS proof
  WHERE proof."backendPid" = pg_catalog.pg_backend_pid()
    AND proof."transactionId" = pg_catalog.pg_current_xact_id();

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  IF v_phase IS DISTINCT FROM 'ORDINARY'
     OR v_operation_id IS NOT NULL
     OR v_backend_pid IS DISTINCT FROM pg_catalog.pg_backend_pid()
     OR v_transaction_id IS DISTINCT FROM pg_catalog.pg_current_xact_id()
     OR v_session_role IS DISTINCT FROM session_user::pg_catalog.text
     OR v_writer_role IS DISTINCT FROM 'b3_2_writer'
     OR pg_catalog.jsonb_typeof(v_fixture_targets) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  IF pg_catalog.jsonb_array_length(v_fixture_targets) = 0 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  SELECT
    seal."planCount",
    seal."planDigest",
    seal."digestVersion",
    seal."sealDigestAlgorithmVersion",
    seal."sealedAt"
  INTO
    v_seal_plan_count,
    v_seal_plan_digest,
    v_seal_digest_version,
    v_seal_digest_algorithm_version,
    v_sealed_at
  FROM public.egress_private_write_set_seals AS seal
  WHERE seal."proofId" = v_proof_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'seal_state';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.egress_private_write_consumptions AS consumption
    WHERE consumption."proofId" = v_proof_id
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ003',
      MESSAGE = 'already_consumed';
  END IF;

  IF v_proof_schema_version IS NULL OR v_proof_schema_version <= 0
     OR v_projection_version IS NULL OR v_projection_version <= 0
     OR v_digest_version IS NULL OR v_digest_version <= 0
     OR v_row_id_encoding_version IS NULL OR v_row_id_encoding_version <= 0
     OR v_seal_digest_version IS NULL OR v_seal_digest_version <= 0
     OR v_seal_digest_algorithm_version IS NULL OR v_seal_digest_algorithm_version <= 0
     OR v_seal_digest_version IS DISTINCT FROM v_digest_version THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'proof_schema'
    AND registry."version" = v_proof_schema_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'b3-2-proof-schema-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'projection'
    AND registry."version" = v_projection_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'b3-2-row-projection-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'digest'
    AND registry."version" = v_digest_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'pg-core-sha256+utf8-text-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'row_id_encoding'
    AND registry."version" = v_row_id_encoding_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'v1:uuid:canonical-lowercase' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'seal_digest_algorithm'
    AND registry."version" = v_seal_digest_algorithm_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'pg-core-sha256+utf8-text-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.egress_private_write_set_items AS plan
    WHERE plan."proofId" = v_proof_id
      AND (
        plan."beforeImageVersion" IS NULL
        OR plan."beforeImageVersion" <= 0
        OR plan."projectionVersion" IS DISTINCT FROM v_projection_version
        OR plan."digestVersion" IS DISTINCT FROM v_digest_version
        OR plan."rowIdEncodingVersion" IS DISTINCT FROM v_row_id_encoding_version
        OR NOT EXISTS (
          SELECT 1
          FROM public.b3_2_version_registry AS registry
          WHERE registry."kind" = 'before_image'
            AND registry."version" = plan."beforeImageVersion"
            AND registry."implementation" = 'b3-2-before-image-v1'
        )
        OR NOT EXISTS (
          SELECT 1
          FROM public.b3_2_version_registry AS registry
          WHERE registry."kind" = 'projection'
            AND registry."version" = plan."projectionVersion"
            AND registry."implementation" = 'b3-2-row-projection-v1'
        )
        OR NOT EXISTS (
          SELECT 1
          FROM public.b3_2_version_registry AS registry
          WHERE registry."kind" = 'digest'
            AND registry."version" = plan."digestVersion"
            AND registry."implementation" = 'pg-core-sha256+utf8-text-v1'
        )
        OR NOT EXISTS (
          SELECT 1
          FROM public.b3_2_version_registry AS registry
          WHERE registry."kind" = 'row_id_encoding'
            AND registry."version" = plan."rowIdEncodingVersion"
            AND registry."implementation" = 'v1:uuid:canonical-lowercase'
        )
      )
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT
    pg_catalog.count(*),
    pg_catalog.min(plan."ordinal"),
    pg_catalog.max(plan."ordinal")
  INTO
    v_plan_count,
    v_plan_min_ordinal,
    v_plan_max_ordinal
  FROM public.egress_private_write_set_items AS plan
  WHERE plan."proofId" = v_proof_id;

  IF v_plan_count <= 0
     OR v_plan_min_ordinal IS DISTINCT FROM 1::pg_catalog.int8
     OR v_plan_max_ordinal IS DISTINCT FROM v_plan_count
     OR v_plan_count IS DISTINCT FROM v_seal_plan_count
     OR v_plan_count IS DISTINCT FROM
        pg_catalog.jsonb_array_length(v_fixture_targets)::pg_catalog.int8 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'seal_state';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.egress_private_write_set_items AS plan
    WHERE plan."proofId" = v_proof_id
      AND (
        plan."operationId" IS NOT NULL
        OR plan."tableId" IS NULL
        OR plan."tableId" NOT IN (
          'synthetic_protected_rows',
          'synthetic_protected_rows_alt'
        )
        OR plan."action" IS NULL
        OR plan."action" NOT IN ('INSERT', 'UPDATE', 'DELETE')
        OR NOT EXISTS (
          SELECT 1
          FROM pg_catalog.jsonb_array_elements(v_fixture_targets)
            WITH ORDINALITY AS declared(value, ordinal)
          WHERE declared.ordinal = plan."ordinal"
            AND declared.value ->> 'tableId' = plan."tableId"
            AND declared.value ->> 'rowId' = plan."rowId"
            AND declared.value ->> 'action' = plan."action"
        )
      )
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'seal_state';
  END IF;

  SELECT pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_array(
      plan."ordinal",
      plan."tableId",
      plan."action",
      plan."rowId",
      plan."operationId"::pg_catalog.text,
      plan."oldRowExisted",
      plan."beforeImageVersion",
      plan."oldKey",
      CASE
        WHEN plan."oldDigest" IS NULL THEN NULL
        ELSE pg_catalog.encode(plan."oldDigest", 'hex')
      END,
      plan."newKey",
      CASE
        WHEN plan."newDigest" IS NULL THEN NULL
        ELSE pg_catalog.encode(plan."newDigest", 'hex')
      END,
      plan."projectionVersion",
      plan."digestVersion",
      plan."rowIdEncodingVersion",
      plan."newPayload"
    )
    ORDER BY plan."ordinal"
  )
  INTO v_plan_items
  FROM public.egress_private_write_set_items AS plan
  WHERE plan."proofId" = v_proof_id;

  v_seal_input := pg_catalog.jsonb_build_array(
    v_proof_id::pg_catalog.text,
    v_phase,
    v_operation_id::pg_catalog.text,
    v_backend_pid,
    v_transaction_id::pg_catalog.text,
    v_session_role,
    v_writer_role,
    v_proof_schema_version,
    v_row_id_encoding_version,
    v_seal_digest_algorithm_version,
    v_plan_count,
    v_plan_items
  );

  v_recomputed_plan_digest := pg_catalog.sha256(
    pg_catalog.convert_to(
      v_seal_input::pg_catalog.text,
      'UTF8'::pg_catalog.name
    )
  );

  IF v_seal_plan_count IS DISTINCT FROM v_plan_count
     OR v_seal_plan_digest IS DISTINCT FROM v_recomputed_plan_digest
     OR v_seal_digest_version IS DISTINCT FROM v_digest_version
     OR v_sealed_at IS DISTINCT FROM pg_catalog.transaction_timestamp() THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'seal_state';
  END IF;

  FOR v_plan IN
    SELECT
      plan."ordinal",
      plan."tableId",
      plan."action",
      plan."rowId",
      plan."operationId",
      plan."oldRowExisted",
      plan."beforeImageVersion",
      plan."oldKey",
      plan."oldDigest",
      plan."newKey",
      plan."newDigest",
      plan."projectionVersion",
      plan."digestVersion",
      plan."rowIdEncodingVersion",
      plan."newPayload"
    FROM public.egress_private_write_set_items AS plan
    WHERE plan."proofId" = v_proof_id
    ORDER BY plan."ordinal"
  LOOP
    IF v_plan."ordinal" IS DISTINCT FROM (v_executed_count + 1)
       OR v_plan."operationId" IS NOT NULL
       OR v_plan."tableId" NOT IN (
         'synthetic_protected_rows',
         'synthetic_protected_rows_alt'
       )
       OR v_plan."action" NOT IN ('INSERT', 'UPDATE', 'DELETE') THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ002',
        MESSAGE = 'plan_state';
    END IF;

    IF v_plan."rowId" IS NULL
       OR (v_plan."rowId" COLLATE pg_catalog."C") !~ ('^v1:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' COLLATE pg_catalog."C") THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ002',
        MESSAGE = 'row_identity_mismatch';
    END IF;

    v_row_uuid := pg_catalog.substr(v_plan."rowId", 9)::pg_catalog.uuid;

    IF ('v1:uuid:' || v_row_uuid::pg_catalog.text) IS DISTINCT FROM v_plan."rowId" THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ002',
        MESSAGE = 'row_identity_mismatch';
    END IF;

    IF (CASE
      WHEN v_plan."action" = 'INSERT' THEN
        v_plan."oldRowExisted" IS DISTINCT FROM FALSE
        OR v_plan."oldKey" IS NOT NULL
        OR v_plan."oldDigest" IS NOT NULL
        OR v_plan."newKey" IS DISTINCT FROM v_plan."rowId"
        OR v_plan."newDigest" IS NULL
        OR pg_catalog.octet_length(v_plan."newDigest") IS DISTINCT FROM 32
        OR pg_catalog.jsonb_typeof(v_plan."newPayload") IS DISTINCT FROM 'object'
      WHEN v_plan."action" = 'UPDATE' THEN
        v_plan."oldRowExisted" IS DISTINCT FROM TRUE
        OR v_plan."oldKey" IS DISTINCT FROM v_plan."rowId"
        OR v_plan."oldDigest" IS NULL
        OR pg_catalog.octet_length(v_plan."oldDigest") IS DISTINCT FROM 32
        OR v_plan."newKey" IS DISTINCT FROM v_plan."rowId"
        OR v_plan."newDigest" IS NULL
        OR pg_catalog.octet_length(v_plan."newDigest") IS DISTINCT FROM 32
        OR v_plan."oldDigest" IS NOT DISTINCT FROM v_plan."newDigest"
        OR pg_catalog.jsonb_typeof(v_plan."newPayload") IS DISTINCT FROM 'object'
      WHEN v_plan."action" = 'DELETE' THEN
        v_plan."oldRowExisted" IS DISTINCT FROM TRUE
        OR v_plan."oldKey" IS DISTINCT FROM v_plan."rowId"
        OR v_plan."oldDigest" IS NULL
        OR pg_catalog.octet_length(v_plan."oldDigest") IS DISTINCT FROM 32
        OR v_plan."newKey" IS NOT NULL
        OR v_plan."newDigest" IS NOT NULL
        OR v_plan."newPayload" IS NOT NULL
      ELSE TRUE
    END) THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ002',
        MESSAGE = 'plan_state';
    END IF;

    IF v_plan."action" IN ('INSERT', 'UPDATE') THEN
      v_new_projection := pg_catalog.jsonb_build_object(
        'tableId', v_plan."tableId",
        'rowId', v_plan."rowId",
        'payload', v_plan."newPayload"
      );

      v_recomputed_new_digest := pg_catalog.sha256(
        pg_catalog.convert_to(
          v_new_projection::pg_catalog.text,
          'UTF8'::pg_catalog.name
        )
      );

      IF v_recomputed_new_digest IS DISTINCT FROM v_plan."newDigest" THEN
        RAISE EXCEPTION USING
          ERRCODE = 'PZ002',
          MESSAGE = 'plan_state';
      END IF;
    END IF;

    IF v_plan."tableId" = 'synthetic_protected_rows' THEN
      IF v_plan."action" = 'INSERT' THEN
        INSERT INTO public.b32_synthetic_protected_rows (
          "id", "payload", "version"
        )
        VALUES (
          v_row_uuid, v_plan."newPayload", 1
        );
      ELSIF v_plan."action" = 'UPDATE' THEN
        UPDATE public.b32_synthetic_protected_rows AS target
        SET
          "payload" = v_plan."newPayload",
          "version" = target."version" + 1
        WHERE target."id" = v_row_uuid
          AND target."version" < 9223372036854775807::pg_catalog.int8;
      ELSE
        DELETE FROM public.b32_synthetic_protected_rows AS target
        WHERE target."id" = v_row_uuid;
      END IF;
    ELSE
      IF v_plan."action" = 'INSERT' THEN
        INSERT INTO public.b32_synthetic_protected_rows_alt (
          "id", "payload", "version"
        )
        VALUES (
          v_row_uuid, v_plan."newPayload", 1
        );
      ELSIF v_plan."action" = 'UPDATE' THEN
        UPDATE public.b32_synthetic_protected_rows_alt AS target
        SET
          "payload" = v_plan."newPayload",
          "version" = target."version" + 1
        WHERE target."id" = v_row_uuid
          AND target."version" < 9223372036854775807::pg_catalog.int8;
      ELSE
        DELETE FROM public.b32_synthetic_protected_rows_alt AS target
        WHERE target."id" = v_row_uuid;
      END IF;
    END IF;

    GET DIAGNOSTICS v_affected_rows = ROW_COUNT;

    IF v_affected_rows IS DISTINCT FROM 1::pg_catalog.int8 THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ003',
        MESSAGE = 'consumption_mismatch';
    END IF;

    v_executed_count := v_executed_count + 1;
  END LOOP;

  IF v_executed_count IS DISTINCT FROM v_plan_count THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ003',
      MESSAGE = 'consumption_mismatch';
  END IF;

  RETURN;
END;
$function$;
~~~

#### 4.9.3 owner 转移与唯一 O 登录 EXECUTE ACL

函数由 T 创建；T→W 是角色图 L→T→W 中的直接成员边，因此由 T 作为当前 owner 执行 owner 转移。

~~~sql
ALTER FUNCTION public.b3_2_ordinary_execute_fixture()
OWNER TO b3_2_writer;

SET LOCAL ROLE b3_2_writer;

REVOKE ALL PRIVILEGES
ON FUNCTION public.b3_2_ordinary_execute_fixture()
FROM PUBLIC;

REVOKE ALL PRIVILEGES
ON FUNCTION public.b3_2_ordinary_execute_fixture()
FROM b3_2_writer,
     b3_2_table_owner,
     b3_2_migrator,
     b3_2_stage2_fixture,
     b3_2_web,
     b3_2_worker,
     b3_2_adapter,
     b3_2_verifier,
     b3_2_fake_gateway;

GRANT EXECUTE
ON FUNCTION public.b3_2_ordinary_execute_fixture()
TO b3_2_stage2_ordinary_fixture;

RESET ROLE;
SET LOCAL ROLE b3_2_table_owner;
~~~

O 是该入口唯一普通登录 grantee。W 是函数 owner，但普通 EXECUTE 已撤销；不得向 MANAGEMENT_C fixture、L、P 或生产登录授予此入口。A2 必须核验零参数完整签名、owner、prosecdef、proconfig、proacl、has_function_privilege 及真实调用路径。

#### 4.9.4 调用图、读写集合与触发器边界

~~~text
O --EXECUTE--> public.b3_2_ordinary_execute_fixture [owner W, SECURITY DEFINER]
  --SELECT--> public.egress_private_transaction_proofs [current backend/xid proof head]
  --SELECT--> public.egress_private_write_set_seals [unique seal; planCount/planDigest/versions/sealedAt]
  --SELECT--> public.egress_private_write_consumptions [proofId; replay rejection]
  --SELECT--> public.b3_2_version_registry [proof/seal/plan fixed implementations]
  --SELECT--> public.egress_private_write_set_items [all 16 plan columns; digest then ordinal execution]
  --STATIC INSERT/UPDATE/DELETE--> public.b32_synthetic_protected_rows
  --STATIC INSERT/UPDATE/DELETE--> public.b32_synthetic_protected_rows_alt
      --BEFORE ROW--> public.b32_synthetic_before_guard [§4.10]
          --INSERT--> public.egress_private_write_consumptions [through b32_consumption_insert_guard, depth 2]
      --AFTER ROW depth=1--> T-owned INVOKER public.b32_synthetic_after_verifier [§4.11]
          --static SELECT--> final row / DELETE absence; compute actualDigest
          --INSERT 10 columns--> public.egress_private_write_finalizations
              --BEFORE INSERT depth=2--> T-owned INVOKER public.b32_finalization_insert_guard
                  --recheck proof / seal / plan / consumption / duplicate finalization
                  --RETURN NEW unchanged
~~~

W 的现有列权限闭集足以覆盖入口读取：proof 读取 id/backendPid/transactionId/operationId/phase/sessionRole/writerRole/proofSchemaVersion/projectionVersion/digestVersion/rowIdEncodingVersion/fixtureTargets；seal 读取六列；plan 读取 16 列；consumption 只读取 proofId；registry 读取 kind/version/implementation。finalization 不由 execute 读取或写入，由 AFTER 验证器与延迟提交门负责。synthetic DML 严格为 INSERT(id,payload,version)、UPDATE(payload,version) 和 DELETE(table-level)；不需要扩大任何列权限。入口不直接 INSERT consumption/finalization；这两项只由后续 BEFORE/AFTER 触发器受控追加。

A2/A3/A6 必须验证：缺 seal 首错 PZ002/seal_state；已有 consumption 首错 PZ003/already_consumed；版本未登记 PZ002/unsupported_version；plan 空、ordinal 缺口、声明错配、计数/摘要错 PZ002/seal_state；单条 newDigest 错 PZ002/plan_state 且该条 DML 未发生；非规范 rowId PZ002/row_identity_mismatch；任一 DML 影响 0 行或多行 PZ003/consumption_mismatch；INSERT/UPDATE/DELETE 各自两张表的六条静态分支均有正例；重复 execute PZ003/already_consumed；所有 DML 与证据写入在 SAVEPOINT/事务回滚后无残留。另核入口无额外普通 helper、无显式目标/证据锁、无动态 SQL、无 ON CONFLICT、无直接证据 DML、函数 ACL 唯一 O、触发器真实启用和调用链闭集。以上为待实测断言，不宣称已运行。



### 4.10 synthetic BEFORE ROW 与 consumption BEFORE INSERT 守卫

本节依 v0.19 §2.3、§2.4、§5.1–5.2、附录甲2.2，以及继承的 v0.5 §1.6、§3.3 和 v0.8 §4.1–4.2、§6。两张合成表共用一个 T-owned INVOKER 函数，按 TG_RELID 的两个固定 regclass 分支识别物理表，不接受触发器参数、外部身份、GUC 或动态表名。此为候选物理函数/触发器名称，待最终 manifest 冻结。两个表分别绑定，各自只有一个最后执行的非内部 BEFORE ROW 守卫。

#### 4.10.1 业务守卫

严格验证 W、O、深度 1、事件及物理表；按 backend/xid 查 proof、核 ORDINARY 与来源、唯一 seal、相关版本，按真实 UUID 和固定 tableId 取计划，检查声明的 ordinal 和动作、无重复消费。INSERT 检查 version=1；UPDATE 不改 id、version 恰加一且 JSONB 投影非等值；DELETE 返回 OLD。按动作读取实际 OLD/NEW（不访问不存在的行像），重算实际摘要，与 plan 的键、存在性和摘要逐一比较。真实 DML 与计划不合拒绝 PZ003/consumption_mismatch；重复消费拒绝 PZ003/already_consumed；身份与深度错使用既有 PZ001 标签；版本错为 PZ002/unsupported_version。缺 seal、planCount 与 fixtureTargets 声明数不符、planDigest 长度不符或 sealedAt 不是当前 transaction_timestamp()，统一为 PZ002/seal_state；plan 行/ordinal/真实 OLD/NEW 与声明或摘要不符为 PZ003/consumption_mismatch。唯一性由正式 PK/UNIQUE 保证；不得移除结构约束来构造负例。

封存完整数组的独立重算已在 execute 的首条 DML 之前完成，提交门还须独立重算。两个 BEFORE 守卫分别核当前唯一 seal 的绑定、条数与声明、摘要长度、事务时间、算法版本及对应 plan，并不逐行重复计算整份封存摘要，避免每条 DML 重扫完整写集；安全性依赖不可变 proof/plan/seal、唯一固定 execute 写路径及最终门，后续预算测量和独立审核须覆盖此设计。无任何新 helper、显式行锁或直接 finalization 写入。

~~~sql
CREATE FUNCTION public.b32_synthetic_before_guard()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
PARALLEL UNSAFE
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_proof_id pg_catalog.uuid;
  v_phase pg_catalog.text;
  v_operation_id pg_catalog.uuid;
  v_backend_pid pg_catalog.int4;
  v_transaction_id pg_catalog.xid8;
  v_session_role pg_catalog.text;
  v_writer_role pg_catalog.text;
  v_proof_schema_version pg_catalog.int4;
  v_projection_version pg_catalog.int4;
  v_digest_version pg_catalog.int4;
  v_row_id_encoding_version pg_catalog.int4;
  v_fixture_targets pg_catalog.jsonb;

  v_seal_plan_count pg_catalog.int8;
  v_seal_plan_digest pg_catalog.bytea;
  v_seal_digest_version pg_catalog.int4;
  v_seal_digest_algorithm_version pg_catalog.int4;
  v_sealed_at pg_catalog.timestamptz;

  v_implementation pg_catalog.text;
  v_plan RECORD;
  v_table_id pg_catalog.text;
  v_row_id pg_catalog.text;
  v_action pg_catalog.text;
  v_old_key pg_catalog.text;
  v_new_key pg_catalog.text;
  v_old_digest pg_catalog.bytea;
  v_new_digest pg_catalog.bytea;
  v_old_projection pg_catalog.jsonb;
  v_new_projection pg_catalog.jsonb;
  v_inserted_rows pg_catalog.int8;
BEGIN
  IF current_user IS DISTINCT FROM 'b3_2_writer'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
  END IF;
  IF session_user IS DISTINCT FROM 'b3_2_stage2_ordinary_fixture'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'session_not_allowed';
  END IF;
  IF pg_catalog.pg_trigger_depth() IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
  END IF;
  IF TG_WHEN IS DISTINCT FROM 'BEFORE'
     OR TG_LEVEL IS DISTINCT FROM 'ROW'
     OR TG_NARGS IS DISTINCT FROM 0
     OR TG_OP NOT IN ('INSERT', 'UPDATE', 'DELETE') THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
  END IF;
  IF TG_RELID = 'public.b32_synthetic_protected_rows'::pg_catalog.regclass::pg_catalog.oid THEN
    v_table_id := 'synthetic_protected_rows';
  ELSIF TG_RELID = 'public.b32_synthetic_protected_rows_alt'::pg_catalog.regclass::pg_catalog.oid THEN
    v_table_id := 'synthetic_protected_rows_alt';
  ELSE
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
  END IF;
  v_action := TG_OP;
  SELECT
    proof."id",
    proof."phase",
    proof."operationId",
    proof."backendPid",
    proof."transactionId",
    proof."sessionRole",
    proof."writerRole",
    proof."proofSchemaVersion",
    proof."projectionVersion",
    proof."digestVersion",
    proof."rowIdEncodingVersion",
    proof."fixtureTargets"
  INTO
    v_proof_id,
    v_phase,
    v_operation_id,
    v_backend_pid,
    v_transaction_id,
    v_session_role,
    v_writer_role,
    v_proof_schema_version,
    v_projection_version,
    v_digest_version,
    v_row_id_encoding_version,
    v_fixture_targets
  FROM public.egress_private_transaction_proofs AS proof
  WHERE proof."backendPid" = pg_catalog.pg_backend_pid()
    AND proof."transactionId" = pg_catalog.pg_current_xact_id();

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  IF v_phase IS DISTINCT FROM 'ORDINARY'
     OR v_operation_id IS NOT NULL
     OR v_backend_pid IS DISTINCT FROM pg_catalog.pg_backend_pid()
     OR v_transaction_id IS DISTINCT FROM pg_catalog.pg_current_xact_id()
     OR v_session_role IS DISTINCT FROM session_user::pg_catalog.text
     OR v_writer_role IS DISTINCT FROM 'b3_2_writer'
     OR pg_catalog.jsonb_typeof(v_fixture_targets) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  IF pg_catalog.jsonb_array_length(v_fixture_targets) = 0 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  SELECT
    seal."planCount",
    seal."planDigest",
    seal."digestVersion",
    seal."sealDigestAlgorithmVersion",
    seal."sealedAt"
  INTO
    v_seal_plan_count,
    v_seal_plan_digest,
    v_seal_digest_version,
    v_seal_digest_algorithm_version,
    v_sealed_at
  FROM public.egress_private_write_set_seals AS seal
  WHERE seal."proofId" = v_proof_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'seal_state';
  END IF;

  IF v_proof_schema_version IS NULL OR v_proof_schema_version <= 0
     OR v_projection_version IS NULL OR v_projection_version <= 0
     OR v_digest_version IS NULL OR v_digest_version <= 0
     OR v_row_id_encoding_version IS NULL OR v_row_id_encoding_version <= 0
     OR v_seal_digest_version IS NULL OR v_seal_digest_version <= 0
     OR v_seal_digest_algorithm_version IS NULL OR v_seal_digest_algorithm_version <= 0
     OR v_seal_digest_version IS DISTINCT FROM v_digest_version THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'proof_schema'
    AND registry."version" = v_proof_schema_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'b3-2-proof-schema-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'projection'
    AND registry."version" = v_projection_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'b3-2-row-projection-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'digest'
    AND registry."version" = v_digest_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'pg-core-sha256+utf8-text-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'row_id_encoding'
    AND registry."version" = v_row_id_encoding_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'v1:uuid:canonical-lowercase' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'seal_digest_algorithm'
    AND registry."version" = v_seal_digest_algorithm_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'pg-core-sha256+utf8-text-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  IF v_seal_plan_count IS DISTINCT FROM
       pg_catalog.jsonb_array_length(v_fixture_targets)::pg_catalog.int8
     OR v_seal_plan_count <= 0
     OR pg_catalog.octet_length(v_seal_plan_digest) IS DISTINCT FROM 32
     OR v_sealed_at IS DISTINCT FROM pg_catalog.transaction_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'seal_state';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."id" IS NULL OR NEW."version" IS DISTINCT FROM 1::pg_catalog.int8
       OR pg_catalog.jsonb_typeof(NEW."payload") IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'consumption_mismatch';
    END IF;
    v_row_id := 'v1:uuid:' || NEW."id"::pg_catalog.text;
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD."id" IS NULL OR NEW."id" IS DISTINCT FROM OLD."id"
       OR OLD."version" IS NULL OR OLD."version" <= 0
       OR NEW."version" IS NULL
       OR NEW."version"::pg_catalog.numeric IS DISTINCT FROM OLD."version"::pg_catalog.numeric + 1
       OR pg_catalog.jsonb_typeof(OLD."payload") IS DISTINCT FROM 'object'
       OR pg_catalog.jsonb_typeof(NEW."payload") IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'consumption_mismatch';
    END IF;
    v_row_id := 'v1:uuid:' || OLD."id"::pg_catalog.text;
  ELSE
    IF OLD."id" IS NULL OR OLD."version" IS NULL OR OLD."version" <= 0
       OR pg_catalog.jsonb_typeof(OLD."payload") IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'consumption_mismatch';
    END IF;
    v_row_id := 'v1:uuid:' || OLD."id"::pg_catalog.text;
  END IF;

  SELECT plan."ordinal", plan."tableId", plan."rowId", plan."action",
         plan."operationId", plan."oldRowExisted", plan."beforeImageVersion",
         plan."oldKey", plan."oldDigest", plan."newKey", plan."newDigest",
         plan."projectionVersion", plan."digestVersion",
         plan."rowIdEncodingVersion", plan."newPayload"
    INTO v_plan
    FROM public.egress_private_write_set_items AS plan
   WHERE plan."proofId" = v_proof_id
     AND plan."tableId" = v_table_id AND plan."rowId" = v_row_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'consumption_mismatch';
  END IF;

  IF v_plan."beforeImageVersion" IS NULL
     OR v_plan."beforeImageVersion" <= 0
     OR v_plan."projectionVersion" IS DISTINCT FROM v_projection_version
     OR v_plan."digestVersion" IS DISTINCT FROM v_digest_version
     OR v_plan."rowIdEncodingVersion" IS DISTINCT FROM v_row_id_encoding_version
     OR NOT EXISTS (
        SELECT 1 FROM public.b3_2_version_registry AS r
        WHERE r."kind" = 'before_image'
          AND r."version" = v_plan."beforeImageVersion"
          AND r."implementation" = 'b3-2-before-image-v1'
     ) THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  IF v_plan."ordinal" IS NULL OR v_plan."ordinal" < 1
     OR v_plan."ordinal" > v_seal_plan_count
     OR v_plan."operationId" IS NOT NULL
     OR v_plan."tableId" IS DISTINCT FROM v_table_id
     OR v_plan."rowId" IS DISTINCT FROM v_row_id
     OR v_plan."action" IS DISTINCT FROM v_action
     OR NOT EXISTS (
       SELECT 1
       FROM pg_catalog.jsonb_array_elements(v_fixture_targets)
            WITH ORDINALITY AS d(value, ordinal)
       WHERE d.ordinal = v_plan."ordinal"
         AND d.value ->> 'tableId' = v_table_id
         AND d.value ->> 'rowId' = v_row_id
         AND d.value ->> 'action' = v_action
     ) THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'consumption_mismatch';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.egress_private_write_consumptions AS c
    WHERE c."proofId" = v_proof_id AND c."ordinal" = v_plan."ordinal"
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'already_consumed';
  END IF;

  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    v_old_key := v_row_id;
    v_old_projection := pg_catalog.jsonb_build_object(
      'tableId', v_table_id, 'rowId', v_row_id, 'payload', OLD."payload");
    v_old_digest := pg_catalog.sha256(pg_catalog.convert_to(v_old_projection::pg_catalog.text, 'UTF8'::pg_catalog.name));
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_new_key := v_row_id;
    v_new_projection := pg_catalog.jsonb_build_object(
      'tableId', v_table_id, 'rowId', v_row_id, 'payload', NEW."payload");
    v_new_digest := pg_catalog.sha256(pg_catalog.convert_to(v_new_projection::pg_catalog.text, 'UTF8'::pg_catalog.name));
    IF NEW."payload" IS DISTINCT FROM v_plan."newPayload" THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'consumption_mismatch';
    END IF;
  ELSIF v_plan."newPayload" IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'consumption_mismatch';
  END IF;
  IF TG_OP = 'UPDATE' AND v_old_projection IS NOT DISTINCT FROM v_new_projection THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'consumption_mismatch';
  END IF;
  IF v_plan."oldRowExisted" IS DISTINCT FROM (TG_OP IN ('UPDATE','DELETE'))
     OR v_plan."oldKey" IS DISTINCT FROM v_old_key
     OR v_plan."newKey" IS DISTINCT FROM v_new_key
     OR v_plan."oldDigest" IS DISTINCT FROM v_old_digest
     OR v_plan."newDigest" IS DISTINCT FROM v_new_digest THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'consumption_mismatch';
  END IF;

  INSERT INTO public.egress_private_write_consumptions (
    "proofId", "ordinal", "tableId", "rowId", "action", "operationId",
    "oldDigest", "newDigest", "projectionVersion", "digestVersion", "consumedAt"
  ) VALUES (
    v_proof_id, v_plan."ordinal", v_table_id, v_row_id, v_action, NULL,
    v_old_digest, v_new_digest, v_projection_version, v_digest_version,
    pg_catalog.transaction_timestamp()
  );

  GET DIAGNOSTICS v_inserted_rows = ROW_COUNT;

  IF v_inserted_rows IS DISTINCT FROM 1::pg_catalog.int8 THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'consumption_mismatch';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$function$;
~~~

#### 4.10.2 消费 INSERT 守卫

严格深度 2，不因深度等于 2 就放行；独立校验 W/O、当前事务 proof、seal 与版本、NEW.proofId、计划 PK、表键动作、声明 ordinal、重复消费、两摘要、版本、operationId 与 consumedAt 事务时间。它不读取不存在的真实 NEW/OLD 行像：真实行像只由业务 BEFORE 校验。深度不能证明调用者；最终静态扫描必须证明仅 b32_synthetic_before_guard 能 INSERT consumption，禁其他触发器、视图、RULE 或固定入口伪造。同一条 DML 的消费插入或后续 DML/AFTER 失败均按事务回滚；不捕获异常。

~~~sql
CREATE FUNCTION public.b32_consumption_insert_guard()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
PARALLEL UNSAFE
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_proof_id pg_catalog.uuid;
  v_phase pg_catalog.text;
  v_operation_id pg_catalog.uuid;
  v_backend_pid pg_catalog.int4;
  v_transaction_id pg_catalog.xid8;
  v_session_role pg_catalog.text;
  v_writer_role pg_catalog.text;
  v_proof_schema_version pg_catalog.int4;
  v_projection_version pg_catalog.int4;
  v_digest_version pg_catalog.int4;
  v_row_id_encoding_version pg_catalog.int4;
  v_fixture_targets pg_catalog.jsonb;

  v_seal_plan_count pg_catalog.int8;
  v_seal_plan_digest pg_catalog.bytea;
  v_seal_digest_version pg_catalog.int4;
  v_seal_digest_algorithm_version pg_catalog.int4;
  v_sealed_at pg_catalog.timestamptz;

  v_implementation pg_catalog.text;
  v_plan RECORD;
  v_table_id pg_catalog.text;
  v_row_id pg_catalog.text;
  v_action pg_catalog.text;
BEGIN
  IF current_user IS DISTINCT FROM 'b3_2_writer'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
  END IF;
  IF session_user IS DISTINCT FROM 'b3_2_stage2_ordinary_fixture'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'session_not_allowed';
  END IF;
  IF pg_catalog.pg_trigger_depth() IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
  END IF;
  IF TG_WHEN IS DISTINCT FROM 'BEFORE'
     OR TG_LEVEL IS DISTINCT FROM 'ROW' OR TG_OP IS DISTINCT FROM 'INSERT'
     OR TG_NARGS IS DISTINCT FROM 0
     OR TG_RELID IS DISTINCT FROM 'public.egress_private_write_consumptions'::pg_catalog.regclass::pg_catalog.oid THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
  END IF;
  SELECT
    proof."id",
    proof."phase",
    proof."operationId",
    proof."backendPid",
    proof."transactionId",
    proof."sessionRole",
    proof."writerRole",
    proof."proofSchemaVersion",
    proof."projectionVersion",
    proof."digestVersion",
    proof."rowIdEncodingVersion",
    proof."fixtureTargets"
  INTO
    v_proof_id,
    v_phase,
    v_operation_id,
    v_backend_pid,
    v_transaction_id,
    v_session_role,
    v_writer_role,
    v_proof_schema_version,
    v_projection_version,
    v_digest_version,
    v_row_id_encoding_version,
    v_fixture_targets
  FROM public.egress_private_transaction_proofs AS proof
  WHERE proof."backendPid" = pg_catalog.pg_backend_pid()
    AND proof."transactionId" = pg_catalog.pg_current_xact_id();

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  IF v_phase IS DISTINCT FROM 'ORDINARY'
     OR v_operation_id IS NOT NULL
     OR v_backend_pid IS DISTINCT FROM pg_catalog.pg_backend_pid()
     OR v_transaction_id IS DISTINCT FROM pg_catalog.pg_current_xact_id()
     OR v_session_role IS DISTINCT FROM session_user::pg_catalog.text
     OR v_writer_role IS DISTINCT FROM 'b3_2_writer'
     OR pg_catalog.jsonb_typeof(v_fixture_targets) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  IF pg_catalog.jsonb_array_length(v_fixture_targets) = 0 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ001',
      MESSAGE = 'proof_mismatch';
  END IF;

  IF NEW."proofId" IS DISTINCT FROM v_proof_id THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  SELECT
    seal."planCount",
    seal."planDigest",
    seal."digestVersion",
    seal."sealDigestAlgorithmVersion",
    seal."sealedAt"
  INTO
    v_seal_plan_count,
    v_seal_plan_digest,
    v_seal_digest_version,
    v_seal_digest_algorithm_version,
    v_sealed_at
  FROM public.egress_private_write_set_seals AS seal
  WHERE seal."proofId" = v_proof_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'seal_state';
  END IF;

  IF v_proof_schema_version IS NULL OR v_proof_schema_version <= 0
     OR v_projection_version IS NULL OR v_projection_version <= 0
     OR v_digest_version IS NULL OR v_digest_version <= 0
     OR v_row_id_encoding_version IS NULL OR v_row_id_encoding_version <= 0
     OR v_seal_digest_version IS NULL OR v_seal_digest_version <= 0
     OR v_seal_digest_algorithm_version IS NULL OR v_seal_digest_algorithm_version <= 0
     OR v_seal_digest_version IS DISTINCT FROM v_digest_version THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'proof_schema'
    AND registry."version" = v_proof_schema_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'b3-2-proof-schema-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'projection'
    AND registry."version" = v_projection_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'b3-2-row-projection-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'digest'
    AND registry."version" = v_digest_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'pg-core-sha256+utf8-text-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'row_id_encoding'
    AND registry."version" = v_row_id_encoding_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'v1:uuid:canonical-lowercase' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation"
  INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'seal_digest_algorithm'
    AND registry."version" = v_seal_digest_algorithm_version;

  IF NOT FOUND
     OR v_implementation IS DISTINCT FROM 'pg-core-sha256+utf8-text-v1' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PZ002',
      MESSAGE = 'unsupported_version';
  END IF;

  IF v_seal_plan_count IS DISTINCT FROM
       pg_catalog.jsonb_array_length(v_fixture_targets)::pg_catalog.int8
     OR v_seal_plan_count <= 0
     OR pg_catalog.octet_length(v_seal_plan_digest) IS DISTINCT FROM 32
     OR v_sealed_at IS DISTINCT FROM pg_catalog.transaction_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'seal_state';
  END IF;
  IF NEW."projectionVersion" IS DISTINCT FROM v_projection_version
     OR NEW."digestVersion" IS DISTINCT FROM v_digest_version THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;
  v_table_id := NEW."tableId";
  v_row_id := NEW."rowId";
  v_action := NEW."action";
  IF v_table_id IS NULL OR v_table_id NOT IN ('synthetic_protected_rows','synthetic_protected_rows_alt')
     OR v_action IS NULL OR v_action NOT IN ('INSERT','UPDATE','DELETE')
     OR v_row_id IS NULL
     OR (v_row_id COLLATE pg_catalog."C") !~ ('^v1:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' COLLATE pg_catalog."C") THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'consumption_mismatch';
  END IF;
  IF ('v1:uuid:' || pg_catalog.substr(v_row_id,9)::pg_catalog.uuid::pg_catalog.text)
      IS DISTINCT FROM v_row_id THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'consumption_mismatch';
  END IF;

  SELECT plan."ordinal", plan."tableId", plan."rowId", plan."action",
         plan."operationId", plan."oldRowExisted", plan."beforeImageVersion",
         plan."oldKey", plan."oldDigest", plan."newKey", plan."newDigest",
         plan."projectionVersion", plan."digestVersion",
         plan."rowIdEncodingVersion", plan."newPayload"
    INTO v_plan
    FROM public.egress_private_write_set_items AS plan
   WHERE plan."proofId" = v_proof_id
     AND plan."ordinal" = NEW."ordinal";
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'consumption_mismatch';
  END IF;

  IF v_plan."beforeImageVersion" IS NULL
     OR v_plan."beforeImageVersion" <= 0
     OR v_plan."projectionVersion" IS DISTINCT FROM v_projection_version
     OR v_plan."digestVersion" IS DISTINCT FROM v_digest_version
     OR v_plan."rowIdEncodingVersion" IS DISTINCT FROM v_row_id_encoding_version
     OR NOT EXISTS (
        SELECT 1 FROM public.b3_2_version_registry AS r
        WHERE r."kind" = 'before_image'
          AND r."version" = v_plan."beforeImageVersion"
          AND r."implementation" = 'b3-2-before-image-v1'
     ) THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  IF v_plan."ordinal" IS NULL OR v_plan."ordinal" < 1
     OR v_plan."ordinal" > v_seal_plan_count
     OR v_plan."operationId" IS NOT NULL
     OR v_plan."tableId" IS DISTINCT FROM v_table_id
     OR v_plan."rowId" IS DISTINCT FROM v_row_id
     OR v_plan."action" IS DISTINCT FROM v_action
     OR NOT EXISTS (
       SELECT 1
       FROM pg_catalog.jsonb_array_elements(v_fixture_targets)
            WITH ORDINALITY AS d(value, ordinal)
       WHERE d.ordinal = v_plan."ordinal"
         AND d.value ->> 'tableId' = v_table_id
         AND d.value ->> 'rowId' = v_row_id
         AND d.value ->> 'action' = v_action
     ) THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'consumption_mismatch';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.egress_private_write_consumptions AS c
    WHERE c."proofId" = v_proof_id AND c."ordinal" = v_plan."ordinal"
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'already_consumed';
  END IF;

  IF NEW."operationId" IS DISTINCT FROM v_plan."operationId"
     OR NEW."oldDigest" IS DISTINCT FROM v_plan."oldDigest"
     OR NEW."newDigest" IS DISTINCT FROM v_plan."newDigest"
     OR NEW."projectionVersion" IS DISTINCT FROM v_plan."projectionVersion"
     OR NEW."digestVersion" IS DISTINCT FROM v_plan."digestVersion"
     OR NEW."consumedAt" IS DISTINCT FROM pg_catalog.transaction_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'consumption_mismatch';
  END IF;
  RETURN NEW;
END;
$function$;
~~~

#### 4.10.3 绑定与直接调用 ACL

以下由 T 在同一设计迁移事务创建两个函数及三个触发器；绑定后撤普通直接 EXECUTE。T 保留对象所有权的可信管理能力。不增加表/列授权，不增加角色成员边。

~~~sql
CREATE TRIGGER b32_synthetic_before_guard
BEFORE INSERT OR UPDATE OR DELETE ON public.b32_synthetic_protected_rows
FOR EACH ROW EXECUTE FUNCTION public.b32_synthetic_before_guard();

CREATE TRIGGER b32_synthetic_before_guard
BEFORE INSERT OR UPDATE OR DELETE ON public.b32_synthetic_protected_rows_alt
FOR EACH ROW EXECUTE FUNCTION public.b32_synthetic_before_guard();

CREATE TRIGGER b32_consumption_insert_guard
BEFORE INSERT ON public.egress_private_write_consumptions
FOR EACH ROW EXECUTE FUNCTION public.b32_consumption_insert_guard();

REVOKE ALL PRIVILEGES ON FUNCTION public.b32_synthetic_before_guard() FROM PUBLIC;
REVOKE ALL PRIVILEGES ON FUNCTION public.b32_synthetic_before_guard()
FROM b3_2_table_owner, b3_2_writer, b3_2_migrator,
     b3_2_stage2_ordinary_fixture, b3_2_stage2_fixture,
     b3_2_web, b3_2_worker, b3_2_adapter, b3_2_verifier, b3_2_fake_gateway;

REVOKE ALL PRIVILEGES ON FUNCTION public.b32_consumption_insert_guard() FROM PUBLIC;
REVOKE ALL PRIVILEGES ON FUNCTION public.b32_consumption_insert_guard()
FROM b3_2_table_owner, b3_2_writer, b3_2_migrator,
     b3_2_stage2_ordinary_fixture, b3_2_stage2_fixture,
     b3_2_web, b3_2_worker, b3_2_adapter, b3_2_verifier, b3_2_fake_gateway;
~~~

#### 4.10.4 调用图与待验收

~~~text
O -> W-owned ordinary_execute_fixture -> fixed synthetic DML
  -> T-owned INVOKER b32_synthetic_before_guard (depth=1, current_user=W)
     -> read current proof / seal / plan / registry / consumption
     -> INSERT consumption (11 explicit columns, computed OLD/NEW digests)
        -> T-owned INVOKER b32_consumption_insert_guard (depth=2)
           -> independently read current proof / seal / plan / registry / consumption
           -> RETURN NEW
     -> RETURN NEW or OLD
  -> AFTER ROW T-owned INVOKER b32_synthetic_after_verifier (depth=1)
      -> static SELECT final row / compute actualDigest
      -> INSERT finalization (10 explicit columns)
         -> BEFORE INSERT T-owned INVOKER b32_finalization_insert_guard (depth=2)
            -> independently read proof / seal / plan / consumption / duplicate key
            -> RETURN NEW
~~~

两函数所有读取均在 v0.19 §5.2 W 列闭集内；业务守卫只 INSERT consumption 的 11 列，消费守卫仅 SELECT，不改 NEW，无普通 helper/动态 SQL、无新增协调锁。A2 核三处触发器 OID、事件、启用状态、最后非内部 BEFORE 顺序、函数 owner/SECURITY/search_path/ACL；A3 验真实 W/O 的正例与错误登录/身份，行级和消费的深度 1/2 正例。深度 1/3 的消费拒绝在 §4.20.6.5 的 A5 单独绑定；A5 同源探针验证真实 OLD/NEW 错配、version 错、no-op、重复消费、错误 proof/plan/摘要与时间；A6 覆盖两表三动作及同 UUID 跨表、尾零等值、六类版本，保存点/整体回滚无证据残留。不可达变异用独立同源探针，不修改正式表。须特别验证 PG16.15 的 BEFORE 返回 OLD/NEW、嵌套深度、同事件名称顺序、FK 与消费可见性；文档依据 [PG16 trigger functions](https://www.postgresql.org/docs/16/plpgsql-trigger.html)、[CREATE TRIGGER](https://www.postgresql.org/docs/16/sql-createtrigger.html)、[system information functions](https://www.postgresql.org/docs/16/functions-info.html)。本轮未实际运行。






### 4.11 synthetic AFTER ROW 与 finalization BEFORE INSERT 守卫

#### 4.11.1 职责、身份与固定判定顺序

v0.15 将执行期首错固定为两层：先按当前 proof 与目标键解析 plan，再按 (proofId, ordinal) 解析 consumption；两类键均存在后，AFTER verifier 还必须先检查同键 finalization 是否已存在，再检查 plan/consumption 所有适用版本及 before_image registry，最后检查普通字段、真实 OLD/NEW 与摘要。plan/consumption 键缺失先报 PZ003/finalization_mismatch；键齐但版本错误报 PZ002/unsupported_version；版本有效后普通字段或摘要不符才报 PZ003/finalization_mismatch。finalization BEFORE INSERT guard 同样先核 NEW 的 proof/ordinal、plan 与 consumption 键及重复 finalization 键，再核版本，最后比较普通字段。


本节新增两个 T-owned、SECURITY INVOKER 内部触发器函数，不属于 12 个固定入口，也不新增普通 helper：

- public.b32_synthetic_after_verifier()：分别绑定两张 synthetic 表的 AFTER INSERT/UPDATE/DELETE、FOR EACH ROW。调用上下文固定为 current_user=W、session_user=O、pg_trigger_depth()=1。它从当前 backend/xid 绑定 ORDINARY proof、seal、plan 和已写入的 consumption；按真实 TG_RELID 选择静态目标表；INSERT/UPDATE 重新 SELECT 真实最终行并独立重算摘要；DELETE 确认目标行已经不存在，并以真实 OLD 重算摘要。验证通过后只追加一条 finalization。
- public.b32_finalization_insert_guard()：只绑定 finalizations 的 BEFORE INSERT、FOR EACH ROW。调用上下文固定为 current_user=W、session_user=O、pg_trigger_depth()=2。它独立重读当前 proof、seal、plan、consumption 和版本，拒绝重复 finalization，并逐字段验证 NEW 的全部 10 列；不改写 NEW。

AFTER 验证器固定顺序：

1. 先核 current_user=W、session_user=O，再核 AFTER、ROW、事件、无参数、深度 1 和 TG_RELID。错误身份/会话/绑定均为 PZ001 对应固定标签。
2. INSERT 从 NEW.id 取 UUID；UPDATE/DELETE 从 OLD.id 取 UUID，编码为 v1:uuid: 加规范小写 UUID。空 ID 为 PZ003/finalization_mismatch。
3. 按当前 backend/xid 读取唯一 proof，核 ORDINARY、operationId SQL NULL、backendPid、transactionId、sessionRole、writerRole 与非空 fixtureTargets。缺失/错配 PZ001/proof_mismatch。
4. 重验 proof_schema、projection、digest、row_id_encoding 固定实现；读取唯一 seal，核 planCount 为正且等于声明长度、32 字节 planDigest、digestVersion、sealDigestAlgorithmVersion、sealedAt=transaction_timestamp()，重验 seal_digest_algorithm。缺 seal 或封存状态异常 PZ002/seal_state；版本不符 PZ002/unsupported_version。
5. 核当前 proof 的 plan 总数、连续 ordinal、seal.planCount 与 fixtureTargets 长度一致；按 TG_RELID 映射的 tableId、真实 rowId 和 TG_OP 读取对应 plan，并核声明 ordinal/动作。plan 缺失或绑定不符 PZ003/finalization_mismatch。重验 before_image、projection、digest、row_id_encoding 实现。
6. 按 (proofId, ordinal) 读取唯一 consumption。缺失为 PZ003/finalization_mismatch。先核 projectionVersion、digestVersion 与已验证 plan 的绑定，差异为 PZ002/unsupported_version。其余九列与 plan、proof 或事务时间不符为 PZ003/finalization_mismatch。
7. INSERT：NEW.version=1、payload 为 JSONB object；plan 为 oldRowExisted=false、oldKey/oldDigest SQL NULL、newKey=rowId、newDigest 32 字节、newPayload=NEW.payload。UPDATE：NEW.id=OLD.id、版本恰加一且不溢出、OLD/NEW payload 均为 object 且不等；plan old/new key 均为 rowId，两个摘要均为 32 字节且不同，newPayload=NEW.payload。DELETE：OLD.version 为正、payload 为 object；plan oldRowExisted=true、oldKey=rowId、oldDigest 32 字节，newKey/newDigest/newPayload SQL NULL。
8. UPDATE/DELETE 从真实 OLD 独立重算 oldDigest，必须与 plan.oldDigest、consumption.oldDigest 一致。INSERT/UPDATE 随后按 TG_RELID 走一条固定 SELECT，从真实目标表读取 id/payload/version；以同一读语句的窗口计数和 FOUND 验证恰一行（正式表主键另作结构保障），id/version/payload 与 NEW 及 plan.newPayload 一致，并独立重算 actualDigest；其值必须等于 plan.newDigest 与 consumption.newDigest。DELETE 静态 SELECT 确认目标行恰零行（主键保证至多一行，NOT FOUND 保证零行），actualDigest 取真实 OLD 摘要并与 plan/consumption.oldDigest 一致。
9. 以显式 10 列清单 INSERT finalization，finalizedAt 固定为 transaction_timestamp()；GET DIAGNOSTICS ROW_COUNT 必须恰为 1，否则 PZ003/finalization_mismatch。任何错误传播并回滚原 DML、consumption 与 finalization。

finalization BEFORE INSERT 守卫固定顺序：

1. 核 current_user=W、session_user=O、BEFORE、ROW、INSERT、finalizations TG_RELID、无参数及深度 2。
2. 按当前 backend/xid 读取唯一 ORDINARY proof，核 NEW.proofId、operationId SQL NULL、backendPid、transactionId、sessionRole、writerRole 与非空 fixtureTargets；不符 PZ001/proof_mismatch。
3. 重验 proof_schema、projection、digest、row_id_encoding；读取唯一 seal，核计数为正且等于声明长度、32 字节 planDigest、digestVersion、sealDigestAlgorithmVersion、sealedAt，并重验 seal_digest_algorithm。缺 seal/封存状态错误 PZ002/seal_state；版本错误 PZ002/unsupported_version。
4. 核 plan 非空、ordinal 连续、planCount 与 fixtureTargets 长度相等；先核 NEW 的 projectionVersion、digestVersion 与头绑定，再按 NEW.ordinal 读取 plan，核声明 tableId/rowId/action 和版本实现。版本错误 PZ002/unsupported_version；plan/声明错配 PZ003/finalization_mismatch。
5. 按 (proofId, ordinal) 读取 consumption。缺失为 PZ003/finalization_mismatch。先验两项版本与已验证 plan 一致，错误为 PZ002/unsupported_version；再核其余九列，错误为 PZ003/finalization_mismatch。
6. 拒绝已有同 (proofId, ordinal) finalization；再逐字段核对 NEW 的 proofId、ordinal、tableId、rowId、action、actualDigest、rowExists、projectionVersion、digestVersion、finalizedAt。INSERT/UPDATE 的 actualDigest 必须等于 plan.newDigest 与 consumption.newDigest 且 rowExists=true；DELETE 的 actualDigest 必须等于 plan.oldDigest 与 consumption.oldDigest 且 rowExists=false。版本已在第 4 步判定，其余不符 PZ003/finalization_mismatch。
7. 不修改 NEW，返回 NEW。

两个守卫不取 gate 或目标行锁，不执行动态 SQL，不调用普通 helper，不改写真实目标行。AFTER 验证器只做无锁 SELECT 与 finalization INSERT；finalization guard 只做 SELECT。A2 必须证明 b32_synthetic_before_guard 是两张表各自最后一个非内部 BEFORE ROW 触发器，之后没有其他 BEFORE ROW 触发器改写 NEW/OLD；AFTER verifier 则必须是各表唯一的非内部 AFTER ROW 业务触发器，且不存在其他会在其后改写目标行的 AFTER ROW 触发器、会在 AFTER ROW 之后改写目标行的非内部 statement-level 触发器，以及相关 RULE。提交门仍独立重读真实最终行，不能用本阶段 finalization 自报替代 §3 最终像核验。

#### 4.11.2 synthetic AFTER ROW 完整 CREATE FUNCTION

以下由 T 创建并持有。SECURITY INVOKER 保留 current_user=W 与 session_user=O；目标表选择只由 TG_RELID 决定，最终像读取使用两条静态 SELECT。

~~~sql
CREATE FUNCTION public.b32_synthetic_after_verifier()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
PARALLEL UNSAFE
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_table_id pg_catalog.text;
  v_action pg_catalog.text;
  v_row_uuid pg_catalog.uuid;
  v_row_id pg_catalog.text;

  v_proof_id pg_catalog.uuid;
  v_phase pg_catalog.text;
  v_operation_id pg_catalog.uuid;
  v_backend_pid pg_catalog.int4;
  v_transaction_id pg_catalog.xid8;
  v_session_role pg_catalog.text;
  v_writer_role pg_catalog.text;
  v_proof_schema_version pg_catalog.int4;
  v_projection_version pg_catalog.int4;
  v_digest_version pg_catalog.int4;
  v_row_id_encoding_version pg_catalog.int4;
  v_fixture_targets pg_catalog.jsonb;

  v_seal_plan_count pg_catalog.int8;
  v_seal_plan_digest pg_catalog.bytea;
  v_seal_digest_version pg_catalog.int4;
  v_seal_digest_algorithm_version pg_catalog.int4;
  v_sealed_at pg_catalog.timestamptz;

  v_plan_count pg_catalog.int8;
  v_plan_min_ordinal pg_catalog.int8;
  v_plan_max_ordinal pg_catalog.int8;
  v_plan RECORD;
  v_consumption RECORD;

  v_implementation pg_catalog.text;
  v_final_id pg_catalog.uuid;
  v_final_payload pg_catalog.jsonb;
  v_final_version pg_catalog.int8;
  v_final_count pg_catalog.int8;
  v_old_projection pg_catalog.jsonb;
  v_final_projection pg_catalog.jsonb;
  v_old_digest pg_catalog.bytea;
  v_actual_digest pg_catalog.bytea;
  v_row_exists pg_catalog.bool;
  v_inserted_rows pg_catalog.int8;
BEGIN
  IF current_user IS DISTINCT FROM 'b3_2_writer'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
  END IF;

  IF session_user IS DISTINCT FROM 'b3_2_stage2_ordinary_fixture'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'session_not_allowed';
  END IF;

  IF TG_WHEN IS DISTINCT FROM 'AFTER'
     OR TG_LEVEL IS DISTINCT FROM 'ROW'
     OR pg_catalog.pg_trigger_depth() IS DISTINCT FROM 1
     OR TG_OP NOT IN ('INSERT', 'UPDATE', 'DELETE')
     OR TG_NARGS IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
  END IF;

  IF TG_RELID = 'public.b32_synthetic_protected_rows'::pg_catalog.regclass::pg_catalog.oid THEN
    v_table_id := 'synthetic_protected_rows';
  ELSIF TG_RELID = 'public.b32_synthetic_protected_rows_alt'::pg_catalog.regclass::pg_catalog.oid THEN
    v_table_id := 'synthetic_protected_rows_alt';
  ELSE
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
  END IF;

  v_action := TG_OP;
  IF TG_OP = 'INSERT' THEN
    v_row_uuid := NEW."id";
  ELSE
    v_row_uuid := OLD."id";
  END IF;

  IF v_row_uuid IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
  END IF;

  v_row_id := 'v1:uuid:' || v_row_uuid::pg_catalog.text;

  SELECT
    proof."id", proof."phase", proof."operationId", proof."backendPid",
    proof."transactionId", proof."sessionRole", proof."writerRole",
    proof."proofSchemaVersion", proof."projectionVersion",
    proof."digestVersion", proof."rowIdEncodingVersion", proof."fixtureTargets"
  INTO
    v_proof_id, v_phase, v_operation_id, v_backend_pid,
    v_transaction_id, v_session_role, v_writer_role,
    v_proof_schema_version, v_projection_version,
    v_digest_version, v_row_id_encoding_version, v_fixture_targets
  FROM public.egress_private_transaction_proofs AS proof
  WHERE proof."backendPid" = pg_catalog.pg_backend_pid()
    AND proof."transactionId" = pg_catalog.pg_current_xact_id();

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  IF v_phase IS DISTINCT FROM 'ORDINARY'
     OR v_operation_id IS NOT NULL
     OR v_backend_pid IS DISTINCT FROM pg_catalog.pg_backend_pid()
     OR v_transaction_id IS DISTINCT FROM pg_catalog.pg_current_xact_id()
     OR v_session_role IS DISTINCT FROM session_user::pg_catalog.text
     OR v_writer_role IS DISTINCT FROM 'b3_2_writer'
     OR pg_catalog.jsonb_typeof(v_fixture_targets) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  IF pg_catalog.jsonb_array_length(v_fixture_targets) = 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  IF v_proof_schema_version IS NULL OR v_proof_schema_version <= 0
     OR v_projection_version IS NULL OR v_projection_version <= 0
     OR v_digest_version IS NULL OR v_digest_version <= 0
     OR v_row_id_encoding_version IS NULL OR v_row_id_encoding_version <= 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation" INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'proof_schema'
    AND registry."version" = v_proof_schema_version;
  IF NOT FOUND OR v_implementation IS DISTINCT FROM 'b3-2-proof-schema-v1' THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation" INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'projection'
    AND registry."version" = v_projection_version;
  IF NOT FOUND OR v_implementation IS DISTINCT FROM 'b3-2-row-projection-v1' THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation" INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'digest'
    AND registry."version" = v_digest_version;
  IF NOT FOUND OR v_implementation IS DISTINCT FROM 'pg-core-sha256+utf8-text-v1' THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation" INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'row_id_encoding'
    AND registry."version" = v_row_id_encoding_version;
  IF NOT FOUND OR v_implementation IS DISTINCT FROM 'v1:uuid:canonical-lowercase' THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  SELECT
    seal."planCount", seal."planDigest", seal."digestVersion",
    seal."sealDigestAlgorithmVersion", seal."sealedAt"
  INTO
    v_seal_plan_count, v_seal_plan_digest, v_seal_digest_version,
    v_seal_digest_algorithm_version, v_sealed_at
  FROM public.egress_private_write_set_seals AS seal
  WHERE seal."proofId" = v_proof_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'seal_state';
  END IF;

  IF v_seal_plan_count IS NULL
     OR v_seal_plan_count <= 0
     OR v_seal_plan_count IS DISTINCT FROM
        pg_catalog.jsonb_array_length(v_fixture_targets)::pg_catalog.int8
     OR v_seal_plan_digest IS NULL
     OR pg_catalog.octet_length(v_seal_plan_digest) IS DISTINCT FROM 32
     OR v_sealed_at IS DISTINCT FROM pg_catalog.transaction_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'seal_state';
  END IF;

  IF v_seal_digest_version IS DISTINCT FROM v_digest_version
     OR v_seal_digest_algorithm_version IS NULL
     OR v_seal_digest_algorithm_version <= 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation" INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'seal_digest_algorithm'
    AND registry."version" = v_seal_digest_algorithm_version;
  IF NOT FOUND OR v_implementation IS DISTINCT FROM 'pg-core-sha256+utf8-text-v1' THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  SELECT
    pg_catalog.count(*), pg_catalog.min(plan."ordinal"), pg_catalog.max(plan."ordinal")
  INTO v_plan_count, v_plan_min_ordinal, v_plan_max_ordinal
  FROM public.egress_private_write_set_items AS plan
  WHERE plan."proofId" = v_proof_id;

  IF v_plan_count IS DISTINCT FROM v_seal_plan_count
     OR v_plan_min_ordinal IS DISTINCT FROM 1::pg_catalog.int8
     OR v_plan_max_ordinal IS DISTINCT FROM v_plan_count THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
  END IF;

  SELECT
    plan."ordinal", plan."tableId", plan."action", plan."rowId",
    plan."operationId", plan."oldRowExisted", plan."beforeImageVersion",
    plan."oldKey", plan."oldDigest", plan."newKey", plan."newDigest",
    plan."projectionVersion", plan."digestVersion",
    plan."rowIdEncodingVersion", plan."newPayload"
  INTO v_plan
  FROM public.egress_private_write_set_items AS plan
  WHERE plan."proofId" = v_proof_id
    AND plan."tableId" = v_table_id
    AND plan."rowId" = v_row_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
  END IF;

  -- Resolve the consumption key before checking evidence versions or ordinary fields.
  SELECT
    consumption."proofId", consumption."ordinal", consumption."tableId",
    consumption."rowId", consumption."action", consumption."operationId",
    consumption."oldDigest", consumption."newDigest",
    consumption."projectionVersion", consumption."digestVersion",
    consumption."consumedAt"
  INTO v_consumption
  FROM public.egress_private_write_consumptions AS consumption
  WHERE consumption."proofId" = v_proof_id
    AND consumption."ordinal" = v_plan."ordinal";

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.egress_private_write_finalizations AS existing
    WHERE existing."proofId" = v_proof_id
      AND existing."ordinal" = v_plan."ordinal"
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
  END IF;

  IF v_plan."beforeImageVersion" IS NULL
     OR v_plan."beforeImageVersion" <= 0
     OR v_plan."projectionVersion" IS DISTINCT FROM v_projection_version
     OR v_plan."digestVersion" IS DISTINCT FROM v_digest_version
     OR v_plan."rowIdEncodingVersion" IS DISTINCT FROM v_row_id_encoding_version THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation" INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'before_image'
    AND registry."version" = v_plan."beforeImageVersion";
  IF NOT FOUND OR v_implementation IS DISTINCT FROM 'b3-2-before-image-v1' THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  IF v_consumption."projectionVersion" IS DISTINCT FROM v_plan."projectionVersion"
     OR v_consumption."digestVersion" IS DISTINCT FROM v_plan."digestVersion" THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  IF v_plan."ordinal" IS NULL
     OR v_plan."ordinal" < 1
     OR v_plan."ordinal" > v_seal_plan_count
     OR v_plan."operationId" IS NOT NULL
     OR v_plan."tableId" IS DISTINCT FROM v_table_id
     OR v_plan."rowId" IS DISTINCT FROM v_row_id
     OR v_plan."action" IS DISTINCT FROM v_action
     OR NOT EXISTS (
       SELECT 1
       FROM pg_catalog.jsonb_array_elements(v_fixture_targets)
         WITH ORDINALITY AS declared(value, ordinal)
       WHERE declared.ordinal = v_plan."ordinal"
         AND declared.value ->> 'tableId' = v_table_id
         AND declared.value ->> 'rowId' = v_row_id
         AND declared.value ->> 'action' = v_action
     ) THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
  END IF;

  IF v_consumption."proofId" IS DISTINCT FROM v_proof_id
     OR v_consumption."ordinal" IS DISTINCT FROM v_plan."ordinal"
     OR v_consumption."tableId" IS DISTINCT FROM v_plan."tableId"
     OR v_consumption."rowId" IS DISTINCT FROM v_plan."rowId"
     OR v_consumption."action" IS DISTINCT FROM v_plan."action"
     OR v_consumption."operationId" IS DISTINCT FROM v_plan."operationId"
     OR v_consumption."oldDigest" IS DISTINCT FROM v_plan."oldDigest"
     OR v_consumption."newDigest" IS DISTINCT FROM v_plan."newDigest"
     OR v_consumption."consumedAt" IS DISTINCT FROM pg_catalog.transaction_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
  END IF;

  v_old_digest := NULL;
  v_actual_digest := NULL;

  IF TG_OP = 'INSERT' THEN
    IF NEW."id" IS NULL
       OR NEW."version" IS DISTINCT FROM 1::pg_catalog.int8
       OR pg_catalog.jsonb_typeof(NEW."payload") IS DISTINCT FROM 'object'
       OR v_plan."oldRowExisted" IS DISTINCT FROM FALSE
       OR v_plan."oldKey" IS NOT NULL
       OR v_plan."oldDigest" IS NOT NULL
       OR v_plan."newKey" IS DISTINCT FROM v_row_id
       OR v_plan."newDigest" IS NULL
       OR pg_catalog.octet_length(v_plan."newDigest") IS DISTINCT FROM 32
       OR pg_catalog.jsonb_typeof(v_plan."newPayload") IS DISTINCT FROM 'object'
       OR v_plan."newPayload" IS DISTINCT FROM NEW."payload" THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
    END IF;

  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD."version" = 9223372036854775807::pg_catalog.int8 THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
    END IF;

    IF NEW."id" IS DISTINCT FROM OLD."id"
       OR OLD."version" IS NULL
       OR OLD."version" <= 0
       OR NEW."version" IS DISTINCT FROM (OLD."version" + 1)
       OR pg_catalog.jsonb_typeof(OLD."payload") IS DISTINCT FROM 'object'
       OR pg_catalog.jsonb_typeof(NEW."payload") IS DISTINCT FROM 'object'
       OR OLD."payload" IS NOT DISTINCT FROM NEW."payload"
       OR v_plan."oldRowExisted" IS DISTINCT FROM TRUE
       OR v_plan."oldKey" IS DISTINCT FROM v_row_id
       OR v_plan."oldDigest" IS NULL
       OR pg_catalog.octet_length(v_plan."oldDigest") IS DISTINCT FROM 32
       OR v_plan."newKey" IS DISTINCT FROM v_row_id
       OR v_plan."newDigest" IS NULL
       OR pg_catalog.octet_length(v_plan."newDigest") IS DISTINCT FROM 32
       OR v_plan."oldDigest" IS NOT DISTINCT FROM v_plan."newDigest"
       OR pg_catalog.jsonb_typeof(v_plan."newPayload") IS DISTINCT FROM 'object'
       OR v_plan."newPayload" IS DISTINCT FROM NEW."payload" THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
    END IF;

    v_old_projection := pg_catalog.jsonb_build_object(
      'tableId', v_table_id, 'rowId', v_row_id, 'payload', OLD."payload"
    );
    v_old_digest := pg_catalog.sha256(
      pg_catalog.convert_to(v_old_projection::pg_catalog.text, 'UTF8'::pg_catalog.name)
    );

    IF v_old_digest IS DISTINCT FROM v_plan."oldDigest"
       OR v_old_digest IS DISTINCT FROM v_consumption."oldDigest" THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
    END IF;

  ELSE
    IF OLD."version" IS NULL
       OR OLD."version" <= 0
       OR pg_catalog.jsonb_typeof(OLD."payload") IS DISTINCT FROM 'object'
       OR v_plan."oldRowExisted" IS DISTINCT FROM TRUE
       OR v_plan."oldKey" IS DISTINCT FROM v_row_id
       OR v_plan."oldDigest" IS NULL
       OR pg_catalog.octet_length(v_plan."oldDigest") IS DISTINCT FROM 32
       OR v_plan."newKey" IS NOT NULL
       OR v_plan."newDigest" IS NOT NULL
       OR v_plan."newPayload" IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
    END IF;

    v_old_projection := pg_catalog.jsonb_build_object(
      'tableId', v_table_id, 'rowId', v_row_id, 'payload', OLD."payload"
    );
    v_old_digest := pg_catalog.sha256(
      pg_catalog.convert_to(v_old_projection::pg_catalog.text, 'UTF8'::pg_catalog.name)
    );

    IF v_old_digest IS DISTINCT FROM v_plan."oldDigest"
       OR v_old_digest IS DISTINCT FROM v_consumption."oldDigest" THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
    END IF;
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    IF TG_RELID = 'public.b32_synthetic_protected_rows'::pg_catalog.regclass::pg_catalog.oid THEN
      SELECT target."id", target."payload", target."version", pg_catalog.count(*) OVER ()
      INTO v_final_id, v_final_payload, v_final_version, v_final_count
      FROM public.b32_synthetic_protected_rows AS target
      WHERE target."id" = v_row_uuid;
    ELSE
      SELECT target."id", target."payload", target."version", pg_catalog.count(*) OVER ()
      INTO v_final_id, v_final_payload, v_final_version, v_final_count
      FROM public.b32_synthetic_protected_rows_alt AS target
      WHERE target."id" = v_row_uuid;
    END IF;

    IF NOT FOUND
       OR v_final_count IS DISTINCT FROM 1::pg_catalog.int8
       OR v_final_id IS DISTINCT FROM v_row_uuid
       OR v_final_version IS DISTINCT FROM NEW."version"
       OR pg_catalog.jsonb_typeof(v_final_payload) IS DISTINCT FROM 'object'
       OR v_final_payload IS DISTINCT FROM NEW."payload"
       OR v_final_payload IS DISTINCT FROM v_plan."newPayload" THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
    END IF;

    v_final_projection := pg_catalog.jsonb_build_object(
      'tableId', v_table_id, 'rowId', v_row_id, 'payload', v_final_payload
    );
    v_actual_digest := pg_catalog.sha256(
      pg_catalog.convert_to(v_final_projection::pg_catalog.text, 'UTF8'::pg_catalog.name)
    );

    IF v_actual_digest IS DISTINCT FROM v_plan."newDigest"
       OR v_actual_digest IS DISTINCT FROM v_consumption."newDigest" THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
    END IF;

    v_row_exists := TRUE;
  ELSE
    IF TG_RELID = 'public.b32_synthetic_protected_rows'::pg_catalog.regclass::pg_catalog.oid THEN
      SELECT target."id" INTO v_final_id
      FROM public.b32_synthetic_protected_rows AS target
      WHERE target."id" = v_row_uuid;
    ELSE
      SELECT target."id" INTO v_final_id
      FROM public.b32_synthetic_protected_rows_alt AS target
      WHERE target."id" = v_row_uuid;
    END IF;

    IF FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
    END IF;

    v_actual_digest := v_old_digest;
    IF v_actual_digest IS NULL
       OR v_actual_digest IS DISTINCT FROM v_plan."oldDigest"
       OR v_actual_digest IS DISTINCT FROM v_consumption."oldDigest" THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
    END IF;
    v_row_exists := FALSE;
  END IF;

  INSERT INTO public.egress_private_write_finalizations (
    "proofId", "ordinal", "tableId", "rowId", "action", "actualDigest",
    "rowExists", "projectionVersion", "digestVersion", "finalizedAt"
  )
  VALUES (
    v_proof_id, v_plan."ordinal", v_table_id, v_row_id, v_action, v_actual_digest,
    v_row_exists, v_projection_version, v_digest_version,
    pg_catalog.transaction_timestamp()
  );

  GET DIAGNOSTICS v_inserted_rows = ROW_COUNT;
  IF v_inserted_rows IS DISTINCT FROM 1::pg_catalog.int8 THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
  END IF;

  RETURN NULL;
END;
$function$;
~~~

#### 4.11.3 finalization BEFORE INSERT 完整 CREATE FUNCTION

以下由 T 创建并持有。该函数不写任何表、不计算目标行摘要，只核对当前 proof/seal/plan/consumption 与 NEW 的 10 列，然后原样返回 NEW。

~~~sql
CREATE FUNCTION public.b32_finalization_insert_guard()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
PARALLEL UNSAFE
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_proof_id pg_catalog.uuid;
  v_phase pg_catalog.text;
  v_operation_id pg_catalog.uuid;
  v_backend_pid pg_catalog.int4;
  v_transaction_id pg_catalog.xid8;
  v_session_role pg_catalog.text;
  v_writer_role pg_catalog.text;
  v_proof_schema_version pg_catalog.int4;
  v_projection_version pg_catalog.int4;
  v_digest_version pg_catalog.int4;
  v_row_id_encoding_version pg_catalog.int4;
  v_fixture_targets pg_catalog.jsonb;

  v_seal_plan_count pg_catalog.int8;
  v_seal_plan_digest pg_catalog.bytea;
  v_seal_digest_version pg_catalog.int4;
  v_seal_digest_algorithm_version pg_catalog.int4;
  v_sealed_at pg_catalog.timestamptz;

  v_plan_count pg_catalog.int8;
  v_plan_min_ordinal pg_catalog.int8;
  v_plan_max_ordinal pg_catalog.int8;
  v_plan RECORD;
  v_consumption RECORD;

  v_implementation pg_catalog.text;
  v_table_id pg_catalog.text;
  v_row_id pg_catalog.text;
  v_action pg_catalog.text;
  v_row_uuid pg_catalog.uuid;
BEGIN
  IF current_user IS DISTINCT FROM 'b3_2_writer'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
  END IF;

  IF session_user IS DISTINCT FROM 'b3_2_stage2_ordinary_fixture'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'session_not_allowed';
  END IF;

  IF TG_WHEN IS DISTINCT FROM 'BEFORE'
     OR TG_LEVEL IS DISTINCT FROM 'ROW'
     OR TG_OP IS DISTINCT FROM 'INSERT'
     OR pg_catalog.pg_trigger_depth() IS DISTINCT FROM 2
     OR TG_RELID IS DISTINCT FROM
        'public.egress_private_write_finalizations'::pg_catalog.regclass::pg_catalog.oid
     OR TG_NARGS IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
  END IF;

  SELECT
    proof."id", proof."phase", proof."operationId", proof."backendPid",
    proof."transactionId", proof."sessionRole", proof."writerRole",
    proof."proofSchemaVersion", proof."projectionVersion",
    proof."digestVersion", proof."rowIdEncodingVersion", proof."fixtureTargets"
  INTO
    v_proof_id, v_phase, v_operation_id, v_backend_pid,
    v_transaction_id, v_session_role, v_writer_role,
    v_proof_schema_version, v_projection_version,
    v_digest_version, v_row_id_encoding_version, v_fixture_targets
  FROM public.egress_private_transaction_proofs AS proof
  WHERE proof."backendPid" = pg_catalog.pg_backend_pid()
    AND proof."transactionId" = pg_catalog.pg_current_xact_id();

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  IF NEW."proofId" IS DISTINCT FROM v_proof_id
     OR v_phase IS DISTINCT FROM 'ORDINARY'
     OR v_operation_id IS NOT NULL
     OR v_backend_pid IS DISTINCT FROM pg_catalog.pg_backend_pid()
     OR v_transaction_id IS DISTINCT FROM pg_catalog.pg_current_xact_id()
     OR v_session_role IS DISTINCT FROM session_user::pg_catalog.text
     OR v_writer_role IS DISTINCT FROM 'b3_2_writer'
     OR pg_catalog.jsonb_typeof(v_fixture_targets) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  IF pg_catalog.jsonb_array_length(v_fixture_targets) = 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  IF v_proof_schema_version IS NULL OR v_proof_schema_version <= 0
     OR v_projection_version IS NULL OR v_projection_version <= 0
     OR v_digest_version IS NULL OR v_digest_version <= 0
     OR v_row_id_encoding_version IS NULL OR v_row_id_encoding_version <= 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation" INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'proof_schema'
    AND registry."version" = v_proof_schema_version;
  IF NOT FOUND OR v_implementation IS DISTINCT FROM 'b3-2-proof-schema-v1' THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation" INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'projection'
    AND registry."version" = v_projection_version;
  IF NOT FOUND OR v_implementation IS DISTINCT FROM 'b3-2-row-projection-v1' THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation" INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'digest'
    AND registry."version" = v_digest_version;
  IF NOT FOUND OR v_implementation IS DISTINCT FROM 'pg-core-sha256+utf8-text-v1' THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation" INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'row_id_encoding'
    AND registry."version" = v_row_id_encoding_version;
  IF NOT FOUND OR v_implementation IS DISTINCT FROM 'v1:uuid:canonical-lowercase' THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  SELECT
    seal."planCount", seal."planDigest", seal."digestVersion",
    seal."sealDigestAlgorithmVersion", seal."sealedAt"
  INTO
    v_seal_plan_count, v_seal_plan_digest, v_seal_digest_version,
    v_seal_digest_algorithm_version, v_sealed_at
  FROM public.egress_private_write_set_seals AS seal
  WHERE seal."proofId" = v_proof_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'seal_state';
  END IF;

  IF v_seal_plan_count IS NULL
     OR v_seal_plan_count <= 0
     OR v_seal_plan_count IS DISTINCT FROM
        pg_catalog.jsonb_array_length(v_fixture_targets)::pg_catalog.int8
     OR v_seal_plan_digest IS NULL
     OR pg_catalog.octet_length(v_seal_plan_digest) IS DISTINCT FROM 32
     OR v_sealed_at IS DISTINCT FROM pg_catalog.transaction_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'seal_state';
  END IF;

  IF v_seal_digest_version IS DISTINCT FROM v_digest_version
     OR v_seal_digest_algorithm_version IS NULL
     OR v_seal_digest_algorithm_version <= 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation" INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'seal_digest_algorithm'
    AND registry."version" = v_seal_digest_algorithm_version;
  IF NOT FOUND OR v_implementation IS DISTINCT FROM 'pg-core-sha256+utf8-text-v1' THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  SELECT
    pg_catalog.count(*), pg_catalog.min(plan."ordinal"), pg_catalog.max(plan."ordinal")
  INTO v_plan_count, v_plan_min_ordinal, v_plan_max_ordinal
  FROM public.egress_private_write_set_items AS plan
  WHERE plan."proofId" = v_proof_id;

  IF v_plan_count IS DISTINCT FROM v_seal_plan_count
     OR v_plan_min_ordinal IS DISTINCT FROM 1::pg_catalog.int8
     OR v_plan_max_ordinal IS DISTINCT FROM v_plan_count THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
  END IF;

  IF NEW."proofId" IS DISTINCT FROM v_proof_id
     OR NEW."ordinal" IS NULL
     OR NEW."ordinal" < 1 THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
  END IF;

  SELECT
    plan."ordinal", plan."tableId", plan."action", plan."rowId",
    plan."operationId", plan."oldRowExisted", plan."beforeImageVersion",
    plan."oldKey", plan."oldDigest", plan."newKey", plan."newDigest",
    plan."projectionVersion", plan."digestVersion",
    plan."rowIdEncodingVersion", plan."newPayload"
  INTO v_plan
  FROM public.egress_private_write_set_items AS plan
  WHERE plan."proofId" = v_proof_id
    AND plan."ordinal" = NEW."ordinal";

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
  END IF;

  -- Resolve consumption and duplicate-finalization keys before version/content checks.
  SELECT
    consumption."proofId", consumption."ordinal", consumption."tableId",
    consumption."rowId", consumption."action", consumption."operationId",
    consumption."oldDigest", consumption."newDigest",
    consumption."projectionVersion", consumption."digestVersion",
    consumption."consumedAt"
  INTO v_consumption
  FROM public.egress_private_write_consumptions AS consumption
  WHERE consumption."proofId" = v_proof_id
    AND consumption."ordinal" = v_plan."ordinal";

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.egress_private_write_finalizations AS existing
    WHERE existing."proofId" = v_proof_id
      AND existing."ordinal" = v_plan."ordinal"
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
  END IF;

  IF NEW."projectionVersion" IS DISTINCT FROM v_projection_version
     OR NEW."digestVersion" IS DISTINCT FROM v_digest_version THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  IF v_plan."beforeImageVersion" IS NULL
     OR v_plan."beforeImageVersion" <= 0
     OR v_plan."projectionVersion" IS DISTINCT FROM v_projection_version
     OR v_plan."digestVersion" IS DISTINCT FROM v_digest_version
     OR v_plan."rowIdEncodingVersion" IS DISTINCT FROM v_row_id_encoding_version THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation" INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'before_image'
    AND registry."version" = v_plan."beforeImageVersion";
  IF NOT FOUND OR v_implementation IS DISTINCT FROM 'b3-2-before-image-v1' THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  IF v_consumption."projectionVersion" IS DISTINCT FROM v_plan."projectionVersion"
     OR v_consumption."digestVersion" IS DISTINCT FROM v_plan."digestVersion" THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  v_table_id := NEW."tableId";
  v_row_id := NEW."rowId";
  v_action := NEW."action";

  IF v_table_id IS NULL
     OR v_table_id NOT IN ('synthetic_protected_rows', 'synthetic_protected_rows_alt')
     OR v_action IS NULL
     OR v_action NOT IN ('INSERT', 'UPDATE', 'DELETE')
     OR v_row_id IS NULL
     OR (v_row_id COLLATE pg_catalog."C") !~ ('^v1:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' COLLATE pg_catalog."C") THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
  END IF;

  v_row_uuid := pg_catalog.substr(v_row_id, 9)::pg_catalog.uuid;
  IF ('v1:uuid:' || v_row_uuid::pg_catalog.text) IS DISTINCT FROM v_row_id THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
  END IF;

  IF v_plan."ordinal" IS NULL
     OR v_plan."ordinal" < 1
     OR v_plan."ordinal" > v_seal_plan_count
     OR v_plan."operationId" IS NOT NULL
     OR v_plan."tableId" IS DISTINCT FROM v_table_id
     OR v_plan."rowId" IS DISTINCT FROM v_row_id
     OR v_plan."action" IS DISTINCT FROM v_action
     OR NOT EXISTS (
       SELECT 1
       FROM pg_catalog.jsonb_array_elements(v_fixture_targets)
         WITH ORDINALITY AS declared(value, ordinal)
       WHERE declared.ordinal = v_plan."ordinal"
         AND declared.value ->> 'tableId' = v_table_id
         AND declared.value ->> 'rowId' = v_row_id
         AND declared.value ->> 'action' = v_action
     ) THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
  END IF;

  IF v_consumption."proofId" IS DISTINCT FROM v_proof_id
     OR v_consumption."ordinal" IS DISTINCT FROM v_plan."ordinal"
     OR v_consumption."tableId" IS DISTINCT FROM v_plan."tableId"
     OR v_consumption."rowId" IS DISTINCT FROM v_plan."rowId"
     OR v_consumption."action" IS DISTINCT FROM v_plan."action"
     OR v_consumption."operationId" IS DISTINCT FROM v_plan."operationId"
     OR v_consumption."oldDigest" IS DISTINCT FROM v_plan."oldDigest"
     OR v_consumption."newDigest" IS DISTINCT FROM v_plan."newDigest"
     OR v_consumption."consumedAt" IS DISTINCT FROM pg_catalog.transaction_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
  END IF;

  IF NEW."proofId" IS DISTINCT FROM v_proof_id
     OR NEW."ordinal" IS DISTINCT FROM v_plan."ordinal"
     OR NEW."tableId" IS DISTINCT FROM v_plan."tableId"
     OR NEW."rowId" IS DISTINCT FROM v_plan."rowId"
     OR NEW."action" IS DISTINCT FROM v_plan."action"
     OR NEW."actualDigest" IS NULL
     OR pg_catalog.octet_length(NEW."actualDigest") IS DISTINCT FROM 32
     OR NEW."projectionVersion" IS DISTINCT FROM v_plan."projectionVersion"
     OR NEW."digestVersion" IS DISTINCT FROM v_plan."digestVersion"
     OR NEW."finalizedAt" IS DISTINCT FROM pg_catalog.transaction_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
  END IF;

  IF v_action IN ('INSERT', 'UPDATE') THEN
    IF v_plan."newKey" IS DISTINCT FROM v_row_id
       OR v_plan."newDigest" IS NULL
       OR pg_catalog.octet_length(v_plan."newDigest") IS DISTINCT FROM 32
       OR pg_catalog.jsonb_typeof(v_plan."newPayload") IS DISTINCT FROM 'object'
       OR NEW."rowExists" IS DISTINCT FROM TRUE
       OR NEW."actualDigest" IS DISTINCT FROM v_plan."newDigest"
       OR NEW."actualDigest" IS DISTINCT FROM v_consumption."newDigest" THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
    END IF;

    IF v_action = 'INSERT' THEN
      IF v_plan."oldRowExisted" IS DISTINCT FROM FALSE
         OR v_plan."oldKey" IS NOT NULL
         OR v_plan."oldDigest" IS NOT NULL
         OR v_consumption."oldDigest" IS NOT NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
      END IF;
    ELSE
      IF v_plan."oldRowExisted" IS DISTINCT FROM TRUE
         OR v_plan."oldKey" IS DISTINCT FROM v_row_id
         OR v_plan."oldDigest" IS NULL
         OR pg_catalog.octet_length(v_plan."oldDigest") IS DISTINCT FROM 32
         OR v_plan."oldDigest" IS NOT DISTINCT FROM v_plan."newDigest"
         OR v_consumption."oldDigest" IS DISTINCT FROM v_plan."oldDigest" THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
      END IF;
    END IF;

  ELSE
    IF v_plan."oldRowExisted" IS DISTINCT FROM TRUE
       OR v_plan."oldKey" IS DISTINCT FROM v_row_id
       OR v_plan."oldDigest" IS NULL
       OR pg_catalog.octet_length(v_plan."oldDigest") IS DISTINCT FROM 32
       OR v_plan."newKey" IS NOT NULL
       OR v_plan."newDigest" IS NOT NULL
       OR v_plan."newPayload" IS NOT NULL
       OR v_consumption."newDigest" IS NOT NULL
       OR NEW."rowExists" IS DISTINCT FROM FALSE
       OR NEW."actualDigest" IS DISTINCT FROM v_plan."oldDigest"
       OR NEW."actualDigest" IS DISTINCT FROM v_consumption."oldDigest" THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'finalization_mismatch';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;
~~~

#### 4.11.4 三处触发器绑定与普通直接 EXECUTE 撤销

~~~sql
CREATE TRIGGER b32_synthetic_after_verifier
AFTER INSERT OR UPDATE OR DELETE
ON public.b32_synthetic_protected_rows
FOR EACH ROW
EXECUTE FUNCTION public.b32_synthetic_after_verifier();

CREATE TRIGGER b32_synthetic_after_verifier
AFTER INSERT OR UPDATE OR DELETE
ON public.b32_synthetic_protected_rows_alt
FOR EACH ROW
EXECUTE FUNCTION public.b32_synthetic_after_verifier();

CREATE TRIGGER b32_finalization_insert_guard
BEFORE INSERT
ON public.egress_private_write_finalizations
FOR EACH ROW
EXECUTE FUNCTION public.b32_finalization_insert_guard();

REVOKE ALL PRIVILEGES
ON FUNCTION public.b32_synthetic_after_verifier()
FROM PUBLIC;

REVOKE ALL PRIVILEGES
ON FUNCTION public.b32_synthetic_after_verifier()
FROM b3_2_table_owner,
     b3_2_writer,
     b3_2_migrator,
     b3_2_stage2_ordinary_fixture,
     b3_2_stage2_fixture,
     b3_2_web,
     b3_2_worker,
     b3_2_adapter,
     b3_2_verifier,
     b3_2_fake_gateway;

REVOKE ALL PRIVILEGES
ON FUNCTION public.b32_finalization_insert_guard()
FROM PUBLIC;

REVOKE ALL PRIVILEGES
ON FUNCTION public.b32_finalization_insert_guard()
FROM b3_2_table_owner,
     b3_2_writer,
     b3_2_migrator,
     b3_2_stage2_ordinary_fixture,
     b3_2_stage2_fixture,
     b3_2_web,
     b3_2_worker,
     b3_2_adapter,
     b3_2_verifier,
     b3_2_fake_gateway;
~~~

不向任何角色授予普通直接 EXECUTE。T 保留对象所有权固有的管理/授权能力；运行期仅由两张 synthetic 表的 AFTER ROW 触发器及 finalizations 的 BEFORE INSERT 触发器调用。

#### 4.11.5 读写集合、调用图与 A2/A3/A5/A6 断言

~~~text
O --EXECUTE--> W-owned ordinary_execute_fixture
  --STATIC INSERT/UPDATE/DELETE--> synthetic_protected_rows / synthetic_protected_rows_alt
      --BEFORE ROW depth=1--> T-owned INVOKER b32_synthetic_before_guard
          --SELECT proof / seal / plan / registry / consumption
          --INSERT 11 columns consumption
              --BEFORE INSERT depth=2--> T-owned INVOKER b32_consumption_insert_guard
                  --SELECT proof / seal / plan / registry / consumption
          --RETURN OLD/NEW
      --AFTER ROW depth=1--> T-owned INVOKER b32_synthetic_after_verifier
          --SELECT proof / seal / plan / registry / consumption
          --STATIC SELECT actual row from the same TG_RELID target
          --INSERT 10 columns finalization
              --BEFORE INSERT depth=2--> T-owned INVOKER b32_finalization_insert_guard
                  --SELECT proof / seal / plan / registry / consumption / finalization duplicate key
                  --RETURN NEW unchanged
          --RETURN NULL (AFTER return value ignored)
~~~

| 验收项 | 正例 | 单缺陷负例/首错 |
|---|---|---|
| A2 目录与 ACL | 两张表各恰一个非内部 AFTER ROW verifier；synthetic BEFORE guard 为最后一个非内部 BEFORE ROW 触发器；不存在会在 AFTER ROW 后改写目标行的 statement-level 触发器或相关 RULE；finalizations 恰一个 BEFORE INSERT ROW guard；finalization INSERT 唯一静态调用点为 AFTER verifier；T owner、prosecdef=false、固定 proconfig、普通直接 EXECUTE 为零 | 错 owner/SECURITY/search_path/绑定/事件/启用状态/额外 mutator/调用点或直接 EXECUTE，A2 失败 |
| A3 身份与深度 | O→W execute 后 BEFORE 深度 1、AFTER 深度 1、finalization guard 深度 2；两表三种动作各产生一条 finalization | 错 current_user/session_user/事件/关系/深度，PZ001/identity_context 或 session_not_allowed |
| A5 最终像 | INSERT/UPDATE 从真实表读回恰一行，DELETE 读回零行；摘要与 plan/consumption 一致 | 行缺失、DELETE 后仍存在、payload/version/id 被改写、真实摘要不同、缺消费/重复 finalization、NEW 普通内容字段不符（身份、绑定与版本按前置检查分类），PZ003/finalization_mismatch |
| A5 版本与封存 | proof/seal/plan 及已有 consumption 和 NEW 的适用版本一致，sealedAt 为当前事务时间 | 版本不符 PZ002/unsupported_version。seal 缺失、时间错、计数非正或与声明长度不等、摘要长度异常为 PZ002/seal_state。seal 与声明一致但实际 plan 缺项或 ordinal 断裂为 PZ003/finalization_mismatch |
| A6 全路径与回滚 | 两表 INSERT/UPDATE/DELETE 六分支均产生消费与 finalization；提交门再独立核验 | AFTER 或 finalization guard 任一失败，原 synthetic DML、consumption、finalization 同事务回滚，无残留 |

W 的读写闭集：proof 读取既有 13 列上限中的实际所读字段；seal 以 proofId 定位并读取其余 5 列；plan 读取 proofId 与其余 15 列；registry 读取 kind/version/implementation；consumption 读取 11 列；synthetic 目标表读取 id/payload/version；finalization 由 AFTER 验证器 INSERT 10 列，finalization guard 的重复检查仅读 proofId/ordinal，提交门按冻结矩阵读取全部 10 列。A2 静态扫描必须证明 INSERT INTO egress_private_write_finalizations 的唯一调用点是 b32_synthetic_after_verifier；不存在第二个函数、触发器、视图、RULE 或其他旁路写入。无表级新增权限、无额外 helper、无动态 SQL、无新协调锁。A2 还须验证两张表的非内部 AFTER ROW 触发器唯一性、同事件 ASCII 顺序及触发器启用状态；A3 必须真实经 O 登录、W 的 execute 到达深度 1→2；A5 使用独立同源探针覆盖最终像缺失/多行/错摘要/错版本/重复与错误时间；A6 覆盖两表三动作、保存点回滚及提交后授权会话独立回读。PG16.15 实调仍待授权。

### 4.12 至 4.13 历史章节定位

原编号保留供旧报告引用。对应历史记录见 [v0.17 原件](B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.17-统一整合稿.md)。

### 4.14 proof AFTER INSERT 延迟提交门

#### 4.14.1 职责、身份与严格七步顺序

public.b32_proof_commit_gate() 是 proof 表唯一的 AFTER INSERT、FOR EACH ROW、DEFERRABLE INITIALLY DEFERRED CONSTRAINT TRIGGER 函数。函数 owner=W，SECURITY DEFINER，固定 search_path=pg_catalog,pg_temp。它不是 12 个固定入口，也不是普通 helper；没有参数、没有持久化写入，只在约束触发器执行时读取当前事务最终可见状态。

函数调用上下文固定为 current_user=W；session_user 只能是 O 或 M，且按 proof.phase 精确配对；TG_NAME=b32_proof_commit_gate、TG_WHEN=AFTER、TG_LEVEL=ROW、TG_OP=INSERT、TG_RELID 指向 proofs、TG_NARGS=0、pg_trigger_depth()=1。身份错误为 PZ001/identity_context；不属于两个 fixture login allowlist 为 PZ001/session_not_allowed；phase/login、proof/backend/xid/sessionRole/writerRole/NEW 头字段绑定不符为 PZ001/proof_mismatch。

以下七步承接 v0.19 §3，步骤 6 加入 v0.20 §3 待裁定的同域条件。

1. **身份与当前 proof。** 按当前 backendPid/xid 读取唯一 proof，核 phase、sessionRole、固定 writerRole、createdAt、NEW 与真实头部字段一致；重验 proof_schema、projection、digest、row_id_encoding 四个固定实现。头部版本不支持 PZ002/unsupported_version。ORDINARY 必须 session_user=O；MANAGEMENT_C 必须 session_user=M 且 fixtureTargets 为 SQL NULL；operationId 的非 NULL 形态在步骤 2 检查，不在步骤 1 提前判定。**ORDINARY 的 operationId 空值形态不在此步**，按 v0.19 §3 的分组留到步骤 2 的 phase 分支。
2. **来源配对。** ORDINARY 分支只核 `operationId` 是否为 SQL NULL（否则 PZ001/proof_mismatch），不查询 operations。MANAGEMENT_C 先核 `operationId` 非 NULL，再按该 ID 静态读取唯一 operations 行，要求最终 status=COMMITTED、commitProofId=当前 proof.id、initiatorLoginRole=session_user。行缺失、状态/commitProofId 或 proof 来源绑定错为 PZ001/proof_mismatch；initiatorLoginRole 不等于真实登录时仍为该标签，MESSAGE 精确为 `proof_mismatch/operation_source_mismatch`。
3. **先计数 plan。** 当前 proof 的 plan 条目为零，立即 PZ004/empty_plan。此步早于 seal 检查。
4. **关闭本批 MANAGEMENT_C 非空计划路径。** 若 phase=MANAGEMENT_C 且 plan 非空，立即 PZ004/management_c_not_enabled；不得继续 ORDINARY 的 seal/集合/最终像检查。空 plan 已在步骤 3 返回 PZ004/empty_plan。
5. **ORDINARY seal 与规范摘要。** 要求唯一 seal：零条 PZ004/missing_seal，多条 PZ004/multiple_seals（**多条在本批结构下不可达**：seals 主键为 `proofId`，此分支只作防御，目录断言证明正式结构性不可达，A5 §4.20 单独验证同源防御分支）。重验 seal digestVersion 与 proof digestVersion、seal_digest_algorithm 固定实现，以及所有 plan 的 before_image/projection/digest/row_id_encoding 实现；版本错误 PZ002/unsupported_version。验证 fixtureTargets 是非空数组，元素恰有三个字符串字段，按 ordinal 与 plan 一一对应；plan ordinal 从 1 连续、planCount 与 fixtureTargets 长度一致，plan 的键/动作/NULL 形态合法。重新构造与 seal 函数完全相同的 12 项外层 JSONB 数组及 ordinal 升序 15 项 plan 条目，使用 JSONB 文本→UTF-8→SHA-256 重算 planDigest。seal.planCount、32 字节 planDigest、sealedAt=transaction_timestamp()、声明/plan/摘要任一不符均 PZ004/set_mismatch；不支持版本仍为 PZ002/unsupported_version。
6. **三集合双向相等。** 先核 plan、consumption、finalization 各自的数量、distinct ordinal、min/max 与计划范围，再做 plan↔consumption、plan↔finalization 双向 anti-join，确保键集合完全相同且无重复；随后重验版本，按下述 helper 核共同回滚条件，通过后逐 ordinal 核对 proofId、ordinal、tableId、rowId、action、operationId、旧/新摘要、projectionVersion、digestVersion 和事务时间。INSERT/UPDATE 的 finalization.actualDigest 必须等于 plan.newDigest 且 rowExists=true；DELETE 必须等于 plan.oldDigest 且 rowExists=false。缺失、重复、额外或字段不合均 PZ004/set_mismatch。
7. **真实最终像。** 对 INSERT/UPDATE 按 tableId 使用两条静态 SELECT，真实目标行必须恰一行，id、payload、version 合法且 payload 等于 plan.newPayload；重新计算 {tableId,rowId,payload} 摘要，必须同时等于 plan.newDigest 与 finalization.actualDigest。DELETE 必须静态回读恰零行，finalization 保持 rowExists=false 且 actualDigest=plan.oldDigest。真实行数量、payload、version 或摘要不合均 PZ004/final_image_mismatch；版本实现缺失仍为 PZ002/unsupported_version。**本步对 version 只做形态与下界（INSERT 必须为 1，UPDATE 必须大于 1），不构成版本代数的独立绑定**：投影 v1 是 `{tableId,rowId,payload}`，version 不进摘要，门无从重算。代数由 BEFORE ROW 守卫（真实 OLD/NEW 恰加一）与 AFTER 验证器（先拒 int8 上限再加一）核验；A5 不得把本步读作「版本已由提交门独立核验」。

proof INSERT 立即排入唯一延迟事件。门只读、无动态 SQL、无锁写入或补写。proof 当前头的非 STRICT 定位只对有 `UNIQUE("backendPid","transactionId")` 的正式关系和同源构建有效。查询错误原样传播。MANAGEMENT_C 在步骤 3/4 被拒，永远不走 ORDINARY 的同回滚域比较。

**同回滚域防御。** 第 6 步在键闭集、版本重验之后、证据常规字段及最终像比较之前，调用 T-owned `b3_2_ordinary_scope_helper(v_proof_id)`。helper 在固定 O 登录、当前 backend/xid、ORDINARY phase、NULL operationId 与 trigger depth=1 下，以 T 的对象属主权限读取每个 ordinal 的 `proof.xmin`、`consumption.xmin` 和 `finalization.xmin`，仅返回 ordinal 与三个 xid。门要求两个证据 xid 均与 proof xid 相等，否则 `PZ004/set_mismatch`。系统属性与用户列分别核账，W 对五张证据表均无表级 SELECT，也无系统列直接 ACL。W 仅通过已有的 helper EXECUTE 到达该受限读路径。固定 heap、不可变行、每条同一 synthetic DML 中真实 BEFORE/AFTER 写出成对证据，以及固定执行入口闭集，是该断言的四项前提。

成功检查所见证据由与 proof 相同的实际事务层写入，则回滚到能撤销这些证据的保存点必同时撤销 proof。另一个子事务写出的证据即使因 RELEASE 仍对原连接可见，也因 xmin 不同在本门被拒。在同一固定 DML 中，synthetic I/U/D 与成对证据共同回滚。成功后新的 prepare、seal、execute 和无计划 DML 仍由既有入口及 ACL/触发器拒绝。因此即使已成功的提前事件未重新排队，也不能留下保留 proof 却失去已验证效果的状态。该论证不以提前触发命令所在域为前提。任何未知或缺失元组照原首错拒绝。

允许同一写域完成整链后提前检查。若在仅包住 execute 的 SAVEPOINT 内写出证据，必须回滚该子事务、RELEASE 后回到写入 proof 的原域重执行；仅 RELEASE 已成功执行的子事务也不视为同域。若 proof 和整链从一开始都在同一 SAVEPOINT 域内，该域可以通过，回滚该 SAVEPOINT 会同时移走 proof。系统列取值路径见 [xmin 系统列读取](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/access/common/heaptuple.c#L739-L743) · [原始插入 xid](https://github.com/postgres/postgres/blob/REL_16_15/src/include/access/htup_details.h#L302-L312)。按 REL_16_15 的 [AfterTriggerEndSubXact](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/commands/trigger.c#L5388-L5483)，子事务中止分支截回事件列表，恢复已保存的约束状态，并按 firing ID 清除保留事件在本层或后代设置的 DONE/IN_PROGRESS 标志。该源码路径支持 §4.21.3 的预期，未验证实际门重入。共同回滚限制见 v0.20 候选 §3、§5.2、§9.4–9.5，仍待裁定。原物理连接和 §12 的事务协议保持不变。

策略及例外见 v0.20 §3。固定 proof 绑定用顶层 xid8，写入者比较用原始 xid。plan 与 seal 有序、不可变且由实际执行依赖，但不比较二者 xmin。另测父域 proof，子域 prepare/seal 后 RELEASE，原父域 execute 的正控。恢复事件和追加写入独立按 §4.21.3 场景 F 取证。

#### 4.14.2 完整 CREATE FUNCTION

以下先由迁移可信角色创建，再转移 owner 给 W。函数是 SECURITY DEFINER，因此 current_user 固定为 W；session_user 保留真实 O/M 登录身份。所有业务对象均显式 public. 限定；ORDINARY 分支不查询 operations，MANAGEMENT_C 来源查询仅存在于独立分支。

~~~sql
CREATE FUNCTION public.b32_proof_commit_gate()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
PARALLEL UNSAFE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_proof_id pg_catalog.uuid;
  v_phase pg_catalog.text;
  v_operation_id pg_catalog.uuid;
  v_backend_pid pg_catalog.int4;
  v_transaction_id pg_catalog.xid8;
  v_session_role pg_catalog.text;
  v_writer_role pg_catalog.text;
  v_created_at pg_catalog.timestamptz;
  v_proof_schema_version pg_catalog.int4;
  v_projection_version pg_catalog.int4;
  v_digest_version pg_catalog.int4;
  v_row_id_encoding_version pg_catalog.int4;
  v_fixture_targets pg_catalog.jsonb;

  v_operation_status pg_catalog.text;
  v_operation_commit_proof_id pg_catalog.uuid;
  v_operation_initiator_login_role pg_catalog.text;

  v_plan_count pg_catalog.int8;
  v_plan_distinct_count pg_catalog.int8;
  v_plan_min_ordinal pg_catalog.int8;
  v_plan_max_ordinal pg_catalog.int8;

  v_seal_count pg_catalog.int8;
  v_seal_plan_count pg_catalog.int8;
  v_seal_plan_digest pg_catalog.bytea;
  v_seal_digest_version pg_catalog.int4;
  v_seal_digest_algorithm_version pg_catalog.int4;
  v_sealed_at pg_catalog.timestamptz;

  v_consumption_count pg_catalog.int8;
  v_consumption_distinct_count pg_catalog.int8;
  v_consumption_min_ordinal pg_catalog.int8;
  v_consumption_max_ordinal pg_catalog.int8;

  v_finalization_count pg_catalog.int8;
  v_finalization_distinct_count pg_catalog.int8;
  v_finalization_min_ordinal pg_catalog.int8;
  v_finalization_max_ordinal pg_catalog.int8;

  v_plan_items pg_catalog.jsonb;
  v_seal_input pg_catalog.jsonb;
  v_computed_plan_digest pg_catalog.bytea;
  v_implementation pg_catalog.text;

  v_plan RECORD;
  v_consumption RECORD;
  v_finalization RECORD;

  v_row_uuid pg_catalog.uuid;
  v_actual_count pg_catalog.int8;
  v_actual_id pg_catalog.uuid;
  v_actual_payload pg_catalog.jsonb;
  v_actual_version pg_catalog.int8;
  v_actual_projection pg_catalog.jsonb;
  v_actual_digest pg_catalog.bytea;
BEGIN
  IF current_user IS DISTINCT FROM 'b3_2_writer'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
  END IF;

  IF session_user NOT IN (
    'b3_2_stage2_ordinary_fixture'::pg_catalog.name,
    'b3_2_stage2_fixture'::pg_catalog.name
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'session_not_allowed';
  END IF;

  IF TG_NAME IS DISTINCT FROM 'b32_proof_commit_gate'
     OR TG_WHEN IS DISTINCT FROM 'AFTER'
     OR TG_LEVEL IS DISTINCT FROM 'ROW'
     OR TG_OP IS DISTINCT FROM 'INSERT'
     OR TG_RELID IS DISTINCT FROM
        'public.egress_private_transaction_proofs'::pg_catalog.regclass::pg_catalog.oid
     OR TG_NARGS IS DISTINCT FROM 0
     OR pg_catalog.pg_trigger_depth() IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
  END IF;

  SELECT
    proof."id",
    proof."phase",
    proof."operationId",
    proof."backendPid",
    proof."transactionId",
    proof."sessionRole",
    proof."writerRole",
    proof."createdAt",
    proof."proofSchemaVersion",
    proof."projectionVersion",
    proof."digestVersion",
    proof."rowIdEncodingVersion",
    proof."fixtureTargets"
  INTO
    v_proof_id,
    v_phase,
    v_operation_id,
    v_backend_pid,
    v_transaction_id,
    v_session_role,
    v_writer_role,
    v_created_at,
    v_proof_schema_version,
    v_projection_version,
    v_digest_version,
    v_row_id_encoding_version,
    v_fixture_targets
  FROM public.egress_private_transaction_proofs AS proof
  WHERE proof."backendPid" = pg_catalog.pg_backend_pid()
    AND proof."transactionId" = pg_catalog.pg_current_xact_id();

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  IF v_phase IS NULL
     OR v_phase NOT IN ('ORDINARY', 'MANAGEMENT_C')
     OR v_backend_pid IS DISTINCT FROM pg_catalog.pg_backend_pid()
     OR v_transaction_id IS DISTINCT FROM pg_catalog.pg_current_xact_id()
     OR v_session_role IS DISTINCT FROM session_user::pg_catalog.text
     OR v_writer_role IS DISTINCT FROM 'b3_2_writer'
     OR v_created_at IS DISTINCT FROM pg_catalog.transaction_timestamp()
     OR NEW."id" IS DISTINCT FROM v_proof_id
     OR NEW."phase" IS DISTINCT FROM v_phase
     OR NEW."operationId" IS DISTINCT FROM v_operation_id
     OR NEW."backendPid" IS DISTINCT FROM v_backend_pid
     OR NEW."transactionId" IS DISTINCT FROM v_transaction_id
     OR NEW."sessionRole" IS DISTINCT FROM v_session_role
     OR NEW."writerRole" IS DISTINCT FROM v_writer_role
     OR NEW."createdAt" IS DISTINCT FROM v_created_at
     OR NEW."proofSchemaVersion" IS DISTINCT FROM v_proof_schema_version
     OR NEW."projectionVersion" IS DISTINCT FROM v_projection_version
     OR NEW."digestVersion" IS DISTINCT FROM v_digest_version
     OR NEW."rowIdEncodingVersion" IS DISTINCT FROM v_row_id_encoding_version
     OR NEW."fixtureTargets" IS DISTINCT FROM v_fixture_targets THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  IF v_phase = 'ORDINARY' THEN
    IF session_user IS DISTINCT FROM 'b3_2_stage2_ordinary_fixture'::pg_catalog.name THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
    END IF;
  ELSE
    IF session_user IS DISTINCT FROM 'b3_2_stage2_fixture'::pg_catalog.name
       OR v_fixture_targets IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
    END IF;
  END IF;

  IF v_proof_schema_version IS NULL OR v_proof_schema_version <= 0
     OR v_projection_version IS NULL OR v_projection_version <= 0
     OR v_digest_version IS NULL OR v_digest_version <= 0
     OR v_row_id_encoding_version IS NULL OR v_row_id_encoding_version <= 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation" INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'proof_schema'
    AND registry."version" = v_proof_schema_version;
  IF NOT FOUND OR v_implementation IS DISTINCT FROM 'b3-2-proof-schema-v1' THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation" INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'projection'
    AND registry."version" = v_projection_version;
  IF NOT FOUND OR v_implementation IS DISTINCT FROM 'b3-2-row-projection-v1' THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation" INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'digest'
    AND registry."version" = v_digest_version;
  IF NOT FOUND OR v_implementation IS DISTINCT FROM 'pg-core-sha256+utf8-text-v1' THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation" INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'row_id_encoding'
    AND registry."version" = v_row_id_encoding_version;
  IF NOT FOUND OR v_implementation IS DISTINCT FROM 'v1:uuid:canonical-lowercase' THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  IF v_phase = 'ORDINARY' THEN
    IF v_operation_id IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
    END IF;
  ELSE
    IF v_operation_id IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
    END IF;

    SELECT
      operation."status",
      operation."commitProofId",
      operation."initiatorLoginRole"
    INTO
      v_operation_status,
      v_operation_commit_proof_id,
      v_operation_initiator_login_role
    FROM public.egress_management_operations AS operation
    WHERE operation."id" = v_operation_id;

    IF NOT FOUND
       OR v_operation_status IS DISTINCT FROM 'COMMITTED'
       OR v_operation_commit_proof_id IS DISTINCT FROM v_proof_id THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
    END IF;

    IF v_operation_initiator_login_role IS DISTINCT FROM session_user::pg_catalog.text THEN
      RAISE EXCEPTION USING
        ERRCODE = 'PZ001',
        MESSAGE = 'proof_mismatch/operation_source_mismatch';
    END IF;
  END IF;

  SELECT
    pg_catalog.count(*),
    pg_catalog.count(DISTINCT plan."ordinal"),
    pg_catalog.min(plan."ordinal"),
    pg_catalog.max(plan."ordinal")
  INTO
    v_plan_count,
    v_plan_distinct_count,
    v_plan_min_ordinal,
    v_plan_max_ordinal
  FROM public.egress_private_write_set_items AS plan
  WHERE plan."proofId" = v_proof_id;

  IF v_plan_count = 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'empty_plan';
  END IF;

  IF v_phase = 'MANAGEMENT_C' THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'management_c_not_enabled';
  END IF;

  SELECT pg_catalog.count(*)
  INTO v_seal_count
  FROM public.egress_private_write_set_seals AS seal
  WHERE seal."proofId" = v_proof_id;

  IF v_seal_count = 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'missing_seal';
  END IF;

  IF v_seal_count > 1 THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'multiple_seals';
  END IF;

  SELECT
    seal."planCount",
    seal."planDigest",
    seal."digestVersion",
    seal."sealDigestAlgorithmVersion",
    seal."sealedAt"
  INTO
    v_seal_plan_count,
    v_seal_plan_digest,
    v_seal_digest_version,
    v_seal_digest_algorithm_version,
    v_sealed_at
  FROM public.egress_private_write_set_seals AS seal
  WHERE seal."proofId" = v_proof_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'missing_seal';
  END IF;

  IF v_seal_digest_version IS DISTINCT FROM v_digest_version
     OR v_seal_digest_algorithm_version IS NULL
     OR v_seal_digest_algorithm_version <= 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  SELECT registry."implementation" INTO v_implementation
  FROM public.b3_2_version_registry AS registry
  WHERE registry."kind" = 'seal_digest_algorithm'
    AND registry."version" = v_seal_digest_algorithm_version;
  IF NOT FOUND OR v_implementation IS DISTINCT FROM 'pg-core-sha256+utf8-text-v1' THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.egress_private_write_set_items AS plan
    WHERE plan."proofId" = v_proof_id
      AND (
        plan."beforeImageVersion" IS NULL
        OR plan."beforeImageVersion" <= 0
        OR plan."projectionVersion" IS DISTINCT FROM v_projection_version
        OR plan."digestVersion" IS DISTINCT FROM v_digest_version
        OR plan."rowIdEncodingVersion" IS DISTINCT FROM v_row_id_encoding_version
        OR NOT EXISTS (
          SELECT 1
          FROM public.b3_2_version_registry AS registry
          WHERE registry."kind" = 'before_image'
            AND registry."version" = plan."beforeImageVersion"
            AND registry."implementation" = 'b3-2-before-image-v1'
        )
        OR NOT EXISTS (
          SELECT 1
          FROM public.b3_2_version_registry AS registry
          WHERE registry."kind" = 'projection'
            AND registry."version" = plan."projectionVersion"
            AND registry."implementation" = 'b3-2-row-projection-v1'
        )
        OR NOT EXISTS (
          SELECT 1
          FROM public.b3_2_version_registry AS registry
          WHERE registry."kind" = 'digest'
            AND registry."version" = plan."digestVersion"
            AND registry."implementation" = 'pg-core-sha256+utf8-text-v1'
        )
        OR NOT EXISTS (
          SELECT 1
          FROM public.b3_2_version_registry AS registry
          WHERE registry."kind" = 'row_id_encoding'
            AND registry."version" = plan."rowIdEncodingVersion"
            AND registry."implementation" = 'v1:uuid:canonical-lowercase'
        )
      )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  IF pg_catalog.jsonb_typeof(v_fixture_targets) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'set_mismatch';
  END IF;

  IF pg_catalog.jsonb_array_length(v_fixture_targets) = 0
     OR pg_catalog.jsonb_array_length(v_fixture_targets)::pg_catalog.int8
        IS DISTINCT FROM v_plan_count
     OR v_plan_distinct_count IS DISTINCT FROM v_plan_count
     OR v_plan_min_ordinal IS DISTINCT FROM 1::pg_catalog.int8
     OR v_plan_max_ordinal IS DISTINCT FROM v_plan_count THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'set_mismatch';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_array_elements(v_fixture_targets)
      WITH ORDINALITY AS declared(value, ordinal)
    WHERE CASE
      WHEN pg_catalog.jsonb_typeof(declared.value) = 'object' THEN
        (SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(declared.value)) <> 3
        OR pg_catalog.jsonb_typeof(declared.value -> 'tableId') IS DISTINCT FROM 'string'
        OR pg_catalog.jsonb_typeof(declared.value -> 'rowId') IS DISTINCT FROM 'string'
        OR pg_catalog.jsonb_typeof(declared.value -> 'action') IS DISTINCT FROM 'string'
      ELSE TRUE
    END
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'set_mismatch';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.egress_private_write_set_items AS plan
    WHERE plan."proofId" = v_proof_id
      AND (
        plan."operationId" IS NOT NULL
        OR plan."tableId" IS NULL
        OR plan."tableId" NOT IN (
          'synthetic_protected_rows',
          'synthetic_protected_rows_alt'
        )
        OR plan."action" IS NULL
        OR plan."action" NOT IN ('INSERT', 'UPDATE', 'DELETE')
        OR plan."rowId" IS NULL
        OR (plan."rowId" COLLATE pg_catalog."C") !~ ('^v1:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' COLLATE pg_catalog."C")
        OR CASE
          WHEN (plan."rowId" COLLATE pg_catalog."C") ~ ('^v1:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' COLLATE pg_catalog."C")
            THEN ('v1:uuid:' || pg_catalog.substr(plan."rowId", 9)::pg_catalog.uuid::pg_catalog.text)
                 IS DISTINCT FROM plan."rowId"
          ELSE TRUE
        END
        OR NOT EXISTS (
          SELECT 1
          FROM pg_catalog.jsonb_array_elements(v_fixture_targets)
            WITH ORDINALITY AS declared(value, ordinal)
          WHERE declared.ordinal = plan."ordinal"
            AND declared.value ->> 'tableId' = plan."tableId"
            AND declared.value ->> 'rowId' = plan."rowId"
            AND declared.value ->> 'action' = plan."action"
        )
        OR CASE
          WHEN plan."action" = 'INSERT' THEN
            plan."oldRowExisted" IS DISTINCT FROM FALSE
            OR plan."oldKey" IS NOT NULL
            OR plan."oldDigest" IS NOT NULL
            OR plan."newKey" IS DISTINCT FROM plan."rowId"
            OR plan."newDigest" IS NULL
            OR pg_catalog.octet_length(plan."newDigest") IS DISTINCT FROM 32
            OR pg_catalog.jsonb_typeof(plan."newPayload") IS DISTINCT FROM 'object'
          WHEN plan."action" = 'UPDATE' THEN
            plan."oldRowExisted" IS DISTINCT FROM TRUE
            OR plan."oldKey" IS DISTINCT FROM plan."rowId"
            OR plan."oldDigest" IS NULL
            OR pg_catalog.octet_length(plan."oldDigest") IS DISTINCT FROM 32
            OR plan."newKey" IS DISTINCT FROM plan."rowId"
            OR plan."newDigest" IS NULL
            OR pg_catalog.octet_length(plan."newDigest") IS DISTINCT FROM 32
            OR plan."oldDigest" IS NOT DISTINCT FROM plan."newDigest"
            OR pg_catalog.jsonb_typeof(plan."newPayload") IS DISTINCT FROM 'object'
          WHEN plan."action" = 'DELETE' THEN
            plan."oldRowExisted" IS DISTINCT FROM TRUE
            OR plan."oldKey" IS DISTINCT FROM plan."rowId"
            OR plan."oldDigest" IS NULL
            OR pg_catalog.octet_length(plan."oldDigest") IS DISTINCT FROM 32
            OR plan."newKey" IS NOT NULL
            OR plan."newDigest" IS NOT NULL
            OR plan."newPayload" IS NOT NULL
          ELSE TRUE
        END
      )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'set_mismatch';
  END IF;

  IF v_seal_plan_count IS DISTINCT FROM v_plan_count
     OR v_seal_plan_count <= 0
     OR v_seal_plan_digest IS NULL
     OR pg_catalog.octet_length(v_seal_plan_digest) IS DISTINCT FROM 32
     OR v_sealed_at IS DISTINCT FROM pg_catalog.transaction_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'set_mismatch';
  END IF;

  SELECT pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_array(
      plan."ordinal",
      plan."tableId",
      plan."action",
      plan."rowId",
      plan."operationId"::pg_catalog.text,
      plan."oldRowExisted",
      plan."beforeImageVersion",
      plan."oldKey",
      CASE
        WHEN plan."oldDigest" IS NULL THEN NULL
        ELSE pg_catalog.encode(plan."oldDigest", 'hex')
      END,
      plan."newKey",
      CASE
        WHEN plan."newDigest" IS NULL THEN NULL
        ELSE pg_catalog.encode(plan."newDigest", 'hex')
      END,
      plan."projectionVersion",
      plan."digestVersion",
      plan."rowIdEncodingVersion",
      plan."newPayload"
    )
    ORDER BY plan."ordinal"
  )
  INTO v_plan_items
  FROM public.egress_private_write_set_items AS plan
  WHERE plan."proofId" = v_proof_id;

  v_seal_input := pg_catalog.jsonb_build_array(
    v_proof_id::pg_catalog.text,
    v_phase,
    v_operation_id::pg_catalog.text,
    v_backend_pid,
    v_transaction_id::pg_catalog.text,
    v_session_role,
    v_writer_role,
    v_proof_schema_version,
    v_row_id_encoding_version,
    v_seal_digest_algorithm_version,
    v_plan_count,
    v_plan_items
  );

  v_computed_plan_digest := pg_catalog.sha256(
    pg_catalog.convert_to(v_seal_input::pg_catalog.text, 'UTF8'::pg_catalog.name)
  );

  IF v_seal_plan_digest IS DISTINCT FROM v_computed_plan_digest THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'set_mismatch';
  END IF;

  SELECT
    pg_catalog.count(*),
    pg_catalog.count(DISTINCT consumption."ordinal"),
    pg_catalog.min(consumption."ordinal"),
    pg_catalog.max(consumption."ordinal")
  INTO
    v_consumption_count,
    v_consumption_distinct_count,
    v_consumption_min_ordinal,
    v_consumption_max_ordinal
  FROM public.egress_private_write_consumptions AS consumption
  WHERE consumption."proofId" = v_proof_id;

  SELECT
    pg_catalog.count(*),
    pg_catalog.count(DISTINCT finalization."ordinal"),
    pg_catalog.min(finalization."ordinal"),
    pg_catalog.max(finalization."ordinal")
  INTO
    v_finalization_count,
    v_finalization_distinct_count,
    v_finalization_min_ordinal,
    v_finalization_max_ordinal
  FROM public.egress_private_write_finalizations AS finalization
  WHERE finalization."proofId" = v_proof_id;

  IF v_consumption_count IS DISTINCT FROM v_plan_count
     OR v_consumption_distinct_count IS DISTINCT FROM v_consumption_count
     OR v_consumption_min_ordinal IS DISTINCT FROM 1::pg_catalog.int8
     OR v_consumption_max_ordinal IS DISTINCT FROM v_plan_count
     OR v_finalization_count IS DISTINCT FROM v_plan_count
     OR v_finalization_distinct_count IS DISTINCT FROM v_finalization_count
     OR v_finalization_min_ordinal IS DISTINCT FROM 1::pg_catalog.int8
     OR v_finalization_max_ordinal IS DISTINCT FROM v_plan_count THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'set_mismatch';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.egress_private_write_set_items AS plan
    LEFT JOIN public.egress_private_write_consumptions AS consumption
      ON consumption."proofId" = plan."proofId"
     AND consumption."ordinal" = plan."ordinal"
    WHERE plan."proofId" = v_proof_id
      AND consumption."proofId" IS NULL
  ) OR EXISTS (
    SELECT 1
    FROM public.egress_private_write_consumptions AS consumption
    LEFT JOIN public.egress_private_write_set_items AS plan
      ON plan."proofId" = consumption."proofId"
     AND plan."ordinal" = consumption."ordinal"
    WHERE consumption."proofId" = v_proof_id
      AND plan."proofId" IS NULL
  ) OR EXISTS (
    SELECT 1
    FROM public.egress_private_write_set_items AS plan
    LEFT JOIN public.egress_private_write_finalizations AS finalization
      ON finalization."proofId" = plan."proofId"
     AND finalization."ordinal" = plan."ordinal"
    WHERE plan."proofId" = v_proof_id
      AND finalization."proofId" IS NULL
  ) OR EXISTS (
    SELECT 1
    FROM public.egress_private_write_finalizations AS finalization
    LEFT JOIN public.egress_private_write_set_items AS plan
      ON plan."proofId" = finalization."proofId"
     AND plan."ordinal" = finalization."ordinal"
    WHERE finalization."proofId" = v_proof_id
      AND plan."proofId" IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'set_mismatch';
  END IF;

  -- Key equality and uniqueness have already been established for all three sets.
  -- Check every evidence version before comparing any evidence digests.
  IF EXISTS (
    SELECT 1
    FROM public.egress_private_write_set_items AS plan
    JOIN public.egress_private_write_consumptions AS consumption
      ON consumption."proofId" = plan."proofId"
     AND consumption."ordinal" = plan."ordinal"
    JOIN public.egress_private_write_finalizations AS finalization
      ON finalization."proofId" = plan."proofId"
     AND finalization."ordinal" = plan."ordinal"
    WHERE plan."proofId" = v_proof_id
      AND (
        consumption."projectionVersion" IS DISTINCT FROM plan."projectionVersion"
        OR consumption."digestVersion" IS DISTINCT FROM plan."digestVersion"
        OR finalization."projectionVersion" IS DISTINCT FROM plan."projectionVersion"
        OR finalization."digestVersion" IS DISTINCT FROM plan."digestVersion"
      )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'unsupported_version';
  END IF;

  -- Successful validation requires evidence in the same rollback scope as its proof.
  IF EXISTS (
    SELECT 1
    FROM public.b3_2_ordinary_scope_helper(v_proof_id) AS scope
    WHERE scope.consumption_xmin IS DISTINCT FROM scope.proof_xmin
       OR scope.finalization_xmin IS DISTINCT FROM scope.proof_xmin
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'set_mismatch';
  END IF;

  FOR v_plan IN
    SELECT
      plan."ordinal",
      plan."tableId",
      plan."action",
      plan."rowId",
      plan."operationId",
      plan."oldRowExisted",
      plan."oldKey",
      plan."oldDigest",
      plan."newKey",
      plan."newDigest",
      plan."newPayload"
    FROM public.egress_private_write_set_items AS plan
    WHERE plan."proofId" = v_proof_id
    ORDER BY plan."ordinal"
  LOOP
    SELECT
      consumption."proofId",
      consumption."ordinal",
      consumption."tableId",
      consumption."rowId",
      consumption."action",
      consumption."operationId",
      consumption."oldDigest",
      consumption."newDigest",
      consumption."consumedAt"
    INTO v_consumption
    FROM public.egress_private_write_consumptions AS consumption
    WHERE consumption."proofId" = v_proof_id
      AND consumption."ordinal" = v_plan."ordinal";

    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'set_mismatch';
    END IF;

    SELECT
      finalization."proofId",
      finalization."ordinal",
      finalization."tableId",
      finalization."rowId",
      finalization."action",
      finalization."actualDigest",
      finalization."rowExists",
      finalization."finalizedAt"
    INTO v_finalization
    FROM public.egress_private_write_finalizations AS finalization
    WHERE finalization."proofId" = v_proof_id
      AND finalization."ordinal" = v_plan."ordinal";

    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'set_mismatch';
    END IF;

    IF v_consumption."proofId" IS DISTINCT FROM v_proof_id
       OR v_consumption."ordinal" IS DISTINCT FROM v_plan."ordinal"
       OR v_consumption."tableId" IS DISTINCT FROM v_plan."tableId"
       OR v_consumption."rowId" IS DISTINCT FROM v_plan."rowId"
       OR v_consumption."action" IS DISTINCT FROM v_plan."action"
       OR v_consumption."operationId" IS DISTINCT FROM v_plan."operationId"
       OR v_consumption."oldDigest" IS DISTINCT FROM v_plan."oldDigest"
       OR v_consumption."newDigest" IS DISTINCT FROM v_plan."newDigest"
       OR v_consumption."consumedAt" IS DISTINCT FROM pg_catalog.transaction_timestamp()
       OR v_finalization."proofId" IS DISTINCT FROM v_proof_id
       OR v_finalization."ordinal" IS DISTINCT FROM v_plan."ordinal"
       OR v_finalization."tableId" IS DISTINCT FROM v_plan."tableId"
       OR v_finalization."rowId" IS DISTINCT FROM v_plan."rowId"
       OR v_finalization."action" IS DISTINCT FROM v_plan."action"
       OR v_finalization."finalizedAt" IS DISTINCT FROM pg_catalog.transaction_timestamp() THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'set_mismatch';
    END IF;

    IF v_plan."action" IN ('INSERT', 'UPDATE') THEN
      IF v_finalization."rowExists" IS DISTINCT FROM TRUE
         OR v_finalization."actualDigest" IS DISTINCT FROM v_plan."newDigest" THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'set_mismatch';
      END IF;
    ELSE
      IF v_finalization."rowExists" IS DISTINCT FROM FALSE
         OR v_finalization."actualDigest" IS DISTINCT FROM v_plan."oldDigest" THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'set_mismatch';
      END IF;
    END IF;
  END LOOP;

  FOR v_plan IN
    SELECT
      plan."ordinal",
      plan."tableId",
      plan."action",
      plan."rowId",
      plan."oldDigest",
      plan."newDigest",
      plan."newPayload"
    FROM public.egress_private_write_set_items AS plan
    WHERE plan."proofId" = v_proof_id
    ORDER BY plan."ordinal"
  LOOP
    v_row_uuid := pg_catalog.substr(v_plan."rowId", 9)::pg_catalog.uuid;

    SELECT
      finalization."actualDigest",
      finalization."rowExists"
    INTO
      v_finalization
    FROM public.egress_private_write_finalizations AS finalization
    WHERE finalization."proofId" = v_proof_id
      AND finalization."ordinal" = v_plan."ordinal";

    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'set_mismatch';
    END IF;

    IF v_plan."action" IN ('INSERT', 'UPDATE') THEN
      IF v_plan."tableId" = 'synthetic_protected_rows' THEN
        SELECT pg_catalog.count(*)
        INTO v_actual_count
        FROM public.b32_synthetic_protected_rows AS target
        WHERE target."id" = v_row_uuid;
      ELSE
        SELECT pg_catalog.count(*)
        INTO v_actual_count
        FROM public.b32_synthetic_protected_rows_alt AS target
        WHERE target."id" = v_row_uuid;
      END IF;

      IF v_actual_count IS DISTINCT FROM 1::pg_catalog.int8 THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'final_image_mismatch';
      END IF;

      IF v_plan."tableId" = 'synthetic_protected_rows' THEN
        SELECT target."id", target."payload", target."version"
        INTO v_actual_id, v_actual_payload, v_actual_version
        FROM public.b32_synthetic_protected_rows AS target
        WHERE target."id" = v_row_uuid;
      ELSE
        SELECT target."id", target."payload", target."version"
        INTO v_actual_id, v_actual_payload, v_actual_version
        FROM public.b32_synthetic_protected_rows_alt AS target
        WHERE target."id" = v_row_uuid;
      END IF;

      IF NOT FOUND
         OR v_actual_id IS DISTINCT FROM v_row_uuid
         OR pg_catalog.jsonb_typeof(v_actual_payload) IS DISTINCT FROM 'object'
         OR v_actual_payload IS DISTINCT FROM v_plan."newPayload"
         OR v_actual_version IS NULL
         OR v_actual_version <= 0
         OR (v_plan."action" = 'INSERT' AND v_actual_version IS DISTINCT FROM 1::pg_catalog.int8)
         OR (v_plan."action" = 'UPDATE' AND v_actual_version <= 1) THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'final_image_mismatch';
      END IF;

      v_actual_projection := pg_catalog.jsonb_build_object(
        'tableId', v_plan."tableId",
        'rowId', v_plan."rowId",
        'payload', v_actual_payload
      );
      v_actual_digest := pg_catalog.sha256(
        pg_catalog.convert_to(v_actual_projection::pg_catalog.text, 'UTF8'::pg_catalog.name)
      );

      IF v_actual_digest IS DISTINCT FROM v_plan."newDigest"
         OR v_actual_digest IS DISTINCT FROM v_finalization."actualDigest"
         OR v_finalization."rowExists" IS DISTINCT FROM TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'final_image_mismatch';
      END IF;

    ELSE
      IF v_plan."tableId" = 'synthetic_protected_rows' THEN
        SELECT pg_catalog.count(*)
        INTO v_actual_count
        FROM public.b32_synthetic_protected_rows AS target
        WHERE target."id" = v_row_uuid;
      ELSE
        SELECT pg_catalog.count(*)
        INTO v_actual_count
        FROM public.b32_synthetic_protected_rows_alt AS target
        WHERE target."id" = v_row_uuid;
      END IF;

      IF v_actual_count IS DISTINCT FROM 0::pg_catalog.int8
         OR v_finalization."rowExists" IS DISTINCT FROM FALSE
         OR v_finalization."actualDigest" IS DISTINCT FROM v_plan."oldDigest" THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'final_image_mismatch';
      END IF;
    END IF;
  END LOOP;

  RETURN NULL;
END;
$function$;
~~~

#### 4.14.3 唯一非内部约束提交门绑定、临时 EXECUTE 与最终 ACL

函数由 T 创建；角色图为 L→T→W，T→W 是直接成员边，由 T 作为当前 owner 执行 owner 转移。随后由 W 在同一迁移事务内临时授予 T 绑定所需 EXECUTE；T 创建唯一非内部约束提交门后，再由 W 立即撤销 T 和全部登录角色的普通直接 EXECUTE。不得在临时授权之间提交事务。

~~~sql
ALTER FUNCTION public.b32_proof_commit_gate()
OWNER TO b3_2_writer;

SET LOCAL ROLE b3_2_writer;
GRANT EXECUTE
ON FUNCTION public.b32_proof_commit_gate()
TO b3_2_table_owner;
RESET ROLE;

SET LOCAL ROLE b3_2_table_owner;
CREATE CONSTRAINT TRIGGER b32_proof_commit_gate
AFTER INSERT
ON public.egress_private_transaction_proofs
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION public.b32_proof_commit_gate();
RESET ROLE;

SET LOCAL ROLE b3_2_writer;
REVOKE ALL PRIVILEGES
ON FUNCTION public.b32_proof_commit_gate()
FROM PUBLIC,
     b3_2_table_owner,
     b3_2_migrator,
     b3_2_writer,
     b3_2_stage2_ordinary_fixture,
     b3_2_stage2_fixture,
     b3_2_web,
     b3_2_worker,
     b3_2_adapter,
     b3_2_verifier,
     b3_2_fake_gateway;
RESET ROLE;
SET LOCAL ROLE b3_2_table_owner;
~~~

W 作为函数 owner 保留对象所有权固有的管理/授权能力；W 是 NOLOGIN。T 的临时 EXECUTE 仅用于 CREATE CONSTRAINT TRIGGER，必须在同一迁移事务内撤销。运行期不向任何登录角色、PUBLIC 或 T 授普通直接 EXECUTE；函数只靠 proof 表绑定的约束触发器执行。A2 同时核函数 owner=W、prosecdef=true、固定 proconfig、函数体摘要、最终 proacl/有效权限。验证缺临授的负例时，先排除 PUBLIC 等其他有效 EXECUTE 来源，不能仅凭去掉一条 GRANT 推断 T 将无权绑定。

A2 分开核对业务门和内部 RI 触发器，按 [PG16 pg_trigger](https://www.postgresql.org/docs/16/catalog-pg-trigger.html) 与 pg_constraint 双向查验：

1. 对 proof 的全部非内部绑定核对闭集，再确定恰一个非内部 AFTER INSERT ROW 业务门。不得先按期望名称或函数过滤而漏报额外门。要求 tgrelid 为 proof、tgisinternal=false、tgname=b32_proof_commit_gate、tgfoid 指向本函数、tgtype=5（ROW 加 INSERT，AFTER）、tgnargs=0、tgqual IS NULL、tgenabled='O'、tgconstraint 非零、tgdeferrable 和 tginitdeferred 均为 true。关联约束的 conrelid 为 proof，contype='t'，condeferrable 和 condeferred 均为 true。
2. 按外键 OID 单列内部 RI 绑定。精确 SQL §5.2 的 b32_proof_operation_fkey 产生内部 AFTER INSERT ROW 检查，关联 contype='f'，立即检查。它与业务门共存。按表、事件、时机和层级核名称顺序，并区分排队与实际执行时点。拒绝缺失、多余或属性漂移的内部绑定。

#### 4.14.3.1 A2 全表触发器闭集与 FK RI 双向目录断言

A2 必须先枚举目标关系的全部触发器，再分类；禁止先按预期 tgname、tgfoid 或 tgisinternal 过滤后只验证剩余项。对 pg_trigger 与 pg_constraint 双向核对：非内部绑定以精确集合闭集判定；内部 RI 绑定由 FK 约束 OID、引用方向、事件和 RI 函数推导。不得硬编码 OID，也不得只核某一个 FK 的 INSERT 触发器。

**历史快照：v0.14 当时已写出的非内部绑定。R2 现行闭集见 §4.18、§4.19，A5/A6 的现行取证见 §4.20、§4.21。**

| 关系 | 当时应有非内部绑定 | 事件/层级 | 当时数量 |
|---|---|---|---:|
| egress_private_transaction_proofs | immutable_evidence → b32_reject_mutation | BEFORE UPDATE OR DELETE OR TRUNCATE / STATEMENT（tgtype=58） | 1 |
| 同上 | b32_proof_insert_guard | BEFORE INSERT / ROW（tgtype=7） | 1 |
| 同上 | b32_proof_commit_gate | AFTER INSERT / ROW、DEFERRABLE INITIALLY DEFERRED constraint trigger（tgtype=5） | 1 |
| egress_private_write_set_items | b32_plan_insert_guard | BEFORE INSERT / ROW（tgtype=7） | 1 |
| egress_private_write_set_seals | b32_seal_insert_guard | BEFORE INSERT / ROW（tgtype=7） | 1 |
| egress_private_write_consumptions | b32_consumption_insert_guard | BEFORE INSERT / ROW（tgtype=7） | 1 |
| egress_private_write_finalizations | b32_finalization_insert_guard | BEFORE INSERT / ROW（tgtype=7） | 1 |
| b32_synthetic_protected_rows | b32_synthetic_before_guard + b32_synthetic_after_verifier | BEFORE/AFTER INSERT OR UPDATE OR DELETE / ROW（分别 tgtype=31/29） | 2 |
| b32_synthetic_protected_rows_alt | 同上两个固定触发器 | BEFORE/AFTER INSERT OR UPDATE OR DELETE / ROW（分别 tgtype=31/29） | 2 |
| egress_management_operations | foundation_history + foundation_no_truncate（第一批既有） | BEFORE UPDATE OR DELETE / ROW（tgtype=27）；BEFORE TRUNCATE / STATEMENT（tgtype=34） | 2 |
| egress_management_scopes | foundation_history + foundation_no_truncate（第一批既有） | BEFORE UPDATE OR DELETE / ROW（tgtype=27）；BEFORE TRUNCATE / STATEMENT（tgtype=34） | 2 |
| egress_management_epochs | foundation_history + foundation_no_truncate（第一批既有） | BEFORE UPDATE OR DELETE / ROW（tgtype=27）；BEFORE TRUNCATE / STATEMENT（tgtype=34） | 2 |
| egress_management_audit | immutable_evidence → b32_reject_mutation（第一批既有） | BEFORE UPDATE OR DELETE OR TRUNCATE / STATEMENT（tgtype=58） | 1 |
| egress_management_evidence | immutable_evidence → b32_reject_mutation（第一批既有） | BEFORE UPDATE OR DELETE OR TRUNCATE / STATEMENT（tgtype=58） | 1 |
| egress_fixed_gate | immutable_evidence → b32_reject_mutation（第一批既有，ordinary scope helper 的 NULL 模式 读取） | BEFORE UPDATE OR DELETE OR TRUNCATE / STATEMENT（tgtype=58） | 1 |
| b3_2_version_registry | 当前无非内部绑定 | — | 0 |

proof 的三个非内部触发器必须与既有 immutable_evidence 一并闭集核验；不能把 proof 的三个绑定误记为「仅两个新绑定」。operations 的 foundation_history/foundation_no_truncate、scopes/epochs 的两项历史守卫、audit/evidence/fixed_gate 的 immutable_evidence 均是第一批既有基线，必须保留并纳入闭集，不得误记为本批新绑定。四张新增证据表当前各只有一个 row-level INSERT guard；这只是当前已写 SQL 的部分闭集，不是合同最终闭集。

**十条 FK 及两侧 RI 触发器的精确预期（含第一批既有 operations 引用边）：**

| FK 约束 | referencing 关系 | referenced 关系 | referencing 侧预期 | referenced 侧预期 |
|---|---|---|---|---|
| b32_proof_operation_fkey | proof | operations | AFTER INSERT ROW / RI_FKey_check_ins（tgtype=5）；AFTER UPDATE ROW / RI_FKey_check_upd（tgtype=17） | AFTER DELETE ROW / RI_FKey_restrict_del（tgtype=9）；AFTER UPDATE ROW / RI_FKey_restrict_upd（tgtype=17） |
| b32_operations_commit_proof_fkey | operations | proof | 同上 INSERT/UPDATE 两个 check 触发器 | 同上 DELETE/UPDATE 两个 restrict 触发器 |
| b32_plan_proof_fkey | plan | proof | 同上 INSERT/UPDATE 两个 check 触发器 | 同上 DELETE/UPDATE 两个 restrict 触发器 |
| b32_seal_proof_fkey | seal | proof | 同上 INSERT/UPDATE 两个 check 触发器 | 同上 DELETE/UPDATE 两个 restrict 触发器 |
| b32_consumption_plan_fkey | consumption | plan | 同上 INSERT/UPDATE 两个 check 触发器 | 同上 DELETE/UPDATE 两个 restrict 触发器 |
| b32_finalization_plan_fkey | finalization | plan | 同上 INSERT/UPDATE 两个 check 触发器 | 同上 DELETE/UPDATE 两个 restrict 触发器 |
| egress_management_scopes_operationId_fkey | scopes | operations | AFTER INSERT ROW / RI_FKey_check_ins（tgtype=5）；AFTER UPDATE ROW / RI_FKey_check_upd（tgtype=17） | AFTER DELETE ROW / RI_FKey_restrict_del（tgtype=9）；AFTER UPDATE ROW / RI_FKey_restrict_upd（tgtype=17） |
| egress_management_epochs_operationId_fkey | epochs | operations | 同上 INSERT/UPDATE 两个 check 触发器 | 同上 DELETE/UPDATE 两个 restrict 触发器 |
| egress_management_audit_operationId_fkey | audit | operations | 同上 INSERT/UPDATE 两个 check 触发器 | 同上 DELETE/UPDATE 两个 restrict 触发器 |
| egress_management_evidence_operationId_fkey | evidence | operations | 同上 INSERT/UPDATE 两个 check 触发器 | 同上 DELETE/UPDATE 两个 restrict 触发器 |

本节十条 FK（六条新增、四条历史引用）只覆盖 40 个内部 RI 绑定，另七条历史 FK 的 28 个绑定见 §4.19。全量 17 FK / 68 RI，与 24 个历史加 16 个新增的 40 个非内部触发器分开核对。以下只统计该子集；按触发器所在关系计数：proof 8、plan 6、seal 2、consumption 2、finalization 2、operations 12；另有 scopes/epochs/audit/evidence 四条第一批 operations 引用 FK 在 referencing 侧各 2 个。operations 的 12 个包含 proof→operations 的 referenced-side 2 个、operations→proof 的 referencing-side 2 个，以及 scopes/epochs/audit/evidence 四条第一批 FK 在 operations 侧的 referenced-side 各 2 个。对每条 FK，按 pg_constraint.oid 关联 pg_trigger.tgconstraint，必须在 conrelid 与 confrelid 两侧各恰有两个内部触发器；引用侧只允许 tgtype 5/17 与 RI_FKey_check_ins/RI_FKey_check_upd，被引用侧只允许 tgtype 9/17 与 RI_FKey_restrict_del/RI_FKey_restrict_upd。第一批 scopes/epochs/audit/evidence 四条 FK 也必须在两侧核验，不得只把 operations 侧计数纳入而漏掉引用表上的 check 触发器。所有 RI 绑定必须 tgisinternal=true、tgenabled='O'、tgdeferrable=false、tginitdeferred=false、tgqual IS NULL，且 tgconstraint 精确指向该 FK；原始 tgnargs/tgargs/tgattr/tgparentid 必须进入目录快照，不可因名称自动生成而省略。FK 本身必须核 contype='f'、RESTRICT/RESTRICT、MATCH SIMPLE、NOT DEFERRABLE、validated，按子集逐键对齐，额外 FK 按 §4.19 全集判定。

**proof 关系总闭集：** 三个非内部绑定 + 八个内部 RI 绑定。proof 的 RI 不能只核 b32_proof_operation_fkey 的 INSERT；还必须包括该 FK 的 UPDATE，以及 operations→proof、plan→proof、seal→proof 三条反向引用 FK 在 proof 侧的 UPDATE/DELETE 检查。

**四张证据表总闭集：** 当前已写出的非内部 row-level guard 各 1 个；内部 RI 分别为 plan 6、seal 2、consumption 2、finalization 2。第一批 operations 引用边的 referencing 侧触发器需与第一批完整 manifest 对照；management_epochs→account_epochs、evidence_verifications→management_evidence 等其他既有 FK 不属于本节十条 FK 计数，但仍须按第一批 A2 基线完整核验，不得因本节聚焦 operations 而省略。A2 先枚举该表所有非内部触发器，再核唯一预期 guard 和任何额外触发器；内部 RI 按上述约束 OID 独立核验。synthetic 两表各恰两个非内部 ROW 触发器，且 BEFORE/AFTER 事件与层级精确匹配。

**v0.14 历史记录（当时尚缺的绑定，已由 W2 §4.18 补入候选；现行验收见 §4.19）：** v0.19 §5.1 还要求四张新增证据表各自的 statement-level UPDATE/DELETE/TRUNCATE 不可变守卫（proof 已有 immutable_evidence）、version registry 运行期不可变守卫，以及 operations BEFORE INSERT/BEFORE UPDATE 守卫。它们不在本版 13 个函数体/10 处绑定内，当前 A2 必须单独标记为 missing_required_binding，不得把「当前 SQL 中无额外触发器」误写成最终目录闭集通过。此处只补齐验收规格，不新增函数、绑定或权限。

#### 4.14.4 读写集合、调用图与 A2/A3/A5/A6 断言

~~~text
O/M --EXECUTE--> corresponding proof-head fixture [owner W, SECURITY DEFINER]
  --ORDINARY only, W/O, depth 0--> public.b3_2_ordinary_scope_helper(NULL::uuid) [T DEFINER] --> public.egress_fixed_gate(1) FOR UPDATE
  --ORDINARY only--> normalized synthetic targets (INSERT absence, UPDATE/DELETE row locks)
  --INSERT--> public.egress_private_transaction_proofs
      --BEFORE INSERT--> T-owned INVOKER b32_proof_insert_guard
      --AFTER INSERT DEFERRABLE INITIALLY DEFERRED ROW--> W-owned DEFINER b32_proof_commit_gate
          --SELECT--> current proof by backendPid/xid + NEW header binding
          --SELECT--> version registry (proof_schema/projection/digest/row_id_encoding)
          --if MANAGEMENT_C only: SELECT operations (id/status/commitProofId/initiatorLoginRole)
          --COUNT / SELECT--> plan
          --if ORDINARY: SELECT seal; SELECT plan + registry; rebuild exact seal JSONB/SHA-256
--ORDINARY step 6--> plan, consumption, finalization key closure and version checks
          --EXECUTE as W/O, depth 1--> public.b3_2_ordinary_scope_helper(v_proof_id) [T DEFINER, ORDINARY only]
              --SELECT--> proof JOIN plan LEFT JOIN consumption LEFT JOIN finalization
          --ORDINARY--> compare both evidence xmin against proof xmin, then fields
          --STATIC SELECT--> synthetic_protected_rows or synthetic_protected_rows_alt final image
          --RETURN NULL; no DML
~~~

| 验收项 | 正例 | 单缺陷负例/首错 |
|---|---|---|
| A2 trigger/function manifest（v0.14 历史子集） | 本行只记录 v0.14 当时按十条 FK 的旧目录断言；当前完整清单已由 W2/W3 在 §4.18–§4.19 取代 | 当前核验必须使用 §4.19 的 17 FK/68 RI 与 40 个非内部触发器闭集；W2 六个新增守卫绑定已写入静态候选，PG16.15 实测仍待执行 |
| A3 phase 与身份 | O→ORDINARY 完整事务 COMMIT 成功；M→MANAGEMENT_C 合法窄转换后 COMMIT 精确 PZ004/empty_plan；真实 current_user=W、session_user 保留 O/M | 错 current_user PZ001/identity_context；登录不在两个 allowlist PZ001/session_not_allowed；phase/login、backend/xid、sessionRole/writerRole 或 NEW 头绑定错 PZ001/proof_mismatch |
| A3/A5 来源首错 | MANAGEMENT_C operation 最终 COMMITTED、commitProofId=proof.id、initiatorLoginRole=session_user | READY 或错 commitProofId 为 PZ001/proof_mismatch。仅来源错的同源样本应为 PZ001，MESSAGE 精确等于 `proof_mismatch/operation_source_mismatch` |
| A3 默认延迟首错 | ORDINARY 仅头 → PZ004/empty_plan，完整 plan 无 seal → PZ004/missing_seal，完整 seal 未 execute → PZ004/set_mismatch | MANAGEMENT_C 仅头但 operation 未 COMMITTED → PZ001/proof_mismatch，合法窄转换后空计划 → PZ004/empty_plan |
| A5 管理防御 | 正式 MANAGEMENT_C 非空 plan 仍不可由本批正式入口构造；按 v0.19 §9.4 在独立同源 probe schema 以 M 登录构造有效来源和至少一条 plan，验证第 4 步 PZ004/management_c_not_enabled | 正式入口/ACL/PK 不变；不得新增入口或放宽 ORDINARY prepare；probe 只替换读取对象，归档 SQL/对象清单/清理证据 |
| A5 提前检查 | 仅头后 SET CONSTRAINTS ALL IMMEDIATE → PZ004/empty_plan；完整 execute 后提前检查与 COMMIT 均成功。成功提前检查后，逐项尝试 plan/seal/consumption/finalization 追加、synthetic DML、operations 状态/commitProofId 变更和 registry 改写 | 每个尝试均须由固定入口/ACL/不可变守卫拒绝；四张证据表、registry 和 operations 的设计已落入 §4.18，行为与目录闭合仍待实测 |
| A5 保存点 | 分别测：seal 后 SAVEPOINT→execute 成功→ROLLBACK TO→重执行→COMMIT；以及提前 SET CONSTRAINTS 检查成功后 ROLLBACK TO 且不重执行 | 必须记录 PG16.15 是否恢复原延迟事件、回滚后可见数据（重执行前先 RELEASE 回到原域）与最终 COMMIT 结果；在真实实例验证前不预判「事件必恢复」，若结果与当前设计预期不同须回填合同并重新设计 |
| A5 seal/集合 | 正式表核 seals(proofId) PK 与 plan/consumption/finalization 复合 PK；独立同源 probe schema 另构造多 seal、重复 plan/consumption/finalization，逐项走相同有序校验与固定标签 | 多 seal → PZ004/multiple_seals；重复记录/缺 consumption/缺 finalization → PZ004/set_mismatch。目录断言证明正式结构不可构造，probe 证明防御分支首错；两者不可互相替代 |
| A5 最终像 | 两表 INSERT/UPDATE 恰一行且摘要一致；DELETE 恰零行 | 单独破坏真实 payload、行数或摘要，PZ004/final_image_mismatch。**本行不覆盖 version 代数**：投影 v1 不含 version，INSERT/UPDATE 只验 1 与 >1（见 §4.14.1 步骤 7）；DELETE 只能证明「不存在」，不重算被删载荷 |
| A6 回滚 | 顶层事务终止后的完整快照由独立 V 会话对照已提交基线；SAVEPOINT 回退前后必须在原物理连接、原父事务内读取自身可见状态，比较 proof/plan/seal/consumption/finalization、synthetic 目标行和适用 operations。V 不得用于证明父事务内的未提交状态或 SAVEPOINT 回滚 | 不只核行数或「无新增行」；UPDATE 原 payload/version 必须恢复，DELETE 原行必须恢复，INSERT 新行必须消失，全部证据与 operations 必须逐值/逐字节等于基线。含 ordinal 1 已成功、ordinal 2 的 version=max UPDATE 命中零行、BEFORE/AFTER ROW 触发器均不执行，由 execute 的 ROW_COUNT 检查报 PZ003/consumption_mismatch的部分执行样本 |

#### 4.14.5 v0.14 A5 同源防御分支与 A6 原值恢复补充

**A5 同源防御分支。** v0.19 §9.4 的同源 probe 是正式结构目录断言之外的第二类证据；DeepSeek 对「正式表不可构造」的判断只说明正式 PK/入口必须保持不变，不替代防御分支的行为证明。

| probe 用例 | 同源构造 | 固定首错 |
|---|---|---|
| multiple_seals | probe schema 的 seals 读表允许同一 proof 两条记录；只替换 gate 查询的数据源，不改正式 seals PK | PZ004/multiple_seals |
| management_c_not_enabled | M 登录；proof phase=MANAGEMENT_C、operationId 非 NULL、fixtureTargets SQL NULL；operations 来源行合法 COMMITTED 且 commitProofId=proof.id、initiatorLoginRole=session_user；probe plan 至少一条 | 第 3 步通过后第 4 步 PZ004/management_c_not_enabled，不得继续读取 seal |
| 重复 plan | probe schema 对应读表可容纳同键重复 plan；其余前置条件合法，按正式 gate 的同一顺序执行 | 第 5 步 PZ004/set_mismatch（plan 总数与 DISTINCT ordinal 数不一致） |
| 重复 consumption / finalization | probe schema 对应读表可容纳同键重复行；其余前置条件合法，按正式 gate 的同一顺序执行 | 第 6 步 PZ004/set_mismatch |
| 缺 consumption / 缺 finalization | 分别只缺一个证据集合，其他键与字段合法 | 第 6 步 PZ004/set_mismatch |
| reader 受控失败 | 使用合同允许的独立 probe reader，在指定读取点受控除零 | 原生 22012/division_by_zero 传播；事务回滚，不得转换成成功或吞异常 |

同源门保持 §4.14 的查询顺序与标签。门为 W-owned DEFINER，仅获所需镜像列读取与映射 helper EXECUTE。构造器、head、helper、证据与触发器按 §4.20.3–6 分构型授权。正式表和例程不得回流。逐例封存差异、OID、读回、首错和清理证据。结构性不可达项按 §4.20.6.1b 单列。

**A5 提前检查后的追加尝试。** 完整 execute 后提前 SET CONSTRAINTS ALL IMMEDIATE 成功，再逐项尝试：通过正式 prepare 追加 plan；重复 seal；直接 INSERT consumption/finalization；对五张证据表尝试 UPDATE/DELETE/TRUNCATE；对两张 synthetic 表尝试无计划 DML；对 operations.status/commitProofId 尝试未登记状态转换；对 version registry 尝试运行期改写。每项都必须被其固定入口、ACL 或合同守卫拒绝；该尝试的事务终止后，再由 V 读取确认已提交状态无变化。若在父事务内使用 SAVEPOINT，必须改由原连接的只读快照 reader 比较，不能让 V 读取未提交状态。四张证据表、registry 和 operations 守卫已写入 §4.18 候选；每条追加路径各保留原首错和目标绑定证据，全部待 PG16.15 独立实测。

另测先在保存点内成功提前检查、回退后再调用正式 prepare 的场景 F，见 §4.21.3。此处不回退检查的追加拒绝用例不替代 F。

**A6 基线快照与回滚判据。** 独立 V 只负责顶层事务开始前的已提交基线，以及顶层 COMMIT/ROLLBACK 终止后的已提交状态；SAVEPOINT 回退前后的未提交状态必须由 O/M 原物理连接、原父事务内的只读快照 reader 读取。V 不得用于证明父事务内状态或 SAVEPOINT 回滚。比较对象不是行数，而是：

- proof：本事务键与全部列（id、backendPid、transactionId、operationId、phase、sessionRole、writerRole、createdAt、四个头部版本、fixtureTargets）；
- plan/seal/consumption/finalization：本 proof 的全部键集合和全部列，bytea 摘要按原始字节比较，时间按类型值比较；
- synthetic 两表：每个目标 id 的行存在性、payload JSONB、version；INSERT 目标失败后必须仍不存在，UPDATE 目标必须恢复原 payload/version，DELETE 目标必须恢复原行；
- 适用的 operations：id、status、commitProofId、initiatorLoginRole；不得只核 commitProofId 或只核行数。

至少包括：① 两条计划，ordinal 1 执行成功并已写 consumption/finalization，ordinal 2 对 version=max 的 UPDATE 因 WHERE 谓词命中零行，由 ROW_COUNT 检查报 PZ003/consumption_mismatch；ordinal 2 不写 consumption/finalization、行级 BEFORE/AFTER 不触发；整个 execute 失败后，ordinal 1 的 INSERT/UPDATE/DELETE 效果与证据均必须逐值恢复基线。② COMMIT 被延迟门拒绝后，用独立 V 会话证明 proof/四证据表/synthetic/operations 全部恢复基线。③ reader 受控异常 SQLSTATE/22012 后同样比较全量基线。④ SAVEPOINT 回退后先比较全量基线，再分别测试重执行与不重执行；不重执行分支的延迟事件是否恢复必须由 PG16.15 实测裁定，不能把上游推断写成已验证事实。⑤ 成功提前触发后再追加失败的每个变体，需比较所有相关表完整快照。

W 的读取权限闭集：proof 当前头部字段；version registry 的 kind/version/implementation；MANAGEMENT_C 分支对 operations 的 SELECT 权限必须覆盖四列 `id`、`status`、`commitProofId`、`initiatorLoginRole`。其中 SELECT 投影仅三列（`status`、`commitProofId`、`initiatorLoginRole`），`id` 只用于 WHERE 谓词；不得把三列投影误记成三列权限。其余为 plan 16 列、seal 6 列、consumption 11 列、finalization 10 列、两张 synthetic 表 id/payload/version。提交门只 SELECT，不 INSERT/UPDATE/DELETE/TRUNCATE，不扩大任何表权限。当前 proof 的定位为非 STRICT 的 `SELECT … INTO`，依赖 `b32_proof_backend_xid_key`。A2 静态调用图必须证明 gate 仅有图示第 6 步读取边，连同 proof-head 的 NULL 锁定边恰两处。按 §4.19.6 拒绝动态 SQL、未登记调用和其他非预期边；ORDINARY 分支没有 operations 读边。MANAGEMENT_C 分支还须核 W 对 operations 四列的 SELECT 有效权限；三列 SELECT 投影不等于四列权限。A3/A5 必须在 PG16.15 一次性隔离库真实验证 deferred trigger 的 COMMIT 时机、pg_trigger_depth、同事务 SPI 可见性、错误首序、SHA-256 黄金向量、集合 anti-join 和最终像读取；A6 对每个失败事务执行 COMMIT 失败后的授权独立回读。所有这些仍待独立授权，不宣称已实测。

### 4.15 至 4.17 历史章节定位

历史裁定及复核过程见 [v0.17 原件](B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.17-统一整合稿.md) 对应编号。本稿 §4.18–4.21 给出当前有效设计。

### 4.18 W2：operations 结构守卫与 MANAGEMENT_C 八入口

本节完成 v0.15 修订基线 W2 的文档级 SQL 候选。固定入口签名完全承接 v0.19 §1.2，不增加入口、重载、登录 grantee 或普通 helper。所有新固定入口均为 PL/pgSQL、VOLATILE、PARALLEL UNSAFE、SECURITY DEFINER、固定 search_path；所有应用对象显式 public 限定，所有内建函数显式 pg_catalog 限定。

唯一装配顺序见 §2.2.1。步骤 2 首先完成六类 registry 种子，步骤 3–4 定义入口与守卫，步骤 5–6 转移 owner 并收敛入口 ACL，步骤 7 建立本节触发器绑定及撤权。

#### 4.18.1 operations BEFORE INSERT 身份守卫

两个 seed 固定入口均由 T-owned SECURITY DEFINER 函数调用，真实 session_user 必须是 M。守卫不接受调用方提供的发起身份：先核 current_user=T、session_user=M，再无条件将 initiatorLoginRole 覆写为真实登录；随后核真实 INSERT 绑定与形态：status 非空、非终态，commitProofId 为 SQL NULL。固定字典沿用 PZ001/invalid_commit_transition，以步骤 operation_insert_context 或 operation_insert_shape 区分，避免把 INSERT 的失败算作窄 UPDATE。身份守卫的形态集合为 FROZEN、RECONCILING、BLOCKED、READY_FOR_COMMIT，依据第一批 ManagementState 枚举和 v0.19 §4.1、§6.2 的终态与 CHECK 区分。可达 seed 状态由两条固定 INSERT 决定，仅 READY_FOR_COMMIT 和 FROZEN。RECONCILING、BLOCKED 为既有非终态，由第四批正式状态机裁定其进入路径；本批没有可选状态入参，也没有生成这两种状态的固定入口。COMMITTED 通过窄 UPDATE 路径在同一事务内暂态出现；ABANDONED 正式构造归第五批 §4.18.2 的专用状态转换设计，本批只测独立合成终态守卫。非终态结构断言、授权固定入口和正式状态机是三个验收条件。

~~~sql
SET LOCAL ROLE b3_2_table_owner;

CREATE FUNCTION public.b32_operation_insert_guard()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
PARALLEL UNSAFE
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $function$
BEGIN
  IF current_user IS DISTINCT FROM 'b3_2_table_owner'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
  END IF;

  IF session_user IS DISTINCT FROM 'b3_2_stage2_fixture'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'session_not_allowed';
  END IF;

  NEW."initiatorLoginRole" := session_user::pg_catalog.text;

  IF TG_OP IS DISTINCT FROM 'INSERT'
     OR TG_TABLE_SCHEMA IS DISTINCT FROM 'public'
     OR TG_TABLE_NAME IS DISTINCT FROM 'egress_management_operations' THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'invalid_commit_transition';
  END IF;

  IF NEW."status" IS NULL
     OR NEW."status" IN (
       'COMMITTED'::public."ManagementState",
       'ABANDONED'::public."ManagementState"
     )
     OR NEW."commitProofId" IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'invalid_commit_transition';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE TRIGGER b32_operation_insert_guard
BEFORE INSERT
ON public.egress_management_operations
FOR EACH ROW
EXECUTE FUNCTION public.b32_operation_insert_guard();

REVOKE ALL PRIVILEGES
ON FUNCTION public.b32_operation_insert_guard()
FROM PUBLIC,
     b3_2_table_owner,
     b3_2_writer,
     b3_2_migrator,
     b3_2_stage2_ordinary_fixture,
     b3_2_stage2_fixture,
     b3_2_web,
     b3_2_worker,
     b3_2_adapter,
     b3_2_verifier,
     b3_2_fake_gateway;
~~~

该函数由 T 创建并持有。绑定后对 PUBLIC、T、W、L、O、M 和五个生产登录均撤销普通直接 EXECUTE，不授予任何角色；只通过 operations 的 BEFORE INSERT 绑定运行。该守卫不取代既有 operations BEFORE UPDATE/DELETE 历史守卫，也不增加 UPDATE 触发器。

#### 4.18.2 就地修订既有 b32_guard_foundation() 的 operations 分支

operations 窄转换必须落在第一批既有函数及其既有绑定中。以下为完整 CREATE OR REPLACE 候选；必须以 T 身份执行。CREATE OR REPLACE 保留函数 OID、owner、SECURITY INVOKER、search_path、ACL 和两个既有触发器绑定，只改变函数定义。不得另建 operations BEFORE UPDATE 触发器。

判定顺序按 v0.20 §4.1 方案 A 送审，普通分支收窄待项目主人确认。

1. OLD.status 为 COMMITTED 或 ABANDONED 时，任何匹配行 UPDATE（包括同值 UPDATE）先报默认 SQLSTATE P0001、MESSAGE 为 immutable management operation。
2. OLD 非终态时，L→W 变更 status 或 commitProofId 首错 PZ001/session_not_allowed。其余调用由 NEW.status=COMMITTED 或 commitProofId 实际变化进入窄分支；普通分支要求 status 同值，只保留其余四个原可改列。
3. 窄分支形态必须是 READY_FOR_COMMIT / NULL → COMMITTED / 非 NULL。
4. NEW.commitProofId 必须等于当前 backend/xid 唯一 proof 的 id。
5. proof 必须为 MANAGEMENT_C，operationId、backendPid、transactionId、sessionRole、writerRole 全部绑定当前行和真实会话。
6. OLD.initiatorLoginRole 必须等于 session_user；该项固定 MESSAGE 为 proof_mismatch/operation_source_mismatch。
7. status/commitProofId 以外的所有列必须完全不变，updatedAt 也不得变化。
8. current_user 必须为 W。
9. session_user 必须为 M。

~~~sql
SET LOCAL ROLE b3_2_table_owner;

CREATE OR REPLACE FUNCTION public.b32_guard_foundation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
DECLARE
  v_proof_id pg_catalog.uuid;
  v_proof_phase pg_catalog.text;
  v_proof_operation_id pg_catalog.uuid;
  v_proof_backend_pid pg_catalog.int4;
  v_proof_transaction_id pg_catalog.xid8;
  v_proof_session_role pg_catalog.text;
  v_proof_writer_role pg_catalog.text;
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'coordination history cannot be removed';
  END IF;

  IF TG_TABLE_NAME = 'egress_management_operations' THEN
    IF OLD.status IN (
      'COMMITTED'::public."ManagementState",
      'ABANDONED'::public."ManagementState"
    ) THEN
      RAISE NOTICE 'b32_a3_operations_terminal_guard_rejected relation=% trigger=% executor=% login=%',
        (TG_RELID IS NOT DISTINCT FROM
          'public.egress_management_operations'::pg_catalog.regclass::pg_catalog.oid)::pg_catalog.text,
        (TG_NAME = 'foundation_history' AND TG_WHEN = 'BEFORE' AND TG_LEVEL = 'ROW')::pg_catalog.text,
        (current_user = 'b3_2_writer'::pg_catalog.name)::pg_catalog.text,
        (session_user = 'b3_2_stage2_fixture'::pg_catalog.name)::pg_catalog.text;
      RAISE EXCEPTION 'immutable management operation';
    END IF;

    IF current_user = 'b3_2_writer'::pg_catalog.name
       AND session_user = 'b3_2_migrator'::pg_catalog.name
       AND (NEW.status IS DISTINCT FROM OLD.status
            OR NEW."commitProofId" IS DISTINCT FROM OLD."commitProofId") THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'session_not_allowed';
    END IF;

    IF NEW.status = 'COMMITTED'::public."ManagementState"
       OR NEW."commitProofId" IS DISTINCT FROM OLD."commitProofId" THEN

      IF OLD.status IS DISTINCT FROM 'READY_FOR_COMMIT'::public."ManagementState"
         OR OLD."commitProofId" IS NOT NULL
         OR NEW.status IS DISTINCT FROM 'COMMITTED'::public."ManagementState"
         OR NEW."commitProofId" IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'invalid_commit_transition';
      END IF;

      SELECT
        proof."id",
        proof."phase",
        proof."operationId",
        proof."backendPid",
        proof."transactionId",
        proof."sessionRole",
        proof."writerRole"
      INTO
        v_proof_id,
        v_proof_phase,
        v_proof_operation_id,
        v_proof_backend_pid,
        v_proof_transaction_id,
        v_proof_session_role,
        v_proof_writer_role
      FROM public.egress_private_transaction_proofs AS proof
      WHERE proof."backendPid" = pg_catalog.pg_backend_pid()
        AND proof."transactionId" = pg_catalog.pg_current_xact_id();

      IF NOT FOUND
         OR v_proof_id IS DISTINCT FROM NEW."commitProofId" THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
      END IF;

      IF v_proof_phase IS DISTINCT FROM 'MANAGEMENT_C'
         OR v_proof_operation_id IS DISTINCT FROM OLD."id"
         OR v_proof_backend_pid IS DISTINCT FROM pg_catalog.pg_backend_pid()
         OR v_proof_transaction_id IS DISTINCT FROM pg_catalog.pg_current_xact_id()
         OR v_proof_session_role IS DISTINCT FROM session_user::pg_catalog.text
         OR v_proof_writer_role IS DISTINCT FROM 'b3_2_writer'::pg_catalog.text THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
      END IF;

      IF OLD."initiatorLoginRole" IS DISTINCT FROM session_user::pg_catalog.text THEN
        RAISE EXCEPTION USING
          ERRCODE = 'PZ001',
          MESSAGE = 'proof_mismatch/operation_source_mismatch';
      END IF;

      IF (pg_catalog.to_jsonb(OLD) - ARRAY['status', 'commitProofId'])
         IS DISTINCT FROM
         (pg_catalog.to_jsonb(NEW) - ARRAY['status', 'commitProofId']) THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'invalid_commit_transition';
      END IF;

      IF current_user IS DISTINCT FROM 'b3_2_writer'::pg_catalog.name THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
      END IF;

      IF session_user IS DISTINCT FROM 'b3_2_stage2_fixture'::pg_catalog.name THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'session_not_allowed';
      END IF;

    ELSE
      IF NEW.status IS DISTINCT FROM OLD.status THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'invalid_commit_transition';
      END IF;
      IF (pg_catalog.to_jsonb(OLD) - ARRAY['reason','result','evidenceProgress','updatedAt'])
         IS DISTINCT FROM
         (pg_catalog.to_jsonb(NEW) - ARRAY['reason','result','evidenceProgress','updatedAt']) THEN
        RAISE EXCEPTION 'immutable management operation';
      END IF;
    END IF;

  ELSIF TG_TABLE_NAME = 'egress_permits' THEN
    IF (pg_catalog.to_jsonb(OLD) - 'status') IS DISTINCT FROM (pg_catalog.to_jsonb(NEW) - 'status') THEN
      RAISE EXCEPTION 'immutable permit binding';
    END IF;

  ELSIF TG_TABLE_NAME = 'egress_acceptances' THEN
    IF (pg_catalog.to_jsonb(OLD) - ARRAY['forwardToken','forwardInstance','issuanceId']) IS DISTINCT FROM
      (pg_catalog.to_jsonb(NEW) - ARRAY['forwardToken','forwardInstance','issuanceId']) OR
      (OLD."forwardToken" IS NOT NULL AND (NEW."forwardToken", NEW."forwardInstance") IS DISTINCT FROM (OLD."forwardToken", OLD."forwardInstance")) OR
      (OLD."issuanceId" IS NOT NULL AND NEW."issuanceId" IS DISTINCT FROM OLD."issuanceId") THEN
      RAISE EXCEPTION 'immutable acceptance binding';
    END IF;

  ELSIF TG_TABLE_NAME = 'egress_accounts' THEN
    IF (NEW.id, NEW.platform, NEW."actualUid") IS DISTINCT FROM (OLD.id, OLD.platform, OLD."actualUid") OR
      NEW."maxEpoch" < OLD."maxEpoch" OR NEW."bindingVersion" < OLD."bindingVersion" THEN
      RAISE EXCEPTION 'immutable account identity';
    END IF;

  ELSIF TG_TABLE_NAME = 'egress_natural_keys' THEN
    IF (NEW.kind, NEW.key) IS DISTINCT FROM (OLD.kind, OLD.key) OR NEW.version <= OLD.version THEN
      RAISE EXCEPTION 'nonmonotonic natural key';
    END IF;

  ELSIF TG_TABLE_NAME = 'egress_account_epochs' THEN
    IF (pg_catalog.to_jsonb(OLD) - ARRAY['state','lastAcceptedSeq','finalH','frozenAt','freezeOperationId']) IS DISTINCT FROM
       (pg_catalog.to_jsonb(NEW) - ARRAY['state','lastAcceptedSeq','finalH','frozenAt','freezeOperationId']) OR
       NEW."lastAcceptedSeq" < OLD."lastAcceptedSeq" OR
       (OLD."finalH" IS NOT NULL AND (NEW.state NOT IN ('FROZEN','CLOSED') OR
         (NEW."finalH", NEW."frozenAt", NEW."freezeOperationId") IS DISTINCT FROM (OLD."finalH", OLD."frozenAt", OLD."freezeOperationId"))) OR
       (OLD.state = 'CLOSED' AND NEW.state <> 'CLOSED') THEN
      RAISE EXCEPTION 'immutable epoch history';
    END IF;

  ELSIF TG_TABLE_NAME = 'egress_management_scopes' THEN
    IF (pg_catalog.to_jsonb(OLD) - 'occupies') IS DISTINCT FROM (pg_catalog.to_jsonb(NEW) - 'occupies') OR (NOT OLD.occupies AND NEW.occupies) THEN
      RAISE EXCEPTION 'immutable scope snapshot';
    END IF;

  ELSIF TG_TABLE_NAME = 'egress_management_epochs' THEN
    IF (pg_catalog.to_jsonb(OLD) - 'evidenceThrough') IS DISTINCT FROM (pg_catalog.to_jsonb(NEW) - 'evidenceThrough') THEN
      RAISE EXCEPTION 'immutable epoch freeze snapshot';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

RESET ROLE;
SET LOCAL ROLE b3_2_table_owner;
~~~

该替换保留第一批 permits、acceptances、accounts、natural_keys、account_epochs、management_scopes、management_epochs 的原分支。operations 普通更新拒绝所有实际状态变化，再按 reason、result、evidenceProgress、updatedAt 四列对账。commitProofId 不在普通白名单内。窄分支在检查 current_user 前先检查状态形态、当前 proof、来源和其余列不变，因此 immutable_probe 在 normalization 变化时稳定报 invalid_commit_transition，identity_probe 在合法窄转换下稳定报 identity_context。terminal_probe 与重复 commit_probe 对 COMMITTED 行均在任何后续检查前报 P0001。

##### 4.18.2.1 第二批状态转换矩阵

先判 OLD 终态，再判 L→W 状态或 proof 差分，随后才做普通与窄分支分发。下表中各格假定 commitProofId 没有变化，COMMITTED 列例外，要求从 SQL NULL 设置为当前事务 proof.id。若任一其他目标实际改变 commitProofId，仍先走 L→W 差分门或窄形态拒绝。OLD 终态的拒绝优先于全部身份和差分检查。

| OLD → NEW | FROZEN | RECONCILING | BLOCKED | READY_FOR_COMMIT | COMMITTED | ABANDONED 或 SQL NULL |
| --- | --- | --- | --- | --- | --- | --- |
| FROZEN | 同值 | 拒绝 | 拒绝 | 拒绝 | 拒绝 | 拒绝 |
| RECONCILING | 拒绝 | 同值 | 拒绝 | 拒绝 | 拒绝 | 拒绝 |
| BLOCKED | 拒绝 | 拒绝 | 同值 | 拒绝 | 拒绝 | 拒绝 |
| READY_FOR_COMMIT | 拒绝 | 拒绝 | 拒绝 | 同值 | 仅 M→W 的固定窄转换 | 拒绝 |
| COMMITTED / ABANDONED | P0001 | P0001 | P0001 | P0001 | P0001 | P0001 |

- **同值。** commitProofId 保持原值，reason、result、evidenceProgress、updatedAt 四列继续受既有 ACL 与普通白名单约束。W 没有这四列的 UPDATE。T 的可信部署能力与日常可到达的 UPDATE 分开，T 的普通 UPDATE 也受本矩阵限制。
- **拒绝。** L→W 的状态或 proof 差分为 `PZ001/session_not_allowed`。其他已经入守卫的非法状态组合为 `PZ001/invalid_commit_transition`。形态合法的窄转换仍按原顺序继续 proof、来源、列差及执行身份检查。无表权限的真实登录先被 ACL 拒绝。
- **正控和反证。** 真 M 的 READY seed 在正常固定窄转换中暂态 COMMITTED，随后仍由唯一延迟门拒空 plan 并整体恢复。真 L→W 的 READY→FROZEN、FROZEN→READY、FROZEN→RECONCILING→READY、READY→ABANDONED、直接设 COMMITTED 与只改 proof 分例留原 OID/首错。两步例在第一步的 SAVEPOINT 失败恢复后，由真实 M 在独立事务走 FROZEN 的正式 proof-head 和 wrong_old_status，核仍走旧状态拒绝。A5 在 T/M 和 W/M 同源环境额外证明其他非终态拒边及同值对照。OLD ABANDONED 的合成历史行只在探针绑定前置备。
- **合同同步。** v0.19 §4.1 第 2 项当前允许普通分支五列差分，v0.20 候选方案 A 拟以本矩阵替换（待项目主人确认），并同步 §4.2、§5.2 的使用说明和 §9.3 的首错证据。§4.1 第 3–9 项的窄路径保持原序。第四、五批如需开放状态机转换，另行批准具体有向边、身份及证据路径。

#### 4.18.3 四张证据表与 version registry 的语句级不可变守卫

proof 已继承第一批 immutable_evidence，不重复绑定。四张新增证据表只允许受控 INSERT，不允许 UPDATE、DELETE 或 TRUNCATE；version registry 的六类初始种子先完成 INSERT，之后禁止任何 INSERT、UPDATE、DELETE 或 TRUNCATE。复用第一批 T-owned public.b32_reject_mutation()，不新增普通 helper 或触发器函数。

~~~sql
CREATE TRIGGER immutable_evidence
BEFORE UPDATE OR DELETE OR TRUNCATE
ON public.egress_private_write_set_items
FOR EACH STATEMENT
EXECUTE FUNCTION public.b32_reject_mutation();

CREATE TRIGGER immutable_evidence
BEFORE UPDATE OR DELETE OR TRUNCATE
ON public.egress_private_write_set_seals
FOR EACH STATEMENT
EXECUTE FUNCTION public.b32_reject_mutation();

CREATE TRIGGER immutable_evidence
BEFORE UPDATE OR DELETE OR TRUNCATE
ON public.egress_private_write_consumptions
FOR EACH STATEMENT
EXECUTE FUNCTION public.b32_reject_mutation();

CREATE TRIGGER immutable_evidence
BEFORE UPDATE OR DELETE OR TRUNCATE
ON public.egress_private_write_finalizations
FOR EACH STATEMENT
EXECUTE FUNCTION public.b32_reject_mutation();

CREATE TRIGGER immutable_version_registry
BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE
ON public.b3_2_version_registry
FOR EACH STATEMENT
EXECUTE FUNCTION public.b32_reject_mutation();
~~~

四张证据表新增绑定均为 BEFORE STATEMENT UPDATE/DELETE/TRUNCATE，tgtype=58。registry 新增绑定为 BEFORE STATEMENT INSERT/UPDATE/DELETE/TRUNCATE，tgtype=62。registry seed 必须在该触发器创建之前完成；其后即使 T 作为表 owner 也不能通过普通 DML 扩展、改写或清空版本集合。部署者替换函数、禁用触发器或改 ACL 仍属于可信部署边界，不纳入普通 DML 防线。

#### 4.18.4 MANAGEMENT_C 固定入口一、二：READY/FROZEN seed

两个 seed 函数无参数、均由 T 创建并持有，唯一登录 grantee 为 M。它们只生成固定字段的夹具行；不接受任意状态、身份、payload 或调用方提供的 UUID。id 与 actorId 均由数据库生成；createdAt/updatedAt 使用第一批默认值；initiatorLoginRole 由 BEFORE INSERT 守卫从 session_user 覆写；commitProofId 固定 SQL NULL。

~~~sql
CREATE FUNCTION public.b3_2_operation_fixture_seed()
RETURNS pg_catalog.uuid
LANGUAGE plpgsql
VOLATILE
PARALLEL UNSAFE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_operation_id pg_catalog.uuid;
BEGIN
  IF current_user IS DISTINCT FROM 'b3_2_table_owner'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
  END IF;

  IF session_user IS DISTINCT FROM 'b3_2_stage2_fixture'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'session_not_allowed';
  END IF;

  INSERT INTO public.egress_management_operations (
    "id", "actorId", "scope", "kind", "normalization", "parameterHash",
    "original", "versionVector", "destination", "targetEvidenceId", "status",
    "reason", "result", "evidenceProgress", "commitProofId"
  )
  VALUES (
    pg_catalog.gen_random_uuid(),
    pg_catalog.gen_random_uuid(),
    '{}'::pg_catalog.jsonb,
    'b3_2_fixture',
    1,
    '0000000000000000000000000000000000000000000000000000000000000000'::pg_catalog.bpchar,
    '{}'::pg_catalog.jsonb,
    '{}'::pg_catalog.jsonb,
    '{}'::pg_catalog.jsonb,
    NULL,
    'READY_FOR_COMMIT'::public."ManagementState",
    NULL, NULL, NULL, NULL
  )
  RETURNING "id" INTO v_operation_id;

  IF NOT FOUND OR v_operation_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  RETURN v_operation_id;
END;
$function$;

CREATE FUNCTION public.b3_2_operation_frozen_fixture_seed()
RETURNS pg_catalog.uuid
LANGUAGE plpgsql
VOLATILE
PARALLEL UNSAFE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_operation_id pg_catalog.uuid;
BEGIN
  IF current_user IS DISTINCT FROM 'b3_2_table_owner'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
  END IF;

  IF session_user IS DISTINCT FROM 'b3_2_stage2_fixture'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'session_not_allowed';
  END IF;

  INSERT INTO public.egress_management_operations (
    "id", "actorId", "scope", "kind", "normalization", "parameterHash",
    "original", "versionVector", "destination", "targetEvidenceId", "status",
    "reason", "result", "evidenceProgress", "commitProofId"
  )
  VALUES (
    pg_catalog.gen_random_uuid(),
    pg_catalog.gen_random_uuid(),
    '{}'::pg_catalog.jsonb,
    'b3_2_fixture',
    1,
    '0000000000000000000000000000000000000000000000000000000000000000'::pg_catalog.bpchar,
    '{}'::pg_catalog.jsonb,
    '{}'::pg_catalog.jsonb,
    '{}'::pg_catalog.jsonb,
    NULL,
    'FROZEN'::public."ManagementState",
    NULL, NULL, NULL, NULL
  )
  RETURNING "id" INTO v_operation_id;

  IF NOT FOUND OR v_operation_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  RETURN v_operation_id;
END;
$function$;
~~~

seed 使用的固定夹具值只为满足第一批必填列和 CHECK；不代表业务管理操作的数据语义。函数没有参数，M 不能选择初始 status 或发起身份。FROZEN seed 仅用于 wrong_old_status 和终态优先的受控负例。

#### 4.18.5 MANAGEMENT_C 固定入口三：当前事务 proof-head

该入口由 T 创建并转移给 W，最终唯一登录 grantee 为 M。入口只在调用者通过 EXECUTE ACL 后运行，先核 W 执行身份、合法 ID、READY/FROZEN 行和当前事务无 proof，再发出静态 INSERT。入口不判 session_user 或 initiatorLoginRole；正式 proof BEFORE INSERT guard 先按 phase 检查真实登录，再检查 operation 来源，最后核 registry、覆写身份和版本。入口不改变 operations 状态。

~~~sql
CREATE FUNCTION public.b3_2_managec_proof_head_fixture(p_operation_id pg_catalog.uuid)
RETURNS pg_catalog.uuid
LANGUAGE plpgsql
VOLATILE
PARALLEL UNSAFE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_status public."ManagementState";
  v_commit_proof_id pg_catalog.uuid;
  v_existing_proof_id pg_catalog.uuid;
  v_proof_id pg_catalog.uuid;
BEGIN
  IF current_user IS DISTINCT FROM 'b3_2_writer'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
  END IF;
  IF p_operation_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  SELECT operations."status", operations."commitProofId"
  INTO v_status, v_commit_proof_id
  FROM public.egress_management_operations AS operations
  WHERE operations."id" = p_operation_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;
  IF v_status NOT IN (
       'READY_FOR_COMMIT'::public."ManagementState",
       'FROZEN'::public."ManagementState"
     )
     OR v_commit_proof_id IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  SELECT proof."id"
  INTO v_existing_proof_id
  FROM public.egress_private_transaction_proofs AS proof
  WHERE proof."backendPid" = pg_catalog.pg_backend_pid()
    AND proof."transactionId" = pg_catalog.pg_current_xact_id();
  IF FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  INSERT INTO public.egress_private_transaction_proofs (
    "id", "operationId", "phase", "fixtureTargets"
  )
  VALUES (
    pg_catalog.gen_random_uuid(),
    p_operation_id,
    'MANAGEMENT_C',
    NULL
  )
  RETURNING "id" INTO v_proof_id;

  IF NOT FOUND OR v_proof_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;
  RETURN v_proof_id;
END;
$function$;
~~~

该入口不调用 ordinary `b3_2_ordinary_scope_helper(uuid)`，不读取 synthetic 目标，不创建 plan，不做 operation UPDATE。proof.operationId 与 operations.id 的立即 FK 仍是独立结构约束。

#### 4.18.6 MANAGEMENT_C 固定入口四、五：commit_probe 与 negative_probe

两个入口均由 T 创建后转移给 W，唯一登录 grantee 为 M。它们只预检参数、当前事务 proof 来源和 fixture 行归属，不提前检查 UPDATE 目标的状态或 commitProofId；因此首错由 operations 的既有 foundation_history 绑定及其修订后的 b32_guard_foundation() 决定。每个 UPDATE 都是静态 SQL，按主键定位，成功时必须恰影响一行。

~~~sql
CREATE FUNCTION public.b3_2_operation_fixture_commit_probe(p_operation_id pg_catalog.uuid)
RETURNS pg_catalog.void
LANGUAGE plpgsql
VOLATILE
PARALLEL UNSAFE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_returned_status public."ManagementState";
  v_returned_proof_id pg_catalog.uuid;
  v_proof_id pg_catalog.uuid;
  v_proof_phase pg_catalog.text;
  v_proof_operation_id pg_catalog.uuid;
  v_proof_session_role pg_catalog.text;
  v_proof_writer_role pg_catalog.text;
  v_bound_operation_id pg_catalog.uuid;
  v_rows pg_catalog.int8;
BEGIN
  IF current_user IS DISTINCT FROM 'b3_2_writer'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
  END IF;
  IF session_user IS DISTINCT FROM 'b3_2_stage2_fixture'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'session_not_allowed';
  END IF;
  IF p_operation_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  SELECT proof."id", proof."phase", proof."operationId", proof."sessionRole", proof."writerRole"
  INTO v_proof_id, v_proof_phase, v_proof_operation_id, v_proof_session_role, v_proof_writer_role
  FROM public.egress_private_transaction_proofs AS proof
  WHERE proof."backendPid" = pg_catalog.pg_backend_pid()
    AND proof."transactionId" = pg_catalog.pg_current_xact_id();

  IF NOT FOUND
     OR v_proof_phase IS DISTINCT FROM 'MANAGEMENT_C'
     OR v_proof_operation_id IS DISTINCT FROM p_operation_id
     OR v_proof_session_role IS DISTINCT FROM session_user::pg_catalog.text
     OR v_proof_writer_role IS DISTINCT FROM 'b3_2_writer'::pg_catalog.text THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  SELECT operations."id"
  INTO v_bound_operation_id
  FROM public.egress_management_operations AS operations
  WHERE operations."id" = p_operation_id
    AND operations."initiatorLoginRole" = session_user::pg_catalog.text;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  UPDATE public.egress_management_operations AS operations
  SET "status" = 'COMMITTED'::public."ManagementState",
      "commitProofId" = v_proof_id
  WHERE operations."id" = p_operation_id
  RETURNING operations."status", operations."commitProofId"
    INTO v_returned_status, v_returned_proof_id;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows IS DISTINCT FROM 1::pg_catalog.int8
     OR v_returned_status IS DISTINCT FROM 'COMMITTED'::public."ManagementState"
     OR v_returned_proof_id IS DISTINCT FROM v_proof_id THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;
  RAISE NOTICE 'b32_a3_commit_update_verified';
  RETURN;
END;
$function$;

CREATE FUNCTION public.b3_2_operation_fixture_negative_probe(
  p_operation_id pg_catalog.uuid,
  p_case pg_catalog.text,
  p_stale_proof_id pg_catalog.uuid DEFAULT NULL
)
RETURNS pg_catalog.void
LANGUAGE plpgsql
VOLATILE
PARALLEL UNSAFE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_proof_id pg_catalog.uuid;
  v_proof_phase pg_catalog.text;
  v_proof_operation_id pg_catalog.uuid;
  v_proof_session_role pg_catalog.text;
  v_proof_writer_role pg_catalog.text;
  v_bound_operation_id pg_catalog.uuid;
  v_verified_stale_proof_id pg_catalog.uuid;
  v_rows pg_catalog.int8;
BEGIN
  IF current_user IS DISTINCT FROM 'b3_2_writer'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
  END IF;
  IF session_user IS DISTINCT FROM 'b3_2_stage2_fixture'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'session_not_allowed';
  END IF;

  IF p_operation_id IS NULL
     OR p_case IS NULL
     OR (p_case COLLATE pg_catalog."C") NOT IN (
       'wrong_old_status'::pg_catalog.text COLLATE pg_catalog."C",
       'null_proof'::pg_catalog.text COLLATE pg_catalog."C",
       'proof_only'::pg_catalog.text COLLATE pg_catalog."C",
       'stale_proof'::pg_catalog.text COLLATE pg_catalog."C"
     ) THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'invalid_commit_transition';
  END IF;

  IF (p_case COLLATE pg_catalog."C") = ('stale_proof'::pg_catalog.text COLLATE pg_catalog."C") THEN
    IF p_stale_proof_id IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'invalid_commit_transition';
    END IF;
  ELSIF p_stale_proof_id IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'invalid_commit_transition';
  END IF;

  SELECT proof."id", proof."phase", proof."operationId", proof."sessionRole", proof."writerRole"
  INTO v_proof_id, v_proof_phase, v_proof_operation_id, v_proof_session_role, v_proof_writer_role
  FROM public.egress_private_transaction_proofs AS proof
  WHERE proof."backendPid" = pg_catalog.pg_backend_pid()
    AND proof."transactionId" = pg_catalog.pg_current_xact_id();

  IF NOT FOUND
     OR v_proof_phase IS DISTINCT FROM 'MANAGEMENT_C'
     OR v_proof_operation_id IS DISTINCT FROM p_operation_id
     OR v_proof_session_role IS DISTINCT FROM session_user::pg_catalog.text
     OR v_proof_writer_role IS DISTINCT FROM 'b3_2_writer'::pg_catalog.text THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  SELECT operations."id"
  INTO v_bound_operation_id
  FROM public.egress_management_operations AS operations
  WHERE operations."id" = p_operation_id
    AND operations."initiatorLoginRole" = session_user::pg_catalog.text;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  IF (p_case COLLATE pg_catalog."C") = ('stale_proof'::pg_catalog.text COLLATE pg_catalog."C") THEN
    SELECT proof."id"
    INTO v_verified_stale_proof_id
    FROM public.egress_private_transaction_proofs AS proof
    WHERE proof."id" = p_stale_proof_id
      AND proof."phase" = 'ORDINARY'
      AND proof."operationId" IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'invalid_commit_transition';
    END IF;
  END IF;

  IF (p_case COLLATE pg_catalog."C") = ('wrong_old_status'::pg_catalog.text COLLATE pg_catalog."C") THEN
    UPDATE public.egress_management_operations AS operations
    SET "status" = 'COMMITTED'::public."ManagementState",
        "commitProofId" = v_proof_id
    WHERE operations."id" = p_operation_id;
  ELSIF (p_case COLLATE pg_catalog."C") = ('null_proof'::pg_catalog.text COLLATE pg_catalog."C") THEN
    UPDATE public.egress_management_operations AS operations
    SET "status" = 'COMMITTED'::public."ManagementState"
    WHERE operations."id" = p_operation_id;
  ELSIF (p_case COLLATE pg_catalog."C") = ('proof_only'::pg_catalog.text COLLATE pg_catalog."C") THEN
    UPDATE public.egress_management_operations AS operations
    SET "commitProofId" = v_proof_id
    WHERE operations."id" = p_operation_id;
  ELSE
    UPDATE public.egress_management_operations AS operations
    SET "status" = 'COMMITTED'::public."ManagementState",
        "commitProofId" = p_stale_proof_id
    WHERE operations."id" = p_operation_id;
  END IF;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows IS DISTINCT FROM 1::pg_catalog.int8 THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;
  RETURN;
END;
$function$;
~~~

固定负例与守卫首错：

| p_case | seed | 固定 UPDATE | 预期首错 |
|---|---|---|---|
| wrong_old_status | FROZEN | status=COMMITTED、commitProofId=当前 proof | PZ001/invalid_commit_transition |
| null_proof | READY_FOR_COMMIT | 仅 status=COMMITTED，proof 列保持 NULL | PZ001/invalid_commit_transition |
| proof_only | READY_FOR_COMMIT | 仅 commitProofId=当前 proof | PZ001/invalid_commit_transition |
| stale_proof | READY_FOR_COMMIT | status=COMMITTED、commitProofId=持久 ORDINARY proof id | PZ001/proof_mismatch，且早于 FK |

未知 p_case、NULL 参数形状错误、stale_proof_id 缺失/多余或不能定位到持久 ORDINARY proof，均在发出 UPDATE 前固定报 PZ001/invalid_commit_transition。四个负例必须分开使用独立事务或 SAVEPOINT；预期守卫错误不应被包在函数内吞掉。

#### 4.18.7 MANAGEMENT_C 固定入口六、七：不可变差分与执行身份探针

这两个入口由 T 创建并持有，唯一登录 grantee 为 M。它们刻意以 current_user=T 发出 UPDATE，以验证 operations 守卫的首错顺序：immutable_probe 同时尝试合法窄转换和 normalization 差分，必须先报 invalid_commit_transition；identity_probe 只发合法窄转换，必须继续到 current_user 检查并报 identity_context。两者均不在函数内捕获异常。

~~~sql
CREATE FUNCTION public.b3_2_operation_fixture_immutable_probe(p_operation_id pg_catalog.uuid)
RETURNS pg_catalog.void
LANGUAGE plpgsql
VOLATILE
PARALLEL UNSAFE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_proof_id pg_catalog.uuid;
  v_proof_phase pg_catalog.text;
  v_proof_operation_id pg_catalog.uuid;
  v_proof_session_role pg_catalog.text;
  v_proof_writer_role pg_catalog.text;
  v_bound_operation_id pg_catalog.uuid;
  v_rows pg_catalog.int8;
BEGIN
  IF current_user IS DISTINCT FROM 'b3_2_table_owner'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
  END IF;
  IF session_user IS DISTINCT FROM 'b3_2_stage2_fixture'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'session_not_allowed';
  END IF;
  IF p_operation_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  SELECT proof."id", proof."phase", proof."operationId", proof."sessionRole", proof."writerRole"
  INTO v_proof_id, v_proof_phase, v_proof_operation_id, v_proof_session_role, v_proof_writer_role
  FROM public.egress_private_transaction_proofs AS proof
  WHERE proof."backendPid" = pg_catalog.pg_backend_pid()
    AND proof."transactionId" = pg_catalog.pg_current_xact_id();

  IF NOT FOUND
     OR v_proof_phase IS DISTINCT FROM 'MANAGEMENT_C'
     OR v_proof_operation_id IS DISTINCT FROM p_operation_id
     OR v_proof_session_role IS DISTINCT FROM session_user::pg_catalog.text
     OR v_proof_writer_role IS DISTINCT FROM 'b3_2_writer'::pg_catalog.text THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  SELECT operations."id"
  INTO v_bound_operation_id
  FROM public.egress_management_operations AS operations
  WHERE operations."id" = p_operation_id
    AND operations."initiatorLoginRole" = session_user::pg_catalog.text;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  UPDATE public.egress_management_operations AS operations
  SET "status" = 'COMMITTED'::public."ManagementState",
      "commitProofId" = v_proof_id,
      "normalization" = 2
  WHERE operations."id" = p_operation_id;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows IS DISTINCT FROM 1::pg_catalog.int8 THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;
  RETURN;
END;
$function$;

CREATE FUNCTION public.b3_2_operation_fixture_identity_probe(p_operation_id pg_catalog.uuid)
RETURNS pg_catalog.void
LANGUAGE plpgsql
VOLATILE
PARALLEL UNSAFE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_proof_id pg_catalog.uuid;
  v_proof_phase pg_catalog.text;
  v_proof_operation_id pg_catalog.uuid;
  v_proof_session_role pg_catalog.text;
  v_proof_writer_role pg_catalog.text;
  v_bound_operation_id pg_catalog.uuid;
  v_rows pg_catalog.int8;
BEGIN
  IF current_user IS DISTINCT FROM 'b3_2_table_owner'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
  END IF;
  IF session_user IS DISTINCT FROM 'b3_2_stage2_fixture'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'session_not_allowed';
  END IF;
  IF p_operation_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  SELECT proof."id", proof."phase", proof."operationId", proof."sessionRole", proof."writerRole"
  INTO v_proof_id, v_proof_phase, v_proof_operation_id, v_proof_session_role, v_proof_writer_role
  FROM public.egress_private_transaction_proofs AS proof
  WHERE proof."backendPid" = pg_catalog.pg_backend_pid()
    AND proof."transactionId" = pg_catalog.pg_current_xact_id();

  IF NOT FOUND
     OR v_proof_phase IS DISTINCT FROM 'MANAGEMENT_C'
     OR v_proof_operation_id IS DISTINCT FROM p_operation_id
     OR v_proof_session_role IS DISTINCT FROM session_user::pg_catalog.text
     OR v_proof_writer_role IS DISTINCT FROM 'b3_2_writer'::pg_catalog.text THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  SELECT operations."id"
  INTO v_bound_operation_id
  FROM public.egress_management_operations AS operations
  WHERE operations."id" = p_operation_id
    AND operations."initiatorLoginRole" = session_user::pg_catalog.text;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  UPDATE public.egress_management_operations AS operations
  SET "status" = 'COMMITTED'::public."ManagementState",
      "commitProofId" = v_proof_id
  WHERE operations."id" = p_operation_id;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows IS DISTINCT FROM 1::pg_catalog.int8 THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;
  RETURN;
END;
$function$;
~~~

两函数的 UPDATE 都只按 id 定位，不预先检查 status 或 commitProofId。immutable_probe 的 normalization=2 是固定正值差分；seed 固定 normalization=1，因而该差分可构造且不会先触发 normalization CHECK。identity_probe 不改变其他列，必须到守卫的 current_user 检查才失败。

#### 4.18.8 MANAGEMENT_C 固定入口八：终态优先探针

该入口由 T 创建后转移给 W，唯一登录 grantee 为 M。调用前要求当前 proof 与 operation 绑定；UPDATE 以 id、COMMITTED 状态和当前 commitProofId 作为目标条件，只改 status 为 FROZEN，不改 proof 列。目标行命中后，既有 foundation_history 触发器必须先因 OLD.status=COMMITTED 抛 P0001/immutable management operation。

~~~sql
CREATE FUNCTION public.b3_2_operation_fixture_terminal_probe(p_operation_id pg_catalog.uuid)
RETURNS pg_catalog.void
LANGUAGE plpgsql
VOLATILE
PARALLEL UNSAFE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_returned_status public."ManagementState";
  v_returned_proof_id pg_catalog.uuid;
  v_proof_id pg_catalog.uuid;
  v_proof_phase pg_catalog.text;
  v_proof_operation_id pg_catalog.uuid;
  v_proof_session_role pg_catalog.text;
  v_proof_writer_role pg_catalog.text;
  v_bound_operation_id pg_catalog.uuid;
  v_rows pg_catalog.int8;
BEGIN
  IF current_user IS DISTINCT FROM 'b3_2_writer'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'identity_context';
  END IF;
  IF session_user IS DISTINCT FROM 'b3_2_stage2_fixture'::pg_catalog.name THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'session_not_allowed';
  END IF;
  IF p_operation_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  SELECT proof."id", proof."phase", proof."operationId", proof."sessionRole", proof."writerRole"
  INTO v_proof_id, v_proof_phase, v_proof_operation_id, v_proof_session_role, v_proof_writer_role
  FROM public.egress_private_transaction_proofs AS proof
  WHERE proof."backendPid" = pg_catalog.pg_backend_pid()
    AND proof."transactionId" = pg_catalog.pg_current_xact_id();

  IF NOT FOUND
     OR v_proof_phase IS DISTINCT FROM 'MANAGEMENT_C'
     OR v_proof_operation_id IS DISTINCT FROM p_operation_id
     OR v_proof_session_role IS DISTINCT FROM session_user::pg_catalog.text
     OR v_proof_writer_role IS DISTINCT FROM 'b3_2_writer'::pg_catalog.text THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  SELECT operations."id"
  INTO v_bound_operation_id
  FROM public.egress_management_operations AS operations
  WHERE operations."id" = p_operation_id
    AND operations."initiatorLoginRole" = session_user::pg_catalog.text;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;

  RAISE NOTICE 'b32_a3_terminal_update_attempted';
  UPDATE public.egress_management_operations AS operations
  SET "status" = 'FROZEN'::public."ManagementState"
  WHERE operations."id" = p_operation_id
    AND operations."status" = 'COMMITTED'::public."ManagementState"
    AND operations."commitProofId" = v_proof_id
  RETURNING operations."status", operations."commitProofId"
    INTO v_returned_status, v_returned_proof_id;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows IS DISTINCT FROM 1::pg_catalog.int8
     OR v_returned_status IS DISTINCT FROM 'FROZEN'::public."ManagementState"
     OR v_returned_proof_id IS DISTINCT FROM v_proof_id THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'proof_mismatch';
  END IF;
  -- A returned row would itself disprove the terminal guard.
  RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'invalid_commit_transition';
END;
$function$;
~~~

同一 UPDATE 的 RETURNING 同时核对执行基数、状态和动态 proof。成功控制由 commit_probe 的 `b32_a3_commit_update_verified` 证明一行 COMMITTED 且 proof 一致。负例的顺序证据为 terminal_probe 的 `b32_a3_terminal_update_attempted`（固定 WHERE 已装配）、既有绑定函数内 `b32_a3_operations_terminal_guard_rejected` 后接四个实际匹配布尔值（目标关系、BEFORE ROW 绑定、W 执行者、M 登录），本用例必须全 true，继而 P0001。布尔值仅供固定 NOTICE 取证，不参加终态拒绝的分支选择。重复 commit_probe 只允许出现终态拒绝事件，不允许出现返回校验成功事件。terminal_probe 若返回任何行、得到零行、被 CHECK 报错或缺实际守卫事件，样本均失败。由可信驱动在事务外按物理连接代次、命令操作号和帧序号记录白名单 NOTICE，预查角色/绑定目录并保存期望身份符号、对象和步骤，不归档行值、ID、自由文本或服务器 CONTEXT。目标用例固定模板、无同周期其他 SQL，缺失或不明归属不收证。

其余 A3 负例按 §9.3 使用独立取证构建。与默认构建比较，守卫分支只在 `b32_guard_foundation()` 已选定的拒绝点插入固定枚举 NOTICE，使用上文四类匹配布尔值。入口入参错和零行分别在其固定入口的校验点取证；未登记诊断只在接收端造单项变异。表中 T 执行样本另校验 current_user 等于预登记的 T，W 匹配布尔值为 false；其余上下文期望 true。目标命中前没有该标志的错误一律为缺证。

| 用例 | 必须命中的拒绝点或入口结果 |
|---|---|
| wrong_old_status / null_proof / proof_only | 分独立用例，窄形态检查，condition 枚举分别取 OLD 不合、NEW proof 为空、NEW status 非 COMMITTED；不进入当前 proof 读取 |
| stale_proof | 当前 backend/xid proof 的 id 不等于 NEW.commitProofId；无 FK 首错 |
| immutable_probe | 非 status/commitProofId 差分分支；T/M 实际上下文，早于执行身份拒绝 |
| identity_probe | 数据与差分皆合法，current_user 非 W 分支；T/M 实际上下文 |
| 非法枚举或 stale 参数形状错 | 在 negative_probe 入参对应 RAISE 前记录固定入参拒绝枚举，固定 invalid_commit_transition；实际 UPDATE 派发和目标守卫事件为 0 |
| 零匹配 | 用真实 M 提交 READY seed；新事务建匹配的 MANAGEMENT_C proof，保持 READY/NULL，跳过 commit_probe，直接调用 terminal_probe。它的固定 UPDATE 按 COMMITTED 和动态 proof 过滤，ROW_COUNT=0。在 terminal_probe 的 GET DIAGNOSTICS 后记录固定零行事件，继而 PZ001/proof_mismatch，实际目标 guard 事件为 0。此独立用例回滚整个父事务 |
| 未登记诊断 | 用独立接收端同源负例送该步骤未登记的 PZ001 合成短消息（含合成敏感占位内容）；原首错步骤保留，输出只有 unrecognized_diagnostic 等登记字段，零原文、位置或服务器 CONTEXT |

取证构建按 §4.20.5 规则封存插点、差异和默认构建首错对照。前三条形态样本的 condition 以及零行/未登记诊断均只用固定枚举证据，禁止归档参数和原始消息。事务外按命令周期接纳在对应 ErrorResponse 前到达的 NOTICE；以同一 SQL 单元接收的事件核顺序，拒绝串线、重发或事后推断。

终态优先对照先在一个事务内由 commit_probe 使 READY 行变为 COMMITTED，再通过 SAVEPOINT 分别调用 terminal_probe 和重复 commit_probe，验证两者均由终态优先规则报 P0001。随后顶层 COMMIT 仍应由 proof deferred gate 报 PZ004/empty_plan 并整体回滚；该探针不构成合法 MANAGEMENT_C 提交路径。

#### 4.18.9 八个固定入口的 owner 与 ACL

以下八个函数均在 T 身份下创建。四个 T-owned 入口保持 T owner；四个 W-owned 入口按合同转移给 W。所有入口仅向 M 授 EXECUTE，不向 O、L、生产登录或 PUBLIC 授权。owner 的对象管理能力与普通 EXECUTE 分开记录；A2 仍须分别检查 proacl、has_function_privilege 和真实登录调用路径。

~~~sql
SET LOCAL ROLE b3_2_table_owner;

REVOKE ALL PRIVILEGES ON FUNCTION public.b3_2_operation_fixture_seed() FROM PUBLIC;
REVOKE ALL PRIVILEGES ON FUNCTION public.b3_2_operation_fixture_seed()
FROM b3_2_table_owner, b3_2_writer, b3_2_migrator, b3_2_stage2_ordinary_fixture,
     b3_2_stage2_fixture, b3_2_web, b3_2_worker, b3_2_adapter, b3_2_verifier, b3_2_fake_gateway;
GRANT EXECUTE ON FUNCTION public.b3_2_operation_fixture_seed() TO b3_2_stage2_fixture;

REVOKE ALL PRIVILEGES ON FUNCTION public.b3_2_operation_frozen_fixture_seed() FROM PUBLIC;
REVOKE ALL PRIVILEGES ON FUNCTION public.b3_2_operation_frozen_fixture_seed()
FROM b3_2_table_owner, b3_2_writer, b3_2_migrator, b3_2_stage2_ordinary_fixture,
     b3_2_stage2_fixture, b3_2_web, b3_2_worker, b3_2_adapter, b3_2_verifier, b3_2_fake_gateway;
GRANT EXECUTE ON FUNCTION public.b3_2_operation_frozen_fixture_seed() TO b3_2_stage2_fixture;

REVOKE ALL PRIVILEGES ON FUNCTION public.b3_2_operation_fixture_immutable_probe(pg_catalog.uuid) FROM PUBLIC;
REVOKE ALL PRIVILEGES ON FUNCTION public.b3_2_operation_fixture_immutable_probe(pg_catalog.uuid)
FROM b3_2_table_owner, b3_2_writer, b3_2_migrator, b3_2_stage2_ordinary_fixture,
     b3_2_stage2_fixture, b3_2_web, b3_2_worker, b3_2_adapter, b3_2_verifier, b3_2_fake_gateway;
GRANT EXECUTE ON FUNCTION public.b3_2_operation_fixture_immutable_probe(pg_catalog.uuid)
TO b3_2_stage2_fixture;

REVOKE ALL PRIVILEGES ON FUNCTION public.b3_2_operation_fixture_identity_probe(pg_catalog.uuid) FROM PUBLIC;
REVOKE ALL PRIVILEGES ON FUNCTION public.b3_2_operation_fixture_identity_probe(pg_catalog.uuid)
FROM b3_2_table_owner, b3_2_writer, b3_2_migrator, b3_2_stage2_ordinary_fixture,
     b3_2_stage2_fixture, b3_2_web, b3_2_worker, b3_2_adapter, b3_2_verifier, b3_2_fake_gateway;
GRANT EXECUTE ON FUNCTION public.b3_2_operation_fixture_identity_probe(pg_catalog.uuid)
TO b3_2_stage2_fixture;

-- 角色图为 L→T→W，T→W 是直接成员边；当前 owner T 直接执行 owner transfer，再 SET ROLE W 收敛 ACL。
ALTER FUNCTION public.b3_2_managec_proof_head_fixture(pg_catalog.uuid) OWNER TO b3_2_writer;
ALTER FUNCTION public.b3_2_operation_fixture_commit_probe(pg_catalog.uuid) OWNER TO b3_2_writer;
ALTER FUNCTION public.b3_2_operation_fixture_negative_probe(pg_catalog.uuid, pg_catalog.text, pg_catalog.uuid)
OWNER TO b3_2_writer;
ALTER FUNCTION public.b3_2_operation_fixture_terminal_probe(pg_catalog.uuid) OWNER TO b3_2_writer;

SET LOCAL ROLE b3_2_writer;

REVOKE ALL PRIVILEGES ON FUNCTION public.b3_2_managec_proof_head_fixture(pg_catalog.uuid) FROM PUBLIC;
REVOKE ALL PRIVILEGES ON FUNCTION public.b3_2_managec_proof_head_fixture(pg_catalog.uuid)
FROM b3_2_writer, b3_2_table_owner, b3_2_migrator, b3_2_stage2_ordinary_fixture,
     b3_2_stage2_fixture, b3_2_web, b3_2_worker, b3_2_adapter, b3_2_verifier, b3_2_fake_gateway;
GRANT EXECUTE ON FUNCTION public.b3_2_managec_proof_head_fixture(pg_catalog.uuid)
TO b3_2_stage2_fixture;

REVOKE ALL PRIVILEGES ON FUNCTION public.b3_2_operation_fixture_commit_probe(pg_catalog.uuid) FROM PUBLIC;
REVOKE ALL PRIVILEGES ON FUNCTION public.b3_2_operation_fixture_commit_probe(pg_catalog.uuid)
FROM b3_2_writer, b3_2_table_owner, b3_2_migrator, b3_2_stage2_ordinary_fixture,
     b3_2_stage2_fixture, b3_2_web, b3_2_worker, b3_2_adapter, b3_2_verifier, b3_2_fake_gateway;
GRANT EXECUTE ON FUNCTION public.b3_2_operation_fixture_commit_probe(pg_catalog.uuid)
TO b3_2_stage2_fixture;

REVOKE ALL PRIVILEGES ON FUNCTION public.b3_2_operation_fixture_negative_probe(pg_catalog.uuid, pg_catalog.text, pg_catalog.uuid)
FROM PUBLIC;
REVOKE ALL PRIVILEGES ON FUNCTION public.b3_2_operation_fixture_negative_probe(pg_catalog.uuid, pg_catalog.text, pg_catalog.uuid)
FROM b3_2_writer, b3_2_table_owner, b3_2_migrator, b3_2_stage2_ordinary_fixture,
     b3_2_stage2_fixture, b3_2_web, b3_2_worker, b3_2_adapter, b3_2_verifier, b3_2_fake_gateway;
GRANT EXECUTE ON FUNCTION public.b3_2_operation_fixture_negative_probe(pg_catalog.uuid, pg_catalog.text, pg_catalog.uuid)
TO b3_2_stage2_fixture;

REVOKE ALL PRIVILEGES ON FUNCTION public.b3_2_operation_fixture_terminal_probe(pg_catalog.uuid) FROM PUBLIC;
REVOKE ALL PRIVILEGES ON FUNCTION public.b3_2_operation_fixture_terminal_probe(pg_catalog.uuid)
FROM b3_2_writer, b3_2_table_owner, b3_2_migrator, b3_2_stage2_ordinary_fixture,
     b3_2_stage2_fixture, b3_2_web, b3_2_worker, b3_2_adapter, b3_2_verifier, b3_2_fake_gateway;
GRANT EXECUTE ON FUNCTION public.b3_2_operation_fixture_terminal_probe(pg_catalog.uuid)
TO b3_2_stage2_fixture;

RESET ROLE;
SET LOCAL ROLE b3_2_table_owner;
~~~

负例和正式入口共用唯一 M 登录 grantee；不新增临时角色、普通 helper 或可调用触发器函数。operation_fixture_seed/frozen_seed/immutable_probe/identity_probe 的 current_user=T；managec_proof_head/commit_probe/negative_probe/terminal_probe 的 current_user=W；所有入口的 session_user 必须为真实 M。

#### 4.18.10 调用图、权限闭集与首错矩阵

~~~text
M --EXECUTE--> b3_2_operation_fixture_seed [owner T, SECURITY DEFINER]
  --INSERT--> public.egress_management_operations
      --BEFORE INSERT--> public.b32_operation_insert_guard [owner T, INVOKER; set initiatorLoginRole=session_user]

M --EXECUTE--> b3_2_operation_frozen_fixture_seed [owner T, SECURITY DEFINER]
  --INSERT--> public.egress_management_operations
      --BEFORE INSERT--> public.b32_operation_insert_guard

M --EXECUTE--> b3_2_managec_proof_head_fixture [owner W, SECURITY DEFINER]
  --SELECT--> public.egress_management_operations [id/status/commitProofId]
  --SELECT--> public.egress_private_transaction_proofs [backendPid/transactionId/id]
  --INSERT--> public.egress_private_transaction_proofs
      --BEFORE INSERT--> public.b32_proof_insert_guard [owner T, INVOKER]
          --SELECT after login check--> operations [id/initiatorLoginRole] and registry
      --AFTER INSERT deferred--> public.b32_proof_commit_gate [owner W, SECURITY DEFINER]

M --EXECUTE--> b3_2_operation_fixture_commit_probe [owner W, SECURITY DEFINER]
  --SELECT--> current backend/xid proof [id/phase/operationId/sessionRole/writerRole]
  --SELECT--> bound operations row [id/initiatorLoginRole]
  --UPDATE operations(status,commitProofId)
      --BEFORE UPDATE foundation_history [existing binding -> revised b32_guard_foundation]

M --EXECUTE--> b3_2_operation_fixture_negative_probe [owner W, SECURITY DEFINER]
  --SELECT--> current backend/xid proof; bound operations row
  --SELECT--> prior ORDINARY proof only for stale_proof case
  --one static UPDATE branch -> revised b32_guard_foundation

M --EXECUTE--> b3_2_operation_fixture_immutable_probe [owner T, SECURITY DEFINER]
  --SELECT--> current backend/xid proof; bound operations row
  --UPDATE operations(status,commitProofId,normalization) -> revised b32_guard_foundation

M --EXECUTE--> b3_2_operation_fixture_identity_probe [owner T, SECURITY DEFINER]
  --SELECT--> current backend/xid proof; bound operations row
  --UPDATE operations(status,commitProofId) -> revised b32_guard_foundation

M --EXECUTE--> b3_2_operation_fixture_terminal_probe [owner W, SECURITY DEFINER]
  --SELECT--> current backend/xid proof; bound operations row
  --UPDATE operations(status) WHERE id + COMMITTED + current commitProofId
      -> revised b32_guard_foundation
~~~

W 的授权与实际读写按 §4.19.5 逐列对账。T-owned seed 通过表所有权插入 operations；T-owned 两个负探针通过表所有权 UPDATE。固定入口不直接写 plan/seal/consumption/finalization，不调用 ordinary `b3_2_ordinary_scope_helper(uuid)`，不新增 helper，不使用动态 SQL。

| 入口/路径 | 关键前置 | 预期结果或首错 |
|---|---|---|
| operation_fixture_seed | current_user=T、session_user=M | READY_FOR_COMMIT、commitProofId NULL、initiatorLoginRole=M |
| operation_frozen_fixture_seed | current_user=T、session_user=M | FROZEN、commitProofId NULL、initiatorLoginRole=M |
| operations INSERT 守卫负例 | T/M 正常上下文，分别仅错 schema、终态、status SQL NULL 或 commitProofId 非空；同源静态构造器 | PZ001/invalid_commit_transition，分别记 operation_insert_context／operation_insert_shape，早于约束；错执行者和登录仍各自优先 |
| operations 普通状态变化 | §4.18.2.1 的真实 L→W 四类差分及 FROZEN 两步反证 | PZ001/session_not_allowed；其他已入守卫的非法普通状态边 PZ001/invalid_commit_transition |
| managec_proof_head | 当前无 proof；操作状态为 READY/FROZEN 且来源为 M | 插入 MANAGEMENT_C proof；不改变 operation |
| commit_probe 首次 | 当前 MANAGEMENT_C proof 与 READY 行绑定 | 更新 status/commitProofId；恰一行 |
| commit_probe 重复 | 行已 COMMITTED | P0001/immutable management operation |
| negative_probe wrong_old_status | FROZEN 行 | PZ001/invalid_commit_transition |
| negative_probe null_proof | READY 行，commitProofId 留 NULL | PZ001/invalid_commit_transition |
| negative_probe proof_only | READY 行，只改 commitProofId | PZ001/invalid_commit_transition |
| negative_probe stale_proof | READY 行，commitProofId 指向持久 ORDINARY proof | PZ001/proof_mismatch，早于 FK |
| immutable_probe | 合法窄转换外另改 normalization=2 | PZ001/invalid_commit_transition，早于 current_user |
| identity_probe | 合法窄转换，current_user=T | PZ001/identity_context |
| terminal_probe | 当前事务内 operation 已 COMMITTED | P0001/immutable management operation |
| 顶层 COMMIT | MANAGEMENT_C proof 的 plan 为空 | PZ004/empty_plan，整个事务回滚 |

A2 需验证新增 operations INSERT guard 的 owner=T、SECURITY INVOKER、固定 search_path、tgtype=7、启用状态和零普通直接 EXECUTE；既有 foundation_history/foundation_no_truncate 仍各恰一个，且绑定 OID 不变。四张证据表各新增一个 tgtype=58 的 statement-level 守卫；registry 新增一个 tgtype=62 守卫。operations 不新增 BEFORE UPDATE 绑定，b32_guard_foundation 的 OID/owner/SECURITY/search_path/两个绑定保持不变，仅函数定义指纹按批准的窄差异更新。完整静态目录现见 §4.19；PG16.15 实际目录、ACL 与有效权限证据仍待执行。

#### 4.18.11 A3 正式 proof INSERT 守卫的错登录路径

v0.19 §9.3 的管理头变异使用原固定签名 `public.b3_2_managec_proof_head_fixture(pg_catalog.uuid)` 和已由 M 的 READY seed 提交的动态 operation ID。从干净基线独立测试 O、每个 P、L，使用实际认证连接。固定入口不预拦错登录。每例按以下顺序留证：

1. 错登录先用独立事务实际调用固定签名，必须 SQLSTATE/42501。用支持该登录的真实 CONNECT/public USAGE 基线确认此处拒绝在函数权限层，核正式签名及原 W→M ACL。
2. 在一次性独立实例，由原 L 会话在单独事务 `SET LOCAL ROLE b3_2_writer`，以 W 对该签名临授该例真实登录 EXECUTE 并提交。示例为 O，P 与 L 分别在各自实例替换 grantee。其他 ACL、角色边及表仍为基线。

~~~sql
BEGIN;
SET LOCAL ROLE b3_2_writer;
GRANT EXECUTE ON FUNCTION public.b3_2_managec_proof_head_fixture(pg_catalog.uuid)
  TO b3_2_stage2_ordinary_fixture;
RESET ROLE;
COMMIT;
~~~

3. 真实目标登录在全新连接和空父事务调用该函数，绑定已提交 READY ID。入参、W 身份、行形态和无既有 proof 均合法。INSERT 触发正式 `public.b32_proof_insert_guard()`，W 为 current_user、目标真实登录仍为 session_user。READY 行来源为 M，故此样本同时存在潜在来源错；必须先取得守卫的固定 `b32_a3_proof_insert_managec_login_rejected` 和 PZ001/session_not_allowed，无来源拒绝事件、无成功 proof。核配置的 NOTICE 可信接收点、正式绑定 tgrelid/tgfoid 与帧周期，回滚并核基线无新增 proof。正常对照以 M 对同形态 READY 调用，证明 guard 放行且同行绑定成立，再回滚。来源错单变量用 §4.20 的同源 BEFORE 守卫测试，M 通过登录门，唯一变化为预置来源字段，预期来源 NOTICE 和 PZ001/proof_mismatch/operation_source_mismatch，正式表无额外造数据路径。
4. 原 W 在独立事务对唯一目标登录执行对应 `REVOKE EXECUTE ON FUNCTION public.b3_2_managec_proof_head_fixture(pg_catalog.uuid) FROM b3_2_stage2_ordinary_fixture`（其他用例使用实际 grantee），重建真实连接后复测 SQLSTATE/42501，比较 ACL 基线并销毁。不得与 ORDINARY 专用 INSERT 探针临授重叠。A3 临时授权属于单例构建证据，生产候选和最终 ACL 的 M-only 不变。

#### 4.18.12 W2 交付核对与边界

- 已补齐 v0.19 §1.2 中八个 MANAGEMENT_C 固定入口函数体；签名、owner、唯一 M grantee 不变。
- 新增一个 T-owned INVOKER operations BEFORE INSERT trigger function 与一个绑定。
- 新增四张证据表的 statement-level UPDATE/DELETE/TRUNCATE 守卫及 registry 的 INSERT/UPDATE/DELETE/TRUNCATE 守卫，共六个新非内部绑定。
- 通过 CREATE OR REPLACE 就地替换既有 b32_guard_foundation() 的 operations 分支；保留原函数 OID、owner、SECURITY、search_path、foundation_history 与 foundation_no_truncate 两个绑定，不新增 operations BEFORE UPDATE 绑定。
- 新增的固定入口函数体共八个；新增触发器函数体一个；复用第一批 b32_reject_mutation()，未新增普通 helper。
- 本节的 SQL 经过 §5 的离线解析，PG16.15 的 CREATE FUNCTION、触发器绑定、ACL/有效权限与事务行为仍待验证。上述 SQL 仅为静态设计候选；A1–A7、A01–A13 与 PG16.15 实测仍未执行。A5/A6 静态规格分别在 §4.20/§4.21 完成，A2 完整静态 manifest 在 §4.19；现场目录、trigger-context、SAVEPOINT/deferred event 证据和预冻结预算仍待取得。



### 4.19 A2：阶段目录、约束与权限闭集

本节取代 §4.14.3.1 的 v0.14 子集清单。清单依据第一批隔离迁移 SQL、v0.2 精确 SQL 附录 v0.1、v0.15 §4.18 W2 候选逐项合并。静态预期为 **17 条 FK、68 个 PostgreSQL RI 内部触发器、40 个非内部触发器、24 个受控函数对象**。这是 A2 的完整静态目录候选，不是 PG16.15 实际目录结果；只有在一次性 PostgreSQL 16.15 实例中逐项查询并与此清单比对后，A2 才能通过。

#### 4.19.1 17 条外键完整清单

所有 17 条 FK 均为 MATCH SIMPLE、ON DELETE RESTRICT、ON UPDATE RESTRICT、NOT DEFERRABLE、INITIALLY IMMEDIATE、VALIDATED。不得把第一批 11 条与第二阶段 6 条拆开后只验证其中一个子集。

| # | constraint | referencing table / columns | referenced table / columns | MATCH | DELETE / UPDATE | deferrable / validated |
|---:|---|---|---|---|---|---|
| 1 | egress_management_scopes_operationId_fkey | egress_management_scopes(operationId) | egress_management_operations(id) | SIMPLE | RESTRICT / RESTRICT | false / true |
| 2 | egress_account_epochs_accountId_fkey | egress_account_epochs(accountId) | egress_accounts(id) | SIMPLE | RESTRICT / RESTRICT | false / true |
| 3 | egress_management_epochs_operationId_fkey | egress_management_epochs(operationId) | egress_management_operations(id) | SIMPLE | RESTRICT / RESTRICT | false / true |
| 4 | egress_management_epochs_accountId_epoch_fkey | egress_management_epochs(accountId, epoch) | egress_account_epochs(accountId, epoch) | SIMPLE | RESTRICT / RESTRICT | false / true |
| 5 | egress_natural_key_tombstones_kind_key_fkey | egress_natural_key_tombstones(kind, key) | egress_natural_keys(kind, key) | SIMPLE | RESTRICT / RESTRICT | false / true |
| 6 | egress_permits_accountId_epoch_fkey | egress_permits(accountId, epoch) | egress_account_epochs(accountId, epoch) | SIMPLE | RESTRICT / RESTRICT | false / true |
| 7 | egress_acceptances_requestId_accountId_epoch_fkey | egress_acceptances(requestId, accountId, epoch) | egress_permits(requestId, accountId, epoch) | SIMPLE | RESTRICT / RESTRICT | false / true |
| 8 | egress_recipient_fences_requestId_fkey | egress_recipient_fences(requestId) | egress_permits(requestId) | SIMPLE | RESTRICT / RESTRICT | false / true |
| 9 | egress_management_audit_operationId_fkey | egress_management_audit(operationId) | egress_management_operations(id) | SIMPLE | RESTRICT / RESTRICT | false / true |
| 10 | egress_management_evidence_operationId_fkey | egress_management_evidence(operationId) | egress_management_operations(id) | SIMPLE | RESTRICT / RESTRICT | false / true |
| 11 | egress_evidence_verifications_evidenceId_fkey | egress_evidence_verifications(evidenceId) | egress_management_evidence(id) | SIMPLE | RESTRICT / RESTRICT | false / true |
| 12 | b32_proof_operation_fkey | egress_private_transaction_proofs(operationId) | egress_management_operations(id) | SIMPLE | RESTRICT / RESTRICT | false / true |
| 13 | b32_operations_commit_proof_fkey | egress_management_operations(id, commitProofId) | egress_private_transaction_proofs(operationId, id) | SIMPLE | RESTRICT / RESTRICT | false / true |
| 14 | b32_plan_proof_fkey | egress_private_write_set_items(proofId) | egress_private_transaction_proofs(id) | SIMPLE | RESTRICT / RESTRICT | false / true |
| 15 | b32_seal_proof_fkey | egress_private_write_set_seals(proofId) | egress_private_transaction_proofs(id) | SIMPLE | RESTRICT / RESTRICT | false / true |
| 16 | b32_consumption_plan_fkey | egress_private_write_consumptions(proofId, ordinal) | egress_private_write_set_items(proofId, ordinal) | SIMPLE | RESTRICT / RESTRICT | false / true |
| 17 | b32_finalization_plan_fkey | egress_private_write_finalizations(proofId, ordinal) | egress_private_write_set_items(proofId, ordinal) | SIMPLE | RESTRICT / RESTRICT | false / true |

第 13 条是复合 FK (operations.id, operations.commitProofId) → (proof.operationId, proof.id)。commitProofId 为 NULL 时，MATCH SIMPLE 不检查该 FK；这不替代 operations BEFORE UPDATE 守卫对 COMMITTED 转换的 proof 核验。第 16、17 条引用 plan 的 (proofId, ordinal) 唯一键；planId 不是这两条 FK 的引用列。所有约束必须在目录中 convalidated=true，不得用 NOT VALID 或仅存在约束名的弱化状态替代。

#### 4.19.2 68 个 RI 内部触发器的逐表计数

每条 NOT DEFERRABLE FK 预期生成四个 tgisinternal=true RI 触发器：referencing 侧 AFTER ROW INSERT / UPDATE 两个检查触发器，referenced 侧 AFTER ROW DELETE / UPDATE 两个 RESTRICT 触发器。预期函数分别为 RI_FKey_check_ins、RI_FKey_check_upd、RI_FKey_restrict_del、RI_FKey_restrict_upd；事件 tgtype 分别为 5、17、9、17。全部 tgenabled='O'、tgdeferrable=false、tginitdeferred=false，每个 tgconstraint 必须指向对应 FK 的 pg_constraint.oid。

| relation | referencing-side RI | referenced-side RI | expected total |
|---|---:|---:|---:|
| egress_private_transaction_proofs | 2（proof_operation） | 6（operations_commit_proof、plan_proof、seal_proof） | 8 |
| egress_private_write_set_items | 2（plan_proof） | 4（consumption_plan、finalization_plan） | 6 |
| egress_private_write_set_seals | 2（seal_proof） | 0 | 2 |
| egress_private_write_consumptions | 2（consumption_plan） | 0 | 2 |
| egress_private_write_finalizations | 2（finalization_plan） | 0 | 2 |
| egress_management_operations | 2（operations_commit_proof） | 10（scopes_operation、management_epochs_operation、audit_operation、evidence_operation、proof_operation） | 12 |
| egress_management_scopes | 2（scopes_operation） | 0 | 2 |
| egress_accounts | 0 | 2（account_epochs_account） | 2 |
| egress_account_epochs | 2（account_epochs_account） | 4（management_epochs_account_epoch、permits_account_epoch） | 6 |
| egress_management_epochs | 4（management_epochs_operation、management_epochs_account_epoch） | 0 | 4 |
| egress_natural_keys | 0 | 2（natural_key_tombstones_kind_key） | 2 |
| egress_natural_key_tombstones | 2（natural_key_tombstones_kind_key） | 0 | 2 |
| egress_permits | 2（permits_account_epoch） | 4（acceptances_request、recipient_fences_request） | 6 |
| egress_acceptances | 2（acceptances_request） | 0 | 2 |
| egress_recipient_fences | 2（recipient_fences_request） | 0 | 2 |
| egress_management_audit | 2（audit_operation） | 0 | 2 |
| egress_management_evidence | 2（evidence_operation） | 2（evidence_verifications_evidence） | 4 |
| egress_evidence_verifications | 2（evidence_verifications_evidence） | 0 | 2 |
| **合计** | **34** | **34** | **68** |

按约束核验必须同时满足：17 个 FK 各恰有 4 个 RI trigger；每个 FK 在 conrelid 侧恰有 2 个，在 confrelid 侧恰有 2 个；总数恰为 68。不得仅用 count(*)=68 作为通过条件，因为错误的 4+0、3+1 分布也可能碰巧得到总数。

#### 4.19.3 40 个非内部触发器完整清单

第一批动态创建的 24 个非内部触发器必须全部保留：8 个历史表各有 foundation_history 与 foundation_no_truncate；8 个不可变表各有 immutable_evidence。第二阶段既有 10 个非内部触发器、W2 新增 6 个，合计 40 个。

| # | relation | trigger name | function | event / level | tgtype | deferred |
|---:|---|---|---|---|---:|---|
| 1 | egress_management_operations | foundation_history | b32_guard_foundation | BEFORE UPDATE OR DELETE / ROW | 27 | no |
| 2 | egress_management_operations | foundation_no_truncate | b32_reject_mutation | BEFORE TRUNCATE / STATEMENT | 34 | no |
| 3 | egress_account_epochs | foundation_history | b32_guard_foundation | BEFORE UPDATE OR DELETE / ROW | 27 | no |
| 4 | egress_account_epochs | foundation_no_truncate | b32_reject_mutation | BEFORE TRUNCATE / STATEMENT | 34 | no |
| 5 | egress_management_scopes | foundation_history | b32_guard_foundation | BEFORE UPDATE OR DELETE / ROW | 27 | no |
| 6 | egress_management_scopes | foundation_no_truncate | b32_reject_mutation | BEFORE TRUNCATE / STATEMENT | 34 | no |
| 7 | egress_management_epochs | foundation_history | b32_guard_foundation | BEFORE UPDATE OR DELETE / ROW | 27 | no |
| 8 | egress_management_epochs | foundation_no_truncate | b32_reject_mutation | BEFORE TRUNCATE / STATEMENT | 34 | no |
| 9 | egress_permits | foundation_history | b32_guard_foundation | BEFORE UPDATE OR DELETE / ROW | 27 | no |
| 10 | egress_permits | foundation_no_truncate | b32_reject_mutation | BEFORE TRUNCATE / STATEMENT | 34 | no |
| 11 | egress_acceptances | foundation_history | b32_guard_foundation | BEFORE UPDATE OR DELETE / ROW | 27 | no |
| 12 | egress_acceptances | foundation_no_truncate | b32_reject_mutation | BEFORE TRUNCATE / STATEMENT | 34 | no |
| 13 | egress_accounts | foundation_history | b32_guard_foundation | BEFORE UPDATE OR DELETE / ROW | 27 | no |
| 14 | egress_accounts | foundation_no_truncate | b32_reject_mutation | BEFORE TRUNCATE / STATEMENT | 34 | no |
| 15 | egress_natural_keys | foundation_history | b32_guard_foundation | BEFORE UPDATE OR DELETE / ROW | 27 | no |
| 16 | egress_natural_keys | foundation_no_truncate | b32_reject_mutation | BEFORE TRUNCATE / STATEMENT | 34 | no |
| 17 | egress_fixed_gate | immutable_evidence | b32_reject_mutation | BEFORE UPDATE OR DELETE OR TRUNCATE / STATEMENT | 58 | no |
| 18 | egress_management_evidence | immutable_evidence | b32_reject_mutation | BEFORE UPDATE OR DELETE OR TRUNCATE / STATEMENT | 58 | no |
| 19 | egress_evidence_verifications | immutable_evidence | b32_reject_mutation | BEFORE UPDATE OR DELETE OR TRUNCATE / STATEMENT | 58 | no |
| 20 | egress_management_audit | immutable_evidence | b32_reject_mutation | BEFORE UPDATE OR DELETE OR TRUNCATE / STATEMENT | 58 | no |
| 21 | egress_natural_key_tombstones | immutable_evidence | b32_reject_mutation | BEFORE UPDATE OR DELETE OR TRUNCATE / STATEMENT | 58 | no |
| 22 | egress_transcription_settlements | immutable_evidence | b32_reject_mutation | BEFORE UPDATE OR DELETE OR TRUNCATE / STATEMENT | 58 | no |
| 23 | egress_pending_inbound | immutable_evidence | b32_reject_mutation | BEFORE UPDATE OR DELETE OR TRUNCATE / STATEMENT | 58 | no |
| 24 | egress_private_transaction_proofs | immutable_evidence | b32_reject_mutation | BEFORE UPDATE OR DELETE OR TRUNCATE / STATEMENT | 58 | no |
| 25 | egress_private_transaction_proofs | b32_proof_insert_guard | b32_proof_insert_guard | BEFORE INSERT / ROW | 7 | no |
| 26 | egress_private_transaction_proofs | b32_proof_commit_gate | b32_proof_commit_gate | AFTER INSERT / ROW, CONSTRAINT | 5 | INITIALLY DEFERRED |
| 27 | egress_private_write_set_items | b32_plan_insert_guard | b32_plan_insert_guard | BEFORE INSERT / ROW | 7 | no |
| 28 | egress_private_write_set_seals | b32_seal_insert_guard | b32_seal_insert_guard | BEFORE INSERT / ROW | 7 | no |
| 29 | egress_private_write_consumptions | b32_consumption_insert_guard | b32_consumption_insert_guard | BEFORE INSERT / ROW | 7 | no |
| 30 | egress_private_write_finalizations | b32_finalization_insert_guard | b32_finalization_insert_guard | BEFORE INSERT / ROW | 7 | no |
| 31 | b32_synthetic_protected_rows | b32_synthetic_before_guard | b32_synthetic_before_guard | BEFORE INSERT OR UPDATE OR DELETE / ROW | 31 | no |
| 32 | b32_synthetic_protected_rows | b32_synthetic_after_verifier | b32_synthetic_after_verifier | AFTER INSERT OR UPDATE OR DELETE / ROW | 29 | no |
| 33 | b32_synthetic_protected_rows_alt | b32_synthetic_before_guard | b32_synthetic_before_guard | BEFORE INSERT OR UPDATE OR DELETE / ROW | 31 | no |
| 34 | b32_synthetic_protected_rows_alt | b32_synthetic_after_verifier | b32_synthetic_after_verifier | AFTER INSERT OR UPDATE OR DELETE / ROW | 29 | no |
| 35 | egress_private_write_set_items | immutable_evidence | b32_reject_mutation | BEFORE UPDATE OR DELETE OR TRUNCATE / STATEMENT | 58 | no |
| 36 | egress_private_write_set_seals | immutable_evidence | b32_reject_mutation | BEFORE UPDATE OR DELETE OR TRUNCATE / STATEMENT | 58 | no |
| 37 | egress_private_write_consumptions | immutable_evidence | b32_reject_mutation | BEFORE UPDATE OR DELETE OR TRUNCATE / STATEMENT | 58 | no |
| 38 | egress_private_write_finalizations | immutable_evidence | b32_reject_mutation | BEFORE UPDATE OR DELETE OR TRUNCATE / STATEMENT | 58 | no |
| 39 | b3_2_version_registry | immutable_version_registry | b32_reject_mutation | BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE / STATEMENT | 62 | no |
| 40 | egress_management_operations | b32_operation_insert_guard | b32_operation_insert_guard | BEFORE INSERT / ROW | 7 | no |

每个非内部触发器须逐字段符合 §4.19.6。#26 的 tgconstraint 必须等于按 proof 与精确约束身份解析的 OID，两个延迟位均为 true；其余绑定 tgconstraint=0，延迟位为 false。40 个非内部触发器加 68 个 FK RI 内部触发器，预期 public 受控关系的绑定总量为 108。其他 schema 与系统基线单列，108 不作全库计数。不得把 68 个 RI 触发器混入非内部触发器计数。

#### 4.19.4 24 个受控函数对象与权限闭集

| 类别 | 函数 | owner | SECURITY | 固定 search_path | 普通直接 EXECUTE grantee |
|---|---|---|---|---|---|
| 第一批触发器函数 | b32_guard_foundation | T | INVOKER | pg_catalog | 显式非 NULL 的 {b3_2_table_owner=X/b3_2_table_owner}，非 grantable，保留原 OID 和 raw ACL |
| 第一批触发器函数 | b32_reject_mutation | T | INVOKER | pg_catalog | 显式非 NULL 的 {b3_2_table_owner=X/b3_2_table_owner}，非 grantable，既有 REVOKE PUBLIC 不改变此期望 |
| 第二阶段内部 helper | b3_2_ordinary_scope_helper(uuid) → TABLE(int8,xid,xid,xid)，参数与列序见 §3 | T | DEFINER | pg_catalog, pg_temp | W only |
| ORDINARY 固定入口 | b3_2_ordinary_proof_head_fixture | W | DEFINER | pg_catalog, pg_temp | O only |
| ORDINARY 固定入口 | b3_2_ordinary_prepare_fixture | W | DEFINER | pg_catalog, pg_temp | O only |
| ORDINARY 固定入口 | b3_2_ordinary_seal_fixture | W | DEFINER | pg_catalog, pg_temp | O only |
| ORDINARY 固定入口 | b3_2_ordinary_execute_fixture | W | DEFINER | pg_catalog, pg_temp | O only |
| 第二阶段触发器函数 | b32_proof_insert_guard | T | INVOKER | pg_catalog, pg_temp | 无 |
| 第二阶段触发器函数 | b32_plan_insert_guard | T | INVOKER | pg_catalog, pg_temp | 无 |
| 第二阶段触发器函数 | b32_seal_insert_guard | T | INVOKER | pg_catalog, pg_temp | 无 |
| 第二阶段触发器函数 | b32_synthetic_before_guard | T | INVOKER | pg_catalog, pg_temp | 无 |
| 第二阶段触发器函数 | b32_consumption_insert_guard | T | INVOKER | pg_catalog, pg_temp | 无 |
| 第二阶段触发器函数 | b32_synthetic_after_verifier | T | INVOKER | pg_catalog, pg_temp | 无 |
| 第二阶段触发器函数 | b32_finalization_insert_guard | T | INVOKER | pg_catalog, pg_temp | 无 |
| 第二阶段触发器函数 | b32_proof_commit_gate | W | DEFINER | pg_catalog, pg_temp | 无 |
| W2 触发器函数 | b32_operation_insert_guard | T | INVOKER | pg_catalog, pg_temp | 无 |
| MANAGEMENT_C 固定入口 | b3_2_operation_fixture_seed | T | DEFINER | pg_catalog, pg_temp | M only |
| MANAGEMENT_C 固定入口 | b3_2_operation_frozen_fixture_seed | T | DEFINER | pg_catalog, pg_temp | M only |
| MANAGEMENT_C 固定入口 | b3_2_managec_proof_head_fixture | W | DEFINER | pg_catalog, pg_temp | M only |
| MANAGEMENT_C 固定入口 | b3_2_operation_fixture_commit_probe | W | DEFINER | pg_catalog, pg_temp | M only |
| MANAGEMENT_C 固定入口 | b3_2_operation_fixture_negative_probe | W | DEFINER | pg_catalog, pg_temp | M only |
| MANAGEMENT_C 固定入口 | b3_2_operation_fixture_immutable_probe | T | DEFINER | pg_catalog, pg_temp | M only |
| MANAGEMENT_C 固定入口 | b3_2_operation_fixture_identity_probe | T | DEFINER | pg_catalog, pg_temp | M only |
| MANAGEMENT_C 固定入口 | b3_2_operation_fixture_terminal_probe | W | DEFINER | pg_catalog, pg_temp | M only |

全体 24 个函数均预期 provolatile='v'、proparallel='u'。除上表标注的固定 grantee 外，不得有 PUBLIC、L、O、M、W、T、迁移登录或任何生产登录的普通直接 EXECUTE。T/W 作为 owner 的固有管理能力不等于普通 ACL grant；A2 必须同时检查 proacl 的直接授权集合和 has_function_privilege 的有效权限。所有 T-created/W-owned 函数的 owner 转移由 T 执行：角色图为 L→T→W，T→W 是直接成员边；L 不存在直连 W 成员边。

#### 4.19.5 十张受保护关系的 ACL 闭集

以 v0.19 §5.2–5.3 和精确 SQL v0.1 §6 为授权来源。public 十表均由 T 持有，显式业务授权的 grantor 均为 T，授权项无 grant option。下表列标识均为精确大小写；“同 SELECT”表示同一完整列集合。

| 关系 | W SELECT | W INSERT | W UPDATE | W 表级特例 | L 表级 |
|---|---|---|---|---|---|
| egress_fixed_gate | 无 | 无 | 无 | 无 | SELECT |
| egress_management_operations | id, status, commitProofId, initiatorLoginRole | 无 | status, commitProofId | 无 | SELECT |
| egress_private_transaction_proofs | id, backendPid, transactionId, operationId, phase, sessionRole, writerRole, createdAt, projectionVersion, digestVersion, proofSchemaVersion, rowIdEncodingVersion, fixtureTargets | id, operationId, phase, fixtureTargets | 无 | 无 | SELECT |
| egress_private_write_set_items | proofId, ordinal, tableId, action, rowId, operationId, oldRowExisted, beforeImageVersion, oldKey, oldDigest, newKey, newDigest, projectionVersion, digestVersion, rowIdEncodingVersion, newPayload | 同 SELECT | 无 | 无 | 无 |
| egress_private_write_set_seals | proofId, planCount, planDigest, digestVersion, sealDigestAlgorithmVersion, sealedAt | 同 SELECT | 无 | 无 | 无 |
| egress_private_write_consumptions | proofId, ordinal, tableId, rowId, action, operationId, oldDigest, newDigest, projectionVersion, digestVersion, consumedAt | 同 SELECT | 无 | 无 | 无 |
| egress_private_write_finalizations | proofId, ordinal, tableId, rowId, action, actualDigest, rowExists, projectionVersion, digestVersion, finalizedAt | 同 SELECT | 无 | 无 | 无 |
| b3_2_version_registry | kind, version, implementation | 无 | 无 | 无 | 无 |
| b32_synthetic_protected_rows | id, payload, version | 同 SELECT | payload, version | DELETE | 无 |
| b32_synthetic_protected_rows_alt | id, payload, version | 同 SELECT | payload, version | DELETE | 无 |

同一迁移事务由 T 在七张新表各自 CREATE TABLE 后立即逐表 REVOKE L SELECT，执行精确 SQL v0.1 §6.1–6.4 的列级 GRANT。以下明列本轮勘误 proof 的两条 SQL；它们与精确 SQL v0.1 §6.2 相同，每条在迁移序列内只执行一次。

~~~sql
GRANT SELECT ("id", "backendPid", "transactionId", "operationId", "phase",
  "sessionRole", "writerRole", "createdAt", "projectionVersion", "digestVersion",
  "proofSchemaVersion", "rowIdEncodingVersion", "fixtureTargets")
  ON TABLE public.egress_private_transaction_proofs TO b3_2_writer;
GRANT INSERT ("id", "operationId", "phase", "fixtureTargets")
  ON TABLE public.egress_private_transaction_proofs TO b3_2_writer;
~~~

**系统列与列权限。** 普通 heap 的 [系统属性登记](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/catalog/heap.c#L866-L879) · [xmin 属性](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/catalog/heap.c#L156-L168) · [负属性号](https://github.com/postgres/postgres/blob/REL_16_15/src/include/access/sysattr.h#L18-L27) 表明 xmin 是 attnum 为 −2 的系统属性。[get_attnum](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/utils/cache/lsyscache.c#L955-L972) 按关系和属性名取得 attnum。[expand_col_privileges](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/catalog/aclchk.c#L1572-L1603) 在查找返回 InvalidAttrNumber 时报告 undefined_column，其他属性号按下界偏移后检查范围。因此不能从 xmin 是系统列推出授权必报 undefined_column。R2 按最小权限不授系统列直接 ACL，实际权限语义待 PG16.15 核验。

同回滚域读取唯一改由 §3 的 T-owned `b3_2_ordinary_scope_helper(uuid)` 承担。W 不获得 proof、plan、seal、consumption、finalization 五表的表级 SELECT，不获得系统列直接 ACL；W 仅通过 helper 的 W-only EXECUTE 取得当前 O/backend/xid/ORDINARY proof 的 ordinal 与三个 xid。helper 由 T 作为表属主读取系统列，并以固定参数、固定关系、固定调用深度及 proof 当前事务绑定限制输出范围。

在受控十张业务关系上，系统列直接 ACL 全部期望为空；W 仅保留上表列清单的业务列权限，全部系统列写权限仍为零（O/M/P 同样为零）。T 的表级权与 L 对旧表的既有表级 SELECT 另行核。A2 必须验证 helper 直接 EXECUTE 仅授 W、O/M/P/L/PUBLIC 无普通 EXECUTE、W 对 proof、plan、seal、consumption、finalization 五表无表级 SELECT，且实际 gate 调用只能读取当前 proof 的 helper 输出。

**直接 ACL 全量投影。** 同一已冻结 public 表目录中按上表物化 10 个 (schema,relation) 键，按 attnum 读全用户列和系统属性，核列与精确 SQL v0.1／第一批 DDL 的形状。以下 `$1::text[]` 只接受上表十个精确关系短名，先验证输入十个唯一名称。输出有 `MISSING` 即拒，TABLE/COLUMN 行先比对象身份和原 ACL 的 NULL/空/非空态，再按 (relation OID, attnum、privilege_type、grantee、grantor、is_grantable) 多重集双向比较。T 的对象默认项按 PG16 对象类型展开；列默认 ACL 为空，不用表级 ACL 替代。若 aclitem 有未登记角色 OID，保留原值并拒绝。

~~~sql
WITH wanted AS (
  SELECT name FROM pg_catalog.unnest($1::pg_catalog.text[]) AS x(name)
),
rels AS (
  SELECT w.name, c.oid, c.relowner, c.relacl
  FROM wanted AS w
  LEFT JOIN pg_catalog.pg_class AS c
    ON c.relnamespace = 'public'::pg_catalog.regnamespace AND c.relname = w.name
),
objects AS (
  SELECT r.name, r.oid, r.relowner, NULL::pg_catalog.int2 AS attnum,
         NULL::pg_catalog.name AS attname, r.relacl AS raw_acl,
         CASE WHEN r.oid IS NULL THEN 'MISSING' ELSE 'TABLE' END AS scope
  FROM rels AS r
  UNION ALL
  SELECT r.name, r.oid, r.relowner, a.attnum, a.attname, a.attacl, 'COLUMN'
  FROM rels AS r
  JOIN pg_catalog.pg_attribute AS a ON a.attrelid = r.oid
  WHERE a.attnum <> 0 AND NOT a.attisdropped
)
SELECT o.name, o.oid AS relation_oid, o.relowner, o.scope, o.attnum, o.attname,
       o.raw_acl IS NULL AS acl_is_null, pg_catalog.cardinality(o.raw_acl) AS acl_size,
       x.privilege_type, x.grantee, x.grantor, x.is_grantable
FROM objects AS o
LEFT JOIN LATERAL pg_catalog.aclexplode(
  CASE WHEN o.scope = 'TABLE' THEN COALESCE(o.raw_acl, pg_catalog.acldefault('r', o.relowner))
       ELSE o.raw_acl END
) AS x ON true
ORDER BY o.name, o.attnum NULLS FIRST, x.grantee, x.grantor, x.privilege_type, x.is_grantable;
~~~

**期望直接条目与有效权限。** TABLE 期望 T→T 的七种普通权限（SELECT、INSERT、UPDATE、DELETE、TRUNCATE、REFERENCES、TRIGGER），普通 owner 默认 aclitem 的 grantable=false，所有权的隐式 grant option 从有效权限另验；再按表加 T→L SELECT 或 T→W DELETE。COLUMN 期望仅上表定义的 T→W SELECT/INSERT/UPDATE，按列逐项。其余授权为零，包括 PUBLIC（grantee=0）、O/M/P、授给陌生角色或 PUBLIC 的传播。用上述查询返回的对象键生成全量笛卡尔断言：

- 对每张表、每个 L/T/W/O/M/P 实际角色 OID、七个表权限词分别执行 `has_table_privilege(role_oid, relation_oid, privilege)` 与 `… privilege || ' WITH GRANT OPTION'`；表上的 T 全部 true，L/W 仅按例外为 true，非属主 grant option 全 false。
- 对每个 attnum 和同一角色全集、SELECT/INSERT/UPDATE/REFERENCES 分别执行 `has_column_privilege(role_oid, relation_oid, attnum, privilege)` 及 WITH GRANT OPTION。期望为所属表级权限或该列直接权限，T 源自所有权，L 可读既有表所有列，包含 proof 新八列及 operations 新两列。W 对 fixed_gate 全零，proof.fixtureTargets 的 SELECT 和 INSERT 均 true，synthetic 的 id UPDATE=false。
- 原 L 登录分测 current_user=L、SET LOCAL ROLE T、RESET ROLE 后 SET LOCAL ROLE W，session_user 全为 L；O/M/P 均用真实登录验证无绕行。有效权限为 true 仍需直接 ACL 和成员图符合清单。公开权限从直接项与有效角色矩阵联合断言。
- 逐对象从 `pg_default_acl` 读 `defaclrole,defaclnamespace,defaclobjtype,defaclacl` 并展开 grantee/grantor/grantable，完整双向对照 bootstrap。T 全局 TABLE 默认 T owner 权限及 L SELECT；T/W 的全局 FUNCTION 默认无 PUBLIC EXECUTE；其余按合同置备锁定，禁止新增 schema 局部项或属性漂移。建表前、建成后撤前、撤后及最终提交态分别取证，证明默认项本身未变。
- 负例逐一变异额外列/表权限、错 grantor、额外 grantee、PUBLIC、grantable、未撤 L 和继承路径；每例须在对应对象的 ACL/角色闭集拒收。真实 DML/读拒绝、权限首错和 §5.4 深度守卫另走 A1/A3，ACL 查询本身只证明目录与有效权限。

**系统属性比较器。** 对十张普通 heap 各以 -1 至 -6 对应 ctid、xmin、cmin、xmax、cmax、tableoid，按独立参考目录生成属性、类型、attisdropped、原始 attacl（正常 NULL，显式空数组另态）和有效权限矩阵。原始槽保留所有非零 attnum，意外 dropped 先拒绝。直接授权展开为空，W 对五表系统属性 SELECT 为假，T 的有效权及 L 的旧表读取按表权另验。正数业务列另计，§4.19.8 的正号列投影只核业务 collation。独立目录回放在负号行注入 W SELECT、错 grantor、grant option、缺行或多行，即使业务列计数相同也拒绝。禁止向正式表加权取证。

#### 4.19.6 A2 目录闭集查询与比较

所有 A2 SQL 使用专用隔离验收的同一冻结目录，固定 `search_path=pg_catalog`，连接角色按原迁移或验证阶段登记。查询先采实际全集，再构造期望集合。实际或期望重复键、解析失败、缺项、多项或字段不相等均报目录不符。比较器按同一数据库实例的 OID 核绑定与前后延续，跨实例以限定对象身份、完整定义和依赖配对。禁止直接套用另一实例的数值 OID。新对象的实例 OID 在相应 CREATE 后根据独立期望键唯一绑定并封存，结尾重验；第一批对象以 prefix 快照的 OID 核延续。

**FK 和业务约束身份。** §4.19.1 的 17 行定义 `(conrelid,conname)` 的期望键；schema 均 public。沿其两侧关系与顺序列名解析 OID 和 attnum，再按下表独立解析引用索引 OID。第 8 条按 permits 主键引用；第 7 条按 permits 三列唯一索引引用。每个索引必须属于对应父表，为有效、就绪、存活、立即的非部分唯一 B-tree 索引，键列顺序与该 FK 父列完全一致、无表达式/INCLUDE。索引的 opclass/collation/完整定义和 PK/UK 依赖按第一批或精确 SQL v0.1 §5 核对；比较核心等值操作符三数组并对齐每列类型与索引 operator family。

| FK 序号（§4.19.1） | public 引用索引身份 |
|---|---|
| 1、3、9、10、12 | egress_management_operations_pkey |
| 2 | egress_accounts_pkey |
| 4、6 | egress_account_epochs_pkey |
| 5 | egress_natural_keys_pkey |
| 7 | egress_permits_requestId_accountId_epoch_key |
| 8 | egress_permits_pkey |
| 11 | egress_management_evidence_pkey |
| 13 | b32_proof_operation_id_key |
| 14、15 | egress_private_transaction_proofs_pkey |
| 16、17 | egress_private_write_set_items_pkey |

实际查询枚举所有非系统 schema 的约束，由比较器分别走 §4.19.1、§4.19.9 与本节业务约束断言。FK 另核 conparentid=0、coninhcount=0、conislocal=true、connoinherit=true、contypid=0、confdelsetcols/conexclop 为 SQL NULL，等值操作符来自冻结 PG16.15 核心清单。排除不存在的索引或无法解析的 OID。proof 业务约束另以 (public proof 关系 OID, b32_proof_commit_gate, contype=t) 唯一解析；其 connamespace=public，validated/deferrable/deferred/islocal/noinherit=true，parent/domain/index/referenced relation 均为 0，coninhcount=0，conkey/confkey 为 NULL，约束和触发器依赖关系按 PG16.15 置备快照核对。所有目录键按名与 OID 双向解析。依据 [PG16 约束目录](https://www.postgresql.org/docs/16/catalog-pg-constraint.html) 与 [约束触发器的 pg_constraint 登记](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/commands/trigger.c#L806-L845)。

~~~sql
SELECT c.oid, n.nspname, c.conname, c.contype, c.conrelid, c.confrelid,
       c.conkey, c.confkey, c.conindid, c.connamespace, c.contypid,
       c.confmatchtype, c.confdeltype, c.confupdtype, c.confdelsetcols,
       c.condeferrable, c.condeferred, c.convalidated,
       c.conparentid, c.conislocal, c.coninhcount, c.connoinherit,
       c.conpfeqop, c.conppeqop, c.conffeqop, c.conexclop,
       c.conbin::pg_catalog.text AS conbin_node,
       CASE WHEN c.contype = 'c' THEN pg_catalog.pg_get_expr(c.conbin, c.conrelid, false) END AS check_expression,
       ins.nspname AS index_schema, ic.relname AS index_name,
       ix.indrelid, ix.indkey, ix.indclass, ix.indcollation, ix.indoption,
       ix.indnatts, ix.indnkeyatts,
       ix.indisunique, ix.indisvalid, ix.indisready, ix.indislive, ix.indimmediate,
       ix.indexprs IS NULL AS index_no_expressions, ix.indpred IS NULL AS index_not_partial,
       am.amname, pg_catalog.pg_get_constraintdef(c.oid, false) AS constraint_definition,
       pg_catalog.pg_get_indexdef(ic.oid) AS index_definition
FROM pg_catalog.pg_constraint AS c
JOIN pg_catalog.pg_namespace AS n ON n.oid = c.connamespace
LEFT JOIN pg_catalog.pg_class AS ic ON ic.oid = c.conindid
LEFT JOIN pg_catalog.pg_namespace AS ins ON ins.oid = ic.relnamespace
LEFT JOIN pg_catalog.pg_index AS ix ON ix.indexrelid = ic.oid
LEFT JOIN pg_catalog.pg_am AS am ON am.oid = ic.relam
WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
ORDER BY n.nspname, c.conrelid, c.conname, c.oid;
~~~

按上述期望键 FULL OUTER 比较或 `EXCEPT ALL` 双向差，均须零差。其中 FK 期望 17 项（第一批 11 项实例身份不变），业务约束一项。PK/UNIQUE/CHECK 和其他类型按 §4.19.9 处理。相同 conname 的另一张表、交换复合列序、同列不同引用索引、修改 FK 操作符、NOT VALID 或新增外部引用边分别作为单变量失败向量。涉及受控关系的 FK 还要在全目录入口扫描跨 schema 边，扩展/系统新增按 §4.19.7 核对。

**触发器目录。** 以 §4.19.3 的 40 项精确生成业务键 `(tgrelid,tgname)`；函数 OID 由独立 routine manifest 的 `public.<name>() RETURNS pg_catalog.trigger` 解析。40 项均 tgnargs=0，tgargs 为零字节，tgattr 为空 int2vector（所有 UPDATE 为全列，尤其 operations.foundation_history），tgparentid=0，tgenabled='O'，tgisinternal=false，tgqual/transition names 为 NULL。业务门关联独立解析的上述 proof 约束 OID，其他业务绑定 tgconstraint=0；所有业务绑定 tgconstrrelid=tgconstrindid=0，延迟位只在该门为 true。

RI 按各 FK 的精确约束 OID 生成四项期望键 `(tgconstraint,tgrelid,tgtype,tgfoid)`，分别是 child 5/17 → `pg_catalog."RI_FKey_check_ins"()`/`"RI_FKey_check_upd"()` 和 parent 9/17 → `pg_catalog."RI_FKey_restrict_del"()`/`"RI_FKey_restrict_upd"()`，全返回 pg_catalog.trigger。各自 tgconstrrelid 为另一侧关系 OID，tgconstrindid 为该 FK conindid；tgisinternal=true，tgenabled='O'，参数、列向量、qual、transition names、parent 规则同上，两个延迟位均 false。生成名称检查 child 为 `RI_ConstraintTrigger_c_<本 trigger OID>`、parent 为 `RI_ConstraintTrigger_a_<本 trigger OID>`，并与同实例阶段清单逐对象绑定。依据 [PG16 触发器目录](https://www.postgresql.org/docs/16/catalog-pg-trigger.html)。两侧触发器的创建和名称依据见 [引用侧检查函数](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/commands/tablecmds.c#L11970-L12029) · [被引用侧动作](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/commands/tablecmds.c#L12032-L12164) · [引用侧两次绑定](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/commands/tablecmds.c#L12167-L12187) · [内部触发器名称后缀和目录绑定](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/commands/trigger.c#L847-L882)。

~~~sql
SELECT t.oid AS trigger_oid, t.tgrelid, rn.nspname AS relation_schema,
       r.relname, t.tgname, t.tgfoid, pn.nspname AS routine_schema, p.proname,
       p.proargtypes, pg_catalog.pg_get_function_identity_arguments(p.oid) AS identity_arguments,
       p.prorettype, p.prokind, t.tgtype, t.tgnargs,
       pg_catalog.encode(t.tgargs, 'hex') AS tgargs_hex, t.tgattr::pg_catalog.text AS tgattr_text,
       t.tgconstraint, t.tgconstrrelid, t.tgconstrindid, t.tgparentid,
       t.tgenabled, t.tgisinternal, t.tgdeferrable, t.tginitdeferred,
       t.tgqual::pg_catalog.text AS tgqual, t.tgoldtable, t.tgnewtable,
       c.conrelid AS constraint_relation_oid, c.conname, c.contype, c.confrelid,
       c.conindid, c.condeferrable, c.condeferred, c.convalidated,
       pg_catalog.pg_get_triggerdef(t.oid, false) AS trigger_definition
FROM pg_catalog.pg_trigger AS t
JOIN pg_catalog.pg_class AS r ON r.oid = t.tgrelid
JOIN pg_catalog.pg_namespace AS rn ON rn.oid = r.relnamespace
LEFT JOIN pg_catalog.pg_proc AS p ON p.oid = t.tgfoid
LEFT JOIN pg_catalog.pg_namespace AS pn ON pn.oid = p.pronamespace
LEFT JOIN pg_catalog.pg_constraint AS c ON c.oid = t.tgconstraint
WHERE rn.nspname !~ '^pg_' AND rn.nspname <> 'information_schema'
ORDER BY rn.nspname, r.relname, t.tgname, t.oid;
~~~

实际全集按上述键分类，再双向比较键、全部列和定义。空 tgattr 的 text 必须为 `''`，`tgargs_hex=''`。RI 必须每 FK 四项齐备且两侧各两项，随后核 68/40/108 的 public 子集计数，系统与其余 schema 目录照各自清单。第一批绑定 24 个业务/44 个 RI 的实例 OID、名称及属性保留。比较同表同事件同层级的名称顺序，区分立即 RI 与 deferred event；synthetic BEFORE 最后，AFTER 验证器恰一绑定。单独对同 tgtype 的 `UPDATE OF status`、错误 schema 同名 routine、错误 tgconstraint、参数、禁用/复制/WHEN、各 RI 方向缺失和额外绑定作拒收向量。

**Routine manifest 与函数 ACL。** 期望键为 (schema, proname, prokind, 有序输入类型)，并核参数名、模式、DEFAULT（仅 negative_probe 第三个类型为 uuid 的参数默认 NULL）、完整签名及返回类型。24 个 public 项全为 prokind=f；固定入口用 §2 精确登记，唯一 helper 为 §3 的 (uuid)→TABLE(int8,xid,xid,xid)，11 个触发器例程均 ()→trigger。空库为 0 项受控项、第一批为两项 INVOKER、目标为 24 项；其余非系统 schema 按独立账本/固定置备清单，正式快照无测试探针、额外 schema、procedure、聚合、窗口例程或重载。系统例程和所属扩展与镜像基线另行逐项核验。

**A2 唯一预期。** §3 与合同候选 §1.2 的完整登记逐字段相等才生成一份版本化预期，§4.19.4、比较器及 §4.19.11 独立生成器均引用它。先验 prokind、pronargs、proargtypes，再逐位核全部参数数组（含 TABLE 模式）、DEFAULT、返回集合与类型、非 STRICT、语言、owner、SECURITY、配置、易变性、并行标记、源码与独立规范定义指纹。ACL 原元组、授权者、再授权和逐角色有效权限按 §4.19.6.2 验。空参、void、错列序、输出改 OUT、错 owner/ACL 或任何缺项单独拒收。候选实库不得反向生成预期。

从全部 24 个定义含继承体逐语句解析 PL/pgSQL 与内嵌 SQL，在锁定路径下核 schema、签名和调用 OID，结合触发器、规则、表达式和权限枚举可达边，不以 pg_depend 或名字计数替代。helper 调用点多重集恰 §4.14.4 两行，锁定点为显式 NULL，读点参数必须来自绑定的当前 proof，helper 本身只访问 §3 固定关系。逐项拒绝动态 SQL、其他参数来源、额外或缺失调用、未登记核心/业务边、MANAGEMENT_C 到 helper 和 ORDINARY 到 operations。A3 真 O 完整链核两模式顺序、返回与锁，真 M 核零次，L→W 及未授角色分别留函数体首错和 ACL 拒绝。

~~~sql
WITH routines AS (
  SELECT n.nspname AS routine_schema, p.proname, p.oid AS routine_oid,
         p.oid::pg_catalog.regprocedure AS function_identity,
         p.prokind, p.pronargs, p.proargtypes, p.proallargtypes, p.proargmodes, p.proargnames,
         pg_catalog.pg_get_function_identity_arguments(p.oid) AS identity_arguments,
         pg_catalog.pg_get_function_arguments(p.oid) AS full_arguments,
         p.pronargdefaults, p.proargdefaults::pg_catalog.text AS defaults_node,
         p.prorettype, p.proretset, pg_catalog.pg_get_function_result(p.oid) AS return_signature,
         p.proowner, p.prosecdef, p.proconfig, p.provolatile, p.proparallel, p.prolang,
         p.proisstrict, p.proleakproof, p.provariadic, p.procost, p.prorows, p.prosupport,
         pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p.prosrc, 'UTF8')), 'hex') AS prosrc_sha256,
         p.proacl, p.proacl IS NULL AS acl_is_null,
         CASE WHEN p.prokind IN ('f','p','w')
              THEN pg_catalog.pg_get_functiondef(p.oid) END AS definition
  FROM pg_catalog.pg_proc AS p
  JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
  WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
)
SELECT r.*, x.grantee, x.grantor, x.privilege_type, x.is_grantable
FROM routines AS r
LEFT JOIN LATERAL pg_catalog.aclexplode(
  COALESCE(r.proacl, pg_catalog.acldefault('f', r.proowner))
) AS x ON true
ORDER BY r.routine_schema, r.function_identity::pg_catalog.text COLLATE pg_catalog."C",
         r.prokind, r.routine_oid, x.grantee, x.grantor, x.privilege_type, x.is_grantable;
~~~

排序 cast 作用于 CTE 暴露的列。按 routine_oid 汇聚前先拒重复 ACL 元组，两个历史对象按第一批 T owner ACL，22 个新增例程按 §4.19.4 与 §1.2 的固定 grantee。授权者必须为最终属主，is_grantable=false，空 ACL、默认展开、PUBLIC 与 owner 项逐项核验。有效权限与属主可再授权按 §4.19.6.2 的独立投影与矩阵。跨矩阵验证 schema USAGE，属主的重授权能力属于部署边界；已有 SET ROLE 路径另外实测。测试额外过程、同名重载、不同 schema、错默认参数、错 grantor 及 PUBLIC。聚合出现即目录不符，不调用可能拒绝聚合的 pg_get_functiondef。

定义 SHA-256 使用 PG16.15 上固定 search_path 下完整 `pg_get_functiondef`，UTF-8、无 BOM，换行规范成 LF；消除输出末尾多余换行后保留一个末尾 LF，不改正文的空白、引号、注释、字面量。独立核 `proconfig`、ACL、owner 和触发器/依赖指纹。跨实例将原始 OID/节点树另存诊断，按类型与对象限定身份归一化；PG16.15 指纹仍待生成，Markdown 文件摘要仅用于封存送审输入。既有 b32_guard_foundation() 的 OID、owner、SECURITY、search_path 和 proacl 沿原实例前缀保留，只允许 §4.18.2 operations 分支变化。

**角色成员路径、角色属性与 schema/database 权限：**

~~~sql
SELECT
  member_role.rolname AS member,
  granted_role.rolname AS granted_role,
  membership.oid AS membership_oid,
  membership.grantor AS grantor_oid,
  membership.set_option,
  membership.inherit_option,
  membership.admin_option
FROM pg_catalog.pg_auth_members AS membership
JOIN pg_catalog.pg_roles AS member_role ON member_role.oid=membership.member
JOIN pg_catalog.pg_roles AS granted_role ON granted_role.oid=membership.roleid
WHERE member_role.rolname = ANY (ARRAY[
  'b3_2_migrator','b3_2_table_owner','b3_2_writer',
  'b3_2_stage2_ordinary_fixture','b3_2_stage2_fixture',
  'b3_2_web','b3_2_worker','b3_2_adapter','b3_2_verifier','b3_2_fake_gateway'
]::pg_catalog.text[])
OR granted_role.rolname = ANY (ARRAY[
  'b3_2_migrator','b3_2_table_owner','b3_2_writer',
  'b3_2_stage2_ordinary_fixture','b3_2_stage2_fixture',
  'b3_2_web','b3_2_worker','b3_2_adapter','b3_2_verifier','b3_2_fake_gateway'
]::pg_catalog.text[])
ORDER BY member_role.rolname, granted_role.rolname, membership.grantor;

SELECT
  rolname, rolcanlogin, rolinherit, rolsuper, rolcreatedb,
  rolcreaterole, rolreplication, rolbypassrls
FROM pg_catalog.pg_roles
WHERE rolname = ANY (ARRAY[
  'b3_2_migrator','b3_2_table_owner','b3_2_writer',
  'b3_2_stage2_ordinary_fixture','b3_2_stage2_fixture',
  'b3_2_web','b3_2_worker','b3_2_adapter','b3_2_verifier','b3_2_fake_gateway'
]::pg_catalog.text[])
ORDER BY rolname;

SELECT
  pg_catalog.pg_has_role('b3_2_migrator','b3_2_table_owner','SET') AS l_can_set_t,
  pg_catalog.pg_has_role('b3_2_table_owner','b3_2_writer','SET') AS t_can_set_w,
  pg_catalog.pg_has_role('b3_2_migrator','b3_2_writer','SET') AS l_can_reach_w,
  pg_catalog.pg_has_role('b3_2_migrator','b3_2_writer','MEMBER') AS l_is_member_of_w,
  pg_catalog.pg_has_role('b3_2_migrator','b3_2_writer','USAGE') AS l_inherits_w_privileges;

SELECT
  pg_catalog.has_database_privilege('b3_2_stage2_ordinary_fixture', pg_catalog.current_database(), 'CONNECT') AS o_connect,
  pg_catalog.has_database_privilege('b3_2_stage2_ordinary_fixture', pg_catalog.current_database(), 'TEMP') AS o_temp,
  pg_catalog.has_schema_privilege('b3_2_stage2_ordinary_fixture', 'public', 'USAGE') AS o_public_usage,
  pg_catalog.has_schema_privilege('b3_2_stage2_ordinary_fixture', 'public', 'CREATE') AS o_public_create,
  pg_catalog.has_database_privilege('b3_2_stage2_fixture', pg_catalog.current_database(), 'CONNECT') AS m_connect,
  pg_catalog.has_database_privilege('b3_2_stage2_fixture', pg_catalog.current_database(), 'TEMP') AS m_temp,
  pg_catalog.has_schema_privilege('b3_2_stage2_fixture', 'public', 'USAGE') AS m_public_usage,
  pg_catalog.has_schema_privilege('b3_2_stage2_fixture', 'public', 'CREATE') AS m_public_create,
  pg_catalog.has_schema_privilege('b3_2_writer', 'public', 'USAGE') AS w_public_usage,
  pg_catalog.has_schema_privilege('b3_2_writer', 'public', 'CREATE') AS w_public_create,
  pg_catalog.has_schema_privilege('b3_2_table_owner', 'public', 'USAGE') AS t_public_usage,
  pg_catalog.has_schema_privilege('b3_2_table_owner', 'public', 'CREATE') AS t_public_create;
~~~

成员路径必须恰为 L→T 与 T→W 两条边，均 SET TRUE、INHERIT FALSE、ADMIN FALSE；不得出现 L→W 直连边，也不得出现 O/M/P 到 T/W 或相互之间的成员边。角色属性按 v0.19 §1.1：L/O/M/P 为 LOGIN、NOINHERIT、无特权属性；T/W 为 NOLOGIN、NOINHERIT、无特权属性。O/M 必须 CONNECT=true、TEMP=false、public USAGE=true、CREATE=false；W 必须 public USAGE=true、CREATE=false；T 保留 public owner/CREATE 能力。L 可沿 L→T→W 路径 SET ROLE W，但 NOINHERIT 下不得把 W 权限自动继承为 L 的直接权限。

成员边授权者以 §2.1.1 的 B0 postgres OID 解析，需核全部原始 grantor 和递归路径，拒绝有同一边多 grantor、未知关联角色及隐含绕行。上面五项 `pg_has_role` 预期顺序为 **true、true、true、true、false**，其中 MEMBER 代表可达成员关系，USAGE 代表无须 SET 就继承权限。固定镜像的系统预定义角色与置备者另列，库/schema 的 ACL 也按 §1.1、§1.3、§5.3 的批准授权用 `aclexplode` 比对象身份、角色、grantor、grantable 与归属，同时逐角色实测 CONNECT/TEMP/CREATE/USAGE。

**L 登录连接中的 SET ROLE 有效权限实测：**

~~~sql
BEGIN;
SELECT session_user, current_user;
SET LOCAL ROLE b3_2_table_owner;
SELECT current_user,
       pg_catalog.has_function_privilege(current_user, 'public.b3_2_operation_fixture_seed()', 'EXECUTE') AS owner_seed_exec,
       pg_catalog.has_function_privilege(current_user, 'public.b3_2_ordinary_proof_head_fixture(jsonb)', 'EXECUTE') AS owner_ordinary_exec;
RESET ROLE;
SET LOCAL ROLE b3_2_writer;
SELECT current_user,
       pg_catalog.has_function_privilege(current_user, 'public.b3_2_operation_fixture_seed()', 'EXECUTE') AS writer_seed_exec,
       pg_catalog.has_function_privilege(current_user, 'public.b3_2_ordinary_proof_head_fixture(jsonb)', 'EXECUTE') AS writer_ordinary_exec;
ROLLBACK;
~~~

两次 SET ROLE 均须成功；所有固定入口对 owner/非 grantee 的 EXECUTE 均须为 false。该探针只读权限目录，不实际调用固定函数；若测试脚本以 L 登录，session_user 必须始终为 L。生产登录的五个角色分别执行同样的有效 EXECUTE 负断言。

##### 4.19.6.1 A2 PostgreSQL 参数 ACL 与启动默认闭集

pg_parameter_acl 是集群共享目录。以固定镜像 bootstrap 完成后的全目录为独立期望来源。干净批准实例的显式参数 ACL 默认为空集。迁移在参数 ACL、数据库/角色设置、参数 default ACL 和成员图上无批准变更。pg_db_role_setting 对所有数据库与角色组合取全集，区分 OID 0 表示所有数据库或角色。默认配置只接纳受控 bootstrap 版本清单中的作用域、参数名和值。基线无覆盖 session_replication_role 的条目。保存原 setconfig 顺序，按首个等号分隔键值，拒重复键和非法记录。正常证据仅导出批准字段和摘要，未知内容只在受限比较器内判错。

~~~sql
SELECT a.oid, a.parname, a.paracl, a.paracl IS NULL AS acl_is_null,
       pg_catalog.cardinality(a.paracl) AS acl_size,
       x.grantor, x.grantee, x.privilege_type, x.is_grantable
FROM pg_catalog.pg_parameter_acl AS a
LEFT JOIN LATERAL pg_catalog.aclexplode(a.paracl) AS x ON true
ORDER BY a.parname COLLATE pg_catalog."C", a.oid, x.grantee, x.grantor,
         x.privilege_type, x.is_grantable;

SELECT s.setdatabase, d.datname, s.setrole, r.rolname, s.setconfig
FROM pg_catalog.pg_db_role_setting AS s
LEFT JOIN pg_catalog.pg_database AS d ON d.oid = s.setdatabase
LEFT JOIN pg_catalog.pg_roles AS r ON r.oid = s.setrole
ORDER BY s.setdatabase, s.setrole;

WITH params AS (
  SELECT parname FROM pg_catalog.pg_parameter_acl
  UNION SELECT 'session_replication_role'::pg_catalog.text
)
SELECT r.oid AS role_oid, r.rolname, p.parname,
       pg_catalog.has_parameter_privilege(r.oid, p.parname, 'SET') AS can_set,
       pg_catalog.has_parameter_privilege(r.oid, p.parname, 'ALTER SYSTEM') AS can_alter_system,
       pg_catalog.has_parameter_privilege(r.oid, p.parname, 'SET WITH GRANT OPTION') AS can_grant_set,
       pg_catalog.has_parameter_privilege(r.oid, p.parname, 'ALTER SYSTEM WITH GRANT OPTION') AS can_grant_alter_system
FROM pg_catalog.pg_roles AS r CROSS JOIN params AS p
WHERE r.rolname = ANY ($1::pg_catalog.text[])
ORDER BY r.rolname COLLATE pg_catalog."C", p.parname COLLATE pg_catalog."C";

SELECT session_user, current_user, pg_catalog.pg_backend_pid() AS backend_pid,
       pg_catalog.current_setting('session_replication_role') AS replication_role,
       pg_catalog.has_parameter_privilege(current_user, 'session_replication_role', 'SET') AS can_set,
       pg_catalog.has_parameter_privilege(current_user, 'session_replication_role', 'ALTER SYSTEM') AS can_alter_system;
~~~

参数 ACL 比较使用 (parname, grantor, grantee, privilege_type, is_grantable) 多重集并保留对象身份、原 ACL NULL/空态及 PUBLIC OID 0。有效权限 SQL 的输入是独立角色清单 L/T/W/O/M/每个 P，加沿实际成员图所有可切换身份。先验成员图，于期望角色缺失或存在任何额外可达身份时拒绝，避免按过滤结果推断闭集。表中 session_replication_role 的四项权限对这些角色均为 false。对参数有显式 ACL 的样本也完整核这四列。其他 GUC 自身的运行可设置性由 PG 参数 context 决定，参数 ACL 函数仅用来断言授权。

同一原 L 物理连接在迁移前、DDL 后提交前及最终态分别做全集比较。原 L 实验会话在受控事务内逐一验证 L、L→T、RESET、L→W、RESET，用新语句回读 session_user、current_user 和原 backend，核实际值为 origin。O/M/各 P 分别真实登录，启动完成后及受测事务边界重验默认值和权限，所有可切换身份均已囊括。T/W 为 NOLOGIN，来自原 L 路径的实态，按入口规定用实际 DEFINER 测试点交叉核。最终态重连复验，L 观察槽 3 汇入本节目录和原 L 当前值。比较未通过即保留原步骤的 catalog_manifest_mismatch，证据不全按合同目录读取失败处置。

负例每个独立供应一份最小变异目录或一次性置备证据，分别只有 O 的 SET、M 的 ALTER SYSTEM、T/W 的 grant option 或授权者/受权者、非允许的角色/库默认设置、真实会话值出错一项。额外授权即使当前值仍为 origin 也必须拒绝。会话值即使未呈现额外 ACL 也必须核对。负例止于拒收及零工作 SQL，不变更正式角色 ACL、参数或触发器。正控独立验证普通角色的拒权与业务/RI 默认启用证据。 [PG16 参数 ACL](https://www.postgresql.org/docs/16/catalog-pg-parameter-acl.html) · [PG16 角色与数据库默认配置](https://www.postgresql.org/docs/16/catalog-pg-db-role-setting.html) · [PG16 触发器会话参数](https://www.postgresql.org/docs/16/runtime-config-client.html#GUC-SESSION-REPLICATION-ROLE)

##### 4.19.6.2 例程普通 EXECUTE 与固有管理能力

保留 §4.19.6 的原 proacl 与展开元组。把普通 EXECUTE、可授予 EXECUTE 和是否属主分列。PG16.15 的属主隐式拥有 grant option，可撤销给自己的普通 EXECUTE。DeepSeek N1 的排查目标采纳，owner 普通 EXECUTE 恒 true 的推断按 PG16 源码纠正。下表按已批准的 L/T/W/O/M/P 角色矩阵执行，L 切换角色时用实际 current_user 重测。

| 正式对象 | 直接普通 EXECUTE | 有效普通 EXECUTE | 属主固有能力 |
| --- | --- | --- | --- |
| 两个第一批 trigger 例程 | T→T，沿用历史 ACL | T true | T 可再授 |
| T-owned helper | T→W | W true，T false | T 可再授 |
| 四个 W-owned ordinary 入口 | W→O 各一项 | O true，W false | W 可再授 |
| 四个 W-owned 管理入口 | W→M 各一项 | M true，W false | W 可再授 |
| 四个 T-owned 管理入口 | T→M 各一项 | M true，T false | T 可再授 |
| 九个第二批 trigger 例程 | 空集 | 固定角色全部 false | 各自 T 或 W 可再授 |

~~~sql
SELECT p.oid AS routine_oid, r.oid AS role_oid, p.proowner = r.oid AS is_owner,
       pg_catalog.has_function_privilege(r.oid, p.oid, 'EXECUTE') AS can_execute,
       pg_catalog.has_function_privilege(r.oid, p.oid, 'EXECUTE WITH GRANT OPTION') AS can_grant_execute
FROM pg_catalog.pg_proc AS p
CROSS JOIN pg_catalog.pg_roles AS r
WHERE p.oid = ANY ($1::pg_catalog.oid[])
  AND r.oid = ANY ($2::pg_catalog.oid[])
ORDER BY p.oid, r.oid;
~~~

两个数组由闭集比较之后的实例目录键产生，分别要求 24 个唯一 routine OID 和完整角色 OID。必须返回真笛卡尔积。固定角色下同角色 owner 的 can_grant_execute 为真，其他为假。owner 可再授的判据独立于直接 ACL 的 is_grantable，普通调用仍需实际 EXECUTE 与 schema USAGE。独立样本只加回 owner 自身普通 EXECUTE 时，直接 ACL 和有效普通执行应变化，可再授能力保持。PUBLIC、错误 grantor、异常有效授权和关联成员漂移各独立拒收。L→T/W 实际调用全 12 个入口的 SQLSTATE/42501 和 L→W 的 helper 首错按合同 §9.2 保留。 [PG16 对象权限](https://www.postgresql.org/docs/16/ddl-priv.html) · [aclmask 中属主的隐式 grant option](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/utils/adt/acl.c#L1373-L1404)。

#### 4.19.7 A2 阶段目录差、A4/B Prisma drift 与 L 观察

**A2 阶段目录差。** 按 v0.19 §11.1–11.3，原迁移连接先核已识别的账本形状、前缀和校验和，再比较该阶段完整目录。以 `(catalog class, schema, 限定父对象, 对象精确身份)` 为键，比较动作 ADD/ALTER/DROP、前后完整定义与依赖边（相同实例另核不变 OID）。所有对象实际全集和预期双向比较。原空库、第一批两列账本、顺序账本的合法前缀、目标态以及账本已完整无待迁移均分别锁定输入。当前第二阶段设计的精确差来源如下：

| 动作 | 对象及定义来源 |
|---|---|
| ADD | 第一批任务在空库执行时，整笔历史 migration 的定义和依赖；既有历史分支无重复新增。账本的初建、合法两列升级及行追加按 §11.2 分支分别登记。 |
| ALTER、DROP COLUMN | 既有 proof、operations 的可空性、删除 writeSet、增加八列/两列及新 CHECK、UNIQUE 等，按精确 SQL v0.1 §3、§5；既有对象/保护保持，依赖不得多删。 |
| ADD | 精确 SQL v0.1 §4、§5 的七张表及每列、键、检查、索引、六条 FK、24 个 RI 绑定和 FK 两侧依赖；六种 registry 固定初始行与 seed 时序单列数据证据。 |
| ADD | §2–4.18 的 22 个新增 routine、16 个非内部绑定（含唯一非内部约束）、owner/ACL 及 W 最终 USAGE；T/W 临权只在事务中间态。 |
| ALTER | 只就地替换既有 b32_guard_foundation() 的 operations 分支。两个已有 operations 绑定与第一批全部 24 个非内部、44 个 RI 绑定按同实例保持不变。 |
| ACL | 七张新表按精确 SQL v0.1 §6 逐表撤 L、授 W；既有三个受保护表保持 L SELECT、proof/operations 按 §4.19.5 增授 W 列权。角色、库、schema、默认 ACL 按 §1.1、§1.3、§5.3 的置备阶段清单。 |

目录类覆盖 namespace、relation、attribute/default、type/collation、operator/opclass、constraint/index、routine、trigger、rule/RLS、继承与分区、extension/event trigger、依赖、角色、权限。系统例程、系统原语/collation、操作符与扩展逐项对固定镜像，不因属于系统跳过新增或 ACL 差异。未登记的对象、动作、定义、依赖、GRANT、禁用等为目录不符。账本行由独立固定语句完整读回。字段映射/版本及输入指纹冻结后才准候选实测。一次性测试变体单列 manifest，始终排除在默认目标态之外。

**A4/B Prisma drift。** 独立使用仓库锁定的 Prisma **7.10.1**，方向为实际候选 PG16.15 SQL database → 临时 Prisma schema（B 用落地隔离 schema），命令以 v0.19 §7.1 为准：

~~~text
prisma migrate diff --from-config-datasource --to-schema <temporary-schema> --script --exit-code --config <temporary-config>
~~~

保存 CLI 版本/帮助、SQL 库和 schema/config 指纹、方向、退出码、受限输出。A4 同时独立核 validate/generate，产物在临时目录。按 §4.19.10.2 固定 v2 提取器版本与 PostgreSQL 词法规则覆盖 quoted identifier、字符串、dollar quote、注释和多动作，逐语句完全消费；只剔除非语义空白/注释。规范键包含 Prisma/提取器版本、方向、schema、对象/父对象、动作、有序完整 token UTF-8 JSON 与 SHA-256；部分定义/删除再绑定 SQL 端完整目录定义 SHA-256，ADD 保留完整生成定义。严格双向比较，无重复。退出 0 仅接受双向空集；退出 2 仅接受完全解析的非空集与经批准逐项清单等同；退出 1、其他退出、未消费语句、缺/多/定义漂移均失败。每项需理由、定义、DDL 与目录断言定位和批准状态。首轮 A4 的待确认项（含 xid8、复合 FK 的实际 CLI 表达）仍为待复核，未获得可执行批准清单。diff 输出只用于比较。CLI 不可见对象仍由 A2 核；两个比较各自产生结论。

**L 观察槽 3 与 A2 实物目录用例分开。** A2 可按授权验收在原指定会话分多条查询证明实际 ACL/行为。L 观察只在合同 §12.3、§14.1–14.5 交接和槽 2 身份/绑定证据均合格后，在原只读 RR 观察事务发送一条冻结目录 SELECT。L 不切身份，不发送本节分项查询，不读取业务行。将各目录分支在单语句中用 UNION ALL 导出固定字段 `kind, schema_name, parent_key, object_key, oid_token, shape_sha256, dependency_sha256, acl_sha256, bound_flag`。各对象的固定规范投影以 §11.3 及上述 manifest 字段为准，缺失/重复/额外项和同一实例 OID 漂移均拒收；ACL 投影含原授权和按登记角色展开的有效权限。账本形状涵盖持有者、类型、列默认、约束、继承/分区、RLS 与 L 可见性。系统条目也投影并对照锁定系统基线。只允许流式逐对象定长指纹，避免全库大聚合；超限返回独立失败标记，截断行不参与比较。

- 设计硬限沿 v0.19 §14.4.1：字段 256 KiB、行 512 KiB、帧 1 MiB，槽 3 ≤65,536 行且 ≤32 MiB/周期，观察连接接收累计 ≤128 MiB，发送累计 ≤4 MiB。槽 3 每行上述九字段，四种键字段每个 ≤192 UTF-8 字节、OID token ≤32 字节，三个 SHA-256 固定为 64 个小写 hex，bound_flag 一字节，长度字段和帧开销另计。按全连接剩余预算与本槽上限较小值先验；使用有界 SQL 输出、最大行数加一检测，并在客户端驱动解析前逐帧计数。各目录类冻结镜像最大行数、定义/ACL 展开前长度、分片及最坏输入和累计预算须单列封存；本稿给出的硬限属于设计，容量依据和实际正余量仍待 A07。
- 在该投影的硬上界，单 DataRow 的字段内容最多 993 字节，帧头及九个长度字段最多 43 字节，合计 1,036 字节。以槽 3 的累计 32 MiB 扣除目录结果的描述/命令/RFQ 帧后，再与 65,536 行上限取较小值；实际行更短仍逐帧计量。routine 的 object_key 采用名称和有序输入类型 OID 向量，完整签名、名字和参数默认归入规范 shape 指纹。跨实例比较按限定类型身份解析向量。精确槽 3 SQL 及比较规则见 §4.19.10。冻结镜像的分目录基数、开销和余量仍留 A07。
- 槽 3 一次 SQL，服务端 2 s，各槽共享 3 s 工作用窗及合同全窗。仅在预期有账本且完整目录确认实际形状与 L 可见性时开放槽 4 的冻结账本 SELECT；旧形状投影 name/checksum、顺序形状加 position，按实际前缀上界。预期无账本或任何身份、完整性、资源、周期失败时，后续工作查询和补查均为 0，收尾按 §14.5。身份错先于目录，目录错先于读账本。A07 留冷暖数据、数值上限、边界、耗时和余量，当前未执行。

#### 4.19.8 空库、第一批历史前缀、目标态 preflight

协议文本列清单按 §2 固定调用路径逐项冻结，共 17 列：

| relation | columns | reason |
|---|---|---|
| egress_private_transaction_proofs | phase, sessionRole, writerRole | phase/login 与 writer 身份绑定 |
| egress_management_operations | initiatorLoginRole | operation 来源登录绑定 |
| egress_private_write_set_items | tableId, action, rowId, oldKey, newKey | 目标身份、动作、权威前像/后像键 |
| egress_private_write_consumptions | tableId, action, rowId | 消费记录与 plan 对齐 |
| egress_private_write_finalizations | tableId, action, rowId | finalization 与 plan/真实目标对齐 |
| b3_2_version_registry | kind, implementation | 版本类别与固定实现标识 |

proof.fixtureTargets 为 JSONB，不是具有 attcollation 的 TEXT 列；从中提取的 tableId/action/rowId 是协议字面量。proof-head 与 plan guard 必须在固定 UTF8/C 环境下处理，rowId 正则左右两侧显式 C；不得把 JSONB 提取文本当作不受 locale 影响的身份来源。有 TEXT 入参的入口对调用方可影响的 p_table_id/p_action/p_row_id、三个 TEXT 版本参数和 p_case 的比较显式绑定 C。其他协议等值比较使用本环境下确定性的 database default 或显式 C，存储列和派生文本遵守本节环境门。相同的确定性 collation 证据与显式语法传播测试分开留存。

从同一原 L 物理连接、同一迁移事务按真实账本/迁移状态确定阶段，客户端固定枚举 `empty`、`foundation`、`stage2`，禁止由列计数猜阶段。顺序承接合同 §11.1：fixture 角色 → 历史身份及前缀 → 当前阶段环境及目录 → 迁移/登记 → 最终账本及恢复 L 身份 → precommit_catalog → COMMIT。

| 阶段 | 何处核验 | 协议文本列断言 | 目录范围 |
|---|---|---|---|
| empty | 首次分支原空库检查、任何首个账本写入之前 | 期望 0 项 | 空库已冻结系统/置备基线；无应用对象、无账本 |
| foundation | 已有第一批历史在账本升级或追加之前；首次分支在第一批真实 DDL/登记后、发送第二阶段 DDL 之前 | 仅 proof.phase 一列 | 第一批 17 张表完整历史结构、约束/例程/ACL、适用账本形状；proof 与 operations 存在且按精确 SQL v0.1 §2 确认空表 |
| stage2 | 最终账本登记、读回及原 L 身份重验后，COMMIT 前；完整账本无待迁移路径的起始 preflight 也核目标态 | 本节完整 17 列 | 第二阶段目标全集与批准差异；对无待迁移样本不能回退到历史前缀形状 |

协议列查询只对该阶段已存在的列给断言；意外提前出现的列/关系由该阶段独立整目录集合拒收。已有历史两列与已排序前缀分别验账本，第一批新建分支的中间态也保存身份证据。所有门禁通过后才向下一阶段派发 SQL。

**固定环境检查（每个适用阶段）：**

~~~sql
SELECT
  pg_catalog.current_setting('server_encoding') AS server_encoding,
  pg_catalog.current_setting('client_encoding') AS client_encoding,
  pg_catalog.current_setting('server_version_num') AS server_version_num,
  pg_catalog.pg_encoding_to_char(database.encoding) AS database_encoding,
  database.datlocprovider,
  database.datcollate,
  database.datctype
FROM pg_catalog.pg_database AS database
WHERE database.datname = pg_catalog.current_database();
~~~

唯一允许结果为 server_encoding=UTF8、database_encoding=UTF8、client_encoding=UTF8、server_version_num=160_015（十进制分组显示）、datlocprovider='c'、datcollate='C'、datctype='C'。任一编码来源缺失或矛盾、其他环境值不符均按当期步骤报 catalog_environment_mismatch。列或目录差异用 catalog_manifest_mismatch。查询错误或无法取得唯一数据库行按合同 §11.1.1 记 catalog_read_failed。上述失败均零后续写入。不得改用 ICU、非 C locale 或只验证 server_encoding。

**阶段 collation manifest 核验。** `$1` 为已验证的上述固定 stage 枚举；任何其他值在进入查询前拒绝。

~~~sql
WITH expected(relation_name, column_name) AS (
  VALUES
    ('egress_private_transaction_proofs','phase'),
    ('egress_private_transaction_proofs','sessionRole'),
    ('egress_private_transaction_proofs','writerRole'),
    ('egress_management_operations','initiatorLoginRole'),
    ('egress_private_write_set_items','tableId'),
    ('egress_private_write_set_items','action'),
    ('egress_private_write_set_items','rowId'),
    ('egress_private_write_set_items','oldKey'),
    ('egress_private_write_set_items','newKey'),
    ('egress_private_write_consumptions','tableId'),
    ('egress_private_write_consumptions','rowId'),
    ('egress_private_write_consumptions','action'),
    ('egress_private_write_finalizations','tableId'),
    ('egress_private_write_finalizations','rowId'),
    ('egress_private_write_finalizations','action'),
    ('b3_2_version_registry','kind'),
    ('b3_2_version_registry','implementation')
),
stage_expected AS (
  SELECT relation_name, column_name
  FROM expected
  WHERE $1::pg_catalog.text = 'stage2'
     OR ($1::pg_catalog.text = 'foundation'
         AND relation_name = 'egress_private_transaction_proofs' AND column_name = 'phase')
)
SELECT
  expected.relation_name,
  expected.column_name,
  attribute.attcollation::pg_catalog.regcollation AS actual_collation,
  column_collation.collisdeterministic,
  (
    relation.relkind = 'r'
    AND attribute.attname IS NOT NULL
    AND attribute.atttypid = 'pg_catalog.text'::pg_catalog.regtype
    AND attribute.attcollation IN (
      'pg_catalog."default"'::pg_catalog.regcollation,
      'pg_catalog."C"'::pg_catalog.regcollation
    )
    AND column_collation.collisdeterministic IS TRUE
  ) AS accepted
FROM stage_expected AS expected
LEFT JOIN pg_catalog.pg_class AS relation
  ON relation.relnamespace = 'public'::pg_catalog.regnamespace
 AND relation.relname = expected.relation_name
LEFT JOIN pg_catalog.pg_attribute AS attribute
  ON attribute.attrelid = relation.oid
 AND attribute.attname = expected.column_name
 AND attribute.attnum > 0
 AND NOT attribute.attisdropped
LEFT JOIN pg_catalog.pg_collation AS column_collation
  ON column_collation.oid = attribute.attcollation
ORDER BY expected.relation_name, expected.column_name;
~~~

三个阶段分别要求恰 0、1、17 行且所有返回行 accepted 为 true。任一缺失、类型错误、非 deterministic 或 collation 非 database default/C 即拒绝。前后各自保存阶段名、账本指纹、原连接代次、查询 SHA、环境结果和列结果，分别与期望比对；第一批 proof.phase 连续存在，目标集合法扩展。正例为全新、第一批历史追加、顺序账本追加、已完整无待迁移；负例为合法角色/账本下的非 UTF8 或非 C、非法目录提前出现目标对象，以及目标态缺一列或非 C collation。PG16.15 待验证 parser、阶段选择、失败首错和零提前写入计数。

#### 4.19.9 PK / UNIQUE / CHECK / FK 与索引身份闭集

本节 public 范围的期望来自第一批迁移 SQL 与精确 SQL v0.1 §3–5。foundation 项在 foundation 和 stage2 都存在，stage2 项仅在目标态存在。账本按 §4.19.10 单独计，其余系统对象按镜像基线逐项验。首批 17 PK、14 个独立唯一索引、13 CHECK、11 FK。目标 24 PK、4 UNIQUE、14 个独立唯一索引、49 CHECK、17 FK、1 业务约束触发器。public 业务表 42 个索引项排除隐式 TOAST 索引，TOAST 以父表及绑定索引单列核验。

| 首次阶段 | public 父表 | 精确索引名（PK/UK 等于约束名） | 类型 | 有序键列 | 范围 |
| --- | --- | --- | --- | --- | --- |
| foundation | egress_fixed_gate | egress_fixed_gate_pkey | PK | id | 整表 |
| foundation | egress_management_operations | egress_management_operations_pkey | PK | id | 整表 |
| foundation | egress_management_scopes | egress_management_scopes_pkey | PK | operationId, side, kind, naturalKey | 整表 |
| foundation | egress_accounts | egress_accounts_pkey | PK | id | 整表 |
| foundation | egress_account_epochs | egress_account_epochs_pkey | PK | accountId, epoch | 整表 |
| foundation | egress_management_epochs | egress_management_epochs_pkey | PK | operationId, accountId, epoch | 整表 |
| foundation | egress_natural_keys | egress_natural_keys_pkey | PK | kind, key | 整表 |
| foundation | egress_natural_key_tombstones | egress_natural_key_tombstones_pkey | PK | kind, key, version | 整表 |
| foundation | egress_permits | egress_permits_pkey | PK | requestId | 整表 |
| foundation | egress_acceptances | egress_acceptances_pkey | PK | requestId | 整表 |
| foundation | egress_recipient_fences | egress_recipient_fences_pkey | PK | platform, actualSenderUid, recipientUid | 整表 |
| foundation | egress_management_audit | egress_management_audit_pkey | PK | operationId | 整表 |
| foundation | egress_management_evidence | egress_management_evidence_pkey | PK | id | 整表 |
| foundation | egress_evidence_verifications | egress_evidence_verifications_pkey | PK | id | 整表 |
| foundation | egress_transcription_settlements | egress_transcription_settlements_pkey | PK | attemptId | 整表 |
| foundation | egress_pending_inbound | egress_pending_inbound_pkey | PK | platform, eventId | 整表 |
| foundation | egress_private_transaction_proofs | egress_private_transaction_proofs_pkey | PK | id | 整表 |
| stage2 | egress_private_write_set_items | egress_private_write_set_items_pkey | PK | proofId, ordinal | 整表 |
| stage2 | egress_private_write_set_items | b32_plan_proof_table_row_key | UK | proofId, tableId, rowId | 整表 |
| stage2 | egress_private_write_set_seals | egress_private_write_set_seals_pkey | PK | proofId | 整表 |
| stage2 | egress_private_write_consumptions | egress_private_write_consumptions_pkey | PK | proofId, ordinal | 整表 |
| stage2 | egress_private_write_finalizations | egress_private_write_finalizations_pkey | PK | proofId, ordinal | 整表 |
| stage2 | b3_2_version_registry | b3_2_version_registry_pkey | PK | kind, version | 整表 |
| stage2 | b32_synthetic_protected_rows | b32_synthetic_protected_rows_pkey | PK | id | 整表 |
| stage2 | b32_synthetic_protected_rows_alt | b32_synthetic_protected_rows_alt_pkey | PK | id | 整表 |
| stage2 | egress_private_transaction_proofs | b32_proof_backend_xid_key | UK | backendPid, transactionId | 整表 |
| stage2 | egress_private_transaction_proofs | b32_proof_operation_id_key | UK | operationId, id | 整表 |
| stage2 | egress_management_operations | b32_operation_commit_proof_id_key | UK | commitProofId | 整表 |
| foundation | egress_accounts | egress_accounts_platform_actualUid_key | 独立唯一索引 | platform, actualUid | 整表 |
| foundation | egress_permits | egress_permits_attemptId_key | 独立唯一索引 | attemptId | 整表 |
| foundation | egress_permits | egress_permits_requestId_accountId_epoch_key | 独立唯一索引 | requestId, accountId, epoch | 整表 |
| foundation | egress_acceptances | egress_acceptances_forwardToken_key | 独立唯一索引 | forwardToken | 整表 |
| foundation | egress_acceptances | egress_acceptances_issuanceId_key | 独立唯一索引 | issuanceId | 整表 |
| foundation | egress_acceptances | egress_acceptances_requestId_accountId_epoch_key | 独立唯一索引 | requestId, accountId, epoch | 整表 |
| foundation | egress_acceptances | egress_acceptances_accountId_epoch_acceptSeq_key | 独立唯一索引 | accountId, epoch, acceptSeq | 整表 |
| foundation | egress_recipient_fences | egress_recipient_fences_requestId_key | 独立唯一索引 | requestId | 整表 |
| foundation | egress_recipient_fences | egress_recipient_fences_token_key | 独立唯一索引 | token | 整表 |
| foundation | egress_management_audit | egress_management_audit_auditId_key | 独立唯一索引 | auditId | 整表 |
| foundation | egress_management_evidence | egress_management_evidence_evidenceKey_key | 独立唯一索引 | evidenceKey | 整表 |
| foundation | egress_evidence_verifications | egress_evidence_verifications_evidenceId_verifier_version_key | 独立唯一索引 | evidenceId, verifier, version | 整表 |
| foundation | egress_transcription_settlements | egress_transcription_settlements_messageId_key | 独立唯一索引 | messageId | 整表 |
| foundation | egress_management_scopes | egress_management_scopes_occupied | 独立唯一索引 | kind, naturalKey | WHERE occupies |

CHECK 完整表达式和引用列从同名源 DDL 得出。第一批无名 CHECK 按 PG16.15 对表达式去重后的列引用命名，下表给出预期名称。逐表关联原 SQL 中的表达式，单列和多列按名定位。保留类型、验证属性、本地属性、继承属性、引用列、规范表达式及完整定义。

| 首次阶段 | public 父表 | 精确 CHECK 名 |
| --- | --- | --- |
| foundation | egress_fixed_gate | egress_fixed_gate_id_check |
| foundation | egress_accounts | egress_accounts_check |
| foundation | egress_account_epochs | egress_account_epochs_check |
| foundation | egress_management_epochs | egress_management_epochs_check |
| foundation | egress_acceptances | egress_acceptances_check |
| foundation | egress_natural_keys | egress_natural_keys_version_check |
| foundation | egress_natural_key_tombstones | egress_natural_key_tombstones_version_check |
| foundation | egress_management_operations | egress_management_operations_check |
| foundation | egress_permits | egress_permits_payloadHash_check |
| foundation | egress_management_evidence | egress_management_evidence_digest_check |
| foundation | egress_evidence_verifications | egress_evidence_verifications_check |
| foundation | egress_pending_inbound | egress_pending_inbound_digest_check, egress_pending_inbound_check |
| stage2 | egress_private_write_set_items | b32_plan_old_digest_len, b32_plan_new_digest_len, b32_plan_digest_nulls, b32_plan_update_digest_distinct, b32_plan_ordinal_positive, b32_plan_table_id, b32_plan_action, b32_plan_old_row_existed, b32_plan_key_shape, b32_plan_operation_id_null, b32_plan_versions_positive, b32_plan_new_payload_shape |
| stage2 | egress_private_write_set_seals | b32_seal_plan_digest_len, b32_seal_plan_count_positive, b32_seal_versions_positive |
| stage2 | egress_private_write_consumptions | b32_consumption_old_digest_len, b32_consumption_new_digest_len, b32_consumption_digest_nulls, b32_consumption_table_id, b32_consumption_action, b32_consumption_versions_positive |
| stage2 | egress_private_write_finalizations | b32_finalization_actual_digest_len, b32_finalization_table_id, b32_finalization_action, b32_finalization_row_exists, b32_finalization_versions_positive |
| stage2 | b3_2_version_registry | b32_registry_kind, b32_registry_version_positive |
| stage2 | b32_synthetic_protected_rows | b32_synthetic_version_positive |
| stage2 | b32_synthetic_protected_rows_alt | b32_synthetic_alt_version_positive |
| stage2 | egress_management_operations | b32_operation_commit_iff |
| stage2 | egress_private_transaction_proofs | b32_proof_phase, b32_proof_operation_iff, b32_proof_targets_iff, b32_proof_targets_shape, b32_proof_versions_positive |

17 个 FK 将 §4.19.1 的逐对象行、§4.19.6 引用索引和两侧 RI 的独立 OID 解析合并。业务约束为 proof.b32_proof_commit_gate，属性沿 §4.19.6。实际约束全集无类型白名单截断。PK/UNIQUE 比 conkey 有序列、conindid、立即/有效属性及反向索引依赖；CHECK 比 conbin 解出的类型化表达式、pg_get_expr 与 pg_get_constraintdef，独立记录原节点树。其余未登记类型判额外。NOT NULL 依 PG16 从 pg_attribute 读取。实际全集对每阶段 A2 期望双向 EXCEPT ALL 或等价比较，名字保持原始字节，同实例保持旧 OID。

~~~sql
SELECT n.nspname, r.relname AS parent_name, r.oid AS parent_oid,
       ni.nspname AS index_schema, ic.relname AS index_name, ic.relowner,
       ix.indexrelid, am.amname, ix.indkey, ix.indclass, ix.indcollation, ix.indoption,
       ix.indnatts, ix.indnkeyatts, ix.indisprimary, ix.indisunique, ix.indisvalid,
       ix.indisready, ix.indislive, ix.indimmediate, ix.indisexclusion,
       ix.indnullsnotdistinct, ix.indisclustered, ix.indisreplident,
       pg_catalog.pg_get_expr(ix.indexprs, ix.indrelid, false) AS expressions,
       pg_catalog.pg_get_expr(ix.indpred, ix.indrelid, false) AS predicate,
       pg_catalog.pg_get_indexdef(ix.indexrelid) AS definition,
       k.oid AS owning_constraint_oid, k.conname AS owning_constraint, k.contype
FROM pg_catalog.pg_index AS ix
JOIN pg_catalog.pg_class AS r ON r.oid = ix.indrelid
JOIN pg_catalog.pg_namespace AS n ON n.oid = r.relnamespace
JOIN pg_catalog.pg_class AS ic ON ic.oid = ix.indexrelid
JOIN pg_catalog.pg_namespace AS ni ON ni.oid = ic.relnamespace
JOIN pg_catalog.pg_am AS am ON am.oid = ic.relam
LEFT JOIN pg_catalog.pg_constraint AS k
  ON k.conindid = ix.indexrelid AND k.conrelid = ix.indrelid
  AND k.contype IN ('p', 'u', 'x')
WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
ORDER BY n.nspname, r.relname, ni.nspname, ic.relname, ix.indexrelid;
~~~

逐 index 的 btree 键、排序、opclass 和 collation 由对应类型/default 从固定 PG16.15 基线解析。全部为唯一、有效、就绪、存活、立即、无表达式、无 INCLUDE、NULLS DISTINCT，只有 occupied 索引有谓词 occupies。独立索引无 owning_constraint，约束索引应绑定正确 PK/UNIQUE。索引还须比完整 pg_get_indexdef 和依赖类别。负例独立置换 CHECK 表达式、FK 操作符、索引键次序、opclass、谓词、唯一性或约束索引关系，另测缺项和额外项。 [PG16 约束目录](https://www.postgresql.org/docs/16/catalog-pg-constraint.html) · [PG16 索引目录](https://www.postgresql.org/docs/16/catalog-pg-index.html) · [CHECK 名称选择](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/catalog/heap.c#L2481-L2551)。

#### 4.19.10 阶段全集 SQL、对象键及 L 槽 3

原 L 的 preflight、precommit 和观察槽 3 共用下列目录投影的 CTE 前缀。原写端的阶段核验接本节末尾的原元组尾部，以完整单语句获得可规范化的值。观察端槽 3 固定用下列定长指纹语句。A2 指定角色的分项权限、目录解码及实际 DML/读例分别使用 §4.19.5–6、§4.19.9。此语句只取系统目录、固定核心权限和当前会话字段。历史表形状在 §11.2 的首次接触前用相同目录投影判定；实际账本行只在原受控事务的后续固定语句或合格观察槽 4 读取。该模板同时枚举系统与非系统对象，从实际目录独立取全集，禁止用期望对象键做过滤。

| 阶段 | 对账本及应用的独立预期 |
| --- | --- |
| empty | 批准置备角色与系统基线，public 应用对象、账本 schema 及账本关系均为空 |
| foundation / legacy | 第一批默认、enum、17 表与 §4.19.9 foundation 条目、44 RI、24 业务触发器、2 例程、历史 ACL。旧账本仅名为 b32_migration_history.applied，name text PK、checksum text NOT NULL |
| foundation / ordered | 同上应用目录，账本另有 position int4 NOT NULL、UNIQUE 及 position > 0，无列默认 |
| stage2 / ordered | 既有项与 §4.19.7 目标差、24 业务表、§4.19.9 目标清单、68 RI、40 业务触发器、24 例程和目标 ACL；账本同有序形状 |
| 首次中间态 / 有序已完整 | 首次执行第一批后取 foundation / ordered；已完整无待迁移以 stage2 / ordered 重验，没有目录差、升级及附加记录写入 |

两种账本均由 L 持 schema/永久普通 heap，列序取 name、checksum、position（仅 ordered），预期 applied_pkey(name)，ordered 另有 applied_position_key(position) 和 applied_position_check，完整 B-tree/表达式按第一批 Runner 冻结的建表和升级 SQL。同一有序账本分为原生创建及合法两列升级两型。升级允许 position 带 PG 快速默认产生的缺失字段存储值 {1}，当前列默认仍必须为空。其余未批准的 atthasmissing 一律拒收。历史对象的关系选项、ACL、列默认、约束、依赖、触发器/规则、继承、分区、RLS 逐字段同 §11.2 的批准清单。历史的真实输入及审定适用阶段由锁前/锁后同 OID 和账本内容共同证明。阶段清单的来源是固定源 DDL、bootstrap 和独立镜像清单。原候选实例读到的任何多项都不能回写成预期。

每行身份为 (kind, schema_name, parent_key, object_key)，键分量用 JSON 数组承载精确原值，空 schema/父对象用固定空串。保持 UTF-8 和固定 C 的字节排序，OID 取不带前导零的十进制。行型 JSON 保持类型、NULL、有序列向量和完整目录定义。只去除 SQL 模板中列出的原始 ACL、运行计数及物理存储字段，再将权限单独编码。角色路径的直接边按 membership 行验证，工作角色的例程、表/列、schema、database 与参数有效权限由各 effective 分支输出。原 SQL NULL ACL 编码为 JSON null，显式空 ACL 编码为 []，两者的 UTF-8 摘要不同。逐元组 grantor/grantee/grantable 的语义判定同时使用 §4.19.5–6 的独立展开。角色密码列排除。对对象形状、依赖及 ACL 分别用 pg_catalog.sha256(convert_to(jsonb::text,'UTF8'))，输出 64 个小写 hex，禁止截断后比较。每条依赖独立投影为起点 (classid,objid,objsubid)、终点 (refclassid,refobjid,refobjsubid)、deptype，加上本库或共享域。对同一实例按完整数值成员、重数和依赖指纹比较。L 槽 3 只对照该实例在原写事务开始前独立封存的线报快照，含启动时受控置备证据、实例身份、目录对象 OID 映射和预期字段摘要，未封存即无快照接纳资格。负例的观察预期使用该例已独立封存的实际夹具，主迁移拒收预期仍按批准的阶段清单。禁止用观察结果补写预期。跨实例语义只在 A2 原元组比较器进行，先将所有类型化 OID 及依赖端点解为限定身份和列名，再按稳定 token 序做双向比较和摘要。L 槽 3 的带实例 OID 的散列用于同一实例的连续性及回滚状态证据。系统 pin 通过固定 PG16 源码及独立目录基线识别。PG16 不为 pinned 对象写入独立的 pin 依赖行，不能以无边推导无对象。对 PG 生成且名称含实例 OID 的对象，先在本实例验证原始名字和绑定，再替换跨实例规范键及形态中的该名称字段。禁止从任意名字删除数值后缀。

| 生成对象 | 本实例原名验证 | 跨实例规范身份 |
| --- | --- | --- |
| FK RI | 用实际 trigger OID 验证 RI_ConstraintTrigger_c_ 或 RI_ConstraintTrigger_a_ 加十进制后缀。按 §4.19.6 验证精确 FK OID、两侧关系、事件、例程及引用索引 | 由受限 FK 关系限定名、约束名、child/parent、事件以及例程限定签名组成。同一 FK 的四键必须唯一；在规范 shape 与触发器定义的已解析名称位置使用这一身份 |
| TOAST 表 | 由唯一父关系的 reltoastrelid 反查，并核实际名字 pg_toast_ 加父关系 OID、namespace、relkind、父依赖与绑定列 | 由父关系限定键与 toast 类别组成 |
| TOAST 索引 | 由上述 TOAST 表的 indrelid 反查唯一系统索引，原名应为 pg_toast_ 加业务父关系 OID 再加 _index；核两列键、opclass 和授权/依赖 | 由规范 TOAST 表身份与其索引类别组成 |

先应用生成身份映射，再规范所有连接端点及带该身份的形态字段。普通业务对象、历史对象和系统固定名字逐字比较。负例造两个实例语义等同但 OID 不同的 RI/TOAST 形状，跨实例比较应同，同一实例调换 OID、改名或错绑父关系仍须拒。 [TOAST 创建与表、索引命名](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/catalog/toasting.c#L124-L205) · [TOAST 创建条件与表访问方法](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/catalog/toasting.c#L406-L431) · [内部触发器名称后缀和目录绑定](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/commands/trigger.c#L847-L882)。任何额外、无法解析项或越界均拒收。对象键重复为目录不符；依赖边按全键及重数比较，只有冻结独立基线明确具有的重数可接受。第一次核查只读原始目录；未经形状关卡不对历史关系试 SELECT、展开视图或执行其表达式。

~~~sql
WITH approved_roles AS MATERIALIZED (
  SELECT oid, rolname FROM pg_catalog.pg_roles
  WHERE rolname IN (
    'b3_2_migrator','b3_2_table_owner','b3_2_writer','b3_2_stage2_ordinary_fixture',
    'b3_2_stage2_fixture','b3_2_web','b3_2_worker','b3_2_adapter','b3_2_verifier','b3_2_fake_gateway'
  )
), empty_classes(class_name,is_empty) AS MATERIALIZED (
  VALUES
    ('pg_publication', NOT EXISTS (SELECT 1 FROM pg_catalog.pg_publication)),
    ('pg_publication_rel', NOT EXISTS (SELECT 1 FROM pg_catalog.pg_publication_rel)),
    ('pg_publication_namespace', NOT EXISTS (SELECT 1 FROM pg_catalog.pg_publication_namespace)),
    ('pg_subscription', NOT EXISTS (SELECT 1 FROM pg_catalog.pg_subscription m WHERE m.oid IS NOT NULL)),
    ('pg_subscription_rel', NOT EXISTS (SELECT 1 FROM pg_catalog.pg_subscription_rel)),
    ('pg_foreign_data_wrapper', NOT EXISTS (SELECT 1 FROM pg_catalog.pg_foreign_data_wrapper)),
    ('pg_foreign_server', NOT EXISTS (SELECT 1 FROM pg_catalog.pg_foreign_server)),
    ('pg_foreign_table', NOT EXISTS (SELECT 1 FROM pg_catalog.pg_foreign_table)),
    ('pg_user_mapping', NOT EXISTS (SELECT 1 FROM pg_catalog.pg_user_mappings m WHERE m.umid IS NOT NULL)),
    ('pg_largeobject_metadata', NOT EXISTS (SELECT 1 FROM pg_catalog.pg_largeobject_metadata)),
    ('pg_replication_origin', NOT EXISTS (SELECT 1 FROM pg_catalog.pg_replication_origin)),
    ('pg_seclabel', NOT EXISTS (SELECT 1 FROM pg_catalog.pg_seclabel)),
    ('pg_shseclabel', NOT EXISTS (SELECT 1 FROM pg_catalog.pg_shseclabel)),
    ('pg_transform', NOT EXISTS (SELECT 1 FROM pg_catalog.pg_transform)),
    ('pg_statistic_ext', NOT EXISTS (SELECT 1 FROM pg_catalog.pg_statistic_ext))
), raw_budget AS NOT MATERIALIZED (
  SELECT 1152::pg_catalog.int8
    + CASE WHEN pg_catalog.pg_column_compression(n.nspacl) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(n.nspacl),0) ELSE 262_145::pg_catalog.int8 END AS byte_bound
  FROM pg_catalog.pg_namespace n
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + CASE WHEN pg_catalog.pg_column_compression(c.relacl) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(c.relacl),0) ELSE 262_145::pg_catalog.int8 END
    + CASE WHEN pg_catalog.pg_column_compression(c.reloptions) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(c.reloptions),0) ELSE 262_145::pg_catalog.int8 END
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(c.relpartbound::pg_catalog.text),0) AS byte_bound
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + CASE WHEN pg_catalog.pg_column_compression(a.attacl) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(a.attacl),0) ELSE 262_145::pg_catalog.int8 END
    + CASE WHEN pg_catalog.pg_column_compression(a.attoptions) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(a.attoptions),0) ELSE 262_145::pg_catalog.int8 END
    + CASE WHEN pg_catalog.pg_column_compression(a.attfdwoptions) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(a.attfdwoptions),0) ELSE 262_145::pg_catalog.int8 END
    + CASE WHEN pg_catalog.pg_column_compression(a.attmissingval) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(a.attmissingval),0) ELSE 262_145::pg_catalog.int8 END AS byte_bound
  FROM pg_catalog.pg_attribute a WHERE a.attnum <> 0
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(a.adbin::pg_catalog.text),0) AS byte_bound
  FROM pg_catalog.pg_attrdef a
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + CASE WHEN pg_catalog.pg_column_compression(c.conkey) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(c.conkey),0) ELSE 262_145::pg_catalog.int8 END
    + CASE WHEN pg_catalog.pg_column_compression(c.confkey) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(c.confkey),0) ELSE 262_145::pg_catalog.int8 END
    + CASE WHEN pg_catalog.pg_column_compression(c.conpfeqop) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(c.conpfeqop),0) ELSE 262_145::pg_catalog.int8 END
    + CASE WHEN pg_catalog.pg_column_compression(c.conppeqop) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(c.conppeqop),0) ELSE 262_145::pg_catalog.int8 END
    + CASE WHEN pg_catalog.pg_column_compression(c.conffeqop) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(c.conffeqop),0) ELSE 262_145::pg_catalog.int8 END
    + CASE WHEN pg_catalog.pg_column_compression(c.confdelsetcols) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(c.confdelsetcols),0) ELSE 262_145::pg_catalog.int8 END
    + CASE WHEN pg_catalog.pg_column_compression(c.conexclop) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(c.conexclop),0) ELSE 262_145::pg_catalog.int8 END
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(c.conbin::pg_catalog.text),0) AS byte_bound
  FROM pg_catalog.pg_constraint c
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + CASE WHEN pg_catalog.pg_column_compression(i.indkey) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(i.indkey),0) ELSE 262_145::pg_catalog.int8 END
    + CASE WHEN pg_catalog.pg_column_compression(i.indcollation) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(i.indcollation),0) ELSE 262_145::pg_catalog.int8 END
    + CASE WHEN pg_catalog.pg_column_compression(i.indclass) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(i.indclass),0) ELSE 262_145::pg_catalog.int8 END
    + CASE WHEN pg_catalog.pg_column_compression(i.indoption) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(i.indoption),0) ELSE 262_145::pg_catalog.int8 END
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(i.indexprs::pg_catalog.text),0)
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(i.indpred::pg_catalog.text),0) AS byte_bound
  FROM pg_catalog.pg_index i
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + CASE WHEN pg_catalog.pg_column_compression(p.proargtypes) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(p.proargtypes),0) ELSE 262_145::pg_catalog.int8 END
    + CASE WHEN pg_catalog.pg_column_compression(p.proallargtypes) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(p.proallargtypes),0) ELSE 262_145::pg_catalog.int8 END
    + CASE WHEN pg_catalog.pg_column_compression(p.proargmodes) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(p.proargmodes),0) ELSE 262_145::pg_catalog.int8 END
    + CASE WHEN pg_catalog.pg_column_compression(p.proargnames) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(p.proargnames),0) ELSE 262_145::pg_catalog.int8 END
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(p.proargdefaults::pg_catalog.text),0)
    + CASE WHEN pg_catalog.pg_column_compression(p.protrftypes) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(p.protrftypes),0) ELSE 262_145::pg_catalog.int8 END
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(p.prosrc::pg_catalog.text),0)
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(p.probin::pg_catalog.text),0)
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(p.prosqlbody::pg_catalog.text),0)
    + CASE WHEN pg_catalog.pg_column_compression(p.proconfig) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(p.proconfig),0) ELSE 262_145::pg_catalog.int8 END
    + CASE WHEN pg_catalog.pg_column_compression(p.proacl) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(p.proacl),0) ELSE 262_145::pg_catalog.int8 END AS byte_bound
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + CASE WHEN pg_catalog.pg_column_compression(t.tgattr) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(t.tgattr),0) ELSE 262_145::pg_catalog.int8 END
    + 4::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(t.tgargs),0)
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(t.tgqual::pg_catalog.text),0) AS byte_bound
  FROM pg_catalog.pg_trigger t
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(t.typdefaultbin::pg_catalog.text),0)
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(t.typdefault::pg_catalog.text),0)
    + CASE WHEN pg_catalog.pg_column_compression(t.typacl) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(t.typacl),0) ELSE 262_145::pg_catalog.int8 END AS byte_bound
  FROM pg_catalog.pg_type t
  UNION ALL
  SELECT 1152::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_enum t
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(t.collcollate::pg_catalog.text),0)
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(t.collctype::pg_catalog.text),0)
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(t.colliculocale::pg_catalog.text),0)
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(t.collicurules::pg_catalog.text),0)
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(t.collversion::pg_catalog.text),0) AS byte_bound
  FROM pg_catalog.pg_collation t
  UNION ALL
  SELECT 1152::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_operator t
  UNION ALL
  SELECT 1152::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_opclass t
  UNION ALL
  SELECT 1152::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_opfamily t
  UNION ALL
  SELECT 1152::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_amop t
  UNION ALL
  SELECT 1152::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_amproc t
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + CASE WHEN pg_catalog.pg_column_compression(t.evttags) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(t.evttags),0) ELSE 262_145::pg_catalog.int8 END AS byte_bound
  FROM pg_catalog.pg_event_trigger t
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(t.extversion::pg_catalog.text),0)
    + CASE WHEN pg_catalog.pg_column_compression(t.extconfig) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(t.extconfig),0) ELSE 262_145::pg_catalog.int8 END
    + CASE WHEN pg_catalog.pg_column_compression(t.extcondition) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(t.extcondition),0) ELSE 262_145::pg_catalog.int8 END AS byte_bound
  FROM pg_catalog.pg_extension t
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + CASE WHEN pg_catalog.pg_column_compression(t.lanacl) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(t.lanacl),0) ELSE 262_145::pg_catalog.int8 END AS byte_bound
  FROM pg_catalog.pg_language t
  UNION ALL
  SELECT 1152::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_am t
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + CASE WHEN pg_catalog.pg_column_compression(t.polroles) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(t.polroles),0) ELSE 262_145::pg_catalog.int8 END
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(t.polqual::pg_catalog.text),0)
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(t.polwithcheck::pg_catalog.text),0) AS byte_bound
  FROM pg_catalog.pg_policy t
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(t.ev_qual::pg_catalog.text),0)
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(t.ev_action::pg_catalog.text),0) AS byte_bound
  FROM pg_catalog.pg_rewrite t
  UNION ALL
  SELECT 1152::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_inherits i
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + CASE WHEN pg_catalog.pg_column_compression(t.partattrs) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(t.partattrs),0) ELSE 262_145::pg_catalog.int8 END
    + CASE WHEN pg_catalog.pg_column_compression(t.partclass) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(t.partclass),0) ELSE 262_145::pg_catalog.int8 END
    + CASE WHEN pg_catalog.pg_column_compression(t.partcollation) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(t.partcollation),0) ELSE 262_145::pg_catalog.int8 END
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(t.partexprs::pg_catalog.text),0) AS byte_bound
  FROM pg_catalog.pg_partitioned_table t
  UNION ALL
  SELECT 1152::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_range t
  UNION ALL
  SELECT 1152::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_cast t
  UNION ALL
  SELECT 1152::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_aggregate t
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(d.datcollate::pg_catalog.text),0)
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(d.datctype::pg_catalog.text),0)
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(d.daticulocale::pg_catalog.text),0)
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(d.daticurules::pg_catalog.text),0)
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(d.datcollversion::pg_catalog.text),0)
    + CASE WHEN pg_catalog.pg_column_compression(d.datacl) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(d.datacl),0) ELSE 262_145::pg_catalog.int8 END AS byte_bound
  FROM pg_catalog.pg_database d
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + CASE WHEN pg_catalog.pg_column_compression(r.rolconfig) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(r.rolconfig),0) ELSE 262_145::pg_catalog.int8 END AS byte_bound
  FROM pg_catalog.pg_roles r
  UNION ALL
  SELECT 1152::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_auth_members m
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + CASE WHEN pg_catalog.pg_column_compression(d.defaclacl) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(d.defaclacl),0) ELSE 262_145::pg_catalog.int8 END AS byte_bound
  FROM pg_catalog.pg_default_acl d
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(a.parname::pg_catalog.text),0)
    + CASE WHEN pg_catalog.pg_column_compression(a.paracl) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(a.paracl),0) ELSE 262_145::pg_catalog.int8 END AS byte_bound
  FROM pg_catalog.pg_parameter_acl a
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + CASE WHEN pg_catalog.pg_column_compression(s.setconfig) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(s.setconfig),0) ELSE 262_145::pg_catalog.int8 END AS byte_bound
  FROM pg_catalog.pg_db_role_setting s
  UNION ALL
  SELECT 1152::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_depend d
  UNION ALL
  SELECT 1152::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_shdepend d
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(d.datcollate::pg_catalog.text),0)
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(d.datctype::pg_catalog.text),0) AS byte_bound
  FROM pg_catalog.pg_database d WHERE d.datname=pg_catalog.current_database()
  UNION ALL
  SELECT 1536::pg_catalog.int8 AS byte_bound
  FROM approved_roles r CROSS JOIN (VALUES ('session_replication_role'::pg_catalog.text)) a(parname)

  UNION ALL
  SELECT 1536::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_proc p
  UNION ALL
  SELECT 8192::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE c.relkind IN ('r','p','v','m','f')
    AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
  UNION ALL
  SELECT 4096::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid
  WHERE c.relkind IN ('r','p','v','m','f') AND a.attnum <> 0 AND NOT a.attisdropped
    AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
  UNION ALL
  SELECT 4096::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_namespace n
  UNION ALL
  SELECT 4096::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_database d
  UNION ALL
  SELECT 1152::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_conversion t
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(t.description::pg_catalog.text),0) AS byte_bound
  FROM pg_catalog.pg_description t
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(t.description::pg_catalog.text),0) AS byte_bound
  FROM pg_catalog.pg_shdescription t
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + CASE WHEN pg_catalog.pg_column_compression(t.initprivs) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(t.initprivs),0) ELSE 262_145::pg_catalog.int8 END AS byte_bound
  FROM pg_catalog.pg_init_privs t
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + CASE WHEN pg_catalog.pg_column_compression(t.spcacl) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(t.spcacl),0) ELSE 262_145::pg_catalog.int8 END
    + CASE WHEN pg_catalog.pg_column_compression(t.spcoptions) IS NULL THEN 64::pg_catalog.int8 * COALESCE(pg_catalog.pg_column_size(t.spcoptions),0) ELSE 262_145::pg_catalog.int8 END AS byte_bound
  FROM pg_catalog.pg_tablespace t
  UNION ALL
  SELECT 1152::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_sequence t
  UNION ALL
  SELECT 1152::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_ts_config t
  UNION ALL
  SELECT 1152::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_ts_config_map t
  UNION ALL
  SELECT 1152::pg_catalog.int8
    + 6::pg_catalog.int8 * COALESCE(pg_catalog.octet_length(t.dictinitoption::pg_catalog.text),0) AS byte_bound
  FROM pg_catalog.pg_ts_dict t
  UNION ALL
  SELECT 1152::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_ts_parser t
  UNION ALL
  SELECT 1152::pg_catalog.int8 AS byte_bound
  FROM pg_catalog.pg_ts_template t
  UNION ALL
  SELECT 1152::pg_catalog.int8 AS byte_bound
  FROM empty_classes
), admitted_budget AS MATERIALIZED (
  SELECT pg_catalog.count(*) AS row_count,
         COALESCE(pg_catalog.max(byte_bound),0) AS largest_row,
         COALESCE(pg_catalog.sum(byte_bound),0) AS total_bytes
  FROM (SELECT byte_bound FROM raw_budget LIMIT 65_537) AS bounded_budget
), budget_gate AS MATERIALIZED (
  SELECT CASE
    WHEN row_count > 65_536 THEN 'row_limit_exceeded'
    WHEN largest_row * CASE WHEN pg_catalog.current_setting('server_encoding') = 'UTF8' THEN 1 ELSE 4 END > 262_144 THEN 'field_limit_exceeded'
    WHEN total_bytes * CASE WHEN pg_catalog.current_setting('server_encoding') = 'UTF8' THEN 1 ELSE 4 END > 134_217_728 THEN 'catalog_work_limit_exceeded'
  END AS failure FROM admitted_budget
), source(kind,schema_name,parent_key,object_key,oid_token,shape,dep,acl) AS NOT MATERIALIZED (
  SELECT CAST('namespace' AS pg_catalog.text),
         CAST(n.nspname AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(n.nspname) AS pg_catalog.text),
         CAST(n.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(n) - CAST(ARRAY['nspacl'] AS pg_catalog.text[]) END,
         CAST('null' AS pg_catalog.jsonb),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(n.nspacl) END
  FROM pg_catalog.pg_namespace n
  UNION ALL
  SELECT CAST('relation' AS pg_catalog.text),
         CAST(n.nspname AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(c.relname) AS pg_catalog.text),
         CAST(c.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(c) - CAST(ARRAY['relacl', 'relpages', 'reltuples', 'relallvisible', 'relfrozenxid', 'relminmxid', 'relfilenode'] AS pg_catalog.text[]) END,
         CAST('null' AS pg_catalog.jsonb),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(c.relacl) END
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  UNION ALL
  SELECT CAST('attribute' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(a.attrelid) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(a.attrelid, a.attnum) AS pg_catalog.text),
         CAST(a.attrelid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.jsonb_build_array(a.attrelid, a.attname, a.atttypid, a.attlen, a.attnum, a.attndims, a.atttypmod, a.attbyval, a.attalign, a.attstorage, a.attcompression, a.attnotnull, a.atthasdef, a.atthasmissing, a.attidentity, a.attgenerated, a.attisdropped, a.attislocal, a.attinhcount, a.attcollation, a.attstattarget, a.attoptions, a.attfdwoptions, CASE WHEN a.atthasmissing AND a.atttypid = CAST('pg_catalog.int4' AS pg_catalog.regtype) AND a.attname = 'position' AND a.attrelid = pg_catalog.to_regclass('b32_migration_history.applied') THEN CAST(a.attmissingval AS pg_catalog.text) END) END,
         CAST('null' AS pg_catalog.jsonb),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(a.attacl) END
  FROM pg_catalog.pg_attribute a WHERE a.attnum <> 0
  UNION ALL
  SELECT CAST('attribute-default' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(a.adrelid) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(a.adrelid, a.adnum) AS pg_catalog.text),
         CAST(a.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(a) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_attrdef a
  UNION ALL
  SELECT CAST('constraint' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(c.connamespace, c.conrelid, c.contypid) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(c.connamespace, c.conrelid, c.contypid, c.conname) AS pg_catalog.text),
         CAST(c.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(c) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_constraint c
  UNION ALL
  SELECT CAST('index' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(i.indrelid) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(i.indrelid, i.indexrelid) AS pg_catalog.text),
         CAST(i.indexrelid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(i) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_index i
  UNION ALL
  SELECT CAST('routine' AS pg_catalog.text),
         CAST(n.nspname AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(p.proname, p.prokind, CAST(p.proargtypes AS pg_catalog.text)) AS pg_catalog.text),
         CAST(p.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(p) - CAST(ARRAY['proacl'] AS pg_catalog.text[]) END,
         CAST('null' AS pg_catalog.jsonb),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(p.proacl) END
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
  UNION ALL
  SELECT CAST('trigger' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.tgrelid) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.tgrelid, t.tgname) AS pg_catalog.text),
         CAST(t.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_trigger t
  UNION ALL
  SELECT CAST('type' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.typnamespace, t.typname) AS pg_catalog.text),
         CAST(t.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) - CAST(ARRAY['typacl'] AS pg_catalog.text[]) END,
         CAST('null' AS pg_catalog.jsonb),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t.typacl) END
  FROM pg_catalog.pg_type t
  UNION ALL
  SELECT CAST('enum' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.enumtypid, t.enumlabel) AS pg_catalog.text),
         CAST(t.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_enum t
  UNION ALL
  SELECT CAST('collation' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.collnamespace, t.collname, t.collencoding) AS pg_catalog.text),
         CAST(t.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_collation t
  UNION ALL
  SELECT CAST('operator' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.oprnamespace, t.oprname, t.oprleft, t.oprright) AS pg_catalog.text),
         CAST(t.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_operator t
  UNION ALL
  SELECT CAST('opclass' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.opcnamespace, t.opcname, t.opcmethod) AS pg_catalog.text),
         CAST(t.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_opclass t
  UNION ALL
  SELECT CAST('opfamily' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.opfnamespace, t.opfname, t.opfmethod) AS pg_catalog.text),
         CAST(t.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_opfamily t
  UNION ALL
  SELECT CAST('amop' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.amopfamily, t.amoplefttype, t.amoprighttype, t.amopstrategy, t.amoppurpose) AS pg_catalog.text),
         CAST(t.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_amop t
  UNION ALL
  SELECT CAST('amproc' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.amprocfamily, t.amproclefttype, t.amprocrighttype, t.amprocnum) AS pg_catalog.text),
         CAST(t.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_amproc t
  UNION ALL
  SELECT CAST('event-trigger' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.evtname) AS pg_catalog.text),
         CAST(t.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_event_trigger t
  UNION ALL
  SELECT CAST('extension' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.extname) AS pg_catalog.text),
         CAST(t.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_extension t
  UNION ALL
  SELECT CAST('language' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.lanname) AS pg_catalog.text),
         CAST(t.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) - CAST(ARRAY['lanacl'] AS pg_catalog.text[]) END,
         CAST('null' AS pg_catalog.jsonb),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t.lanacl) END
  FROM pg_catalog.pg_language t
  UNION ALL
  SELECT CAST('access-method' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.amname) AS pg_catalog.text),
         CAST(t.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_am t
  UNION ALL
  SELECT CAST('policy' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.polrelid, t.polname) AS pg_catalog.text),
         CAST(t.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_policy t
  UNION ALL
  SELECT CAST('rule' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.ev_class, t.rulename) AS pg_catalog.text),
         CAST(t.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_rewrite t
  UNION ALL
  SELECT CAST('inherits' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(i.inhparent) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(i.inhparent, i.inhrelid, i.inhseqno) AS pg_catalog.text),
         CAST(i.inhrelid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(i) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_inherits i
  UNION ALL
  SELECT CAST('partition' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.partrelid) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.partrelid) AS pg_catalog.text),
         CAST(t.partrelid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_partitioned_table t
  UNION ALL
  SELECT CAST('range' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.rngtypid) AS pg_catalog.text),
         CAST(t.rngtypid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_range t
  UNION ALL
  SELECT CAST('cast' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.castsource, t.casttarget) AS pg_catalog.text),
         CAST(t.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_cast t
  UNION ALL
  SELECT CAST('aggregate' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(CAST(t.aggfnoid AS pg_catalog.oid)) AS pg_catalog.text),
         CAST(CAST(t.aggfnoid AS pg_catalog.oid) AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_aggregate t
  UNION ALL
  SELECT CAST('database' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(d.datname) AS pg_catalog.text),
         CAST(d.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(d) - CAST(ARRAY['datacl', 'datfrozenxid', 'datminmxid'] AS pg_catalog.text[]) END,
         CAST('null' AS pg_catalog.jsonb),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(d.datacl) END
  FROM pg_catalog.pg_database d
  UNION ALL
  SELECT CAST('role' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(r.rolname) AS pg_catalog.text),
         CAST(r.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(r) - CAST(ARRAY['rolpassword'] AS pg_catalog.text[]) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_roles r
  UNION ALL
  SELECT CAST('membership' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(m.member) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(m.roleid, m.member, m.grantor) AS pg_catalog.text),
         CAST(m.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(m) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_auth_members m
  UNION ALL
  SELECT CAST('default-acl' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(d.defaclnamespace) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(d.defaclrole, d.defaclnamespace, d.defaclobjtype) AS pg_catalog.text),
         CAST(d.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(d) - CAST(ARRAY['defaclacl'] AS pg_catalog.text[]) END,
         CAST('null' AS pg_catalog.jsonb),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(d.defaclacl) END
  FROM pg_catalog.pg_default_acl d
  UNION ALL
  SELECT CAST('parameter-acl' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(a.parname) AS pg_catalog.text),
         CAST(a.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(a) - CAST(ARRAY['paracl'] AS pg_catalog.text[]) END,
         CAST('null' AS pg_catalog.jsonb),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(a.paracl) END
  FROM pg_catalog.pg_parameter_acl a
  UNION ALL
  SELECT CAST('role-setting' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(s.setdatabase) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(s.setdatabase, s.setrole) AS pg_catalog.text),
         CAST('0' AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(s) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_db_role_setting s
  UNION ALL
  SELECT CAST('dependency' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(d.classid, d.objid, d.objsubid) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(d.refclassid, d.refobjid, d.refobjsubid, d.deptype) AS pg_catalog.text),
         CAST(d.objid AS pg_catalog.text),
         CAST('null' AS pg_catalog.jsonb),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(d) END,
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_depend d
  UNION ALL
  SELECT CAST('shared-dependency' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(d.dbid, d.classid, d.objid, d.objsubid) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(d.refclassid, d.refobjid, d.deptype) AS pg_catalog.text),
         CAST(d.objid AS pg_catalog.text),
         CAST('null' AS pg_catalog.jsonb),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(d) END,
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_shdepend d
  UNION ALL
  SELECT CAST('current-environment' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(d.datname) AS pg_catalog.text),
         CAST(d.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.jsonb_build_array(pg_catalog.pg_encoding_to_char(d.encoding), pg_catalog.current_setting('server_encoding'), pg_catalog.current_setting('client_encoding'), pg_catalog.current_setting('server_version_num'), pg_catalog.current_setting('session_replication_role'), d.datlocprovider, d.datcollate, d.datctype) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_database d WHERE d.datname=pg_catalog.current_database()
  UNION ALL
  SELECT CAST('effective-parameter' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(r.rolname) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(a.parname) AS pg_catalog.text),
         CAST(r.oid AS pg_catalog.text),
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.jsonb_build_array(pg_catalog.has_parameter_privilege(r.oid, a.parname, 'SET'), pg_catalog.has_parameter_privilege(r.oid, a.parname, 'ALTER SYSTEM'), pg_catalog.has_parameter_privilege(r.oid, a.parname, 'SET WITH GRANT OPTION'), pg_catalog.has_parameter_privilege(r.oid, a.parname, 'ALTER SYSTEM WITH GRANT OPTION')) END
  FROM approved_roles r CROSS JOIN (VALUES ('session_replication_role'::pg_catalog.text)) a(parname)

  UNION ALL
  SELECT 'effective-routine',
         '',
         CAST(pg_catalog.jsonb_build_array(p.pronamespace) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(p.proname, p.prokind, CAST(p.proargtypes AS pg_catalog.text)) AS pg_catalog.text),
         CAST(p.oid AS pg_catalog.text),
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(r.oid, pg_catalog.has_function_privilege(r.oid, p.oid, 'EXECUTE'), pg_catalog.has_function_privilege(r.oid, p.oid, 'EXECUTE WITH GRANT OPTION')) ORDER BY r.oid) FROM approved_roles AS r) END
  FROM pg_catalog.pg_proc p
  UNION ALL
  SELECT 'effective-table',
         CAST(n.nspname AS pg_catalog.text),
         '',
         CAST(pg_catalog.jsonb_build_array(c.relname) AS pg_catalog.text),
         CAST(c.oid AS pg_catalog.text),
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(r.oid, v.privilege, pg_catalog.has_table_privilege(r.oid, c.oid, v.privilege), pg_catalog.has_table_privilege(r.oid, c.oid, v.privilege || ' WITH GRANT OPTION')) ORDER BY r.oid, v.privilege COLLATE pg_catalog."C") FROM approved_roles AS r CROSS JOIN ((VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER'))) AS v (privilege)) END
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE c.relkind IN ('r','p','v','m','f')
    AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
  UNION ALL
  SELECT 'effective-column',
         CAST(n.nspname AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(c.relname) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(a.attname, a.attnum) AS pg_catalog.text),
         CAST(c.oid AS pg_catalog.text),
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(r.oid, v.privilege, pg_catalog.has_column_privilege(r.oid, c.oid, a.attnum, v.privilege), pg_catalog.has_column_privilege(r.oid, c.oid, a.attnum, v.privilege || ' WITH GRANT OPTION')) ORDER BY r.oid, v.privilege COLLATE pg_catalog."C") FROM approved_roles AS r CROSS JOIN ((VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('REFERENCES'))) AS v (privilege)) END
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid
  WHERE c.relkind IN ('r','p','v','m','f') AND a.attnum <> 0 AND NOT a.attisdropped
    AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
  UNION ALL
  SELECT 'effective-schema',
         CAST(n.nspname AS pg_catalog.text),
         '',
         CAST(pg_catalog.jsonb_build_array(n.nspname) AS pg_catalog.text),
         CAST(n.oid AS pg_catalog.text),
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(r.oid, pg_catalog.has_schema_privilege(r.oid, n.oid, 'USAGE'), pg_catalog.has_schema_privilege(r.oid, n.oid, 'USAGE WITH GRANT OPTION'), pg_catalog.has_schema_privilege(r.oid, n.oid, 'CREATE'), pg_catalog.has_schema_privilege(r.oid, n.oid, 'CREATE WITH GRANT OPTION')) ORDER BY r.oid) FROM approved_roles AS r) END
  FROM pg_catalog.pg_namespace n
  UNION ALL
  SELECT 'effective-database',
         '',
         '',
         CAST(pg_catalog.jsonb_build_array(d.datname) AS pg_catalog.text),
         CAST(d.oid AS pg_catalog.text),
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(r.oid, v.privilege, pg_catalog.has_database_privilege(r.oid, d.oid, v.privilege), pg_catalog.has_database_privilege(r.oid, d.oid, v.privilege || ' WITH GRANT OPTION')) ORDER BY r.oid, v.privilege COLLATE pg_catalog."C") FROM approved_roles AS r CROSS JOIN ((VALUES ('CONNECT'), ('CREATE'), ('TEMP'))) AS v (privilege)) END
  FROM pg_catalog.pg_database d
  UNION ALL
  SELECT CAST('conversion' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.connamespace) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.conname) AS pg_catalog.text),
         CAST(t.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_conversion t
  UNION ALL
  SELECT CAST('description' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.classoid, t.objoid) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.objsubid) AS pg_catalog.text),
         CAST(t.objoid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_description t
  UNION ALL
  SELECT CAST('shared-description' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.classoid) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.objoid) AS pg_catalog.text),
         CAST(t.objoid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_shdescription t
  UNION ALL
  SELECT CAST('initial-acl' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.classoid, t.objoid) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.objsubid) AS pg_catalog.text),
         CAST(t.objoid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) - 'initprivs' END,
         CAST('null' AS pg_catalog.jsonb),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t.initprivs) END
  FROM pg_catalog.pg_init_privs t
  UNION ALL
  SELECT CAST('tablespace' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.spcname) AS pg_catalog.text),
         CAST(t.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) - 'spcacl' END,
         CAST('null' AS pg_catalog.jsonb),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t.spcacl) END
  FROM pg_catalog.pg_tablespace t
  UNION ALL
  SELECT CAST('sequence-parameters' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.seqrelid) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.seqrelid) AS pg_catalog.text),
         CAST(t.seqrelid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_sequence t
  UNION ALL
  SELECT CAST('text-search-config' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.cfgnamespace) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.cfgname) AS pg_catalog.text),
         CAST(t.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_ts_config t
  UNION ALL
  SELECT CAST('text-search-config-map' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.mapcfg) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.maptokentype, t.mapseqno) AS pg_catalog.text),
         CAST(t.mapcfg AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_ts_config_map t
  UNION ALL
  SELECT CAST('text-search-dict' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.dictnamespace) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.dictname) AS pg_catalog.text),
         CAST(t.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_ts_dict t
  UNION ALL
  SELECT CAST('text-search-parser' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.prsnamespace) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.prsname) AS pg_catalog.text),
         CAST(t.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_ts_parser t
  UNION ALL
  SELECT CAST('text-search-template' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.tmplnamespace) AS pg_catalog.text),
         CAST(pg_catalog.jsonb_build_array(t.tmplname) AS pg_catalog.text),
         CAST(t.oid AS pg_catalog.text),
         CASE WHEN (SELECT failure IS NULL FROM budget_gate) THEN pg_catalog.to_jsonb(t) END,
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM pg_catalog.pg_ts_template t
  UNION ALL
  SELECT CAST('class-empty' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST('' AS pg_catalog.text),
         CAST(class_name AS pg_catalog.text),
         CAST('0' AS pg_catalog.text),
         pg_catalog.to_jsonb(is_empty),
         CAST('null' AS pg_catalog.jsonb),
         CAST('null' AS pg_catalog.jsonb)
  FROM empty_classes
), encoded AS NOT MATERIALIZED (
   SELECT kind,schema_name,parent_key,object_key,oid_token,
          pg_catalog.convert_to(shape::pg_catalog.text,'UTF8') AS shape_bytes,
          pg_catalog.convert_to(dep::pg_catalog.text,'UTF8') AS dep_bytes,
          pg_catalog.convert_to(COALESCE(acl, 'null'::pg_catalog.jsonb)::pg_catalog.text,'UTF8') AS acl_bytes
   FROM source WHERE (SELECT failure IS NULL FROM budget_gate)
), checked AS NOT MATERIALIZED (
   SELECT *, COALESCE(
       pg_catalog.octet_length(kind) <= 192 AND pg_catalog.octet_length(schema_name) <= 192
       AND pg_catalog.octet_length(parent_key) <= 192 AND pg_catalog.octet_length(object_key) <= 192
       AND pg_catalog.octet_length(oid_token) <= 32
       AND pg_catalog.octet_length(shape_bytes) <= 262_144
       AND pg_catalog.octet_length(dep_bytes) <= 262_144
       AND pg_catalog.octet_length(acl_bytes) <= 262_144, false
   ) AS bound_flag
   FROM encoded
), projected AS (
  SELECT CASE WHEN bound_flag THEN kind ELSE 'limit_exceeded' END AS kind,
         CASE WHEN bound_flag THEN schema_name ELSE '' END AS schema_name,
         CASE WHEN bound_flag THEN parent_key ELSE '' END AS parent_key,
         CASE WHEN bound_flag THEN object_key ELSE '' END AS object_key,
         CASE WHEN bound_flag THEN oid_token ELSE '' END AS oid_token,
         CASE WHEN bound_flag THEN pg_catalog.encode(pg_catalog.sha256(shape_bytes),'hex') END AS shape_sha256,
         CASE WHEN bound_flag THEN pg_catalog.encode(pg_catalog.sha256(dep_bytes),'hex') END AS dependency_sha256,
         CASE WHEN bound_flag THEN pg_catalog.encode(pg_catalog.sha256(acl_bytes),'hex') END AS acl_sha256,
         bound_flag
  FROM checked
  UNION ALL
  SELECT 'limit_exceeded', '', '', failure, '', NULL, NULL, NULL, false
  FROM budget_gate WHERE failure IS NOT NULL
)
SELECT p.* FROM projected AS p
ORDER BY p.kind COLLATE pg_catalog."C", p.schema_name COLLATE pg_catalog."C",
         p.parent_key COLLATE pg_catalog."C", p.object_key COLLATE pg_catalog."C",
         p.oid_token COLLATE pg_catalog."C";
~~~

预算前缀只产生行数与字节额度标量。行数在 65,537 截止，超界只返回一个 `row_limit_exceeded` 标记，优先于同一截断样本的宽度和累计失败。样本采用何种枚举顺序都不会暴露不完整对象集合或可比较行。低于门限时预算也覆盖全集。单个保守行上界不得超过 256 KiB，序列化前累计额度不得超过 128 MiB；它们独立于线上 32 MiB/周期和 128 MiB/连接。量纲预算按未压缩逻辑上界，定长哈希排序使用冻结的 work_mem、temp_file_limit 和专用实例资源预算。通过预算才进入 JSON、UTF8 和哈希展开。正控在同一 MVCC 语句快照对照预算与实际输出计数。输出阶段仍逐字段校验、定长并在接收端逐帧计量。任一预算或形状失败作废整个槽，槽 4 不派发。A07 单列 65,536/65,537、单值超界、累计超界及同一超界输入换计划的唯一标记，并留独立冷暖余量证据。

原元组通道由同一已封存模板装配，在预置、前置和提交前的 A2 指定连接使用。保留 WITH 中从 approved_roles 到 checked 的 SQL，替换 projected CTE 和最后的 SELECT（去掉 checked 后的逗号），追加以下封存尾部。该通道先核 bound_flag 和全行数，接收端使用独立容量预算。raw 三字段只进入本地受限比较器，不进日常输出。跨实例比较先解引用 type/index/dependency/owner 等结构 OID，节点树用同版本内建定义反解析得到语义表示，原树与 OID 另存。失败观察始终只派发上面的定长指纹 SQL，无原元组通道和临时规范化调用。

~~~sql
SELECT raw.*
FROM (
  SELECT kind, schema_name, parent_key, object_key, oid_token,
         CASE WHEN bound_flag THEN pg_catalog.convert_from(shape_bytes,'UTF8') END AS shape_raw,
         CASE WHEN bound_flag THEN pg_catalog.convert_from(dep_bytes,'UTF8') END AS dependency_raw,
         CASE WHEN bound_flag THEN pg_catalog.convert_from(acl_bytes,'UTF8') END AS acl_raw,
         bound_flag
  FROM checked
  UNION ALL
  SELECT 'limit_exceeded', '', '', failure, '', NULL, NULL, NULL, false
  FROM budget_gate WHERE failure IS NOT NULL
) AS raw
ORDER BY raw.kind COLLATE pg_catalog."C", raw.schema_name COLLATE pg_catalog."C",
         raw.parent_key COLLATE pg_catalog."C", raw.object_key COLLATE pg_catalog."C",
         raw.oid_token COLLATE pg_catalog."C";
~~~

固定 PG16.15 镜像、平台、原始目录指纹和现场定义反解析均须按 §4.19.11 封存。A2 主比较只在预算与身份通过后接收有界原值。L 观察只派发定长投影，禁止用原元组通道或额外查询补证。

##### 4.19.10.1 PostgreSQL 16.15 目录覆盖 manifest

清单以 PostgreSQL 16 系统目录表为固定范围。以下每个类只能走表中记录的覆盖方式。B0 在此独占集群用 `pg_class`、`pg_namespace` 和上游定义核系统 catalog 身份，独立比对冻结的 64 类和实际 class OID／共享属性，镜像升级即重审。A2/L 在线源同时取 relation/attribute 全投影，任何额外 catalog class 同样违反镜像清单。核心系统视图按自身 relation、rule、类型和权限比较，受保护的底层目录不为此开放通用权限。 [PG16 系统目录表](https://www.postgresql.org/docs/16/catalogs-overview.html)

| 目录类 | 实际覆盖 | 独立预期及范围 |
| --- | --- | --- |
| `pg_aggregate` | aggregate 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_am` | access-method 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_amop` | amop 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_amproc` | amproc 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_attrdef` | attribute-default 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_attribute` | attribute / effective-column 行 | 原始 attnum 非零全集含负号，保留 attacl 原态。正号业务列和负号系统属性分组，后者直接 ACL 无条目，有效权含表级来源。按 §4.19.5 双向比较。 |
| `pg_authid` | 专用来源 | 通过 pg_roles 投影全部非凭据字段。额外角色、属性或归属漂移双向拒绝，rolpassword 不进入 SQL 结果；B0 在认证边界登记凭据是否配置，仅留布尔，不输出值。 |
| `pg_auth_members` | membership 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_cast` | cast 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_class` | relation / effective-table 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_collation` | collation 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_constraint` | constraint 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_conversion` | conversion 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_database` | database / effective-database 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_db_role_setting` | role-setting 行 | 默认实例要求全集空；GUC 的作用域和真实会话值按 §4.19.6.1 验证。 |
| `pg_default_acl` | default-acl 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_depend` | dependency 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_description` | description 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_enum` | enum 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_event_trigger` | event-trigger 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_extension` | extension 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_foreign_data_wrapper` | class-empty 单行 | 任何 wrapper，默认期望 true。 |
| `pg_foreign_server` | class-empty 单行 | 任何 server，默认期望 true。 |
| `pg_foreign_table` | class-empty 单行 | 任何 foreign-table 参数，默认期望 true。 |
| `pg_index` | index 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_inherits` | inherits 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_init_privs` | initial-acl 行 | 独立比较对象、子对象、privtype 和初始 ACL。系统/扩展按冻结置备，业务无初始 ACL 行增加。 |
| `pg_language` | language 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_largeobject` | 专用来源 | B0 原表零数据页，L 用大对象元数据独立零断言。禁止追加 payload 读取；原始目录无效孤儿页只在 B0 检查，因此要求置备至收尾期间无其他目录写者。 |
| `pg_largeobject_metadata` | class-empty 单行 | 仅元数据存在性，不读大对象负载，默认期望 true。 |
| `pg_namespace` | namespace / effective-schema 行 | 阶段名称精确规则在下文；系统和生成 namespace 采用冻结实测预期。 |
| `pg_opclass` | opclass 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_operator` | operator 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_opfamily` | opfamily 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_parameter_acl` | parameter-acl / effective-parameter 行 | 置备、前置、提交前和目标态均为零显式授权，另核 session_replication_role 四个有效值；任何额外参数 ACL 原值可比并拒绝。 |
| `pg_partitioned_table` | partition 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_policy` | policy 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_proc` | routine / effective-routine 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_publication` | class-empty 单行 | 空 publication 也须拒绝，默认期望 true。 |
| `pg_publication_namespace` | class-empty 单行 | 原 schema 成员，默认期望 true。 |
| `pg_publication_rel` | class-empty 单行 | 原关系成员，包括列和过滤表示的任何登记，默认期望 true。 |
| `pg_range` | range 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_replication_origin` | class-empty 单行 | 原目录标识存在性，默认期望 true。 |
| `pg_rewrite` | rule 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_seclabel` | class-empty 单行 | 任意本库标签对象，默认期望 true。 |
| `pg_sequence` | sequence-parameters 行 | 列出 seqrelid 与 seqtypid、seqstart、seqincrement、seqmax、seqmin、seqcache、seqcycle；业务及账本序列零，系统差只取镜像清单。 |
| `pg_shdepend` | shared-dependency 行 | 记录 dbid 和全部依赖端点。其他库的共享边同独立集群清单比，不能用本库 OID 解析其他库对象。 |
| `pg_shdescription` | shared-description 行 | 系统逐条比较，目标数据库标记来自独立 B0 冻结值。其他用户共享注释预期为零。 |
| `pg_shseclabel` | class-empty 单行 | 任意共享标签对象，默认期望 true。 |
| `pg_statistic` | 专用来源 | 存运行期采样值，排除数据行和表达式求值。表、列、ACL、依赖在普通目录全集核，统计配置通过 pg_attribute 等核。 |
| `pg_statistic_ext` | class-empty 单行 | 任何 CREATE STATISTICS 目录定义，默认期望 true。 |
| `pg_statistic_ext_data` | 专用来源 | B0 原表独立证明零数据行，L 通过 pg_statistic_ext 零定义判定。不输出统计值。 |
| `pg_subscription` | class-empty 单行 | 只投影 oid，禁止读取 subconninfo，默认期望 true。 |
| `pg_subscription_rel` | class-empty 单行 | 原关系成员，默认期望 true。 |
| `pg_tablespace` | tablespace 行 | 系统只允许已冻结的 pg_default / pg_global；其余零。目录不能证明实际物理位置，外部存储仍由合同 §14 核。 |
| `pg_transform` | class-empty 单行 | 任意类型/语言 transform，默认期望 true。 |
| `pg_trigger` | trigger 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_ts_config` | text-search-config 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_ts_config_map` | text-search-config-map 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_ts_dict` | text-search-dict 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_ts_parser` | text-search-parser 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_ts_template` | text-search-template 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_type` | type 行 | 系统从独立镜像逐项封存；用户对象仅接受对应阶段的精确来源。 |
| `pg_user_mapping` | class-empty 单行 | L 只在 pg_user_mappings 读 umid，B0 对原系统表另验零，默认期望 true。 |

- 本库 namespace 的完整预期为 `pg_catalog`、`pg_toast`、`information_schema`、`public`，仅 foundation/legacy、foundation/ordered、stage2/ordered 另有 `b32_migration_history`。在规范化比较器中逐名称及身份作双向差。history schema 只接纳本节账本限定对象、其键、自动复合类型和已验 TOAST。系统名称只由镜像白名单接纳，无 `pg_*` 通配豁免。正式阶段 probe schema、临时 namespace 和其他非 public schema 的预期为空。隔离负例在独立夹具追加封存条目，不能修改正式阶段清单。
- 对每个 class-empty 项都返回一行，缺行、重复、`false` 都不能用空目录解释为通过。B0 在接入前用下列标量零对象证明约束受限目录，并在自己的置备代次内锁定。L 的 pg_user_mappings 视图之所以可作为零映射证明，是因为它覆盖所有合法映射的 server join，且无按用户过滤；B0 的原表零证据排除孤儿行。pg_largeobject 与统计值无运行读取路径，只在 B0 核有效覆盖范围，之后禁止其他角色/进程写这些目录。默认阶段不复用 B0 连接执行 L 的阶段门。
- publication 空对象、publication 成员、FDW server 边和空大对象元数据分例。零类负例使用单项合成目录行，在能保持实际 PG 依赖的隔离夹具另用单一根对象及其必要派生边；不向运行实例安装 FDW 或建立外部连接。另测共享标签、tablespace、同名注释变更、初始 ACL、序列参数变化、用户 schema 及 pg 前缀对象。每类都测缺少应有行和凭空多行。固定预期、原元组和依赖证据分档，零类不相等或 scope 不明确为 catalog_manifest_mismatch，观察槽失败零账本查询。
- 原 SQL 统计预算先计来源行并计算字节额度。文本、bytea 和可二进制转为 text 的 pg_node_tree 先以原 varlena 逻辑长度计，避免先做 JSON 和完整 UTF-8 输出；数组、ACL、向量只接纳未压缩的原 datum，以未压缩 datum 字节数和保守序列化倍率上界计，压缩/不可识别表示在预算门拒收。固定字段与键预留每行 1,152 字节，有效 ACL 计算按最大十角色另计固定额度。非 UTF8 观察夹具只在经批准的转换域用四倍系数，多于预算即拒。字段系数、源字段覆盖及未知类型处置必须与锁定目录定义复验。合成向量与静态解析只提供规格证据，A07 另核正余量。 预算中的 `octet_length` 按字节计，见 [text 字节数](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/utils/adt/varlena.c#L724-L736) · [bytea 字节数](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/utils/adt/varlena.c#L2958-L2970) · [pg_node_tree 到 text 的二进制转换](https://github.com/postgres/postgres/blob/REL_16_15/src/include/catalog/pg_cast.dat#L329-L331)。另见 [text_length 的字符计数](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/utils/adt/varlena.c#L692-L722)，其中单字节编码的快速路径不能用来证明 UTF-8 的字符计数无需解压。

B0 的原系统表标量断言如下。只存各布尔和来源，不加到 L 槽，也不开放凭据或大对象内容。

~~~sql
SELECT NOT EXISTS (SELECT 1 FROM pg_catalog.pg_user_mapping) AS mappings_empty,
       NOT EXISTS (SELECT 1 FROM pg_catalog.pg_largeobject) AS largeobject_pages_empty,
       NOT EXISTS (SELECT 1 FROM pg_catalog.pg_statistic_ext_data) AS extended_statistics_data_empty;
~~~

##### 4.19.10.2 Prisma 提取器规范与批准向量

固定 Prisma 7.10.1，方向 `db-to-schema`，提取器 `b3-2-prisma-pg16-token-v2`。使用锁定 PG16.15 lexer/parser 的纯离线模块，正常输入为严格 UTF-8，`standard_conforming_strings=on`，默认 schema `public`。源码、加载图和版本由 §4.19.11 封存。词法器保留 token 原始字节、类别及边界，至少区分 word、quoted_identifier、integer、numeric、string、dollar_string、operator、punct。上下文名称通过 PG 语法树解析，普通标识折叠、引号内字节及连接字符串的换行语义按 PG16，注释和空白仅在 PG 判为无语义时剔除。未知 lexer 类别默认拒收。

| 可接纳语句 | 对象和动作规则 |
| --- | --- |
| CREATE [UNIQUE] INDEX name ON qualified_table … | 保留完整生成定义、表限定键、index 名及原句。普通表索引支持 USING、表达式、键列、排序、opclass、INCLUDE、谓词。每个可见语义项均需完整消费。 |
| DROP INDEX qualified_index | 仅一个对象，必须用 SQL 端冻结目录解析出父表与完整定义指纹。 |
| ALTER TABLE qualified_table … | 只允许 ADD COLUMN、DROP COLUMN、ALTER COLUMN TYPE（含 USING）、SET/DROP DEFAULT、SET/DROP NOT NULL，以及 ADD/DROP CONSTRAINT。多动作拆成有序记录，逐项保留原语句的完整序列及零基动作号。 |
| 其余 | 含 RENAME、CREATE/DROP TABLE、TYPE、VIEW、函数、GRANT、未知子命令、无法定位父对象、未消费、缺结束分号及重复项，统一 fail-closed。需扩展时升版、复核并追加向量。 |

每条规范记录是无额外空白的 UTF-8 JSON 数组 `[Prisma, 提取器, 方向, [schema,父关系,对象], 类别, 动作, 动作序号, 完整 token 数组]`，数组元素为 `[token类别, 原字节的 UTF-8 字符串]`。DROP 或部分定义另绑定 SQL 原对象的冻结目录定义 SHA-256。ADD/CREATE 以完整生成定义为批准输入。退出 0 仅接受双方空集。退出 2 需人工批准的非空集合及完整逐项相等。其他退出、未消费、重复、语法或绑定错按合同字典失败。真实 CLI 输出和批准条目留 A4 同输入复验。

以下是独立手工定位的非空对照。SQL 端父对象身份由合成清单固定，两个动作均为新增定义。记录分别为以下两行，无 BOM 或尾换行参与散列。独立预期不得由待验提取器反写。

~~~sql
ALTER TABLE b32_drift_vector.sample
  ADD CONSTRAINT sample_count_check CHECK ("count" > 0);
CREATE UNIQUE INDEX sample_count_key ON b32_drift_vector.sample ("count");
~~~

~~~text
["7.10.1","b3-2-prisma-pg16-token-v2","db-to-schema",["b32_drift_vector","sample","sample_count_check"],"constraint","ADD",0,[["word","ALTER"],["word","TABLE"],["word","b32_drift_vector"],["punct","."],["word","sample"],["word","ADD"],["word","CONSTRAINT"],["word","sample_count_check"],["word","CHECK"],["punct","("],["quoted_identifier","\"count\""],["operator",">"],["integer","0"],["punct",")"],["punct",";"]]]
["7.10.1","b3-2-prisma-pg16-token-v2","db-to-schema",["b32_drift_vector","sample","sample_count_key"],"index","CREATE",0,[["word","CREATE"],["word","UNIQUE"],["word","INDEX"],["word","sample_count_key"],["word","ON"],["word","b32_drift_vector"],["punct","."],["word","sample"],["punct","("],["quoted_identifier","\"count\""],["punct",")"],["punct",";"]]]
~~~

第一行 SHA-256 为 `5bd4073c6b8bd435cd833d99a8d522a3b337ede5b2019e1da89b9c4043d75cba`，第二行为 `8af3ae4931f859c286b802a7bbdb909a58b89e6c1e0f4a19839cc4629d90294e`。这两项仅在合成批准集合 `approved:test-vector`、exit 2 接纳。精确控制还包括 exit 0 的纯注释空集、只改 CHECK 常量、只换列序、同名改定义、删除/重复记录、多动作换序、非 public 的限定对象、未闭合引号、dollar quote 内分号及 RENAME 的明确拒绝。合成记录不得加入真实批准清单。

#### 4.19.11 隔离实测前置清单

“文本已定”表示当前设计可独立复核。行中的缺件在对应取证前须补齐，任何缺件均不能从候选实例读到的实际值反写成预期。制备参考镜像或候选输入需另行授权置备，完整隔离验收按 v0.20 候选 §19。

| 交付件 | 设计阶段可固定 | 一次性置备及执行凭证 |
| --- | --- | --- |
| PostgreSQL | 精确 16.15，指定发行基线目标为 16.15-alpine，现有第一批用浮动 postgres:16-alpine | 镜像完整 tag、manifest/平台镜像 digest、OS/arch、服务端构建和启动配置尚待冻结。禁止根据 tag 代填 digest。 |
| initdb 与数据库 | 设计选定 UTF8、libc、C locale，目标从 template0 建，client UTF8；固定候选 `--encoding=UTF8 --locale-provider=libc --locale=C` | 实际 initdb、postgres 参数和客户端启动配置逐项固定。记录专用存储、资源上限及环境控制，实际版本和编码双证留原连接。 |
| B0 bootstrap | §2.1.1 的三块 SQL、标记和凭据槽规范，第一批既有脚本 Blob `5dd6520aeb9e6dc01ca96947316633281c028801` 仅作对照 | 独立 B0 执行件 SHA-256、来源、渲染模板指纹、实际 grantor 与角色图留待封存。密码、连接串及含秘密的原始模板不入报告。 |
| 初始 ACL、参数与库设置 | §2.1.1 登记 T/W default ACL、零参数 ACL、零数据库角色设置、两条成员边和原会话 origin | B0 参考快照、原元组的 NULL/空差、各实际角色与系统主体、真实有效 ACL/SET 路径和受控比较器指纹，现场独立取得。 |
| 系统目录阶段基线 | §4.19.10.1 固定目录类、对象键、空项、阶段范围以及主/观察读取协议 | 独立同镜像参考实例封存系统清单、系统绑定和归一化定义。候选实例只提交实际结果；观察比对用同一实例的独立写入前封存夹具，均留生成者、来源、字节 SHA 及审批。 |
| 函数定义 SHA-256 | 固定声明、源码块和装配顺序，规范函数定义按固定 pg_catalog 路径和 UTF8/LF | 24 个服务端 `pg_get_functiondef` 指纹在获准的独立参考构建生成，核例程的精确身份、规范字节及源码向量。Markdown Blob 与独立定义指纹分别登记。 |
| Prisma | 7.10.1，提取器 token-v2 的闭集、对照及比较方向已固定 | 提取器制成件及 SHA、CLI 和 schema/config 输入、真实差异审批待 A4。 |
| L 槽与 A07 | 单物理连接 3/4 条工作查询，槽 3 预展开界、线上限制、边界向量。候选服务端 `work_mem=4MB`、`temp_file_limit=128MB`，需随镜像运行配置封存 | 逐类字段、行基数、大小、服务器内存/临时文件预算和响应逐帧上界。原 v0.2 的预冻结测量只取冷暖时延、容量和余量，未执行。 |
| 候选 Runner 和适配器 | §2.2.1 装配，合同 §12–§14 的物理连接、截止、可信写点、独占和销毁，锁定 JavaScript pg 8.23.1 / pg-protocol 1.16.1 和 Node 22.x 要求 | Node 补丁、二进制 SHA、平台、候选源码和源码差、传输适配器、CLI/观察/协议单元实际加载图及独占能力待封存，之后核 trace。现有 Runner 只作为基准。 |
| 独立预期生成器 | 从锁定镜像、批准 B0、第一批与精确 SQL、装配清单以及本稿覆盖表（含 §3 完整 helper 元组、§4.14.4 两条调用边与 §4.19.5 负号属性）派生预期，实际数据通道只允许读结果 | 单独冻结生成器实现/哈希、PG 参考环境、每阶段原始元组和语义摘要、审批及不依赖候选读取的轨迹。跨实例语义与同实例 OID 连续性各留证。 |
| probe manifest | §4.20–4.21 的源差、临授、匹配键、上下文和场景判据。业务 DDL 及函数只以本稿的正式装配为准。 | 每个 probe 的精确 DDL/构造器、关系与替换签名、脚本 SHA、权限前后、OID、动态连接证据、正反向量、清理与单独销毁结果。候选交付物须把这些录入完整 manifest，探针 OID 与现场结果留独占实例生成。 |

### 4.20 A5：同源 probe 的真实 trigger 执行上下文

§4.14.5 的 A5 数据构造与首错表继续有效；本节补齐可执行上下文。A5 不能把 trigger function 当作普通 SQL 函数调用，也不能把 TG_* 变量、NEW/OLD 或 pg_trigger_depth() 伪装成普通函数参数。PostgreSQL 只在真实触发器执行时提供这些上下文。

#### 4.20.1 普通入口与 trigger function 的边界

1. b32_proof_commit_gate、b32_proof_insert_guard、b32_plan_insert_guard、b32_seal_insert_guard、b32_consumption_insert_guard、b32_synthetic_before_guard、b32_synthetic_after_verifier、b32_finalization_insert_guard、b32_operation_insert_guard、b32_guard_foundation、b32_reject_mutation 都是 RETURNS trigger 函数；不得通过 SELECT public.<trigger_function>(...) 直接调用。
2. 不得给普通函数增加 p_tg_relid、p_tg_op、p_new、p_old、p_trigger_depth 等参数来模拟上下文；这些参数不是 PostgreSQL trigger context。
3. A5 可以有普通 probe runner / fixture seed / snapshot reader。它们只负责写入 probe schema、读取 probe schema或触发实际 DML；不得引用 TG_RELID、TG_OP、TG_WHEN、TG_LEVEL、TG_NAME、TG_NARGS、NEW、OLD，也不得把 pg_trigger_depth() 当作可注入参数。
4. 所有需要验证 TG_*、NEW/OLD 或 pg_trigger_depth() 的分支，必须通过 CREATE TRIGGER / CREATE CONSTRAINT TRIGGER 绑定真实 probe trigger function，再由普通 runner 对 probe 表执行 DML 触发。
5. 普通 runner 的 SECURITY DEFINER 身份与 trigger function 的 SECURITY INVOKER/DEFINER 身份分别按生产函数的真实调用链配置；session_user 必须保留实际 O/M 登录，不能用 SET SESSION AUTHORIZATION 或伪造 session_user。

#### 4.20.2 probe trigger context 矩阵

| trigger function / branch | probe binding | 预期 trigger context | current_user / session_user | OLD / NEW | depth |
|---|---|---|---|---|---:|
| b32_proof_insert_guard | proof BEFORE INSERT ROW | BEFORE / ROW / INSERT；TG_RELID=probe proofs OID；TG_NAME 保持正式触发器名 | W / O（ORDINARY）或 W / M（MANAGEMENT_C） | NEW 有效，OLD 不可读 | 1 |
| b32_proof_commit_gate | proof AFTER INSERT ROW DEFERRABLE INITIALLY DEFERRED constraint trigger | AFTER / ROW / INSERT；TG_RELID=probe proofs OID；TG_NAME=b32_proof_commit_gate；TG_NARGS=0 | W / O 或 W / M | NEW 为真实插入的 probe proof，OLD 不可读 | 1 |
| b32_plan_insert_guard | plan BEFORE INSERT ROW | BEFORE / ROW / INSERT；TG_RELID=probe plan OID | W / O | NEW 有效 | 1 |
| b32_seal_insert_guard | seal BEFORE INSERT ROW | BEFORE / ROW / INSERT；TG_RELID=probe seals OID | W / O | NEW 有效 | 1 |
| b32_synthetic_before_guard | 两张 synthetic 表 BEFORE INSERT/UPDATE/DELETE ROW | BEFORE / ROW；TG_OP 为实际 DML；TG_RELID 为对应 probe 表 OID | W / O | INSERT 仅 NEW；UPDATE OLD+NEW；DELETE 仅 OLD | 1 |
| b32_synthetic_after_verifier | 两张 synthetic 表 AFTER INSERT/UPDATE/DELETE ROW | AFTER / ROW；TG_OP 为实际 DML；TG_RELID 为对应 probe 表 OID | W / O | INSERT 仅 NEW；UPDATE OLD+NEW；DELETE 仅 OLD | 1 |
| b32_consumption_insert_guard | consumption BEFORE INSERT ROW，由 synthetic BEFORE guard 内部 INSERT 触发 | BEFORE / ROW / INSERT；TG_RELID=probe consumption OID | W / O | NEW 有效 | 2 |
| b32_finalization_insert_guard | finalization BEFORE INSERT ROW，由 after_verifier 内部 INSERT 触发 | BEFORE / ROW / INSERT；TG_RELID=probe finalization OID | W / O | NEW 有效 | 2 |
| b32_operation_insert_guard | operations BEFORE INSERT ROW | BEFORE / ROW / INSERT；TG_RELID=probe operations OID | T / M | NEW 有效 | 1 |
| b32_guard_foundation（operations branch） | operations BEFORE UPDATE OR DELETE ROW | BEFORE / ROW；TG_OP 为实际 UPDATE/DELETE；TG_RELID=probe operations OID | W / M（commit/negative/terminal path）；T / M（immutable/identity path） | UPDATE OLD+NEW；DELETE 仅 OLD | 1 |
| b32_reject_mutation | evidence BEFORE UPDATE/DELETE/TRUNCATE；registry BEFORE INSERT/UPDATE/DELETE/TRUNCATE；history BEFORE TRUNCATE（均 STATEMENT） | BEFORE / STATEMENT；TG_OP 为实际事件；按正式绑定记录 TG_NAME | T / M（通过 table-owner runner；该函数本身不作身份放行） | 不得读取 OLD/NEW | 1 |

b32_guard_foundation() 在其他第一批 history 关系上的绑定保留第一批真实调用上下文；不得把 operations branch 的 W/M 或 T/M 结果外推到其他关系。所有 runner 均不得使用 SET ROLE/SET SESSION AUTHORIZATION 伪造身份；current_user 必须由 runner 的真实 owner 和 SECURITY 属性自然产生，session_user 必须保留实际 O/M 登录。

pg_trigger_depth() 的 1/2 必须在实际触发器内采集；不得以 runner 调用深度、函数调用层数或人为常量替代。对 AFTER constraint trigger，必须在 deferred event 真正执行时记录 depth，而不是在 INSERT 语句返回时推断。表中的 current_user/session_user 是触发器函数体内实际可见值；尤其 proof/plan/seal/synthetic 的 INVOKER 守卫必须由 W-owned runner 触发，否则会看到 T 并错误命中 identity_context。

#### 4.20.3 同源 gate probe 的对象与 SQL 绑定

为每次 probe 创建独立临时 schema（本文用 b32_a5_probe 表示，实际名称应带随机后缀）。其中按精确 SQL v0.1 及第一批 DDL 复制 gate 实际读集的九张表（proof、operations、plan、seal、consumption、finalization、registry 和两张 synthetic），保留列类型、NULL/CHECK、collation 和相关键/索引；另复制第一批 `egress_fixed_gate` 的精确关系形状与 `id=1` 行，供 helper 的 NULL 锁定模式使用。唯一允许的为每例预先登记的结构差异。读对象一对一映射到随机 schema 同短名 OID。按构型选择子集，锁定构型必须同时创建 §4.20.6.1a 的 proof BEFORE 副本。另在该 schema 创建 T-owned 的 `b3_2_ordinary_scope_helper(uuid)` probe 副本，以及 W-owned 的 `b3_2_ordinary_proof_head_fixture_probe(jsonb)` 和 `b32_proof_commit_gate_probe()`。proof-head probe 必须保持正式函数的输入/输出、SECURITY DEFINER、固定 search_path、目标校验与 proof INSERT 顺序，唯一额外的调用映射是将 helper 调用改为 `b32_a5_probe.b3_2_ordinary_scope_helper(NULL::pg_catalog.uuid)`；gate probe 将 helper 调用映射为 `b32_a5_probe.b3_2_ordinary_scope_helper(v_proof_id)`。helper 副本保留 TABLE 返回形状、SECURITY DEFINER、固定 search_path、身份/深度/当前 backend/xid 约束与 W-only EXECUTE，所有关系引用均映射到 probe schema。proof-head 锁定测试走 NULL 模式，deferred gate 测试走非 NULL 读取模式，严禁回调正式 public helper 或读取正式表。全链/单守卫另按绑定和依赖纳入关系与约束。同源目录不包含 A6 的正式表同连接 reader。

**按调用点封存的映射。** 下表缩写为本稿中相应的全名。每个 FROM/JOIN/INSERT、regclass 字面量、helper 函数调用及读取用列类型锚分别用 (源例程完整签名、章节步骤/语句、同语句关系出现序号、读/写/函数/类型/身份、源对象 OID、探针对象 OID) 封存。相同关系在多个 JOIN 中逐处列入。一处漏映射或新调用点无登记即拒；启用指定 fault reader 时只替换单个 SELECT 点，核其列序、类型/NULL/对照返回。固定 PG 核心函数和类型（含 public."ManagementState" 的精确历史 enum）从原冻结目录解析，任何依赖例外均显式登记且无正式表数据访问。

| 例程与步骤 | 同名 probe 关系（实际 SQL 读/写处） |
|---|---|
| ordinary proof-head | W-owned proof-head probe 映射 helper NULL 锁定调用；helper 对 probe `egress_fixed_gate(id=1)` 执行唯一 FOR UPDATE；proof 预读（backendPid/transactionId）、proof INSERT/RETURNING 与 main/alt synthetic 目标读取/锁定全部映射到 probe OID |
| deferred gate 1 | proof 当前头 1 读；registry 4 读（proof_schema/projection/digest/row_id_encoding）；probe proof 的 TG_RELID |
| deferred gate 2–4 | step 2 MANAGEMENT_C operations 1 读；ORDINARY 无该边。step 3 plan 1 次合计，step 4 无读取 |
| deferred gate 5 | seal 2 次计数/单条；registry 1 次算法及 4 次 plan 版本；plan 3 次（版本、逐项、封存重算） |
| deferred gate 6 | gate 原读点 plan 7、consumption 6、finalization 6；另映射对 probe helper 的调用。helper probe 副本额外读取 proof 1、plan 1、consumption 1、finalization 1 个 FROM/JOIN 位置，只返回 ordinal 与三个 xid；不得调用正式 helper 或读取正式关系 |
| deferred gate 7 | plan 与 finalization 各 1 读；两张 synthetic 各 3 读，覆盖存在/计数、真实行投影和 DELETE 零行 |
| proof BEFORE / operations history | proof BEFORE 只在 MANAGEMENT_C 登录允许且形态合法后读 operations 来源 1 次，registry 4 次；operations history 窄 UPDATE 读当前 proof 1 次，终态事件的 TG_RELID 期望映射到同名 probe operations |
| plan BEFORE | registry 4、proof 1、plan 3、seal/consumption/finalization 各 1、两张 synthetic 各 2 |
| seal BEFORE | registry 9、proof 1、plan 4、seal/consumption/finalization 各 1 |
| synthetic BEFORE | registry 6、proof/plan/seal/consumption 各 1；INSERT consumption 1；两张 synthetic 的真实 TG_RELID |
| nested consumption BEFORE INSERT | registry 6、proof/plan/seal/consumption 各 1；consumption 的 TG_RELID |
| synthetic AFTER | registry 6、proof/seal/consumption/finalization 各 1、plan 2、两张 synthetic 各 2；INSERT finalization 1；三处主表和一处副表 TG_RELID regclass 字面量 |
| nested finalization BEFORE INSERT | registry 6、proof/seal/consumption/finalization 各 1、plan 2；finalization 的 TG_RELID |
| operations INSERT / immutable | 无业务表读写边；operations INSERT 的唯一 schema 常量映射见下。registry immutability 绑定真实语句事件 |

在 probe schema 中创建 T-owned 的 `b3_2_ordinary_scope_helper(uuid)` probe 副本、W-owned 的 `b3_2_ordinary_proof_head_fixture_probe(jsonb)` 和 W-owned 的 `b32_proof_commit_gate_probe()` RETURNS trigger。helper 副本与正式 `public.b3_2_ordinary_scope_helper(uuid)` 保持相同输入/输出签名、完整 PL/pgSQL 分支、身份与深度判定、backend/xid/phase 绑定、LEFT JOIN 形状、SQLSTATE、错误标签、VOLATILE/PARALLEL/SECURITY/search_path 属性；唯一关系差异是把固定 `public.<relation>` 替换为对应 `b32_a5_probe.<relation>`。helper probe 的直接 EXECUTE 仅授 W，不授 O/M/P/L/PUBLIC。proof-head probe 的直接 EXECUTE 仅授 O；gate probe 只绑定 deferred constraint trigger，不授 O/M/P 直接 EXECUTE。proof-head probe 是 `public.b3_2_ordinary_proof_head_fixture(jsonb)` 的同源副本，保持参数/返回、目标规范化顺序、身份与首错、目标行锁定、proof INSERT、SECURITY DEFINER 和固定 search_path；其唯一函数调用映射是 `b32_a5_probe.b3_2_ordinary_scope_helper(NULL::pg_catalog.uuid)`。gate probe 是 `public.b32_proof_commit_gate()` 的同源副本，保持完整 PL/pgSQL 分支、七步读取顺序、谓词、SQLSTATE、错误标签、聚合/反连接逻辑、变量类型、SECURITY DEFINER 与固定 search_path。其 helper 调用必须从正式函数名映射为 `b32_a5_probe.b3_2_ordinary_scope_helper(v_proof_id)`；禁止回调正式 public helper。允许的 source diff 只有：
- 将正式读表的 schema-qualified relation 替换为对应 probe relation；
- 将 proof-head 与 gate probe 的 helper 调用分别映射为 NULL/非 NULL 模式的同签名 probe helper；
- 将 TG_RELID 的预期 relation OID 改为本次 probe proof relation；
- 将合同允许的独立 reader-fault 对象替换到指定读取点。函数定义和绑定对象的名字迁入 probe schema，正式触发器名保持不变。
不得改写校验顺序、合并步骤、改用不同聚合、吞掉原生异常、把 TG_* 转成普通参数，或把多个读对象合并成一个预计算结果。gate-only 负例只调用 helper 非 NULL 模式；proof-head helper 锁定模式使用本 schema 的 egress_fixed_gate(id=1) 行。

probe constraint trigger 的绑定必须保留正式上下文形状，触发器名也保持 b32_proof_commit_gate，使 TG_NAME 检查不变：

~~~sql
CREATE CONSTRAINT TRIGGER b32_proof_commit_gate
AFTER INSERT ON b32_a5_probe.egress_private_transaction_proofs
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION b32_a5_probe.b32_proof_commit_gate_probe();
~~~

该绑定预期 tgtype=5、tgdeferrable=true、tginitdeferred=true、tgisinternal=false、tgenabled='O'、tgconstraint<>0、tgparentid=0、tgqual IS NULL。probe function 内必须实际检查 TG_NAME、TG_WHEN、TG_LEVEL、TG_OP、TG_RELID、TG_NARGS 与 pg_trigger_depth()；NEW 使用真实 probe row。TG_RELID 检查允许替换成 probe relation OID，其余 trigger metadata 预期与正式绑定一致。

operations BEFORE INSERT 使用独立单守卫实例。仅在 `b32_operation_insert_guard_probe()` 内的 `TG_TABLE_SCHEMA IS DISTINCT FROM 'public'` 右操作数替换为本例随机 schema 精确字面量；归档原/替换 token、出现次数=1、关系/触发器/函数 OID。TG_TABLE_NAME 保持 `egress_management_operations`，TG_OP 保持真实 INSERT，原函数及正式 schema 无改写。由 T runner 的静态 INSERT 触发，真实 M 登录，采 TG_TABLE_SCHEMA、TG_RELID、TG_OP、NEW（只留校验布尔）、depth 和 T/M。正控注入合成错误 initiator 值后由正式同源守卫覆写为真实 M；按同一已映射函数在另一 schema 的同名 probe 表上绑定，只改变触发关系所在 schema，预期先到指定条件并报 PZ001/invalid_commit_transition。复制时所有其余 `'public'` 字面值保持原样。

~~~sql
CREATE TRIGGER b32_operation_insert_guard
BEFORE INSERT ON b32_a5_probe.egress_management_operations
FOR EACH ROW
EXECUTE FUNCTION b32_a5_probe.b32_operation_insert_guard_probe();
~~~

同样地，synthetic BEFORE/AFTER、consumption/finalization、operations、proof/plan/seal 等 trigger function 必须以实际 probe trigger 绑定。所有 trigger function 的 probe 副本均按同一 source-diff allowlist 制作：只允许把被测分支中 schema-qualified public.<relation> 替换为对应 probe relation、把 proof-head/gate probe 的 helper 调用分别映射到同签名 probe helper、把该分支的 TG_RELID 预期 OID 替换为 probe OID，在指定 reader-fault 用例中替换合同允许的 fault reader，并只给 operations INSERT 上述 schema 常量例外。正式触发器名（包括 TG_NAME）、TG_WHEN/TG_LEVEL/TG_OP/TG_NARGS、NEW/OLD 使用、pg_trigger_depth、身份判定顺序、SQLSTATE/MESSAGE、分支顺序、SECURITY、owner 和固定 search_path 均保持不变。b32_guard_foundation() 仅替换被测 operations 分支的关系映射；未测的第一批 history 分支保持原文。b32_reject_mutation() 无业务关系引用，probe 副本保持函数体原文。每个副本均须与正式函数做规范化 diff 并归档。

**封存前置。** 逐例列出精确建表差、保留及解除的键、每个 FK 两端 OID 和 RI、索引、例程源差、执行身份、触发器全量绑定、静态调用和函数解析 OID、fault reader 及其依赖。每个 reader 仅绑定指定 probe 读点，正常版与单点除零版分别核列类型、调用者和首错。逆向枚举 `b32_guard_foundation` 副本的全部 tgfoid 引用，只允许指向本例同名 operations 的 foundation_history，核 TG_TABLE_NAME 分派先于历史分支、DELETE 先拒、真实 UPDATE 仅进映射分支。未测分支保持原文且不得有可达正式读写边。出现其他绑定、可直调、动态解析、跨库引用、缺证或未映射正式关系一律退回。下列独立 runner/桥接器是测试装配对象，各自列入 probe-manifest，不能作为正式副本的任意源码差。

~~~sql
CREATE TRIGGER b32_synthetic_before_guard
BEFORE INSERT OR UPDATE OR DELETE ON b32_a5_probe.b32_synthetic_protected_rows
FOR EACH ROW
EXECUTE FUNCTION b32_a5_probe.b32_synthetic_before_guard_probe();

CREATE TRIGGER b32_synthetic_after_verifier
AFTER INSERT OR UPDATE OR DELETE ON b32_a5_probe.b32_synthetic_protected_rows
FOR EACH ROW
EXECUTE FUNCTION b32_a5_probe.b32_synthetic_after_verifier_probe();

CREATE TRIGGER b32_consumption_insert_guard
BEFORE INSERT ON b32_a5_probe.egress_private_write_consumptions
FOR EACH ROW
EXECUTE FUNCTION b32_a5_probe.b32_consumption_insert_guard_probe();

CREATE TRIGGER b32_finalization_insert_guard
BEFORE INSERT ON b32_a5_probe.egress_private_write_finalizations
FOR EACH ROW
EXECUTE FUNCTION b32_a5_probe.b32_finalization_insert_guard_probe();
~~~

两张 synthetic 表各应用同一 BEFORE/AFTER 模板。synthetic BEFORE 在行变动前 INSERT consumption，其 consumption BEFORE INSERT 在深度 2 运行；synthetic AFTER 从真实表回读后 INSERT finalization，其 finalization BEFORE INSERT 在深度 2 运行。顶层表 DML 的两个业务触发器各为深度 1；直接 runner 对证据表 INSERT 只到深度 1，须由相应守卫拒绝。全链事件按实际顺序存证。registry 先置备六种记录，再建立独立绑定：

~~~sql
CREATE TRIGGER immutable_version_registry
BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON b32_a5_probe.b3_2_version_registry
FOR EACH STATEMENT
EXECUTE FUNCTION b32_a5_probe.b32_reject_mutation_probe();
~~~

四种事件分别真实执行，用 T runner 避免先命中 ACL，按原 `b32_reject_mutation()` 的 P0001/immutable isolation evidence 固定消息与 TG_OP、TG_RELID、depth=1、无 OLD/NEW 的语句级语义归档。TRUNCATE 用独立实例、不使用 CASCADE；O/M 直接执行的 ACL 拒绝另列。

#### 4.20.4 runner、身份与权限

除 §4.20.6.1b 专用驱动和 §4.21.3 F2 映射构造器外，A5 正控和完整链 runner 按正式调用链分为 W-owned 与 T-owned。§4.20.5 的两个独立 plan 单守卫负例与 §4.20.6.1 的两个 gate-only 构型分别使用单例授权。错执行者例只给真 O 临时开放该例 T-owned runner 的精确签名，错登录例只给真 M 临时开放该例 W-owned runner 的精确签名。例外仅在各自一次性 probe schema，原角色和正式 ACL 保持，证明后由原 grantor 撤销。其余按下列矩阵执行：

1. **W-owned writer runner。** 对生产中由 W-owned SECURITY DEFINER 固定入口发起的路径，probe runner 必须由 W 持有并显式 SECURITY DEFINER。O 只获 ORDINARY runner 的精确 EXECUTE；M 只获 MANAGEMENT_C runner 的精确 EXECUTE。runner current_user=W、session_user 保留真实 O/M；触发的 T-owned SECURITY INVOKER proof/plan/seal/synthetic/consumption/finalization 守卫因此看到 current_user=W。W-owned deferred gate 自身仍以 SECURITY DEFINER 执行，current_user=W。该 runner 仅执行静态 probe DML，不直接调用任何 RETURNS trigger 函数。
2. **T-owned table-owner runner。** 对生产中由 T-owned SECURITY DEFINER 固定入口发起的路径，runner 由 T 持有并显式 SECURITY DEFINER，M 仅获精确 EXECUTE。runner current_user=T、session_user=M；用于 operations BEFORE INSERT guard，以及 T-owned identity/immutable probe 对应的 operations 分支。b32_reject_mutation 的真实 statement-level 触发测试也由 T runner 对 probe relation 执行。该 runner 同样只执行静态 probe DML，不直接调用任何 RETURNS trigger 函数。
3. **调用映射。** proof/plan/seal/synthetic/consumption/finalization/deferred gate 使用 W runner；operations INSERT 使用 T runner；operations UPDATE 按被测固定入口分别使用 W runner（commit/negative/terminal）或 T runner（immutable/identity）。M/O 对 probe 表无直接 SELECT/INSERT/UPDATE/DELETE/TRUNCATE；只获相应 runner 的精确 EXECUTE。直接表权限负例仍由真实 O/M 连接单独验证，不能把 ACL 拒绝冒充 trigger-context 通过。
4. **权限闭集。** W runner 仅获被测 probe relations 所需的最小列级 DML/SELECT；T runner 只在本次 probe schema 内使用 T 的 owner 能力。两类 runner 均不得引用或写入正式 public 表、使用动态 SQL、修改 GUC、SET ROLE 或改变 session authorization。A5 probe runner 与 §4.21 的 A6 正式表同连接 reader 分置于各自一次性构建。

probe gate 的 W-owned SECURITY DEFINER function 只读其所需 probe evidence relations；对 synthetic target 的 DML 权限只按实际 trigger 路径授予，不得扩大到正式 public 表。T 只在 probe schema 中持有构造/清理权限。probe 角色与授权不得写入 production role allowlist 或 public schema。

若创建 W-owned trigger function/runner 需要 T 临时 EXECUTE，按 L→T→W 的角色图由 T/W 在同一事务内完成临时授权、trigger binding、立即撤销；不得留下 T/W owner、M/O、PUBLIC 或 production login 对 trigger function 的普通直接 EXECUTE。probe schema 的授权、绑定与清理均需记录。

#### 4.20.5 A5 独立探针、单变量与事件证据

| 探针 | 固定构造路径 | 通过证据 |
|---|---|---|
| gate-only | §4.20.6.1 按真实 O 与真实 M 分别临授该例 T-owned 固定构造器，使用 13 列清单在原事务内写 probe 头，只有 proof 延迟门作为业务触发器绑定。gate 为 W-owned DEFINER，W 对九表仅获所需列 SELECT，另有同源 helper EXECUTE；gate 仅走 helper 的非 NULL 事务域读取模式。ORDINARY 逐项预置有效 plan/seal/证据/最终像；MANAGEMENT_C 先放 READY operation，INSERT proof 再在 probe 内改 COMMITTED+动态 proof，保留两条立即 FK；其他防御样本每次在正控上变异一项 | 正控 O 通过，M 合法绑定空 plan 对照在步骤 3 拒绝；每个负例核实际命中分支和后续读取未发生 |
| proof-head 锁定模式 | §4.20.6.1a 真实 O→W→T，另绑 proof BEFORE 和延迟门。第二连接为真实 L→T | 先无竞争成功、持锁时 55P03、回滚后新事务成功。缺 gate 行另验 PZ002/plan_state |
| helper 独立模式 | §4.20.6.1b 静态 W runner 与真实桥接触发器，按例仅向 O 或 M 临授 runner | 单因子验证 depth、真实登录、PID 与顶层 xid，门的上游拒绝不能抵数 |
| 完整链 | W runner 按合法 ORDINARY 次序调用镜像关系的静态 INSERT、prepare/seal 对应行写入、两表真实 I/U/D；所有 BEFORE/AFTER/延迟绑定齐全。T runner 模拟管理 seed 与 T-owned 负例；W runner 模拟管理 proof-head 及 W 的窄转换。正式完整链另用 v0.19 §9.3–9.5 原入口 | 同一真实登录/backend/xid 内证明 BEFORE→consumption、实际行变更、AFTER→finalization、延迟门；OID 和 1/2 深度按矩阵。探针与 A3 正式路径分别留证 |
| 单守卫 | 只启用目标同源绑定，前置静态构造由对应角色 runner 提供。要证明 nested depth 2 时保留真实父触发器的最小调用链；直接深度 1 另作负例 | operations INSERT schema、proof/source、plan/seal 和两种嵌套守卫分别单测；registry 四事件与历史/证据不可变触发分开核对 |

各构建使用独立的一次性库及随机 schema。先核 probe schema 不存在，由真实 L 作为一次性库所有者创建 probe schema 并以 AUTHORIZATION 指定 T。随后由 T 建 probe 关系。每张关系建立后由 T 即时撤销其默认 ACL 派生的 L 直接 SELECT，核无 PUBLIC 权限，T 的全局默认 ACL 保持原值。当前实例逐对象保存 OID/ACL、列与约束形状、引用索引、tgfoid 和 tgrelid。W 仅按构建用途获精确 USAGE 和列级读写；临时 schema CREATE、绑定 EXECUTE 随各自创建/绑定完成撤回。只有本例一个真实 O 或 M 登录获精确 USAGE 与 runner EXECUTE，两者用完由原 grantor 逆序撤销，重验 SQLSTATE/42501，清理所有探针对象并按归属销毁独立实例，目录和清理证据分别存档。禁止正式对象引用探针、probe 对正式表执行 DML 或保留 grant。失败/协议未知按 §4.21.4 收尾；强断后不在原连接补 SQL，使用归属销毁证明清理。

**负例的单根条件和命中轨迹。** 每个样本先走默认同源正控，再取得固定测试构建的分支证据。需要分支旁证时使用同一映射的独立取证构建，唯一额外差是指定分支内的限长固定 NOTICE（入口、实际 TG_* 角色/OID 匹配布尔、分支命中、其后读点）；不插在 IF 条件或改变排序、读取、DML、异常。独立存档有/无事件构建的源码差、触发器目录与首错对照，从实际触发上下文记录经目录解析的 OID/符号和布尔标志，禁止普通 runner 伪造。两个构建都跑对应基线和负例，标签相同也须命中预登记分支；不以 NOTICE 缺失推断命中。值和错误原文不对外归档。

- **错误执行者与错登录。** 另开两个单守卫构建，目标均为 probe plan 的真实 `b32_plan_insert_guard_probe()`，由 T 持有且 INVOKER。先在 W/O 正控用合法当前 proof、唯一下一 ordinal 和完整显式 INSERT 列达到目标读点。错误执行者样本只将固定 INSERT runner owner 改为 T，该例临时向真实 O 开放该 T runner 精确签名，SQL、入参及登录同正控；守卫看到 T/O，第一项 PZ001/identity_context，实际触发后零 proof/registry 读取。错登录样本保持 W-owned runner 和同形态 DML，仅给真实 M 临时开放该探针签名并分例接入；看到 W/M，第二项 PZ001/session_not_allowed，零 proof/registry 读取。归档同一 TG_RELID/TG_OP/depth=1、实际角色匹配布尔值及事件点。动态当前 proof 用对应会话的一次性置备填入，尚未验证的头字段不得改变目标首错。各例撤权、真实重连复拒并销毁。W-owned 延迟门的上下文由其真实 owner 和 O/M 正控证明，A3 §4.18.11 独立覆盖正式 proof 守卫的已授权错登录路径。
- **ABANDONED 终态。** 在独立同源 operations 单守卫关系中，由 T 的一次性构造器在绑定前用精确列置备 ABANDONED、commitProofId=NULL 的合法合成行，保持历史表和 CHECK 的对应结构。只绑定 `foundation_history` BEFORE UPDATE OR DELETE ROW，省略 INSERT 身份守卫的差异入清单。真 M 调 T runner 按合成主键执行固定 `SET "status" = 'ABANDONED'::public."ManagementState"` 同值 UPDATE。必须匹配一行并在当前 T/M、真实 UPDATE ROW 上命中 OLD 终态，取固定事件（relation/trigger/login=true、executor=false）后 P0001/immutable management operation，零窄形态/当前 proof 读取。用非终态同值 UPDATE 作单变量正控。两者均不改变正式表或其当前守卫，回滚后清理 probe。
- **身份字段错配。** gate-only ORDINARY 基线仅改变 INSERT 头的 `writerRole` 为固定合成错值，保持实际 session_role、backend/xid/时间、有效 fixtureTargets 及 NEW/表内行一致，触发步骤 1 的 PZ001/proof_mismatch，零 registry/operations 后续读取。另在 MANAGEMENT_C 的同源 proof BEFORE 中保持真 M 及合法形态，只改变 probe operations.initiatorLoginRole；在来源判断命中固定子码，并核零 registry 读取。正式错登录先于来源检查由 §4.18.11 独立证明。
- **最终像分支。** 让合法 seal 和三集合保持相等，逐例只改变真实目标行结果为 INSERT/UPDATE 零行、允许重复的 probe 目标多行、DELETE 多出一行、或不同 payload/摘要，步骤 7 PZ004/final_image_mismatch。多行样本只在目标读表移除该 id 唯一键，列和 CHECK 保留并登记必要差异；单独用无差异读表作正常对照。
- **版本和先后。** 六种 registry 失效逐例移除目标登记，算法 implementation 错逐例变异一个字段；按合同甲/乙向量与 §9.5 证明 PZ002/unsupported_version 先于依赖计算。ORDINARY 头仅有 proof 的正式提前检查须在 SET CONSTRAINTS 报 empty_plan；完整执行提前检查是独立成功控制。



- multiple_seals：只在 probe seals read relation 中放入同 proof 两条记录；仅移除 probe 对应唯一约束，不改正式 seals PK。Deferred gate 必须按原顺序报 PZ004/multiple_seals。
- management_c_not_enabled：真实 M session_user；proof.phase=MANAGEMENT_C、operationId 非 NULL、fixtureTargets SQL NULL；operations 来源行合法 COMMITTED 且 commitProofId=proof.id、initiatorLoginRole=session_user；probe plan 至少一条。Gate 在第 4 步报 PZ004/management_c_not_enabled，后续不得读取 seal。
- duplicate plan：登记四项结构差（省略 probe plan 的 egress_private_write_set_items_pkey 及其 backing index，省略 b32_consumption_plan_fkey、b32_finalization_plan_fkey 及各自派生 RI 绑定），唯一根条件为 (proofId,ordinal) 可重复；使用同一 proof 的三个不同合法目标 A/B/C。正控 ordinal 为 [1,2,3]。负例只将 B 的 ordinal 从 2 改为 1，形成 [1,1,3]，保留 (proofId,tableId,rowId) 唯一约束。两例在相同放宽结构上运行；另有完整结构正控。因该 probe plan key 不再唯一，probe consumption/finalization relations 不建立依赖它的 FK；这些 FK 不参与 gate 读取算法，差异必须列入 probe manifest。在第 5 步实际采集 fixtureTargets 长度、COUNT(*)、MIN、MAX、COUNT(DISTINCT) 的相等布尔。前四项分别为 3、3、1、3，两例均达。只在负例 DISTINCT=2，必须在 ordinal 完整性判断处先报 PZ004/set_mismatch，零后续绑定和封存重算。负例沿用正控的 seal 值，以证明变化在摘要比较前被识别。
- duplicate consumption/finalization：分别只在对应 probe relation 移除 (proofId, ordinal) 唯一约束并插入重复键；其余列类型、NULL/CHECK 与 plan FK 保持。missing consumption/finalization 则分别只缺一个目标行。以上均按第 6 步报 PZ004/set_mismatch。multiple_seals 仅移除 probe seals 的 proofId PK。所有这些结构性差异仅存在于独立 probe schema，正式 PK/FK/CHECK/ACL 不得改变。
- reader failure：在合同允许的独立 probe reader 对象上，于指定读取点受控触发 division_by_zero；原生 SQLSTATE/22012 必须传播，不得被转换为 PZ004、成功或空集合。
- synthetic context：对两张 probe synthetic 表分别执行 INSERT/UPDATE/DELETE；验证 BEFORE/AFTER 的 TG_OP、TG_RELID、OLD/NEW 与 depth；BEFORE 内嵌 consumption guard 和 AFTER 内嵌 finalization guard 各须达到 depth 2。
- operations/proof/plan/seal insert guards：由 runner 通过真实 DML 触发，记录 TG_RELID/TG_OP/NEW 与身份；不得直接 SELECT trigger function。

每个负例必须先证明除目标变异外所有前置条件合法，并保存：正式源函数与 probe 源函数的规范化 diff、probe relation DDL、trigger binding 目录、role/ACL、session_user/current_user/backend PID、TG_* 实际记录、pg_trigger_depth、SQLSTATE/标签、完整读回、probe schema 删除及残留对象为零的证据。A5 静态设计完成不等于 probe 行为通过；PG16.15 实测仍待单独授权。

#### 4.20.6 探针与分支判别

##### 4.20.6.1 gate-only 临时授权与 13 列 proof manifest

每例独占库和随机 schema，按 §4.20.5 由 L 创建 T-owned schema。ORDINARY 由真实 O 登录，MANAGEMENT_C 由真实 M 登录。T 拥有关系和无参静态构造器，构造器 SECURITY DEFINER、固定 search_path=pg_catalog,pg_temp。实例目录分别登记精确签名 b32_a5_probe.build_ordinary_gate_fixture() 或 b32_a5_probe.build_managec_gate_fixture()，两者返回动态 uuid。实际 schema 从单例清单固定解析。单例只创建其中一个构造器，只向其匹配的真实登录授该签名 EXECUTE。T 在 W 的只读门绑定完成后，以原 grantor 维持 schema USAGE，先不发构造器 EXECUTE，确认目标真实登录调用 SQLSTATE/42501；然后单独在置备会话提交 T→对应登录的 EXECUTE。构造器撤 PUBLIC、owner 普通 EXECUTE 与其余 grantee，禁止用户传入 phase、任何 ID、状态、身份或者 SQL。

probe 门由 T 在该 schema 创建。T 临授 W 此 schema 的 USAGE/CREATE 后转移门给 W，W 临授 T 门函数 EXECUTE，T 绑定后由 W 立即撤该权限和门的其他普通 EXECUTE，T 撤 W CREATE。T 保留对本例关系的构造权限，W 只保留所需 USAGE、列级读取及 T→W 的同源 helper EXECUTE。所有中间授权都在构建事务内结束。

调用者使用新真实连接 BEGIN，记录 backend PID、顶层 xid8 和 transaction_timestamp，随后只调用该构造器。函数自行读取同一组三值，见下表，取证版本记录实际 T 与 O/M 匹配布尔。连接和事务身份通过真实驱动周期关联，构造器的参数数目为零，禁止其他连接填 proof 头或模拟 session_user。T 在探针关系具有 owner 置备能力。W 门函数只读该例九表，且仍以 SECURITY DEFINER 执行。约束门在同一原连接通过指定提前检查或 COMMIT 触发。测试完成后原 grantor 撤构造器 EXECUTE，保持 schema USAGE 复测函数 SQLSTATE/42501；再撤 USAGE 并核清理、删除对象、原实例归属销毁。最终正式对象与 ACL 作独立差分，无该构造器或授权项。身份、BEGIN、授权、调用、门事件、撤权及复拒各有周期证据。

列写入者均为实际 T 运行的单例构造器。ORDINARY 的 v_targets 由该例固定两表逻辑名、合成 UUID、动作按正式 proof-head 规范顺序构造为非空 JSONB 数组。MANAGEMENT_C 的 v_operation_id 来自同一构造器 INSERT 的 READY probe operation 动态 ID；先插 operation，再插 proof，最后需要时记同源窄转换目标状态与 commitProofId，保留两条即刻 FK，gate-only 没有正式窄 UPDATE 触发器。管理非空负例的 plan 使用合法的普通结构样本，operationId 固定 SQL NULL，proofId 引用该次 MANAGEMENT_C 头。步骤 3 只数条数，步骤 4 拒绝该构型，不要求以管理写计划路径构造它。身份证明用头字段和实际函数身份分列，writerRole 的值是正式协议 W，构造器实际身份 T。

| proof 列 | 写入者 | 正常取值表达式 | 对应正式来源 | 单例允差 |
| --- | --- | --- | --- | --- |
| id | T 构造器 | pg_catalog.gen_random_uuid() | proof-head 显式生成 | 无 |
| backendPid | T 构造器 | pg_catalog.pg_backend_pid() | proof BEFORE 写入 | 无 |
| transactionId | T 构造器 | pg_catalog.pg_current_xact_id() | proof BEFORE 取顶层 xid8 | 无 |
| operationId | T 构造器 | ORDINARY 为 NULL::pg_catalog.uuid，MANAGEMENT_C 为 v_operation_id | 对应 phase 的 proof-head | 无 |
| phase | T 构造器 | 对应模板中的固定 ORDINARY 或 MANAGEMENT_C 字面值 | proof-head 显式填写 | 无 |
| sessionRole | T 构造器 | session_user::pg_catalog.text | proof BEFORE 写入真实登录 | 无 |
| writerRole | T 构造器 | 'b3_2_writer'::pg_catalog.text | proof BEFORE 写入固定 W | 仅身份负例换固定错值，NEW 同步来自实际插入行 |
| createdAt | T 构造器 | pg_catalog.transaction_timestamp() | proof BEFORE 写事务开始时间 | 无，禁止 statement_timestamp |
| projectionVersion | T 构造器 | 1::pg_catalog.int4 | proof BEFORE 固定版本 | 版本负例变异对应 registry 项，头继续 1 |
| digestVersion | T 构造器 | 1::pg_catalog.int4 | proof BEFORE 固定版本 | 同上 |
| proofSchemaVersion | T 构造器 | 1::pg_catalog.int4 | proof BEFORE 固定版本 | 同上 |
| rowIdEncodingVersion | T 构造器 | 1::pg_catalog.int4 | proof BEFORE 固定版本 | 同上 |
| fixtureTargets | T 构造器 | ORDINARY 为 v_targets，MANAGEMENT_C 为 NULL::pg_catalog.jsonb | 对应 proof-head 声明或 SQL NULL | 无 |

构造器首次 SQL 在写任何行之前执行以下固定检查，真实 O/M 保留原 backend/xid。probe DDL 必须保留与正式相同的 `b32_proof_backend_xid_key UNIQUE (backendPid, transactionId)`、主键与立即 FK，不将 proof 唯一性列入任何结构放宽变体。重复调用只可在独立负例的 SAVEPOINT 内执行，预期 PZ002/plan_state、零新行/新事件，原 proof 完整。非 STRICT 定位依此唯一键。正控须先验证原事务零 proof。构造器在同一事务域写头和成对证据，W 门经同一个 T-owned helper 读取同源三表的 xmin；probe 仅在 helper 的 T-owned 读路径中取值，不增加正式表 ACL。

~~~sql
DO $constructor_shape$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM b32_a5_probe.egress_private_transaction_proofs AS proof
    WHERE proof."backendPid" = pg_catalog.pg_backend_pid()
      AND proof."transactionId" = pg_catalog.pg_current_xact_id()
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'plan_state';
  END IF;
END;
$constructor_shape$;
~~~

此普通 DO 仅为可离线解析的控制流模板。实际装配只取其 IF 放在同一 T-owned 构造器首段，严禁另派发 DO 或切换实际登录。

构造器内固定头插入的 SQL 形状如下。此块为候选构造器模板中的单语句，$1/$2/$3 是构造器内计算的 operationId、固定 phase、fixtureTargets 的对应占位，生成时替换为该构型的局部变量/字面量，禁止作为对外参数。每次 INSERT 影响一行并保存 RETURNING 的动态 ID。预期正控的表内头与 NEW 是同一次 INSERT 的结果。

~~~sql
INSERT INTO b32_a5_probe.egress_private_transaction_proofs
  ("id", "backendPid", "transactionId", "operationId", "phase", "sessionRole",
   "writerRole", "createdAt", "projectionVersion", "digestVersion",
   "proofSchemaVersion", "rowIdEncodingVersion", "fixtureTargets")
VALUES
  (pg_catalog.gen_random_uuid(), pg_catalog.pg_backend_pid(),
   pg_catalog.pg_current_xact_id(), $1::pg_catalog.uuid, $2::pg_catalog.text,
   session_user::pg_catalog.text, 'b3_2_writer'::pg_catalog.text,
   pg_catalog.transaction_timestamp(), 1, 1, 1, 1, $3::pg_catalog.jsonb)
RETURNING "id";
~~~

A5 manifest 将「probe proof 不绑定正式 proof BEFORE INSERT guard，构造器显式写九个原由守卫产生的字段」登记为 gate-only 的形态差。九表 probe DDL、FK/RI、读点 OID、头列表达式和该例额外唯一变异逐项存档。唯一业务绑定为 probe 延迟门，其余镜像表无正式业务守卫。本批正式 A3 的 proof 写入仍走四列 INSERT 加实际 BEFORE 守卫；gate-only 不提供正式入口。所有正控与负例都保留上述构造差，目标负例再只改变登记的一项根条件。

以下为原 T 会话的单例 ACL 模板，schema 必须解析为本例随机 schema。每个 code block 内首句和次句分属授权事务与撤权事务，中间必须完成真实登录测试。ORDINARY 与 MANAGEMENT_C 各取对应唯一块，由固定签名清单拒绝交叉使用。初始 T 在创建时已撤 PUBLIC 与自身普通 EXECUTE，保留对象管理权。

~~~sql
GRANT EXECUTE ON FUNCTION b32_a5_probe.build_ordinary_gate_fixture()
  TO b3_2_stage2_ordinary_fixture;
REVOKE EXECUTE ON FUNCTION b32_a5_probe.build_ordinary_gate_fixture()
  FROM b3_2_stage2_ordinary_fixture;
~~~

~~~sql
GRANT EXECUTE ON FUNCTION b32_a5_probe.build_managec_gate_fixture()
  TO b3_2_stage2_fixture;
REVOKE EXECUTE ON FUNCTION b32_a5_probe.build_managec_gate_fixture()
  FROM b3_2_stage2_fixture;
~~~

##### 4.20.6.1a NULL 锁定正控（独立构建）

1. 按 §4.20.3 建九表和 gate，保留 PK、UNIQUE、CHECK、立即 FK/RI 与不可变保护。T 预置 registry 六条 v1 和 gate 唯一 id=1，提交后核两张 synthetic 与 proof 为空。单一输入用 `[{"tableId":"synthetic_protected_rows","rowId":"v1:uuid:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","action":"INSERT"}]`。走缺行检查，避免把目标行锁混作 gate 锁。
2. §4.2 W-owned DEFINER proof-head 副本只授 O 调用。§3 T-owned DEFINER helper 副本只授 W。映射 §4.6 的 T-owned INVOKER `b32_proof_insert_guard_probe()`，在镜像 proof 上真实绑定 `b32_proof_insert_guard BEFORE INSERT FOR EACH ROW`（tgtype 7）。同时按 §4.14 绑定 W-owned DEFINER `b32_proof_commit_gate_probe()`，同名约束触发器 `b32_proof_commit_gate AFTER INSERT DEFERRABLE INITIALLY DEFERRED FOR EACH ROW`（tgtype 5）。二者 tgenabled=O、零参数、零普通 EXECUTE，验实际 tgrelid、tgfoid、约束 OID。映射所有 proof、registry、operations、目标、证据读写及两处 helper 调用。禁止 gate-only 头构造器、绕过 BEFORE 或调用 public。
3. T 撤默认 L 读权。O 只获本 schema USAGE 和指定 head EXECUTE。W 获 USAGE、helper EXECUTE、proof 的 INSERT(id,operationId,phase,fixtureTargets)，以及 §4.19.5 九表 **SELECT 列清单**（逐列相同，含 proof 13 列含 RETURNING id、operations 四列、plan 16、seal 6、consumption 11、finalization 10、registry 三列、两目标各三列）。为同源 head 的两条目标锁语句保留两表 UPDATE(payload,version)。本例无其他 DML、无 gate 表权、无九列补授、无表级 SELECT。触发器临授按 §4.20.6.1 绑定即撤。
4. 实际 head 先核无当前头，经 W/O 调 `b3_2_ordinary_scope_helper(NULL::pg_catalog.uuid)`，体内 T/O、depth=0，锁 gate 恰一行，返回零行。随后 W 写随机 uuid id、NULL operationId、ORDINARY phase、规范 fixtureTargets。真实 BEFORE 在 W/O、深度 1 验证并写 backendPid=pg_backend_pid()、transactionId=pg_current_xact_id()、sessionRole=真实 O、writerRole=b3_2_writer、createdAt=transaction_timestamp()、proofSchemaVersion/projectionVersion/digestVersion/rowIdEncodingVersion 各 1。用同源取证构建在 BEFORE 返回前比对九项与四项输入，核约束通过、RETURNING 唯一非空 id 与 head 返回一致。禁止 O 直读。此例回滚前不提前触发延迟门，另以同构实例提前检查应进门并报 `PZ004/empty_plan`，证明绑定。
5. 双方为独立原物理连接、不同 PID、同库和同一 probe OID。甲真实 O，无成员边，不切角。乙真实 L（b3_2_migrator）有 CONNECT，经 B0 授予 L→T（SET TRUE、INHERIT/ADMIN FALSE），每次 BEGIN 后 `SET LOCAL ROLE b3_2_table_owner`。核 session_user=L、current_user=T，T 已有 schema USAGE 及 gate 属主的有效 SELECT(id)、UPDATE，禁止给 L/O/W 加表权。乙固定 `SELECT id FROM b32_a5_probe.egress_fixed_gate WHERE id=1 FOR UPDATE NOWAIT`（按清单渲染 schema）。先在无竞争时取回唯一 1，再 ROLLBACK 回 I。
6. 甲 BEGIN 后 head 成功，保持新 T。乙新事务重新切 T 并发上述语句，唯一预期 `55P03/lock_not_available` 与新 E。权限错误 SQLSTATE/42501、零行或超时均判装配失败。等周期收齐、队列空后乙整笔 ROLLBACK 到新 I。甲 ROLLBACK 到新 I，确认无头残留。乙再开新事务切 T 重试取回唯一 1，ROLLBACK 到新 I。独立负例只缺 gate 行，甲在 helper 首报 `PZ002/plan_state`，零头写入，收 E 后整笔回滚。各步按 §4.21.4 收尾，异常或未知不补探测。按 §4.20.5 撤权、复拒、核销毁。

##### 4.20.6.1b helper 独立正负控

每例另建镜像。非 NULL 样本的 `b32_a5_probe.build_scope_fixture() RETURNS uuid` 由 T 持有，固定路径、DEFINER、无参，只置备一套合成记录。NULL 样本仅预置 gate 行，无头构造器。仅用 T-owned 同源 helper 副本，保留 §3 全部谓词、固定路径和 T→W 唯一 EXECUTE。禁止通过正式 head、业务门或正式表造错。非 NULL 对照先在同一 O 事务内按 §4.20.6.1 的静态构造规则写唯一完整 ORDINARY 头和一套合法计划、封存、成对证据及最终像。此构型不绑定业务门或覆写头的 BEFORE，保留数据约束与 FK。构造器在同一次受控装配中仅按该例常量变异一个字段，不接收外部身份、ID 或 SQL。正负例用相同构造器权限，构造和驱动签名均按单例登记、撤权及复拒。

- T 建仅有 `signal(flag boolean NOT NULL CHECK(flag))` 的桥接表，W 仅获 INSERT(flag) 和 probe USAGE。W-owned DEFINER 静态 `drive_scope() RETURNS void` 只 INSERT 一行 true。真实 AFTER INSERT ROW 触发器 `scope_signal` 绑定 T-owned INVOKER `read_scope_signal() RETURNS trigger`，零直接执行权，检查实际表 OID、事件和深度取证，在 W 上按本例唯一头读取 id（只授 proof.id SELECT，恰一行，不按待测 PID/xid 预筛），固定调用 probe helper(id)，比对一行 ordinal=1、三个预期 xid 后 RETURN NULL。不提前拒绝待测身份或深度，不捕获异常。验 W/O→T/O、depth=1。另有唯一 NULL 正控 W-owned DEFINER `drive_lock() RETURNS void` 只 PERFORM probe helper(NULL::uuid)，深度 0，零返回行。所有驱动固定路径和限定名，逐例只装需要的签名。
- 每个实例仅一个实际登录 O 或 M 获 USAGE 和所需精确签名 EXECUTE，非 NULL 例先调同一实例的专用构造器再调驱动。禁直授 helper、触发器和表。按 §4.20.5 分离无插桩与固定事件构建，记录 helper 入点、实参模式、实际深度、角色及匹配布尔、命中分支、首错和错误周期。拒绝后收 E、回滚、复核无提交，正式 ACL 与数据零差。

| 单变量 | 对照与变异 | 预期首错 |
| --- | --- | --- |
| NULL 深度 | O 直接 drive_lock 成功。对照同一调用放在真实 signal 触发器体内，深度 1 | PZ001/identity_context |
| 非 NULL 深度 | O 的 signal 成功。负例由同一 W 身份在 drive_scope 内直接执行相同取 id 与读取调用，深度 0。另在两层真实桥接表触发链末端执行，深度 2（同型 signal_outer AFTER INSERT ROW 由 INVOKER 向 signal 写 true，仅增加该例 W 的 signal_outer INSERT(flag)） | 各 PZ001/identity_context |
| 登录 | NULL 正控只换真实 M 登录，临授相同 drive_lock，不切角，不改 helper。另在 signal 读取构型用相同 ORDINARY 合成头、固定 sessionRole=O 和本会话 PID/xid，M 调驱动 | 各 PZ001/session_not_allowed，早于锁和查询 |
| backend PID | signal 路径只将头 backendPid 改为另一存活连接的合法 PID，顶层 xid 不变 | PZ001/proof_mismatch |
| transaction ID | signal 路径只将头 transactionId 改为已结束独立事务的不同合法 xid8，PID 不变 | PZ001/proof_mismatch |

**结构性不可达，仅静态核对。** 正式 DEFINER 的 current_user 不等于 T，以及正式门已通过步骤 1、3、5、6 前段后因空 plan 或失配落入读取模式 RETURN QUERY 后的 NOT FOUND，均不计正式行为覆盖。独立错 PID/xid 可在副本导致零行，只计隔离谓词负控。NULL 锁定缺行的 NOT FOUND 可达，按上节实测。不得伪造 TG_*、改变正式 ACL 或修改 DEFINER 来填覆盖率。

##### 4.20.6.2 operations 第二 schema 负例

仅在此单例负控使用两个独立随机 schema，均由原 L 以 AUTHORIZATION T 创建。schema A 由 T 持有，保存同源 operations INSERT guard、精确签名 runner 及同名正控表。schema B 亦由 T 持有，只放同型同名 operations 表和指向 A 同一 guard OID 的同名真实 BEFORE INSERT 绑定。两关系分别记录 schema OID、表 OID、trigger OID、列和约束指纹。A 内测试构造器用固定目标表 SQL，正控和负例的 runner 模板仅允许 A/B 这个关系限定名变化。真实 M 分例只获 A 的 USAGE 和该例 T-owned runner 的精确 EXECUTE，对 B 及两张表无直接 DML。T 的构造权限只用于本例 A/B。guard 内经允许映射后的期望 TG_TABLE_SCHEMA 始终为 A。实际 TG_RELID 应分别指向 A/B 的目标表，TG_TABLE_NAME、TG_NAME、TG_WHEN、TG_LEVEL、TG_OP、NEW 形态、depth=1 和 T/M 一致。负例在该 schema 条件报 PZ001/invalid_commit_transition。撤销 EXECUTE 后在保留 A USAGE 的连接复拒，随后撤 USAGE，清理 B 绑定及表，再清理 A 所有依赖对象，核两个 schema 均无残留并销毁一次性实例。

##### 4.20.6.3 AFTER 与延迟门的零行、多行判别

| 样本 | 唯一变异及真实上下文 | 首错证据 |
| --- | --- | --- |
| AFTER I/U | 两表、两事件独立分例。synthetic 真表仍带 PK 且由真实 O→W 触发，合法 BEFORE 与 consumption 已完成。只把 AFTER 对该表的 I/U 最终行读取点映射到同型 fault 关系，输入恰一条相同像为正控，另测零条和两条同 id、payload、version 的相同像。fault 关系保留列与 CHECK，仅允许该 id 重数。 | 实际真表 TG_RELID、AFTER ROW depth=1，零行由 FOUND=false 证明，v_final_count 为 NULL；一行与两行由 FOUND=true 且窗口值分别为 1 和 2 证明。零或多行 PZ003/finalization_mismatch。finalization INSERT 和延迟门实际进入均为零，原 DML 与 consumption 在该语句失败后不可持久化。 |
| gate-only I/U | 同一真实 O 的完整合法头、seal、三组证据不变，只有提交门第 7 步的目标读取关系产生 0/1/2 行。门对每个目标的计数和随后取值映射到同一个读关系。 | 到达实际延迟 proof 门，步骤 1–6 均通过，步骤 7 基数检查报 PZ004/final_image_mismatch，无业务 AFTER 事件。 |
| AFTER / gate-only DELETE | 同样分开两种构建。删除真实 OLD 后，只在已登记最终像读点放回一行正形态合成像，零行为正控。 | AFTER 拒绝标 PZ003/finalization_mismatch，门第 7 步拒绝标 PZ004/final_image_mismatch，分别留对应实际 trigger-context。 |

AFTER 的 fault 读点沿 §4.20.3 的同源 read 映射，保留窗口计数、FOUND、列序、分支、身份和 SQLSTATE。禁止在真实 synthetic 表删 PK 后把触发器的多行命中当作读回基数失败。以上读回均对两表逐事件归档，提交门重复的 ordinal 样本沿 §4.20.5 的三条样本独立验 DISTINCT。

##### 4.20.6.4 execute 晚期表键可达性

同一静态 plan 中出现未知 tableId 时，§4.9.2 首先通过整集合检查拒绝 PZ002/seal_state。这是要求的同源负例；仅在独立变体中用允许该值的读关系，不改变正式 CHECK，实际 DML 为零。循环内保留 PZ002/plan_state 作为读取间出现未知值的防御。若需取证，开独立的调用点 fault 探针，前序集合及摘要全部使用正常封存 plan，仅循环 SELECT 点替换一条同序同类型记录的 tableId。保存循环命中与零 DML，不能把该变体计入正式链。rowId 非规范的独立例保持合法 tableId，声明和摘要与测试 plan 一致，逐条进入 PZ002/row_identity_mismatch。

##### 4.20.6.5 consumption 的真实 depth=3 负例

在独立随机 probe schema 中保留 consumption 镜像和同一 T-owned INVOKER 守卫。两个单行 bridge 关系 A/B 分别绑无参 INVOKER 的 BEFORE INSERT 行触发器。A 的触发器只以静态 INSERT 复制合成标识到 B，B 的触发器再以固定列清单 INSERT 合法 consumption。O 只可调本例 W-owned 的精确 runner，W 仅获两张 bridge 和相应 evidence 的最小 DML/SELECT，T 创建绑定后撤普通触发器 EXECUTE。三条入口分别由 W runner 直接 INSERT consumption、直接 INSERT B、INSERT A。对照共用同一消费绑定、目标形态以及真实 O/W。depth=1 和 3 在真实守卫以 PZ001/identity_context 拒绝，depth=2 到达完整前置检查并接受一条。预先同域置备正确头、plan、seal 及版本。留实际 TG_RELID、OID、depth、首错和后续读数，回滚并按依赖逆序清理。正式关系与旧的 synthetic BEFORE depth=2 正控另留。

##### 4.20.6.6 原生 INSERT 冲突与 AFTER 上限

- **execute INSERT 冲突。** 独立构建，以 T 在绑定 synthetic 行守卫前置备冲突主键；由 T 在真实 O 原事务的 gate-only 构造模式准备仅一项的完整合法 proof、INSERT plan 和 seal，省略前序宣告/prepare 的存在性守卫明确入 manifest。W 调同源 execute，保留其完整验证、真实 synthetic BEFORE→consumption 及唯一 PK。只有目标预置行存在性与成功对照不同。确认 BEFORE 已进入并写消费，原生 unique_violation 及实际 TABLE/PK，AFTER 进入零，execute 的 ROW_COUNT 检查未到。接纳新 E 后同原连接回退，合法新 T 后核目标旧行、消费和最终记录均恢复，独立终态按 A6 取证。分别覆盖两表。
- **AFTER 自身 version 上限。** 选择一次性单守卫构建，保持正式同源 AFTER 及实际 I/U/D 绑定，省略 synthetic BEFORE，保留现行表 PK/CHECK。T 在绑定前置备 version=max 的真实行，在真实 O 原事务置备匹配旧像和新像的合法 U plan、seal、consumption。W runner 固定 UPDATE 新 payload，version 保持 max，构造器和 runner 均不做加法。只改变 OLD.version 的独立正控使用 max−1 并写 version=max。负例在真实 AFTER 的 OLD 上限判断先报 PZ003/finalization_mismatch，零最终像后续读和 finalization INSERT；报告差异、深度、实际 OLD 版本判断与回退。正式 execute 版本上限零行仍是 §4.21.3 的独立样本。

### 4.21 A6：SAVEPOINT 同连接取证与顶层事务协议

#### 4.21.1 三种证据角色不得混用

| 角色 | 连接 | 能证明什么 | 不能证明什么 |
|---|---|---|---|
| V：独立 verifier | 与 O/M 不同的只读物理连接 | 顶层事务开始前的已提交基线；O/M 顶层 COMMIT/ROLLBACK 终止后的已提交状态 | 父事务内未提交写入、SAVEPOINT 回滚前后的中间状态 |
| O/M：执行连接 | 执行固定入口的原物理连接 | 同一 backend、同一 parent transaction 内的自身可见状态；SAVEPOINT 前后状态；触发器/函数错误 | 顶层事务未终止时的独立已提交视图 |
| same-connection snapshot reader | 在 O/M 原连接上调用的 probe-only SECURITY DEFINER 只读函数 | 通过同一 backend 读取 O/M 自身未提交状态；在 ROLLBACK TO SAVEPOINT 后验证同一父事务状态 | 不能另开连接、不能 COMMIT/ROLLBACK、不能写入或改变被测状态 |

A6 同连接 reader 只存在于 A6 一次性实例的随机 probe schema，T 持有、SECURITY DEFINER、固定 search_path。每张表用一个静态无参签名，`SETOF public.<table>` 且 FROM 为同一 public 关系。函数所在 schema 与复合类型所属 schema 独立。通过 O/M 原物理连接调用，真实固定入口也写同一 public 关系。模板只读，按表替换下表行中的三个固定标识（函数名后缀、返回类型/读取关系同名、排序键）。正文展示 proof 示例：

~~~sql
CREATE FUNCTION b32_a6_probe.read_egress_private_transaction_proofs()
RETURNS SETOF public.egress_private_transaction_proofs
LANGUAGE sql VOLATILE PARALLEL UNSAFE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $reader$
  SELECT p.*
  FROM public.egress_private_transaction_proofs AS p
  ORDER BY p."id"
$reader$;
~~~

| 表和 reader 后缀 | ORDER BY 列序 |
|---|---|
| egress_management_operations | id |
| egress_private_transaction_proofs | id |
| egress_private_write_set_items | proofId, ordinal |
| egress_private_write_set_seals | proofId |
| egress_private_write_consumptions | proofId, ordinal |
| egress_private_write_finalizations | proofId, ordinal |
| b32_synthetic_protected_rows | id |
| b32_synthetic_protected_rows_alt | id |
| b3_2_version_registry | kind, version |

在独立 A6 构建先核正式目标目录，再由 L 在一次性库建立 T-owned probe schema，由 T 创建上述九个 reader，先撤 PUBLIC/owner 普通 EXECUTE，只给本例真实 O 或 M 该 schema USAGE 与所需固定签名 EXECUTE。仅运行前部署与运行后撤销清理，不改正式 ACL 或目录。每个 reader 的 `prorettype` 必须等于目标 `pg_class.reltype`、proretset=true；FROM 的关系 OID 由冻结解析和调用点唯一确定，与固定入口真正修改的 OID 对上，调用无 `LIMIT` 或业务键过滤。在同一 parent transaction 读全部九表，用受限回读和上限保证一次性夹具规模。运行前后与每个快照边界在同一连接核 `session_user/current_user`（外层仍真实 O/M）、backend_pid、已分配的顶层 xid8、transaction_timestamp、隔离级别及相邻协议周期。reader 内 T 身份由 SECURITY DEFINER 真值与 owner/ACL 以及专用实测取证验证，SQL 函数不改角色、不写入、不建 SAVEPOINT。用首个写入后 reader 看到新增 proof、V 基线无此 proof 的对照验证同一连接确实看到自己的未提交写入。

#### 4.21.2 完整类型化快照范围

每个案例使用独占小型一次性夹具，九表全部正常行、全部列按同一冻结投影读取。下表键用于关联证据和检查预期精确增量；实际回读不按这些键过滤。任何错误 proofId、ordinal、operationId 或 synthetic id 产生的额外行，即使目标键恢复，也会造成全表多重集差异。基数或字节超限整例失败。

| relation | 快照范围 |
|---|---|
| egress_management_operations | 所有受测 operationId 对应的完整行；包含 status、commitProofId、initiatorLoginRole 及其余全部既有列 |
| egress_private_transaction_proofs | 本次 proof/backend/xid 键的完整 13 列：id、backendPid、transactionId、operationId、phase、sessionRole、writerRole、createdAt、projectionVersion、digestVersion、proofSchemaVersion、rowIdEncodingVersion、fixtureTargets |
| egress_private_write_set_items | 本 proof 全部 plan rows、完整全部列与复合主键 |
| egress_private_write_set_seals | 本 proof 全部 seal rows、完整全部列 |
| egress_private_write_consumptions | 本 proof 全部 consumption rows、完整全部列与复合主键 |
| egress_private_write_finalizations | 本 proof 全部 finalization rows、完整全部列与复合主键 |
| b32_synthetic_protected_rows / b32_synthetic_protected_rows_alt | 每个目标 id 的完整行；特别保留 payload JSONB、version 与行存在性 |
| b3_2_version_registry | 六类固定版本行的完整集合与全部列；任何 A6 失败路径都不得改变 registry |

schema/type manifest 保存 schema/关系 OID、row type OID、attnum、列名、列类型 OID、format_type、NOT NULL、typmod、collation、键列序。V 与 O/M 使用相同字段 OID/序、相同 PG16.15 及固定 UTF8、UTC、ISO DateStyle、bytea hex 输出。可信 receiver 在任何转换前保留 SQL NULL 的 DataRow -1 标记与字段类型，JS pg 8.23.1 按本次查询使用自定义 text OID 原样解码，拒绝默认 bigint/JSON/日期解析，禁隐式 binary、JS Number、Date 或 JSON.parse 参与快照全值比较。

- JSONB 支持 SQL NULL 与 JSON 字面量 null 两个状态。原始无损 JSONB 文本留作精确恢复比较，另经同一 PG jsonb 类型等值或支持任意精度数字的 JSONB 语义比较器证明期望值。任意精度数字用十进制精确值比较；保留嵌套、数组顺序和键语义。验证大于 2^53 的数、数值小数与值类型区别。
- bigint/xid8 使用保留符号及十进制整数全精度的原始字段，解析用 BigInt 并按各类型范围校验；timestamptz 按固定 UTC 输出解析到整数微秒或保留规范 UTC 微秒字符串，包含微秒边界，禁毫秒截断。time 不在有限夹具值域或配置偏离即拒。bytea 校验 hex 后以 Buffer 按原字节比。uuid/enum/布尔等按已冻结实际类型和严格解码核对。
- 赋予每字段 (type_tag, null_tag, length, bytes) 的无歧义编码，行再长度分帧；按完整行多重集双向对账，保留重数（SQL 同类型比较可用 EXCEPT ALL）。PK 只供诊断和分组，排序不能消去重复。检查其他键、额外行、缺行、重复、SQL/JSON null 与微秒/bytea/大整数最后一位的单变量控制。任一类型或列不符先拒，哈希仅作归档摘要，比较保留无损内容。

#### 4.21.3 SAVEPOINT 场景：按 deferred event 创建时点拆分

场景 F 见本节独立分支。场景 A–E 分别使用独立 fixture 并由真实 O 调用 ORDINARY 正式签名。MANAGEMENT_C 的真实 M 提交拒绝及操作原值恢复单列。门事件另用 §4.20.5 的同源取证方法观察：在正式候选的独立取证构建中，`b32_proof_commit_gate()` 仅在 BEGIN 后首条判断前、最后的成功 `RETURN NULL` 前各加一个固定枚举 NOTICE，标识实际门进入、七步完成；字段仅含当前 proof 目标 TG_RELID/绑定、W 和 O/M 匹配的布尔值。绑定、判定、返回、SQLSTATE 均保持，另与无插桩构建做同一正反对照。原连接接收端把两个事件及同周期拒绝按命令号留存。A 要提前检查进门且完成一次，B 的 COMMIT 要进门并拒绝，C 主例要在提前检查命中同域拒绝，C 的独立 PG 行为对照再测已成功事件的恢复，D 要回滚后的 SET CONSTRAINTS 零进门，未回滚对照实际进门并拒绝。事件周期无法关联或缺对照均为缺证。初始目标行先由 setup transaction 写入并提交，使 V 能看到稳定基线；V 在 O/M parent transaction 开始前读取完整已提交基线并结束只读事务。所有 SAVEPOINT 前后中间态必须由 O/M 原物理连接、原 parent transaction 内的 same-connection snapshot reader 读取。不得用 V 代替。

**场景 A：seal 已完成，execute 成功，回滚后重执行并提交。** proof-head、所有 prepare 和 seal 均在 SAVEPOINT 前由同一 O 连接完成，因此 savepoint_before 包含完整 proof/plan/seal，但不包含 consumption/finalization；synthetic 目标仍为原始状态。时序为：

~~~sql
BEGIN;
-- O：proof-head → prepare 全部目标 → seal。
-- O 原连接：snapshot reader，保存 savepoint_before。
SAVEPOINT a6_execute;
-- O：ordinary execute，成功完成全部 DML/consumption/finalization。
-- O 原连接：snapshot reader，保存 execute_success_state。
ROLLBACK TO SAVEPOINT a6_execute;
-- O 原连接：snapshot reader，保存 savepoint_after。
-- 要求 savepoint_after 与 savepoint_before 全量相等。
RELEASE SAVEPOINT a6_execute;
-- O：返回写入 proof 的域后重新调用 ordinary execute。
-- O 原连接：snapshot reader，确认每个 ordinal 恰一条 consumption/finalization。
SET CONSTRAINTS ALL IMMEDIATE;
COMMIT;
~~~

回滚后 proof/plan/seal 必须保留；synthetic 行、consumption、finalization 必须恢复到保存点前状态。重执行后只有一套 consumption/finalization，最终像与计划一致。SET CONSTRAINTS ALL IMMEDIATE 必须成功，随后 COMMIT 成功；V 在顶层提交后核对最终提交快照。若 SET CONSTRAINTS 没有实际约束事件可检查，或同一 proof 出现多套证据，本场景不通过；需结合场景 B/C 判定 deferred event 是否被错误丢弃。

**场景 B：seal 已完成，execute 成功，回滚后不重执行。** proof/plan/seal 同样在 SAVEPOINT 前完成。execute 成功后 ROLLBACK TO SAVEPOINT，same-connection snapshot 必须恢复到保存点前状态；随后不重执行，直接顶层 COMMIT。预期 deferred gate 拒绝 PZ004/set_mismatch，整个顶层事务回滚，V 的 post-transaction snapshot 等于 pre-transaction baseline。不得在 COMMIT 前先执行 SET CONSTRAINTS ALL IMMEDIATE，否则首错位置从 COMMIT 被移动到该语句，不能代替本用例。

**场景 C：提前检查与回滚域。** 以下各例独立。正式候选允许发出 `SET CONSTRAINTS`，由数据库守卫拒绝分域证据。

| 子例 | 原 O 物理连接步骤 | 必须取得的结果 |
| --- | --- | --- |
| C1 正式反证 | proof/plan/seal 在父域完成，SAVEPOINT 内 execute，再提前检查。等新 E 才 ROLLBACK TO，等新 T 后读回并直接 COMMIT | 提前检查首先到第 6 步同域拒绝 PZ004/set_mismatch，零成功事件、零最终像读取。回退恢复保存点前快照，COMMIT 在第 6 步缺证据拒绝，取得新 I，V 全等 |
| C2 成功提前检查，再回滚不含写入的保存点 | 在父域完成整个链，SAVEPOINT 后只做提前检查，再 ROLLBACK TO、RELEASE、COMMIT | 首查成功，回退后 proof、两证据和具体目标逐值不变，按锁定 PG16.15 预期门重入成功、COMMIT 确认，V 恰有预期增量 |
| C3 同一子域整链 | SAVEPOINT 内完成 proof/plan/seal 和 execute，提前成功，再 ROLLBACK TO 后 RELEASE、COMMIT | proof、四证据表和 synthetic 差分同时消失，V 全等。另以 RELEASE 后提交为正控 |
| C4 RELEASE 不折叠 xmin | 父域创建 proof，子域 execute 成功后 RELEASE，直接 COMMIT | 全部证据可见，仍在第 6 步以域不等拒绝，获对应 ErrorResponse、新 I，V 全等 |
| C5 延迟事件还原对照 | 独立测试变体仅固定第 6 步同域谓词为通过，原 v0.17 场景 C 在子域提前成功再回退并 COMMIT | 预期由 PG16.15 恢复的门重入，按缺证据拒绝。单列源码差与结果，只用于证明 PG 事件还原。另可用协议替身验证成功异常结果的分类 |

C1 或 C4 的正式候选若接纳分域证据，或 C2/C3 的实态与共同回滚论证不符，立即拒绝候选。没有 PG16.15 证据前不得冻结。同域正控、错域单变量、helper 的 W EXECUTE 正控与 O/M/P 直接调用拒绝、错误 trigger depth/backend/xid 的单变量负控及全链反证均须用真实绑定。未知结果按 §4.21.4 零补 SQL、零后验，按归属销毁。

**独立场景 F · 回退已成功检查后再追加（另于 C1–C5，未执行）。** 每个分支重建一次性实例，不沿用 C2 结果。按 [AfterTriggerEndSubXact](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/commands/trigger.c#L5388-L5483) 的恢复路径提出预期。外部只能据实际门事件、协议和数据推断 pending/done，不能宣称已直接读取内存标志。

1. V 记录已提交基线后结束读事务。F1 真 O 原连接 BEGIN，按 §4.20.6.1a 的单一 INSERT 目标走正式 head、prepare（同表、INSERT、同 rowId、`{}` 对象及三个文本版本 `'1'`）、seal、execute，全部在父域完成。核一个 proof、一个 plan、一个 seal、成对证据及实际新行，未提前入门。在原连接按 §4.21.1–2 取九表全列类型化快照 S。
2. **先** `SAVEPOINT f_check`，只执行 `SET CONSTRAINTS ALL IMMEDIATE`，核新 T 及同一 proof 门进入一次、成功一次（原事件已处理）。随后 `ROLLBACK TO SAVEPOINT f_check`、`RELEASE SAVEPOINT f_check`，逐周期取新 T。只回退此次成功检查。若先 SET 再建保存点，无法回退此前的 SET，另作不恢复对照。回退后原连接快照必须等于 S，恢复 deferred 且事件重新待处理是待证假设。
3. **F1 正式 prepare 尝试。** 另建 `SAVEPOINT f_append`，原样复调正式 `public.b3_2_ordinary_prepare_fixture`。目标已声明且动作为真，但完整链已耗尽声明。§4.5.2 先命中重复 (tableId,rowId)，首错 `PZ002/plan_state`，早于数量上限、seal 检查、INSERT 和提交门。收新 E 后才 ROLLBACK TO f_append，收新 T 后 RELEASE，再读 S。不得在 aborted 状态直接发 COMMIT。随后真实 COMMIT，预期原 proof 门**再次进入且完成**、COMMIT 标签及新 I。V 新只读事务核仅原链提交，无附加 plan。若追加意外成功，保留该反例，先取快照再 RELEASE、尝试 COMMIT 并记录实际首错和 V 结果，无论是否最终被拒，正式入口均判失败。
4. **F2 真实多一行的事件反证。** 正式 prepare 无法合法追加，因此另用 §4.20.6.1 的 O gate-only 同源实例，真实 proof 延迟门和 T helper 均绑定，仅 probe plan 无 INSERT 业务守卫，保留所有数据约束。由该例固定构造器在父域生成与 S 同形的完整合法链，确认首次提前检查真实成功。重复步骤 2。只在这个镜像临授 O 一个无参 T-owned DEFINER 静态构造器 `b32_a5_probe.append_extra_plan() RETURNS void`（固定 pg_catalog, pg_temp，撤其他 EXECUTE，作为本例相对 gate-only 的唯一追加写入口），按当前 backend/xid 取唯一头，按 §4.19.5 显式 16 列复制合法 INSERT plan，改 ordinal=2、rowId 为 `v1:uuid:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb`，按新键重算 newKey、newDigest 及相应投影，保留合法版本和空前像。核 ROW_COUNT=1，无新 proof、无新提交门事件，seal、声明、目标和两证据不变。使用仅映射 probe 表的同连接只读副本取九表快照，确认只有第二条 plan 的完整增量。此时直接 COMMIT，预期恢复的门第二次实际进入，步骤 5 在声明长度 1 与 plan 数 2 不等处首先 `PZ004/set_mismatch`，零步骤 6/7，收 ErrorResponse 和新 I，独立 V 核镜像全量回到已提交基线。不得将该样本记为正式 prepare 成功。映射 reader、构造器、授权、差异与清理同 §4.20.5，禁调用 A6 正式表 reader。
5. **事件判据。** 分支各有无插桩原件及仅加固定事件的取证件，记录 backend/顶层 xid 关联、命令周期、实际绑定、首次进入和成功、回退、追加首错或行数、COMMIT 再入及完成/首个拒绝分支、SQLSTATE、标签、RFQ 和 V 差异。另测 SET 成功后才建保存点再回退且无写入，此时不应恢复此前已处理事件，COMMIT 零次再入，V 只见原链。若 F1/F2 回退后事件丢失，分别可能无门提交原链或连多余 plan 一并提交，均立即阻塞冻结。F2 未真正追加、门未重入、首错漂移或缺事件旁证都不能通过。未知结果遵守 §4.21.4，禁止补 SQL 或 V 后验。

**场景 D：proof/deferred event 在 SAVEPOINT 内创建，首次触发前回滚。** parent transaction 在 SAVEPOINT 前不插入 proof。先保存 savepoint_before，再 SAVEPOINT，随后通过真实固定入口创建 proof/plan/seal，使 deferred event 排入当前子事务；在任何 SET CONSTRAINTS 或 COMMIT 触发之前 ROLLBACK TO。same-connection snapshot 必须等于 savepoint_before；随后 SET CONSTRAINTS ALL IMMEDIATE 必须成功，证明已回滚 proof INSERT 没有遗留待触发事件。RELEASE SAVEPOINT、COMMIT 后，V 快照仍等于已提交基线。同源独立 D 对照使用相同 proof/plan/seal、无 execute 且不回滚保存点，直接 SET CONSTRAINTS ALL IMMEDIATE，必须实际进入门并报 PZ004/set_mismatch。若对照仅建 proof，则预期 PZ004/empty_plan；D 基线与控制固定选择 proof/plan/seal 这一条。按本节的门进入事件确认 D 清除排队事件。

**场景 E：ordinal 1 成功、ordinal 2 version=max 部分执行失败。** 构建选择一次性离线候选夹具差，仅在真实 synthetic 表已创建但有关 ROW 守卫尚未绑定的位置追加一条固定 INSERT，使用合成 id、合法 object payload、version=9223372036854775806::int8。随后安装完整守卫、验 A2 目标目录和 ACL，使候选提交时保护完整。通过一次真实 O 普通 U 路径将其加一至 max 并完整提交。最后由 V 读取 max，以及该次正常事务的已提交 proof 与证据作为 E 的基线。与默认构建并列封存：精确插点、SQL 及校验和、唯一夹具行差、派生账本、角色/ACL 和清理；无修改/禁用正式函数、触发器或持久常驻数据。正控另测 max−1→max 的全链。边界行主副表分别做独立构建，声明排序保证需要的前一条计划在该边界 UPDATE 之前。

proof/plan/seal 在 SAVEPOINT 前完成，原连接存基线后保留 `a6_execute`，以真实 execute 固定调用触发部分执行。额外取证构建只在该函数每条 DML 后的基数断言前和正常成功计数后发固定枚举事件，同时在指定业务守卫的实际入点采同类事件，封存与本稿函数源码的唯一取证差和相同正负对照。事务外的可信接收点按原连接代次、同一 execute 周期和帧序号记录 ordinal 1 的行 DML、BEFORE→consumption、AFTER→finalization 都已完成；ordinal 2 的 UPDATE 诊断 row count=0、该 ordinal 两个行级事件均 0，随后 ROW_COUNT fail-closed 首错 PZ003/consumption_mismatch。事件只输出固定 ordinal/结果枚举。错误前先收原周期，确认新 E、队列空再 ROLLBACK TO，取得新 T 后同连接 reader 证明全部九表恢复且 proof/plan/seal 保留，之后顶层 ROLLBACK+新 I 与 V 完整对账。不能在失败周期/aborted 内先查，也不能用零残留替代 ordinal 1 实际完成。

**A6 plan 独立结构探针。** 在单独 probe 关系保留精确 SQL v0.1 §4.1、§5 的 plan 列、默认、CHECK、PK、UNIQUE 和 proof FK；先固定合法 parent proof，可由隔离结构构造器生成，去除的仅是行为触发器，目录差保全。用显式固定列 INSERT 按同一合法模板先插一条对照。独立例仅令 rowId 为 SQL NULL，预期 SQLSTATE/23502、column=rowId；独立例在同一 proof/tableId/rowId 提交第二条形态合法且 ordinal 不同的 INSERT，预期 SQLSTATE/23505、constraint=b32_plan_proof_table_row_key，避免 PK 先撞。为后例用合法不同 rowId 构造相同新 ordinal 作为成功对照。角色权限和其余列/FK/CHECK 每例先满足；错标签、错误列/约束及缺上下文均拒。正式入口拒绝顺序仍按 §5.4。

- A6 C 组同源取证构建另标记第 6 步的缺证据和同域不符两个独立分支，并对第 7 步每处最终像读点计数。C1 提前检查和 C4 必须命中同域不符且最终像读取为零，C1 最终 COMMIT 和 C5 回退后 COMMIT 命中缺证据。C2 要求两次入门、两次成功。C3 回退对照的顶层 COMMIT 必须零入门。归档插桩唯一源码差及无插桩结果。

以上场景分别覆盖「保存点前已存在的 pending event」「保存点内新建后被回滚的 event」「已成功提前触发后回滚的 event」三种不同状态。三者不能合并成一个泛化的 SAVEPOINT 脚本，也不能把 SET CONSTRAINTS ALL IMMEDIATE 的一次成功误当作所有 event 生命周期都已验证。

#### 4.21.4 顶层事务失败与 deferred gate 失败

顶层实际事务协议以 v0.19 §12.2–12.3 为唯一裁定。驱动封存 pg 8.23.1 / pg-protocol 1.16.1 的候选适配器、物理连接代次、命令周期、操作号和发送模板指纹。独立在调用 query、实际队列 push、最终真实写点分别核发送许可、无在途和空队列。RFQ 必须是该周期的新帧，接纳后等驱动分发栈结束确认 getter/空队列，禁止凭 Promise 结果或旧 RFQ 推断。所有结果分别记录原首错、COMMIT 收尾、rollback、write_close、V 快照许可、L 观察资格和销毁。工作首故障记 W0，适用接收截止为原命令截止、工作截止与 W0+5 秒最早者，超期帧不改终态。

| COMMIT 派发状态 | 可接受的本周期证据 | 后续唯一动作与计数 |
|---|---|---|
| 明确未发送，BEGIN 已确认 | 原失败周期按截止收到同周期新 T/E，控制可用，空队列、无在途，且证实 COMMIT 未交传输 | 仅收期所有 SQL query/queue/send 为 0/0/0。随后允许一次主动 ROLLBACK 为 1/1/1，须同周期唯一 ROLLBACK+新 I 才 rollback:confirmed。未开事务且新 I 则零回滚、not_applicable |
| 明确未发送，回滚不明或失败 | 关联/连接/期限丢失，或 ROLLBACK 自身 ErrorResponse | 立即强断，rollback:unknown；收尾 ErrorResponse 零等待 RFQ、零追加、零正常 end。禁止 V 后验和 L 观察 |
| 已发送且确认成功 | 同原连接同周期唯一完整 COMMIT CommandComplete，无错、新 I、getter 一致 | rollback:not_applicable，零追加事务命令。合同指定成功后验另开已获许可的单一周期，要求新 I；若后验或关闭失败，保留提交确认，整体 result_unknown 并禁止观察/重试 |
| 已发送且明确拒绝 | 对应服务端 ErrorResponse、无成功/冲突标签，同周期新 I 且 getter 一致，均在截止前接纳 | commit_rejected，保留原 SQLSTATE/固定标签，rollback:not_applicable。等待中及之后追加事务 SQL 的 query/queue/send 均 0/0/0，无重连，无 L 观察；满足正常关闭条件可一次 end |
| 已发送且返回 ROLLBACK | 唯一完整 ROLLBACK CommandComplete 和本周期新 I、getter 一致，无错/冲突 | commit_returned_rollback，本业务样本失败，rollback:not_applicable；零主动 ROLLBACK、重连、V 后验和 L 观察。独立协议向量只校验证据分类及清理 |
| 可能已发送、或已发送但不完整 | 歧义、缺帧、错序、重复/错误标签、T/E、getter 冲突、超时/掉线/不可关联 | result_unknown，立即强断已登记真实传输。后续 query/queue/send 为 0/0/0，零正常 end、补 ROLLBACK、再次提交、重连、V 后验或 L 观察。已接纳首错保留，rollback:unknown，write_close:unconfirmed，按归属销毁 |

等待原周期新 T/E 与确认主动 ROLLBACK 共用 W0+5 秒的绝对截止。接近截止取得合法 T/E 时只可用剩余时间，并在真实写点复验仍未逾期；逾期零补发，未确认即强断。独立协议向量包括截止前接纳 T/E 且回滚尾帧迟到、T/E 本身迟到，以及两者均在截止内。正常关闭的 4+1 秒独立记账。

COMMIT 已发送路径收到 ErrorResponse 后，只在截止内等待可关联的同周期尾部。若观察到 T/E 即走未知行，不能由 T/E 获得 ROLLBACK 许可。may-have-been-sent 包括部分帧、不可定界写出或实际写点证据有歧义，独立于客户端返回。BEGIN 未曾打开与 BEGIN 结果不明分开，后者强断。已确认 I 且传输可用才按合同 4 秒正常关闭加 1 秒强断留证；主动 end 动作、同一 socket 无错误的完整 close、end 完成三证俱全方可确认。强断及迟到事件不证明事务已结束或后端已退出。仅原迁移 COMMIT 明确未发送时，满足 owned、rollback:confirmed、write_close:confirmed 与身份已核对才可能进入 L 观察的额外门禁。样本逐项核等待期零 SQL、所有实际调用/推入/发送次数及迟帧不可改变结论。

A6 的独立 V 使用已建立的单独验证连接（在 O/M 前完成基线读取并结束只读事务）。仅在 O/M 顶层终止**已获协议确认**且关闭证据符合合同后，才在 V 原会话开新 READ COMMITTED READ ONLY 事务读取九表：成功提交核预期增量，明确提交拒绝或主动 ROLLBACK 确认核与基线全等。V 的 A6 验收读取与 L 的原迁移失败观察属于不同测试；结果不明或 commit_returned_rollback 路径不采新快照，业务样本失败并保留原首错；后者已确认 I 的证据和归属清理单列。V 不复用旧事务快照、不证明 SAVEPOINT。§12.3 的适配器状态机、正常关闭和同一实例归属销毁均待 PG16.15 实测。参考 [PG16 协议流程](https://www.postgresql.org/docs/16/protocol-flow.html)。

#### 4.21.5 A6 必测矩阵与证据要求

“零次”是验收断言，“不适用”标记该场景不存在此证据。任何后一周期 SQL 均须先接纳原周期的新 RFQ、空队列和无在途证据。保存点内预期失败先接纳新 E，再由该场景的许可发唯一 ROLLBACK TO 并核标签 ROLLBACK 与同周期新 T。成功 DML 后的 ROLLBACK TO 从新 T 发起，也必须取得新 T。未发送顶层 COMMIT 且处于合法 T/E 的顶层主动回滚依 §4.21.4 获取新 I。已发送 COMMIT 的规则优先于本节任何样本期待。

| 场景与真实登录 | 原连接中间态和事件 | 顶层终止及 V 证据 |
| --- | --- | --- |
| A：O，seal 前置、execute 成功、回滚、重执行 | 保存点前、首次 execute 后、ROLLBACK TO 新 T 后、第二次 execute 后四次快照。复原后留 proof/plan/seal，消费与最终记录归零；RELEASE 回到原写域后第二次仅各一套；提前门进入且成功一次 | COMMIT+新 I，V 基线与新快照的增量恰等预期 |
| B：O，seal 前置、execute 成功、回滚、不重执行 | 保存点前、execute 后、ROLLBACK TO 新 T 后的全值快照，恢复至保存点前；提前检查零次 | 门在真实 COMMIT 拒 PZ004/set_mismatch，收 ErrorResponse、新 I。零主动补 ROLLBACK。V 新事务全等基线 |
| C1–C5：O，提前门与实际回滚域 | 按 §4.21.3 核域差、门入点、新 E/T、回退、RELEASE 和全值快照 | 各例仅接纳其对应真实 COMMIT/I 或明确拒绝/I；C5 来源单列，未知零 V |
| F1/F2：回退成功检查再追加 | 正式重复目标首错 PZ002/plan_state，独立镜像追加恰一行。核原连接全值与门二次事件 | F1 COMMIT/I 仅原链，F2 步骤 5 PZ004/set_mismatch 后新 I，V 等基线。两例分别存证 |
| D：O，proof/plan/seal 及事件在 SAVEPOINT 内创建后回滚 | 快照比较全值恢复，ROLLBACK TO 新 T。提前检查零进入并成功。独立不回滚对照必须进入门并报 PZ004/set_mismatch，接纳新 E 后按许可结束该对照事务 | 正例 COMMIT+新 I，V 与基线全等。对照主动回滚+新 I，V 与基线全等 |
| E：O，ordinal 1 完成、ordinal 2 version=max | 固定事件、序号、两个行守卫命中数及 ROW_COUNT；接纳 PZ003/consumption_mismatch、新 E；ROLLBACK TO 新 T 后九表等于保存点前，proof/plan/seal 保留 | 主动 ROLLBACK+新 I，V 与基线全等 |
| O 或 M，正式顶层门负例 | SAVEPOINT、ROLLBACK TO、保存点前后快照均不适用。按合同 §3 的各入口分例，保存原语句结果、该周期门事件和首次错误 | 对应 PZ001 或 PZ004、同周期新 I。零追加事务 SQL，V 全值核无新增，M 的 READY/NULL 恢复 |
| O，两表 I/U/D 及证据写入的逐步失败 | 需要观察部分状态的样本显式创建 SAVEPOINT，留前像，失败后用新 T 的 reader 核原值，错键及残留均为零。独立顶层负例按其触发点取首错，不要求 SAVEPOINT | 命令失败且 COMMIT 未派发的顶层例只在合法状态主动回滚。V 独立事务与基线全等 |
| COMMIT 已发且只得 ROLLBACK 标签 | 作为独立协议向量，按 §4.21.4 核无 ErrorResponse、唯一完整 ROLLBACK 标签、新 I 和清理 | commit_returned_rollback，零主动回滚，零后验 V、零 L 观察 |
| COMMIT may-have-been-sent 或异常周期 | 收到不完整、不可关联、错序或 T/E 时保留首错并强断。记录原周期、发送许可、实际帧和后续三计数 | result_unknown。后续 SQL query/queue/send 均为零，零正常 end、零后验 V、零 L 观察、零重连。按归属销毁 |

各数据库样本运行前保存同一构建的已提交 V 基线、schema/type manifest、固定脚本 SHA、连接代次和身份。合成协议向量保存等价的固定输入与响应序列。凡有父事务快照的例，须证明 backend、顶层 xid、事务时间和隔离级别连续。D 在保存点前取得已经分配的顶层 xid8，分配动作单列并保持原连接。凡要求后验 V 的例，须在原写的顶层终止和关闭证据获接纳后采新只读事务。快照的完整类型化相等依 §4.21.2。任何未知结果都不能改记为已回滚。 [PG16 协议流程](https://www.postgresql.org/docs/16/protocol-flow.html) · [PG16 顶层事务 ID](https://www.postgresql.org/docs/16/functions-info.html)

## 5. v0.18 SQL 静态核验与待核点

| 核对项 | 当前设计 | 状态 |
|---|---|---|
| 12 个固定入口签名/owner/grantee | 与 v0.19 §1.2 逐项一致 | 已登记 |
| 固定入口共同安全属性 | SECURITY DEFINER、search_path 固定 | 已登记 |
| 普通 helper 数量 | 仅一个 T-owned ordinary scope helper，兼具 gate 锁定与事务域 xid 读取两个固定模式 | 已登记 |
| ordinary scope helper | T owner、W only EXECUTE；NULL 模式只锁 gate id=1，proofId 模式只返回当前 O/backend/xid 的 ordinal 与三处 xmin | SQL 已写，待 PG16.15 实测 |
| proof-head | W owner、O 唯一 EXECUTE、无动态 SQL | SQL 已写 |
| prepare | W owner、O 唯一 EXECUTE；不取协调行锁；声明顺序追加、版本绑定和真实前像 | SQL 已写 |
| proof-head 输入错误顺序 | 身份→当前头→非空数组/逐项形状→tableId→action→同表重复→rowId 规范编码→规范化→gate 锁→按主表/alt 表 UUID 顺序锁 | 已写，待 PG16.15 实测 |
| proof-head 输入顺序实现 | WITH ORDINALITY 保证输入序；同表 text[] 先去重后 rowId 规范化；跨表同 UUID 允许 | 已静态核对，待 PG16.15 |
| proof INSERT guard phase/login | O/M 与 phase 不匹配均 PZ001/session_not_allowed；operationId 形态错为 PZ001/proof_mismatch | 已修订，待 PG16.15 |
| ordinary execute UPDATE 上限 | 两表 UPDATE 均在加一前排除 bigint 上限；零行复用 ROW_COUNT 固定首错 | 已修订，待 PG16.15 |
| synthetic AFTER/finalization 版本首错 | plan/consumption 键先完整，finalization 的 proof/ordinal/plan/consumption/重复键先完整，再核全部适用版本，最后核普通字段/摘要 | SQL 顺序已修订，待 PG16.15 |
| proof-head 目标锁顺序 | gate→主表 UUID→alt UUID | 已写，待 PG16 实测 |
| proof INSERT 列闭集 | 仅 id/operationId/phase/fixtureTargets | 已写 |
| proof BEFORE INSERT guard | T owner、INVOKER；phase/login 校验，覆写 backendPid/xid/sessionRole/writerRole/createdAt/四版本 | SQL 与触发器已写，待目录/ACL 实测 |
| plan BEFORE INSERT guard | T owner、INVOKER；独立核验 W/O、当前 proof、四类版本、连续前缀、唯一下一目标、权威前像及摘要 | SQL 与触发器已写，待目录/ACL 实测 |
| MANAGEMENT_C 八个固定入口 | 八个完整函数体、签名、owner 和唯一 M grantee 已写 | 文档级 SQL 完成，待 PG16.15/A3 实测 |
| ordinary execute | 完整固定入口 SQL、owner 转移与唯一 O 登录 EXECUTE ACL 已写；待 PG16.15 实测 | 设计完成 |
| proof / plan / seal BEFORE INSERT guard | 三个完整函数体与绑定已写；直接 ACL 待 PG16 目录/有效权限实测 | 部分完成 |
| synthetic BEFORE / consumption INSERT | 两个完整函数体、三处绑定及 ACL 已写；seal 状态异常统一 PZ002/seal_state；受控消费 INSERT 要求 ROW_COUNT=1；待 PG16.15 实测 | 设计完成 |
| synthetic AFTER / finalization BEFORE INSERT | 两个完整函数体、三处绑定及 ACL 已写；INSERT/UPDATE 真实行回读，DELETE 零行与 OLD 摘要；finalization 10 列独立复核 | 设计完成，待 PG16.15 实测 |
| proof deferred commit gate | W-owned SECURITY DEFINER；唯一非内部 AFTER INSERT DEFERRABLE INITIALLY DEFERRED 约束触发器；七步首错、固定来源 MESSAGE、sealDigest、三集合双向对齐、版本优先级、finalization 缺失 set_mismatch 和真实最终像读回已写 | 函数与 W2 结构守卫均已写入文档级 SQL 候选；提前触发后追加尝试仍待 PG16.15 A5 实测 |
| 离线解析 | 仅覆盖本版完整 SQL 围栏及其中 PL/pgSQL 定义、DO。A6 的 LANGUAGE sql reader 单列 | 结果以本版实施基线绑定的 Blob 为准，未 CREATE |
| IF/ELSIF CASE 历史扫描 | 上一候选的文本复扫仅适用于旧快照，不能转记为 R1 或 R2 证据 | 继承函数不计入本文定义数 |
| 验收断言可构造性 | 正式 PK/入口的不可构造性由目录断言证明；multiple_seals、management_c_not_enabled、重复证据分支另由真实 trigger-context 同源 probe 证明 | §4.20.6.1b 不可达项单列，待 PG16.15 probe 实测 |
| operations BEFORE INSERT trigger function | T-owned INVOKER、tgtype=7、零普通直接 EXECUTE | SQL 已写，待目录/ACL 实测 |
| 全部函数/触发器指纹及 ACL manifest | 24 函数静态 owner/SECURITY/search_path/ACL 预期已登记；现场 ACL/effective privilege 与规范化 SHA-256 未生成 | 静态规格完成，待 PG16.15 目录实测与最终冻结指纹 |

| 权威前像 object invariant | prepare 与 plan BEFORE INSERT guard 对 UPDATE/DELETE 的旧 payload 在投影前核 object | SQL 已修订，JSON null/array/scalar 的 PZ002/plan_state 待 A6 |
| A2 全表触发器闭集 | 17 FK / 68 RI；40 个非内部触发器；24 个受控函数对象；列权限与 role membership 闭集 | §4.19 静态 manifest 已写；PG16.15 实际目录、ACL、有效权限与 drift 核验待执行，A2 未通过 |
| 协议文本 collation | plan INSERT guard 的 fixtureTargets.rowId regex 已显式 C；17 个协议文本列闭集、UTF8/C 环境 preflight 与列 collation SQL 见 §4.19.8 | 静态规格完成；Runner 接线与 PG16.15 preflight/A2 实测待执行 |
| INSERT RETURNING 基数 | proof-head/prepare/seal 均检查 FOUND 与返回键；consumption/finalization 使用 ROW_COUNT=1 | SQL 已修订；CREATE FUNCTION 与 A5/A6 PG16.15 实测待执行 |
| A6 SAVEPOINT / 顶层回滚取证 | V 只读已提交基线与顶层终态；O/M 原连接、原父事务内 reader 验证 SAVEPOINT 前后完整类型化状态与 deferred event 清理 | §4.21 静态协议完成；PG16.15 实测待执行 |

### 离线检查记录

本版完整 SQL 解析方法、实际计数和失败位置见 [R2 修订实施基线](2026-12-14-B3-2-第二阶段DDL-v0.18-R2修订实施基线.md)。§2 的 LANGUAGE 属性片段为 text，不单作语句。源码指纹、Git Blob 和将来独立生成的规范定义摘要分开登记。离线解析不证明服务器绑定、权限或触发时序。

### 5.0 BEFORE NEW 与列级权限实证预案

A1/A2 在独立一次性构建先用同源最小关系 a、b 验权限语义。T 持表和 INVOKER BEFORE INSERT ROW，W 仅有 a 的 INSERT 及证据所需只读列权，b 为无默认的 NOT NULL。只显式 INSERT(a)，守卫在实际 NEW 中填 b，比较 W 普通 INSERT(b) 权限为 false 且语句成功。独立反例显式把 b 放进 INSERT 列，必须先 SQLSTATE/42501、触发器零命中。无守卫的结构对照只写 a 应为 23502/b。每个例均拼合真实角色、精确绑定、命中事件和原值，使用全局权限不变的一次性测试差异。

正式 A3 的 ORDINARY 与 MANAGEMENT_C 各走实际 O/M→W proof-head。确认 W 只显式提交 id、operationId、phase、fixtureTargets，校验守卫写出的 backendPid、transactionId、sessionRole、writerRole、createdAt 和四版本字段。operations seed 另核 T/M 的 initiatorLoginRole 覆写。W 输入权限、守卫 NEW 写入、触发器执行和 RETURNING 读权分别取证，成功路径不向 W 增授这九列的 INSERT。PG16.15 实证仍为 0。

### 5.1 特别保留的 PG16 核验

- 按 REL_16_15 的类型目录和生成规则，typcollation 未指定数组专用默认值，`text[]` 复制 text 元素的 collation，`= ANY` 在元素类型上解析运算符；原式无必然语法失败的证据。v0.18 的正式去重使用 `unnest` 后两侧标量显式 C，仍在 UUID 规范化前判同表重复。A2 保留 UTF8/libc/C 前置，A5 以如下纯比较向量核 1–5 行分别 false/true/false/false/true；另以真实入口核主副表同 UUID 可以独立出现、同表同合法 UUID 重复为 PZ002/plan_state、单个大写 UUID 为 PZ002/row_identity_mismatch。非 ASCII 仅见于标量比较向量。目标库默认 C 的一致结果不单独证明显式比较，另以源码绑定与独立不同 collation 的隔离样本核运算符输入 collation。 [text 元素类型](https://github.com/postgres/postgres/blob/REL_16_15/src/include/catalog/pg_type.dat#L81-L86) · [typcollation 字段声明](https://github.com/postgres/postgres/blob/REL_16_15/src/include/catalog/pg_type.h#L223-L228) · [GenerateArrayTypes 的复制规则](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/catalog/Catalog.pm#L431-L485) · [ANY 元素类型解析](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/parser/parse_oper.c#L801-L900)。

~~~sql
WITH candidate(id, seen, sought) AS (
  VALUES
    (1, ARRAY[]::pg_catalog.text[], 'a'::pg_catalog.text),
    (2, ARRAY['a']::pg_catalog.text[], 'a'),
    (3, ARRAY['A']::pg_catalog.text[], 'a'),
    (4, ARRAY[U&'\00E9']::pg_catalog.text[], U&'e\0301'),
    (5, ARRAY[U&'\00E9']::pg_catalog.text[], U&'\00E9')
)
SELECT id, EXISTS (
  SELECT 1 FROM pg_catalog.unnest(seen) AS item(row_id)
  WHERE (item.row_id COLLATE pg_catalog."C") = (sought COLLATE pg_catalog."C")
) AS duplicate
FROM candidate
ORDER BY id;
~~~

- PERFORM ... FOR UPDATE 在 PL/pgSQL 中对目标行取锁，FOUND 判断是否命中；PK 保证最多一行。
- **冻结前独立权限实验（A1/A2/A3，待 PG16.15）。** 两张 synthetic 分开置备已提交合法行。先核 §4.19.5 的 W 只有 SELECT/INSERT(id,payload,version)、UPDATE(payload,version) 与表级 DELETE，无表级 UPDATE/SELECT、无 UPDATE(id)、无继承增益。原 L 在独立事务 SET LOCAL ROLE W，按主、副固定模板各执行 `SELECT 1 FROM public.b32_synthetic_protected_rows AS target WHERE target.id=$1 FOR UPDATE`（副表替换为固定 _alt 名，绑定 uuid）。命中一行时用 §4.20.6.1a 的 L→T 周期在对应目标上证实锁冲突与回滚释放。另以真 O 调正式 W-owned head，两表 UPDATE、DELETE 目标分别验 PERFORM、FOUND、锁序和 RETURNING，缺行首错 PZ002/plan_state。各例回滚且 V 核无差异。
- 行锁要求 UPDATE 权限。未由表权满足时，无显式更新列的分支检查任一列的 UPDATE 权限。源码依据见 [行锁权限标记](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/parser/analyze.c#L3335-L3346) · [权限位映射](https://github.com/postgres/postgres/blob/REL_16_15/src/include/nodes/parsenodes.h#L99-L100) · [UPDATE 列权限分派](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/executor/execMain.c#L731-L738) · [ExecCheckPermissionsModified](https://github.com/postgres/postgres/blob/REL_16_15/src/backend/executor/execMain.c#L747-L782)。预期上述组合足够，DELETE 不替代 UPDATE。独立同源变体各去 SELECT(id)、去掉全部列 UPDATE 保留 DELETE，预期 SQLSTATE/42501。逐例记录直接 ACL、有效权、执行身份、语句、首错和锁证据。成功仅保留现矩阵，不能取代完整链实测。
- **失败处置。** 若真实组合不足，停止冻结，不授表级 UPDATE。另案可将规范目标锁移入 T-owned helper，用受约束的规范目标列表、固定两表分支、O 登录与深度 0 验证，保留 gate→主→副顺序和缺行首错。须先评审入参、T 读锁范围、W 唯一 EXECUTE、head 与 gate 双点映射，再修合同 §1.2/§5.2、本文 §2.2/§3/§4.2/§4.19.5、A2 目录和指纹、A3/A5/A7 锁序与拒绝测试。W 原业务 UPDATE 仍按 execute 需要逐列核。此备选未进入本稿正式定义。
- JSONB ?、jsonb_object_keys、jsonb_array_elements、有序 jsonb_agg、UUID 转换与排序必须在 PG16.15 上验证。对象字段数由 count(*) 统计 jsonb_object_keys，不调用 PG16 不存在的 jsonb_object_length。
- 摘要使用 pg_catalog.sha256(pg_catalog.convert_to(jsonb_value::pg_catalog.text, 'UTF8'::pg_catalog.name))；该字节链须由冻结后的 PG16.15 黄金向量验证。
- gate 行锁串行化同一隔离库内所有 ORDINARY proof-head；并发和反向锁序由 A7 真实验证，不把静态 SQL 顺序当作实测证据。
- proof-head 先锁 gate、再锁目标、最后 INSERT proof；立即 FK 的 RI 锁单列为 PostgreSQL 内部完整性动作，不宣称锁总数只有业务显式锁。
- proof BEFORE INSERT guard 的首错必须继续遵循 v0.19 §2.4、§5.1；不能由 proof-head 代替独立 INSERT 守卫。
- 全库扫描规则：任何 `IF`/`ELSIF` 条件中出现 `CASE`，`CASE` 必须整体加括号（`IF (CASE … END) THEN`）。PL/pgSQL 以「括号层级零的 `THEN`」结束 `IF` 条件，未加括号的 `CASE` 会在解析期被截断，函数创建即失败；`check_function_bodies = off` 时则静默创建、首次执行才炸。
- 版本字面量升版时必须同步修改六处守卫字面量：proof INSERT guard 的 proof_schema/projection/digest/row_id_encoding 四处，以及 ordinary seal 入口和 seal BEFORE INSERT guard 各一处 seal_digest_algorithm_version=1；同时更新 registry seed、A2 manifest 与独立版本变异清单。只改一处会造成「门接受、守卫先拒」。

## 6. 严格未执行事项

- 未连接任何业务数据库或隔离数据库。
- 未执行 A1–A7、A01–A13、A07 预算或任何 PostgreSQL 探针。离线解析不涉及服务端对象分析、CREATE FUNCTION 或行为执行。
- 未运行 Docker/VM。
- 未修改业务代码、第一批 Schema、第一批迁移、Prisma Schema 或测试。
- 未创建第二批正式 migration.sql。
- 未修改生产角色、数据库权限或生产配置。
- 未提交第二阶段代码实施改动。

本文登记的是 v0.18 R2 送审设计及其静态证据。PG16.15 的函数创建、规范定义指纹、真实角色与列权限、目录比较、探针与事务协议均待验证。v0.17 及两份原始报告保留。


## 7. 送审与放行

目标仍为 12 固定入口、1 个 T-owned helper、9 个新增触发器例程与 2 个历史例程，共 24 个。九次例程 owner transfer、16 个新增非内部绑定、24 业务表、17 FK、68 RI、40 非内部触发器与 42 个业务索引不变。系统列无直接 ACL，W 不获表级 SELECT。逐项去向见 [R2 修订实施基线](2026-12-14-B3-2-第二阶段DDL-v0.18-R2修订实施基线.md)。

先等待 GPT 复核本次引用与证据修正，再将完全相同的最终 R2 Blob 及配套合同候选分别交 GPT 和 DeepSeek 独立审核，报告完成前禁止互读。合并复核意见后请项目主人裁定 B1/B2，再形成最终候选，单独申请 PG16.15 隔离实测。当前实测 0 项，DDL 未冻结，第二阶段第 2 批未授权。
