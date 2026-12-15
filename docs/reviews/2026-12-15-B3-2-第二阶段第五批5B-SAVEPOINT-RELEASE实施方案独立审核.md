# B3-2 第二阶段第五批 5B · SAVEPOINT / RELEASE 实施方案独立审核

2026-12-15（北京时间） · `is0612/yiling-space` · `main` · 基准提交 `f33ec53d2224b040d7b71c6ba9e8b7eba3f1788c`。审核开始时工作区干净。本次仅对送审的 5B 实施方案做独立静态审核：**未修改代码、SQL、Schema、迁移或设计合同，未运行 PostgreSQL、Docker 或任何 Migration**。第四批 ORDINARY 与 5A UPDATE/DELETE 的通过结论只作为输入，不在本次重新审核。

设计输入（LF Git Blob）：

| 输入 | Blob |
| --- | --- |
| R2 v0.18 SQL 统一整合稿 | `2887c9a25b6abd5394c86e67155bc286b9dd3db5` |
| v0.20 P0 设计合同修订候选 | `973999955df053b02ecc261135ed951fcd015fd7` |
| 第四批 ORDINARY 实测报告 | `0d72e765945bfce7c73dd062975720d21de64d16` |
| 第五批实施方案独立审核 | `190e80d6895683479ce56b5491b1fd93c5aa0812` |
| 5A ORDINARY UPDATE/DELETE 实测报告 | `13c67d929a21f98605c34cc179b6624d15144593` |

本报告中的 R2 均指上表 v0.18 R2 统一整合稿，v0.20 均指上表 P0 设计合同修订候选；行号按当前仓库文件的一基行号。P0/P1/P2/P3 沿用 B3-2 复核分级：**P0 阻塞、P1 必须补齐后放行、P2 应补齐/有条件放行、P3 记录**。

---

## 0. 审核结论

**总体结论：有条件实施。**

送审方案对 R2 §4.21.3、§4.21.4、§4.21.5 的主要生命周期拆分、A/B/C1–C5/D/E/F1/F2/F-extra 方向、真实 PG16.15 实测原则、正式 SQL 不变和测试变体隔离方向是正确的，整体范围没有扩大到 5C/5D/5E，也没有把静态推断写成已通过。但方案目前仍是“场景清单 + 原则”，不是可以直接交给 Codex 实施的完整测试方案：**缺少一个独立的 MANAGEMENT_C 空 plan 真实 M 场景（5B-M），缺少可落地的真实 RFQ 协议观察设计，E 与 A6 reader 的关键构造/取证契约不完整，多个场景的中间快照、事件计数和变体 manifest 需要补齐。**

本次分级：**P0 = 0，P1 = 4，P2 = 6，P3 = 3**。无 P0 阻塞，故不判“暂停实施”；但 P1 全部补齐并写入实施基线前，不得开始写 5B 脚本或声称 5B 可验收。5A 已经通过，5B 可以按本报告条件实施；5C、5D、5E、正式 SQL、正式 Migration 与生产接线仍不在本批授权内。

---

## 1. 全部场景范围审核表

依据：R2 §4.21.3（约 L9838–L9893）、§4.21.5（约 L9914–L9931）、v0.20 §3（约 L150–L185）、§9.4–§9.5（约 L435–L453）。**A–E、F1/F2、F-extra 及 5B-M 必须逐例独立 fixture，不得合并成一个泛化 SAVEPOINT 脚本；任一场景不得用另一场景结果替代。**

| 场景 | 性质 | 依据 | 原连接与事务域动作 | 预期结果/首错 | 送审方案覆盖 | 审核判定与缺口 |
| --- | --- | --- | --- | --- | --- | --- |
| A | 正控 | R2 §4.21.3 L9840–L9859；§4.21.5 L9920；v0.20 §9.5 | 父域 proof/plan/seal；`SAVEPOINT`；子域 execute 成功；`ROLLBACK TO`；取新 T 快照；`RELEASE`；回父域重新 execute；`SET CONSTRAINTS ALL IMMEDIATE`；`COMMIT` | 回滚后 proof/plan/seal 保留，synthetic/consumption/finalization 恢复到保存点前；重执行后每 ordinal 仅一套证据；提前检查成功且成功事件一次；COMMIT 成功；V 核最终增量 | 有 A 摘要，步骤基本齐全 | **部分覆盖，需补**：明确 4 次快照（保存点前、首次 execute 后、ROLLBACK TO 新 T 后、第二次 execute 后）；明确提前检查门 1 次进入/1 次完成、COMMIT 不要求再次入门；九表全列类型化快照；V 在顶层提交确认后新开只读事务 |
| B | 负控 | R2 §4.21.3 L9861；§4.21.5 L9921 | 父域 proof/plan/seal；`SAVEPOINT`；execute 成功；`ROLLBACK TO`；不重执行；不提前 SET CONSTRAINTS；直接 `COMMIT` | 真实 COMMIT 步骤 6 拒绝 `PZ004/set_mismatch`；ErrorResponse + 新 I；不补 ROLLBACK；V 全等事务前基线 | 有 B 摘要 | **部分覆盖，需补**：B 的三个中间快照（保存点前、execute 后、ROLLBACK TO 新 T 后全值恢复）和“提前检查零次”未在场景步骤中写明；需明确不得提前 SET CONSTRAINTS |
| C1 | 负控 | R2 §4.21.3 L9867；§4.21.5 L9922 | 父域 proof/plan/seal；`SAVEPOINT`；子域 execute；提前 `SET CONSTRAINTS ALL IMMEDIATE`；等新 E 才 `ROLLBACK TO`；等新 T 读回；直接 COMMIT | 提前检查步骤 6 同域拒绝 `PZ004/set_mismatch`，零成功事件、零最终像读取；回退后 COMMIT 再次入门，步骤 6 缺证据 `PZ004/set_mismatch`；ErrorResponse + 新 I；V 全等 | 有 C1 摘要 | **部分覆盖，需补**：明确保存点前后九表快照、接受新 E 后再 ROLLBACK TO、两次门事件（提前拒绝、COMMIT 拒绝，均无完成事件）、零步骤 7 读取 |
| C2 | 正控 | R2 §4.21.3 L9868；§4.21.5 L9922；L9891 | 父域完整链；`SAVEPOINT` 只包成功 SET CONSTRAINTS；`ROLLBACK TO`；`RELEASE`；COMMIT | 提前检查成功；回退后 proof、证据、目标逐值不变；COMMIT 必须两次进门、两次成功；V 恰有预期增量 | 有 C2 摘要，“再次进入并成功” | **部分覆盖**：未写明“两次进入/两次完成”的硬断言与回退后全值等于保存点前；需补事件矩阵和快照 |
| C3-rollback | 恢复对照 | R2 §4.21.3 L9869；§4.21.5 L9922；L9891 | `SAVEPOINT` 内完成 proof/plan/seal/execute；提前检查成功；`ROLLBACK TO`；`RELEASE`；COMMIT | proof、plan/seal/consumption/finalization 及 synthetic 差量全部消失；顶层 COMMIT 零次入门；V 全等基线 | 有 C3-rollback 摘要 | **基本覆盖**：需补保存点前、提前检查后、ROLLBACK TO 后快照；明确四张证据表指 plan/seal/consumption/finalization（proof 单列）；顶层 COMMIT 零入门必须有事件证据 |
| C3-release | 正控 | R2 §4.21.3 L9869“另以 RELEASE 后提交为正控”；§4.21.5 L9922 | 同样在子域完成整链并提前检查成功；`RELEASE` 不回滚；COMMIT | COMMIT 成功；V 核预期增量 | 有 C3-release 摘要 | **基本覆盖**：需明确提前检查发生在子域内还是 RELEASE 后；记录 COMMIT 周期实际门进入次数（R2 未预先写死，不得静态断言为零或一）；与 C3-rollback 独立实例 |
| C4 | 负控 | R2 §4.21.3 L9870；§4.21.5 L9922 | 父域创建 proof（及 plan/seal）；子域 execute 成功；`RELEASE`；直接 COMMIT | 全部证据可见但实际 xmin 不同；提交门步骤 6 `PZ004/set_mismatch`；ErrorResponse + 新 I；V 全等 | 有 C4 摘要，但只写“父域创建 proof” | **需补 P2**：必须写明 plan/seal 也在父域创建（否则 execute 无法成功或域差不再单一）；补保存点前、子域 execute 后、RELEASE 后快照与步骤 7 零读取 |
| C5 | 测试变体负控 | R2 §4.21.3 L9871；v0.17 场景 C（v0.17 文件 L8967） | 独立变体仅固定步骤 6 同域谓词为通过；原 v0.17 场景 C：父域 proof/plan/seal，子域 execute 成功，提前 SET CONSTRAINTS 成功，`ROLLBACK TO`，不重执行，COMMIT | 提前检查成功（仅变体）；回退后 COMMIT 再次进门，因缺证据步骤 6 `PZ004/set_mismatch`；V 全等 | 有 C5 摘要，方向正确 | **部分覆盖**：需明确“仅固定第 6 步同域谓词”的精确单点源码差、原件/变体双 SHA、插桩与无插桩对照、提前成功与 COMMIT 拒绝两段事件、不得改正式 SQL |
| D 正例 | 正控/事件对照 | R2 §4.21.3 L9883；§4.21.5 L9924；L9931 | 顶层 xid8 预先分配并单列；保存点前快照；`SAVEPOINT` 内用真实固定入口创建 proof/plan/seal，首次触发前 `ROLLBACK TO`；`SET CONSTRAINTS ALL IMMEDIATE`；`RELEASE`；COMMIT | 九表快照等于保存点前；SET CONSTRAINTS 成功且门进入事件为零；COMMIT 成功零门进入；V 等基线 | 有 D 正例摘要 | **需补 P2**：缺“保存点前已分配顶层 xid8、分配动作单列并保持原连接”；需写明保存点前/创建后/回滚后快照、零门事件不得仅凭无 NOTICE 推断 |
| D 不回滚对照 | 负控 | R2 §4.21.3 L9883；§4.21.5 L9924 | 独立实例；同源 proof/plan/seal，无 execute，不回滚保存点；直接 `SET CONSTRAINTS ALL IMMEDIATE`；实际进门，首错后接纳新 E，主动 ROLLBACK，新 I；V | 实际进入门，步骤 6 `PZ004/set_mismatch`；接纳新 E 后按许可结束事务；主动 ROLLBACK + 新 I；V 等基线 | 有对照摘要，只写到首错 | **需补 P2**：补对照的独立实例、失败后收 E 再主动 ROLLBACK 到新 I、V 等基线；不得用仅建 proof 的 empty_plan 对照替代（D 固定 proof/plan/seal） |
| E | 负控/部分执行 | R2 §4.21.3 L9885–L9887；§4.21.5 L9925 | 离线夹具构建在 synthetic 表业务守卫绑定前插入 `version=9223372036854775806` 行；装完整守卫并核目录/ACL；真实 O 完整 UPDATE 链递增到 max 并 COMMIT；V 取基线；新事务父域 proof/plan/seal 声明两条 plan；`SAVEPOINT`；execute：ordinal 1 全完成，ordinal 2 UPDATE max 行 ROW_COUNT=0；等新 E 才 `ROLLBACK TO`；顶层 ROLLBACK | ordinal 2 行级 BEFORE/AFTER 零事件，execute 在 ROW_COUNT 断言的固定事件后报 `PZ003/consumption_mismatch`；回退后九表恢复、proof/plan/seal 保留；顶层 ROLLBACK + 新 I；V 等基线 | 有 E 步骤和主副表独立构建要求，但缺关键构造细节 | **需补 P1**：未定义 ordinal 1 的目标与动作（INSERT 新行还是 UPDATE 普通旧行）、两条目标的规范化声明顺序、UUID/表选择、第二条普通目标的准备事务与 V 基线组成；否则 E 无法合法构造，或可能把边界行排到 ordinal 1；变体需分层（夹具行构建 vs execute/守卫 NOTICE） |
| E-positive | 正控 | R2 §4.21.3 L9885 | 用同一计算夹具的 `version=max−1` 行，经真实 O 完整 ORDINARY UPDATE 链递增到 max 并真实 COMMIT | COMMIT 成功无错；V 读回 `version=max` 行及该次正常 proof/证据，作为 E 已提交基线 | 有 max−1→max 正控要求 | **基本覆盖**：需明确该正控与 E 的夹具构建关系、baseline V 包含该次 proof/evidence 及另一普通目标准备链 |
| F1 | 正控+负控+事件 | R2 §4.21.3 L9875–L9879；§4.21.5 L9923 | 父域完整 INSERT 链；快照 S；`SAVEPOINT f_check` 只做成功提前检查；`ROLLBACK TO`、`RELEASE`；建 `SAVEPOINT f_append`；正式 prepare 重复已声明目标；首错后接纳新 E、`ROLLBACK TO f_append`、`RELEASE`；顶层 COMMIT | 提前检查进门并完成一次；prepare 重复首错 `PZ002/plan_state`；COMMIT 再次进门并完成（累计两次进入/两次完成）；V 只见原链，无附加 plan | 有 F1 摘要 | **部分覆盖**：需补 S 与两次回退后的全值快照、门两次进入/两次完成事件、重复 prepare 早于 seal 检查/INSERT/门、V 无附加 plan |
| F2 | 镜像负控/事件 | R2 §4.21.3 L9880–L9881；§4.21.5 L9923 | 独立 gate-only 镜像构建（无正式计划 INSERT 守卫，保留数据约束）；父域合法完整链；`SAVEPOINT` 内提前检查成功；`ROLLBACK TO`、`RELEASE`；T-owned 构造器追加合法 ordinal=2 plan（不新增 proof/seal/consumption/finalization/目标行）；直接 COMMIT | 第二次进门；步骤 5 声明长度 1 与 plan 数 2 不一致，首错 `PZ004/set_mismatch`；步骤 6/7 零进入；ErrorResponse + 新 I；独立镜像 V 等基线 | 有 F2 摘要和“独立镜像 reader”要求，但构造不完整 | **需补 P1/P2**：需写死构造器 `b32_a5_probe.append_extra_plan() RETURNS void`、固定 16 列复制、rowId `v1:uuid:bbbb...`、重算 key/digest、ROW_COUNT=1、追加时零新门事件；九个镜像 reader 的 T-owned/ACL/typed snapshot；不得调用 A6 正式 reader |
| F-extra | 独立对照 | R2 §4.21.3 第 5 项 L9881；L9878 | 完整链并 `SET CONSTRAINTS ALL IMMEDIATE` 成功（父域已处理事件）；之后才建 `SAVEPOINT`；`ROLLBACK TO` 且无写入；COMMIT | 已处理事件不恢复；COMMIT 零次再入门；V 只见原链 | 有 F-extra 要求，并明确独立于 C2 | **基本覆盖**：需补保存点前后九表快照相等、COMMIT 周期零门事件证据；独立实例不得复用 C2 |
| 5B-M（补充） | 独立伴随负控 | R2 §4.21.3 L9838 首段；R2 §4.21.5 L9926；v0.20 §3 L169–L170；v0.20 §9.3 | 前置独立事务：真实 M 调 `b3_2_operation_fixture_seed()` 并真实 COMMIT，提交一条 READY_FOR_COMMIT/commitProofId NULL/initiatorLoginRole=M 的 operation 行，V 记录已提交基线；随后新事务（同 M 登录、新连接或独立事务）调 `b3_2_managec_proof_head_fixture(id)` 写 MANAGEMENT_C proof、`b3_2_operation_fixture_commit_probe(id)` 合法窄转换为 COMMITTED + commitProofId，真实 COMMIT | 门进入后步骤 1–2 通过；步骤 3 空 plan 首错 `PZ004/empty_plan`（早于 seal/步骤 5）；ErrorResponse + 新 I；不补 ROLLBACK；整体回滚；V 核 operation 行恢复为 READY_FOR_COMMIT/`commitProofId=NULL`/initiator=M（与提交基线全等），无 proof/plan/seal/consumption/finalization 残留；其余表等基线 | **送审方案未列入场景矩阵**（仅提出问题待裁定） | **必须新增 P1**：R2 明确要求“MANAGEMENT_C 的真实 M 提交拒绝及操作原值恢复单列”；seed 必须在失败事务之前**提交**（否则 V 看不到“原值恢复”）；须独立于 4th N1、5A 和 5D；需扩展正式构建包含 operations INSERT 守卫和 MANAGEMENT_C 子集入口与 ACL |

> 结论：送审方案覆盖了主要场景名称，但 **B/C1/C2/C4/C5/F1 的步骤与证据断言不完整，D/E/F2 的关键构造缺失，5B-M 完全缺项**。场景集合不满足“可直接交给 Codex 实施”的粒度。

---

## 2. A/B/C1–C5/D/E/F1/F2/F-extra 逐项正控、负控及预期首错

下表给出审核后的唯一预期；**正控必须真实 COMMIT，负控必须记录真实首错 SQLSTATE/固定标签与首个失败步骤，不得用本地化 message 拼装或事后改写。**

| 用例 | 正控/负控 | 必须发生的首错或成功结果 | 首个失败/成功步骤 | 顶层事务与 V | 强制中间态/附加断言 |
| --- | --- | --- | --- | --- | --- |
| A | 正控 | COMMIT 成功（无错误） | 提前 `SET CONSTRAINTS` 步骤 1–7 全部通过一次；COMMIT 成功 | COMMIT 标签 + 新 I；V 核预期增量 | 保存点前=回滚后；首次 execute 后与第二次 execute 后各 ordinal 恰一套 consumption/finalization；proof/plan/seal 保留；重执行后目标行最终像一致 |
| B | 负控 | COMMIT `PZ004/set_mismatch` | COMMIT 周期门步骤 6（缺证据） | ErrorResponse + 同周期新 I；不追加 ROLLBACK；V 等基线 | 保存点前=execute 成功后的 execute 状态≠回滚后；回滚后九表全等保存点前；提前检查零次 |
| C1 | 负控 | 提前检查 `PZ004/set_mismatch`；随后 COMMIT 再次 `PZ004/set_mismatch` | 提前检查门步骤 6（同域不等）；COMMIT 门步骤 6（缺证据） | 提前失败收新 E→ROLLBACK TO→新 T→读回；COMMIT 收 ErrorResponse+新 I；V 等基线 | 提前拒绝零成功事件、零步骤 7 最终像读取；两次门进入、零完成；回滚后九表恢复保存点前 |
| C2 | 正控 | 提前检查成功；COMMIT 成功 | 提前检查门步骤 1–7 一次；COMMIT 门步骤 1–7 第二次 | COMMIT 标签+新 I；V 预期增量 | 门两次进入/两次完成；回退后 proof/plan/seal/证据/目标逐值不变；`RELEASE` 后快照保持 |
| C3-rollback | 恢复对照 | 提前检查成功；顶层 COMMIT 成功且零门进入 | 提前检查门完成一次；ROLLBACK TO 清除全部子域写入；COMMIT 不发门 | COMMIT 标签+新 I；V 等基线 | proof、plan、seal、consumption、finalization、synthetic 差分全消失；保存点前后九表对照 |
| C3-release | 正控 | 提前检查成功；COMMIT 成功 | 提前检查门成功；RELEASE 不回滚；COMMIT 成功 | COMMIT 标签+新 I；V 预期增量 | 记录 COMMIT 周期实际门进入次数（不预先假定为 0 或 1）；与 C3-rollback 独立实例 |
| C4 | 负控 | COMMIT `PZ004/set_mismatch` | COMMIT 门步骤 6（proof 与 consumption/finalization xmin 不等） | ErrorResponse+新 I；V 等基线；不补 ROLLBACK | 父域 proof/plan/seal；子域仅 execute；RELEASE 后证据可见；保存点前后/RELEASE 后九表快照；步骤 7 零进入 |
| C5 | 测试变体负控 | 变体下提前检查成功；回退后 COMMIT `PZ004/set_mismatch` | 变体提前检查门成功一次；COMMIT 门再次进入、缺证据步骤 6 拒绝 | 提前成功；COMMIT ErrorResponse+新 I；V 等基线 | 只改步骤 6 同域谓词为通过；提交门再次进入的入口 NOTICE 存在；无成功完成 NOTICE；正式 SQL 不变 |
| D 正例 | 正控 | SET CONSTRAINTS 成功；COMMIT 成功 | 回滚后 SET 无门事件；COMMIT 无门事件 | COMMIT 标签+新 I；V 等基线 | 保存点前已分配顶层 xid8 并单列；SAVEPOINT 内创建 proof/plan/seal 的 deferred event；回滚后九表全等保存点前；SET/COMMIT 门进入零次 |
| D 不回滚对照 | 负控 | `SET CONSTRAINTS ALL IMMEDIATE` 报 `PZ004/set_mismatch` | 门步骤 6（proof/plan/seal 无 execute 证据） | 收新 E→主动 ROLLBACK→新 I；V 等基线 | 与 D 正例独立实例；同源 proof/plan/seal；实际进入门一次、完成零次 |
| E | 负控+部分执行 | 目标 ordinal 2 的 `UPDATE` 真实 `ROW_COUNT=0`；execute 报 `PZ003/consumption_mismatch` | execute 每条 DML 后的 ROW_COUNT 断言（ordinal 2 零行） | 收新 E→ROLLBACK TO→新 T 读回；顶层 ROLLBACK+新 I；V 等基线 | ordinal 1 完成 DML/BEFORE/AFTER/消费/最终证据；ordinal 2 行级 BEFORE/AFTER 零事件；回退后 ordinal 1 全部证据和目标行变化恢复；proof/plan/seal 保留 |
| E-positive | 正控 | COMMIT 成功 | 完整 ORDINARY UPDATE 链步骤 1–7 通过 | COMMIT 标签+新 I；V 读到 version=max 及 proof/证据基线 | 初始 `max−1` 行由离线构建夹具写入；真实 O 递增至 max |
| F1 | 正控+负控 | 提前检查成功；重复 prepare `PZ002/plan_state`；COMMIT 成功 | prepare 重复 `(tableId,rowId)` 先于数量上限、seal 检查、INSERT 和门；COMMIT 门第二次完成 | prepare 失败收新 E→ROLLBACK TO→RELEASE；COMMIT 标签+新 I；V 仅原链 | 提前门进入并完成一次；COMMIT 门再次进入并完成（两次进入/两次完成）；两次回退后快照均等于 S；无附加 plan |
| F2 | 镜像负控 | COMMIT `PZ004/set_mismatch` | 恢复的门第二次进入；步骤 5 声明长度 1 与 plan 数 2 不等 | ErrorResponse+新 I；独立镜像 V 回到基线 | 追加前门已进一次并成功；追加只新增一条 plan，无 proof/seal/consumption/finalization/目标行变化，无新门事件；步骤 6/7 零进入；镜像 reader 独立于 A6 正式 reader |
| F-extra | 独立对照 | SET CONSTRAINTS 成功；COMMIT 成功且零次再入门 | 提前门完成一次；ROLLBACK TO 无写入；COMMIT 零门 | COMMIT 标签+新 I；V 只见原链 | 先 SET 成功后才建保存点；回滚后九表全等保存点前；独立于 C2 |

---

## 3. MANAGEMENT_C 空 plan 真实 M 拒绝及 operation 原值恢复的归属裁定

### 3.1 四个重点核对问题

| 问题 | 裁定 | 依据 |
| --- | --- | --- |
| 1. 是否属于 5B 独立伴随验收场景？ | **是。** R2 §4.21.3 开头把它与 A–E 并列为“MANAGEMENT_C 的真实 M 提交拒绝及操作原值恢复单列”；v0.20 §3 给出完整独立事务路径。其核心是延迟提交门在 COMMIT 周期拒绝并让整个事务回滚、operation 回到原值，与 5B 的 deferred gate 生命周期直接同属一批。 | R2 §4.21.3 L9838；v0.20 §3 L164–L170；v0.20 §9.4 L435–L453 |
| 2. 前四批或 5A 是否已经实际覆盖？ | **没有。** 第四批报告的正控/N1–N3 全部是 ORDINARY（N1 为 ORDINARY 仅 proof-head → `PZ004/empty_plan`）；5A 报告只覆盖 ORDINARY UPDATE/DELETE 四条链及四个负控；B0、W、proof-head/helper 均未跑 MANAGEMENT_C 真实窄转换。v0.20 §9.1 中 A3 fixture-paths 仍标“未执行”，其 §9.3 只是设计预期；前一轮第五批审核 §5.4 把空 plan 归为“既有路径（第四批/前批）”并不等于已有真实 M 的实测报告。 | 第四批报告 L16–L22、L56–L57；5A 报告 L11–L27；v0.20 §9.1（A3 行“未执行”）、§9.3 |
| 3. 应否新增独立 5B-M？ | **必须新增独立场景 `5B-M`**，使用完整正式同源构建、真实 M 登录及正式 MANAGEMENT_C 夹具入口，独立一次性实例/随机 schema；不得并入 5A、B/C、D 或 5D；不得用 gate-only 探针替代正式入口路径。 | 同上；R2 §4.21.3 首段“单列” |
| 4. 与 5D 的 MANAGEMENT_C 非空 plan 拒绝如何区分？ | **两条不同分支，不可互相替代：** 5B-M 是 **formal 正式构建 + 真实 M + 空 plan + 步骤 3 `PZ004/empty_plan` + 操作原值恢复**；5D 是 **独立 gate-only 探针 schema + 真实 M + 非空 plan + 步骤 3 通过后步骤 4 `PZ004/management_c_not_enabled`**，且 5D 不验证 formal W proof 写入身份（构造器实际 T、writerRole 固定 W）。5B-M 不开放 MANAGEMENT_C 非空成功路径；5D 不替代空 plan 拒绝和 operation 回滚恢复。 | R2 §4.14.1 L5643–L5644；R2 §4.20.6.1 L9646–L9706；v0.20 §3 L154–L159 |

### 3.2 5B-M 建议实施规格（可直接交给 Codex）

1. **构建**：独立 PG16.15 一次性库和随机 schema，构建完整正式同源对象（至少包含 operations 表及 `b32_operation_insert_guard()` 绑定、proof/plan/seal/consumption/finalization 表与全部正式守卫、延迟提交门、helper、`b3_2_operation_fixture_seed()`、`b3_2_managec_proof_head_fixture(uuid)`、`b3_2_operation_fixture_commit_probe(uuid)`，以及正式 ORDINARY 4 入口供基线）。按 R2 §4.20.3/§4.20.5 的映射规则，operations INSERT 守卫内的 `TG_TABLE_SCHEMA IS DISTINCT FROM 'public'` 字面量需按该例随机 schema 精确替换并在 manifest 记录唯一 token 与出现次数（R2 L9553）；其余 `'public'` 字面量保持原样。不得为此修改正式 SQL。
2. **角色与 ACL**：真实 M 登录（`b3_2_stage2_fixture`）；seed 为 T-owned/W? 按 v0.20 §1.2：`b3_2_operation_fixture_seed()` owner `b3_2_table_owner`、唯一 grantee M；`b3_2_managec_proof_head_fixture(uuid)` 与 `b3_2_operation_fixture_commit_probe(uuid)` owner `b3_2_writer`、唯一 grantee M；M 仅有该 schema USAGE 和所需三个签名的 EXECUTE；T/W/L 的权限闭集按目录断言记录，不给 M 直接表 DML/SELECT。
3. **步骤（两段事务；seed 必须先提交）**：
   - **准备事务（独立提交）**：真实 M 登录 BEGIN → 调 `b3_2_operation_fixture_seed()` 得 `operationId`（READY_FOR_COMMIT、commitProofId NULL、initiatorLoginRole=M）→ 真实 `COMMIT`；V 随后读取已提交基线（operation 表一条目标 READY/NULL 行，proof/plan/seal/consumption/finalization 均为零，其余表基线与本场景初始基线一致）。
   - **被测事务（新连接或新事务）**：真实 M 登录 BEGIN（记录 PID、顶层 xid8、`transaction_timestamp`、隔离级别）→ 调 `b3_2_managec_proof_head_fixture(operationId)` 得 `proofId`（phase=MANAGEMENT_C、operationId=operationId、fixtureTargets NULL、13 列由守卫生成）→ 调 `b3_2_operation_fixture_commit_probe(operationId)` 得合法窄转换（status=COMMITTED、commitProofId=proofId，RETURNING 一行）并记录其固定验证 NOTICE → 真实 `COMMIT`。**不得把 seed 与失败事务放在同一未提交事务中**，否则整体回滚后 operation 行直接消失，无法由独立 V 验证“恢复 READY/NULL”。
4. **预期**：延迟门进入；步骤 1 身份/头绑定通过；步骤 2 MANAGEMENT_C operation 来源绑定通过；步骤 3 `COUNT(plan)=0` 立即拒绝 `PZ004/empty_plan`（先于步骤 4/5，零 seal 读取）；服务端 ErrorResponse + 同周期新 I；不补发 ROLLBACK、不重连；整个被测事务由服务器回滚。
5. **独立 V 终态**：在顶层终止确认后开新只读事务核：目标 operation 行与已提交基线全等（仍为 `status=READY_FOR_COMMIT`、`commitProofId IS NULL`、`initiatorLoginRole=真实 M` 及其他列不变）；proof、plan、seal、consumption、finalization 均为 0（相对基线无新增）；两张 synthetic 表、registry、gate 行与基线全等。V 只在顶层终止确认后读取，不参与中间态。
6. **事件**：原连接按命令周期记录门入口 NOTICE 与 commit_probe 的固定验证 NOTICE；门入口一次、无成功完成事件；拒绝 SQLSTATE/标签与周期一致；无插桩对照与插桩构建结果一致。

---

## 4. A6 九表同连接 reader 实现审核

依据：R2 §4.21.1 L9779–L9813、§4.21.2 L9815–L9835。**V 只能读顶层前已提交基线和顶层终止后的最终状态；SAVEPOINT 前后中间态只能由 O/M 原物理连接、原 parent transaction 调用 reader 读取。**

### 4.1 九个 reader 的冻结清单

| 表（reader 模板） | 建议/规范函数名（随机 probe schema 内） | 返回类型 | 固定 ORDER BY | 审核要点 |
| --- | --- | --- | --- | --- |
| `egress_management_operations` | `read_egress_management_operations()` | `SETOF public.egress_management_operations` | `"id"` | 全列，含 status/commitProofId/initiatorLoginRole |
| `egress_private_transaction_proofs` | `read_egress_private_transaction_proofs()` | `SETOF public.egress_private_transaction_proofs` | `"id"` | 全 13 列 |
| `egress_private_write_set_items` | `read_egress_private_write_set_items()` | `SETOF public.egress_private_write_set_items` | `"proofId","ordinal"` | 全列，保留复合主键 |
| `egress_private_write_set_seals` | `read_egress_private_write_set_seals()` | `SETOF public.egress_private_write_set_seals` | `"proofId"` | 全列 |
| `egress_private_write_consumptions` | `read_egress_private_write_consumptions()` | `SETOF public.egress_private_write_consumptions` | `"proofId","ordinal"` | 全列，保留复合主键 |
| `egress_private_write_finalizations` | `read_egress_private_write_finalizations()` | `SETOF public.egress_private_write_finalizations` | `"proofId","ordinal"` | 全列，保留复合主键 |
| `b32_synthetic_protected_rows` | `read_b32_synthetic_protected_rows()` | `SETOF public.b32_synthetic_protected_rows` | `"id"` | 保留 payload JSONB/version/行存在性 |
| `b32_synthetic_protected_rows_alt` | `read_b32_synthetic_protected_rows_alt()` | `SETOF public.b32_synthetic_protected_rows_alt` | `"id"` | 同上 |
| `b3_2_version_registry` | `read_b3_2_version_registry()` | `SETOF public.b3_2_version_registry` | `"kind","version"` | 六类固定版本全集合，任何失败不得改 registry |

### 4.2 送审方案已覆盖与必须补齐项

**已覆盖：** 九个 T-owned 只读 SECURITY DEFINER reader 放在随机 probe schema；无参、`SETOF` 对应真实关系类型；固定 `search_path=pg_catalog, pg_temp`；固定 ORDER BY；无 LIMIT/业务键过滤；不写入、不建 SAVEPOINT、不切换角色、不提交/回滚；只向本例真实 O/M 授予 schema USAGE 和 reader EXECUTE；不修改正式 ACL；中间态只用原连接 reader，不用 V。

**必须补齐（P1-4）：**

1. **函数名与模板**：R2 示例使用 `read_<table>()`（如 `read_egress_private_transaction_proofs()`），送审清单只列了表名后缀。必须按 §4.21.1 模板冻结九个完整限定签名，避免实现时命名漂移。函数属性固定 `LANGUAGE sql VOLATILE PARALLEL UNSAFE SECURITY DEFINER SET search_path = pg_catalog, pg_temp`，返回 `SETOF public.<table>`，函数 schema 与复合类型所属 `public` 独立。
2. **ACL**：由真实 L 先核正式目标目录，再在一次性库建 T-owned probe schema；由 T 创建 reader；**先撤销 PUBLIC 与 owner 自身普通 EXECUTE**，只给本例真实 O 或 M 授予该 schema USAGE 与所需固定签名 EXECUTE；运行后由原 grantor 在保留 USAGE 时先撤 EXECUTE 并复测 SQLSTATE/42501，再撤 USAGE，删除 probe schema 并核无残留。不得把正式 ACL 改宽或留存授权。
3. **目录断言**：每个 reader 的 `prorettype` 必须等于目标 `pg_class.reltype`、`proretset=true`；FROM 关系 OID 与冻结解析及固定入口修改的 OID 唯一对上；记录 schema/relation/row type OID、attnum、列名、类型 OID、`format_type`、NOT NULL、typmod、collation、键列序及函数 ACL。
4. **无损类型化快照**：不能只做“计数/版本/摘要”或单纯哈希比较。必须按 R2 §4.21.2 实现：
   - 每字段编码 `(type_tag, null_tag, length, bytes)`，行再长度分帧，按完整行多重集双向对账（允许 `EXCEPT ALL` 辅助，但不得排序/哈希消去重数）；哈希只作归档摘要；
   - 明确区分 SQL NULL 与 JSONB 字面量 `null`；`jsonb` 保留原始无损文本并另做任意精度 JSONB 语义比较（保留嵌套、数组顺序、对象键语义与大于 2^53 数值）；
   - `bigint`/`xid8` 保留符号与十进制全精度，解析用 BigInt；`timestamptz` 用固定 UTC 输出并按整数微秒或规范 UTC 微秒字符串比较，禁止毫秒截断；`bytea` 校验 hex 后按原始 Buffer 字节比较；UUID/boolean/enum 按冻结类型严格解码；禁止 JS 默认 `Number`/`Date`/`JSON.parse` 参与全值比较；
   - 用自定义 text OID 或等价无损读取方式，核定 DataRow 的 SQL NULL 标记；不得把驱动默认解析结果直接当快照值。
5. **同连接可见性正控**：首次真实写入 proof 后，原连接 reader 必须看到该未提交 proof，而 V 的已提交基线看不到（R2 L9813）；每个快照边界在同一连接核 `session_user/current_user`（外层仍为真实 O/M）、backend PID、已分配顶层 xid8、`transaction_timestamp`、隔离级别和相邻协议周期。运行前后与每个 reader 调用边界记录这些值及真实连接代次。
6. **调用方式**：九个 reader 必须在同一 parent transaction 的原连接上调用；不得另开连接、不得在 aborted/`E` 状态读取、不得由 V 代替。所有读取均作为独立命令周期记录 RFQ/状态；`LIMIT`、业务键过滤和隐式排序截断均禁止。
7. **中间态完整性**：每个 SAVEPOINT 边界都取九表完整快照；快照包括所有 user 列及行重数，不按目标键过滤。空表/基线、增量、回滚后全等都要比较；不能只比较 `counts` 或只看目标行。

---

## 5. deferred event 插桩与无插桩对照矩阵

依据：R2 §4.20.5 L9612–L9642、§4.21.3 L9838、§4.21.5 L9914–L9931。

### 5.1 插桩硬约束

- 只允许在测试构建的 `b32_proof_commit_gate()` 内加入固定枚举 NOTICE：**BEGIN 后首条判断前**（门实际进入事件）和**最终成功 `RETURN NULL` 前**（七步完成事件）。不得改变判断顺序、读取、绑定、返回值或 SQLSTATE。
- NOTICE 载荷必须仅含固定枚举与 R2 规定的字段：当前 proof 目标 `TG_RELID`/绑定、W 与 O/M 匹配的布尔值；不含原始行值、业务载荷、ID 原文、错误文本或可伪造自由文本。驱动在**原连接**接收端按命令周期/命令号留存事件，禁止用无关连接或事后推断关联。
- 未插桩原件与固定事件版分别构建、分别运行相同正负对照；两者 SQL 除固定 NOTICE 语句外应逐字节一致（按规范化源差核对），并保存两端 SHA-256、唯一变化位置、OID、角色/ACL、清理和销毁记录。
- **不得以“没收到 NOTICE”直接推断事件已删除/未执行**，也不得宣称读取了 PostgreSQL 内部事件标志；外部只能据门实际进入事件、同周期拒绝/成功、协议周期和数据状态推断 pending/done。
- E 需额外的固定事件：在 `b3_2_ordinary_execute_fixture()` 每条 DML 后、ROW_COUNT 断言前，以及正常成功计数后插入固定枚举 NOTICE；并在 ordinal 1/2 真实行级 BEFORE/AFTER 守卫入点记录固定枚举事件（仅 ordinal/结果枚举，无原始值）。必须保存 execute/守卫函数与本稿源码的唯一取证差及对照。

### 5.2 场景事件矩阵（固定事件版必须逐项断言）

| 场景 | 无插桩版应得 | 固定事件版门事件 | 其他强制事件 | 预期首错/结果 | 对照要求 |
| --- | --- | --- | --- | --- | --- |
| A | 与事件版同结果 | 提前 SET：进入 1、完成 1；COMMIT：0 进入（事件已消费；若实测多出必须记录异常并回设计） | execute 成功；两次 execute 快照 | COMMIT 成功 | 原件/事件版独立构建，SQL 仅差固定 NOTICE |
| B | 同 | COMMIT：进入 1、完成 0 | 提前检查零次 | `PZ004/set_mismatch` 步骤 6 | 同上 |
| C1 | 同 | 提前 SET：进入 1、完成 0；COMMIT：进入 1、完成 0 | 提前拒绝零步骤 7 读取；ROLLBACK TO 新 T | 两次均步骤 6 `PZ004/set_mismatch` | 同上 |
| C2 | 同 | 提前 SET：进入 1、完成 1；COMMIT：进入 1、完成 1 | 回退后快照全等 | COMMIT 成功（两次进门/两次完成） | 同上 |
| C3-rollback | 同 | 提前 SET：进入 1、完成 1；ROLLBACK TO 后 COMMIT：0 进入 | 子域全部写入撤销 | COMMIT 成功 | 与 C3-release 独立构建 |
| C3-release | 同 | 提前 SET：进入 1、完成 1；COMMIT 实际进入次数须按 PG16.15 记录（不预判 0/1） | 全部证据同域且可见 | COMMIT 成功 | 独立构建 |
| C4 | 同 | COMMIT：进入 1、完成 0 | 无提前检查 | 步骤 6 `PZ004/set_mismatch` | 同上 |
| C5（变体） | 同 | 提前 SET：进入 1、完成 1（变体固定谓词）；COMMIT：进入 1、完成 0 | 提前成功；回退后事件恢复 | COMMIT 步骤 6 `PZ004/set_mismatch`（缺证据） | 变体原件/事件版各一；正式 SQL 不改 |
| D 正例 | 同 | 回滚后 SET：进入 0、完成 0；COMMIT：进入 0、完成 0 | 保存点前顶层 xid8 已分配；创建后快照/回滚后快照 | COMMIT 成功 | 独立不回滚对照必须显示门进入 1/完成 0 并拒绝 |
| D 不回滚对照 | 同 | SET：进入 1、完成 0 | 收新 E 后主动 ROLLBACK 到新 I | 步骤 6 `PZ004/set_mismatch` | 独立实例 |
| E | 同 | 门：0 进入（未触发，失败后回滚） | execute 每条 DML 后/ROW_COUNT 前事件；成功计数后事件；ordinal 1 BEFORE/AFTER 事件为 1 套；ordinal 2 BEFORE/AFTER 0 个；ordinal 2 DML 后 rowcount=0 事件；无 ordinal 2 成功计数事件 | execute 首错 `PZ003/consumption_mismatch` | 主/副表边界各自独立构建；夹具变体与事件变体分层 |
| F1 | 同 | 提前 SET：进入 1、完成 1；重复 prepare：门 0；COMMIT：进入 1、完成 1 | prepare 首错 `PZ002/plan_state`，零新 plan | COMMIT 成功；V 仅原链 | 独立 F1 实例 |
| F2（镜像） | 同 | 提前 SET：进入 1、完成 1；追加 plan：门 0；COMMIT：进入 1、完成 0 | 追加事件 ROW_COUNT=1、无新 proof/seal/consumption/finalization/目标行；仅一条 plan 增量 | 步骤 5 `PZ004/set_mismatch`；零步骤 6/7 | 镜像 reader/构造器独立于 A6 正式 reader |
| F-extra | 同 | 提前 SET：进入 1、完成 1；保存点回退无写入；COMMIT：进入 0、完成 0 | 保存点前后快照相等 | COMMIT 成功；V 只见原链 | 独立于 C2 |
| 5B-M | 同 | COMMIT：进入 1、完成 0 | 前置提交事务的 READY seed 已提交；被测事务中 commit_probe 一行更新验证 NOTICE；步骤 3 拒绝后无步骤 4/5 | 步骤 3 `PZ004/empty_plan`；V 操作行与提交基线全等（READY/NULL） | 真实 M 正式构建；独立插桩/原件 |

---

## 6. C5、F2、E 各测试变体的最小差异及风险

依据：R2 §4.21.3 L9871、L9880–L9887；§4.20.6.1 L9646–L9722；v0.20 §9.5。

| 变体 | 唯一允许的最小差异 | 必须冻结的 manifest | 主要风险 / 审核要求 |
| --- | --- | --- | --- |
| **C5** | 仅在测试构建的 `b32_proof_commit_gate_probe()` 中把第 6 步“proof/consumption/finalization 三 xmin 同域”谓词固定为通过（单个条件/单点修改，保留步骤 6 的键集合、版本、顺序和字段比较及 helper 调用路径，不删除分支、不改变其他步骤）。正式 SQL、R2、v0.20、精确 SQL 附录、Migration 不动。 | 原件/变体完整源码 SHA-256；规范化源差；唯一变化行/函数名/OID；触发器绑定；角色/ACL；无插桩与固定事件版各自结果；清理、撤权、销毁记录。 | **风险**：改动范围过大可能把步骤 6 键集合校验也绕过，C5 会变成“错误地通过”或错误分支漂移；必须确认提前检查确实完成步骤 1–7 并成功、COMMIT 确实因**缺证据**在步骤 6 拒绝，而不是因变体误改其他条件。建议原件/变体均跑事件版与无插桩对照。 |
| **F2** | 独立 gate-only 镜像构建：复制九表与约束、真实 proof 延迟门、T-owned helper，省略计划 INSERT 业务守卫但保留全部数据约束；T-owned 固定构造器在父域生成完整合法链；额外 T-owned 无参构造器 `append_extra_plan() RETURNS void`（固定 `pg_catalog, pg_temp`）按当前 backend/xid 取唯一头，按显式 16 列复制合法 plan，ordinal=2、rowId=`v1:uuid:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb`，按新键重算 newKey/newDigest/投影；仅临时给真实 O 该构造器 EXECUTE，绑定后撤权；独立九个镜像 reader 只读 probe 表，不调用正式 A6 reader。 | 与正式构建的差异清单（关系/约束/索引/函数/OID、省略的 plan INSERT 业务守卫、ACL/grantor）；镜像 reader 九函数签名/ORDER BY/ACL；构造器源码 SHA、参数签名、固定 16 列、唯一头筛选、ROW_COUNT=1；追加前后九表快照；事件版/无插桩版；清理销毁记录。 | **风险**：直接复用 A6 正式 reader 或正式表会违反“独立镜像”；构造器成为过宽的任意写入口或接受参数/动态 SQL；省略守卫的范围必须准确（只省略 plan INSERT 业务守卫，不能放宽 PK/FK/CHECK/NOT NULL）；追加 plan 不得触发新门事件；镜像表的 schema 名映射/ACL 必须逐项登记。 |
| **E** | **夹具变体**（与正式 SQL 函数无关）：仅在真实表已创建、synthetic 行守卫尚未绑定的构建位置追加一条固定 `INSERT`，行值 `version=9223372036854775806::int8`、合法 object payload，提交后安装完整正式同源守卫并核目录/ACL；随后真实 O 用正式 ORDINARY UPDATE 链递增到 max 并真实 COMMIT。**事件变体**：仅在 `b3_2_ordinary_execute_fixture()` 的每条 DML 后/ROW_COUNT 断言前及正常成功计数后、以及指定业务守卫实际入点加入固定枚举 NOTICE；与夹具构建分层记录，不与正式函数混改。 | 夹具变体：精确插点/构建 SQL 差/唯一一行差异/派生账本/目录与 ACL/源任务 SHA；事件变体：原件与变体逐函数 SHA、规范化源差、唯一插入位置、事件枚举、OID/ACL、预期/实际事件序列、清理销毁；主表与副表边界各自独立构建。 | **风险**：当前方案未定义 ordinal 1 的合法目标（建议明确为同一表内一个规范 rowId 较小的普通目标：INSERT 新行或已提交 UPDATE 旧行，二选一并写死）；两条目标必须按 proof-head 规范化顺序排成 ordinal 1 在前、边界 UPDATE 为 ordinal 2，否则 execute 可能先在 ordinal 1 失败或把 max 行排到前；若将夹具 INSERT 与 NOTICE 混在同一个“唯一变化”变体里，无法证明单变量归因；构建事务若把 INSERT 放在触发绑定后则不满足构造要求。 |

**E 夹具补充要求：** 无论 ordinal 1 选 INSERT 新行还是 UPDATE 已有普通旧行，V 的 E 基线都必须包含该普通目标准备链（若为 INSERT 则其初始不存在；若为 UPDATE 则已提交旧行及其前置 proof/证据），并包含边界行 `max−1→max` 的已提交 proof/证据；E 的九表快照保存点前基线必须包含这些既有已提交行，回滚后只恢复 E 自身的 partial execute 增量，不得把前置 proof/证据误当残留。声明两条目标需在父域创建 proof/plan/seal，`fixtureTargets` 长度 2、plan 数 2，且 prepare 顺序与规范化排序一致。

---

## 7. PostgreSQL 16.15 事务协议证据要求

依据：R2 §4.21.4 L9895–L9912、§4.21.5 L9914–L9931；v0.20 §12.2–§12.3。**5B 不实施 5C 完整 COMMIT 协议适配器，也不得扩展到 A01–A13；但 5B 的每个场景仍须取得真实 RFQ 周期和事务状态证据，不能用 Promise/getter 轮询冒充。**

### 7.1 必须满足的证据项

1. **环境锁定**：PostgreSQL 16.15（固定镜像摘要、`server_version/16.15`、`server_version_num/160015`、UTF8、固定 locale）；Node/pg 驱动版本锁 `pg 8.23.1`、`pg-protocol 1.16.1`；保存脚本 SHA-256、schema/type manifest、连接代次和身份。
2. **逐命令派发**：每条 `SAVEPOINT`、`ROLLBACK TO SAVEPOINT`、`RELEASE SAVEPOINT`、`SET CONSTRAINTS ALL IMMEDIATE`、DML、`COMMIT`、`ROLLBACK` 以及每个 snapshot reader 调用都单独派发；**禁止批量预排多条 SQL、禁止流水线预压、禁止并发未完成命令**。每条命令记录：命令序号/模板摘要、真实连接代次、backend PID、顶层 xid8、隔离级别、`transaction_timestamp`、实际接收的完整应答标签（CommandComplete/ErrorResponse）、同周期新 `ReadyForQuery` 状态（`I`/`T`/`E`）。
3. **不能依赖查询 Promise**：`await client.query()` 的 Promise 兑现或 `getTransactionStatus()` 轮询本身不能证明新 RFQ 已到达和周期完成；必须在原物理连接上以最小协议观察器捕获实际 RFQ、ErrorResponse、成功/冲突标签和队列/在途状态（可以只实现 5B 所需最小子集，但需在方案中写死 hook 点与失败分类，见 P1-2）。
4. **保存点失败序列**：命令失败后必须先接纳新 `ReadyForQuery=E`，才能发许可的 `ROLLBACK TO SAVEPOINT`；`ROLLBACK TO` 后必须取得同周期新 `T`，之后才能调用 reader 或继续 DML；**不得在 aborted 状态读取数据库**。`SET CONSTRAINTS` 失败、DML 失败、prepare 失败分别记录其命令周期与新状态。
5. **顶层 COMMIT 已发送后明确拒绝**（B/C1/C4/C5/F2/D 对照等）：保存原始首错；验证对应服务端 ErrorResponse、无 `CommandComplete=COMMIT` 冲突、同周期新 `I`、驱动 getter/队列一致且均在期限前接纳；**不补发 ROLLBACK、不重连**；事务已由服务器整体回滚，随后才可新开 V 只读事务。
6. **未知结果**：分类为 `result_unknown`（缺帧、不可关联、错序、重复/冲突标签、无新 `I`/超时/断线等）；**零追加 SQL、零重试、零重连、零 V 后验、按归属立即销毁**；任何未知都不得记为已回滚，迟到事件不得改写终态。5B 最小观察器必须计数 query 调用/入队/发送或至少保存实际命令派发与连接代次，证明后续为零。
7. **V 的时点**：V 只在顶层事务开始前读取已提交基线并结束只读事务；最终读取只在 O/M 顶层终止（成功 COMMIT 或明确拒绝/主动 ROLLBACK 得到对应新 `I`）且协议确认后新开 `READ COMMITTED READ ONLY` 事务；不能在 SAVEPOINT 中间态用 V 代替原连接 reader；未知结果不采 V。
8. **事件关联**：原连接按命令周期留存 gate 进入/完成 NOTICE 与同周期 ErrorResponse/SQLSTATE；记录 backend PID、顶层 xid8、SAVEPOINT 名称、命令号、连接代次、新 RFQ；关联不上或缺无插桩对照即缺证。**结论不得声称直接读取 PostgreSQL 内部事件标志**，只能根据外部事件/协议/数据推断 pending/done。
9. **关闭与销毁**：记录正常关闭证据（主动 `end()`、同 socket 无传输错误完整 `close`、`end()` 完成）或强断/归属销毁记录；不得输出凭据、连接串、原始认证帧、业务载荷或原始错误文本；测试结束撤销临时权限、删除 probe 对象/schema、销毁容器并按随机标签核空。

### 7.2 方案缺口（P1-2）

送审方案列出了原则（单条派发、新 E/T、COMMIT 拒绝保存首错、未知零动作），但没有定义**最小协议观察器的具体实现位置、如何从 pg 8.23.1 捕获每命令真实 RFQ、如何计时/判超时、如何记录发送前后队列与连接代次、如何定义未知并阻止后续 SQL/V**。若沿用 5A/第四批的 `await c.query` + `getTransactionStatus()` 模式，满足不了“真实 RFQ 周期和事务状态”的证据要求；必须把最小协议观察设计补入实施基线，并保证不演变成 5C 的完整适配器范围。

---

## 8. 场景之间的依赖和隔离关系

| 关系 | 要求 |
| --- | --- |
| 5A → 5B | 5B 以 5A 已通过的真实 ORDINARY INSERT/UPDATE 链、固定导入和 ACL/目录基线为前置；不得把 5A 成果重算为 5B 成果 |
| 共享构建源码 | 复用 `ordinary-chain-source.mjs`、`proof-probe-source.mjs`、`bootstrap-docker.mjs`、`test-ordinary-chain.mjs` 时，**不得改变现有默认/5A 输出**；如修改共享模块，必须评估并执行第四批 `check:b32-ordinary-chain-docker` 与 5A `check:b32-ordinary-update-delete-docker` 回归，或证明生成 SQL 与既有输出逐字节一致 |
| A–E、F1/F2、F-extra、5B-M 相互 | **每个场景独立 fixture、独立实例（或可证明隔离上下文）、独立随机 schema**；不得合并为一个 SAVEPOINT 脚本；不得拿一个场景结果替代另一个 |
| 正控/负控插桩对照 | 每个场景的无插桩原件与固定事件版成对独立构建；E 还需夹具变体与事件变体分层；F2 镜像构建/镜像 reader 独立于 A6 正式构建 |
| D 正例 vs D 不回滚对照 | 两个独立实例；不得共用保存点结果；正例验证事件清除，对照验证同源门实际进入并拒绝 |
| C3-rollback vs C3-release | 两个独立实例/分支；rollback 核全消失与零顶层门，release 核提交成功与 V 增量 |
| F-extra vs C2 | F-extra 必须独立，不得拿 C2 结果替代；F-extra 的保存点建立在已成功提前处理之后，C2 的保存点包住提前检查 |
| F2 vs A6 reader | F2 只能用独立镜像 reader；禁止调用正式 public 表 A6 reader；F2 的构造器、镜像表、reader、授权和清理独立登记 |
| 5B-M vs 5D | 5B-M 使用完整正式构建与真实 M 正式入口，验证空 plan 步骤 3 `empty_plan` 与 operation 恢复；5D 使用 gate-only 探针，验证非空 plan 步骤 4 `management_c_not_enabled`；二者独立且不得互相替代或互相放宽 |
| 中间态 vs V | 中间态只允许 O/M 原连接 reader；V 只能用于顶层前基线和顶层终止后最终态；两者连接独立、不得交叉 |
| 正式资产 vs 测试变体 | 正式 SQL、R2、v0.20、精确 SQL 附录、Migration 保持零改动；所有变体只存在于离线测试构建和临时 schema，测试后销毁，不得进入正式 SQL/Migration/生产资产 |

---

## 9. 资源与 CI 运行成本评估

按 R2 §4.21.3/§4.21.5 逐例独立实施，5B 至少需要以下实例（每个场景通常还需无插桩/事件两版）：

| 类别 | 独立场景/分支 | 构建数（最小估计） |
| --- | --- | --- |
| A、B | 2 | 2×2 = 4 |
| C1、C2、C3-rollback、C3-release、C4、C5 | 6 | 6×2 = 12 |
| D 正例 + D 不回滚对照 | 2 | 2×2 = 4 |
| E 主表边界、副表边界（各含夹具/事件分层） | 2 | 2×2 = 4 |
| F1、F2、F-extra | 3 | 3×2 = 6 |
| 5B-M | 1 | 2 |
| **合计** | **16 个场景/分支** | **约 32 个实例**（未计可能的参照/目录实例） |

成本判断：

- 5A 实测 16 个场景 + 1 个参照实例共耗时 **201.16 秒**（约 12 秒/实例，含每例完整 B0 置备与容器启动）；5B 含更多 SAVEPOINT、九表多边界快照、事件与变体构建，估计每例 **15–25 秒**，串行总耗时约 **8–13 分钟**（实际以首轮实测为准）。叠加现有 N5 步骤（5A 约 201 秒，第四批约 89 秒，其余 foundation/B0/W/proof-head 等若干分钟），N5 Job 总时长会显著增加，需关注 GitHub Actions 运行时间与失败等待成本。
- 每例通过 `bootstrap-docker.mjs` 启动独立容器可保持隔离证据清晰，但容器启动与 B0 检查占固定开销；若为省时复用容器，必须仍满足“独立一次性库/可证明隔离上下文”，且不得破坏各场景独立 fixture、独立 PID/xid/ACL 与销毁证据。不要通过合并场景、删除无插桩对照或跳过某表快照来压缩成本。
- 建议：第一阶段可在 N5 中新增一个 `check:b32-savepoint-docker` 串行步骤（与已有步骤一致）；若首轮实测超过约 10–12 分钟，可拆成两个独立命令/步骤（例如核心生命周期与变体/边界）以缩短失败反馈并隔离故障，但两个步骤都必须由 `test-b3-2-migration-isolation.mjs` 精确登记、顺序固定在 N5，且仍不得进入共享 `test:all`。
- CI 接线必须同步修改：`package.json` 新增脚本及 `test-b3-2-migration-isolation.mjs` 的 `isolatedFiles` 白名单、package script 精确断言、workflow N5 步骤 `deepEqual` 列表和结构变体拒绝断言；所有新增 `scripts/b3-2-isolated/*` 与 `scripts/test-b32-*.mjs` 必须在 `isolatedFiles` 中且不得被桌面生产脚本包含。新增共享 helper 的修改须带回第四批/5A 回归。

---

## 10. 不允许实施或需要暂停的事项

1. 禁止修改正式 SQL、R2、v0.20、精确 SQL 附录、Migration（含 Prisma migration）或任何正式 Schema/权限/角色/触发器。
2. 禁止在 5B 中实施 5C 完整 COMMIT 协议适配器、迁移 Runner、Docker Engine、观察槽或 A01–A13；只允许 5B 所需最小协议观察。
3. 禁止实施 5D 的 MANAGEMENT_C 非空 plan 防御分支、禁止开放 MANAGEMENT_C 非空成功提交、禁止新增管理入口、禁止改变提交门步骤顺序（步骤 3 空 plan 必须先于步骤 4/5）。
4. 禁止实施 5E ABANDONED 正式生命周期；不得以 5B 名义新增 ABANDONED 入口、状态边或权限。
5. 禁止连接生产数据库、业务数据库或网关；只允许一次性隔离 PG16.15 容器/库和测试专用本地连接。
6. 禁止把 PostgreSQL 实测塞入共享 `test:all`；禁止修改全仓历史隐私门禁或 allowlist 来规避既有失败。
7. 禁止通过静态分析宣称 D/E/F/5B-M 通过；必须以真实 PG16.15 实测、原连接中间态、真实事件/协议证据和独立 V 为准。
8. 禁止用 V 代替 SAVEPOINT 中间态、禁止在 aborted 状态读取数据库、禁止以 `await query` Promise/旧 `getTransactionStatus()` 代替真实 RFQ 周期证据、禁止未知结果后补 SQL/重试/重连/V 后验。
9. 禁止为构造负例破坏正式表 PK/PK/FK/ACL、禁用正式函数/触发器或以直接 seed 冒充真实入口；E 的夹具行是唯一允许的离线构建数据差异，必须严格分层和登记。
10. 禁止把测试变体（C5 谓词通过版、F2 镜像构造器/reader、E 夹具与事件版）带入正式 SQL、Migration 或生产运行资产；禁止变体共用正式对象。
11. 出现以下任一情况必须停止并回到设计，不得修改正式 SQL 迁就结果：C5/F2 回退后门未重入或事件未恢复；D 回滚后 SET CONSTRAINTS 仍进入门；F1/F2 门事件数/首错与 R2 预期不符；B/C1/C4 的 COMMIT 拒绝分支或 SQLSTATE 不符；5B-M 未在步骤 3 报 `empty_plan` 或操作原值未恢复；A6 同连接 reader 无法看到自身未提交写入或快照类型/重数失真；协议结果未知且无法确认终止。

---

## 11. P0/P1/P2/P3 分级与依据

| 编号 | 等级 | 位置/问题 | 风险/影响 | 必须处置 |
| --- | --- | --- | --- | --- |
| **P1-1** | **P1** | 送审场景矩阵缺少 `MANAGEMENT_C` 空 plan 的真实 M 提交拒绝及 operation 原值恢复；未列入 5B-M | R2 §4.21.3 首段明确要求单列；前四批及 5A 均无该真实 PG16.15 实测；若按现方案实施则 5B 验收不完整，且易被 5D/4th N1 误替代 | 新增独立 `5B-M`，用完整正式同源构建、真实 M、T/W 正式入口、seed 在独立前置事务先真实 COMMIT、被测事务 COMMIT 步骤 3 `PZ004/empty_plan`、整体回滚与 V 原值恢复；与 5D、4th N1 明确区分（见 §3） |
| **P1-2** | **P1** | 事务协议只列原则，未定义最小协议观察器如何捕获每命令真实 RFQ/I-T-E、ErrorResponse/同周期新 I、队列/发送计数与未知分类 | 5A 的 `await query`+`getTransactionStatus()` 不足以证明 RFQ 周期；没有观察器就满足不了验收第 7 项，且可能在 COMMIT 拒绝/未知时错误补 SQL 或做 V 后验 | 在实施基线写死最小观察器：hook 点、每命令周期记录、超时/未知分类、发送许可与零追加/零重试/零重连/零 V 强制逻辑；不扩大为 5C 完整适配器 |
| **P1-3** | **P1** | E 场景构造不完整：未定义 ordinal 1 的目标/动作、两条目标的规范化排序、主副表独立构建的普通目标准备与 V 基线组成；夹具变体与 NOTICE 变体未分层 | E 可能无法合法构造，或把 max 边界行排到 ordinal 1 导致首错错误；单变量归因不清 | 写死两条目标（ordinal 1 普通目标；ordinal 2 同表 boundary `version=max` UPDATE，rowId 排序满足规范化顺序；主/副表各自独立构建）；明确前置提交链与 V 基线；将夹具 INSERT 与 execute/守卫固定事件拆为分层 manifest；列出预期事件序列 |
| **P1-4** | **P1** | A6 九表 reader 契约不足：函数名未按 `read_<table>` 冻结、未写全 `SETOF public.<table>` 属性、ACL 未写“撤 PUBLIC/owner 默认 EXECUTE”、缺目录 OID/prorettype/proretset 断言、缺 §4.21.2 无损类型化编码与同连接可见性正控 | 若按摘要实现，容易使用默认驱动解析/只比计数或授权过宽，导致中间态快照失真或 ACL 违反 R2 | 按 §4.21.1–4.21.2 补全九函数签名、ACL（含负控/撤销复拒）、目录断言、无损类型化快照编码/解码（NULL 区分、BigInt、微秒、bytea、JSONB 语义、多重集）、同连接首次写入可见性正控与每边界身份/xid/时间/隔离检查 |
| **P2-1** | **P2** | A/B/C1/C4/C5 等场景中间步骤与断言不完整：C4 只写“父域创建 proof”、B 未写三快照和提前零次、C1 未写零成功/零步骤 7、C2 未写两次入门/两次完成硬断言、C5 未写单点谓词与双对照 | 实施者可能少取中间态或错断言门事件，无法证明回滚/恢复生命周期 | 按 §2/§5.2 补全每场景保存点前/后快照、门进入/完成事件数、零步骤读取、首错步骤和 V 时点 |
| **P2-2** | **P2** | D 正例缺“保存点前已分配顶层 xid8、分配动作单列并保持原连接”；D 不回滚对照缺失败后收新 E、主动 ROLLBACK 到新 I、V 等基线 | 不能满足 R2 §4.21.5 对 D 的特别取证要求；对照收尾不完整无法核销事务 | 补顶层 xid8 预分配与记录；补 D 正例三分快照、零门事件与对照完整收尾；两者独立实例 |
| **P2-3** | **P2** | F2 镜像构造与 reader manifest 不完整：未写死 `append_extra_plan()` 签名/16 列复制/rowId `bbbb...`/重算 key+digest/ROW_COUNT=1/追加零新门事件；未列九个镜像 reader 与 ACL；F1 快照与门事件未细化 | F2 可能误用正式 A6 reader/正式表或构造器过宽；镜像证据不可复现 | 按 §4.21.3 L9880 补全 F2 构造器、镜像关系/约束/ACL/reader、追加前后快照与事件；F1 补两次快照和两次门进入/完成 |
| **P2-4** | **P2** | 事件 NOTICE 载荷与关联细目不足：未限定字段仅 TG_RELID/绑定 + W/O/M 匹配布尔；原连接每命令号留存、缺 NOTICE 不推断事件删除的约束未落到实现；E 行级守卫固定枚举未细列 | 可能记录可伪造自由文本、跨周期串线，或错误据无 NOTICE 判定 D 零事件 | 按 §5.1 写死 NOTICE 枚举/字段与 per-command 关联；D 零事件由无插桩/事件对照与协议成功共同证明；E 明确 ordinal 1/2 的行级事件期望与固定枚举 |
| **P2-5** | **P2** | 变体 manifest 缺派生账本/阶段目录指纹/预期-实际对照字段；E 将夹具与事件合称一项；“唯一变化位置”可被组合差异破坏 | 变体归因不可审计，或静态守卫/产物检查不完整 | 每个变体保存原件/变体 SHA、规范化源差、唯一变化位置、函数/触发器 OID、角色/ACL、派生账本（E 夹具）、预期/实际结果、撤权清理销毁；分层登记 |
| **P2-6** | **P2** | CI/回归与共享 helper 影响未量化：约 32+ 实例/8–13 分钟；新增脚本/步骤须改 `isolatedFiles`、package 精确断言、workflow 精确步骤；修改共享模块未明确回归要求 | N5 超时/成本上升；新脚本未登记会被隔离门禁拒绝；可能破坏第四批/5A 既有输出 | 按 §9 给出成本与拆分选项；更新 `package.json`、`test-b3-2-migration-isolation.mjs`（isolatedFiles/脚本断言/N5 steps）、workflow、`PROJECT_PROGRESS.md` 和新报告；修改共享模块必须跑第四批/5A 回归或证明字节一致 |
| **P3-1** | **P3** | C3-release 的 COMMIT 门再次进入次数未被 R2 写死；方案不应静态假定为零或一 | 误把未验证的 PG16.15 事件状态当既定事实 | 只断言 COMMIT 成功与 V 增量；记录实际门进入/完成事件；若与预期出现异常，单列报告并按 R2 §4.21.3 判断是否回设计 |
| **P3-2** | **P3** | A6 reader 命名/九表清单与 R2 模板存在排版差异（表名 vs `read_` 前缀） | 实施时可能命名不一致，影响目录断言与文档对齐 | 在实施基线统一采用 R2 模板 `read_<table>()` 并冻结完整签名（并入 P1-4 处理） |
| **P3-3** | **P3** | 资源清理/证据脱敏细节需在 5B 复用 B91/B92 与规则中确认 | 证据归档可能带入凭据/原始载荷或清理不彻底 | 继续使用现有容器归属标签、B91/B92、撤权复拒、schema/对象残留检查；不记录原始帧体、凭据、业务载荷或原始错误文本 |

---

## 12. 最终准入结论

**准入结论：有条件实施（P0=0，P1=4，P2=6，P3=3）。**

实施前必须完成的条件（按顺序）：

1. **补齐 5B-M**：将 MANAGEMENT_C 空 plan 真实 M 提交拒绝、整体回滚与 operation 原值恢复列为独立场景，使用完整正式同源构建、真实 M/T/W 身份和正式入口；READY seed 在独立前置事务先真实 COMMIT 并经 V 记录已提交基线，被测事务在步骤 3 `PZ004/empty_plan`；与 5D 非空 plan 步骤 4 `management_c_not_enabled` 及第四批 ORDINARY N1 严格区分。
2. **冻结最小协议观察器**：在实施基线中写死原连接逐命令 RFQ/I-T-E 记录、ErrorResponse 同周期新 I、保存点失败收 E 后 ROLLBACK TO、COMMIT 拒绝不补 ROLLBACK、未知零追加/零重试/零重连/零 V 后验的具体 hook 与判定；不得用 5A 的 Promise/getter 方式替代。
3. **补齐 E 构造与变体分层**：明确 ordinal 1 合法普通目标和主/副表 boundary 目标、规范化排序、V 基线组成、夹具 INSERT 变体与 execute/守卫 NOTICE 变体分层，保留 max−1→max 正控。
4. **补齐 A6 reader 契约**：九函数 `read_<table>()` 完整签名/属性/ORDER BY、撤 PUBLIC/owner EXECUTE、目录 OID/prorettype/proretset 断言、ACL 负控与复拒、无损类型化快照、同连接可见性正控与每边界身份/xid/时间/隔离检查。
5. **补齐场景步骤与事件矩阵**：按 §2、§5.2 为 A/B/C1–C5/D/E/F1/F2/F-extra 写全中间快照、事件进入/完成次数、零步骤读取、首错步骤、独立实例与 V 时点；补齐 D 顶层 xid8 预分配与对照收尾、F2 构造器/镜像 reader manifest。
6. **冻结变体与 CI 接线**：C5/F2/E 变体分别登记原件/变体 SHA、规范化源差、唯一变化位置、OID、角色/ACL、派生账本、预期/实际、清理销毁；更新 `package.json`、`scripts/test-b3-2-migration-isolation.mjs`（`isolatedFiles`、脚本精确断言、N5 步骤）、`.github/workflows/phase-0-validation.yml`、`PROJECT_PROGRESS.md` 和 5B 实测报告；修改共享 helper 必须评估并执行第四批/5A 回归；禁止进入 `test:all`。
7. **停止条件写入脚本**：任何与 R2 §4.21.3–4.21.5 预期不符的 PG16.15 实测结果（C5/F2 不重入、D 回滚后仍进门、F1/F2 首错或门计数异常、B/C1/C4 拒绝分支不符、5B-M 非 `empty_plan` 或原值未恢复）立即停止并退回设计，不得修改正式 SQL 或放宽断言迁就结果。

**在上述条件完成前，5B 方案不能算作可直接交给 Codex 实施的冻结方案；条件完成并留存本报告要求的审核记录后，5B 可以按本报告实施。** 本报告未运行 PostgreSQL、未执行 Migration、未修改代码/SQL；所有 5B 运行结论仍须由后续真实 PG16.15 实测证据决定。
