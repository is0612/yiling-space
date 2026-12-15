# B3-2 第二阶段第五批 5B · v0.2 第二轮独立审核

2026-12-15（北京时间） · `is0612/yiling-space` · `main` · 送审提交 `c3335175`（`docs(b3-2): 整合第五批 5B 实施方案 v0.2`）。审核开始时工作区干净。

本轮只读：未修改代码、SQL、Schema 或 Migration，未运行 PostgreSQL、Docker、Migration，未连接任何数据库，未实施任何代码或 SQL，未覆盖首轮审核报告。场景结果、协议周期、事件次数及运行预算均按设计验收要求或待实测预期记录，不将设计预期当作 PG16.15 实测结果。

审核对象：

| 输入 | 文件 | LF Blob |
| --- | --- | --- |
| 5B 实施方案 v0.2 | [实施方案 v0.2](2026-12-15-B3-2-第二阶段第五批5B-SAVEPOINT-RELEASE实施方案-v0.2.md) | 本稿送审基准 `c3335175` |
| 5B 首轮独立审核 | [首轮独立审核](2026-12-15-B3-2-第二阶段第五批5B-SAVEPOINT-RELEASE实施方案独立审核.md) | `fd5f74586a238dcd9e35d00c79a9bbe4117cc324` |
| R2 v0.18 SQL 统一整合稿 | [R2 统一整合稿](B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.18-R2-统一整合稿.md) | `2887c9a25b6abd5394c86e67155bc286b9dd3db5` |
| v0.20 P0 设计合同 | [v0.20 修订候选](2026-12-14-B3-2-第二阶段P0设计合同-v0.20-修订候选.md) | `973999955df053b02ecc261135ed951fcd015fd7` |
| 第四批 ORDINARY 实测报告 | [ORDINARY 完整事务链隔离实测](2026-12-14-B3-2-第二阶段ORDINARY完整事务链隔离实测.md) | `0d72e765945bfce7c73dd062975720d21de64d16` |
| 5A 实测及复核报告 | [5A UPDATE/DELETE 隔离实测](2026-12-15-B3-2-第二阶段5A-ORDINARY-UPDATE-DELETE隔离实测.md) | `13c67d929a21f98605c34cc179b6624d15144593` |

已核对上述引用 LF Blob、v0.2 引用的 R2/v0.20/5A 报告 Blob 与仓库一致；`node_modules` 中 `pg 8.23.1`、`pg-protocol 1.16.1` 及其 7 个源文件 SHA-256、R2 关键行号（L5730、L6452、L6257–6258、L645–661 等）与 v0.2 记载一致。首轮 13 项问题逐项核对为 4 项 P1、6 项 P2、3 项 P3。

---

## 1. 总体结论

**总体结论：有条件通过。**

- **P0 = 0，P1 = 0，P2 = 4，P3 = 3。**
- 首轮 13 项（4 项 P1、6 项 P2、3 项 P3）的修订均有 v0.2 实体内容承载，**实质核销**；未发现仅列“修订对应表”而无实际条款的项目。
- 5B-M 真实 M 与完整正式构建、独立协议观察器、E 两表/两 UPDATE/规范化排序/前置基线与事件分层、A6 九表 reader 及无损快照、F2 镜像结构与 16 列追加、D/C1–C5/F1/F2/F-extra 门行为、CI 与隔离门禁均已写实。
- 仍存在 4 项新增 P2 缺口：会话 `client_min_messages` 前提、Node 运行时版本与协议取证环境不一致、场景 A 提前 SET 时点未写死、F2 镜像 schema 命名与函数/复合类型 schema 独立性歧义。均为定向文本修订，不需重构设计。

## 2. 新发现问题及准确文档位置

| 编号 | 等级 | 文档位置 | 问题与风险 | 必须修订内容 |
| --- | --- | --- | --- | --- |
| 新 P2-1 | **P2** | v0.2 §3.1（第 44–47 行）、§9.1（第 169–171 行）；对照 §4 第 83 行 | 全文未固定 `client_min_messages`。事件矩阵依赖实际收到 NOTICE；若角色/库/会话配置将其设为 `warning` 或更高，NOTICE 被静默抑制，门事件计数、首错旁证及 D/F-extra 零事件断言失去可靠依据。默认值为 `notice` 不足以作为验收前提 | 在 O/M 会话预检中显式设置 `client_min_messages = notice`，用 `current_setting(...)` 读回并记录入实例 manifest；不满足即停例。该设置/读回也须按 §3 作为命令周期记录 |
| 新 P2-2 | **P2** | v0.2 §3.1 第 32 行、§10 第 196 行；`.github/workflows/phase-0-validation.yml:63`；5A 实测报告 | 静态核对与 5A 实测均在 Node `v24.21.0`，N5 CI 使用浮动 `node-version: 22`。pg 源码 SHA 虽已锁定，但私有 hook 依赖的 `stream.write` 背压、socket/事件顺序属 Node 运行时行为；“归档实际 Node 版本”不足以证明 N5 环境与取证环境等价 | 将 N5 workflow 的 Node 固定到确定版本并与验证版本对齐（或明确在 Node 22 上重做静态核对与受控 hook 向量）；同步更新 `test-b3-2-migration-isolation.mjs` 的精确断言；把实际 Node 版本/平台纳入每个实例强校验，运行时偏离则拒绝批次证据，而不是只归档 |
| 新 P2-3 | **P2** | v0.2 §8 第 146 行 A 行 | A 行“原连接前置、执行及快照”列未显式写出 `SET CONSTRAINTS ALL IMMEDIATE` 的时点，仅第 2 列写“SET 1/1”。R2 §4.21.3 要求该 SET 在 `ROLLBACK TO`、`RELEASE`、同父域重做 execute、第四份快照之后，COMMIT 之前发出；若误放保存点内或重做之前，第 6 步可能同域拒绝，事件次数与首错均偏离 | 明确写为：`ROLLBACK TO → 新 T → R=S → RELEASE → 同父域重做 X → 第四份快照 → SET CONSTRAINTS ALL IMMEDIATE（1/1，步骤 1–7 通过）→ COMMIT（预期 0 次入门；若实测进入则记录偏差并判失败）` |
| 新 P2-4 | **P2** | v0.2 §4 第 65、69–79 行；§7 第 113、138 行 | 两处映射不清：① 表与正文直接使用字面量 `b32_a5_probe`，但 R2 L9513 明确它只是占位，实际 schema 必须带随机后缀；② §4 第 65 行一边要求函数在独立随机 reader schema，一边把 F2 镜像数据与 reader 一并映射到 `b32_a5_probe` 所代表的随机镜像 schema，第 79 行又写 `SETOF b32_a5_probe.<同名表>`，与 R2 §4.21.1（L9787）“函数所在 schema 与复合类型所属 schema 独立”存在歧义。可能导致镜像 reader 与表建在同一 schema、ACL/目录断言或返回类型映射错误 | 定义两个独立占位：`<mirror_schema_random>`（镜像表）与 `<reader_schema_random>`（仍 T-owned 的独立 reader schema）；§4 表头与 §7 中的 `b32_a5_probe.` 全部改为占位符，并在单例 manifest 登记实际随机名；镜像 reader 返回 `SETOF <mirror_schema_random>.<table>`、FROM 同一镜像表，仅授真实 O 的 USAGE 与九签名 EXECUTE。§7 另须显式点名复制 `egress_fixed_gate` 及 `id=1` 行、helper 副本完整分支与 ACL |
| 新 P3-1 | P3 | v0.2 §4 第 85 行 | 已规定 `(type_tag, null_tag, length, bytes)`、行长度帧、多重集及硬上限，但未冻结 `type_tag/null_tag` 常量与长度帧宽/端序。同实现内无损比较不受影响，不构成 P1/P2 | 建议在实施 manifest 冻结类型标签表及长度前缀格式，确保跨构建摘要可比 |
| 新 P3-2 | P3 | v0.2 §7 第 113–138 行 | `append_extra_plan()` 的签名、属性、16 列复制已冻结；`build_ordinary_gate_fixture()` 仅写“T-owned DEFINER”，未在 §7 明列 `VOLATILE / PARALLEL UNSAFE / SET search_path = pg_catalog, pg_temp`（R2 §4.20.6.1 可推得）；“错误身份或表义时拒绝”措辞不够精确 | 在 §7 以表格冻结两个构造器与 helper 副本的完整属性、身份检查（`session_user=O`、`current_user=T`、当前 backend/xid、唯一头/ordinal 1、无 ordinal 2）及拒绝分支；把 `egress_fixed_gate` 形状与 `id=1` 行列入复制清单 |
| 新 P3-3 | P3 | v0.2 §10 第 198 行；§5 第 98 行；§6 第 106–107 行 | 39 例计数未含目录参照、纯协议/编码向量，10–16 分钟预算未覆盖这些及既有 N5 步骤；§5 第 98 行“两条已提交业务行和两套前置证据”易误读为也适用于仅做边界 UPDATE 的 E-positive；5B-M §6 第 1 步“核关闭”后第 2 步“新 M BEGIN”未明确是否新建并重验物理连接 | 明确区分 E 组与 E-positive 的基线组成；明确 5B-M 前置 seed 连接与失败事务连接的关系（建议新连接并重验 `session_user`）；CI 预算单列参照/向量实例或明确其不计入 39 例串行预算 |

## 3. 首轮 13 项问题逐项核销表

| 编号 | 首轮关键问题 | 核销判定 | v0.2 落点 | 复核说明 |
| --- | --- | --- | --- | --- |
| P1-1 | 缺 5B-M 真实 M 空 plan 拒绝与 operation 原值恢复 | **已核销** | §6、§8、§9.1（第 104–109、161、175 行） | 完整正式构建、真实 M、seed 独立先提交、head+commit_probe 窄转换、COMMIT 步骤 3 `PZ004/empty_plan`、V 核 operation 全列恢复；与第四批 N1、5D 区分明确 |
| P1-2 | 缺可落地最小协议观察器 | **已核销**（残留新 P2-1、P2-2） | §3.1–3.2（第 30–61 行） | 锁定 pg 源码、调用/入队/实际写三类计数、Parser 消息、ErrorResponse/RFQ/I-T-E、未知零追加/零重试/零重连/零 V、关闭三证与期限均已写实 |
| P1-3 | E 构造不完整，ordinal/排序/基线缺失 | **已核销** | §5、§8、§9.1–9.2（第 87–100、156、180、189 行） | 主副表分别独立构建；ordinal 1 `aaaa…` 普通行 UPDATE、ordinal 2 `bbbb…` version=max 行 UPDATE；反序声明核规范化；boundary 夹具行在守卫绑定前写入 max−1，O 正式 UPDATE 到 max；V0 含两条前置证据，事件分层 |
| P1-4 | A6 九表 reader 契约、ACL、目录、无损快照不足 | **已核销** | §4（第 63–85 行） | 九个 `read_<table>` 签名、返回关系、排序、属性、T-owned/ACL 负控与复拒、prorettype/reltype/OID/attnum 断言、同连接可见性正控、类型化编码与硬上限均已覆盖 |
| P2-1 | A/B/C1/C2/C4/C5 中间步骤与断言不完整 | **已核销**（残留新 P2-3） | §8（第 146–153 行） | 各例快照、首错步骤、进入/完成次数、零读取、V 时点齐全；C4 明确 proof/plan/seal 全在父域；C2 两次进入/两次完成；C5 变体单点说明 |
| P2-2 | D 正例预分配 xid8、D 对照收尾不完整 | **已核销** | §8（第 154–155 行） | 独立命令预分配顶层 xid8、快照/XID/PID/事务时间连续、SET 0/0；对照收新 E 后主动 ROLLBACK 到新 I；无回滚对照使用 proof/plan/seal，不使用仅 proof 的 empty_plan |
| P2-3 | F2 镜像构造/镜像 reader 不完整，F1 事件未细化 | **已核销**（残留新 P2-4、P3-2） | §4、§7、§8–§9.2（第 67–79、112–138、158–159、179、188 行） | `append_extra_plan()` 属性/16 列/rowId/摘要/ROW_COUNT=1/追加零门已有；F2 步骤 5 首错与步骤 6/7 零读明确；F1 两次回退、门 2/2 事件、V 仅原链明确 |
| P2-4 | NOTICE 载荷、关联、零事件推断约束不足 | **已核销**（残留新 P2-1） | §9.1（第 169–180 行） | 固定枚举、载荷字段限定、原连接命令周期关联、缺 NOTICE 不得单独断言删除、D/F-extra 正反对照、E 行级/execute 事件枚举齐全 |
| P2-5 | 变体 manifest 缺派生账本/分层/预期实际对照 | **已核销** | §9.2（第 182–192 行） | 原件/变体 SHA、规范化源差、固定坐标、OID/绑定/ACL、分层变体、派生账本、空字段原因、B91/B92 脱敏均覆盖 |
| P2-6 | CI/回归与隔离门禁未量化 | **已核销** | §10（第 194–199 行） | 新增 `check:b32-savepoint-docker`、N5 紧跟 5A、`isolatedFiles`/精确断言/结构反例、共享 helper 双回归、`test:all` 隔离均覆盖 |
| P3-1 | C3-release COMMIT 门次数不得静态假定 | **已核销** | §8（第 151 行） | 记录实际进入/完成次数与步骤，不预设 0 或 1，异常退回设计 |
| P3-2 | A6 reader 命名与 R2 模板不统一 | **已核销** | §4（第 67–79 行） | 统一为 `read_<table>()` 并冻结完整签名/返回类型/排序 |
| P3-3 | 清理与证据脱敏复用 B91/B92 | **已核销** | §9.2（第 192 行）、§3.2 | B91/B92、受限本地归档、公开 CI 只输出固定诊断与安全摘要、销毁清理已写入 |

## 4. 特别检查新增细节逐项判断

1. **A6 快照编码是否必须冻结具体字节级格式**：不作为 P1/P2 阻塞。v0.2 已冻结字段元组、行长度帧、多重集比较及硬上限，同实现内足够保证无歧义；建议作为 **P3-1** 在 manifest 冻结 `type_tag/null_tag/长度前缀` 常量，保证跨构建摘要可复现。
2. **`client_min_messages` 是否需显式设置及读回**：**需要，构成新 P2-1**。NOTICE 是本批事件证据唯一通道，不能依赖集群默认值。
3. **Node 24.21.0 静态核对与 N5 Node 22 是否存在验证缺口**：**存在，构成新 P2-2**。必须固定 N5 实际 Node 版本并在该版本完成源码/私有 hook/受控向量验证，不能将 Node 24.21.0 的静态与 5A 证据直接当作 Node 22 CI 证据。
4. **场景 A 的提前 SET 执行顺序是否足够明确**：**不够明确，构成新 P2-3**。必须写死在回退、RELEASE、重做 execute 与第四份快照之后、COMMIT 之前，且不在保存点内。
5. **F2 构造器和镜像 reader 的完整函数属性、返回类型与排序规则是否冻结**：`append_extra_plan()` 完整属性、签名、16 列与摘要规则已冻结；九个镜像 reader 的属性、返回类型与 ORDER BY 已结构化冻结；但 **schema 占位与函数/复合类型 schema 独立性存在歧义（新 P2-4）**，`build_ordinary_gate_fixture()` 完整属性、`egress_fixed_gate` 与 helper 副本展开不足（P3-2）。

## 5. 冻结条件与修改建议

当前 **不具备无条件冻结 5B 实施基线的条件**。首轮全部 P1 已实质核销、无结构性设计阻塞；但需先完成上述 **4 项新 P2** 的定向修订并建议同步处理 3 项 P3：

1. §3.1/§9.1 增加 `client_min_messages = notice` 显式设置、`current_setting` 读回、实例 manifest 记录与停例条件。
2. 固定 N5 workflow Node 精确版本并与 5B 验证环境对齐；同步隔离门禁断言；运行时 Node 平台偏离即拒收协议证据。
3. §8 A 行补全 `SET CONSTRAINTS ALL IMMEDIATE` 的精确时点及 COMMIT 零入门断言及偏差处理。
4. §4/§7 用独立占位符明确 `<mirror_schema_random>` 与 `<reader_schema_random>`、镜像 reader 返回类型/FROM/ACL，并补列 `egress_fixed_gate`/`id=1`/helper 副本及构造器完整属性。

**明确回答：v0.2 目前尚不能直接交给 Codex 实施。** 请先完成新 P2-1～P2-4 的修订（形成 v0.3 或经项目主人明确豁免并写入实施前置条件），再交付 Codex 开始编写 5B 脚本与测试。本轮未实施任何代码、SQL、Migration 或 CI 变更。
