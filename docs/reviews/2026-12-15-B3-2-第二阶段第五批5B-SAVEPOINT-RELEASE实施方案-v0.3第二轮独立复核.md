# B3-2 第二阶段第五批 5B · v0.3 第二轮独立复核

2026-12-15（北京时间） · `is0612/yiling-space` · `main` · 送审提交 `c937a92cd58571fd7bb4c2da3d479ab01f7a7fbd`。审核开始时工作区干净。

本轮只读：未修改代码、SQL、Schema、Migration 或 CI，未运行 PostgreSQL、Docker 或 Migration，未连接任何数据库，未覆盖既有审核报告。下文的协议、类型格式与 deferred event 判断均属设计推导或源码静态核对，不是 5B PG16.15 实测结果。

审核对象：

| 输入 | 文件 | LF Blob |
| --- | --- | --- |
| 5B 实施方案 v0.3 | [实施方案 v0.3](2026-12-15-B3-2-第二阶段第五批5B-SAVEPOINT-RELEASE实施方案-v0.3.md) | `c1ea4a2e04c8531c3cf1371ab6ae9b836dc4fe74` |
| R2 v0.18 SQL 统一整合稿 | [R2 统一整合稿](B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.18-R2-统一整合稿.md) | `2887c9a25b6abd5394c86e67155bc286b9dd3db5` |
| v0.20 P0 设计合同 | [v0.20 修订候选](2026-12-14-B3-2-第二阶段P0设计合同-v0.20-修订候选.md) | `973999955df053b02ecc261135ed951fcd015fd7` |
| 第四批 ORDINARY 实测报告 | [ORDINARY 完整事务链隔离实测](2026-12-14-B3-2-第二阶段ORDINARY完整事务链隔离实测.md) | `0d72e765945bfce7c73dd062975720d21de64d16` |
| 5A 实测及复核记录 | [5A UPDATE/DELETE 隔离实测](2026-12-15-B3-2-第二阶段5A-ORDINARY-UPDATE-DELETE隔离实测.md) | `13c67d929a21f98605c34cc179b6624d15144593` |
| 5B 实施方案 v0.2 | [实施方案 v0.2](2026-12-15-B3-2-第二阶段第五批5B-SAVEPOINT-RELEASE实施方案-v0.2.md) | `28bed229a907f8dbe00bbace541a7bac5d941142` |
| 5B v0.2 第二轮独立审核 | [第二轮独立审核](2026-12-15-B3-2-第二阶段第五批5B-SAVEPOINT-RELEASE实施方案-v0.2第二轮独立审核.md) | `70a5ca4395eb1f4e36e87e10f01c31eb6264f5f8` |

已核对上述引用 LF Blob 与仓库一致；v0.3 引用的 R2 行号（L645–661、L5730、L5894–5917、L6008–6015、L6157–6261、L6257–6258、L6363/L6378/L6383/L6394/L6399/L6433/L6438、L6452、helper L383–412）均一致。`.github/workflows/phase-0-validation.yml` L55–64 当前为 `ubuntu-latest`、`actions/setup-node@v4`、`node-version: 22`，`scripts/test-b3-2-migration-isolation.mjs` L257 仍断言数值 `22`；`node_modules` 中 `pg 8.23.1`、`pg-protocol 1.16.1` 及其 7 个源文件 SHA-256 与 §3.1 记载一致。当前工作机 `node -v` 为 `v22.23.4`（win32），既非历史核对版本 v24.21.0，也非 v0.3 目标 v22.23.5/linux/x64。Actions #1605 仅按 5A 报告引用静态核对，本轮未联网复核 GitHub 日志。

---

## 1. 总体结论

**总体结论：有条件通过。**

- **P0 = 0，P1 = 0，P2 = 1，P3 = 4。**
- 第二轮指出的 4 项 P2、3 项 P3 均有 v0.3 实体条款承载，**实质核销**；未发现 P0/P1 或结构性设计返工。
- 仍存在 1 项新增 P2：§3.2 的协议周期状态分类与 §3.3 新增会话准入命令的实际 ReadyForQuery 状态自相矛盾，会影响每个 O/M 会话的首两个命令周期及全部 39 个主矩阵实例。
- 另有 4 项 P3 级精确性/断言表述问题：timestamptz 规范化、F1 重复 prepare 事件计数、E 成功计数事件、C3-rollback/F-extra 最终像读取作用域。

## 2. 第二轮四项 P2 与三项 P3 逐项核销

| 二轮项 | v0.3 落点 | 核销判定 | 说明 |
| --- | --- | --- | --- |
| P2-1 `client_min_messages` | §3.3 L71、§9.1 L215 | **实质核销**（遗留新 P2-1） | 已规定业务 BEGIN 前两个独立 Q 周期执行 SET、SELECT，要求 SET + 新 I、SELECT 1 + 新 I，返回一行一列文本 `notice`，逐连接 manifest 记录，异常停例且禁止重置；缺陷是 §3.2 L55 仍把 SET 成功统一归类为新 T，与 L71 直接冲突 |
| P2-2 Node 运行时与 CI | §3.1 L34、§3.3 L67–71、§10 L242–243 | **核销（设计闭合）** | 已冻结 `v22.23.5/linux/x64` 三元组、逐实例前置强校验、同环境受控向量、版本/平台/文件漂移即停止批次；已明确 N5 `setup-node` 固定与隔离断言同步方案。实际 pin 与同环境复验尚未执行，文档已列为阻塞 |
| P2-3 场景 A 的 SET 时点 | §8 L192 | **已核销** | 已写死 SAVEPOINT→X1→ROLLBACK TO→新 T→R=S→RELEASE→同父域重做→第四份快照→SET；要求 SET 1/1 且步骤 1–7 通过；禁止提前 SET；COMMIT 预期额外门 0/0，意外进入记录偏差并判失败 |
| P2-4 F2 schema 独立性与 ACL | §4 L75–91、§7 L141–156、§7.2 L183–184 | **已核销** | 已分设 `<reader_schema_random>` 与 `<mirror_schema_random>`；镜像 reader 返回 `SETOF <mirror_schema_random>.<table>` 且 FROM 同表；仅授真实 O USAGE 与九签名 EXECUTE；已点名 `egress_fixed_gate` 与 `id=1` 行、helper 分支及 ACL |
| P3-1 快照字节格式 | §4.1 L97–111 | **已核销**（残留新 P3-1） | 已冻结 type_tag、null_tag、长度帧宽/端序、行/表帧、排序、硬上限与校验；timestamptz 从 PG text 到冻结字节的规范化仍未写全 |
| P3-2 F2 构造器与 helper | §7.1 L145–156、§7.2 L160–184 | **已核销** | T-owned、SECURITY DEFINER、VOLATILE/PARALLEL UNSAFE/CALLED ON NULL INPUT/search_path 已冻结；两构造器与 helper 的身份、深度、锁定模式、拒绝路径及 16 列追加均已列明，与 R2 §3.1、§4.20.6.1、§4.21.3 一致 |
| P3-3 E/E-positive 基线、5B-M 隔离、预算 | §5 L124–128、§6 L134–135、§10.1 L250–255 | **已核销** | E-positive V0 仅 max−1 边界行；E-main/E-alt V0 含两行与两套前置证据；5B-M 种子与失败事务改用独立新物理连接并重验；18×2+3=39 例、另目录参照 1 例共 40 个 PG 实例，615–1040 秒算术正确 |

## 3. 新增问题

| 编号 | 等级 | 文档位置 | 问题 | 必须/建议修订 |
| --- | --- | --- | --- | --- |
| 新 P2-1 | **P2** | §3.2 L55；§3.3 L71；关联 §3.1 L46/L48、§4 L92 | 事务外准入命令（前置 SET、读回 SELECT、BEGIN 前身份 SELECT）实际 ReadyForQuery 为 `I`，但 §3.2 L55 把“SET 成功”统一写成“新 T”，与 §3.3 L71“SET + 新 I、SELECT 1 + 新 I”矛盾；成功行未覆盖事务外普通 SELECT、事务内 `SET CONSTRAINTS`、预分配 SELECT；§3.3“按 §3.2 收尾”也缺“事务未打开”的零回滚收尾行 | 把 §3.2 成功行改为按模板列预期 RFQ：事务外准入命令→新 `I`；BEGIN/SAVEPOINT/RELEASE/ROLLBACK TO/事务内 SET/SET CONSTRAINTS/reader/事务内 SELECT→新 `T`；补“事务未打开”零 ROLLBACK、正常关闭/强断行，并让 §3.3 引用该行 |
| 新 P3-1 | P3 | §4 L94；§4.1 L107、L111 | `timestamptz` 源为 PG text（ISO/UTC 下 `YYYY-MM-DD HH:MM:SS[.f{1,6}]+00`，可含 `infinity`/`BC`/5 位以上年份），目标字节固定为 `YYYY-MM-DDTHH:mm:ss.ffffffZ`；未写明空格→`T`、`+00`→`Z`、非法偏移/BC/越界年份拒绝，以及 §4“或整数微秒”与单一 ASCII 字节格式的关系 | 补出唯一转换文法与校验：小数秒右填 6 位、空格→`T`、`+00`→`Z`；拒绝非 `+00`、非有限值、BC 与非四位年份；明确整数微秒仅为中间表示，落盘一律按 §4.1 |
| 新 P3-2 | P3 | §9.1 L225；§8 L204 | §9.1 要求重复键 RAISE 前发 `prepare_repeat`，随后又写“重复 prepare 周期必须全部为零”；§8 写“追加周期均零”。按设计 `prepare_repeat` 必须为 1，仅其后 `prepare_plan_bound_check`、`prepare_seal_read`、`prepare_plan_insert` 及门事件为零 | 明确 `prepare_repeat = 1`，三项后置探针及门事件为 0；§8 L204 同步改写 |
| 新 P3-3 | P3 | §8 L202；对照 §5 L128、§9.1 L226 | §5 与 §9.1 规定 ordinal 1 序列包含成功计数、`execute_counted` 在 `v_executed_count` 递增后发出；ordinal 1 应有 1 次 `execute_counted`，ordinal 2 才为零。§8 E 行“成功计数均零”若按整例理解则不成立 | §8 L202 改为：门 0；ordinal 2 行级触发 0；ordinal 1 `execute_row_count`(one)/`execute_counted`(one) 各 1；ordinal 2 `execute_row_count`(zero)/`execute_counted` 为 0 |
| 新 P3-4 | P3 | §8 L196、L206；对照 §9.1 L224 | C3-rollback/F-extra 为 `SET 1/1`，成功周期必然执行步骤 7 最终像读取；“COMMIT 0/0，零最终像读”未限定作用域，易读成整例零读取 | 两处改为“SET 成功周期按步骤 7 正常读取；COMMIT 0/0 周期零最终像读” |

### 3.1 新 P2-1 技术依据与风险

PostgreSQL simple Query 在事务块外执行 `SET client_min_messages = notice`、`SELECT current_setting(...)` 及业务 BEGIN 前的身份核对 SELECT 时，CommandComplete 后 `ReadyForQuery` 为 `I`；事务块内成功命令为 `T`，事务块内错误为 `E`，COMMIT 明确拒绝后为 `I`。若观察器按 §3.2 L55 实现，任何 O/M 会话首个 SET 都会被判状态漂移并按 §3.3 停例，39 个实例无法进入；若按 §3.3 L71 实现，§3.2 仍保留错误分类，后续 SET/SELECT 审计不一致。

### 3.2 F2 角色、锁与事务域专项核对

§7.1 L145–156 已与 R2 §3.1、§4.20.6.1、§4.21.3 对齐：helper 为 T-owned、非 STRICT、T→W 唯一 EXECUTE，NULL 模式深度 0 锁镜像 `egress_fixed_gate(id=1)` 缺行 `PZ002/plan_state`，非 NULL 模式深度 1 按当前 PID/顶层 xid/ORDINARY/空 operationId/真实 O/W 过滤并以 LEFT JOIN 返回缺项 NULL；两个构造器均校验 current_user=T、session_user=O、深度 0，build 先查当前 PID/xid 已有 proof 并保留唯一键、在同一域写头与整套证据，append 仅在 F2 回退/RELEASE/R=S 后调用并校验唯一头与完整 ordinal 1；镜像仅保留 W 延迟门，未发现角色、锁或事务域缺口。

## 4. 是否具备冻结条件

**尚不具备无条件冻结 5B 实施基线的条件。** 第二轮全部 P2/P3 已实质闭合，无 P0/P1、无结构性阻塞；需先完成新 P2-1（§3.2 L55 与 §3.3 L71 的事务内外 RFQ 状态分类及无事务收尾），并建议同步处理新 P3-1～P3-4。

完成上述定向修订后，**设计层面可冻结 5B 实施基线**。进入实际协议取证前仍须执行文档已声明的实施前置：将 N5 `setup-node` 固定为 `"22.23.5"`、同步 `scripts/test-b3-2-migration-isolation.mjs` L257 精确断言、在 `linux/x64 + v22.23.5` 同环境完成私有 hook 与受控向量复验；这些尚未执行，当前本机 `v22.23.4`（win32）不能作为该环境的取证证据。

## 5. 证据分类

- **静态核对**：提交/工作区/目标文件与固定输入 LF Blob；R2 行号；工作流与隔离断言现状；`pg` / `pg-protocol` 版本与 7 个源文件 SHA-256；本机 Node 版本。
- **设计推导**：§3.2/§3.3 的 RFQ 状态差异、PG `timestamptz` text 格式及 AfterTrigger 生命周期相关事件计数；均为基于协议与既有合同/源码的推断，未在本轮运行数据库。
- **实际数据库证据**：5B 本轮 PG16.15 实测为 0 项；5A 的 PG16.15 结果仅引用其报告，本轮未重跑。未把任何待实测预期写成 PG16.15 实测结果。
