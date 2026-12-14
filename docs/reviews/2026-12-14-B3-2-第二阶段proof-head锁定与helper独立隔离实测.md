# B3-2 第三批隔离实测 · proof-head 锁定与 helper 独立正负控

2026-12-14（北京时间），本机 Docker Desktop，`main` 基准 `9d2108d41acad10c00b5416fa86c9804952ba520`。**12 个场景在原样版和事件版均通过，共 24 个独立实例。** 本次只验头部写入、gate 锁和 helper 独立行为。没有让完整业务链提交，也没有验证完整提交门成功路径。

## 复跑与证据口径

- 拉取 `postgres:16.15-alpine@sha256:aa6cb33cf4c19c765cefcf48d96176258800870a9a1e930ad126200f9d825139`，运行 `yarn check:b32-proof-head-helper-docker`。实测 linux/amd64，所有实例均核对 `server_version/16.15` 与 `server_version_num/160015`。沿用 B0 的回环随机端口、tmpfs、容器 ID、启动时间、集群标识和一次性消费检查。
- [SQL 来源及取证点](../../scripts/b3-2-isolated/proof-probe-source.mjs) 固定 R2、精确 SQL v0.1、第一阶段结构的 Git Blob。按 R2 §4.20.3、§4.20.5、§4.20.6.1a/b 和 v0.20 候选映射。仅复制所需关系及函数，历史枚举也复制到随机 schema。原样版保留函数体，逐行逆向还原限定名和函数名并断言相等。事件版只加固定 NOTICE。A06 存放源行映射、结构和函数摘要、列、约束、索引引用、表及例程 ACL、触发器绑定，A18 存放实际事件。事件返回布尔、身份、OID、事务信息或合成 ID 摘要，不输出原始载荷。
- [驱动与断言](../../scripts/b3-2-isolated/test-proof-head-helper.mjs) 使用白名单内真实 O（`b3_2_stage2_ordinary_fixture`）或 M（`b3_2_stage2_fixture`）登录。L 为 `b3_2_migrator`，T 为 `b3_2_table_owner`，W 为 `b3_2_writer`。表中列出事件版样本，原样版另建库、另取 PID 及 xid。每对的步骤、SQLSTATE 和标签逐项一致。深度取自 helper 内部。成功行列出最后事件，拒绝行列出产生首错的分支。

| 场景 | 随机 schema | 登录 / PID / 顶层 xid8 | 深度 | 预期与实测 | 末事件 |
|---|---|---|---|---|---|
| lock | b32_a5_probe_ae09070e9f0f16d5 | O / 164 / 759 | 0 | SQLSTATE/00000 · 成功 | returnId |
| scope | b32_a5_probe_030eb41b9092904b | O / 164 / 758 | 1 | SQLSTATE/00000 · 成功 | result |
| null | b32_a5_probe_3a0f925fab48d3a7 | O / 166 / 759 | 0 | SQLSTATE/00000 · 成功 | zeroRows |
| missing | b32_a5_probe_447317d7f7302ba3 | O / 165 / 758 | 0 | SQLSTATE/PZ002 · plan_state | missing |
| immediate | b32_a5_probe_ff6bb3bd7dd43316 | O / 165 / 758 | 0 | SQLSTATE/PZ004 · empty_plan | empty |
| nullDepth | b32_a5_probe_699e569ca16980fc | O / 158 / 758 | 1 | SQLSTATE/PZ001 · identity_context | nullDepth |
| direct | b32_a5_probe_0b98e7efe8de49b7 | O / 159 / 758 | 0 | SQLSTATE/PZ001 · identity_context | readDepth |
| nested | b32_a5_probe_5d8dd2f2f016f9d6 | O / 164 / 758 | 2 | SQLSTATE/PZ001 · identity_context | readDepth |
| nullLogin | b32_a5_probe_4969d2f55495077e | M / 165 / 758 | 0 | SQLSTATE/PZ001 · session_not_allowed | login |
| scopeLogin | b32_a5_probe_ca972ae6fb3542c0 | M / 164 / 758 | 1 | SQLSTATE/PZ001 · session_not_allowed | login |
| pid | b32_a5_probe_d28adbe6a2d7962b | O / 165 / 758 | 1 | SQLSTATE/PZ001 · proof_mismatch | mismatch |
| xid | b32_a5_probe_a39b11c657bd7a5a | O / 159 / 758 | 1 | SQLSTATE/PZ001 · proof_mismatch | mismatch |

## A · 真实头部与锁

锁定事件版 schema OID/16406。T 持有 gate、operations、proof、plan、seal、consumption、finalization、registry、主表、副表，依次为 OID/16421、OID/16426、OID/16435、OID/16444、OID/16465、OID/16475、OID/16488、OID/16500、OID/16509、OID/16517。保留主键、唯一性、CHECK、六条立即 FK、历史与不可变保护。六种 registry 均为 v1。初始 gate 仅有 id=1，proof 与两目标为空。缺行样本仅省去 gate 行。

| 对象 | 实测 OID 与绑定 | 权限 |
|---|---|---|
| helper(uuid) | OID/16567，T DEFINER | 仅 T→W EXECUTE |
| proof-head(jsonb) | OID/16571，W DEFINER | 仅 W→O EXECUTE |
| b32_proof_insert_guard | trigger/16585，tgrelid/16435，tgfoid/16573，tgtype=7，非延迟 | T INVOKER，普通 EXECUTE 为空 |
| b32_proof_commit_gate | trigger/16594，tgrelid/16435，tgfoid/16574，tgtype=5，constraint/16595，延迟且初始延迟 | W DEFINER，普通 EXECUTE 为空 |

两个触发器均为 O 启用、零参数、实际 ROW INSERT。W 无 gate 表权，九表 SELECT 限指定列，proof 仅四列 INSERT，主副表各 UPDATE(payload,version)。T 绑定后 W 回收临时 EXECUTE，T 回收 W 的 CREATE。O 仅有 probe USAGE 与头入口执行权，直接读 proof 或调用 helper 均拒绝。

- 甲 O 登录，PID 164，顶层 xid8/759。头内 W/O、helper 内 T/O，深度均为 0。gate 的 PK 与唯一行、FOUND 真、调用后 NOT FOUND 真分别确认锁定一行和返回零行。真实 BEFORE 在 W/O、深度 1 下核对 id、operationId、phase、fixtureTargets，九个派生字段初始均为空。返回前核对 backendPid、transactionId、sessionRole、writerRole、createdAt、proofSchemaVersion、projectionVersion、digestVersion、rowIdEncodingVersion。守卫 NEW.id、单行 RETURNING 和客户端收到的非空 UUID 摘要一致。
- 乙 PID 162，真实 L 每个事务切 T。先无竞争命中 1 行并回滚。甲持锁时乙 NOWAIT 返回 `55P03/lock_not_available`，乙 E→I，甲 T→I。再次核空 proof，乙新事务命中 1 行并回滚。独立 drive_lock 正控也重复了该周期。
- 缺行先命中 missing，未到头 INSERT。独立 immediate 实例在成功写头后执行 `SET CONSTRAINTS ALL IMMEDIATE`，真实 AFTER 以 W/O、深度 1 到达 empty_plan。两例均整笔回滚。

## B · 独立 helper

非 NULL 正控由 T-owned 无参构造器写一组合法 ORDINARY 头、计划、封存、成对证据及最终像，无业务 BEFORE 或延迟门。W 仅能读 proof.id、写 signal.flag、执行 helper。真实 O 只获 schema USAGE、构造器和驱动的精确 EXECUTE。signal 的 trigger/16587、tgrelid/16567、tgfoid/16576、tgtype=5。W/O 在真实 AFTER 中读取唯一 id，T/O 的 helper 返回一行，ordinal、proof.xmin、consumption.xmin、finalization.xmin 依次为 `1,758,758,758`，均按顶层 xid 核对。

- 非 NULL 直接调用与嵌套 AFTER 分别实测深度 0、2。NULL 放入单层 AFTER 实测深度 1。三个拒绝均在深度检查处。真实 M 两条路径均命中登录检查，早于 helper 取锁或查证据。非 NULL 路径仍保留固定 O 头。
- PID 样本实际 PID/XID 为 165/758，头内为 162/758，另一连接仍存活。事务样本实际 PID/XID 为 159/758，头内为 159/755，替代 xid8 来自已结束的独立事务。两例均进入 RETURN QUERY 后命中零行分支。仅说明隔离谓词行为，未将正式门前置检查后的不可达路径或非 T DEFINER 计入动态覆盖。

## 回归、清理和限制

- 共 1450 条记录。正常 SQL 步骤 996，宿主或关闭步骤 264。预期拒绝为 SQLSTATE/42501 × 168（授权前、撤权后及直连拒绝）、55P03 × 4、PZ001 × 14、PZ002 × 2、PZ004 × 2。首轮开发测试在 lock-events A19 对布尔文本断言失败，无服务器错误码。按 NOTICE 实际 t/f 修正，原样 SQL 未变。最终无未解决失败。
- 所有样本均比较回滚前基线与回滚后行数、registry 摘要及 gate 值。逆序撤入口权并重新登录复拒。A24 确认 schema 与关系 OID 无残留，public ACL、表和例程计数、默认 ACL 未变。B91、B92 核日志脱敏和按 ID、标签销毁。
- `yarn check:b32-b0-docker` 95 正控、11 负控，`yarn check:b32-w-permissions-docker` 283 条记录，均通过。Node 语法、ESLint 与 `yarn test:b3-2-migration-isolation` 通过。新入口排在 W 后。未推送，远程 CI 未运行。
- 未发现需改 R2 或 v0.20 的冲突。未覆盖完整 prepare、seal、execute、AFTER 和 deferred gate 成功提交链，未实施正式迁移、生产接线或操作真实业务库。待独立复核。

## 独立复核补充 · 2026-12-14

基准提交 `adf68b65d76f0fb08b723951c51e30fb1dd170cd`。以上为原始运行记录。本次仅补充 `inspect()` 对 `pg_trigger` 的两项断言，在 A06 的 `actual.triggers` 每行末尾依次追加 `tgparentid`、`tgqual` 两个原始值。原 13 个字段及其检查不变。以下计数仅覆盖探针 schema 内的非内部触发器。

使用同一固定镜像重新执行 `yarn check:b32-proof-head-helper-docker`，12 个场景各跑原样版和事件版，共 24 个新实例。逐行对照上批日志，原 13 个字段全部一致。共 242 条触发器记录，全部满足 `tgparentid = 0` 和 `tgqual IS NULL`，即无父触发器、无 WHEN 条件。

| 触发器 | 记录数 | 两项断言通过数 |
|---|---:|---:|
| `b32_proof_commit_gate` | 6 | 6 |
| `b32_proof_insert_guard` | 6 | 6 |
| `foundation_history` | 24 | 24 |
| `foundation_no_truncate` | 24 | 24 |
| `immutable_evidence` | 144 | 144 |
| `immutable_version_registry` | 24 | 24 |
| `scope_signal` | 12 | 12 |
| `scope_signal_outer` | 2 | 2 |

复跑共 1450 条步骤记录。正常 SQL 步骤 996 条，宿主或关闭步骤 264 条。SQLSTATE/42501 共 168 次、55P03 共 4 次、PZ001 共 14 次、PZ002 与 PZ004 各 2 次，逐步结果与错误标签均符合原预期。24 个实例全数通过回滚核验、探针删除、日志脱敏与容器销毁检查。`yarn test:b3-2-migration-isolation`、目标脚本的 `node --check` 和 `yarn eslint` 均通过。本次没有扩大业务链覆盖范围。
