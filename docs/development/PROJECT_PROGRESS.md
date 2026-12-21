# 忆灵空间 · 项目进度总表

> 5B-4 M1 新批次向量全部符合预期，待保管交接和独立验收。M2–M4 未启动。

## 2026-12-22 · B3-2 第五批 5B-4 M1 授权修复与重验

- 首批 C02 停批后保留原件。主循环曾把 A6 私有错误归入通用内部错误。编码向量现按 A6 注册类别核对，公开输出仍限固定码。保留原 564 项的 ID、顺序及预期，新增 JSONB 输入上限加一负控。
- 新批次固定容器内真实驱动合成回环与控制 500/500、编码 65/65 均符合预期。主入口退出码 0，独立参数负控 8 项均按预期拒绝。首差向量实际返回 `E_LIMIT_BYTES`。已核 212 条连接释放和 9 个容器销毁。未使用真实 PG。
- 以上为向量执行结果。受限交接、覆盖完整性及独立验收另核，不进入后续阶段。

## 2026-12-22 · B3-2 第五批 5B-4 M1 首次执行

- 以 `315e0b58` 的 v0.6 为冻结输入，实施文件未提交。语法检查、定向 ESLint、隔离守卫和差异检查通过。容器只使用合成回环与编码夹具，未连接真实数据库。
- 协议及控制向量执行 500/500，未记录预期偏差。编码执行 3/64，`C02_RAW_READER_1` 预期 `E_LIMIT_BYTES`，实际 `E_INTERNAL`，立即停止，余下 61 项未执行。主循环只记录映射后的错误码，原始异常类别尚未证实。未重跑，未调整断言。
- 已核容器销毁和连接释放记录。失败清单、备份及恢复副本在受限环境逐件复算，独立回执及最终封存待核。各组尚未独立验收，后续阶段保持关闭。

## 2026-12-21 · B3-2 第五批 5B-4 M0 项目主人正式裁定

- **裁定基准。** v0.6 基准提交 `f98f563073923a6b38816db61311f95a7bb1207d`；唯一事务语义依据仍为 2026-12-15 冻结的 5B v0.4 合同。
- **正式记录。** [M0 项目主人正式裁定记录](../reviews/2026-12-21-B3-2-第二阶段第五批5B-4-M0项目主人正式裁定记录.md) 已创建，提交 `46a1bf0c9fedbad0149ca774869a1d10444d4440`；D6 例外范围已更正为仅 M3 普通业务断言偏差，最新裁定记录提交 `c970fb33d1320a0fd92ae5a219d9d6ec3da4241b`。v0.6 状态同步提交 `7988be5e7995780500381cc65ac308bcbf7e6b24`。
- **D1–D7 裁定。** 接受新增入口 `check:b32-5b4-docker`；5B-4 放在当前 N5 的 5B-3 后（明确接受仓库现状位置偏差，不改冻结事务语义合同）；接受唯一 NOTICE 固定字节格式；接受三探针 1/1 回滚为 0/0、1/2 真实提交、两项独立负控均回滚为 0/0；仅 C3-release 指定门事件使用 `observed_count_only`；仅允许 M3 在单一普通业务断言偏差且环境、协议、终态、清理与证据均可信时继续下一个独立实例；M1/M2/M4 不适用，整批仍失败；共享部件按只读复用/新增文件/修改共享部件/改变冻结语义分级授权。
- **X1–X5 裁定。** 有条件接受固定容器内统一 Node 二进制（固定镜像 digest、二进制 SHA-256、execPath、M1–M3 证据）；有条件接受 M2 4 + M3 36 拆批并要求 40 唯一实例、跨阶段 SHA 交接和 M4 独立 40 实例；选择网络层出站隔离但未授权网络实验或 Docker 置备修改；候选时间值仅用于测量，不是正式 CI 上限，M4 另行测算批准；选择本地受限归档为正式证据、CI 仅独立回归，原始证据不入 Git/公开 Artifact，须有 manifest、SHA-256、访问控制、备份与恢复要求。
- **M0 收尾复核。** 基准 `1ac45831f9539b44dff84e1e986e5fe01605af29`。见 [静态收尾记录 §8–14](../reviews/2026-12-21-B3-2-第二阶段第五批5B-4-M0静态核对与收尾记录.md)。12 项 Blob、7 项驱动静态摘要、40 个计划槽位已核，补入场景、恢复、34 个 NOTICE、源差、依赖、N5、预算及 X5-A 保管链，修正 V0/V 为同一 V 连接的不同事务。项目主人补充批准 E 通用门/helper 与六项专属事件分层登记、同一事件版实例取证。M0-05、06、07 已闭合，实例总数仍为 40。未执行容器、网络实验、事务矩阵、归档恢复或 CI，未授权实施。
- **流程约束。** M0 共 14 项完成静态核对，网络隔离、预算、协议挂点及恢复演练四项待相应阶段获授权后实证。静态收尾交独立复核，不启动 M1–M4。
## 2026-12-21 · B3-2 第五批 5B-4 M0 首轮静态核对

- 新增 [M0 静态核对与收尾记录](../reviews/2026-12-21-B3-2-第二阶段第五批5B-4-M0静态核对与收尾记录.md)，提交 `df717a6a68cc8a4aaea02f0bb203704bc3914703`。
- 冻结合同 §1 的 12 项固定输入 Blob 与 main 当前 Git tree 逐项一致（12/12）；合同 §3.1 的 7 项驱动 SHA 与 A6 observer 的 locked 常量逐项一致（7/7，静态核对；node_modules 实际字节留待 M1 provenance）。
- 已核 R2 helper、步骤 2/3/5/6/7 及 C5 关键源码锚点；梳理 5B-2/5B-3 Runner、A6 observer/reader/snapshot/JSONB/multiset 主要 import、动态加载和文件读取边。六个 5B-4 候选新文件在 main 均不存在，仍为拟新增闭集。
- 建立 M2 4 个 + M3 36 个稳定计划槽位（40/40）；这不是运行时 instance ID。M4 仍必须另建全新 40 个实例。
- N5 当前顺序已核：5B-2 后接 5B-3；package 目前没有 5B-4 命令。D1/D2 裁定与当前仓库事实相符，实际接线仍属于未授权 M4。
- **M0 未完成。** 场景—命令—模板/恢复映射、34 个 NOTICE 逐模板预期、C5/E/F2 精确源差、完整依赖边闭集、X3/X4/B91/B92 设计、V0/V 术语和 X5 归档链仍待完成。X5-A 仅在合同 §9.2 的正式取证批次范围明确后可关闭 R-05；若合同要求 CI 同批原件也归档，当前路线不满足并阻断 M4。
- 本轮仅文档静态核对与记录修订，未修改运行时代码、CI、Migration、Schema、SQL、Docker 置备或数据库；未运行 PostgreSQL 矩阵、网络实验或 M1–M4。
## 2026-12-21 · B3-2 第五批 5B-4 v0.6 定向修订

- 基准 `main` / `1181790a488b841b0e4cd37a29e835c696a883cd`。保留下方 v0.5 修订时的自检记录。随后只读复核判定不通过，原始 29 项中 20 项已关闭、9 项部分关闭，另按根因归并为 R-01～R-08（P1/P2/P3 为 1/5/2）。
- [v0.6 完整修订稿](../reviews/2026-12-21-B3-2-第二阶段第五批5B-4实施拆分与文件边界方案-v0.6.md) 区分 D 不回退和子域恢复，补齐 V 的独立 fixed gate、只读依赖、Runner 分阶段准入、CI 证据责任、异常停止优先级、预算与缓存边界。
- §12 文稿自检为 R 项 7 项已关闭、1 项部分关闭，原始问题 23 项已关闭、6 项部分关闭。两组不相加。R-05/X5 仍须明确正式归档责任，若要求 CI 同批原件，当前缺少合规保存链路。§9 的 12 项均待项目主人书面裁定，候选时间值未获批准或实测。
- 本轮仅修订文档，未修改合同、运行时代码或 CI，未开展网络实验或启动矩阵。5B-4 矩阵实测仍为 0/39，目录参照 0/1。下一步为 GPT 与独立审核者定向复核。

## 2026-12-21 · B3-2 第五批 5B-4 v0.5 定向修订

- 以 main 1181790a488b841b0e4cd37a29e835c696a883cd 为基准，新增[完整修订稿](../reviews/2026-12-21-B3-2-第二阶段第五批5B-4实施拆分与文件边界方案-v0.5.md)。§12 逐项保留 v0.4 两份报告的 29 条原始发现，文稿自检 23 条已关闭、6 条部分关闭，尚待独立复核。
- 统一 V 的 L 登录与事务内切 T 路径，分清 M2 的 4 个实例与 M3 的 36 个实例，补齐向量、私有交接、失败策略和隔离守卫要求。§9 的 7 项裁定和 5 项新增披露均待项目主人裁定。未做网络实验，5B-4 矩阵实测仍为 0/39，目录参照 0/1。

## 2026-12-21 · B3-2 第五批 5B-4 v0.4 整合修订

- 修订输入基准：`ed2bc7b3c40338d7121dd6915d59275d1bb88f1f`，包含 v0.3 方案及两份独立复核报告。唯一事务语义合同仍为 2026-12-15 冻结的 5B v0.4，未修改。
- [5B-4 实施拆分与文件边界方案 v0.4](../reviews/2026-12-21-B3-2-第二阶段第五批5B-4实施拆分与文件边界方案-v0.4.md) 已创建并整合修订；文档创建提交 `e4cb240d983a853ccdcb574e968ef2e884791e46`，后续定向修订提交 `2028fb72ed2f47e3dbdafd3fe275864cf3948ede`、`de7d2d994a52c278f0d7c1e5013dfcb27667e26c`、`6687fe8aaf9e92d8173da8503751c2223667570d`。
- v0.3 两份独立复核结论已合并：WorkBuddy 0/0/4/6，第二份报告 0/2/12/7（P0/P1/P2/P3）。v0.4 不再在文末叠加规范性覆盖章节，而是把身份 SQL、准入拒绝、状态机后置条件、原父域上下文、BEGIN 后事务记录、会话格式、ACL、F2 helper、结构探针、NOTICE 事件、Runner/实例划分、网络隔离和 N5 守卫要求直接纳入对应原章节。
- M0 增加完整冻结前裁定清单；M1 使用固定 Node 镜像直接运行协议/编码向量，不依赖 M2 Runner；M2 运行 3 个结构探针和 1 个目录参照；M3 运行剩余 36 个业务实例；M4 CI 为独立的 40 实例执行批次。Runner 子集参数只用于直接 CLI，package 命令保持无参数；N5 job 三键守卫不增加 `timeout-minutes`；客户端禁用 SSL/pipeline/binary/驱动 query_timeout、connect 前 socket 监听、frozen lockfile/私有 hook 复查，以及 5B-M seed/head UUID 与 commit_probe VOID 返回边界均已写入。
- 当时状态：v0.4 **整合修订稿，待独立复核**，未冻结、未授权 M1–M4 实施。真实 PostgreSQL 事务矩阵执行数仍为 0/39；目录参照实测 0/1。没有修改运行时代码、CI、Migration、Schema 或数据库；没有连接业务/生产数据库。
 
## 2026-12-21 · B3-2 第五批 5B-4 v0.3 定向修订

- 修订输入基准：`eae6346196c604d0a2abb65f1d98fa346c1b4c0b`（包含 v0.2 两份独立审核报告）。
- [5B-4 实施拆分与文件边界方案 v0.3](../reviews/2026-12-21-B3-2-第二阶段第五批5B-4实施拆分与文件边界方案-v0.3.md) 已创建，初始提交 `1c89828c8b1c31a77e46dc0a3b505216eaf0aff2`，随后修订记录与章节顺序整理提交 `a2ec52e77af6d5dc657606437b0a1049dadf070e`，最终修订记录提交 `39601bc87c9c92e795593e24b1217f1e1850babf`。
- v0.2 双模型审核：GLM 为 P0/P1/P2/P3 = 0/0/6/8；DeepSeek 为 0/3/9/6。v0.3 以 v0.4 冻结合同为唯一事务语义依据，逐项回应身份 SQL、九表读取前后边界核验、事务状态机后置条件、P 角色/ACL、固定会话格式、E/F1/F2/C5/5B-M、M1 向量入口、40 实例分配、Docker 网络拓扑、N5 偏差及隔离守卫变异索引。
- 预算门禁已拆开：v0.3 设计冻结不再依赖尚未执行的真实负载测量；M1–M3 仅在本地固定容器受控执行，M4 的 CI timeout 和总预算仍必须以实测为依据。M2 执行 3 个结构探针 + 1 个目录参照；M3 执行剩余 36 个业务实例，合计 40 个唯一 PostgreSQL 实例。
- 仍待项目主人在冻结前书面裁定：5B-4 新入口命名、插入位置两项 N5 偏差；NOTICE 载荷序列化格式；结构探针映射；C3-release 次数记录规则及失败后是否继续独立实例。v0.3 §13 对原文冲突处作规范性覆盖，复核时须同时检查原条款与覆盖规则。
- 当前状态：v0.3 **待双模型独立复核**，未冻结、未授权 M1。真实 PostgreSQL 事务矩阵执行数仍为 0/39；目录参照实测 0/1。没有修改 v0.4 冻结合同、运行时代码、CI 或数据库；没有连接业务/生产数据库。

> 历史状态说明（2026-12-20）：5B-3 三个里程碑均已验收通过。该日记录的“5B-4 尚未启动、待整理实施任务”已由上方 2026-12-21 的 v0.3 修订记录更新；当前仍未冻结、未授权代码实施。

## 2026-12-20 · B3-2 第五批 5B-3 第三阶段最终验收

- 验收基准：`c8f30de85a703736070f0d6a022b78d9342216d1`。第三阶段第三里程碑已通过独立复核；[最终验收报告](../reviews/2026-12-20-B3-2-第二阶段第五批5B-3第三阶段最终验收报告.md) 已归档。
- [GitHub Actions #50638157388](https://github.com/is0612/yiling-space/actions/runs/50638157388) 五个 Job 全部成功。N5 最后一步实际执行 `yarn check:b32-5b3-docker`，日志出现 `5B-3 M3 MATRIX PASS fixtures=14 BYTE=126 SEMANTIC=126` 与 `5B-3 M3 PASS clean`。
- 14 组确定性场景夹具覆盖九表；BYTE、SEMANTIC 各通过 126 项场景判定。A6 BYTE v1、JSONB、MULTISET 专项分别通过 760、157、3,738 项检查。
- J/O/M/F2 集成、27 次读取、249 列核验、54 项跨实例比较及失败路径清理均通过。bpchar 拒绝路径收到 `SQLSTATE 22001` 后整体回滚并确认连接空闲。
- 连同此前已验收的第一、第二里程碑，5B-3 三个里程碑全部完成。**本结论不代表 5B-4 或第五批整体验收通过。**
- 本轮没有新增真实 SAVEPOINT、ROLLBACK TO、RELEASE 场景；没有连接业务/生产数据库，没有修改正式 Migration、Schema 或生产权限。

## 2026-12-20 · B3-2 第五批 5B-3 第三阶段第三里程碑

基准为 `a6bfe41f493614d6bfd5152fbf6d8fd187f2f511`。按批准的七文件范围实施。新增的场景验证全部使用确定性内存夹具。每个用例分别指定两侧快照、两种模式的预期差异集合和左右重数。每种模式核验 14 组 × 9 表，含固定报告结构、差异方向、重数和诊断摘要。

| 比较 | 夹具数 | BYTE 预期 | SEMANTIC 预期 |
| --- | ---: | --- | --- |
| S ↔ R | 1 | 恢复，相等 | 恢复，相等 |
| S ↔ L1 | 2 | 不变 / 同行从 1 增至 2 | 不变 / 同行从 1 增至 2 |
| S ↔ X1 | 1 | 消费、终结各增加 1，目标行替换 | 消费、终结各增加 1，目标行替换 |
| R ↔ L1 | 2 | 不变 / 主表减 1、备用表增 1 | 不变 / 主表减 1、备用表增 1 |
| V0 ↔ V | 2 | 无残留 / 六表各增 1 | 无残留 / 六表各增 1 |
| O ↔ M | 4 | JSONB 拼写、xid8、UUID、时间分别替换 | 拼写等价，三个身份字段分别替换 |
| O ↔ F2 | 1 | backendPid 改变，缺 1 多 1 | backendPid 改变，缺 1 多 1 |
| M ↔ F2 | 1 | 跨表移动，原表减 1、新表增 1 | 跨表移动，原表减 1、新表增 1 |

真实 PG 回归沿用第二里程碑首次读取基线。J 独立验证，O、M、F2 各自核验九表 83 列，三组配对合计 54 项，版本表 6 项必须相等，其余仅作私有诊断。bpchar 成功事务提交后重建临时表，独立拒绝事务收到 `SQLSTATE-22001` 后整体回滚并确认空闲。保留既有 5B-2 F2 回归，未新增保存点操作，也未验证 5B-4 真实事务语义。

N5 最后一步固定执行 `yarn check:b32-5b3-docker`，紧随原有 Reader 步骤。隔离守卫精确核对命令和步骤对象，覆盖删除、换序、条件、替换命令、吞错及生产资产误收。GitHub Actions 实测以本次提交关联的运行结果为准。

## 2026-12-20 · B3-2 第五批 5B-3 第三阶段第二里程碑

- 基准为 `b592bb9350dc8c5d77117123fbe4c61cf5cce772`。`node scripts/test-b32-5b3-docker.mjs --milestone-2` 退出码 0，详见[脱敏实测报告](../reviews/2026-12-17-B3-2-第二阶段第五批5B-3-A6类型化无损快照与多重集比较器实测报告.md)。
- J 独立黄金验证通过。O、M、F2 分别核验九张表、83 个存活列、物理删除列及完整 RowDescription。以首次完整读取为基线，三组配对完成 54 项双模式比较。版本表 6 项相等断言通过，其余八表仅作私有诊断。
- 8 个失败子进程均按预期以 1 退出。私有记录已删除，容器零残留。BYTE、JSONB、多重集、隔离守卫、ESLint 和语法检查通过。本轮止于第二里程碑，未接线 CI 或启动 5B-4。

### 第三里程碑本地实测

- `yarn check:b32-5b3-docker` 退出 0。Linux amd64 容器内核验 Node v22.23.5、PostgreSQL 16.15 固定镜像。BYTE 和 SEMANTIC 各通过 126 项夹具判定。完整入口也执行下列生命周期、黄金、预算、错误分类及清理检查。
- `node scripts/test-b32-5b3-docker.mjs` 及分别带 `--milestone-2`、`--test-failures` 的两次独立回归均退出 0。27 次读取、249 列核验和跨实例比较通过。8 个失败子进程均按预期退出 1，未知状态直接销毁实例。正常路径连接和私有记录已清理，三类容器均零残留。
- `scripts/b3-2-isolated/` 下使用 Node 分别执行 `test-a6-snapshot-codec.mjs`、`test-a6-jsonb-semantic.mjs`、`test-a6-multiset.mjs`，均退出 0。检查数分别为 760、157、3738，固定拒绝数分别为 325、101、52。`test-a6-jsonb-golden.mjs` 和其 `--test-redaction` 模式均退出 0，18 组比较、7 个接受边界、23 个拒绝、3 个脱敏子进程通过，冻结摘要一致。
- `node scripts/test-b3-2-migration-isolation.mjs` 退出 0，拒绝 107 个工作流变异、17 个文件系统变异及 13 个文本资产夹具，另验证链接迁移和 Runner 误入生产资产。四个脚本 ESLint 和 Node 语法检查通过。七个变更文件隐私检查通过。全仓 `yarn check:privacy` 退出 1，唯一命中是未改动的冻结方案第 336 行全零微秒小数，未调整隐私规则或冻结文件。

## 2026-12-20 · B3-2 第五批 5B-3 第三阶段第一里程碑

- 实施基准为 `b55ecd55af74a2e0235d7792d0b231a0a219d291`。新增[独立 Runner](../../scripts/test-b32-5b3-docker.mjs)，在隔离守卫的 `isolatedFiles` 中登记。此次仅验证生命周期，后续场景矩阵和 CI 接线另行实施。
- 在 Docker Engine 29.9.2 的 Linux amd64 容器中核验 Node v22.23.5、Yarn 1.22.22、pg 8.23.1、pg-protocol 1.16.1 及锁定镜像。一次性 PostgreSQL 16.15 使用 UTF8/C、2MB 栈限制和 tmpfs，宿主端口仅绑定回环地址。数据库客户端共享该实例的网络命名空间。
- `node scripts/test-b32-5b3-docker.mjs` 退出码 0。复用 B0 置备，核对容器归属、集群标识、数据库 OID、随机标记、角色成员关系和连接身份。已实测随机 schema 的临时授权、撤权、删除、会话关闭和容器销毁。
- `node scripts/test-b32-5b3-docker.mjs --test-failures` 退出码 0。启动失败、重复认领、数据库 OID 不匹配、查询回执超时、未处理的 Promise 拒绝、未捕获异常及客户端错误七个子进程均以 1 退出。固定错误类别和清理结果符合预期。回执超时后直接销毁实例。最终两类容器均为零残留。
- 隔离守卫、两个脚本的 Node 语法检查及 ESLint 均通过。公开输出只含固定测试状态、错误类别和清理结论。

## 2026-12-19 · B3-2 第五批 5B-3 双模式多重集比较器

- 实施基准为 `0b217c81c5c8d7d5283b107312657192bb2701e0`。按冻结方案 §8 新增[比较器](../../scripts/b3-2-isolated/a6-multiset.mjs)与[本地专项测试](../../scripts/b3-2-isolated/test-a6-multiset.mjs)，在隔离守卫中登记两项资产。
- 比较器逐表独立排序和归并两种行键。BYTE 保留完整行帧，SEMANTIC 仅替换非空 JSONB 的载荷及长度。表索引从 0 开始，跨实例比较编号使用冻结表名。净差由 `netMultiplicity(entry)` 按右侧重数减左侧重数计算。SHA-256 只用于定位差异。
- 专项通过 2,170 项检查，其中 31 项验证固定错误类别。覆盖重数变化、跨表移动、语义等价、SQL NULL、资源边界、失败脱敏及 `E_INVARIANT` 反例。BYTE 回归 746 项、JSONB 语义回归 157 项、隔离守卫、ESLint 和 Node 语法检查均通过。
- 本轮使用本地合成快照。当前复核范围为独立比较器，后续 N5 集成和 5B-4 另行授权。

## 2026-12-19 · B3-2 第五批 5B-3 第二阶段第一部分收尾

- 验收证据基准为 `4be6e3adbd7b9346174e1c5b8c08a57397fcb348`。5B-3 第一阶段已验收，第二阶段第一部分的 JSONB 语义模块代码实施完成。
- `node scripts/b3-2-isolated/test-a6-jsonb-semantic.mjs` 退出码为 0，157 项检查通过，其中 101 项验证了固定拒绝类别。
- PostgreSQL 16.15 独立校准和最终黄金测试分别使用一次性实例，退出码均为 0。两轮各通过 18 组比较、7 个接受边界和 23 个拒绝向量。本地语义比较结果与 PostgreSQL 一致，两轮 manifest SHA-256 均匹配冻结值 `532d1829d2fbba20764a3a6bd5967766d9f2f71d57cc20f41f891e2f099f9b5f`。两轮结束后均核实数据库容器和客户端容器已销毁。
- 同一基准补测 `node scripts/b3-2-isolated/test-a6-jsonb-golden.mjs --test-redaction`，退出码为 0。未处理 Promise 拒绝、未捕获异常和合成 `pg.Client` 错误事件三项隔离测试均通过。故障子进程按预期以非零码退出，输出仅含固定状态和错误类别。补测结束后确认无一次性数据库容器或客户端容器残留。
- 同一基准补测 `node scripts/b3-2-isolated/test-a6-snapshot-codec.mjs`，退出码为 0。第一阶段 BYTE v1 回归通过 746 项检查，其中 313 项验证了固定拒绝类别。
- [Actions #50338827702](https://github.com/is0612/yiling-space/actions/runs/50338827702) 对应该基准，五个 Job 全部通过，分别为 Windows 安装引擎、生产 Docker 镜像与隔离资产检查、B3-2 N5 一次性 PostgreSQL、`validate` 和全新 clone 安装。
- 第二阶段第一部分待 GPT 最终验收。BYTE / SEMANTIC 双模式多重集比较器列为下一项任务，尚未启动。

## 历史概述

> 2026-12-16 · 隐私门禁历史误报修复已合并 main：PR #52 / 合并提交 `bd05b137b8d5153795d77321fd3de61b0f3e8d20`，Actions #1626 五个 Job 全部通过。18 个精确 PostgreSQL 技术常量白名单与扫描器回归测试已生效；未放宽未登记号码拦截、昵称黑名单或原扫描范围。详见[修复记录](../reviews/2026-12-15-隐私门禁历史技术常量误报修复.md)。

> 2026-12-16 · B3-2 第二阶段第五批 5B [v0.4 定向修订稿](../reviews/2026-12-15-B3-2-第二阶段第五批5B-SAVEPOINT-RELEASE实施方案-v0.4.md) 已冻结并继续作为唯一实施合同。5B-1 V01–V14 在 `Node v22.23.5 / linux / x64` 连续两轮通过；DeepSeek 最终独立复核通过（P0/P1/P2 均 0，P3 5 项非阻塞）。[实测报告](../reviews/2026-12-15-B3-2-第二阶段第五批5B-1回环协议实测.md) 与[最终独立复核](../reviews/2026-12-16-B3-2-第二阶段第五批5B-1回环协议实测最终独立复核.md) 已入库。PR #51 已通过完整 CI（Actions #49700255206，五个 Job 全部通过）并合并 main，合并提交 `6886869d38f5fe7ef6c0812b618e74349681549a`。5B-2 A6 Reader 第一轮 DeepSeek 审核 `fdabb544` 为 P0/P1/P2/P3=0/4/7/4；GPT 修订 v0.2 后，第二轮窄复核 `ff8bc478` 为 0/0/8/4，四项 P1 全部关闭。GPT 已形成 [5B-2 实施方案 v0.3](../reviews/2026-12-16-B3-2-第二阶段第五批5B-2-A6九表Reader实施方案-v0.3.md)，DeepSeek 最终独立复核报告提交 `b6f1aa23`，P0/P1/P2/P3=0/0/0/0，建议仅授权 5B-2。项目主人于 2026-12-16 授权 5B-2。[修复版 Actions](https://github.com/is0612/yiling-space/actions/runs/49797271076) 五项通过。A6 九表 Reader 已实施并在 PostgreSQL 16.15 实测，项目主人已受限保存原始证据，本次移除公开上传步骤，三份历史 Artifact 均已由项目主人下载至受限本地存储、核对 ZIP SHA-256 后删除，Actions #49999631188 五个 Job 全部通过且 Run Artifact 列表为空。项目主人于 2026-12-17 08:57 明确宣布 5B-2 正式验收通过；历史收尾报告保留原始结论，不反向改写。5B-2 已由项目主人于 2026-12-17 08:57 正式验收通过。5B-3 v0.1 双模型审核不通过；v0.2 经 GLM 第一轮针对性复核为有条件通过（P0/P1/P2/P3=0/0/4/6），v0.1 两项共同 P1 已关闭。GPT 已交叉核对四项 P2，项目主人明确选择不改变行键规则的方案 A。勘误 v0.1 经 GLM 第二轮复核为有条件通过（P0/P1/P2/P3=0/0/0/6），四项 P2 全部关闭；GPT 已将 N-1 至 N-6 一次性整合为勘误 v0.2，并完成最终交叉复核，未发现新的 P0/P1/P2；项目主人于 2026-12-18 正式同意冻结 5B-3 v0.2 原件与勘误 v0.2，未授权代码实施。第 336 行小数补零示例已由项目主人确认是扫描器误报，不属于实际隐私问题。5B-3 代码实施尚未授权。

> 2026-12-15 · B3-2 第二阶段第五批 [5A ORDINARY UPDATE / DELETE 隔离实测](../reviews/2026-12-15-B3-2-第二阶段5A-ORDINARY-UPDATE-DELETE隔离实测.md) 本地和远程 N5 均通过。[Actions #1605](https://github.com/is0612/yiling-space/actions/runs/49449546847) 因全仓隐私门禁失败，整体未通过。5A 已获 GPT 独立复核通过。

> 2026-12-18（北京时间）· 第四批历史进度。B3-2 第二阶段第四批 [ORDINARY 完整事务链隔离实测](../reviews/2026-12-14-B3-2-第二阶段ORDINARY完整事务链隔离实测.md)、最终证据补充及 GPT 独立复核均已通过。提交 `975197d4` 的 [Actions #49335998417](https://github.com/is0612/yiling-space/actions/runs/49335998417) 中，N5、Windows 安装引擎、生产 Docker 检查、全新 clone 安装均通过。`validate` 因全仓隐私门禁失败（353 处、45 个文件），共享 `test:all` 未执行。本次验收仅覆盖第四批 ORDINARY 隔离验证。第二阶段 DDL 尚未冻结，正式 Migration、第二阶段第 2 批和生产环境接线均未授权。[此前设计记录](#b3-2-ddl-v018)

> W5 历史记录。B3-2 第二阶段 DDL v0.15 的 W5 双模型独立复核已完成，Codex GPT 与 DeepSeek 均对同一 SQL Blob `baf435202d0e592172955137d72f17eb46fcdbb4` 判定不通过；原始评级分别为 0/6/11/2 与 0/2/10/4。统一裁定归并 9 项 P1 根因，v0.15 不冻结，已启动 v0.16 文档修订。W5 归档提交 `0ea5de0a0459610cc255dbe5e7af171edb688eff`；统一裁定文档提交 `2d5d5962eee8d2eb5581ae8060186860ebb47071`；v0.16 基线提交 `317b48f766d8c47a875c45ebbcc9fbe81f103b9b`；W5 台账更新提交 `e67b3ee853eb69750ce91019ce96071c97388556`；v0.15 历史基线状态更新提交 `4ebf97af3f32d464259fa59bb284b0ba5f1e4b22`。A2/A5/A6 的 PG16.15 实测仍为 0；不连接业务库、不执行 DDL/DML、不授权第二阶段第 2 批。
>
> 前版记录：2026-12-12，B3-2 第二阶段独立 DDL v0.2 修订稿已更新到 main（起始代码/设计基准 `c5ff11ca`；DDL v0.2 初始创建提交 `236fa618`；P1-05/06 裁定修订分别提交 `0bf320ee` / `8b517200`；精确 SQL 附录 v0.1 创建/修订提交 `4c549889` / `dc462128` / `4934d9a3` / `e2aee821`；DDL 主文链接与第二批空表前置顺序更新提交 `80076ce3` / `aa769750`；函数与触发器 SQL 附录 v0.1 创建及主文链接提交 `4403300d` / `f70f51b8`；函数附录 v0.2 创建/修订及主文链接提交 `9f388efc` / `15efcc6c` / `7acb703b`；v0.3 创建/修订及主文链接提交 `a73bf4c7` / `eb746607` / `7d7422da`；v0.4 创建及主文链接提交 `cf0b886b` / `baeb7433`；v0.5 创建/修订及主文链接提交 `e04b72f8` / `27e61a8c` / `b0f79d8a` / `8ca9fa2e`；v0.6 创建/修订及主文链接提交 `2c9dd0b3` / `bede1eb3` / `9f4aa842` / `2ff5b958`；v0.7 创建/修订及主文链接提交 `f3b09c10` / `52d867fe` / `98235452dd531f499d46a22cf802c40d713fbe13`；v0.8 创建及主文链接提交 `68be3898`；v0.9 创建提交 `f9c2005e`；v0.10 创建提交 `1ff877da`；v0.10 主文引用更新提交 `7f79891a`；synthetic finalizer 调用图收尾提交 `e3fc2710`；finalization 唯一写入点与 statement-level 变更边界修订提交 `bfa3b3c8`；proof deferred commit gate v0.11 创建提交 `9c1b8ef1`；主设计稿引用更新提交 `0e90831a`；进度记录提交 `383e8605`）。v0.2 已整合两份 DDL v0.1 审查的 P1/P2 修订及六项 P3 冻结要求，P1-04 已按项目主人裁定纳入；已新增精确 SQL 附录 v0.1，覆盖两张既有表 ALTER、七张新增表 CREATE、PK/UNIQUE/CHECK/FK、索引、表 ACL 与 Prisma 候选。当时函数与触发器 SQL 附录为 v0.11，登记 12 个固定入口；已完成 4 个 ORDINARY 固定入口函数体、1 个内部 helper 和 8 个触发器函数体，共 13 个函数体、10 处触发器绑定。新增的 proof deferred commit gate 为 W-owned SECURITY DEFINER，通过唯一 AFTER INSERT、FOR EACH ROW、DEFERRABLE INITIALLY DEFERRED 约束触发器执行；按 v0.19 §3 七步顺序检查身份/phase、MANAGEMENT_C 来源、空 plan、sealDigest、plan/consumption/finalization 双向集合及真实最终像，只读、不补写证据。尚未完成 MANAGEMENT_C 八个固定入口函数体、operations BEFORE INSERT/窄 UPDATE 守卫、五张证据表 statement-level UPDATE/DELETE/TRUNCATE 不可变守卫、version registry 不可变守卫、完整函数/触发器/ACL manifest 和最终 drift allowlist。P1-05 已选择方案 A，授权范围仅限预冻结 A07 预算可行性测量；候选 Runner、精确镜像和 probe-manifest 尚未齐备，测量未执行；P1-06 三项时间样本修订已获主人确认并纳入 v0.2，待独立复核与后续 A10/A11 实测。DDL 未冻结，PostgreSQL 16.15 实测 0 项，A1–A7 未执行，第二阶段第 2 批未授权。
> 代码进度基准：`main` / `e6ec8d0`（2026-12-01；用于核对「显式能力命令」条目引用的代码事实，其余历史条目的最近巡检仍是 2026-11-24 的 `a6f996c`）。**UI 条目的核对基准是 `main` / `7c5f4f1a`（2026-12-07，最后一笔 UI 代码提交）**；同日复核时 HEAD 为 `2430cf0a`，与 `origin/main` 一致，`7c5f4f1a` 之后只有文档提交，代码未变。UI 条目只覆盖 B5 系列与 GitHub Actions 现状，其他条目没有按这个提交重新巡检。
> 本轮复核补充基准 `7dc3c0b`，上一轮读模型源码核对基准 `bfab2d5`。其他历史基准见各轮记录。
> 本文是项目当前进度的单一入口。状态以已提交代码、测试报告和 GitHub Actions 实际结果为准；工程测试通过不等于真实渠道与长期语义质量验收通过。

## 2026-12-15 · B3-2 第二阶段第五批 5B 实施

- v0.4 已冻结，授权基准为 `157e38b883ac8a12f2d9286d1f82211e7397e715`；当时的 5B-1 实施分支 `codex/b3-2-5b-infrastructure`，不直接修改 `main`。设计合同 v0.4 保持只读，不在实施分支改写。
- **5B-1 协议验证完成：** 最终探针 Blob `464e2bef0117361a681791c043cae042383e34e3` 在 `Node v22.23.5 / linux / x64` 连续两轮通过 V01–V14。每轮 30 个命令周期、41 次写入、69 条 Parser 消息；17 次拒绝均无新增 query/push/write。真实扩展查询五写均返回 false，仅派发一条命令；正常关闭与不可逆强断各 7 例。使用真实 `pg.Client`、回环 `net.Socket`、`pg-protocol` Parser 与驱动队列观察。详见[逐向量实测报告](../reviews/2026-12-15-B3-2-第二阶段第五批5B-1回环协议实测.md)。
- **最终独立复核通过：** DeepSeek 对同一最终探针和实测报告给出通过结论，P0/P1/P2 均为 0，P3 为 5 项非阻塞证据完善建议。未要求重开冻结合同或重做协议向量。详见[最终独立复核报告](../reviews/2026-12-16-B3-2-第二阶段第五批5B-1回环协议实测最终独立复核.md)。
- main 的 Actions #49614818817 五个 Job（Windows、Docker、全新 clone、N5 PostgreSQL、validate）全部通过；同步 main 后的 PR #51 Actions #49700255206 五个 Job 全部通过，已于 2026-12-16 合并，合并提交 `6886869d38f5fe7ef6c0812b618e74349681549a`。5B-1 实施代码已进入 main。
- 5B-1 收尾时，A6 仅完成方案工作，PG16.15 保存点场景实测为 0 项。随后获批的 5B-2 已实测 O、M 和 F2 首次 `f_check`，未执行正式 Migration，未连接业务库或生产库。


## 2026-12-18 · B3-2 第五批 5B-3 第一阶段 JSONB 深度校准

- 以 `747b2eef591f56ef0fccde1f8cc20e44923eedf1` 为基准，按方案 v0.2 §9.3 和勘误 v0.2 N-5 执行 `A6_JSONB_DEPTH_CALIBRATION`。实测支持 [BYTE 扫描器的现有限值](../../scripts/b3-2-isolated/a6-snapshot-codec.mjs#L112)，私有黄金参数已冻结，待 GPT 独立复核。
- 使用 [一次性实例模块锁定的镜像](../../scripts/b3-2-isolated/disposable.mjs#L7) 创建三个独立的 PostgreSQL 16.15 集群。逐轮核验镜像、集群和会话身份、UTF8/C、栈配置、回环连接及 tmpfs。探测客户端使用 Linux x64、Node v22.23.5 和 pg 8.23.1。
- 对纯数组、纯对象、数组起始交替嵌套和对象起始交替嵌套，在只读事务中使用参数绑定的单值模板，从一层开始倍增、二分，再复测相邻边界。三轮共 432 次探测，接受和拒绝边界、返回形态及错误类别均可重复。每轮均核验了探测客户端与数据库容器的销毁。
- 私有记录 SHA-256 为 `93c662b8a786b42ad1655071765e2cefb8a3c9e1b5c679afb7319a2ae6d356d4`。具体参数、测量序列及输出摘要仅保存在受限的本地黄金参数记录中。本次证据范围为深度校准，最终 J 黄金验收另行执行。

## 2026-12-18 · B3-2 第二阶段第五批 5B-3 设计冻结

- GLM 第二轮独立复核报告提交 `fa9d82ae2310ecd17415cd2cb5cbb4bfbcb6b824`，报告 LF Blob `0416064a320d46e4b45ec775121e80d61c77b247`；审核对象为勘误 v0.1 Blob `4703bbcebc5a2036b9ccaf30fe42edf879671d15`，复核基准提交 `262facead7683334d28445e4cfa711eaf4979477`。结论有条件通过，P0/P1/P2/P3=`0/0/0/6`；上一轮四项 P2 全部关闭，N-1 至 N-6 均为非阻断 P3。
- GPT 独立交叉复核认为 N-1 至 N-6 均有实际依据，可在一次勘误修订中收敛；项目主人同意一次性整合，不再安排第三轮 GLM 全篇复核。
- 已新增 [5B-3 v0.2 勘误 v0.2](../reviews/2026-12-18-B3-2-第二阶段第五批5B-3-A6类型化无损快照与多重集比较器实施方案-v0.2-勘误-v0.2.md)，创建提交 `2b65b0447fcb9f45dd84098a2acfd200a2bf0a14`，基准标签与误报归属精度修订提交 `1a989c7dd1a2e5ca1a7fdbe4f74f2bf2e5696846`，跨实例测试 ID 固定提交 `3f950dc1361b5131efb68f28002896f50881626b`；GPT 最终交叉复核输入 LF Blob `ff8b56c26386f16e8a44d5c3ceceb459499c9012`；复核状态记录提交 `d7aeea9e197ff4beaf660b16e6371330f56c98b4`，LF Blob `17e28ad3963ce7a6f20c477cf68396f959fbfb18`。
- 勘误 v0.2 一次性吸收 N-1 至 N-6：独立 pg.Client 会话契约、只读事务与 pg_temp bpchar 探针、模板白名单反向测试、两套目录逐列交叉核对、O/M/F2 三组固定配对与首次快照时点、5B-3 Runner 异常/客户端事件脱敏、J SQLSTATE 预登记与边界校准分层、manifest 只存摘要/哈希而不保存 JSONB 原文。
- **隐私扫描器误报裁定：** 项目主人已人工检查 v0.2 原件第 336 行，确认六位小数补零示例是正常时间格式说明，属于扫描器误判，不构成实际隐私问题、数据泄露或隐私违规。未修改原件、未扩大数字白名单、未修改隐私门禁；CI validate 若因该命中失败，只记录为已确认的扫描器误报，不描述为真实隐私违规。
- 勘误 v0.2 仅新增设计文档；未修改 v0.2 原件、冻结合同 v0.4、5B-2 已验收代码、Workflow、package scripts、正式 SQL、Migration、Prisma Schema 或数据库；未启动 PostgreSQL、未连接业务/生产数据库。5B-3 代码实施仍未授权，5B-4 未启动。
- GPT 已完成勘误 v0.2 最终交叉复核，未发现新的 P0/P1/P2 或与 v0.2、v0.4、5B-2 已验收边界的冲突；建议冻结 5B-3 设计方案。设计复核通过不自动构成代码实施授权。
- **项目主人正式冻结（2026-12-18）：** 明确同意冻结 5B-3 方案，但暂不授权代码实施。冻结输入为 v0.2 原件（LF Blob `259b2e87fcd4ae4913405c97e0382a3fa6fd8b81`）与勘误 v0.2（冻结状态记录提交 `34bbed0cdac56a9b215b8ff0c686ee55c064d771`，LF Blob `c63c153d61312ec7dbb49685f6e2ec1ec34ef592`），按勘误第 1 节的优先规则配套执行。技术条款未修改；5B-3 PG16.15 实测尚未开始，5B-2 保持已验收状态，5B-4 未启动，等待独立的代码实施授权。


## 2026-12-17 · B3-2 第二阶段第五批 5B-3 A6 类型化快照与多重集比较器方案审核

- 5B-3 v0.1 方案基准 `20fc4be9181c00c5ae62b1a34a988d9515976f71`，LF Git Blob `82eb942e052334e04bd501ba77b7a37e1bb08969`。
- GPT 独立审核报告提交 `bec94b914dda0bf5ea50b1555251f2dd11214c23`，原始评级 P0/P1/P2/P3 = `0/2/7/6`；GLM 独立审核报告提交 `47a3af2b079ab785fce5eca938907d9bfdb04b3e`，原始评级 `0/2/6/4`。两份均判定不通过；均为静态审核，未启动 Docker、PostgreSQL 16.15、A6 Reader 或场景矩阵。
- 两份报告共同阻断项为 JSONB 语义比较未接入快照/多重集比较，以及九表 83 列映射未冻结、缺少真实 PG16.15 目录与 Reader 端到端验收。
- 双模型统一裁定与 v0.2 修订任务书已提交：[`5B-3 双模型独立审核统一裁定与 v0.2 修订任务书`](../reviews/2026-12-17-B3-2-第二阶段第五批5B-3-A6类型化无损快照与多重集比较器双模型独立审核统一裁定与v0.2修订任务书.md)，创建提交 `46cf429bda920495113170e581cfd3b274ccc79a`，补充 83 列可空性闭集、JSONB/numeric 与 bytea 转义细节的修订提交 `f44d899fe6f5446e955ded849ef7c9a8cf977b00`。
- 当前只进行 v0.2 文档修订与一次针对性独立复核；未授权代码、Workflow、package scripts、正式 SQL、Migration 或 Prisma Schema 修改，未连接数据库。v0.4 冻结合同保持不变，5B-4 尚未启动。
- **项目主人设计裁定：** 已明确同意 BYTE 严格字节模式与 SEMANTIC JSONB 语义模式并存。BYTE 保留原始快照全等；SEMANTIC 对非 JSONB 字段仍逐字节比较，仅对 JSONB 按 PostgreSQL 16.15 jsonb = jsonb 语义比较；两者不得互相替代。
- **v0.2 文档已起草并提交：** [5B-3 A6 类型化无损快照与多重集比较器实施方案 v0.2](../reviews/2026-12-17-B3-2-第二阶段第五批5B-3-A6类型化无损快照与多重集比较器实施方案-v0.2.md)，首次创建提交 `21ba59ee6feeec6bcecf243df7c2b6f481df929c`，结构清理提交 `0762441e92fe3a3beac6c13d445613f3d8dc1f53`，后续精度修订提交 `f761c8341a0e65361236fd671394b5a28b3d54be`、`5e0ef02a3c0497159560c985ac95b2c97859e586`、`27bf662e1de843fd9f5171b244ec7af833f150eb`、`17e801e0f9b04fe1c8982e89cbd5781dffae49ed`、`a18b5518e53ed2d27d3b210c8b4735b4f6885933`；当前 LF Blob `259b2e87fcd4ae4913405c97e0382a3fa6fd8b81`。
- **v0.2 修订范围：** 已写入 BYTE/SEMANTIC 场景模式矩阵、83 列逻辑序/物理 attnum/type_tag/OID/typmod/nullable/collation/format 映射、proof dropped attnum 6、RowDescription 全字段绑定、PG16.15 JSONB 黄金向量、双模式多重集算法、1 MiB 接收预算与 1,061,540 字节编码预算、固定解码错误码、N5 文件闭集和隐私边界。
- **当前边界：** 本轮只修改 v0.2 方案与 PROJECT_PROGRESS.md；没有修改代码、Workflow、package scripts、SQL、Migration 或 Prisma Schema，没有启动/连接数据库。v0.4 冻结合同不变，5B-4 未启动。下一步为 GLM 针对性独立复核；通过前不授权实施。


## 2026-12-18 · B3-2 第二阶段第五批 5B-3 v0.2 独立复核与勘误

- GLM 对 5B-3 v0.2 做完针对性独立复核，报告提交 dbbee5af83a1776716aa2631cac2523586ea9400，报告 LF Blob 2ee21ad7c421790a0f42b7502a51734d39df2150。结论有条件通过，P0/P1/P2/P3=0/0/4/6；v0.1 两项共同 P1 均已关闭。复核基准为 86ec634174cc55c203e6b636b5d4880cd2e67a6e，方案 v0.2 LF Blob 为 259b2e87fcd4ae4913405c97e0382a3fa6fd8b81。
- GPT 已独立交叉核对 GLM 报告所列四项 P2，确认执行通道、BYTE JSONB 校验边界、跨实例比较标准和断言脱敏均有实际依据，且可通过短勘误收敛，不需重写 v0.2。
- **项目主人裁定 P2-3 采用方案 A：** O/M/F2 跨实例完整九表 BYTE / SEMANTIC 比较仅作诊断；不增加字段投影、不忽略动态字段、不改变行键。只有 b3_2_version_registry 必须在两种模式下跨实例相等。S/X1/R/L1/V0 同实例比较要求保持不变。
- 已新增 [5B-3 v0.2 勘误 v0.1](../reviews/2026-12-18-B3-2-第二阶段第五批5B-3-A6类型化无损快照与多重集比较器实施方案-v0.2-勘误-v0.1.md)，创建提交 dea47bfdcd8b3408d5ce9c0699079b1ef6dc92e3，Markdown 格式修正提交 a82d11b5758262be98a7a5fe0ad23c2fd0686cdf，查询形态与模板归属精确修订提交 dd65d40658e54d9e5f617e16879a1edbb584577b。勘误补充固定 pg.Client 目录/类型/J 查询通道、BYTE JSONB 仅做 UTF-8 与严格 JSON 语法校验、跨实例方案 A、失败脱敏，并吸收六项 P3 精度修订。
- 勘误与 v0.2 原件配套阅读，不修改 v0.2、冻结合同 v0.4、5B-2 已验收代码、Workflow、package scripts、正式 SQL、Migration 或 Prisma Schema。当前状态为待 GLM 对勘误做窄范围复核，再由 GPT 交叉复核；两轮通过后仍须项目主人明确授权，方可实施 5B-3。
- GLM 报告提交时完整 check:privacy 被跳过，原因是 v0.2 §6.4 的六位小数补齐示例触发既有数字扫描规则；新报告单文件检查通过。此项是独立的扫描器误报，未加入数字白名单，也未由本勘误宣称修复，需另行处理。
- 本阶段未连接或启动 PostgreSQL，未修改代码/Workflow/package scripts/SQL/Migration/Prisma Schema，未执行正式 Migration；5B-4 未启动。


## 2026-12-17 · B3-2 第二阶段第五批 5B-2 A6 九表 Reader 收尾复核

- 初版 `3c5a3913bb9154a1273c19840902f7e3a1886f53` 的 [完整 Actions 与 N5](https://github.com/is0612/yiling-space/actions/runs/49774436572) 均通过。GPT 独立代码复核随后指出三项 P1（代次检查晚于派发、缺少独立 SQL 模板授权、背压未阻止下一周期）和三项 P2（F2 最终 ACL 证据不足、未上传 N5 清单、进度未同步）。
- 已推送的修复提交 `8df618e3a422bd9701d8e59e9b73b7ffb835830c` 在 query 前核身份、模板和绑定，等待对应 drain，分阶段交叉核对镜像 ACL 与有效权限。该版 N5 按运行、尝试和提交区分 Artifact，始终尝试上传三个完整合成证据清单和对应 SHA-256。
- 修复后开发验证通过 57 个真实回环向量，含 11 个派发前零调用、零入队、零写入反例。独占 PostgreSQL 16.15 的 O、M、F2 三链路通过，另三次故意残留 helper EXECUTE、schema USAGE、列 SELECT 均被预期断言拦截。已核销毁。
- 修复代码随进度提交 `45b41b7fb0fa3bcb5fcf19acd778186782c6b48e` 进入远程 main。下表区分方案复核报告、初版实施与定向修复。方案阶段的 N5 未包含 A6 Reader 实测。

| 阶段与 Workflow Run | N5 PostgreSQL | 全新 clone | Windows 安装引擎 | 生产 Docker | validate |
| --- | --- | --- | --- | --- | --- |
| 方案报告 [Actions #49755051313](https://github.com/is0612/yiling-space/actions/runs/49755051313) | 通过 | 通过 | 通过 | 通过 | 通过 |
| 初版 [Actions #49774436572](https://github.com/is0612/yiling-space/actions/runs/49774436572) | 通过 | 通过 | 通过 | 通过 | 通过 |
| 修复版 [Actions #49797271076](https://github.com/is0612/yiling-space/actions/runs/49797271076) | [通过](https://github.com/is0612/yiling-space/actions/runs/49797271076/job/153419890095) | 通过 | 通过 | 通过 | 通过 |
| 进度更新 [Actions #49984225712](https://github.com/is0612/yiling-space/actions/runs/49984225712) | 通过 | 通过 | 通过 | 通过 | 通过 |
| 本次修改前 [Actions #49985358370](https://github.com/is0612/yiling-space/actions/runs/49985358370) | 通过 | 通过 | 通过 | 通过 | [隐私门禁失败](https://github.com/is0612/yiling-space/actions/runs/49985358370/job/154076028167) |
| 关闭公开证据上传 [Actions #49999631188](https://github.com/is0612/yiling-space/actions/runs/49999631188) | 通过 | 通过 | 通过 | 通过 | 通过 |

- PG16.15 已实测正式 O 同连接读取未提交 proof、真实 M 的 seed 与未提交状态转换、F2 镜像首次门检查及回退和释放，三组顶层回滚后 V=V0。未实测 F2 ordinal 2 追加及第二次 COMMIT 拒绝，5B-3 和 5B-4 完整矩阵均未启动。
- 收尾独立复核指出公开归档范围与进度记录两项 P2。项目主人确认已将 Artifact #16999611375 的完整 O、M、F2 证据备份至受限本地存储，ZIP SHA-256 与原件一致（`ea76e67a6f908419dfa3eb8f3306a3b74ac2e99a6e748be5cff3f7e7e30589ab`），并已删除该 Artifact、通过 API 确认不存在。原 Run 页面复查已不再列出该项。
- 另两次运行沿用了旧上传配置。项目主人已将进度更新 `6a0d7de9` 对应的 Artifact #17083863392、迁移规划 `17978e42` 对应的 Artifact #17085665099 下载至本地，并分别核对 ZIP SHA-256 与 GitHub 原始摘要一致（`b0f5c45ebc691b243268c846ec1b40b611e61fc9c6121c774be8679ba4b5e05a`、`5882a538f601c1543b9674eb170d018c75c0e49e4f1eea5ea29037dcd32d5e48`），随后删除两份 Artifact。此前 Artifact #16999611375 的本地备份及校验值为 `ea76e67a6f908419dfa3eb8f3306a3b74ac2e99a6e748be5cff3f7e7e30589ab`，亦已删除云端副本。
- 提交 `b0e8346bd3ba30247584e61ef9813473f2288778` 关闭 N5 完整证据公开上传，保留 O/M/F2 证据生成、校验和 N5 PostgreSQL 16.15 验证；测试守卫要求 N5 Job 步骤精确匹配，并以反向夹具拒绝上传 Artifact、替代发布 Action、缓存外传及公开路径等变更。Actions #49999631188（1656）五个 Job 全部通过，Run Artifact 列表为空；截至本次核查，仓库 Actions Artifact 总数为 0。
- 历史完整证据由项目主人保存在非公开本地目录；未来 CI 仍在一次性 Runner 临时目录内生成并校验 O/M/F2 完整证据，不向公开仓库、Artifact 或公开日志输出完整内容。N5 验证及公开证据边界修复已通过本次独立复核。

### 初版开发记录

- 项目主人于 2026-12-16 明确授权 5B-2。基准 `173c0c618e6201432b6df70cc597a32145521aae`，七项冻结输入与最终复核报告重核一致。下方方案段保留授权前的历史记录。
- 本地新增协议观察器、同源装配器、Reader 验证和专用 Docker Runner，接入 N5 及迁移隔离守卫。R2 §2.2.1 引用的精确 SQL 附录按固定片段登记。未修改共享探针、置备模块、正式 SQL、Migration、Prisma 或生产代码。
- 开发诊断采用 Linux x64 Node v22.23.5、pg 8.23.1、pg-protocol 1.16.1。真实回环 40 个向量符合预期，其中 27 个未知结果均未再派发、入队或写入。Windows 宿主负责一次性容器置备，Linux Node 在各自容器网络内执行 Reader。三套独占 PostgreSQL 16.15 的 UTF8/C、身份和销毁检查通过。
- Reader 实现与目录、权限闭集、同连接未提交读取、原始输出结构四项均取得本地开发结果。正式 O、M 分别核九个 Reader，F2 核九个镜像 Reader。授权前、直接表访问和撤权后共收 O、M 各 27 次及 F2 32 次预期拒绝。F2 首次 f_check 收齐 14 条事件，门与 helper 各进入和完成一次，X、R、L1 均等于 S，三组顶层回滚后 V=V0。
- 上述初版开发诊断独立于后续 CI 和代码验收。未执行 ordinal 2 追加、第二次 COMMIT 拒绝或 5B-3/5B-4 场景矩阵。

## 2026-12-16 · B3-2 第二阶段第五批 5B-2 A6 九表 Reader 方案

- 第一轮 DeepSeek 独立审核报告提交 fdabb544a000ef2bcb5602e07729b2724cfa3d99，P0/P1/P2/P3=0/4/7/4。GPT 修订 v0.2，保留 v0.4 冻结合同完整 F2 镜像构型，不采纳 Reader-only 缩减。
- v0.2 第二轮窄范围独立复核报告提交 ff8bc4780b9d3ecc86d663eef4dd3219ea7a3b7d，P0/P1/P2/P3=0/0/8/4；上轮四项 P1 全部关闭，仍有 8 项 P2 和 4 项 P3 需要收敛。
- GPT 修订 [5B-2 A6 九表 Reader 实施方案 v0.3](../reviews/2026-12-16-B3-2-第二阶段第五批5B-2-A6九表Reader实施方案-v0.3.md)，方案提交 c5c251d84c3251207b74dee6f369713e27cd94cc，LF Blob 29d6c6c3e7c2a7e9ad41218e52e303a03542f64c。
- DeepSeek 最终窄范围独立复核报告已提交 b6f1aa23e4d38d1e567a8433572f6e2c683c795f：[复核报告](../reviews/2026-12-16-B3-2-第二阶段第五批5B-2-A6九表Reader实施方案v0.3独立复核.md)。结论通过，P0/P1/P2/P3=0/0/0/0；上轮 8 项 P2、4 项 P3 全部关闭，未发现阻止实施的新问题，建议仅授权 Codex 实施 5B-2。该轮为只读静态复核，未运行 PostgreSQL 16.15、Docker 或 A6 Reader，未执行 Migration，未连接业务/生产数据库。
- 最终方案复核报告对应的 [Actions #49755051313](https://github.com/is0612/yiling-space/actions/runs/49755051313) 已通过。该轮要求按冻结合同 v0.4 §9.1 登记完整固定 NOTICE 白名单，不能仅实现四个主要 gate/helper 标签。
- 冻结合同 v0.4 未修改；5B-1 探针、正式 SQL、Migration、Prisma Schema、生产业务代码均未修改。上述结论仅限授权前的方案复核。项目主人随后仅授权 5B-2。
- 方案复核时 5B-2、5B-3 和 5B-4 均未开始，PG16.15 保存点场景实测为 0 项。后续实施、CI 与独立验收状态见上方收尾复核记录。

## 2026-12-15 · B3-2 第二阶段第五批 5A

- 基准 `ac014998`，B1-A、B2-A 按项目主人确认执行。真实 O 通过正式 INSERT 链提交夹具，V 读取 OLD 后另开顶层事务。PG 16.15 原样版和固定 NOTICE 版共 16 个场景实例，另有 1 个目录参照，均销毁。
- 主副表 UPDATE 版本 1 → 2、DELETE 零行，四种正控真实 COMMIT，独立 V 核对五张证据表的增量和封存摘要，并核对 proof、consumption、finalization 三者的 tuple xmin 是否同域。两种目标缺失在 head、等值 UPDATE 与非空 DELETE 在 prepare 首错 `PZ002 / plan_state`，回滚后基线一致。
- 第四批完整回归、N5 生命周期、迁移隔离门禁、六脚本语法及定向 ESLint、定向隐私和差异检查通过。新增独立命令已接入 N5 job 第四批之后。
- 提交 `5fd558d4` 的 [Actions #1605](https://github.com/is0612/yiling-space/actions/runs/49449546847) **整体失败**。[N5 一次性 PostgreSQL](https://github.com/is0612/yiling-space/actions/runs/49449546847/job/152219292502) 全部通过，包含第五批 5A。Windows 安装引擎、生产 Docker 镜像与隔离资产检查、全新 clone 安装均通过。[validate](https://github.com/is0612/yiling-space/actions/runs/49449546847/job/152219292504) 在全仓隐私门禁失败（353 处、45 个文件），后续共享 `test:all`、ESLint、Nuxt 生产构建等步骤跳过。
- 已澄清 B2-A 对 proof、consumption、finalization 的同域要求。plan 和 seal 的 xmin 相等性属于 5A 无 SAVEPOINT 顶层事务的额外断言。本轮复核基准为 `b6ee95f2`，5A 已获 GPT 独立复核通过，无 P0/P1/P2 遗留问题。历史隐私问题未处理，5B–5E、正式迁移与生产接线均未开展。

## 2026-12-15 · 角色卡社交评估证据导出

- 以 `ee0fb6ea` 为基准，在本机用 4200 条评估证据关联复现含朋友导出失败。导出和导入共用的成长校验改为将这张关联表逐条计入 2 万条总额度，其他表仍各限 4000 条，保留重复、悬空引用与跨朋友检查。旧版接收端需更新后再导入超过 4000 条关联的卡片。
- 一次性 PostgreSQL 实例中，4001 条关联经过导出、导入、再导出后逐条一致，不含朋友的卡片中为零条。角色卡、成长数据、成长隔离库回归及服务端类型检查、定向 ESLint 通过。未读取用户实际角色数据，尚未在用户运行版本验证。

## 2026-12-14 · B3-2 第二阶段第四批隔离验证

- 2026-12-15 第四批 ORDINARY 完整事务链隔离实测与最终证据补充验收通过。GPT 独立复核通过，确认三个行号字段、六个锚点、178 条语句的 216 处引用及八例 C02 记录。提交 `975197d4` 的 [Actions #49335998417](https://github.com/is0612/yiling-space/actions/runs/49335998417) 中，N5 五项、Windows 安装引擎、生产 Docker 检查和全新 clone 安装均通过。`validate` 在全仓隐私门禁失败（353 处、45 个文件），后续共享 `test:all` 未执行。
- 2026-12-15 在 `f83d4b14` 上复核行号。C02 明确区分一基声明行、语句首行和引用行。六个锚点及 216 处引用序号通过核对。第四批八个独立实例复测通过，未改变事务链。
- 最终证据补充基准 `96853a71`。独立参照保存 26 个源 OID，八例逐项核对 178 条语句的 216 处引用、15 个函数与六个枚举标签及顺序。第四批八例、前三批 31 例及迁移隔离守卫回归通过。两版事务链 SQL 与基准逐字节一致。此前的证据补充提交 `f83d4b14` 已推送，[Actions 运行 #49323916247](https://github.com/is0612/yiling-space/actions/runs/49323916247)中 N5 的 foundation、B0、W、proof-head/helper 和 ORDINARY 均通过。其余三项安装及镜像检查通过，`validate` 因隐私门禁失败（353 处、45 个文件），共享 `test:all` 跳过。
- P2 复测基准 `4a335b72`。按 R2 对齐九个探针函数名，独立参照实例先生成十表目录预期并销毁。八个待测实例逐项比对目录、函数与触发器 OID 映射，提交结果和事件顺序与原始记录一致。前三批共 31 例及迁移隔离守卫回归通过。
- 基准 `f1c8087ecd319de80bdc013920868b5e2adb4573`。原样版与固定事件版共 8 个独立实例。真实 O 经 head、两次 prepare、seal、execute 后 COMMIT，独立 L→T 复核八张表、摘要、时间及 xmin。N1/N2/N3 分别在提交门第 3、5、6 步返回 PZ004，八表均无残留。
- `yarn test:b3-2-migration-isolation` 已作为 `test:` 根入口纳入共享 `yarn run test:all`；静态守卫还断言 CI 只运行一次共享测试清单、不得另行重复执行该入口。本地该守卫通过；本次 Actions 因隐私门禁提前失败，远程尚未执行到共享清单，因此不增加重复的 N5 步骤。B1 A、B2 A 仍为候选。此次只验单一顶层事务内两个 INSERT，未覆盖 UPDATE/DELETE、SAVEPOINT、跨域、A6 或 MANAGEMENT_C 非空提交。

<a id="b3-2-ddl-v018"></a>

## 2026-12-14 · B3-2 第二阶段 DDL v0.18 文档修订

- **R2 当前候选。** 设计起点 `871c2e3d82bada3575d721c77239ed232eb3d25d`。R1 独立报告按 P0/P1/P2/P3 分别为 GPT **0/3/3/1**、DeepSeek **0/2/4/5**。18 项逐条登记。[R2 SQL](../reviews/B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.18-R2-统一整合稿.md) Blob `2887c9a25b6abd5394c86e67155bc286b9dd3db5` 与 [v0.20 合同候选](../reviews/2026-12-14-B3-2-第二阶段P0设计合同-v0.20-修订候选.md) Blob `973999955df053b02ecc261135ed951fcd015fd7` 同步 helper 两种模式、A2 预期、A5 真实绑定与 A6 回退后追加。本次证据修正基于 `f3c2a4523012d03804cc6ac283dd35ab9c15a810`，修订实施基线 Blob `e3454355d325c1f86e19d7386e2f564c673b8813`。基线 §3 区分 PG16 官方文档与 REL_16_15 源码。B0 执行 ALTER 时 T 无库级 CREATE 可完成转移仅为源码推导，待实测。
- **验证与待办。** R2 使用 pglast 6.17（PG16.1 语法）重跑，73 个完整 SQL 块、226 条语句、23 个 PL/pgSQL 定义、3 个 DO，另核一个 SQL reader。四文件定向隐私通过，全仓仍受历史命中阻塞。先等待 GPT 复核引用修正，再由 GPT 与 DeepSeek 分别独立审核完全相同的最终 Blob，完成前禁止互读。两项设计待项目主人裁定，形成最终候选后另请隔离实测授权。PG16.15 实测 0 项，DDL 未冻结，第二阶段第 2 批未授权。[逐项基线与证据](../reviews/2026-12-14-B3-2-第二阶段DDL-v0.18-R2修订实施基线.md)

**以下为 R1 及更早修订时的历史记录，权限前提、复核与验证状态以本节 R2 记录为准。**

- **复核裁定。** 以 `874f234c6ce467a6cb300fbb46e91c0a7da12fcb` 接续。对 v0.17 同 Blob 的 GPT 与 DeepSeek 原始评级分别为 **0/3/4/2** 和 **0/5/5/3**，两份均判定当前设计未达实测准入。22 项原编号均有处置。 [统一裁定与修订台账](../reviews/2026-12-13-B3-2-第二阶段DDL-v0.17-双模型独立复核统一裁定与v0.18修订台账.md)
- **v0.18 R1 针对性修订候选。** 固定 Blob `64bdc614008d93790510998b218a5919fef95649`，原候选 Blob `a3a82ac5efe8152f8f04cdc5a0b0ce22ffa478ef` 保留。B0 增加 T 临时数据库 CREATE 授权并在 schema owner 转移后撤销；A1 断言 T 无残留数据库 CREATE。原无参 T-owned lock helper 改为 `b3_2_ordinary_scope_helper(uuid)`，NULL 模式锁 gate，proofId 模式受控返回三个 xid；移除原拟议的 `GRANT SELECT(xmin)`，不扩大为表级 SELECT。A5 增加 probe helper、proof-head NULL 锁定和 deferred gate 非 NULL 读取两个调用点的副本与关系映射。普通 status 收窄和同域策略仍待继任合同同步及项目主人确认。 [统一 SQL 附录](../reviews/B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.18-统一整合稿.md)
- **复核纠错。** 先前将 fixture 的 public USAGE 检查误判为 P1；原 SQL 已排除 public 并单独检查 USAGE，本轮撤回误报，不修改该段。
- **验证与门槛。** 上一候选 Blob 的离线解析记录（74 个 SQL 块、229 条语句、23 个 PL/pgSQL 定义、3 个 DO）不适用于 R1。R1 尚未重新跑 pglast，也未进行 PostgreSQL 16.15 实测。Codex GPT 与 DeepSeek 待对 R1 同一 Blob 独立复核，两份完成前不得互读。前置输入仍待封存。PG16.15 实测 0 项，DDL 未冻结，第二阶段第 2 批未授权。 [v0.18 修订实施基线](../reviews/2026-12-13-B3-2-第二阶段DDL-v0.18修订实施基线.md)

<a id="b3-2-ddl-v017"></a>

## 2026-12-13 · B3-2 第二阶段 DDL v0.17 文档修订

- **固定输入与原评级。** main 起点 `8c21a6c48fdf377eb04982357ec424a8bb4ea7b3`，v0.16 SQL Blob `afebd8405bffa6062dfb2483baf1d98704ab5e1c`。GPT 报告 Blob `506d48b53c8cbb5bdbf7095acf82fe9a1758546c`，原评级 **0/2/7/1**，阻塞。DeepSeek 报告 Blob `4760c3ec51164a95f18cc89919f035a333d3de37`，原评级 **0/0/3/4**，新增 P2 待处置，未形成可通过候选。两份报告及 v0.16 原件保留。 [GPT 报告](../reviews/2026-12-13-B3-2-第二阶段DDL-v0.16-独立复核报告-gpt.md) · [DeepSeek 报告](../reviews/2026-12-13-B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.16-统一整合稿-独立复核-deepseek.md)
- **实际修订。** 先补 A2 参数 ACL 与原会话设置、A5 gate-only 的 O/M 构造器临授及 13 列头，再补迁移装配、完整目录/约束/索引、Prisma 提取契约和 A5/A6 判别向量。正式业务函数只调整 operations 首次进入 ABANDONED 的守卫和 synthetic AFTER 最终行同语句基数检查。正式例程、触发器、ACL、固定签名和调用边数量沿用 v0.16。 [v0.17 统一附录](../reviews/B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.17-统一整合稿.md) · [逐项裁定](../reviews/2026-12-13-B3-2-第二阶段DDL-v0.16-双模型独立复核统一裁定与v0.17修订任务.md)
- **静态验证。** pglast 6.17（PG16.1 语法）通过 66 个完整 SQL 块、192 条语句、23 个本稿 PL/pgSQL 函数体与 1 个普通 DO。共同属性片段嵌入完整模板解析通过。继承例程、精确 SQL 和第一批迁移另行核对。目标为 24 受控例程、17 FK、68 RI、40 非内部触发器、42 个业务索引。PG16.15 实测 0 项。
- **复核归档。** 两份正式独立报告均已对 `40e54f14cc8be232794e1e2391e11b7d40b5bf09` 完成复核，判定暂不具备完整隔离实测准入。原评级及逐项处置登记于 [v0.18 统一裁定](../reviews/2026-12-13-B3-2-第二阶段DDL-v0.17-双模型独立复核统一裁定与v0.18修订台账.md)。

<a id="b3-2-ddl-v015-revision-baseline"></a>

## 2026-12-13 · B3-2 第二阶段 DDL v0.15 修订启动

- **复核输入已锁定。** 起点为 main / `477542e8c360c0a04ed1d3e0c530d52ba72c3dc9`；v0.14 Blob `b31c44460bc76fac0341282159fd358f99af9a7b`；v0.19 合同 Blob `b30913ed546ccff9f6472caf03567586583e28ec`；GPT 报告 Blob `fb7e975c6a89c20641dee4852f36cb6a3c55d36d`；DeepSeek 报告与本轮复核提交 `477542e8c360c0a04ed1d3e0c530d52ba72c3dc9`。
- **独立复核裁定。** GPT 原始评级 P0/P1/P2/P3 = 0/2/6/3；DeepSeek = 0/2/6/7。保留各自评级，不取平均。确认提前触发后的结构闭合和 MANAGEMENT_C/operations 守卫为阻塞项；采纳 DeepSeek 对 A6 保存点取证的 P1 判断：父事务仍打开时，独立 V 看不到未提交状态，不能用 V 前后快照证明 SAVEPOINT 回滚。
- **修订实施基线。** 新增 [v0.15 修订实施基线](../reviews/2026-12-13-B3-2-第二阶段DDL-v0.15-修订实施基线.md)，提交 `319dc8917209b61218230c37bf6733f388bb0c30`。明确 W0–W5 顺序、17 条 FK / 68 个 RI 完整目录口径、四张新增证据表与 registry/operations 守卫、八个 MANAGEMENT_C 入口、A5 probe 可执行边界，以及同连接 SAVEPOINT 取证协议。
- **v0.15 SQL 工作稿与 W2 交付。** [函数与触发器 SQL 附录 v0.15 修订工作稿](../reviews/2026-12-13-B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.15-修订工作稿.md) 从 W1 初稿继续修订；W2 文档级 SQL 候选已完成，最新工作稿 Blob `43b3b52b80c8ceebd70dcc3836c9cedcd593ae7b`，提交 `2d339682c2d822cbe453b23aaa3c9ed53b510005`。全部 T-created/W-owned 函数按合同角色图 L→T→W，由 T 利用直接 T→W 成员边执行 ALTER OWNER TO W；L 无直连 W 成员边。补齐 operations BEFORE INSERT 身份守卫、就地替换既有 b32_guard_foundation() 的窄 UPDATE 分支、四张新增证据表与 version registry 不可变守卫，以及 MANAGEMENT_C 八个固定入口函数体；同步 owner/ACL、调用图、权限闭集、首错矩阵和 A2 新增绑定预期。W5 GPT 静态复核发现 owner transfer 临时 CREATE 步骤缺失，不能据此认定 owner/ACL SQL 已可执行；详见 W5 GPT 报告。仅静态设计，未执行 SQL 或 PG16.15 测试。
- **W3 静态规格。** A2 的 17 FK / 68 RI、40 个非内部触发器、24 个函数对象、角色成员路径、owner/SECURITY/search_path/ACL、列权限、目录 diff 与 drift allowlist 已完成静态设计；A5 真实 trigger-context 同源 probe、runner/ACL/负例设计已写入 §4.20；A6 顶层 V 与同连接 SAVEPOINT 分离、类型化快照及 deferred event 证据协议已写入 §4.21。三项均未在 PG16.15 实测；W5 GPT 另发现 A2 ACL 与 trigger manifest 尚未闭合，当前静态规格不构成通过。
- **W4 统一整合完成。** [v0.15 统一 SQL 附录](../reviews/2026-12-13-B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.15-统一整合稿.md)，Blob `baf435202d0e592172955137d72f17eb46fcdbb4`；[W4 修订裁定台账与 W5 独立复核任务](../reviews/2026-12-13-B3-2-第二阶段DDL-v0.15-修订裁定台账与W5独立复核任务.md)，Blob `656ccad29facf31252e57074ced7636570978794`；[修订实施基线](../reviews/2026-12-13-B3-2-第二阶段DDL-v0.15-修订实施基线.md)，Blob `b7a976501d73798c6dac7f9eba1a81850e4ab6ea`。W4 收敛 A5 trigger-context runner 身份与上下文矩阵、A6 SAVEPOINT/deferred event 场景和 ReadyForQuery 证据、17 个协议文本列及 UTF8/C preflight、24 个函数对象的 IF/ELSIF-C 文本复扫，并修正历史状态引用。
- **W5 双模型独立复核完成。** Codex GPT 报告 Blob `e701fae501749c3100f036488d5c0445c46451d3`，原始评级 0/6/11/2；DeepSeek 报告 Blob `d92a71ecc75dc1099d93f81b78d2b6059fb801b2`，原始评级 0/2/10/4。两份报告均针对同一 SQL Blob `baf435202d0e592172955137d72f17eb46fcdbb4`，均不通过。原始评级分别保留，不平均、不重算。
- **W5 统一裁定。** [W5 双模型统一裁定与 v0.16 修订任务](../reviews/2026-12-13-B3-2-第二阶段DDL-v0.15-W5双模型统一裁定与v0.16修订任务.md) 归并 9 项 P1 根因，另逐项登记 P2/P3。包含阶段化 preflight、A2 SQL/ACL/trigger manifest、A3 管理头错误登录路径、A5 schema 映射、A6 reader 和 COMMIT 收尾、W owner-transfer 临时 CREATE 授权/撤销。历史 GPT 报告不并入本轮两份正式报告评级，但其仍成立的发现已纳入修订。
- **v0.16 修订基线。** 新增 [v0.16 修订实施基线](../reviews/2026-12-13-B3-2-第二阶段DDL-v0.16修订实施基线.md)。本轮仅修订 Markdown 设计交付物、台账、基线和进度记录；不修改业务代码、Prisma Schema、迁移、测试或生产配置。
- **v0.16 修订交接。** 基准 `e43a1658742c86469bab705b77983abea239840b`；[统一 SQL 附录](../reviews/B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.16-统一整合稿.md) Blob `afebd8405bffa6062dfb2483baf1d98704ab5e1c`。只增修 Markdown，原 v0.15 和原始评级保留。正文覆盖阶段化 preflight、十表 ACL、routine/FK/RI/trigger 目录、A3 正式守卫、A5 真实探针及 A6 无损快照/COMMIT 状态机。附录 §7 给出 9 项 P1、17 项 P2、6 项 P3 以及合同/对象一致性核对。离线解析 56 个完整 SQL 块、176 条语句及继承在内的 24 个受控 PL/pgSQL 函数体；实际角色、目录指纹、协议和 deferred event（含提前成功后回滚的 fail-open 风险）仍待 PG16.15。GPT 首次独立静态复核提出 A5 错身份可达性、ABANDONED、A3 实际事件以及 A6 协议字段补充，正文修订后由同一 GPT 按最终 Blob 定向复核，核对 A5 的单例授权、A3 零行取证及 A6 成功返回定位。该次交接时 DeepSeek 尚未提交。
- **v0.16 初次送审时的门槛。** v0.15 不冻结；v0.16 已完成 GPT 第一阶段审阅与反馈复核。后续 DeepSeek 复核应使用同一个最终 Blob。A2/A5/A6 PG16.15 实测仍为 0；未授权数据库连接、DDL/DML、A1–A7/A01–A13、A07 预算、正式 migration 或第二阶段第 2 批实施。
- **v0.16 同 Blob 独立复核归档。** 对提交 `0723ec4cfbc1231e090212a74528898fb040ac51` 的 Blob `afebd8405bffa6062dfb2483baf1d98704ab5e1c` 独立复核，结论为阻塞，本轮 P0/P1/P2/P3 为 **0/2/7/1**。离线解析通过 56 个完整 SQL 块和附录中的 23 个 PL/pgSQL 函数体，PG16.15 实测仍为 0。优先闭合 A2 参数权限和 A5 ORDINARY gate-only 构造路径，再对修订 Blob 复核。DDL 未冻结，第二阶段第 2 批未获授权。 [独立复核报告](../reviews/2026-12-13-B3-2-第二阶段DDL-v0.16-独立复核报告-gpt.md)

<a id="b3-2-ddl-functions-v014"></a>

## 2026-12-13 · B3-2 第二阶段 DDL 函数与触发器 SQL 附录 v0.14 修订候选

- **基准与交付。** 从 main / `8f3c123b630950fdf8e8e49d519da171085def16` 只读读取 v0.13 统一整合稿 Blob `7ab1946faf5d2b23827666933a33fb80916818ce`、v0.19 合同 Blob `b30913ed546ccff9f6472caf03567586583e28ec`，以及 GPT（Blob `e476c430f1e952cefd81d91fe5bc727bcb275ac9`）和 DeepSeek（Blob `b66801a9051b2b993c4e516154b340c7b71bad28`）两份 v0.13 独立复核。新增 [函数与触发器 SQL 附录 v0.14](../reviews/2026-12-13-B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.14-统一整合稿.md)，Git Blob `b31c44460bc76fac0341282159fd358f99af9a7b`；新增 [v0.14 修订裁定台账与独立复核任务](../reviews/2026-12-13-B3-2-第二阶段DDL设计交付物-v0.14-修订裁定台账与独立复核任务.md)，Git Blob `9b8f81e08524e56dfb4c39b8fe65666aa59beafe`。
- **R01–R10 修订。** 修正 proof phase/login 错误矩阵；扩展 A2 非内部触发器闭集和 FK 两侧 RI 目录；明确 SET CONSTRAINTS 提前成功后追加尝试的结构阻塞；prepare/plan guard 拒绝非 object 旧 payload；协议文本比较绑定 C collation；补 A6 全列/原值恢复快照；重排 AFTER/finalization 为键完整→版本→普通字段；proof-head/prepare/seal 增 FOUND/返回键检查；修正调用图与 MANAGEMENT_C 步骤归属；区分 operations 三列 SELECT 投影和四列 SELECT 权限。
- **A2 目录范围。** 六条第二阶段 FK 加四条第一批 operations.operationId 引用 FK，共 10 条 FK、40 个 RI 触发器预期；operations 侧 12 个，proof 8 个，plan 6 个，seal/consumption/finalization 各 2 个，四张第一批引用表的引用侧各 2 个。第一批其他 FK 与既有触发器继续按原完整 manifest 核验。
- **仍然阻塞。** MANAGEMENT_C 八入口、operations BEFORE INSERT/UPDATE 守卫、四张新增证据表 statement-level 不可变守卫、version registry 不可变守卫、完整 manifest/drift allowlist 未完成。因此 A2 整体不得标通过；提前触发后结构闭合也不得宣称已解决。P1-05 预算测量未执行；SAVEPOINT deferred event 恢复尚待 PG16.15 实测。
- **静态自检与边界。** v0.14 SQL 代码块静态计数为 13 个 CREATE FUNCTION、26 个函数定界符、10 条实际 CREATE TRIGGER/CONSTRAINT TRIGGER 绑定；六处旧 payload object 检查已插入。未重跑 pglast/其他 SQL 解析器，未创建函数或触发器，未连接 PostgreSQL，PG16.15 实测 0，A1–A7 未执行。仅新增/更新 Markdown 文档；未修改业务代码、Prisma Schema、迁移、测试或生产配置；未新增固定入口、函数、绑定或权限。
- **下一步。** GPT 与 DeepSeek 分别对同一 v0.14 Blob `b31c44460bc76fac0341282159fd358f99af9a7b` 独立复核，报告各自保留 P0/P1/P2/P3 评级和证据。通过独立复核后，再讨论受限 PostgreSQL 16.15 隔离实测的单独授权；不自动冻结 DDL，不授权第二阶段第 2 批实施。

<a id="b3-2-ddl-functions-v013"></a>



## 2026-12-13 · B3-2 第二阶段 DDL 函数与触发器 SQL 附录 v0.13 统一整合

- **基准与交付。** 文档整合基准为 main / `03b6d429643238cffb35738976fc8c55ff3e38c2`；底层代码/设计事实基准仍为 main / `593ae2874c209e45a07001a95682dc2248685b3e`。已新增 [函数与触发器 SQL 附录 v0.13 统一整合稿](../reviews/2026-12-13-B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.13-统一整合稿.md)，Git Blob `7ab1946faf5d2b23827666933a33fb80916818ce`。v0.11 原件、v0.12 GPT 送审稿（Blob `41cd0725c2d552d8981760f243855eab9f893b35`）和 v0.12 DeepSeek 修订稿（Blob `2eb061369e32ed7424f5fac44e8d4c8c103a59a6`）全部保留。
- **统一整合。** 以 DeepSeek v0.12 的合同顺序/结构性不可达裁定为基础，吸收 GPT v0.12 中有效的登录分类、固定来源 MESSAGE、AFTER/finalization 版本优先级、UPDATE 溢出保护和提交门目录闭集。冲突处按 v0.19 合同裁定，不混用两份原稿的编号或行号。
- **proof-head 输入顺序。** 统一为 WITH ORDINALITY 输入序：结构/字段类型 → tableId → action → 同表重复 → rowId 规范编码；使用两份 text[] 按原始 rowId 做同表去重，跨表同 UUID 允许；规范化后按主表优先、同表 UUID 升序加锁。组合缺陷首错遵循合同 §2.4，不采纳 GPT 原稿中与合同顺序冲突的坏 action/坏 rowId 预期。
- **提交门与守卫。** 两表 UPDATE 均在 version 加一前排除 bigint 上限；synthetic AFTER、finalization guard 和 deferred gate 均先核证据键集合，再核适用版本，再核普通字段/摘要；来源登录错误固定 MESSAGE 为 `proof_mismatch/operation_source_mismatch`；finalization 缺失归 `set_mismatch`。A2 分别核 proof 非内部业务门和 FK 内部 RI 触发器；operations 读取闭集为三列。
- **结构性边界。** `multiple_seals` 只保留防御分支，A5 以 PK 目录断言代替不可构造负例；`management_c_not_enabled` 非本批正式授权入口可达，不能为构造负例新增入口或放宽 prepare；提交门对 version 只证明下界，不声称精确加一。保留 SET CONSTRAINTS 提前触发、SAVEPOINT 回退、非 STRICT proof 定位依赖唯一约束等要求。
- **静态自检。** 本轮文档脚本检查到 13 个 `CREATE FUNCTION public.*` 函数定义、两处 UPDATE 上限谓词、来源诊断 MESSAGE、finalization 缺失标签、proof-head 输入序标记及 SQL 代码块中无未括号化的 `IF CASE`。未独立重跑 pglast，未执行 CREATE FUNCTION；静态字符串/结构检查不等于 PostgreSQL 语法或行为验证。
- **范围与状态。** 仅新增/更新 Markdown 文档；未修改业务代码、Prisma Schema、迁移、测试或生产配置；未连接 PostgreSQL、未启动 Docker/VM、未执行 A1–A7。累计仍为 1 个 helper、4 个 ORDINARY 固定入口、8 个触发器函数、10 处绑定；未新增入口、绑定或权限。MANAGEMENT_C 八入口、operations 守卫、五张证据表不可变守卫、version registry 不可变守卫、完整 manifest/drift allowlist 仍待补齐。DDL 未冻结，第二阶段第 2 批未授权。
- **下一步。** 将同一个 v0.13 Blob `7ab1946faf5d2b23827666933a33fb80916818ce` 交 GPT 与 DeepSeek 独立复核；两边必须复核完全相同的字节快照。通过独立复核后，再讨论 PostgreSQL 16.15 隔离实测的单独授权，不进入业务库或迁移实施。

<a id="b3-2-ddl-functions-v012"></a>

## 2026-12-13 · B3-2 第二阶段 DDL 函数与触发器 SQL 附录 v0.12

- **基准与交付。** main / `593ae2874c209e45a07001a95682dc2248685b3e`。从 [v0.11](../reviews/2026-12-12-B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.11.md)（Blob `3b02501cac627160f5d80ee4f52464e864f31790`）派生 [v0.12 修订送审稿](../reviews/2026-12-13-B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.12-gpt-6.3-Astra.md)。候选 Git Blob `41cd0725c2d552d8981760f243855eab9f893b35`，按原文 UTF-8/LF 计算。保留 v0.11 与四份规范输入，主稿中的链接仍指向原送审版。
- **实际差异。** GPT 对 v0.11 的独立复核结论为不通过，P0/P1/P2/P3 为 0/3/6/2。v0.12 §4.15 逐项登记修订及待验收样本。改动 7 个函数体，涉及 proof-head、prepare、proof INSERT 守卫、execute、synthetic AFTER、finalization INSERT 守卫和延迟门。补正触发器目录、调用图、提前检查与保存点断言。未新增入口、绑定或权限。
- **自检。** 使用临时工具环境中的 pglast v6.17（解析器版本 16.1）离线解析完整 SQL 语句块及 13 个 PL/pgSQL 函数体。v0.11 的 execute 复现语法错误，v0.12 的 13 个函数体均可解析。静态对照确认 10 处绑定和函数 ACL SQL 未变，四处封存表达式一致，检查了首错顺序及唯一写入点。解析器未做实际目录绑定、授权、锁、触发器或事务验证。
- **范围。** 仅修订 Markdown 与交接记录。未连接数据库，未启动 Docker/VM，未执行 A1–A7、A01–A13 或 Prisma CLI。PostgreSQL 16.15 实测 0 项。MANAGEMENT_C 八入口、operations 守卫、新增不可变绑定、完整 manifest、drift 及预算证据仍待完成。DDL 未冻结，第二阶段第 2 批未授权。
- **下一步。** 以同一份 v0.12 字节快照独立复审 §4.15 和全部调用链。修订者自检不计入独立复审。
- **同日的独立并行产出（不合并）。** 另有 [v0.11 独立复核（DeepSeek）](../reviews/2026-12-13-B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.11-独立复核-deepseek.md)（P0 0 / P1 1 / P2 3 / P3 7，其中 P1 为 execute 里未加括号的 `IF CASE`，PL/pgSQL 解析期即失败）与 [v0.12 deepseek 修订稿](../reviews/2026-12-13-B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.12-deepseek修订稿.md)。两稿与本条的修订编号、行号和结论互相独立，不得混用；合并时按缺陷项对齐，不按行号。

<a id="b3-2-ddl-v02"></a>

## 2026-12-12 · B3-2 第二阶段独立 DDL v0.2 修订

- **固定基准。** 本轮从 main / c5ff11ca4484756a886f231176e8c61d989377a8 只读读取。规范输入为 v0.19 合同 Blob b30913ed546ccff9f6472caf03567586583e28ec、六项 P3 补充、v0.1 DDL 底稿 Blob 4657baa3024cb867c2af826e0802aff9600c8ebe，以及 GPT/DeepSeek 两份独立 DDL 审查报告。
- **交付。** 主文：[B3-2 第二阶段独立 DDL v0.2 设计修订稿](../reviews/2026-12-12-B3-2-第二阶段DDL设计交付物-v0.2-设计修订稿.md)，当前 Blob `cdbcf83f218dcf1106b13109a929f789ae92c85d`。配套：[精确 SQL 附录 v0.1](../reviews/2026-12-12-B3-2-第二阶段DDL设计交付物-v0.2-精确SQL附录-v0.1.md)，Blob `ba6348acb35fdaeebe8568f73dbd1dbf3d3a4f87`；[函数与触发器 SQL 附录 v0.10](../reviews/2026-12-12-B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.10.md)，Blob `bf384b9e30239e7799b2535a97c520de37244c2e`。函数附录登记 12 个固定入口，完成 4 个 ORDINARY 固定入口函数体、唯一 ordinary lock_gate helper、7 个 T-owned INVOKER 触发器函数；包括 proof/plan/seal 三个 BEFORE INSERT 守卫、synthetic BEFORE/consumption INSERT、synthetic AFTER 最终像验证器/finalization BEFORE INSERT 守卫，累计 9 处触发器绑定和零普通直接 EXECUTE ACL。AFTER 对 INSERT/UPDATE 回读真实最终行并重算摘要，DELETE 核实零行并以 OLD 摘要记录 rowExists=false。v0.8–v0.10 的逐轮修订和历史版本均保留；该附录仍为设计稿，不是正式迁移。
- **P1 处置。** P1-01 迁移前置检查移入原物理事务；P1-02 B0 预置两条 SET/INHERIT/ADMIN 成员边并逐表即时撤 L 默认 SELECT；P1-03 版本行由 T/W 在同事务核验、L 只核目录，A4 移至 COMMIT 后；P1-04 按主人裁定阻止 L→W 直接改变 operations.status/commitProofId。P1-05 项目主人已于 2026-12-12 选择方案 A，授权范围仅限 §10.3.1 的预冻结 A07 预算可行性测量；候选 Runner/精确镜像/probe-manifest 尚未齐备，测量未执行，P1-05 未关闭。P1-06 项目主人已于 2026-12-12 确认三项修订：A11 接纳 9.25s、server-first 独立 1s/2s 测试变体、A10 三类截止样本；已纳入 §10.4，待独立复核与后续 A10/A11 实测。
- **P2 处置。** 已补双向 FK 动作和 MATCH SIMPLE、字段 NULL/具名 CHECK、触发器 owner/SECURITY 与同事件顺序、首错顺序、迁移发现器/Prisma 临时配置、A1–A7 与 A01–A13 证据矩阵、第一批断言迁移表。
- **P3 处置。** 已登记 Node 精确冻结字段、诊断标签、A05 五类 K 注入子样本、A10 Tcap=13 三类边界样本、3 秒组件预算表及正调度余量、ssl=false/pg_hba/R/code=0 协议边界。A07 冷暖样本仍未取得。
- **范围与状态。** 本轮只新增/更新 Markdown 设计文档与进度记录；未修改业务代码、现有 Prisma Schema、迁移、测试或生产配置；未连接数据库、未启动 Docker/VM、未执行 A1–A7，PostgreSQL 16 实测 0 项。表结构和函数 SQL 均为候选设计；已写 lock_gate、proof-head、prepare、seal、execute 五个函数体及 proof/plan/seal 三个 BEFORE INSERT INVOKER guard/绑定；ordinary execute 已写当前 proof/唯一 seal/消费/版本/planDigest 校验、逐条 newDigest 重算、六条静态 DML 和 ROW_COUNT=1 检查。synthetic BEFORE/consumption INSERT、synthetic AFTER/finalization BEFORE INSERT 两层守卫均已写；累计 12 个函数体（1 个 helper、4 个 ORDINARY 固定入口、7 个触发器函数）及 9 处新增触发器绑定；MANAGEMENT_C 八入口函数体、proof 延迟提交门、五张证据表不可变守卫、version registry 不可变守卫、完整 ACL/function/trigger manifest 和最终 drift allowlist 未完成。四个非摘要算法 implementation 标识、此次新增函数/触发器名称及执行期守卫首错映射仍为候选。BEFORE 路径核 seal 绑定和条目，不逐行重算全量 planDigest；该策略须经统一独立复核和预算测量。DDL 未冻结，第二阶段第 2 批未授权。
- **下一步。** 补 proof AFTER INSERT、FOR EACH ROW、DEFERRABLE INITIALLY DEFERRED 的唯一约束提交门函数：按 v0.19 §3 固定七步顺序核当前事务身份与 phase、来源、非空 plan、seal/planDigest、plan/consumption/finalization 双向集合、版本和真实最终行；ORDINARY 完整路径关闭，MANAGEMENT_C 非空分支仍保持拒绝。随后补五张证据表的 statement-level UPDATE/DELETE/TRUNCATE 不可变守卫、version registry 不可变守卫及 MANAGEMENT_C 八入口/operations 守卫。全部函数/触发器完成后统一核对 owner、SECURITY、search_path、ACL、静态调用图、manifest、回滚和验收映射。P1-05 预算可行性测量仍是冻结前置；全部设计件齐备、测量通过并固定预算后，再将同一字节快照交 GPT 与 DeepSeek 独立复核，通过后才讨论冻结和 A1–A7 单独授权。

<a id="p1-j-2-b3-2-p0-v19"></a>

## 2026-12-12 · B3-2 第二阶段 DDL 函数与触发器 SQL 附录 v0.11

- **基准与交付。** 从 main / 2d94f28d7f909231a69199aca06c6ecc6ff570fc 的函数与触发器 SQL 附录 v0.10（Blob bf384b9e30239e7799b2535a97c520de37244c2e）派生 v0.11。新增 [函数与触发器 SQL 附录 v0.11](../reviews/2026-12-12-B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.11.md)，创建提交 9c1b8ef1ef08743703d91714b38595b42c99caa5，Blob 3b02501cac627160f5d80ee4f52464e864f31790。主设计修订稿已更新为引用 v0.11，提交 0e90831a00e63b1ca069487f101ec6f9406e7bf0，Blob baf28139a054947e79ae1888d3ed78b50040ea91。
- **本轮新增。** 完成 proof 表唯一 AFTER INSERT FOR EACH ROW DEFERRABLE INITIALLY DEFERRED CONSTRAINT TRIGGER 的 b32_proof_commit_gate() 完整函数 SQL。函数由 W 持有并以 SECURITY DEFINER 执行，按 v0.19 §3 七步顺序检查当前 proof/phase/登录、MANAGEMENT_C operation 来源、plan 空值优先、ORDINARY seal 与 planDigest、plan/consumption/finalization 双向集合、逐 ordinal 证据字段/事务时间，以及两张 synthetic 表的真实最终像。MANAGEMENT_C 非空计划仍拒绝；函数只读，不补写证据、不取协调锁、不执行动态 SQL、不调用普通 helper。增加 T 的同迁移事务临时 EXECUTE、创建约束触发器及最终撤销 ACL。
- **静态自检。** 附录累计 13 个函数体（1 个内部 helper、4 个 ORDINARY 固定入口、8 个触发器函数）和 10 处触发器绑定，其中 deferred constraint trigger 1 个。静态检查确认 gate 与 ordinary seal 的 15 项 plan 条目聚合及 12 项外层 JSONB 封存输入结构一致；函数无 DML/动态 SQL；ORDINARY 分支不读取 operations；七步首错标签与函数体分支齐备。此为源码静态检查，不等于 PostgreSQL 解析或运行验证。
- **未完成。** MANAGEMENT_C 八个固定入口、operations BEFORE INSERT/窄 UPDATE 守卫完整 SQL、五张证据表 statement-level UPDATE/DELETE/TRUNCATE 不可变守卫、version registry 不可变守卫、完整函数/触发器/ACL manifest 与最终 drift allowlist 仍未交付。P1-05 预算与六项冻结前补充证据仍须按 v0.19/裁定记录落实。
- **范围与放行。** 本轮只新增/更新 Markdown 设计文档；未修改业务代码、Prisma Schema、迁移、测试或生产配置；未连接任何数据库、未启动 Docker/VM、未执行 A1–A7，PostgreSQL 16.15 实测 0 项。DDL 未冻结，第二阶段第 2 批仍未授权。
- **下一步。** 对 v0.11 同一 Blob 做 GPT 与 DeepSeek 独立复核，重点核 deferred constraint trigger 的 COMMIT 时机、pg_trigger_depth()、owner/SECURITY/临时授权撤销、七步首错、sealDigest 字节一致性、三集合双向对齐、真实最终像及失败事务整体回滚；复核通过后再继续剩余不可变守卫与 MANAGEMENT_C 函数设计。

## 2026-12-12 · B3-2 第二阶段 P0 v0.19 定向复核收尾

- **固定基准。** v0.19 合同提交为 `ff79c7a360906d3a580ba8aeaf7f2fc5487c2da4`，Git Blob 为 `b30913ed546ccff9f6472caf03567586583e28ec`，原始 UTF-8/LF SHA-256 为 `193823fc6e8b69e68c6c37e75cd4fb8cd3853565d9f1b3266b60cef8f2768d55`。截至本次登记，`main` 为 `f226f272185d510a580d71bc90e867f87ee9c6be`；该提交未修改 v0.19 合同。
- **Codex 定向独立复核。** [Codex 报告](../reviews/2026-12-11-B3-2-第二阶段P0-v0.19定向独立复核-Codex.md)，提交 `c48e4e3925209ad33eb768d5eaebba183ecdd7d3`，评级 P0/P1/P2/P3 = **0/0/0/0**。报告明确说明作者此前参与 v0.19 编写，独立性有限，并要求另一模型交叉复核。
- **DeepSeek 定向独立复核。** 项目主人已在此前对话提供完整报告，评级 P0/P1/P2/P3 = **0/0/0/6**；报告认为八项目标修订在设计层面关闭，六项 P3 作为冻结前补充要求。该报告目前没有单独归档为 main 文件，其评级和处置摘要由下述补充裁定记录，不将其与 DDL v0.1 的 DeepSeek 报告混同。
- **六项 P3 的规范性处置。** [六项 P3 分歧裁定与冻结前补充](../reviews/2026-12-11-B3-2-第二阶段P0-v0.19-六项P3分歧裁定与冻结前补充.md)，Blob `00eace2cac20308cdd79359b694cf68be60d101a`。P3-1/2：在 DDL 交付物冻结候选 Node 精确版本、二进制来源/路径/摘要、运行时核验及诊断映射；P3-3：补齐 A05 五类 K 注入时点与真实槽计数；P3-4：补齐 A10 的 Tcap=13 截断负例、迟到接纳负例和剩余时间正例；P3-5：冻结 3 秒槽组组件子预算、正调度余量并取得 A07 冷暖样本；P3-6：冻结 SSL、pg_hba、明文协议检查边界和仅 R/code=0 代表 AuthenticationOk 的 SCRAM 负例。
- **合并裁定。** 两份报告在 P0/P1/P2 上均为 0；P3 评级差异保留为 Codex 0、DeepSeek 6，不合并成虚假的一致评级。v0.19 本轮八项定向修订可按设计层面收尾；六项 P3 未宣称已完成运行验证，全部作为 DDL 冻结前必须落实的交付物/证据要求。历史 29 项未在本轮重审。
- **范围与证据边界。** 本轮结论仅覆盖 v0.19 指定八处及六项 P3 分歧裁定，不代表整个 B3-2 合同所有历史事项重新通过。PostgreSQL 16 实测为 0；未连接业务数据库，未启动 Docker 或 VM，未执行 A1–A7（含 A01–A13），未授权第二阶段第 2 批代码实施。
- **下一阶段交接。** 独立 DDL 设计底稿 v0.1 已存在；截至 `f226f272`，main 已新增 [GPT DDL v0.1 审查报告](../reviews/2026-12-11-B3-2-第二阶段DDL设计底稿-v0.1-独立审查-gpt.md) 与 [DeepSeek DDL v0.1 审查报告](../reviews/2026-12-11-B3-2-第二阶段DDL设计底稿-v0.1-独立审查-deepseek.md)。两份报告属于 DDL 阶段，不替代 v0.19 DeepSeek 复核；其内容留待新的 DDL 窗口交叉裁定。DDL 尚未冻结，A1–A7 未执行，第二阶段第 2 批仍未授权。

<a id="p1-j-2-b3-2-p0-v18"></a>

## 2026-12-11 · B3-2 第二阶段 P0 v0.18 定点收尾

- **送审基准。** 从干净的 `main / 3801fadccacef253d5a1aacd98c5bc5cc49d7563` 读取 [v0.17](../reviews/2026-12-11-B3-2-第二阶段P0设计合同-v0.17.md)，Git 与工作区 Blob 一致，均为 `5cc580cf31f8cab87eaea1063a7fdcdaa388d506`。本次只新增 [v0.18 完整合同](../reviews/2026-12-11-B3-2-第二阶段P0设计合同-v0.18.md) 并同步本表。历史 29 项、原始评级、A1–A7、A01–A13 及附录继续承接，未重审历史事项。
- **P2-1 · §9.6。** A7 采用方案 A。V1 持第 k 行，O 在该处等待，V2 以真实阻塞关系和三轮逐行探测核锁序。每次独立 BEGIN，NOWAIT 遇 55P03 等新 E，成功等新 T，两支各回滚一次，收到 ROLLBACK 和新 I 才探下一行。无 SAVEPOINT 或 COMMIT，待实测。
- **P2-2 · §14.1–§14.5、§16.1。** 由专属 VM 监督器预先绑定 PID 命名空间、进程启动滴答及原 pidfd。唯一观察连接用启动 PID 和原槽 2 的 `pg_backend_pid()` 确认活性。两轮第 4 步的原 psql 短会话分别取证。A05/A06/A09/A11 区分原进程已退、同号复用、仍活及缺证。到期未证记 `remote_exit_unverified`，不得补连接、补探针或推迟原销毁。
- **P2-3 · §0.2。** 按基准 [pg-protocol 1.16.1](../../yarn.lock#L4788-L4791)、[pg 8.23.1](../../yarn.lock#L4804-L4807) 与[依赖声明](../../yarn.lock#L4811) 逐项核对条目名、版本、resolved 和 integrity，并修正链接。锁文件未改。
- **尚未关闭。** 本机 Linux Engine 未连接。只读核对公开 linux/amd64 镜像清单、配置和层文件，查询时 `postgres:16-alpine` 为 16.16，与目标 16.15 不同。`16.15-alpine` 仅为对照，未冻结摘要。§13 独占条件、实际 procfs/内核与 pidfd、短命令监督器的伪终端和单次连接限制、原预算内退场及锁序均待验证。无法强制独占时原 P1 继续阻塞，无法可靠取证不得放行。
- **送审快照与下一步。** v0.18 工作区原始 UTF-8/LF SHA-256 为 `a292dbc4abb8b6d0ce2ec12d709b4a6b6355f376bde6e47fef0e32adeeb7eabc`，`git hash-object` 为 `1e6c9a3c6489b63da54f4ef1097dc17ef747612b`。本轮未提交、未推送。等待项目主人检查，再由 GPT 和 DeepSeek 对同一字节快照独立复核以上三项。**DDL 未冻结，A1–A7（含 A01–A13）未执行，本轮 PostgreSQL 16 工程实测 0 项，未通过工程验收，第二阶段第 2 批未授权。** 未编写 DDL，未操作数据库。后续仍按 §19 放行。

<a id="p1-j-2-b3-2-p0-v17"></a>

## 2026-12-11 · B3-2 第二阶段 P0 v0.17 集中设计修订

- **基准与交付。** 从干净的 `main / 62807032057bc5cf96ac5f9f2447a9413e269590` 开始，核对 [v0.16](../reviews/2026-12-11-B3-2-第二阶段P0设计合同-v0.16.md) Blob `84d25f8331c0723eef61bd0e4e0953f45168c123`。本轮仅新增 [v0.17 完整合同](../reviews/2026-12-11-B3-2-第二阶段P0设计合同-v0.17.md) 并同步本表。v0.17 送审文件的 UTF-8/LF 原始 SHA-256 为 `4a473221f005905e2445c78816c17d6cf65251bff435e6ad415c0a5f6a031463`，`git hash-object` 为 `5cc580cf31f8cab87eaea1063a7fdcdaa388d506`。复核时须以本次提交内的合同 Blob 和上述文件指纹核对输入。
- **两份独立复核均已完成。** [GPT（Codex）](../reviews/2026-12-11-B3-2-第二阶段P0-v0.16与v0.12第11节-独立复核-Codex.md) 判 v0.16 不通过，P0/P1/P2/P3 为 0/4/10/0，已含 v0.12 §11 的 0/1/5/0。主要阻塞为销毁委托、原写队列及提交确认、同 Engine 名称回退、proof 单表 TRUNCATE 首错。[DeepSeek](../reviews/2026-12-11-B3-2-第二阶段P0-v0.16完整合同独立复核.md) 对 A 有条件通过 0/0/2/6，B 单列 0/0/2/3，建议并行准备 DDL，另指出两跳直写、默认授权、台账与观察负例可达性。两方均已覆盖 v0.12 §11，未合并重算评级。采用先修订、复核，再决定是否进入 DDL 的顺序。
- **修订范围。** 合同 §1–§7 收紧新表逐表 ACL、plan/seal 双 INSERT 守卫和首错，保留外键并分验单表 RESTRICT 与引用闭包。§8 按来源追溯第七轮 8 项 P1、14 项 P2、7 项 P3。§9、§11–§16 补 A1–A7、A01–A13、安全账本、双连接协议、独占生命周期、限额和失败证据。§17–§18 分列两份初稿 12+23 项、定向意见及本轮发现，附录保留摘要配方、结构和完整向量。
- **已核对与待验证。** 已静态核对原编号、函数签名、列数、验收入口、链接及离线向量字节。锁文件和本机 JS pg 均为 8.23.1，pg-protocol 为 1.16.1。本机 Docker CLI、安装清单与历史 daemon 日志指向 29.9.2，历史提交短号与上游版本一致。当前 Engine 未连接，目标版本和命名空间独占未验证。不能强制独占时 Docker P1 继续阻塞，禁止在共享 Engine 执行。A07 容量余量、真实权限和首错、事务时序、锁序、远端退场及销毁等均待实测。两份 v0.16 意见不构成对 v0.17 的通过结论。
- **下一步。** 项目主人检查后，将同一份 v0.17 快照交双模型独立复核，重点核 §5.4、§6.1、§12–§13 及 §18 的逐项判据。待无未决 P0/P1、冻结前 P2 已裁定且主人确认，再另行制作独立 DDL 设计交付物并交双模型复核。**DDL 未冻结，A1–A7（含 A01–A13）未执行，本轮 PG16 实测 0 项，第二阶段第 2 批未授权。** 未改代码、Schema、迁移、既有合同或原报告，未操作数据库。后续按合同 §19 逐级放行。

<a id="p1-j-2-b3-2-p0-v16"></a>

## 2026-12-11 · B3-2 第二阶段 P0 v0.16 定点修订合同

- **送审基准。** [v0.16 完整设计合同](../reviews/2026-12-11-B3-2-第二阶段P0设计合同-v0.16.md) 已提交至 `main`，提交为 `af5dda85a2ee08b8002932ccc8f7bcfcbea176d8`，合同 Git Blob 为 `84d25f8331c0723eef61bd0e4e0953f45168c123`。
- **本轮修订。** [协议收尾规则定向复核](../reviews/2026-12-11-B3-2-第二阶段P0-v0.16-协议收尾规则定向复核.md) 提出的 P2-1、P3-1～P3-5 已写入合同条文及验收矩阵的 A09、A11 等项。两份独立复核已完成，评级与处置见 [v0.17 记录](#p1-j-2-b3-2-p0-v17)。
- **当时的下一步。** 对同一份 v0.16 完整合同分别复核，集中裁定遗留问题，并核对 v0.12 §11 整体复核证据。
- **验收与授权。** 本轮仅更新设计文档，未实施第二阶段第 2 批代码。PostgreSQL 16 实测仍为 0 项，A1–A7 尚未执行，DDL 未冻结，第二阶段第 2 批仍未授权。

<a id="p1-j-2-b3-2-p0-v15"></a>

## 2026-12-10 · B3-2 第二阶段 P0 v0.15 草案

- **基准。** v0.14 已合入 `main`，合并提交为 `e3b9a90343db0410768a86f8518b9775629f14f3`，合同 Git blob 为 `27e08c712700d898d75b4454552c8f8d1f4c816f`。v0.15 从该基准在独立分支 `codex/b3-2-v0.15` 起草。 [v0.15 合同](../reviews/2026-12-10-B3-2-第二阶段P0设计合同-v0.15.md)
- **第九轮专项已完成。** GPT（Codex）P0 0、P1 1，未单列 P2/P3。DeepSeek P0 0、P1 1、P2 3、P3 1。D1/S3 字节、SHA-256 和位置均通过两方离线复算。PG16 实际序列化仍待 A6。 [DeepSeek 报告](../reviews/2026-12-10-B3-2-第二阶段P0-v0.14-回滚观察与销毁顺序补充核查.md)
- **本次修订。** 明确原会话回滚的 `confirmed / unknown`、A2 观察连接的现有登录权限与时序、按原归属销毁和销毁未确认处置、领取前失败可重新走原入口的前提，并登记两条账本路径及故障用例应留证据。 [来源与 P0/P1/P2/P3 台账](../reviews/2026-12-10-B3-2-第二阶段P0设计合同-v0.15.md#b3-2-p0-v15-review-ledger)
- **当前状态。** v0.15 待独立复核，v0.12 §11 整体独立复核仍待双方证据。DDL 未冻结，A1–A7 未执行，第二阶段第 2 批未授权。本轮只修订设计合同及本进度，数据库连接与 PG16 实测均为 0。

<a id="p1-j-2-b3-2-p0-v14"></a>

## 2026-12-10 · B3-2 第二阶段 P0 v0.14 送审修订

- **设计修订。** 基于 `c1de2177a5df4b03e08f44e0be1441579843d012`，固定两条 Runner 路径的目录门禁与回滚，逐例登记 A2 摘要长度和空值首错及 A6 四种摘要不匹配首错，区分正式入口、同源探针和故障注入证据。 [v0.14 合同](../reviews/2026-12-10-B3-2-第二阶段P0设计合同-v0.14.md)
- **证据。** 新混合动作向量 S3 含 INSERT、UPDATE、DELETE。预期文本据源码推导，字节、摘要与位置经独立离线脚本复算。本轮 PG16 实测 0 项，A1–A7 未执行。
- **复核与合入。** v0.14 随 `e3b9a90343db0410768a86f8518b9775629f14f3` 合入 `main`。GPT（Codex）与 DeepSeek 第九轮专项已完成，回滚观察发现已在 v0.15 草案处理并待复核。v0.12 整体复核证据待补。DDL 未冻结，第二批未授权。 [第九轮任务](../reviews/2026-12-10-B3-2-第二阶段P0设计合同-v0.14.md#b3-2-p0-v14-review-round-9)

<a id="p1-j-2-b3-2-p0-v13"></a>

## 2026-12-10 · B3-2 第二阶段 P0 v0.13 摘要设计修订

- **状态与来源。** 从干净的 `main / b27287046d55125c6e249009af0fad252a5a09cd` 起草，基于 v0.12 和两份第八轮 SHA-256 专项材料。GPT 为 P2 1、P3 0，DeepSeek 为 P2 5、P3 1，两方均为 P0/P1 0。专项处置见 §6，整体复核状态待补证。 [v0.13 合同](../reviews/2026-12-10-B3-2-第二阶段P0设计合同-v0.13.md)
- **本次完成。** 固定 PG16 `JSONB::text → convert_to(…,'UTF8') → pg_catalog.sha256(bytea)`，同一实现绑定 digest 和 seal 两类版本。第二批的新摘要列采用 32 字节 bytea，保留第一批的 CHAR(64) 数据与检查；隔离库要求 UTF8 和模板已有的 plpgsql，固定目录与有效权限检查。本轮提交范围为合同与本进度。
- **专项验收。** 1 项原语、10 项行输入和 2 项封存预像的预期字节与摘要已离线复算；行和封存预期文本为源码推导。PG16 实测 0 项，未连接数据库，未安装扩展，A1–A7 未执行。工程回归、CI 和真实使用验收均未运行。
- **当前卡点。** 冻结镜像快照、实际 DDL/目录指纹、确切 Prisma drift 清单与 A2/A6 证据待取得。DDL 未冻结，第二批未授权。
- **当时的送审计划。** 以同一 v0.13 快照分别发起 GPT（Codex）与 DeepSeek 的第九轮独立复核，核对合同 §8 的固定任务和前版整体复核证据。 [复核任务](../reviews/2026-12-10-B3-2-第二阶段P0设计合同-v0.13.md#b3-2-p0-v13-review-round-9)

<a id="p1-j-2-b3-2-p0-v12"></a>

## 2026-12-10 · B3-2 第二阶段 P0 v0.12 草案

- **基准与复核。** 从本地干净的 `main / 4c9a4cc39089e52114bd1557c288d5495319caf1` 开始。GPT 第七轮为 P0 0、P1 4、P2 4、P3 1，结论阻塞；DeepSeek 为 P0 0、P1 4、P2 10、P3 6，有条件通过且未授权。两份报告均未做 PG16 实测。v0.12 逐项登记全部来源与关闭、延期、保留依据。 [合同与台账](../reviews/2026-12-10-B3-2-第二阶段P0设计合同-v0.12.md)
- **设计裁定。** ORDINARY 只接受专用 fixture。proof-head 固定并锁定目标，prepare 按 tableId、规范 rowId 和 ordinal 追加合成 payload，seal 绑定完整计划，execute 只读已封存计划，提交门回读真实行。MANAGEMENT_C proof 只做失败事务，第一批持久 proof 只由完整 ORDINARY 事务生成。操作状态先判终态，再以新状态及 proof 差分分发；普通及窄 UPDATE 探针均覆盖同事务 COMMITTED 行。有效函数 ACL 含属主、切换角色、两 seed、内部 helper 和临时授权拒绝；逐级记录首错。
- **证据口径。** A1–A7 和 B 层入口、旧断言、Prisma drift 规范内容与 Runner 稳定输出均写入草案。待核实角色切换及锁序、语义负例、六类版本、Prisma xid8 唯一键和复合 FK 表达能力及准确的 drift allowlist。正式生产、持久管理提交、ABANDONED 活性仍按原批次边界处理。
- **文档校验。** 已核对 29 项复核编号、A1–A7、固定函数入口、章节与文档链接及三文件差异。新增文档通过本地号码扫描，全仓扫描仍为基准的 24 个文件、185 处既有命中。
- **下一步。** 向 GPT（Codex）和 DeepSeek 分别提供同一份 v0.12 快照及 §11 指令；两份独立结论通过后才进入单独的 DDL 设计复核。本轮交付仅涉及设计、CI 核查和进度文档，未连接数据库或应用服务，未执行 A1–A7，第二阶段第 2 批未授权。

### Actions 隐私门禁核查

- 基准提交的 `validate` 在隐私门禁退出 1；24 份 Markdown 的 185 处命中均核对为 PostgreSQL 状态码文本。失败独立留档，CI 未改动或重跑。 [原始日志核查](../reviews/2026-12-10-B3-2-Actions隐私门禁失败核查.md)

## 2026-12-10 · B3-2 第二阶段 P0 v0.11 设计修订

- **基准与输入。** 以 `main / bdebf6d8fc868fbd500d9e6cd536fafa81f1d4ae` 为固定输入，读取 v0.10 合同、GLM 第六轮报告和 DeepSeek 第六轮报告；本轮不是重新审查整个项目。两份报告均为 P0=0、共同 P1=4；GLM P2=8、DeepSeek P2=7；均未执行 PG16，A1–A7 未执行。
- **四项共同 P1 的合同修订。** P1-1 新增与 production、MANAGEMENT_C fixture 相互独立的 ORDINARY fixture 登录来源分类，不把测试身份并入生产 allowlist；P1-2 第一批 proof 夹具改为完整 ORDINARY prepare→seal→execute→consumption/finalization→COMMIT 事务持久化，裸 proof-head 只作为预期失败负例，结构约束转入 operations/proof 两张 CHECK-only 探针；P1-3 延迟提交门按 ORDINARY/MANAGEMENT_C 分支，ORDINARY 不查询 operation；P1-4 immutable_mutation 改由 table_owner-owned 固定探针构造，不增加 writer 列级 UPDATE 权限。
- **P2 合并裁定。** v0.11 共列 12 个合并项，覆盖错误码与检查顺序、proof CHECK-only 探针、第一批旧断言台账、commit probe/返回值、六类版本注册表、writer schema USAGE 与最小 ACL、Prisma drift 精确 allowlist、Runner 稳定错误输出、旧 fixture 字面量、COMMITTED 终态分支、v0.7 两个 tableId 与 rowId 编码。DeepSeek/GLM 重叠项合并计数；历史 P3 逐项记录保留或移交 A7。
- **安全边界。** 本轮只新增 v0.11 设计合同并更新进度；未修改业务代码、Prisma Schema、隔离 Schema、迁移、测试、生产配置或数据库，未连接生产数据库/真实网关。未冻结 DDL，未执行 A1–A7，第二阶段第 2 批仍未授权。
- **交付与下一步。** [v0.11 设计合同](../reviews/2026-12-10-B3-2-第二阶段P0设计合同-v0.11.md)。合同文件最新提交：`a5e2acd5b7ce6fa2cf8310874a406b87290d2348`；最终合同 blob：`d51f946d968050fb58c6594acae4bfc650e34514`。进度记录随后更新，main 当前 HEAD 以最新仓库为准。额外收紧：ORDINARY 与 MANAGEMENT_C 使用不同 fixture 登录角色，保证三类 allowlist 真正两两互斥；COMMITTED 终态守卫通过当前 MANAGEMENT_C 测试事务内的窄 UPDATE 和 SAVEPOINT 负例覆盖，不直接 seed 绕过 proof 绑定的 COMMITTED 行。待 GPT（Codex）与 DeepSeek 第七轮独立窄范围复核；合同 blob SHA 须在 fetch 后固定到任务书，任何后续修订均升版本号。

## 一眼看当前

- **Worker 守护测试端口隔离（2026-12-05，待独立复核）。** 基于 `06f2aa1e`。原测试的临时目录虽唯一，但生产锁把目录和身份哈希到共享 TCP 端口范围；冲突端口并非测试常量。旧 CI 的冲突报告不能识别原监听进程。测试内首次实际监听改用系统分配端口，同身份竞争者复用，独立身份各自分配，子进程用 IPC 报告其实际端口。用真实 TCP 重现异身份占用仍报 `EADDRINUSE`，并核对正常停止、启动失败和强杀守护进程后可以重新绑定原端口。Windows 本地单跑、20 次连续运行及两个并行实例均通过。生产锁、业务数据库和 CI 门禁不变。

- **CI 第一批整改（2026-12-04，待独立复核）。** 从 `daaf40f3` 核对失败日志，工作期间快进至 `cec0ec02`，保留其 Windows 平台跳过与日期守卫测试。新增 Windows 安装引擎作业和 Linux 浏览器沙盒启动探针。总览回归改用独立临时库，并用第三个用户的任务验证全站统计。知识请求回归覆盖真实选日顺序、同日刷新、迟到响应、A→B→A 和重复请求。本机专项 7/7 通过，Linux 安装引擎单独报告 1 项跳过。远端浏览器启动分类和新增作业待 CI 验证，OneBot 端到端超时另行定位。 [CI 基准日志](https://github.com/is0612/yiling-space/actions/runs/47312652004/job/144971636586)

- **CI 浏览器与 Windows 安装引擎（2026-12-04，复跑通过）。** `2b705481` 的 Linux `validate` 在 Ubuntu 26.04 通过系统 Chrome 探针，`chrome://sandbox` 确认沙盒有效。探针与共享测试使用同一启动入口、独立临时 HOME 和 XDG 目录。Windows 在同一 `windows-2022` 作业中用 Node 22.23.5 与 26.13.1 跑完安装及真实 ACL 测试，Node 26 另通过跨进程命名管道锁测试。此前本机 Node 22 在安装阶段的中文源目录 `cpSyncCopyDir` 中复现 `0xC0000409`，后续主线已独立改用逐项复制。`8a4c8eb3` 固定 Windows 作业为 Node 26.13.1，复跑中 Linux 沙盒、Windows 安装及锁和共享清单均通过。依赖仍由 Yarn Classic 1.22.22 安装，原生退出码仍由 CI 直接记录。

- **OneBot 超时专项（2026-12-04，隔离验收通过）。** `smoke-test-local-api.mjs` 的教学旅程先用消息 ID `100` 完成一次私聊，该记录留在 CI 临时库。旧版群聊 CQ @ 夹具复用同一 ID，被消息管道的全局幂等检查判为 `duplicate`，等待回复随后超时。`fad49730`、`e3686e28` 将该夹具改为独立数字字符串 ID，保留普通文本 @ 截止和真实 CQ @ 恰好回复一次的断言。在 `8a4c8eb3` 上以 Node 22.23.5、临时 PostgreSQL 16.15 和回环 mock 复验，预置旧 ID 后旧版夹具重现 `duplicate` 和超时，当前夹具在预置旧 ID 与空库两组均完成全套端到端测试。群聊闸门和消息完整性专项通过，真实 QQ 网关未接入本轮验收。

- **前端 UI 第一阶段（2026-12-03，已确认提交）。** 已实施桌面公共设计基础，验收以 1440px、1920px 为主，1280px 为最低支持宽度。范围和后续试点见[设计规范](../../UI_DESIGN_SYSTEM.md)和[分阶段计划](../../UI_REDESIGN_PLAN.md)。
- **前端 UI 第二阶段（试点）。** 聊天与日记手账已实施；任务监控于 2026-12-04 完成桌面改造（见[任务监控桌面改造](#tasks-desktop-ui)）。三个试点都待项目主人截图走查后决定是否推广。同日另完成第一批业务交互修复：读取失败不再显示成空状态，危险操作的确认框默认聚焦安全操作（见[读取失败与危险确认](#read-failure-and-danger-confirm)）。随后完成第一批视觉整改：忆泡目录吸顶与辅助文字对比度、长期记忆重要度与分组、任务失败标签、表情包缺图字号（见[第一批视觉整改](#ui-visual-batch-1)）。
- **前端 UI 加载状态与首屏骨架（B5 系列，2026-12-07 登记）。** 五个批次（B5-1、B5-4、B5-2、B5-2a、B5-3 第一阶段）均已合并到 `main`。四处「空态兼做加载」已拆开，人设列表加载不再遮住整页，目标、成长总览、阶段总结、用户管理四个页面的首屏骨架已按真实结构重画，并有模板结构测试保护。B5-3 第一阶段的独立复核结论为有条件通过，条件是全量测试自 `a6f18180` 起失败，与 B5 无关。Electron、读屏和项目主人走查都还没有做。B5 系列完成不代表 UI 改造结束（见[B5 系列进度](#ui-loading-skeleton-b5)）。

- **整体阶段：** 从集中建设功能转入工程收尾与真实使用观察。助手协作群聊、QQ 私聊、网页直聊入口已接通；成长数据中心第一阶段、反思/互动经验链路、自我认知首版、形象档案与本机 Anima 生图、日常生活与拍照工作台均已进入主分支。
- **日常生活与拍照：** 基础工作台已进入 main：每日计划、开始/结束活动、近期经历、照片查看与关联。**仍属基础版**，不是完整生活系统 —— 计划的修改/取消/跳过、自然语言调整、每日自动排程、生活上下文注入、主动分享都还没有。
- **形象档案与本机生图：** 草稿/正式版本分离、正式快照引用保护、并发发布与删除的数据库测试都已落地。本机 ComfyUI 图生图的参考图并发问题已修（改为每次随机文件名）。
- **知识系统：** 主题发现与建议审核 UI 已进入主分支。代码阶段基本完成；最终真实知识数据、真实模型效果和本地真实数据验收由用户本地 AI / 本地环境继续负责。
- **助手协作：** 群聊、QQ 私聊文本链、网页直聊均已接入；网页对话入口已恢复。工程接通不代表所有真实对话质量已长期通过，继续以自然使用反馈为准。
- **成长与自我认知：** 成长事件消费者、互动经验 AI 二次审核、反思候选审核和自我认知读取已实现。自我认知 v75 的历史选择断点已修复并有真实私聊数据链恢复证据；语义质量仍需继续观察。
- **明确不做：** 不建设独立状态系统；不把向量数据库/向量检索列入确定路线；不开发独立桌面客户端。只有未来出现具体需求或现有检索的可复现瓶颈，才重新评估。
- **显式能力命令：** 第一阶段「统一能力命令解析器」已实现并提交，专项复审通过；当前处于「等待第二阶段设计」。第二阶段（把 `&出图：` / `&语音：` / `&看图：` 真正挂到能力执行上）尚未开发，前置的是身份可信度与能力执行授权设计，详见 `docs/development/显式能力命令设计-2026-11-27.md` 第 9 节。2026-11-29 项目主人确认 `&查记录：` 不再是显式能力命令：历史记录检索保留为内部能力，触发方式另行设计，不作为第二阶段的必做项或开工条件，见同一文档第 11 节。2026-11-30：第二次独立评审剩余的 P2 已写成设计文字（审查文档第八轮）：D-4 的判断字段与固定拒绝提示、统一触发消息契约、引用消息的定位；**群公告功能已决定废弃**，完整移除列入代码阶段任务，本轮未动代码。同日项目主人确认了第八轮列出的六项（U1–U6：拒绝提示文案、不额外 @、私聊不设冷却、无 @ 无引用时不兜底触发、格式提示也只在 `direct` 时发、`&语音：` 为主人语音测试入口且与随机语音互不影响，审查文档 8.5.1）。同日稍后完成 7.4 替代方案独立评估并采纳：出站语音执行点内移到管道（消费与合成都发生在 `deliverChannelTurnReply` 内、发送之前），投递票层（`tickets` 表、`consumeVoiceDelivery`、6.15.5 步骤 d）整体删除，跨轮次发送隔离不变；凭证无效时从整次拒绝改为退回文字（审查文档第九轮）。随后项目主人确认 U7：语音轮次里的固定拒绝提示作为独立文字消息发送，不合成、不拼入语音文本（审查文档 9.13）；K8 已无产品决策遗留，语音轮次里格式提示的形态仍待确认。同日更后（审查文档第十轮）：项目主人确认 R19 采用方案 C——能力凭证的有效期配置缺失或非法时，能力凭证模块停用，受保护能力对所有身份一律不执行（主人也不能绕过凭证链），文字聊天、记忆、语境助手照常，配置异常时对着她发的显式命令回一句独立的系统不可用提示；并批准 P3-7 方案 B（未绑定身份记独立的过期时间，清理不因停用而停）。停用状态的设计已写入，代码未动。同日第十一轮：项目主人确认 W-1 至 W-7——网页端会产生外部付费调用的角色接口停用时一律拒绝（只读冻结状态，不为网页请求建轮次；只读模型清单的接口照常）、管理员专用的本机引擎调试接口 `local/draw` 不纳入、系统不可用提示定稿为「这个功能暂时不可用。」、未绑定身份过期时间用独立代码常量、兜底清理挂在身份派生入口、管理页显示停用状态（审查文档第十一轮）。核对网页接口时新发现两处边界，第十二轮已由项目主人确认：生图测试的本机引擎分支照常；三个聊天类连接测试照常、社交评估测试停用时拒绝（审查文档 12.1、12.2）。第十二轮列出的两项已于第十三轮确认：网页端停用拒绝的形态为 HTTP 503 加 `statusMessage`（响应契约已定，七个受保护接口的前端兼容性已逐个核对：四处天然兼容，表情包页三处需一行替换、一处批量流程需最小设计，均未实施）；真正的社交评估任务停用时也拒绝（产品行为已定，跨进程技术方案已写出——Worker 启动时独立校验并冻结——待项目主人与独立复核验收，审查文档第十三轮）。第十三轮核查又新增两项待确认：停用期间队列任务的处理方式、跨进程残留窗口是否用数据库加固（审查文档 13.12 的 W-12、W-13）——**两项已于第十四轮由项目主人确认**：W-12 定为方案 A（停用期间不领取社交评估任务、不消耗重试次数、不写失败记录，任务原样保留在队列，恢复且状态协调完成后自动继续；跳过发生在领取之前，Worker 是多任务流水线，其余八类任务照常）；W-13 定为协调重启加数据库协调行（Nitro 与 Worker 各自完成 R19 校验后写一行协调记录，社交评估**每一次真正发起外部模型请求之前**读两行判 state 与配置指纹一致——Worker 侧四个判定点：领取前、建评估记录前、第一次 `fetch` 前、抬预算重试 `fetch` 前，由两进程共用的一个判定函数承担；任一进程未完成校验、状态不一致或协调行读取失败一律拒绝；领取后才被拒绝的任务走释放路径回队列，不消耗重试次数、不写失败记录；Worker 侧 R19 校验失败只冻结社交评估能力，主循环照常启动，不因校验异常停机）。设计文字见审查文档第十四轮 14.1–14.11，专项记录见 `docs/reviews/2026-12-01-第十四轮-W12-W13与Worker隔离修订.md`。三层进度要分开看：**产品决策已确认**（D-1～D-6、R19/R22/R24、U1–U7、群公告废弃、R19 方案 C 及停用期间的表现、P3-7 方案 B、W-1 至 W-13——至此 W 系列产品决策全部落地）；**设计仍待完善**（P3-8 测试断言清单（第十九轮集中整理，**未完成、不得误写为已实现**）、W9/W11/W15 接线测试脚本设计、K2/K6 数据流方案、R19 数值、未绑定身份过期常量的数值、内部历史检索权限、协调行的表结构与部署标识等实施前技术事项、P3-2 拒绝留痕的载体与保留期限（待确认）、表情包页三处的前端兼容改动）；**代码尚未实现**（K1–K9 一条未做，群公告代码未删，停用逻辑、未绑定身份的清理、网页端停用检查、Worker 侧社交评估检查、协调行机制、`inspectSenderDelivery` 三态核验、`turn.run` 嵌套检查均未实施）。第二阶段仍未获批。第十五轮（2026-12-01）：P3-1、P3-4 两项的设计文字已补齐并落地（P3-1 发送器三态 bound/never_bound/ended 与判定顺序，消除 6.15.5 三处文字冲突；P3-4 `turn.run` 嵌套以「当前上下文轮次是否 `open`」为准，已结束轮次的残留上下文不再误拦），专项记录见 `docs/reviews/2026-12-01-第十五轮-P3-1与P3-4规则修订.md`。第十六轮（2026-12-01）：独立复核发现 P3-4 的 `turn.run` 前置检查在 `try/finally` 之前、被拒绝的新轮次会留 open 孤儿，已补生命周期——被前置检查拒绝的新轮次主动 `end()` 收尾、运行中轮次重复 `run` 只拒绝不提前结束外层、清理只遍历本轮自己的集合，测试追加 226–230，专项记录见 `docs/reviews/2026-12-01-第十六轮-P3-4生命周期边界复核.md`。第十七轮（2026-12-01）：P3-2、P3-3 两项收口为完整设计——P3-2 拒绝留痕（字段数据最小化、拒绝原因枚举、日志失败隔离、`turnId` 关联方案）；P3-3 权限先于预算（授权插入位置、八条顺序约束、并发竞态分析），测试追加 231–242，专项记录见 `docs/reviews/2026-12-01-第十七轮-P3-2与P3-3规则修订.md`。第十七轮补充修订（同日）：P3-2 载体「复用 `ModelUsage` 加 `kind: "capability_denied"`」**撤回**（`ModelUsageKind` 是 TS 类型要改、`readDailyUsage`/`summarizeUsageRows` 会把零 token 拒绝行算进 `calls`/`byKind`/`unpricedModels`，改推荐独立载体或进程日志、载体待确认）；关联方案定稿为 `turnId` 归组 + 发送结果走 `recordDelivery`（写消息 `metadata.replyDelivery`）；P3-3 预算语义纠正（`countImagesToday`/`readDailyQuota` 是查询/检查非原子扣除，真正扣减只有 `budget.consume`/`remaining -=`），测试 231–242 修订并新增 243–244；P3-8 明确为**第十九轮集中整理、未完成**。第十七轮最终补充（同日）：`ChannelReplyDelivery` 缺 `text` 字段、纯文字投递无记录，补最小 `text` 结构（`sent`=发送请求成功、`failed`=明确拒绝、`unknown`=无法确认，**非「送达用户」**）；turnId 关联定稿为**方案 A**（消息 metadata 补 `turnId`，因 `buildStoredMessageMetadata` 现不含 turnId、而方案 B 的 `assistantMessageId` 在拒绝发生时尚未生成）；U7 提示分非语音（主回复最后分段）/语音（第二条 sendReply）两态；测试新增 245–252。第十八轮（2026-12-01）：P3-5、P3-6 两项收口为完整设计——P3-5 统一主人身份判断收敛为纯函数 `isOwnerActor(ownerQq, actorUid)`（只答「是不是主人」、不答「有没有权限」，缺失返回 false，isOwner 与 kind 正交、主人不能绕过 R19 停用与 authorize/consume）；P3-6 发送安全约束定稿为「底层网关调用点锚定 + 六条结构断言 S1–S6」（规避别名/封装，AST 边界如实），测试追加 253–265，专项记录见 `docs/reviews/2026-12-01-第十八轮-P3-5与P3-6规则修订.md`。第十八轮最终补充（同日）：`isOwnerActor` 明确只负责 QQ 渠道、网页端「主人」是 `Character.ownerId` 归属校验（与 `ownerQq` 无 bridge，不得仅凭登录状态/昵称/用户 ID 认定主人）；S1–S6 的「识别别名/封装」明确需符号解析（`ts.createProgram`+`TypeChecker`，现有 `ts.createSourceFile` 语法层不够）；发送函数实为四个 `sendOnebot*`（含 `sendOnebotGroupNotice`），S4 白名单分群公告删除前/后两阶段；**本轮仍未获批第二阶段开工**。
- **本机生图：** MOSS 双角色并发图生图已实测通过，完整回归首轮有三项桌面用例失败，逐项复跑通过。旧链路的真实 QQ 投递已核对，新版图生图的真实 QQ 投递待验。见 [双角色验收记录](#moss-reference-concurrency)。

<a id="p1-j-2-egress-gate"></a>

## 2026-12-07 · P1-J-2 第一批出站入口门禁

- **基准与范围**：`main` / `a54e7391deb25961a8ee91f5ef77d2d0736188d9`，开工时工作区干净。仅新增测试及接线，未改生产发送、SnowLuma、数据库结构、迁移或主动业务行为。仍保留普通回复、主动私聊、群冷场、社交定向联系、群公告及收藏夹维护的现行入口。
- **已落地**：`yarn test:onebot-egress-boundary` 扫描 `server/` 与常驻主动发送入口，记录真实调用白名单；它随 `test:all` 执行。明确区分主动私聊、群冷场纯文本和社交定向 @，同时约束普通消息管道及直接 HTTP 连接地址的可识别使用。见[设计与实际调用清单](../2026-11-27-UNKNOWN-语义与第二阶段权限前置审查.md#p1-j-2-egress-ast)。
- **工程验收**：专项扫描 572 个服务端源文件及常驻入口，匹配 40 处调用、14 处 `httpUrl` 读取，拒绝 16 个真实源码的内存变异（最终单跑约 41 秒）。共享跑批器定向回归 14/14 通过，覆盖旧发送器 AST、回复、公告、收藏同步及三类主动业务的非数据库测试。`yarn lint` 通过（0 error，9 条既有 Vue 格式 warning），`yarn typecheck`、门禁脚本单独类型检查、`yarn check:tests`、`yarn check:privacy` 均通过。未重跑全量套件、生产构建或数据库测试；未接入真实 QQ、模型或数据库，远端 CI 和真实环境隔离未验收。
- **未完成与下一步**：P1-J-2 尚未完成。先验证实际网关能否在执行点按账号与代次撤权，并提供可归因、跨重启的逐请求终态及迟到拒绝证据；再推进受控入口、共享栅栏、账本及原归属转录。当前仅为源码回归检查，不能证明跨进程、跨网关隔离或旧代次已排空。

<a id="p1-j-2-local-ledger"></a>

## 2026-12-07 · P1-J-2 G0 与 B2-1

- **G0 不通过。** SnowLuma v2.4.0 的账号实例查询、普通协议回执和实例停流已有本机发行包静态证据，缺少发送执行点代次撤权、持久请求幂等、可信逐请求终态及不可逆取消。未访问运行中的网关。第一批 AST 门禁已通过本地专项与全量验收。
- **B2-1 范围。** 基于 `b7ad1e2f` 实施本地不可变请求账本、数据库租约与交接前取消。交接标记后禁止重派；协议回执仅表示未验证确认，未知结果保留。生产发送与网关不接线。
- **B2-1 核心代码验收完成，最终提交 `89d80d6`。** 触发器以 `clock_timestamp()` 同时判定租约并写交接时间，直接 SQL 伪造历史时间被拒绝。按本批提供的 CI 结果，三个 Job 均通过，全量 299/299 已执行通过，跳过 1 项。生产发送尚未接管，SnowLuma 执行点撤权仍缺失。
- **B2-1 实施记录。** 新迁移只增加 `onebot_egress_requests`、状态枚举、索引、行约束与状态守卫。`yarn test:onebot-egress-ledger` 验证快照。`yarn test:onebot-egress-ledger-isolated` 本机使用显式专用 `YILING_EGRESS_TEST_ADMIN_URL`，CI 使用既有测试服务，由父脚本建库、迁移、运行两个 DB 子用例并验证删库。临时 PostgreSQL 16 验证了两个 Prisma Client 和三个独立进程竞争、并发重复/冲突请求、取消与交接竞争、旧租约、交接进程崩溃、连接中断回滚与恢复、重复转换。迁移与 Prisma Schema 无差异，现有 AST 门禁、lint（0 错误、9 条既有 Vue 警告）、typecheck、build、测试清单和隐私检查通过。未重跑全量套件。未连接业务库或 SnowLuma，未发送真实消息。
- **B2-2 本地协调器核心已通过独立复核。** 业务接缝两处 P2 见下方 B2-2a 实施记录。 固定门保护首次栅栏建立和所有协调写操作。键为本地连接、平台和被联系人，群目标保留在请求中。冻结可按原操作查询，标记后的未知结果及未验证回执保留栅栏。主动私聊、Web 来源和社交联系仅有显式进程内替身入口，既有 Web handler 与常驻 Worker 未启用。旧管理 API 未参与协调门，也未实施删除、解绑或换号。
- **B2-2 本地验收。** 隔离 PostgreSQL 的账本及协调器专项、独立进程跨路径竞争与崩溃重启、提交回报丢失替身、冻结和归属变化用例通过，临时库清理及 Schema 差异检查通过。lint、typecheck、build、AST 边界及主动策略专项通过。尚未端到端驱动普通和 Web 私聊及社交 tick 的完整模型与业务夹具，未重跑全量套件或远端 CI。没有连接真实网关或业务数据库。
- **后续批次。** 先独立复核本地协调与替身接线，再落实管理侧两阶段协调和部署查证。生产切换与安全排空放行等待网关等价能力及实际出口隔离证据。见 [G0 与分批修订](../2026-11-27-UNKNOWN-语义与第二阶段权限前置审查.md#p1-j-2-g0-b2)。

<a id="p1-j-2-b2-2a"></a>

## 2026-12-08 · P1-J-2 B2-2a 业务接缝修复

- **基准与复核。** `main` / `b4e10ec1631e01c68aa0305f287ee147d3bb804`，开工时工作区干净。B2-2 协调器核心已经独立复核。本批处理业务接缝的两个 P2 和指定 P3。对本批差异另行独立检查后，固定 tick 的模拟选项，将模拟成员核验异常归入当前角色的核验失败，并将协调器入口纳入 AST 白名单。
- **两处 P2。** 私聊意图与社交尝试继续使用稳定请求 ID。已有相符请求按原快照对账并返回账本状态，阻止重新生成正文和重新领取。目标、来源、归属变化及并发双正文继续按冲突拒绝，协调失败归入当前角色结果。模拟在业务操作前核对显式隔离授权、缓存 Prisma 的连接配置与实际数据库名。回执不写入业务 `SENT` 或正式转录，未知和未验证回执继续持有栅栏。
- **P3 收口。** 固定门下的实际锁顺序已核对并同步至主审查。请求和收件人栅栏补充 `TRUNCATE` 防护。复用 `parseBindingRoutingKeys`，保留协调器与业务群路由各自的群目标准入语义，差异已登记。账本变更、原始 SQL 和协调器入口受 AST 边界检查保护，测试夹具是显式例外。
- **验收。** 隔离 PostgreSQL 16、回环 HTTP 模型和 FakeTransport 实际驱动两条 tick，覆盖普通、Web 主人、社交来源、跨路径竞争、同键不同正文、后续角色继续执行、隔离拒绝、社交权限与角色扮演复查、交接提交响应丢失和栅栏保留。使用合成 OneBot 回执回归既有非模拟路径。隔离账本与协调器继续覆盖独立进程竞争、崩溃重启、旧 token、冻结和对账。迁移与 Prisma Schema 差异检查通过。
- **专项结果。** `yarn test:onebot-egress-boundary` 通过，跟踪 45 个调用、14 处 URL 读取与 20 个写入位置，拒绝 30 个变异。`yarn test:onebot-egress-ledger`、`yarn test:onebot-egress-ledger-isolated`、`yarn test:proactive`、`yarn test:proactive-db`、`yarn test:social-proactive-contact-policy` 通过。数据库子测试结束后确认临时库已删除。`yarn lint`（0 错误、9 条既有 Vue 警告）、`yarn typecheck`、专项脚本类型检查、`yarn build`、`yarn check:tests` 均通过。
- **全量与隐私。** 临时 PostgreSQL 内执行 `yarn test:all`，296/300 通过、无跳过。全量运行期间的 AST 接线清单与业务测试夹具各有一项失败，修正后分别以最终版本专项复验通过。其余两项为桌面安装和桌面身份测试的 Windows ACL 检查失败。全量未在最终快照上重跑，远端 CI 未执行。`yarn check:privacy` 通过号码扫描，本环境没有昵称拒绝清单。
- **后续与阻塞。** 迟到证据、账本保留和清理、管理侧两阶段协调留待后续批次。Web handler 与常驻 Worker 没有模拟入口。本批没有连接业务库、真实 SnowLuma 或发送真实 QQ 消息。生产切换等待出口独占、执行点代次撤权、持久幂等、可信逐请求终态及排空证据。见[主审查](../2026-11-27-UNKNOWN-语义与第二阶段权限前置审查.md#p1-j-2-b2-2a)。

<a id="p1-j-2-b3-1"></a>

## 2026-12-08 · P1-J-2 B3-1 管理变更协调设计

- **设计阶段，待独立复核。** 基准 `c5eef9c9fdce1d8fa0507a60c71c36f1dc09b443`。项目主人已报告 B2-2a 基准的 GitHub Actions 通过。按 J2-5、补充 B、最终变更条件和 J2-4 盘点管理及维护写入口，整理操作幂等、两阶段事务、锁序、证据保留、迁移与验收计划。见 [B3-1 设计](../reviews/2026-12-08-B3-1-管理变更两阶段协调设计.md)。
- **放行边界。** 下一步独立复核入口覆盖、实际写表及级联、同账号多路径和证据校验。实施需另行授权。SnowLuma G0 缺口仍阻塞真实删除、解绑与换号接入。当前仅做源码、合同、Schema 和迁移的静态审查，故障矩阵待执行。

<a id="private-history-projection-test"></a>

## 2026-12-07 · 私聊历史测试与安全投影同步

- **基准与范围**：`0580d35ac45336ef35797a9d1335e7c189b9068c`。`a6f18180` 已规定来源不明的 QQ USER 历史只向模型提供安全占位；原数据库测试仍要求原文。此次只同步[私聊历史测试](../../scripts/test-private-channel-history-db.ts)与[B1 验收设计](../reviews/2026-12-06-普通聊天历史视觉描述隔离-设计修订.md#private-history-projection-acceptance)，生产投影、数据库结构、迁移文件和出站 AST 门禁均未变。
- **回归证据**：在回环模型的真实请求中分别检查来源不明的 NULL-ID USER 保留为占位、原文不进入任何字段，以及经真实管道写入的首轮 USER 历史仍保留原文。保留 NULL-ID ASSISTANT、排除本轮预写、上下文承接、跨会话隔离和 SQL 选择计数。不给合成旧行添加来源元数据。
- **验收状态**：独立私聊历史用例及协作隔离套件在全新临时 PostgreSQL 16（UTC）中通过，未连接业务库。AST 门禁独立运行及全量内均通过，lint（0 错误、9 条既有 Vue 警告）、typecheck、build、测试清单和隐私检查通过。全量首轮 297/298 通过，仅群会话归位测试因全新库未按 CI 预置开发用户而失败。另启临时库并按 CI 流程预置合成开发用户后，归位用例独立通过，全量复跑 298/298 通过、无跳过（13 分 24 秒）。最终整份 HTTP 请求体的哨兵断言另行复跑独立用例与协作隔离套件，均通过。远端 CI 未重跑。

<a id="ui-loading-skeleton-b5"></a>

## 2026-12-07 · 前端 UI 加载状态与首屏骨架（B5 系列）

- **范围与基准**　最后一笔 UI 代码提交是 `7c5f4f1a`，其后只有文档提交。首次登记时 `main` 为 `7a6cab5d`；同日按 `2430cf0a` 复核，本地与 `origin/main` 一致，工作区干净，代码自 `7c5f4f1a` 起未变。五个批次都只改模板分支、样式和测试脚本，没有改 API、请求时序、竞态守卫和错误处理。提交正文的批次前缀是「C3-c · B5-x」，`C3-c` 是当时的批次代号，按这个前缀检索可以定位到各批的原始提交说明。批次细节、尺寸取舍和遗留清单见[改造计划第 5 节](../../UI_REDESIGN_PLAN.md#b5-loading-skeleton)，现行规范见[设计规范第 5 节](../../UI_DESIGN_SYSTEM.md)。
- **复核时补记（按代码核对，不是规范要求）**　四个页面的骨架出现条件不同，这是各页原有读取逻辑的结果：目标页和成长总览每次读取都出现骨架（读取开始时先清空列表或总览），已有数据时刷新表现为内容消失再出现；阶段总结和用户管理只在列表为空时出现骨架，已有结果时刷新保留原有的行。骨架对读屏隐藏**不覆盖全部骨架**：带 `aria-hidden="true"` 的是目标页的骨架卡、阶段总结的骨架行、成长总览的各分区和用户管理的骨架列表容器；成长总览的主视觉文案块和骨架容器本身没有，忙碌由容器上的 `role="status"` 与 `aria-busy="true"` 表达。前两页的刷新跳变已登记为后续可评估的 UI 优化事项（改造计划 5.7），本次未改代码、未改变产品行为。

| 批次 | 提交 | 内容 | 状态 |
|---|---|---|---|
| B5-1 | `5e6fb718` | 记忆详情与回收站读取、知识候选区、调用日志四处，加载不再借用空态容器 | 已合并；没有该提交单独的运行记录，下一次运行（`71fbd7ea`）整体通过，其中包含本提交的改动 |
| B5-4 | `71fbd7ea` | 人设列表加载不再遮住整页，对话详情的加载只遮对话主区 | 已合并；该提交的 GitHub Actions 整体通过 |
| B5-2 | `f8c6c7e9` | 目标、成长总览、阶段总结、用户管理四个页面的首屏骨架按真实结构重画 | 已合并；该提交的 GitHub Actions 失败（全量测试与 Windows 安装引擎作业，见下） |
| B5-2a | `e93facbb` | 修正骨架尺寸偏差，骨架跟随窄屏断点，新增模板结构断言 | 已合并；该提交的 GitHub Actions 失败（全量测试，见下） |
| B5-3 第一阶段 | `7c5f4f1a` | 骨架圆角令牌化（`--radius-sm`、新增 `--radius-pill`），结构测试工具抽到 `scripts/lib/skeleton-assert.ts` | 已合并；独立复核有条件通过；该提交的 GitHub Actions 失败（全量测试，见下） |

- **独立复核**　B5-3 第一阶段于 2026-12-07 完成独立复核，结论是有条件通过，没有 P0 和 P1 问题。复核核实了三点：生产样式里圆角令牌只在 `main.css` 定义一次（`tools/mock/` 下两个静态 mock 页面各复制了一份 `--radius-sm: 8px` 等变量，不参与应用构建，此前写成「全仓库没有第二处定义」不准确）；用真实规则在浏览器里对比令牌写法与字面量写法，七条规则乘六档宽度共 42 组，圆角和盒尺寸全部一致，布局尺寸没有变化；十项变异全部被结构测试拦住，`as const` 和 CSS 空白重排不会误报。B5-1、B5-4、B5-2a 的独立复核记录本文档没有收录；B5-2 做过独立复核，指出的偏差由 B5-2a 修正。
- **实际测试结果**　B5-3 第一阶段提交记录的专项与工程检查（`test:page-load-states`、`test:goals-page`、`test:snapshot-page-races`、`test:empty-state`、`check:sfc`、`check:tokens`、`check:privacy`、`check:tests`、`lint`）通过，独立复核在 `7a6cab5d` 上重跑其中 `test:page-load-states`、`test:goals-page`、`test:snapshot-page-races`、`test:empty-state`、`check:sfc`、`check:tokens`、`check:tests`，全部通过。GitHub Actions 在 `7c5f4f1a` 的运行中，类型检查、隐私门禁、样式契约门禁、ESLint、Nuxt 生产构建、OpenAPI 契约、全新 clone 安装、Windows 安装引擎各步骤通过；全量测试这一步报告 296 项中 295 项通过、1 项失败（`scripts/test-private-channel-history-db.ts`）。
- **历史全量测试失败（不属于 B5，见[测试契约修订](#private-history-projection-test)）**　要分清证据和推断。**直接证据**：`7c5f4f1a` 的日志记录全量测试 296 项中 295 项通过、1 项失败，失败的是 `scripts/test-private-channel-history-db.ts` 第 51 行的断言（由 `test-assistant-collaboration-isolated` 带起）：私聊历史里平台消息 ID 为空的用户消息，原文应被保留。**成因**：`a6f18180`（「统一公开历史投影」的代码提交）新增的 `server/utils/public-chat-history.ts` 规定这类消息的内容显示为不可用，与旧断言相反；现已按项目主人确认同步测试契约，见上方修订。**推断**：`a6f18180`、`e93facbb`、`f8c6c7e9` 等提交的运行结论都是失败且失败在同一步骤，据此推断是同一条断言，日志需要登录才能查看，没有逐笔核对。在不含 B5-3 改动的 `e93facbb` 上本地运行，同样在这一行失败。本条不阻塞 B5 各批次的代码验收，但在修复之前 `main` 的 CI 不能全绿。
- **GitHub Actions 现状（2026-12-07 复核）**　按公开接口读取作业与步骤结论（日志仍需登录）：`71fbd7ea` 整体通过；`5e6fb718` 没有单独的运行记录；`f8c6c7e9`、`e93facbb`、`7c5f4f1a` 和复核时的 HEAD `2430cf0a` 失败的步骤都只有「全部测试（共享清单，去重执行）」，`f8c6c7e9` 另有 Windows 安装引擎作业的一步失败。全量测试失败的是哪一条断言，对 `7c5f4f1a` 有日志为证，对其余提交是按失败的步骤和本地复现推断的。
- **待处理**　成长总览的骨架只对齐正常数据，读取失败和空数据时页面比骨架矮；目标页的骨架只对齐手工记录卡；阶段总结多栏下骨架行比真实行矮 4.6；骨架里还有四处圆角没有令牌化（全局 `.sk` 5px、`.sk-art` 10px、`.sk-stat-value` 6px、`.sk-h3` 4px）；结构测试存在若干盲区和对格式敏感的地方。**后续可评估（未立项、未授权）**：目标页和成长总览刷新时清空换骨架带来的跳变；B5-4 人设刷新的潜在重复请求（未复测，不认定为缺陷）。逐条说明见[改造计划第 5.6、5.7 节](../../UI_REDESIGN_PLAN.md#b5-loading-skeleton)。
- **暂缓或未做**　`SkeletonRepeat` 公共骨架组件没有被采纳，代码里不存在，也没有抽取其他公共骨架组件；这是当前的设计决定，不代表存在已规划的第二阶段，B5-3 只完成了第一阶段，后续阶段未定义、未立项、未授权。Electron 窗口、读屏软件和项目主人的截图走查都没有做。B5 系列完成后 UI 改造的其他批次是否开展，等项目主人决定。

<a id="moss-reference-concurrency"></a>

## 2026-12-05 · MOSS 双角色图生图接入

- **范围与基准**　基于 `main` 的 `aa18cd2b`。MOSS 复用角色正式形象参考图的既有传递方式、逐次随机上传文件名和按角色的本地落盘。模板按请求复制，第一段采样接参考图，后续精修沿用模板。`MOSS_8g_plus` 的 API 格式模板已装到本机源码版数据目录，个人工作流留在本地。
- **真实并发**　隔离 ComfyUI 0.46.3 使用本机 MOSS 权重，两个虚构角色并发请求。队列同时记录一项运行、一项等待，单 GPU 顺序执行。红狐和蓝企鹅的上传文件名不同，文件哈希分别与原图一致，各自的 ComfyUI 历史图连接正确的 `LoadImage`。两项均从第二段 `SaveImage` 取图，结果分别落入对应角色目录。实测设置为 `0.5 MP`，首段 `denoise=0.42`，输出分别为 `1168×816` 和 `816×1168`。本机证据目录名为 `yiling-moss-plus-2026-12-05-badebe1c`。
- **完整回归**　以 `eace0a85` 加本地 MOSS 差异为快照，在隔离源码副本和临时 PostgreSQL 执行 `yarn verify:local`。Schema、类型、SFC、隐私、样式和测试清单均通过。首轮执行 294 个脚本，291 个通过、3 个桌面用例失败，命令退出码为 1。网页就绪用例单独复跑两次通过，安装器和桌面身份用例在测试进程显式使用 Windows PowerShell 模块路径后复跑通过。OneBot 端到端、生图及工作流专项首轮通过。被跳过的末尾 Lint 和生产构建已在另一隔离副本补跑通过，Lint 有 9 条既有警告。单次全链绿灯与独立复核尚未取得。
- **真实 QQ 投递**　项目主人确认送达，适配器日志和对应主人私聊的只读记录一致。该轮由已核验的提议确认触发，MOSS 以 `text_to_image` 出图并记录 `sent`。旧自然语言正则仍负责识别出图提议，统一显式命令的生产执行接线属于后续阶段。新版 MOSS 参考图送达未通过该轮覆盖，现有 QQ 适配器未重启。所有回归写入临时库，正式数据库仅用于该次只读核对，正式角色素材未参与。

<a id="ui-visual-batch-1"></a>

## 2026-12-04 · 第三阶段 UI 改造第一批视觉整改

- **范围与基准**　`main` / `dd087c9b`，工作区干净，本地与 `origin/main` 一致，直接在 main 实施。只改样式与一处纯视觉的模板包裹层：不碰 API、请求状态、权限、分页与筛选逻辑，也不动 `d3e3a74f` 与 `dd087c9b` 的读取状态、危险确认与竞态代码。改动文件：`app/components/DaysWorkspace.vue`、`app/components/MemoryWorkspace.vue`、`app/assets/css/main.css`、`app/pages/characters/[id]/settings/stickers.vue`。
- **忆泡目录吸顶**　`.day-list` 的 `top` 由 `20px` 改为 `calc(var(--topbar-h) + var(--sp-3))`（68px），与日记页 `.rail` 同一套算法，`max-height` 同步扣掉顶栏与间距。标题与搜索框用 `.day-list-stick` 单独吸附：目录内部滚动 420px 后标题与搜索框仍停在面板顶部（偏移 0），日期列表照旧独立滚动。
- **忆泡辅助文字**　`.day-item-meta`（日期条数）改 `--text-2`，`.event-head`、`.event-meta`（时间/地点/相关人）、`.archived-title`、`.original-role`、`.original-group-n` 由 `--faint` 改 `--dim`，并清掉后置样式块里同值的重复声明。面板里的 `.muted-note`（「N 天」「已隐藏 N 条」「最近 N / M 条」）统一 `--dim`，用 `:not(.is-error)` 保证红底错误块仍走 `--red-text`。
- **重要度与分组**　核对后确认 `83ad484a` 已把 `.timeline-importance` 与 `.memory-category-tabs button` 落在 `--dim`（实测 4.68:1，选中态 4.74:1），本轮不重复修改，只删掉后置块里与前置声明重复的 `.timeline-importance` 颜色行，并把前置声明从 `--faint` 对齐成 `--dim`，避免有人再被旧声明误导。
- **任务失败标签**　`.pill-rose` 前景由 `--rose`(#b34d67, 4.41:1) 改为 `--red-text`(#8e2739)，底色仍是 `--red-soft`，实测 7.37:1；`main.css` 里那条「语义色文字按 AA 加深」的注释补上 rose 的原值。失败仍是红系，卡住沿用同一标签不变。
- **表情包缺图字号**　删掉 `.trash-thumb.is-missing` 单写的 `font-size: 11px`，回收站缺图占位回到与列表、编辑弹窗同一档 12px；琥珀前景对琥珀软底 5.27:1。
- **对比度实测**（Chrome，`getComputedStyle` 取色后按 WCAG 相对亮度计算）　日期天数 4.93、日期条数 8.29、年份星期 4.93、事件时间 5.25、地点与相关人 4.93、存档条数 4.93、原文来源角色名 4.93、来源分组序号 4.68、重要度 4.68、分组按钮 4.68 / 4.74、失败标签 7.37、等待重试 5.27、已完成 4.81。
- **校验**　`yarn check:sfc`、`yarn check:tokens`（88 文件通过）、`yarn check:privacy`、`yarn lint`、`git diff --check` 通过（Lint 仍是既有的 9 条属性顺序警告）。`test:days-page-races`、`test:memory-page-races`、`test:page-load-states`、`test:danger-confirm` 通过。Chrome 在 1280 / 1440 / 1920 三个宽度实拍四个页面，整页横向溢出均为 0。
- **待验与遗留**　Electron 运行时在本机会话里启动即退出（`electron --version` 退出码 3），Electron 源码窗口未取到截图，需要在本机正常桌面会话里补拍。本地库没有失败任务与缺图回收站样本，失败标签与缺图占位是用同一张样式表的真实类名在页面内取证，未写入任何数据库行。`scripts/test-memory-knowledge-request-page.ts` 在当前 main 上失败（`dd087c9b` 改了 `loadDetail` 的早退条件后，切日期不再关闭知识候选弹窗），在 `d3e3a74f` 上通过，属既有业务逻辑回归，本轮按「不改业务逻辑」未处理，已报给项目主人。

<a id="read-failure-and-danger-confirm"></a>

## 2026-12-04 · 第一批业务交互：读取失败状态与危险确认

- **范围与基准**　基于 `main` 的 `1f97347d`，按 P1 审查：只改展示状态与确认框交互，未改 API 契约、权限、任务重试与取消规则、角色与记忆删除语义。涉及 `tasks.vue`、`users.vue`、`characters/index.vue`、`DaysWorkspace.vue`、`SnapshotsWorkspace.vue`、`MemoryWorkspace.vue`，新增 `app/utils/confirm-danger.ts`。
- **根因**　六处读取的 `catch` 只弹提示或干脆空着，同时把列表清空，模板只有「有数据 / 无数据」两态，失败必然落进「还没有…」；用户管理的登录审计原来在 `catch` 里只写了一句注释，所以失败静默显示成「还没有登录记录」。统计带在失败时继续显示 0，等于伪造空数据。
- **状态处理**　统一成「加载中 → 首载失败（错误块 + 重试）→ 空态（筛选无匹配 / 确实没有数据两套文案）→ 列表」，并区分「刷新失败但已有数据」：保留旧列表，在列表上方标明这次没刷新成功并给重试。失败不再清数组，未读成功时计数显示「—」。重试调原读取函数，不新增请求。
- **危险确认**　新增 `confirmDanger()`：`autofocus: false` 后在弹窗挂载时把焦点放到取消键，确认键用 `--red` 实底（`main.css` 只加一条作用于该类的规则）。取消任务的安全操作是「保留任务」，删除角色与永久删除记忆为「取消」。未改 Element Plus 全局默认，`AccessibleDialog` 审计后未改（它已优先聚焦 `[data-autofocus]`，知识页危险确认也已标在取消上）。
- **测试**　新增 `scripts/test-page-load-states.ts`（9 个场景）与 `scripts/test-danger-confirm.ts`；Chrome 用隔离库与虚构角色注入 503，验证首载失败、刷新失败保留数据、审计失败、三个记忆页失败，以及三处确认框的初始焦点、危险色、Enter / Tab / Esc 与关闭回焦。`check:sfc`、`check:tokens`、`check:privacy`、`typecheck`、`lint`、`git diff --check` 通过；用户、忆泡日历、阶段总结、长期记忆四个页面竞态回归通过。
- **续查与补修**　接续 `d3e3a74f`。忆泡保留筛选失败前的日期与正文，分页区分已展示页和待重试页，阶段总结重试回到实际失败的详情或来源页。长期记忆统计保留上次成功结果并提供独立重试。角色删除确认关闭后回焦「更多」，删除最后一个角色后回焦「创建角色」。两个专项已登记为 `test:page-load-states` 与 `test:danger-confirm`。
- **续查验证**　Chrome 和 Electron 源码窗口使用隔离构建、虚构数据和浏览器请求替身，复现首载 503、刷新失败保留上次结果、空列表、筛选无匹配、登录审计失败和重试成功。三个危险操作均验证红色确认键、安全初始焦点、Tab／Shift+Tab、Enter、Esc、回焦及确认后只发出一次原有写请求。SFC、测试清单、类型检查、Lint、隔离构建及相关页面竞态与角色删除失败回归通过。未接真实数据库，安装版 Electron 和读屏仍待验。本批补修留在本地，等视觉改动完成后一起复核。

<a id="tasks-desktop-ui"></a>

## 2026-12-04 · 第二阶段任务监控桌面改造

- **范围与基准**　`main` 上的 `acd75ed`，工作区干净，直接在 main 实施，不建 worktree。按 P1（纯展示）审查，改动只有 `app/pages/tasks.vue` 的模板与样式：分页与每页条数、状态筛选与计数、关键词防抖、请求代次、失败任务重新入队、卡住任务的租约判断与回收、待执行任务取消、运行中不可强制取消、Worker 执行、周期扫描、详情与清理审计结果，全部沿用原处理函数与请求参数，没有新增或删除业务判断。[设计规范](../../UI_DESIGN_SYSTEM.md) · [改造计划](../../UI_REDESIGN_PLAN.md)
- **本次完成**　页面改为定高工作台（`calc(100dvh - 顶栏)`）：页头、告警、筛选常驻，只有任务列表纵向滚动，分页固定在面板底部。改前 1440×900 下分页在 y≈1568，必须整页滚动才能翻页；改后三个宽度都在首屏内。任务单元格里的角色副行拆成独立列，宽屏多出的宽度分给任务与周期两列，不再出现一大片空白。状态标签加固定图标，并把「待执行」从琥珀改回中性：失败与卡住仍是红、待重试琥珀、运行中蓝、成功绿、跳过与取消中性。详情弹窗按「周期范围 → 执行情况 → 清理结果 → 租约 / 失败原因」分层，失败正文由 12px 提到 14px，卡住任务单独给租约块。页头只留一个主操作（扫描到期周期），详情里重新入队升为主按钮、取消任务降为红色文字，二次确认沿用原 `ElMessageBox`。
- **功能核对**　筛选「失败 / 待重试」后 5 行标签全为失败或待重试；卡住任务详情含「租约已过期」；键盘从搜索框 Shift+Tab 回到筛选 chip，Enter 切换后 `aria-pressed` 与结果同步；每页 100 条时列表内部滚动（内容 1468px / 可视 485px）而分页不动；空结果给出关键字说明与重置入口。Chrome 与 Electron 源码窗口执行同一套断言。
- **视觉验收**　两个虚构角色、27 条任务（覆盖七种状态、一条租约过期的卡住任务、一条带审计结果的清理任务），在 1280×900、1440×900、1920×1080 对照改前改后。三个宽度都没有整页横向溢出、没有行内文字被截断；列宽（任务/角色/范围/状态/尝试/时间）在 1280 为 245/120/213/116/58/100，1920 为 530/229/459/116/58/100。滚动条沿用 `main.css` 的全局 10px 规则，与聊天会话列表、日记日期目录同一条，没有给任务页单写一套。证据在本地 `.data/tasks-ui-2026-12-04/`（`before-*`、`after-*` 共 20 张，`after-chrome.json` 与 `after-electron.json` 记录列宽、溢出与交互断言）。
- **工程回归**　`yarn check:sfc`、`yarn check:tokens`、`yarn check:privacy`、`yarn typecheck`、`yarn lint`、`git diff --check` 均通过；`yarn test:memory-job-lease`、`test:scheduler`、`test:memory-job-concurrency` 通过。Lint 只剩角色模型设置组件的 9 条既有警告。`yarn build` 在隔离副本（同一份源码与依赖）中构建成功：本机另有一个开发服务占用主目录的 `.nuxt`，本轮不打断它。
- **待验**　Electron 安装版、读屏软件、真实任务执行（Worker 与周期扫描只验了界面与请求路径，未在隔离库触发模型调用）未测；生产产物未做真实登录冒烟。
- **已知未改**　`UPDATE_LONG_TERM_MEMORY` 的失败任务不在可重新入队类型内（沿用原 `canRetry` 条件），界面只能看失败原因。这是既有业务规则，按「不改业务逻辑」保留并记录，等单独决定。

<a id="journal-desktop-ui"></a>

## 2026-12-03 · 第二阶段日记手账桌面改造

- **范围与基准**　本地与 GitHub `main` 开工时均为 `2731a187a9235d9a77ed2b71e94776159b6c05b3`，工作区干净。按 P1 审查，改动限于日记页的模板、样式和读取状态展示。版本、来源、日历时区、角色隔离及各异步序号沿用既有路径。[设计规范](../../UI_DESIGN_SYSTEM.md) · [改造计划](../../UI_REDESIGN_PLAN.md)
- **功能验收**　Chrome 使用两个数据不同的虚构角色和隔离 PostgreSQL。通过换日、月份筛选、列表分页、内容分段、来源统计和忆泡跳转、编辑、重写、打开历史、恢复及角色切换。编辑、重写和恢复分别追加版本，取消确认时版本号保持原值。手账引用仍指向原日记版本。重写仅替换外部模型响应。浏览器另行注入迟到响应和读取失败，验证恢复、快速换日及编辑或历史弹层打开时的角色切换。
- **工程回归**　`yarn check:sfc`、`yarn check:tokens`、`yarn check:privacy`、`yarn typecheck`、`yarn lint`、`yarn test:journal`、`yarn test:journal-page-races`、`yarn test:journal-flow-db`（独立 PostgreSQL）和 `yarn build` 均通过。Lint 为 0 错误、9 条角色模型设置组件的既有警告。页面竞态脚本执行真实页面处理函数和模拟请求，数据库专项使用真实 PostgreSQL 和模拟模型。生产产物经仓库的 Windows 启动入口验证健康检查、真实登录、日记 SSR 和隔离库版本读取。
- **视觉验收**　Chrome 与 Electron 源码窗口使用同一批虚构数据，分别通过 1280、1440、1920px 检查。比较长文、目录滚动、只写一种文本、空态、历史抽屉及编辑弹窗。1440 和 1920px 的正文宽度均为 640px。隔离证据位于本地 `.data/journal-ui-2026-12-03/`，`before-*.png` 和 `after-*.png` 共 28 张，`functional-chrome.json` 和 `functional-electron.json` 记录交互检查。
- **待验**　Electron 使用独立配置目录和启动器已有的 `--no-sandbox` 回退参数检查源码窗口。安装版、读屏软件、真实模型及远端 CI 留待后续验证。下一步由项目主人走查截图和实际阅读体验。

### 日记手账缺陷修复

- **基准与状态**　基于本地与 GitHub `main` 的 `db8ad157` 修复桌面改造复核发现的竞态。按 P3 角色切换与异步边界检查，工作区变更待独立复核。
- **修复**　历史恢复在确认前锁定操作，跨异步边界核对角色和操作代次，按抽屉实例刷新原历史。切换角色时清空日期目录和分页状态。日记读取按现有响应语义区分当天无记录和角色不可用。
- **验证**　页面竞态回归共 14 项通过，新增项断言请求代次、目录和抽屉状态、两种 404 以及重复触发。Chrome 使用两个虚构角色和隔离 PostgreSQL 验证了恢复与换角、抽屉切换和错误反馈。浏览器与工程记录在本地 `.tmp/journal-recovery-20261203/`。独立复核为下一步。

## 2026-12-03 · 前端 UI 第一阶段公共设计基础

- **状态**　桌面范围的实施与本地专项验收已完成，项目主人已确认提交。仓库风险分级 P1。
- **本次完成**　260px 侧栏保留唯一角色入口。长名称可换行，多角色菜单可滚动，读取失败有独立反馈。公共筛选提供 32px 和 28px 两档，聊天、任务监控和形象档案版本筛选已接入。日常生活、成长总览各保留一个页面主标题，角色菜单、记忆体检和档案版本时间的字号与对比度已校准。
- **提交**　分支 `ui/stage-1-foundations`，基准 `b1a666d`，本次提交包含第一阶段实现与验收记录。
- **专项验收**　Chrome 和 Electron 源码窗口用隔离 PostgreSQL 及虚构角色检查了 1280px、1440px、1920px，另检查 1100px 的缩窗容错。验证聊天、日记、长期记忆、角色设置路径、记忆选择、迟到聊天响应、筛选键盘焦点和标题层级。记忆体检结果与角色列表失败由浏览器注入测试数据。
- **工程回归**　`yarn check:tokens`、`yarn check:sfc`、`yarn typecheck`、`yarn lint`、`yarn check:tests`、`yarn check:privacy`、`yarn build` 退出码均为 0。选定的 `yarn test:all --only` 回归 14/14 通过。Lint 仍报告角色模型设置组件的 9 条已有警告。
- **描边复核**　公共筛选与角色切换按钮沿用原有无描边风格，默认和悬停使用底色区分。筛选保留玫粉选中样式，键盘操作保留焦点环。样式 Token 检查与生产构建通过，Chrome 在 1280px、1440px、1920px 验证了实际样式、筛选和角色菜单。
- **CI 与真实使用验收**　当前交付为本地结果。Electron 在测试启动时使用 `--no-sandbox` 和独立配置目录。安装版、读屏软件、真实用户数据及全量回归待验。
- **下一步**　由项目主人决定是否合并本批并启动第二阶段。

## 2026-12-03 · 聊天会话切换修复

- **状态**　P2 修复待独立复核。实施基准为 `main` 上的 `e65bf12`，相对指定基准 `46a47d2` 仅新增文档提交。
- **本次完成**　聊天页分别记录当前选择和已加载的会话。切换期间保留左侧列表，右侧旧消息隐藏，发送入口暂停。加载失败可重试原目标。仍沿用共享代次拒绝迟到响应，成功后按实际会话更新 URL。
- **专项验收**　原基准复现 A 切到 B 时旧历史仍可见。新增的聊天页回归 9 个场景通过，覆盖切换、失败重试、迟到响应、跨角色、搜索、归档恢复、发送和草稿。页面脚本、请求与代次相关回归共 15/15 通过。
- **工程回归**　提交前重跑 `yarn typecheck`、`yarn check:sfc`、`yarn check:tests`、`yarn check:privacy` 和定向 ESLint，均通过。页面脚本、API 请求与会话代次相关筛选回归共 20/20 通过。此前默认 `yarn build` 在 Windows Nitro 写入目录和依赖联接时遇到 `EPERM`。临时目录的生产构建完成，以复制替代被拒绝的依赖联接，并核对服务器入口及相关依赖产物。
- **验收边界**　专项用例运行真实页面脚本和模拟请求，浏览器、真实数据库与模型未实测。下一步为独立复核本次修复及回归证据。

## 当前工作状态

**批次 3 已获代码实施授权。本轮阶段 0 基线和阶段 1 资源生命周期基础设施待独立复核。** 后续阶段的消息、轮次、发送及关停预算接线尚未开始。下表旧的「P3 九项设计全部完成」属于 2026-12-01 盘点，批次 3 以本次交接为准。

| 板块 / 工作 | 当前状态 | 已知进展 | 下一步 / 完成条件 |
|---|---|---|---|
| 当前工程 CI | **全量测试失败，根因在 B5 之前（2026-12-07 按 `2430cf0a` 复核）** | `71fbd7ea` 的 GitHub Actions 运行整体通过；从 `a6f18180`（统一公开历史投影的代码提交）起，全量测试一直失败在 `scripts/test-private-channel-history-db.ts` 第 51 行：私聊里平台消息 ID 为空的用户消息，投影规则把它显示为不可用，测试断言原文应保留。本地在不包含 B5-3 改动的 `e93facbb` 上复现同一失败。复核时的 HEAD `2430cf0a` 仍在同一步失败。其余步骤（类型、隐私、样式、ESLint、生产构建、OpenAPI、全新 clone 安装、Windows 安装引擎）通过。 | 已按项目主人确认保留现行安全投影、同步测试契约；见[测试契约修订](#private-history-projection-test)。 |
| 日常生活与拍照 | **基础版已进入 main** | 计划、活动开始/结束、照片读取与关联、成长事件登记已完成；计划与实际经历分开建模，计划不会自动变成「真实经历」。参考图并发与路径校验等生图问题同日修复。 | 计划调整/取消/跳过 API、页面编辑入口、每日自动排程与主动分享；照片关联只覆盖最近 14 天活动、页面固定 `Asia/Shanghai`，扩时区前需统一处理。 |
| 形象档案 / 本机生图 | **主体已完成；待真实并发验收** | 版本保护、素材引用保护、角色卡 v8 导出导入已完成；本机 Anima 图生图接入。同日修复：参考图随机文件名、图生图返回真实尺寸、角色卡版本截断。 | 双角色并发图生图实测；旧活动与照片的关联入口补全；真实 QQ 生图与送达验收。 |
| 角色卡 v8 | **已完成；清单行为维持原设计** | 导出含形象文字、装扮、版本、参考图清单与表情包清单，图不随卡走。导入时素材行一律不建（图片没跟过来，建了就是打不开的图），清单只在导入警告里说明 —— 这是既有设计，有数据库测试锁定。 | 真实换机验证：导入后按提示补图、发布、生成是否恢复。若要「换机后查看待补清单」，需新增独立待补表，单独排期。 |
| 知识系统 | **代码已进入 main；待本地真实验收** | 候选收集、文件/网页导入、知识检索、主题 Schema/Run/Worker/API、主题管理与发现建议审核 UI 已实现。知识归属和来源保护仍是原则：用户显式触发、AI 提建议、人工采纳才改变主题关系，不自动改写知识正文或来源。 | 由用户本地 AI 完成最终真实知识数据与 DSH 验收；覆盖主题发现、部分采纳、新建主题、加入已有主题、忽略、STALE 和知识来源/角色隔离。 |
| 助手协作整合 | **入口整合已完成；真实使用持续观察** | 群聊链、QQ 私聊文本链、网页 direct-chat 已接入统一协作流程；网页聊天入口已恢复，连续追问、记忆召回与来源展示、会话恢复有本地验收记录。项目没有独立桌面客户端。 | 继续观察真实群聊/私聊/Web 的上下文一致性、权限边界与自然表达；只针对真实问题修复。 |
| 统一成长数据中心 | **第一阶段基础设施已实现** | GrowthEvent 事件登记、投递回执和重放机制已落地；已围绕真实消费者接入记忆、社交、知识、互动经验/反思及自我认知相关链路。各领域继续拥有自己的业务数据，不建设万能表或中央 AI。 | 以实际消费者为依据观察投递可靠性；只有出现真实需求才增加领域事件或授权读取 API。 |
| 反思与互动经验 | **主要链路已实现；语义质量观察中** | 自动互动经验、来源引用/范围校验、反思候选、人工审核，以及互动经验 AI 二次审核均已接入；审核前候选不直接成为稳定规则。 | 观察真实反馈是否被正确归因、分类和提炼；重点防止把助手旧说法或未经用户确认的推断变成经验。 |
| 自我认知 | **首版已实现；真实自然质量未全部通过** | v75 的私聊历史选择修复已恢复 USER / ASSISTANT 历史读取，真实私聊已有来源视图与连续追问接通证据；修复及自然复测记录见 `docs/real-use-acceptance.md`。 | 继续自然使用复核证据边界、时间归因、身份/外观可变性和变化追问；不靠堆固定人格话术制造“像人”效果。 |
| 记忆系统 / 忆泡 | **持续维护中** | 分层记忆、来源追溯、忆泡整理、任务进度与挂起恢复等能力已实现；近期新增删除待处理记忆来源消息的能力（`f40c8666`）。 | 结合真实数据检查删除后的来源状态、历史保留规则和任务面板表现；不把删除来源误解为抹除所有历史结论。 |
| 失效记忆专项修复 | **前轮已验收；P2-1 简化绑定已实现、待独立复审** | `6ff0803` 的时间修复已通过 GLM 第二轮工程验收；本轮增加事件 `endedMemoryIds` 和同事件完整证据校验，不采用事件键，原快照白名单贯穿 Worker/人工复核。忆泡自动归档继续暂停。 | 本轮隔离数据库与构建最终结果待补齐；真实使用持续观察。P2-2、剩余 P3、时间顺序和锁倒置风险仍为后续事项。 |
| 偏好 / 表达习惯 / 目标 | **主体能力已实现；按场景持续验收** | 版本化、来源审核、角色隔离、适用范围与聊天按需读取已实现；私聊明确教育经抽象与审核后可迁移到适用的群聊场景。 | 观察跨场景迁移是否只传递抽象规则、不泄露私聊原文；不将所有私聊内容自动升级为全局偏好。 |
| 社交关系系统 | **主体阶段已完成；后续按需维护** | 好友档案、关系阶段、评估任务、人工确认及按人授权已落地。 | 仅处理真实使用问题或明确提出的增强，不为“做完整”而重开系统。 |
| 独立状态系统 | **从当前路线图移除** | 用户已确认不需要单独建设情绪/状态系统；现有记忆、经验、关系、偏好和自我认知足以表达当前需要。 | 不开发独立状态模型、表、注入链路或专门页面。未来若出现具体场景，再考虑由现有领域轻量承接。 |
| 向量检索 | **不属于确定开发计划** | 当前使用时间、类型、关键词与 PostgreSQL 文本检索；不以引入向量数据库为目标。 | 只有现有检索出现可复现、可量化的召回瓶颈时才重新评估，不提前建设向量数据库。 |
| 显式能力命令 | **第一阶段完成，等第二阶段设计** | 统一能力命令解析器（`&出图：` / `&语音：` / `&看图：` / `&查记录：`）已实现并提交，QQ 与网页入口接入，专项测试通过；解析与执行分离，本阶段不改变能力行为、不删旧触发。2026-11-29：`&查记录：` 不再列入第二阶段命令范围（解析器标签暂留在代码里，未改）。2026-11-30：第二阶段的产品决策已全部确认（审查文档 6.30 与 8.5.1：D-1～D-6、U1–U6、群公告废弃）；这是决策确认，不是设计完成，更不是代码实现。 | 第二阶段开发前先完成实现设计：W9/W11/W15 接线测试与 AST 断言脚本设计、K2/K6 数据流改造方案、R19 数值（等数据）、R34 清理路径、P3 九项（7.4 已于 2026-11-30 评估并采纳：执行点内移、投递票层删除，见审查文档第九轮；P3-7 方案 B 与 P3-9 方案 C 已于同日确认，停用状态的设计见审查文档第十轮；W-1 至 W-7 已于第十一轮确认，W-8、W-9 已于第十二轮确认，W-10、W-11 已于第十三轮确认，W-12、W-13 已于第十四轮确认——W 系列产品决策全部落地，见审查文档第十四轮）；P3-1/P3-4 已第十五、十六轮补齐规则，P3-2/P3-3 已第十七轮收口，P3-5/P3-6 已第十八轮收口，P3-8 测试断言清单已第十九轮核实分类（旧断言保留/修改/删除/清理、真正新增 AST 断言 2 条、W14/W15/W16 测试追溯、群公告删除测试影响整理、历史冲突标记，编号 266–277 为测试设计/维护工作项而非新增测试集合，见 `docs/reviews/2026-12-01-第十九轮-P3-8测试断言整理.md`）；群公告完整移除（审查文档 8.1.2）列入代码阶段；内部历史检索权限另行单独设计。设计依据见 `docs/development/显式能力命令设计-2026-11-27.md` 第 9 节。**第二阶段仍不得开工。** 2026-12-01 完成最终开工条件盘点（P3-1 至 P3-9 设计全部完成，剩余事项分 A 真实数据 / B 产品决定 / C 实施设计 / D 待实施四类，分模块有条件可开工，整体不得因 P3 完成即无条件开工），清单见 `docs/reviews/2026-12-01-第二阶段最终开工条件清单.md`。 |

### 2026-12-02 · 批次 3 实施前设计修订

- **状态**：项目主人已批准文档修订，P3-7 方案 B 沿用。技术契约待项目主人和 ChatGPT 独立复核。批次 3 代码尚未实施，也尚未获准。
- **本次完成**：同步消息原子交接、弱宿主和停流扫描、最终消息绑定、轮次单次进入、独立资源集合与单项失败补偿。保留历史结论和替代关系，并更新验收与开工条件。基准 `fa43dc1`，修订未提交。
- **专项验收及 CI**：本批文档一致性、相对链接和锚点、Git 差异与隐私检查通过。新增的故障注入、确定性扫描、真实 GC 和轮次测试均处于设计待实施状态，未运行实现测试、CI 或真实 OneBot 验收。
- **开放项**：N1 群聊主人事实重读、Q5 观测出口待项目主人决定。生产 TTL、K、独立扫描间隔及结束补偿批量、间隔待实测。
- **下一步**：项目主人和 ChatGPT 独立复核本次设计差异及验收边界，之后再判断是否另行授权实施。

[主审查轮次设计](../2026-11-27-UNKNOWN-语义与第二阶段权限前置审查.md#batch-3-turn-cleanup) · [P3-7 专项](../reviews/2026-12-02-P3-7-极端排队与身份生命周期专项设计.md#batch-3-identity-lifecycle) · [P3-8 批次 3 验收](../reviews/2026-12-01-第十九轮-P3-8测试断言整理.md#batch-3-assertions)

### 2026-12-02 · 批次 3 独立复核问题修订（第二轮）

- **状态**：在 `fa43dc1` 上只修订设计文档。方案 B 沿用。所有 P1/P2 已有第二轮设计条文，覆盖补偿接管、独立调度、实际清理完成、硬额度和高水位、退出、身份写入原子性以及 W2–W5/W7 统一。本次提交仅含文档，批次 3 代码仍未获准。
- **验收追溯**：新增断言 314–320，覆盖接管前后、定时器首次建立与续约失败、退出和写入子步骤。实现测试、CI、生产参数实测和真实 OneBot 验收尚未运行。
- **开放项**：N1/Q5 待项目主人决定。新绑定主人事实不改变既有特权判断，本批只定义脱敏诊断和退出汇总数据。TTL、K、扫描间隔及补偿额度、水位、退避、批量、巡检和关停预算均待实测。
- **下一步**：项目主人和 ChatGPT 再次独立复核本轮设计，之后另行决定是否授权实施。

[第二轮复核追溯](../reviews/2026-12-01-第十六轮-P3-4生命周期边界复核.md#batch-3-p34-second-review) · [断言 314–320](../reviews/2026-12-01-第十九轮-P3-8测试断言整理.md#batch-3-second-assertions)

**巡检启动失败补充。** 实际工作区基准为 `65a549d`，相关源码与设计基准 `fa43dc1` 一致。明确由 OneBot 进程 `main()` 在首次连接协调前复用可取消等待与退避重试巡检初始化。更新 315 的无事件恢复、重复尝试、关停竞争和失败退出断言。代码和测试实现未变，补充设计待再次独立复核，代码实施仍待另行授权。 [启动及退出契约](../2026-11-27-UNKNOWN-语义与第二阶段权限前置审查.md#batch-3-turn-cleanup) · [断言 315](../reviews/2026-12-01-第十九轮-P3-8测试断言整理.md#batch-3-second-assertions)

### 2026-12-03 · 批次 3 在途消息与关停排空（第三轮）

在 `e5ec7b8` 的源码上核实，连接监督与状态写入的完成不能覆盖所有 `onMessage` 回调，群入口回调返回也不代表群缓冲已处理。文档明确同步接收登记、四阶段持有方、排空后的发布封闭、最后清理及超时后仍有归属的责任。断言 318 补充可控异步暂停、迟到回调、三种工作结算结果和重载隔离。方案 B 沿用，N1/Q5 及生产参数仍待定。当前等待再次独立复核，断言尚未实现，本轮未申请代码实施授权。[主审查 §6.15.4](../2026-11-27-UNKNOWN-语义与第二阶段权限前置审查.md#batch-3-inflight-shutdown) · [断言 318](../reviews/2026-12-01-第十九轮-P3-8测试断言整理.md#batch-3-shutdown-assertion)

**第三轮复核补充。** `65096707637e` 上的缓冲溢出直接摘除旧消息，`drain()` 返回时异步 `onFlush` 仍可能等待队列或清理。已补齐淘汰与冲刷的提交顺序、未绑定身份和闲置预留结算、异常责任保留及迟到闭包处理。断言 318 增补可控交错和错误注入，尚未实现或运行。本轮仅修订文档，待 ChatGPT 独立复核。 [P3-7 淘汰责任](../reviews/2026-12-02-P3-7-极端排队与身份生命周期专项设计.md#batch-3-group-buffer-eviction) · [断言 318](../reviews/2026-12-01-第十九轮-P3-8测试断言整理.md#batch-3-shutdown-assertion)

**群缓冲淘汰失败记录（P2）。** 基于 `36750a2` 明确淘汰提交前建立独立待清理记录，由现有进程级登记保留原宿主和责任。同步 `onDrop` 单项失败后由既有巡检和补偿处理，身份释放和未使用预留退还分别核验。断言 318 已补故障注入设计，尚未实现或运行，待 ChatGPT 独立复核。 [P3-7 淘汰责任](../reviews/2026-12-02-P3-7-极端排队与身份生命周期专项设计.md#batch-3-group-buffer-eviction) · [断言 318](../reviews/2026-12-01-第十九轮-P3-8测试断言整理.md#batch-3-shutdown-assertion)

### 2026-12-03 · 批次 3 最终设计验收阻塞项集中修订

- 以验收基准 `eca8089` 核对实际消息队列、发送入口和进程退出链。交付前核对本地及 GitHub `main` 前进至 `1fce05d`，仅有 UI 设计与进度增量，已保留该记录。修订普通消息和淘汰共用的逐项结算、失效反应的引用和容量、批次 3 实际拒发与批次 4 语音接续。
- 补齐进程退出预算、真实队列及旁路责任、三类准入状态、W7 的强引用阶段。加强 310、311、316、320，新增 321–326，继续执行既有 304–320 的测试设计。实现测试、CI、真实 OneBot 及 GC 运行证据仍待后续实施。
- 方案 B 已批准。N1、Q5 待项目主人决定，生产参数待实测。当前交付为文档与测试设计，等待独立复审。业务代码实施另行授权。 [完整设计审核包](../reviews/2026-12-02-批次3完整设计审核包.md#audit-final-design)

<a id="batch-3-stage-2a"></a>

### 2026-12-04 · 批次 3 阶段 2A 能力身份、轮次与 N1

- **基准**　开工时本地 `main`、`origin/main` 与 GitHub `main` 均为 `f349eb07b10c5427006d3127e8abc5718e1a9947`，工作区干净。阶段 1 复核提交为 `2f3102a`，Prisma 索引修复为 `acd75ed`。
- **身份与 N1**　群、私聊共用绑定读取。身份由协议解析后的原事件和原路由派生，关联事实与冻结的入口诊断快照分开保存。绑定核对原事件、连接、小号、角色绑定及会话。在一次 PostgreSQL 一致性读取内取 `ownerQq`、活动路由、角色开关和发送者分类。主人和分类相互独立。停用、读取失败或路由无法确认时拒绝绑定。首个核实成功的绑定固定轮次开关，后续绑定各自重读主人事实；2A 的 `authorize` 只返回身份与开关的判断。
- **轮次与补偿**　`run` 同步认领一次，通过 `AsyncLocalStorage` 识别本轮执行链。重复进入会被拒绝，嵌套时只结束被拒的新轮次。所有退出路径先关闭权限，再按唯一属主交给阶段 1 账本清理。接入时使用同一进程账本及巡检，资源清理失败的描述符和额度保留到独立巡检确认完成。
- **验证**　`yarn test:onebot-capability-turn` 15 项通过，包括故障注入和 N1 群、私聊用例。相关筛选回归 19/19，其中资源生命周期 20 项通过。临时 PostgreSQL 容器应用 104 条既有迁移，实际 Prisma 绑定烟测和 `yarn test:onebot` 模拟网关端到端均通过。`yarn typecheck`、`yarn lint` 和 `yarn check:tests` 通过。类型检查有既有 `FriendChatPolicy` 重复导入警告，Lint 有 9 条既有 UI 警告。
- **交付与待办**　阶段 2A 已进入 `main` 并完成独立复核；复核发现的两项 P2 测试缺口已补入当前 `test-onebot-capability-turn.ts`。生产消息管道与发送器、凭证消费和身份 TTL 仍由后续阶段实施。接线需验证群缓存和私聊队列传递原事件，使用同一份进程额度并结算未进入的轮次。方案 B 沿用，Q5 仍待项目主人决定。 [轮次设计](../2026-11-27-UNKNOWN-语义与第二阶段权限前置审查.md#batch-3-turn-run)

#### 2026-12-04 · 阶段 2A 独立复核修订

- **基准**　复核目标为 `1f97347d`，修订基于本地 `d3e3a74f`。保留中间提交的 UI 与进度改动。
- **2A-01**　连接监督在受信接收回调中首次登记原事件所属连接。身份派生要求协议解析和接收归属同时有效，后一条连接不能覆盖原归属。群聊和私聊缺少 `self_id` 时仍可验证原连接。
- **2A-02**　绑定同步核对宿主后，仅把弱定位和身份事实带过数据库等待。结束后即使查询仍挂起，绑定链也不会保留原消息。查询结算时再次核对轮次状态和宿主。
- **2A-03**　资源账本在读取时钟前把整批挂入结束索引并保留原责任。首次取时抛错后，独立巡检可定位并核销原额度，无需再次调用 `end()`。
- **验证与边界**　先确认上述问题的 4 个用例均失败，再修复并通过 19 项 2A 专项及 6 个相关回归脚本。历史 CI 的群聊烟测另行处理。独立复核结论及后续 P2 测试补强见下节；真实发送链仍留在 2B。


#### 2026-12-04 · 阶段 2A 最终复核与测试缺口收口

- **复核结论**　独立复核为有条件通过：未发现阶段 2A 生产代码缺陷；2A-01 连接交叉认领、2A-02 GC 与迟到绑定、2A-03 资源账本异常清理均通过专项与变异验证。复核指出两项 P2 测试守护缺口，当前主线已补齐：分类按每条消息作者分别读取，且主能力开关关闭时明确返回 `switch_disabled`。当前测试文件中分别有对应回归用例。
- **当前验证状态**　`yarn test:onebot-capability-turn` 22 项通过；`yarn test:onebot-resource-lifecycle` 20 项通过；OneBot supervise、runner、multigroup、group-chat 相关回归通过；`yarn typecheck`、`yarn lint`、`yarn check:tests` 与 `git diff --check` 通过。GitHub Actions 对当前主线提交 `3fc6c4a16c44dd3d155edfa497ad8e55e997bf8d` 的运行 `47356480206` 结论为 success。
- **保留项**　P3 测试缺口与 GC 子进程超时仍作为后续测试维护项，不阻塞阶段 2A 收口。真实 QQ 网关、生产发送器接线、身份 TTL、凭证消费及 Worker 协调不属于 2A 的验收范围；真实 PostgreSQL 与真实 QQ 的运行证据不得由模拟测试或 CI 绿灯替代。Q5 仍待项目主人决定。
- **阶段结论**　阶段 2A 的身份、轮次与 N1 基础设施及当前 P2 测试守护已完成，可以进入后续阶段的设计与分批实施；不代表 OneBot 完整能力授权链已接通。

<a id="batch-3-stage-2b-message-handoff"></a>

### 2026-12-05 · 批次 3 的 2B-1、2B-2 消息交接

- **范围与基准**　工作区从与 GitHub 同步的 `8c40edb2` 开始。普通群消息在缓冲接收前登记身份，普通私聊在进入会话队列前登记。队列使用可摘槽保存待处理任务。群淘汰、冲刷失败、私聊早退以及连接停止都通过原消息结算。运行中的任务仍由其执行栈收尾。
- **绑定与清理**　管道保留原事件到消息投影的一一对应，先完成 `prepareChannelTurn` 的过滤、去重、截断和落库去重，再核对最终消息的原始标识、作者、角色、绑定和会话。进入轮次后逐条通过 2A 的可信绑定接口读取当前事实。轮次结束释放已绑定身份，原容器释放未绑定身份和载荷。身份和扫描槽按原账本描述符结算，失败交进程巡检。只有未绑定、已到期且弱宿主不可达的身份可由 FIFO 扫描回收。
- **启用与边界**　配置 `YILING_ONEBOT_PENDING_IDENTITY` 时必须同时提供已有的进程资源策略。扫描策略没有生产默认值，本次没有改生产配置。队列、宿主和清理描述符按已有账本额度计量。接收端字节计量、真实发送器授权、能力凭证消费和显式命令执行留待后续。
- **重投边界**　同一原始事件对象只能登记一次，进行中的轮次也会拦截同一平台消息 ID 的并发重投。已落库消息沿用现有持久去重。若消息绑定后尚未落库就异常退出，网关重新构造同 ID 事件时没有持久去重记录。
- **验证与下一步**　能力轮次 35 项与 8 个相关入口通过，4 项关键变异均被断言检出。隔离 PostgreSQL 和本地模拟网关通过生产监督入口完成 28 次群聊及私聊身份绑定，关闭后待处理身份归零。`typecheck`、`lint`、`check:tests` 和 `check:privacy` 通过，Lint 留有 9 条既有 UI 警告。业务数据库和真实 QQ 未参与。本轮以本地提交交付，等待独立复核，未推送。复核重点为队列停止、筛选丢弃和绑定前后的单一释放责任。

<a id="batch-3-stage-2b-review-fixes"></a>

### 2026-12-05 · 2B-1、2B-2 独立复核修订

- **停止顺序**　从 `4b4f9ca0` 开始。连接停止时先封闭队列和缓冲，取消未执行任务并结算资源，已经进入执行栈的任务完成自身 `finally` 后才算排空。连接的 `done` 等待套接字、运行任务、已进入的消息处理和状态写入。一个连接停止失败时，runner 仍等待其他连接排空才向清理器报告失败，Prisma 随后断开。
- **过载策略**　身份归属校验失败与资源登记拒绝有不同结果。共用账本额度同时覆盖待处理身份和原始载荷。账本拒绝时，常规群消息不进入回复缓冲，私聊不进入会话队列。既有群活动和短期背景仍沿用入口规则。由解析器和接收连接共同确认的「戳一戳」可以继续普通聊天，但不登记消息能力身份。在混合批次中只有真实消息的原始作者绑定身份。连续 AI 对话计数的后台任务显式接住队列拒绝。
- **重投及停机边界**　重投仍依赖原事件、在轮占有和既有落库记录，未增加持久状态。卡住的执行栈会继续占有原资源并延迟停机，整体关停截止和强制终止流程留在既有待办。
- **验证**　38 项能力轮次及 7 个相关入口通过。生产群缓冲、runner 和清理器在模拟网关和进程内数据库桩下复现阻塞 Flush，验证断开早于排空的故障已被测试捕获。4 项隔离变异分别检出跳过排空、混淆容量与身份失败、把通知登记为普通消息、遗漏后台拒绝处理。未连接业务数据库，未触发真实 QQ，等待再次独立复核。

<a id="batch-3-stage-2b-second-review-fixes"></a>

### 2026-12-05 · 2B-1、2B-2 第二轮独立复核修订

- **Poke 载荷**　复核基准为 `b79a54bf`。已启用进程账本时，接收连接确认合法的 poke 后预留独立的 `payload` 项，容量不足即拒绝，不签发能力身份。入组缓冲前由入口持有，缓冲成功后由缓冲负责，flush 将同一份额度随原事件交给队列。淘汰、队列拒绝、任务完成和停止沿用原账本描述符释放，失败保留占用并由巡检补偿。私聊及角色扮演路由也使用同一份载荷额度。没有改动停机等待和生产参数。
- **CI 断言**　静态检查核对群聊 `items.map` 返回的投影对象、逐条 `direct`、`direct || namedAddressed` 及投影传入 `handleChannelBatch`。同一测试脚本也更新了私聊拆分构造后的既有寻址断言。
- **验证**　41 项能力轮次、7 个相关回归入口及 `test:channel-message-owner` 通过。测试使用生产处理函数、模拟网关和进程内数据库桩，覆盖单独 poke、普通消息混批、容量拒绝、flush 拒绝、溢出补偿和停止归零。6 项隔离变异分别检出绕过账本、两处漏清理、固定 `direct`、错误的寻址组合和替换批量参数。业务数据库和真实 QQ 未参与。本轮工作区等候再次独立复核。

<a id="onebot-a2-vision"></a>

### 2026-12-06 · 第二阶段 A2：QQ 引用图片视觉授权（待独立复核）

- **基准与范围**：审查基准 `96d3d97a`，实施基准 `b037dab5`；中间仅有一笔 UI 提交，与本批无关。普通引用和实际引用已投递生成图共用现有 `vision.quoted` 凭证。冷路径在消费后扣本轮尝试预算，热路径仍逐条授权、消费，零预算可命中。普通图结果只在单轮复用；生成图沿用原观察元数据，通过投递证据及资产版本核验。
- **历史边界**：保留公开聊天文字；引用轮不从旧视觉字段或无来源标记的连续性摘要取图像描述。普通引用结果不写入聊天记录；有 A2 引用的群轮不刷新工作摘要。来源不足、开关关闭、无有效凭证或轮次已结束时保留可见文字引用，不滑入最新图片入口。
- **验证**：真实 handoff 与凭证核心配合替身运行轮次、结构、群私引用、图片执行及资产、提示词与连续性专项；工程检查与构建见本批交付记录。未连接业务数据库、真实 QQ 或视觉服务，未重启、提交或推送。真实使用验收未开始。
- **下一步**：按 P3 程序独立复核实际入口、缓存命中与历史投影。临时私聊的本地资产行缺独立来源群证据时只走可核验的远程图片路径；旧资产元数据无法检测保留所有版本证据的同路径文件替换，不新增持久版本字段或迁移。

#### A2 独立复核修订 · 私聊预落库正文与媒体标记

- 基于 `ecfdab76`。带媒体观察或引用的预落库私聊消息先合并元数据，再用同一条更新写入正文和元数据；准备或写入失败时没有只更新正文的回退，保留原始占位。普通文字仍走原写入路径，授权与额度不变。未回填旧记录。
- 替身验证覆盖正常写入、元数据读取及准备失败、更新失败、缺行、A2 历史投影和普通文字。完整轮次 109 项通过，含 A1 11 项、A2 31 项；相关媒体、提示词和摘要回归通过。未连接业务数据库，修订未提交或推送；下一步为独立复核本修订。

<a id="onebot-a3-vision"></a>

### 2026-12-06 · 第二阶段 A3：最新生成图观察（待独立复核）

- **基准与范围**：开工 `d9f572e9`；实施期间主线推进到 `5309faa8`，只新增既有并行 UI 提交，与本批无关。单条 QQ 无媒体、无引用提问复用当前作者的 `TurnIdentity` 和 `vision.latest_generated`。首次选图与二次查验核对同一已发送回执、资产版本和角色、绑定、连接、账号、会话。私聊新回执记录实际发送路径；缺来源证据的旧私聊及临时会话按无可核验资产降级。
- **观察与历史**：冷路径复检预算、消费凭证后扣减并读图；热缓存也单独消费，零预算可命中。纯提示词只返回非视觉事实。按原消息意图启用 A2 已有的历史投影，跳过未经标记的连续性摘要及工作摘要，保留公开聊天文字；读盘后、供应商提交前及回填时复核轮次。A1/A2/A9 的原有执行行为保留。
- **验证与交接**：使用连接、身份、资产、文件与模型替身验证，详见本轮交付报告。未启用真实 QQ 或视觉服务，未修改数据库结构、重启、暂存、提交或推送。下一步为独立复核实际入口、缓存出参和历史投影。

<a id="public-visual-history-b1"></a>

### 2026-12-06 · B1：统一公开历史投影（待独立复核）

- **基准与实现**：`18f12490`，按[设计修订](../reviews/2026-12-06-普通聊天历史视觉描述隔离-设计修订.md)只实施 B1。A1 公开正文与当前轮观察分开，群落库、私聊预写/同步/补落库不写机器描述；媒体正文与版本标记保持同次写入。QQ 与网页近期历史在裁剪前投影，最终回复和语境助手的历史图片事实无 `visual`，本轮授权结果不受影响。
- **降级与验证**：旧 QQ 正文缺证时只保留媒体占位或不可用标志；本轮视觉参与的角色回复无法证明已完整发出时不作为普通历史正文。使用真实模型序列化和替身检查哨兵、混合语音及私聊失败。完整能力轮次 150 项通过，相关媒体、投递与 A9 资产回归通过。没有访问业务数据库、改数据库结构或清理旧记录。
- **下一步**：独立复核 B1。本批未实施 B2–B5；旧摘要、独立深查/工具和既有派生仍是方案 A 的后续放行项，不能以 B1 局部通过代替全链路验收。

<a id="capability-grant-core"></a>

### 第二阶段 · 能力凭证核心（待独立复核）

- **基准与范围**　`207c8a93`。现有 `evaluateEligibility` 只判断身份和配置开关；新的 `turn.authorize({ identity, capability, trigger, addressedToSelf })` 才签发凭证。`turn.consume(grant, { characterId, authorKey, capability, sourceMessageId, trigger })` 同步逐项核对并标记一次性消费。`turn.deriveSelfCheck(parent)` 只能从未过期的生图凭证派生一个自检凭证，父凭证已消费不阻止派生。
- **生命周期**　已绑定消息与服务端配置 → 准备冻结外壳 → 预留现有账本分量 → 私有条目及本轮索引同时生效 → 同步消费 → 轮次结束或过期后失效、撤销、释放。过期等值拒绝，使用单调时钟。子项登记失败逐项核对条目和本轮索引；任何一处无法确认都继续禁止父项派生，待清记录沿用原账本责任。未把凭证放入提示词、投递选项或数据库。
- **R19**　启动时读取 `YILING_CAPABILITY_TTL`（JSON 对象，`grantMs` 和 `selfCheckMs` 均须为正的安全整数毫秒值），冻结后使用。Nitro 与独立 OneBot 进程各在自己的启动入口读取；未配置或非法时签发直接返回 `ttl_unconfigured`，轮次、身份、文字及消息清理照常。没有设置生产 TTL，测试值只用于夹具。未配置资源账本的运行仍可正常发文字，但无可用凭证预留。
- **验证**　轮次专项 61 项（新增凭证与 R19 七组）、资源生命周期 20 项、发送器 AST 与 OneBot 回复回归、类型检查、Lint、测试清单和隐私检查通过。八项隔离变异检出：绕过登记表、移除来源或触发核验、重复消费、重复派生、放过过期等值、未确认回滚后重开、绕过 R19 停用。均使用合成数据和替身；未触发本批远端 CI。
- **边界**　本批没有接管任何现有付费执行入口，也没有实现网页或 Worker 接线、审计载体、预算扣减或命令执行。生产启用前仍须实测 R19 数值并确定相应资源配置，后续每个执行点须提供可信的触发与来源并通过独立复核。

#### 独立复核修订 · 自检子凭证回滚

- 基于 `debc5559`。两张凭证索引的清理和账本完成回执缺一不可；未完成时锁住父凭证的派生资格。补偿继续由原账本驱动并持有额度；重试只读取原描述符、原所有者的完成回执，再核对两个索引，才允许新的派生。已成功派生的父凭证仍禁止再次派生。
- 轮次专项 65 项（原 61 项，加四种未确认账本结果）、账本生命周期 20 项、OneBot 发送器 AST 与回复回归通过。类型检查、Lint、测试清单和隐私检查通过。故障注入覆盖部分索引写入、驱动抛错、补偿未完成时拒绝和核销后恢复，以及正常轮次退出撤销。等待独立复核；无实际付费调用、业务数据库或 QQ 请求。

#### 独立复核修订 · 账本完成回执顺序

- 基于 `9a5ef509`。完成回执只在索引删除、额度核销和压力更新都成功后公开。任一结算写入抛错时，撤销未提交回执，恢复原描述符、结束索引和额度计数，继续走原唤醒与巡检补偿。重复结束不绕过退避；父凭证仍须等待原描述符的完成回执。

<a id="batch-3-real-reply-sender"></a>

### 2026-12-05 · 批次 3 真实 OneBot 发送器接线（待独立复核）

- **基准与范围**　任务书起点 `d1f173616c3eaebc1b6bca9e5a8828cfc634d801`，接手时本地及远端 main 为 `6690496d`。按 P3 实施与验收。工作区同时有独立的前端改动，不计入本批。未提交或推送。
- **完整链路**　真实 WS 接收 → 群消息缓冲、批处理接管、会话队列，或私聊入口与会话队列 → `handleChannelBatch` / `handleChannelMessage` → `runChannelTurn` / `prepareChannelTurn` → `runPreparedOnebotTurn` 校验最终投影并调用 `beginCapabilityTurn` → `turn.run` 建立上下文、绑定入选身份（如有）→ `runPreparedChannelTurn` / `deliverChannelTurnReply` → `turn.replySender` → 同一个 `createReplySender` 函数对象执行底层复核 → `sendOnebotGroupMessage` / `sendOnebotPrivateMessage` / `sendOnebotCustomFace` → `callOnebotAction`。未配置资源策略时只建立发送器生命周期，未启用身份扫描；有资源策略时轮次和发送器使用现有账本。轮次创建不成即终止普通回复。
- **三态与结果**　进程封闭优先。已发布但索引缺失、准备/回滚未确认及已结束一律拒绝。已绑定须在所属 running 异步上下文才能发送，且不能重新认领。真的 never_bound 只允许文字和既有引用／@，正文 CQ 片段按字面发送。底层在 @ 预留、TTS、读写文件和每次网络提交前核验；后续分条及协议回退也重查。独立 `refused` 作为终态记录，未发送不冒充回执，已提交的原结果保留。使用旧语音字段和合成点，未启用能力凭证或新执行入口。
- **验收**　轮次专项 52 项，资源生命周期 20 项，W14 及相关 AST、OneBot 回复与图片／@、渠道元数据及投递、语音及供应商、运行器、角色扮演渠道和群公告回归通过。本地运行 CI 同款 `test:onebot`：全新临时 PostgreSQL 16 容器、模拟模型与回环模拟网关，群／私实际绑定投递和账本归零均通过。隔离副本类型检查和生产构建通过（既有重复导入提示），Lint 通过（0 错误、9 条既有警告），测试清单和隐私检查通过。7 个隔离变异分别检出：移除外层核验、移除底层核验、已发布缺索引降为未绑定、忽略未确认回滚、跳过临时会话回退复核、默认配置跳过 handoff、别名直调底层网关。
- **下一步**　交 ChatGPT 独立复核本批和实际差异；未触发此补丁的 GitHub Actions，未操作业务数据库、重启适配器或发真实 QQ。三个主动直发进程的统一关停门、生产容量／扫描定值、接收端字节账和批次 4 保持在各自后续审批范围。此接线不等于第二阶段完成。

#### 2B-3 独立复核修订：语音临时文件

- **范围**　针对 `645cfbce` 的 P3 发现，工作基准 `f9d665f3`。文件写入后复验同一发送器的轮次与进程发布门；写入期间或随后发送前失效时，由当前发送调用清理自己的未使用文件。明确的协议拒绝也先清理再走原有回退；提交结果未知时保留文件供原请求使用。删除失败记录文件名和错误码，保留文件供下一次满足条件的既有一小时清理处理；没有新的常驻扫描或生产参数。
- **验证**　以可控 Promise 暂停文件写入，覆盖写入期间失效、写入后发送前失效、删除失败及后续过期扫描、正常发语音和 base64 回退。轮次专项 53 项、发送器 AST、OneBot 回复与语音回归，以及类型检查、Lint、测试清单和隐私检查通过。外部操作均使用替身；业务库、真实 QQ 未参与。
- **CI 单独核实**　[`645cfbce` 的运行](https://github.com/is0612/yiling-space/actions/runs/47495897343/job/145598808477)和[后续 `f9d665f3` 的运行](https://github.com/is0612/yiling-space/actions/runs/47498590756/job/145607229608)均在「核对测试浏览器与沙盒」失败，未到共享测试；公开 API 无法读取完整步骤日志，尚未确认具体超时点或根因。本修订未更改浏览器门禁，未推送，等待再次独立复核。

<a id="batch-3-stage-1-review-fixes"></a>

### 2026-12-04 · 批次 3 阶段 1 独立复核修订

- **基准与范围**　本地与 GitHub `main` 均为 `540b089edf8b4058b8c0d5198b2c928116be90c7`。本轮只处理 P2-1、P2-2 的异常隔离。
- **P2-1 未发布资源**　原代码故障注入复现 `complete()` 的补偿索引删除异常中断同主人的后续结算。修订后先把整批标为 `ending`，再通过统一的单项清理执行。未发布预留无需调用资源驱动，失败项保留原描述符和额度。独立巡检在故障解除后完成核销，重复扫描未重复退额。
- **P2-2 宿主收尾**　用替身运行原入口，分别复现 `runner.stop()`、`resources.finish()` 和数据库断开失败时漏掉后续步骤。修订后重复信号与退出收尾共用同一次停止。连接停止、资源收尾、数据库断开与两个信号监听移除分别收集失败。未完成资源、取消未确认或收尾失败保持非零退出并保留运行标记。健康退出按本进程实际写入的完整内容核对并清理标记，其他持有者的标记保持原样。
- **验证与待办**　`yarn test:onebot-resource-lifecycle` 20 项通过，`yarn test:onebot-runner`、`yarn test:onebot-supervise`、`yarn typecheck`、`yarn lint`、`yarn check:tests` 通过。类型检查仍有既有重复导入警告，Lint 为 0 错误、9 条既有 UI 警告。故障注入使用替身，无生产数据库或真实 QQ 调用。阶段 6 的总体截止、挂起收尾与受控强制终止尚未接入。本次未提交或推送，下一步独立复核两项修订。

<a id="batch-3-stage-1"></a>

### 2026-12-04 · 批次 3 阶段 0 与阶段 1 资源生命周期基础设施

- **批准与基准**　项目主人批准本轮实施阶段 0、1。首次检查在 `ea791c6` 因日记页未提交改动暂停。恢复后本地 `main`、`origin/main`、GitHub `main` 均为 `fd6f066`，工作区干净。两基准间只有日记页提交，原设计基准 `66a980c` 至实施基准的差异仍只涉及聊天页、日记页及共用样式。未切换分支或清理原工作树，其他登记的测试工作树已失效。
- **阶段 0 验证**　能力命令、轮次触发、OneBot 监督、运行器和群聊天五项回归、`yarn check:tests`、`yarn typecheck`、`yarn lint --quiet` 通过。基线类型检查有已有的 `FriendChatPolicy` 重复导入警告。新阶段 1 用例采用进程内隔离和可控时钟，不访问数据库。已有的 OneBot 端到端 `no_match`／`not_needed` 失败属于历史记录，本轮未在未确认隔离的数据库上运行该入口。
- **阶段 1 范围**　按主审查 §6.15.3、§6.15.4 和 P3-7 §15.8 落地进程资源登记、唯一描述符、发布前预留、硬额度与水位迟滞、按状态核销、补偿责任和公平退避。单次唤醒与常驻巡检分离，并沿用 OneBot 可取消等待与封顶启动退避。配置存在时，适配器在首次连接协调前启动巡检，关停先拒绝新额度，再封闭发布并做有界最后清理。未完成资源保留原责任，汇总只返回内部计数，Q5 出口仍待决定。
- **运行边界**　阶段 1 不提供推测的生产参数。可选 `YILING_ONEBOT_RESOURCE_LIFECYCLE` 为显式 JSON 策略，字段为 `capacity`、`usageHigh`、`usageLow`、`cleanupHigh`、`cleanupLow`、`batchSize`、`retryMinMs`、`retryMaxMs`、`patrolMs`、`finalPassMs`。未配置时保留现行适配器行为。生产资源驱动和实际消息、轮次、发送接线在后续阶段，当前用例使用合成驱动验证出入账和失败路径。既有整进程的端到端关停预算尚未接线。没有执行数据库写入或真实 QQ 调用。
- **阶段 1 验证**　`yarn test:onebot-resource-lifecycle` 的 15 项用例通过，验证断言 314、315、317 的基础设施范围，并覆盖 316、318、319 中的资源实际完成、关停责任和部分发布边界。六项相关回归、`yarn typecheck`、`yarn lint`、`yarn check:tests` 和 `yarn check:privacy` 通过。类型检查仍有基线的重复导入警告，Lint 为 0 错误，9 条警告均在本轮未改的 `CharacterModelSettings.vue`。其余真实入口和外部运行证据随接线阶段核对。
- **交付边界**　阶段 1 在本地工作区交付，未提交或推送。下一步为独立复核资源归属、调度、测试证据及阶段边界。未进入阶段 2。 [资源补偿设计](../2026-11-27-UNKNOWN-语义与第二阶段权限前置审查.md#batch-3-turn-cleanup)

### 2026-12-04 · 批次 3 读模型快照与日期上界复核补充

- **基准与范围**　本地与 GitHub `main` 均为 `7dc3c0b916015df265bdf566977d8c980d8ed81c`。只补充 P2-1 读模型快照保证与 P2-2 东八区日期上界，沿用既定状态语义。
- **验证与待办**　327、328 增补独立连接并发提交、同次读取与下一次读取核对。327 增补日界及未来时间戳。运行测试尚未执行，本次未提交，下一步独立复核两项补充。代码实施仍须另行授权。 [本轮复核入口](../reviews/2026-12-02-批次3完整设计审核包.md#audit-private-intent-snapshot-day-boundary)

### 2026-12-04 · 批次 3 主动私聊状态投影与读模型

- **基准与范围**　本地与 GitHub `main` 均为 `bfab2d51c2ca7d9435ceac551850a19ceec6e772`，原设计基准 `cba798a`。区间差异为日记页、日记回归、视觉规范和进度记录。只修订主动私聊读模型与状态投影设计。
- **设计与验证**　tick 和 GET 共用已确认状态集合、原 `sentAt`、东八区日界及最小间隔口径。最近项使用封闭状态和按状态定义的正文与时间，`SEND_UNKNOWN` 单列，`PENDING` 独立计数。核对实际私聊 `force` 接线，安静时段仍受现行闸门限制。新增设计断言 327–330，尚无运行证据。
- **交付与待办**　本轮未提交。下一步等待 ChatGPT 最终独立设计验收。既有 P1/P2 结论与 P3-7 方案 B 沿用，N1、Q5 待项目主人决定，代码实施仍须另行授权。

[最终复核入口](../reviews/2026-12-02-批次3完整设计审核包.md#audit-private-intent-read-model) · [断言 327–330](../reviews/2026-12-01-第十九轮-P3-8测试断言整理.md#batch-3-private-intent-read-assertions)

### 2026-12-03 · 批次 3 主动私聊转录 metadata 契约

- **基准与范围**　本地与 GitHub `main` 均为 `db8ad157b3ab8e9c9a1665e99caa22a2b53cfa64`。核对 `proactive.ts` 的四个原字段，明确 `SENT` 转录只扩展 `attemptId` 和可取得的 `message_id`。沿用正文交接、回执截止及 P3-7 方案 B。
- **验证与待办**　323f 增补完整 metadata、回滚和按原 `Message.id` 核对的设计断言。源码对照、文档链接、差异格式及隐私检查通过，运行测试尚未实施。交付为本地文档提交，下一步独立复核本项一致性修订，代码实施另行授权。 [本轮复核入口](../reviews/2026-12-02-批次3完整设计审核包.md#audit-private-intent-transcript-metadata)

### 2026-12-03 · 批次 3 主动私聊正文交接与回执截止

- **基准与范围**　本地与 GitHub `main` 均为 `527b2113b93b4750dd9ab766d718d27042deb4d2`。仅修订成功终态的持久化交接、迟到回执语义及关联断言。领取与 TTL 机制及 P3-7 方案 B 沿用。
- **设计与验证**　`SENT` 与 `SENT_UNLOGGED` 同步交接三个意图字段和原回执证据。按原尝试 UUID 核对不明提交。严格区分网关成功、数据库回执与原转录权限。核对现行 Prisma 字段与发送事务，323a–323g、326a–326b 补充一致性判据，运行测试尚未实施。
- **交付与待办**　交付为本地文档提交。差异格式、文档链接及隐私检查通过。下一步独立复核两项设计及断言。既有迁移、截止参数、旧池切换与实施授权待批准。

[本轮复核入口](../reviews/2026-12-02-批次3完整设计审核包.md#audit-private-intent-receipt-handoff) · [断言 323、326](../reviews/2026-12-01-第十九轮-P3-8测试断言整理.md#batch-3-private-intent-expiry-assertions)

### 2026-12-03 · 批次 3 主动私聊领取与 TTL 清理竞态

- **基准与范围**　设计核对时本地与 GitHub `main` 均为 `2731a187a9235d9a77ed2b71e94776159b6c05b3`。提交前两者已推进至 `dbd66b6`，期间改动为日记 UI 及其文档和交接记录，未涉及本轮核对的主动私聊源码。本轮只修订私聊领取、过期与原尝试结算设计，P3-7 方案 B 沿用。
- **设计**　以同一 PostgreSQL 意图行的条件状态更新协调领取和 `refillIntents` 过期清理。拟迁移新增有界尝试证据和恢复调度时间两列及部分索引。意图 TTL 与领取、结算截止各自判定，原请求未知时跨进程禁止重发，成功回执独立于转录事务持久化。
- **验收与待办**　核对共用入口、Prisma 模型、现有迁移及事务写入。323、326 补齐九项并发及故障场景，测试尚未实现或执行。交付为本地文档提交，差异格式、文档链接及隐私检查通过。迁移、容量与窗口定值、旧 `PENDING` 处置和代码实施待项目主人批准。下一步为独立复核此 P2 的设计和断言。

[专项复核入口](../reviews/2026-12-02-批次3完整设计审核包.md#audit-private-intent-expiry) · [断言 323、326](../reviews/2026-12-01-第十九轮-P3-8测试断言整理.md#batch-3-private-intent-expiry-assertions)

### 2026-12-03 · 批次 3 专项设计补充

- **基准**　以已提交的 `e65bf129eb02eac5770892f58315f04aa98fc583` 为文档起点，原独立复核基准仍是 `2d50dd4`。
- **差异**　锁版 `ws` 的片数检查移到帧头，补 `get_msg` 三处容量故障及字节交接。Windows 两层父级、Nuxt CLI fork 与 Nitro worker 使用同一停止截止。主动私聊由两轮查询共同排除、原子领取和原尝试结算，覆盖账满、迟到回执及已提交转录回报丢失。
- **验证与待办**　核对本地调用链、锁定依赖实现、文档链接和 323–326。接收与宿主补丁、各目标运行时缓冲证据、退出顺序、真实隔离夹具及生产限值待获授权后实施验证。当前待再次独立复核，方案 B 及原产品决策状态沿用。

[专项复核入口](../reviews/2026-12-02-批次3完整设计审核包.md#audit-targeted-blockers) · [断言 323–326](../reviews/2026-12-01-第十九轮-P3-8测试断言整理.md#batch-3-targeted-assertions)

### 2026-12-03 · 批次 3 三项阻塞专项设计修订

- **基准及范围**　基于 GitHub `main` 的 `2d50dd40f99599891dbd8f788f6564dbe7b8e0b6` 和当日独立复核结论 B。本轮工作期间 `main` 前进到 `46a47d2`，两提交之间仅有 `app/pages/chat.vue` 改动。群批引用链 P2-1 沿用已经复核的设计。方案 B 沿用，N1 和 Q5 待项目主人决定。
- **差异**　明确锁定 WS 接收器、解析许可、`get_msg` 有界响应和两笔字节账交接；确定 Web 宿主早期停止事件、Windows 父子 IPC 和统一截止；在私聊共用选单按意图 ID 记账和禁止未知或已发送待转录的意图重选。沿用 323–326。
- **验证**　源码及依赖接线、文档链接、锚点、断言编号与 Git 差异做静态检查。未运行批次 3 测试、真实网关或业务数据库操作。本次提交仅含 Markdown 设计修订。
- **待办**　独立复核本次差异，之后再由项目主人决定是否授权实施。各 Node 目标接收成本、真实 Nitro 构建／开发补丁及关闭链、受控回执、容量和生产时限均留实施验证。

[专项复核入口](../reviews/2026-12-02-批次3完整设计审核包.md#audit-targeted-blockers) · [断言 323–326](../reviews/2026-12-01-第十九轮-P3-8测试断言整理.md#batch-3-targeted-assertions)

### 2026-12-03 · 批次 3 最后三个 P2 集中设计修订

- **基准与工作区**：GitHub `main`、本地 `origin/main` 与原工作区 HEAD 均为 `b1a666d`。前一批次 3 设计提交是 `dc1d3c5`，其后只更新两份 UI 文档。原工作区位于 UI 分支且开始时干净，本轮在同一基准的独立工作区修订 Markdown。
- **实际修订**：补齐从缓冲到任务、完成通知和错误处理的 Promise 引用链；定义接收暂存、单消息、单群批和进程载荷字节限制及与 H 的守恒；按独立主动进程、Nitro 试发和 OneBot 适配器实际发起边界明确主动直发的进程关停门与网关回执。沿用 322–326，未增测试编号。
- **验证与待办**：已核对真实入口、源码调用链及跨文档追溯，差异格式检查通过，修改限于 8 份 Markdown。批次 3 断言尚未实现或执行，真实 GC、OneBot 运行证据和生产参数均待后续验证。方案 B、批次 3 真实回复入口、批次 4 语音接续、N1/Q5 与实施授权状态沿用。接收层前置帧／解压上限与 Nitro 实际宿主关停接线是实施时必须用相应入口验证的条件。
- **下一步**：按 [P3-8 补充矩阵](../reviews/2026-12-01-第十九轮-P3-8测试断言整理.md#batch-3-final-p2-assertions) 提交此次文档差异供独立复核，等待项目主人确认。

### 2026-12-03 · P3-7 批次 3 第四轮专项修订

- **范围与差异**：基于 `32369a7`，仅补独立待清记录的硬额度及原描述符复用、`onDrop` 的拟定同步结果结构与身份/闲置预留的逐项权威核验。记录强持有宿主是受原消息额度约束的淘汰阶段；持续失败以总硬额度和双水位限制新增，已接收消息使用原预留。结果回报失败须重查同键同代次的权威终态，补偿同步接管不释放未清额度。
- **核查与限制**：当前 `group-chat.ts` 无 `onDrop`，当前业务代码无批次 3 身份释放登记、进程级硬额度及预留退还账本；§15.7 是待实现契约，不能视为现有能力。断言 318 已追加容量、部分成功、回报异常、重复收尾和接管故障注入设计，测试尚未实现或运行。本轮只改设计及进度文档，未改业务代码、测试代码、数据库、配置或运行环境；未取得代码实施授权。
- **开放项与下一步**：N1/Q5 不变；TTL、扫描及补偿容量等生产参数仍待实测。等待 ChatGPT 独立复核本轮两个问题，若实现无法提供按键与代次核查的权威终态和原子计数，先报告技术障碍，再由项目主人决定是否另行授权实施。

[P3-7 §15.7](../reviews/2026-12-02-P3-7-极端排队与身份生命周期专项设计.md#batch-3-drop-capacity-and-proof) · [断言 318](../reviews/2026-12-01-第十九轮-P3-8测试断言整理.md#batch-3-shutdown-assertion)

### 2026-11-27 · 剩余三个 P2 修复（待独立复审）

- 状态：**P2 修复已实现，待独立复审**。本轮只处理时间区间、CONTRADICTED 直接确认时间及复核/重新提炼锁顺序。
- 行为：INVALIDATE 目标必须具有有效 validFrom，确认时间不得早于起点；CONTRADICTED 独立传递 contradictionEvidenceMessageIds，缺确认拒绝；复核 ACCEPT/IGNORE 均按范围→快照加锁，与 Worker 一致。
- P2-1 保持兼容：临时失效仍要求同一事件含目标与全部结束确认，无缺字段兼容回退。忆泡自动归档保持暂停，不改 Schema、不批量处理旧记录、不新增历史检索。
- 验证：记忆 AI/直接落库/请求、体检审计、快照 DTO 和隔离 PostgreSQL 全部通过；隔离套件内明确执行 snapshot-review-db 与 memory-job-fencing-db，覆盖实际重新提炼 Worker 和 HTTP 复核并发、持久化时间、重复审核及回滚。typecheck、lint、build 通过（Lint 0 错误、9 条既有警告）。尚未独立复审，真实语义质量仍待持续观察。

### 2026-11-27 · P2-1 简化事件绑定实现（待独立复审）

- 实现状态：**代码及专项测试已实现，待独立复审**。初版事件键方案已标为历史；实际仅增加 `importantEvents.endedMemoryIds`，不新增事件键、数据库结构或迁移。
- 关键约束：`matchingEndingEventIndexes` 验证原始事件、原输入记忆白名单、无重复/未知结束目标，以及同一个事件覆盖当前目标和全部结束确认。审计记录 `matchedImportantEventIndexes`。人工复核原样传递不可变快照事件数组，客户端不能覆盖绑定；允许一条确认合理结束多个相关记忆。
- 当前验证：相关专项、直接落库测试、隔离 PostgreSQL（含显式执行 `test:snapshot-review-db` / `test:memory-job-fencing-db`）、`test:snapshot-dto`、TypeScript、Lint 和生产构建均通过；Lint 0 错误、9 条既有警告。验证最终数据库 status/validTo 和审计，不替代独立复审或真实语义验收。
- 后续风险：P2-2 及剩余 P3 未完成；`validTo < validFrom` 尚无新增守卫；人工复核快照→范围与重新提炼范围→快照的潜在锁顺序倒置未处理。结构自洽不等于模型语义正确，真实使用待持续观察。
- 边界：忆泡自动归档继续暂停，不恢复历史记录、不改检索。完整契约见[专项审查文档](../失效记忆功能专项审查.md)「P2-1 简化事件绑定实现」。

### 2026-11-27 · 失效记忆专项修复第二轮独立复审归档

- 实现状态：**已实现**。修复提交 `6ff0803e10ef7bd31058404eee6bea765ce27574`，基准提交 `6a4e4f8`。
- 第二轮独立复审：**通过**。GLM 只读审查并实际重跑相关测试，未发现 P1 或阻断性问题。
- 工程验收：**通过（本专项）**。据用户提供的 GLM 报告，`test:memory-ai`、`test:memory-event-content`、`test:memory-ai-request`、`test:memory-reliability-isolated` 及 `npx tsc -p tsconfig.server.json --noEmit` 均通过；数据库级测试验证最终持久化的 `status` 和 `validTo`，不只是函数返回值。这是 GLM 的执行记录，不是本次文档归档重新运行的结果，也不替代全项目 CI 验收。
- 已确认：临时状态失效时间绑定明确结束确认，证据不合法则自动路径拒绝写入、人工复核返回 409；历史保护和忆泡自动归档暂停策略保留，`reviewEvidenceFallbackAt` 不用于生成 `validTo`。
- 真实使用验收：**待持续观察**，工程通过不等于真实模型的长期语义质量已通过。
- 后续改进（均未实施）：
  - **P2-1**：结束证据与当前待失效记忆对应的具体 `importantEvent` 缺少结构性绑定；后续指定事件并校验其证据归属，防跨事件误用，同时保留一条确认合理结束多个相关记忆的能力。
  - **P2-2**：`CONTRADICTED` 仍从全部确认证据取最早时间，混入早期背景会产生时间风险；后续考虑独立标注更正确认消息并结构化校验。
  - **P3**：补充人工复核路径 `CONTRADICTED` 最终 `validTo` 数据库断言，以及跨事件错误关联、计划消息被错误标成结束证据的专项覆盖。
- 完整结论见[失效记忆功能专项审查](../失效记忆功能专项审查.md)「第二轮独立复审与验收（2026-11-27）」。本次只归档文档，未开始后续代码修复。

### 2026-11-27 · 显式能力命令第一阶段（统一解析器）+ UNKNOWN 来源调查 + OneBot 复跑

- 状态：第一阶段已完成，专项复审通过，等待第二阶段设计；尚未推送。
- 本次完成：
  1. **统一能力命令解析器**（`server/utils/capability-command.ts`）：识别消息开头的 `&出图：` / `&语音：` / `&看图：` / `&查记录：`，半角/全角冒号都认；只认当前用户本人真实消息开头的命令，AI 消息、只读观察、引用、转发、表情摘要、语音占位里的命令样式都不触发。解析结果作为 `capabilityCommands` 随对话输入携带，不进模型请求、不落库、不打日志，本阶段无消费方、不改变能力执行行为、不删旧触发。（2026-11-29 补注：`&查记录：` 自当日起不再列入第二阶段命令范围，解析器里的识别未改，见设计文档第 11 节。）
  2. **两入口接入**：QQ（`channel-adapter/pipeline.ts` 逐条解析，不读多人拼接文本）与网页（`chat.post.ts` 对请求体正文解析）。新增 `scripts/test-capability-command.ts` 并注册 `test:capability-command`。
  3. **UNKNOWN 来源调查**：确认 `kind` 语义 —— `UNKNOWN` 是身份表默认值而非「可疑来源」；开发库 QQ 身份 620 条（UNKNOWN 585 / AI 25 / HUMAN 10，手动分类 34）；新建身份默认 UNKNOWN，自动分类不回写，唯一写入点是管理员接口；私聊路径不传 `kind`（是 undefined 不是 UNKNOWN）；QQ 入站 `readOnly` 防护当前不可达。结论已写入设计文档第 3.5 节。
  4. **OneBot 复跑**：`test:onebot` 连跑 8 次全过（112–114s/次），仅 Node MockTimers 实验警告；此前 1 次失败仍未复现，临时端口竞争仅为可能原因、无证据，不写成确定根因。完整日志在 `.data/tmp/onebot-rerun/run-1..8.log`（不入库）。
- 提交：`a665509`（解析器 + 两入口 + 测试）、随后的「docs: 三份旧文档脱敏」提交（check:privacy 转绿）、`0b7771e`（第一阶段交付报告）。均未推送。
- 专项验收：`yarn test:capability-command` 通过；`yarn test:onebot` 连跑 8 次通过；`yarn typecheck`、`eslint`（本次文件 0 问题）、`check:sfc`、`check:tokens` 通过。
- 工程回归：相关专项 18 入口 / 54 脚本最终 54/54（2m46s）。`check:privacy` 经旧文档脱敏后 1393 文件通过。
- CI：未运行；本地提交未推送，无远端 CI 记录。
- 真实使用验收：未开始；第一阶段只解析不执行，无真实渠道行为变化。
- 当前卡点：第二阶段（能力执行）尚未开发，前置身份可信度与能力执行授权设计（见设计文档第 9 节）；历史提交里的隐私残留（群号/昵称仍在远端历史与 3 个测试文件里）待用户决定是否处理。
- 下一步（只写一个优先动作）：完成第二阶段「身份可信度与能力执行授权」设计，再开始出图迁移。

### 2026-11-24 · 日常生活与拍照工作台 + 生图与角色卡定点修复

- 状态：日常生成为基础版，已进入 main（`a6f996c`）；同日有 6 处定点修复，**尚未提交**。
- 代码基准：`main` / `a6f996c`。相较 11-19 的 `f40c8666`，主线推进约 148 个提交。

**日常生活与拍照（已进 main）**

- 数据模型：`DailyLifePlan` / `DailyLifePlanItem` / `DailyLifeActivity` / `DailyPhoto` 四张表。
- 接口：计划创建、活动开始、活动完成、照片读取、照片关联活动；写操作都走 `publishGrowthEvent` 并带幂等键。
- 页面：`/daily-life` 工作台，含今日计划、此刻在做、近期经历、照片列表与关联。
- 原则：计划与实际经历分开建模。计划里的散步不会因为写在日程里就变成「她真的经历过」。
- 照片：走角色归属的独立鉴权接口，`realpath` 校验防路径穿越、`no-store` + `nosniff`，总览响应不返回内部素材路径。

**本轮定点修复（未提交）**

1. 参考图并发串图：本机生图原先固定用 `reference.png/jpg/webp` 加 `overwrite=true`，两个角色并发时后上传会覆盖前一张，ComfyUI 排队执行可能读到别人的参考图。改为每次上传随机文件名，去掉 `overwrite`。
2. 本机绘图路径校验：`draw.post.ts` 原先用 `root + "\\"` 判断，Linux/macOS 下合法子路径会被拒；且只看规范化字符串，符号链接可越界。改为 `realpath` + `path.relative`，并限制参考图 16MB。
3. 角色卡版本截断：导出形象版本原先 `revision asc` 取 200 条，超过 200 版时丢掉的是最新几版，`currentPublishedRevision` 随之不在包里，导入后正式形象归零。改为取最新 200 版，并保证当前正式版本一定被包含（回滚场景单独补捞）。
4. 参考图清单落库：**评估后未采纳**。角色卡 v8 导出确实带 `assets` 清单，导入也确实不落库；但这是既有设计决策 —— `scripts/test-character-portable-db.ts:636` 明确锁死「素材行一行都不建：图片没跟过来，建了就是一堆打不开的图」，清单只在导入警告里说明。要支持「换机后能查看待补清单」，需要新增一张独立的待补表（不污染素材表），属于独立改动，不在本次范围内。
5. 失效记忆体检额度：双范围请求（长期记忆 + 忆泡）原先只在开头查一次额度，第二轮可能超额。改为每轮模型调用前都检查。
6. 图生图返回尺寸：图生图时工作流按参考图重算尺寸，返回的却是请求值。改为从输出图读真实像素。

**验收**

- 本机通过：`typecheck`（app + server，0 error）、`check`（lint 0 error 0 warning / SFC 85 组件 / 隐私 / 样式契约）、`build`（44.9 MB，1m08s）、`test:daily-life-input`、`check:tests`。
- 未执行：`yarn test:all` 全量、`yarn verify:local` 完整链、ComfyUI 双角色并发实测、真实 QQ 生图与送达、另一台电脑的桌面升级与数据保留。
- CI：无可见记录，不能标记工程验收通过。

**下一步（只写一个优先动作）**

- 用两个角色并发跑一次本机图生图，确认参考图不再串用；通过后做完整回归与真实渠道验收。

### 2026-11-19 · 按群自动观察表达

- 语言系统可按群开启自动观察，默认关闭。常驻 Worker 从启用后已记录的新消息中筛选明确接续，复用待确认表达习惯；手选入口保留。候选采纳后仍按同一角色及适用场景跨会话使用。
- 隔离数据库与模拟模型回归通过：启用锚点、权限、非启用群排除、并发领取、微秒游标、频率、失败上限、候选积压及关闭时保护写入。本机应用迁移并确认群聊列表恢复；未开启真实群的自动观察。

### 2026-11-19 · 旁观群聊学习表达

- 本次完成：语言系统增加「从群聊学说话」，手动选开场、接话和可见后续，产出待确认表达习惯。采纳后同角色所有聊天按适用场景使用，只读取抽象表达与场景；源消息引用留在审核记录。
- 专项验收：一次性 PostgreSQL 应用新增迁移；模拟模型覆盖来源越权、片段顺序、无结果、原话复刻拦截、过期证据、跨会话召回和停用。实际群聊语义效果待使用验证。
- 下一步：用一个有明确后续的真实片段试提炼，再在另一个会话用相似情境验证自然表达。

### 2026-11-19 · 三条学习途径首版

- 本次完成：互动经验页恢复主动反馈提炼。网页、可读私聊和群聊均可选取明确反馈；主人审核后在原会话的类似场景使用。同群经验不进私人反思排程、其他群或私聊；网页和私聊保留既有自动收尾。
- 专项验收：互动经验、互动指导和聊天提示词回归通过；隔离 PostgreSQL 验证群反馈跳过、候选采纳、同群召回、停用及反思隔离。组件编译、类型检查、生产构建和隐私号码检查通过。未运行远端 CI。
- 真实使用：尚未验证自然对话中是否改善表达或判断。没有调整角色自动整理开关、采纳业务候选或修改基础人设。
- 下一步：用一条真实纠正完成采纳，再换相似问题验证回复是否体现「下次判断」。

### 2026-11-19 · 项目状态同步与路线收敛

- 状态：文档同步；不涉及运行时代码修改。
- 代码基准：`main` / `f40c8666093bbba85ee2ad28301d23d536d5ddad`。
- 本次同步：将助手协作入口、成长数据中心、反思/互动经验、自我认知与知识主题当前状态统一到本表；把知识系统最终真实数据验收标注为用户本地 AI 负责。
- 路线裁决：删除独立状态系统的开发计划；向量检索不列入确定计划，只有现有检索出现明确瓶颈才重新评估；不规划独立桌面客户端。
- CI：最新主分支 validate 失败于 OneBot 渠道端到端测试（第 36 步），断言为 `no_match` / `not_needed` 不一致；全新 clone 安装 job 通过。失败根因尚未确认，不能标记工程验收通过。
- 真实使用：`docs/real-use-acceptance.md` 记录自我认知 v75 历史数据链恢复后的自然复测；数据链证据改善，但经验归因与语义质量仍有待观察。
- 下一步（只写一个优先动作）：定位并修复 OneBot CI 失败，完成完整 CI 回归。

### 2026-11-17 · 知识主题聚类 Schema 与迁移第一批实现

- 状态：开发中（独立功能分支，待 PR 与 CI）
- 本次完成：新增 KnowledgeTopicRun、KnowledgeTopicSuggestion、KnowledgeTopic、KnowledgeTopicMember、KnowledgeTopicRevision 五类 Prisma 模型；增加 Run 状态、建议状态和主题状态枚举；成员唯一约束、主题合并来源引用、revision 历史和 Worker 租约/fencing 字段已进入 Schema。
- 数据迁移：新增 PostgreSQL migration，包含外键、索引、唯一约束及基础检查约束；不修改现有知识数据。
- 专项验收：尚未执行；当前环境未运行 Prisma format/validate/generate 或数据库迁移。
- 工程回归 / CI：等待 PR 检查；不得将文档契约评审的 CI 结果视为本次 Schema 代码已通过。
- 真实使用验收：未开始；API、Worker 和页面尚未接入。
- 当前卡点：需通过 Prisma Schema 校验与迁移审查，确认字段/约束与最终契约一致。
- 下一步（只写一个优先动作）：完成并验证 Run/Worker 后端主链路，暂不并行开发页面。

### 2026-11-17 · 知识主题聚类技术契约收敛与评审

- 状态：待开发（PR #33 已合并；本轮契约补充在独立文档 PR 中）
- 本次完成：明确第一版只处理用户主动选择的 ACTIVE 正式知识，单次最多 50 条；不自动改写知识、不自动合并 KnowledgeItem、不接入聊天触发链路，暂不引入向量数据库。形成五类数据模型、Run/Suggestion 状态、API 契约、角色隔离、revision 过期检测、事务快照与现有 Worker 宿主复用方案。
- 本轮评审裁决：Worker 领取任务后读取输入正文、模型调用前后双重校验 ID/revision；正文仅在任务执行期间使用，不长期复制。模型输出采用整批严格校验，任何非法 ID 或覆盖不完整均不保存部分建议；同一知识可属于多个主题。成员 itemRevision 是加入时审计版本，知识后续编辑但仍 ACTIVE 时成员继续有效并显示版本变化。主题合并保留目标主题、源主题标记 MERGED 并保留历史；撤销以新 revision 恢复，不物理删除合并历史。
- 文件范围：仅 `docs/knowledge-system.md` 与 `docs/development/PROJECT_PROGRESS.md`。
- 专项验收：未执行（纯文档设计批次，无代码测试适用）。
- 工程回归 / CI：本轮文档变更尚未执行；合并前按仓库流程检查。
- 真实使用验收：未开始；主题聚类尚未实现。
- 当前卡点：无待定产品决策；待本轮文档 PR 合并后进入 Prisma Schema/迁移与后端领域服务开发。
- 下一步（只写一个优先动作）：实现主题聚类数据模型与后端 Run/Worker 主链路，先覆盖输入快照、fencing、严格输出校验和角色隔离。

### 2026-11-18 · 知识主题发现与建议审核 UI\n\n- 状态：开发中（独立分支，待 CI）\n- 本次完成：在知识主题管理视图中增加主题发现入口；用户显式选择 1–50 条 ACTIVE 正式知识创建异步 Run；展示历史批次、运行状态、失败/STALE 原因、建议主题、整理理由、成员预览和未归组知识。\n- 审核操作：支持取消部分建议成员后创建新主题、应用到已有活动主题或忽略建议；所有写操作复用后端已有审核 API，服务端再次核验角色、Run/Suggestion 状态、成员 ACTIVE 状态与输入 revision。\n- 安全边界：页面不自动触发发现；未审核建议不写入主题；采纳只创建主题或增加成员关系，不修改 KnowledgeItem 正文、来源、状态或版本。批次状态采用手动刷新，不因页面轮询制造额外请求。\n- 专项验收：尚未执行；待 CI 检查类型、页面构建与知识主题数据库回归。\n- 真实使用验收：待合并后本地使用真实 ACTIVE 知识测试；重点覆盖任务完成、部分采纳、新建主题、应用已有主题、忽略和输入变化后 STALE。\n- 当前卡点：无已知后端缺口；当前只接 UI 与现有 API。\n- 下一步（只写一个优先动作）：完成本批 CI 并修复实际失败项。\n\n<a id="status-legend"></a>

## 验收状态怎么理解

每个任务只使用一个当前主状态，真实使用验收另记：

1. **待设计**：目标和边界还没确定。
2. **待开发**：方案已确认，尚未开始编码。
3. **开发中**：本地 AI 正在修改。
4. **待专项验收**：代码已提交或完成，等待针对性测试。
5. **待工程回归**：专项通过，等待类型、Lint、构建、数据库/隔离测试等整体检查。
6. **CI 修复中**：GitHub Actions 仍失败，当前任务没有关闭。
7. **待合并**：必要验收通过，等待合并目标分支。
8. **已完成**：代码已合并，约定的工程验收通过；真实使用验收若未做，必须额外注明。

**不要混淆以下结果：**

- 单项专项测试通过 ≠ 全量工程回归通过。
- 本地工程回归通过 ≠ GitHub Actions 全绿。
- GitHub Actions 全绿 ≠ 真实 QQ / 真实模型效果已验收。
- 文档写了方案 ≠ 代码已实现。
- 代码已合并 ≠ 用户已经完成真实使用验收。

## 每次开发交接必须更新

每次完成一个小批次，更新本文件对应行，并在相关功能文档记录技术细节。交接至少写清：

- **本次完成：** 修改范围与提交 SHA。
- **专项验收：** 实际执行的命令、结果；没跑的明确写未执行。
- **工程回归 / CI：** 运行链接、结论和失败步骤；不能只写「CI 失败」。
- **真实使用验收：** 未开始 / 待用户验收 / 已通过，并说明验证场景。
- **当前卡点：** 具体失败项及已确认/未确认的根因。
- **下一步：** 只指定一个最优先动作，避免多个任务并行导致进度混乱。

### 交接模板

```md
### YYYY-MM-DD · 工作批次名称

- 状态：开发中 / 待专项验收 / 待工程回归 / CI 修复中 / 待合并 / 已完成
- 本次完成：
- 提交：
- 专项验收：
- 工程回归：
- CI：
- 真实使用验收：
- 当前卡点：
- 下一步（只写一个优先动作）：
```

## 最近提交与 CI 记录

> 表里只记提交 SHA、检查结论和失败步骤。**不写 Actions 运行编号、不贴运行链接**：那串数字会被隐私门禁当成疑似真实号码，而为了它去放宽白名单，等于给下一个人开口子。

| 时间（UTC） | 提交 | 说明 | 结果 |
|---|---|---|---|
| 2026-12-06 | `2430cf0a` | 文档：合并 B5 文档同步（复核时的 HEAD，只含文档改动） | **失败**：validate 作业的「全部测试（共享清单，去重执行）」，其余两个作业通过；没有查看日志，失败的具体断言按同一失败步骤推断 |
| 2026-12-06 | `7c5f4f1a` | UI：骨架圆角令牌化，结构测试工具抽到公共文件（B5-3 第一阶段） | **失败**：validate 作业的「全部测试（共享清单，去重执行）」，`scripts/test-private-channel-history-db.ts` 第 51 行断言，与 `a6f18180` 起的失败相同；同一运行的其他步骤通过 |
| 2026-12-06 | `e93facbb` | UI：修正骨架尺寸偏差并加结构断言（B5-2a） | **失败**：validate 作业的「全部测试（共享清单，去重执行）」；同一运行的其他步骤通过 |
| 2026-12-06 | `f8c6c7e9` | UI：四个页面首屏骨架按真实结构重画（B5-2） | **失败**：validate 作业的「全部测试（共享清单，去重执行）」，以及 Windows 安装引擎作业的「验证真实文件锁、ACL 和安装引擎」；后者原因未查，后续提交的同一作业通过 |
| 2026-12-06 | `a6f18180` | 聊天：公开历史投影不包含内部视觉观察（「统一公开历史投影」的代码提交） | **失败**：validate 作业的「全部测试（共享清单，去重执行）」；本地在包含该提交的后续基准 `e93facbb` 上复现 `scripts/test-private-channel-history-db.ts` 第 51 行失败 |
| 2026-12-06 | `71fbd7ea` | UI：人设列表加载与对话详情加载范围分离（B5-4） | **通过**：运行整体通过 |
| 2026-12-06 | `5e6fb718` | UI：加载、空态、失败状态分离（B5-1） | 没有该提交单独的运行记录；下一次运行（`71fbd7ea`）整体通过，其中包含本提交的改动 |
| 2026-11-19 | `f40c8666` | 允许删除待处理记忆来源消息 | **失败**：validate 第 36 步「QQ 小号（OneBot）渠道端到端测试」，`scripts/test-onebot-adapter.ts:1067` 的状态断言不一致（实际 `no_match`，预期 `not_needed`）；全新 clone 安装 job 通过 |
| 2026-11-18 | `0ae93cf0` | 自动互动经验增加 AI 二次审核 | 随后主分支 CI 仍在 OneBot 第 36 步失败，不能据此归因本提交 |
| 2026-11-18 | `cd5be659` | 记录历史数据恢复后的自我认知自然复测结果 | 文档同步；自然语义质量仍在观察 |
| 2026-11-18 | `8beb5f95` | 记录私聊历史修复上线与复测状态 | 数据链修复已进入主分支 |
| 2026-11-18 | `be20c402` | 保留私聊中外部消息 ID 为空的助手历史 | 修复 SQL NULL 排除导致的助手历史缺失 |
| 2026-11-15 | `4fa9ea2` | OneBot 引用用例改为一次请求连发两条，不再和攒批窗口赛跑 | **通过**：两个 job 全绿，OneBot（第 36 步）通过 |
| 2026-11-15 | `43e4ea4` | 修复 OpenAPI 忆泡重复预览响应描述的 YAML 引号 | **通过**：隐私门禁、冒烟测试、OpenAPI 契约均通过 |


### 2026-11-15 · CI 双失败修复（隐私门禁 + 角色与记忆设置冒烟测试）

- 状态：已完成（工程验收通过；真实使用验收未开始）
- 本次完成：
  1. **隐私门禁**：`docs/development/PROJECT_PROGRESS.md` 删除全部 Actions 运行编号与硬编码运行链接，改为「提交 SHA + 检查结论 + 失败步骤」；同步删掉 `scripts/privacy-allowlist.txt` 里为运行编号开的两条豁免，并在文件内写明不要再加回来。过期的「正在执行 / 排队中」状态改为已核对的结论。
  2. **冒烟测试**：`scripts/smoke-test-local-api.mjs` 修掉两处让第 53 步必然失败的断言——(a) 读回角色详情时用的是登出步骤里已经注销、并用它验证过「吊销后不再鉴权」的 `sessionCookie`，改为仍有效的 `adminCookie`；(b) 清除 Key 后要求 `chatApiKeyConfigured === false`，但 CI 环境本身配了 `LLM_API_KEY`、角色 Base URL 与之相同，清除角色级 Key 后来源退回 environment，`configured` 仍为 true。改为断言 `chatApiKey === ""` 且来源不再是 `character`，这既守住「不能把清掉的 Key 又回显出来」，也不依赖运行环境有没有 env 兜底。产品要求与鉴权边界均未改动。
  3. **OpenAPI 契约**：`docs/openapi.yaml` 第 2782 行 `description` 以单引号开头未闭合，补上收尾单引号。只加一个字符，描述正文逐字不变，`responses` 的 200/400/401/404/422 结构不变，其他接口未动。
- 提交：本批次改动集中在 `docs/development/PROJECT_PROGRESS.md`、`scripts/privacy-allowlist.txt`、`scripts/smoke-test-local-api.mjs`；OpenAPI 引号修复单独一个提交 `43e4ea4`。
- 专项验收：
  - `yarn run check:privacy` —— 通过（1013 个文件）。
  - `npx --yes @redocly/cli@latest lint --extends=minimal docs/openapi.yaml` —— 解析通过（valid，退出码 0）；116 条 warning 是 `operationId` 之类的既有风格提示，不是本次改动引入，minimal 规则下不阻塞。
  - 按 CI 相同环境变量，在本机独立数据库上起 mock LLM 与 Nuxt dev 后执行 `scripts/smoke-test-local-api.mjs` —— 通过；覆盖登录取回明文 Key、改其他参数不丢 Key、主动清除、伪造会话 401、跨站 403、连接测试，以及记忆设置延迟生效/取消/立即重算、导入、调度补齐、回收站、私有范围隔离、留存清理、多用户角色隔离。注意该脚本假设**干净数据库**（CI 每次新建）：在残留数据的库上重跑会在「Worker should skip empty overdue periods」处失败，那是任务队列里上一轮的旧任务占了 5 次处理预算，不是产品回归。
  - `yarn test:api-key-fields`、`yarn test:chat-model-config`、`yarn test:memory-reliability-isolated` —— 通过。
- 工程回归：`yarn run check`（lint + check:sfc + check:privacy）通过。
- CI：`43e4ea4` 的 Actions 两个 job 全绿——隐私门禁（第 17 步）、角色与记忆设置冒烟测试（第 53 步）、OpenAPI 契约（第 55 步）均 success。
- 真实使用验收：未开始。真实 QQ / 私聊 / 真实模型效果仍须本地实测。
- 当前卡点：无，本地与 CI 均通过。
- 下一步（只写一个优先动作）：按原计划核对知识白名单在页面与真实聊天里的表现。

### 2026-11-15 · OneBot 引用用例偶发失败（攒批窗口与测试赛跑）

- 状态：已完成
- 本次完成：`scripts/test-onebot-adapter.ts` 的 9.8 场景不再用两次独立 HTTP 去赌时序 —— 改成冻结 `setTimeout`、直接走与 WS 相同的 handler 入口喂那两条消息，逐条断言 `status === "buffered"` 之后再 `tick(3000)` 触发冲刷，并新增「本轮批大小必须是 2」的前置断言；顺带把第二个子场景换到独立群 1026，避免复用 1009 时撞上幂等去重（旧日志里那一轮是 `status:"duplicate"`）。先试过「一次请求连发两条」（`4fa9ea2`，CI 已绿），但那条路仍依赖墙钟，最终换成定时器方案（`724ea49`）；因此不再使用的 `/__mock/emit-batch` 桩接口一并删掉。
- 根因：用例假设 80、81 落在同一批，但群聊攒批是「最后一条之后安静满窗口才冲刷」的防抖，这一档窗口只有 `min(mentionWindowSeconds,3)=1` 秒。两次 HTTP 之间一卡就拆成两轮，那一轮里 80 已是最新一条，按现有规则本来就该丢掉引用。**引用逻辑没坏，是前提没成立**：受控实验（两条之间插 1.5 秒）能稳定复现同一行断言与 `"messages":1` 的轮次日志。
- 断言一条没放宽：旧消息必须引用且引用的是 80、只引用不 @；回最新一条不引用不带 @；主动点名只 @ 不引用。批大小那条断言是**新加**的，用来区分「没引用」和「这一轮只有一条」。
- 专项验收：`yarn test:onebot` 连跑两次均通过，群 1008 两轮日志都是 `"messages":2`；`yarn typecheck`、`yarn run lint`、`yarn run check:privacy` 通过。
- CI：`4fa9ea2`（连发方案）两个 job 全绿，OneBot（第 36 步）、隐私门禁、冒烟测试、OpenAPI 契约全部 success；定时器方案随后续提交由 Actions 复核。
- 下一步（只写一个优先动作）：无（本批次收尾）。

## 相关文档入口

- [开发阶段与验收标准](../development-phases.md)
- [助手协作整合计划](../assistant-collaboration-plan.md)
- [统一成长数据中心架构](../growth-data-center-architecture.md)
- [私聊教育跨场景迁移验收报告](../education-transfer-acceptance.md)
- [知识系统](../knowledge-system.md)
- [社交关系系统](../social-relationship-system.md)
- [记忆系统](../memory-system.md)

---

**维护规则：** 本文件负责回答「现在做到哪一步、卡在哪里、下一步是什么」；各领域设计文档负责解释「为什么这样设计、具体怎么实现」。两者分工，不重复堆叠技术细节。


### 2026-11-16 · 助手协作整合2E（QQ私聊文本链）

- 状态：待合并（独立PR分支；GitHub Actions 59项检查全绿）
- 本次完成：单轮上下文增加qq-private身份并强制与allowPrivate=true匹配；pipeline在私聊知识分析前创建上下文；私聊知识分析和ACTIVE知识SQL检索纳入context/knowledge阶段；记忆助手与最终回复复用memory/response阶段；私聊模型调用详情保存白名单协作诊断，growthReads仍只对群聊开放。
- 分支：`feat/private-assistant-turn-context`
- PR：[助手协作整合2E](https://github.com/is0612/yiling-space/pull/30)
- 提交：独立PR分支；完整提交记录见[PR页面](https://github.com/is0612/yiling-space/pull/30)。
- 专项验收：新增/扩展私聊身份、分析器HTTP诊断、私聊回复阶段、模型详情白名单测试；尚未在本地执行。
- 工程回归 / CI：GitHub Actions 59项检查全绿，包含类型检查、隐私门禁、OneBot端到端、数据库隔离、ESLint、Nuxt生产构建与OpenAPI契约；本轮无法运行本地命令。
- 真实使用验收：待用户本地QQ私聊验收；重点验证当前私聊记忆召回、知识查询与失败回退，不向群聊泄漏私人证据。
- 当前卡点：等待用户回到本地验收真实QQ私聊；PR仍为草稿，未合并。
- 下一步（只写一个优先动作）：继续2F浏览器/桌面直聊入口迁移。


### 2026-11-16 · 助手协作整合2F（浏览器/桌面直聊入口）

- 状态：开发中（堆叠PR；base为2E QQ私聊分支）
- 本次完成：为共享的 `chat.post.ts` 增加 `direct-chat` 单轮身份；owner、角色、会话和可读scope解析完成后创建上下文；证据列表与实际输入的近期消息保持一致；context/knowledge显式跳过，现有记忆助手和最终回复复用memory/response阶段；成功与失败均保存白名单协作诊断。
- 分支：`feat/direct-chat-assistant-turn-context`
- PR：[浏览器/桌面直聊协作接入](https://github.com/is0612/yiling-space/pull/31)（依赖[QQ私聊协作接入](https://github.com/is0612/yiling-space/pull/30)，必须先合并2E）
- 专项验收：新增direct-chat身份、无渠道绑定、跨渠道拒绝、记忆助手共享阶段测试；等待CI。
- 工程回归 / CI：待GitHub Actions；未在本地运行typecheck、lint、build或数据库测试。
- 真实使用验收：待用户本地验收浏览器与桌面桥接；重点确认只读自己的私人scope，且不会把直聊上下文误当QQ群聊。
- 当前卡点：等待PR31的工程回归。
- 下一步（只写一个优先动作）：检查PR31最新提交对应的GitHub Actions结果并修复实际问题。


### 2026-11-17 · 知识主题聚类 Run 创建与 Worker 第一批

- 状态：开发中（独立分支，待专项测试与 CI）
- 分支：`feat/knowledge-topic-run-worker`
- 本次完成：新增 owner 鉴权的 Run 创建 API；服务端限制 1–50 个不重复 ACTIVE 知识 ID，在事务中锁定并记录 ID/revision 快照；新增主题专属 Worker 并接入现有常驻 Worker 宿主；模型调用复用知识助手运行时；增加心跳续租、租约 token/fencing 校验、输入 revision 双重核验、STALE 处理、失败退避重试；模型输出整批严格校验后原子写入建议。
- 新增专项测试：`scripts/test-knowledge-topic-output.ts`，覆盖跨主题成员重复、未知 ID、主题内重复、未归组冲突与覆盖不完整；已接入 `test:knowledge-regression`。
- 专项验收：尚未执行；数据库租约竞争、旧 Worker fencing、Run 创建角色隔离尚需集成测试。
- 工程回归 / CI：尚未执行；typecheck、lint、build 与 GitHub Actions 待确认。
- 真实使用验收：未开始；尚无主题页面，暂不需要 QQ/聊天链路验收。
- 当前卡点：需验证 Prisma Client 类型、SQL 锁语义、Worker 调度和 API 路由。
- 下一步（只写一个优先动作）：补齐并运行主题 Run/Worker 数据库专项测试，再进行工程回归。


### 2026-11-17 · 知识主题建议审核 API

- 状态：开发中（独立分支，待 CI）
- 新增建议 CREATE / APPLY 采纳与 DISMISSED 忽略 API；事务内锁定 Run/Suggestion，复核角色归属、READY/PENDING 状态和成员 ACTIVE + revision 快照。
- APPLY 先保存主题修订快照，再递增 revision 并补充成员；CREATE 同事务创建主题与成员。支持部分采纳，不修改模型原始建议成员快照。
- 数据库集成测试扩展：跨角色访问、并发双重采纳、CREATE、部分 APPLY、修订快照、非法成员、忽略及重复审核。
- 尚待 Prisma/typecheck/lint/build 与 GitHub Actions；不得将代码提交视为已验收。


### 知识主题查询 API（2026-11-17）

- 开发分支 `feat/knowledge-topic-query-apis` 新增主题列表/详情、发现批次列表/详情四个只读接口。
- 主题列表支持状态筛选、关键词与分页；主题详情返回成员有效性、知识 revision 变化提示、最近修订摘要和合并目标。
- 批次列表返回输入/未归组/建议数量与任务状态；批次详情返回输入快照、未归组知识、建议及成员状态。
- 查询接口统一进行 owner 鉴权和 characterId 资源隔离；已补充 PostgreSQL 集成测试。
- 当前状态：待 CI 工程回归。主题创建/编辑、成员增删、归档、拆分/合并、修订撤销等写接口尚未开发；页面仍排在 API 完整之后。


### 2026-11-17 · 知识主题基础管理 API

- 状态：待专项验收 / 工程回归（独立分支）
- 分支：`feat/knowledge-topic-management-apis`
- 本次完成：新增手动创建主题、编辑名称/说明、归档/恢复、添加/移除知识成员 API；所有写入在事务中锁定主题，保存修改前快照并递增 revision；成员添加校验角色归属与 ACTIVE 状态，支持 revision 冲突检测。
- 安全边界：合并主题不可编辑；不提供物理删除，先以可恢复归档替代；跨角色或失效知识条目整批拒绝；重复添加已有成员不产生额外 revision。
- 专项验收：已扩展 `test-knowledge-topic-db`，覆盖主题创建、编辑、归档/恢复、成员增删、重复添加、并发版本冲突、角色隔离与修订快照；等待 CI 实际执行。
- 工程回归 / CI：待 GitHub Actions；未宣称 typecheck、lint、Nuxt build 或数据库隔离测试通过。
- 真实使用验收：未开始；主题管理页面尚未接入。
- 当前卡点：等待专项数据库测试与全量工程回归。
- 下一步（只写一个优先动作）：修复 CI 实际发现的问题并完成本批验收。


### 2026-11-17 · 知识主题拆分与合并 API

- 状态：待专项验收 / 工程回归（独立分支）
- 分支：`feat/knowledge-topic-split-merge-apis`
- 本次完成：新增主题拆分 API 与主题合并 API。拆分只允许从来源主题移出非空真子集，保留来源主题其余成员，并创建新主题；合并保留目标主题，将来源成员去重迁入目标，来源主题标记 MERGED 并保留原成员用于追溯。
- 并发与历史：两种操作均使用事务和 revision 校验；拆分为来源主题保存修改前快照；合并按 ID 顺序锁定来源/目标主题，来源快照必存，目标成员确有变化时保存目标快照；不修改知识条目正文或生命周期。
- 专项测试：扩展 `test-knowledge-topic-db`，覆盖拆分子集/剩余成员、非法全量拆分、过期版本、跨角色访问、合并去重、来源 MERGED、双方历史快照及合并后不可编辑。测试尚待 CI 实际执行。
- 工程回归 / CI：待 GitHub Actions；当前尚未宣称 typecheck、数据库隔离测试、lint 或 Nuxt build 通过。
- 真实使用验收：未开始；主题管理页面尚未接入。
- 当前卡点：等待数据库专项测试与完整工程回归发现问题并修复。
- 下一步（只写一个优先动作）：完成本批专项测试与 CI 修复，通过后再合并。


### 2026-11-17 · 知识主题历史查询与恢复 API

- 状态：开发中（独立分支，待专项测试与 CI）
- 新增主题历史列表、指定版本详情、按历史版本恢复三个 API。
- 恢复语义：保存当前主题状态为新历史快照，再将指定历史快照恢复为当前状态并递增 revision；旧历史不可覆盖。
- 完整性保护：恢复前核验历史成员仍属于当前角色且为 ACTIVE；遇到缺失/归档成员整笔拒绝，不静默丢失成员；MERGED 主题及 MERGED 快照不可恢复。
- 专项数据库测试已补充历史列表、版本详情、角色隔离、恢复后的新 revision 与过期 revision 冲突；等待 CI 实际执行。
- 当前卡点：等待类型检查、数据库专项测试、ESLint、生产构建和完整回归。
- 下一步（只写一个优先动作）：根据 CI 结果修复问题并完成本批验收。


### 2026-11-18 · 知识主题发现审核与拆分/合并 UI

- 状态：开发中（继续堆叠在 PR #44 分支，未合并）。
- 分支：`feat/knowledge-topic-discovery-ui`。
- 本次完成：在主题管理页接入拆分与合并交互，并在前端 API client 中封装已有后端接口。
- 拆分界面：选择当前 ACTIVE 主题中的有效知识成员子集，填写新主题名称/说明；至少为原主题保留一条有效知识，成功后跳转到新主题。
- 合并界面：选择另一个 ACTIVE 主题作为保留目标，二次确认后将当前主题合并过去；目标身份保留，来源标记 MERGED 并保留历史；成员重复由后端唯一约束去重。
- 安全边界：请求携带 revision；服务端负责并发校验与事务回滚。拆分/合并只改变主题组织关系，不改写或删除 KnowledgeItem。
- 工程回归：本次新增代码尚待 GitHub Actions；不代表 typecheck、lint、build 或专项数据库测试已通过。
- 真实使用验收：待 CI 通过后由用户在本地验证拆分、合并、历史追溯与并发冲突提示。
- 下一步（只写一个优先动作）：检查当前分支最新提交对应的 GitHub Actions，并修复实际失败。


### 2026-11-26 · 群聊回复延迟链路诊断与小范围优化

- 状态：代码、专项测试与本机工程校验已完成；线上 20～40 秒慢轮次尚未复现，真实占比仍待运行数据。
- 分支：main（本地提交，未推送）。

#### 代码修复（有测试覆盖）

1. 知识检索同文重复往返：分析器给的 `knowledgeQuery` 与本轮原文兜底若 trim 后相同，此前会查两次知识库。提取纯函数 `uniqueKnowledgeQueries`，同文本只查一次；查询顺序、结果按 id 合并、8 条上限、来源权限均未改。
2. 未触发阶段的诊断语义不一致：`memory` / `knowledge` 的阶段快照曾以「运行时是否配置」为优先，`onTurnDetail` 报告以「分析器是否要求」为优先，同一步骤可能同时出现 `not_enabled` 与 `not_needed`。统一为「分析器没要求 → not_needed；没配运行时 → not_enabled」，两类记录现在一致。
3. 请求级诊断缺关键字段：此前每次模型请求只记 `usageReported` 布尔值，看不到实际模型名与 token 数。现在经 `startAssistantRequest` → `AssistantTurnContext` → `sanitizeAssistantTurnDiagnostics` 透传 `model` / `usage`（含 reasoning、缓存），并新增阶段的 `startedAt` / `completedAt`；全部经白名单、ASCII 模型标识与数值上界清洗，不写正文或 provider 原文。

#### 新增诊断能力（不改变行为）

- `turnDetail` 扩展：`traceId`（复用已有 `metadata.turnId`，不另造关联键）、`timing`（`totalMs` / `responseMs` / `modelMs`，后者与前者相减即本地处理开销）、`knowledge` 阶段状态与耗时、`database`（`knowledgeReadMs` / `memoryCandidateMs` / `knowledgeCollectMs`）、`response.failureReason`（归一化枚举，不写 provider 错误文本）。
- 阶段耗时：`context` / `memory` / `knowledge` 各自上报 `durationMs`；`collaboration.snapshot()` 的 operation 带起止时间与耗时；attempt 带模型名、token、finish_reason、请求耗时。
- 未触发阶段明确写 `not_needed` / `not_enabled`，不再当作零耗时的成功请求。
- 自动知识收集仍在主回复关键路径上（见「未做项」），但现在能单独看到它的数据库耗时。

#### 未做项与原因

- 未把自动知识收集移出关键路径：当前没有持久化任务队列，fire-and-forget 在进程退出时会丢任务，无法满足「不丢数据、不重复入库」约束。先补诊断拿到真实耗时，再决定是否引入持久化队列。
- 未并行化记忆 / 知识检索：两者虽无直接数据依赖，但在没有运行数据证明收益前不调整执行顺序，且约束要求先证明无上下文依赖与一致性问题。
- 未改语境助手提示词与主回复思考配置：现有注释已记录 `reasoning_effort=low` 且思考预算差异未改变输出质量；无运行数据支持进一步调整，约束亦禁止降低理解深度。
- 未缩短任何超时：语境助手 45 秒（含一次重试共享）、记忆助手 22 秒（每次）保持不变；截断重试与预算翻倍逻辑未动。

#### 测试与校验（均为实际执行结果）

- `yarn test:group-reply-latency`：通过。新增 12 项场景：阶段耗时、超时、截断重试、memory 重试、memory/knowledge skipped、主回复失败诊断、多阶段异常 traceId 关联、DB 诊断失败隔离、多人/@/引用、长上下文、并发轮次隔离。
- `yarn test:context-assistant`、`yarn test:model-turn-detail`、`yarn test:knowledge-retrieval`：通过。
- `yarn lint`：通过，0 errors / 9 warnings（既有 Vue 属性顺序，非本次改动）。
- `yarn typecheck`：通过（`nuxt typecheck` + server `tsc`）。首次因本地 Prisma Client 与 schema 不同步失败，重新生成后通过；有一处既有的重复 import warning。
- `yarn build`：通过（1m30s）。环境删除保护拦截了 Nuxt 清理自身构建缓存，仅在该次构建命令中临时关闭后完成。
- `yarn check:tests`：通过，249 个入口展开为 286 个唯一顶层脚本。
- `yarn test:all`：数据库未启动时 230 / 286（56 个失败均为端口 5434 `ECONNREFUSED`）；用户启动 Docker 后重跑为 **282 / 286**（21m17s），前述 56 个数据库测试全部通过。剩余 4 个失败与本次改动无关：`test-desktop-pg-lock.mjs`、`test-desktop-install-engine.mjs`、`test-desktop-identity.ts` 都是 Git Bash 下 `whoami /user` 不被 Unix 版 whoami 接受；`test-memory-worker-supervisor.mjs` 在全量序列中失败、单独运行通过（测试间干扰）。本任务相关测试全部通过。

#### 仍待真实运行验证

- 20～40 秒慢轮次里语境助手 / 记忆助手 / 知识检索 / 主回复各自的实际耗时占比。
- 45 秒 / 22 秒超时是否在真实慢轮次触发，以及中转站响应耗时与 finish_reason 分布。
- 自动知识收集的数据库耗时是否显著到值得改造成持久化后台任务。
- 截断重试的真实频率（历史注释记录语境助手曾有 41% 因思考预算被 `length` 截断；加思考余量后未复测）。
- 群聊多人、引用、@、话题切换的真实语义质量：mock 只验证字段传递，不验证模型理解；人物关系与引用理解需要在真实轮次中回归。


### 2026-11-26 · 群聊延迟诊断第二轮修正

- 状态：两项诊断口径修正完成，专项与工程校验通过；线上慢轮次仍未复现。仅改诊断，不改业务执行顺序、模型配置或检索策略。

#### 1. totalMs 统计口径

- 修正前：`generationStartedAt` 在正式调用 `generateGroupContextReply()` 前才打点，`timing.totalMs` 漏掉前置的角色/会话读取、成长数据读取与数据库查询。
- 修正后：`handleChannelMessage` / `handleChannelBatch` 在渠道入口打点 `turnStartedAt`，透传进 `runChannelTurn`；直接调用 `runChannelTurn` 时缺省为进入函数的时刻。
- `timing` 现在区分四个同轴差值：`totalMs`（入口起，含前置准备）、`generationMs`（正式生成起）、`responseMs`（主回复阶段）、`modelMs`（真实模型请求）。`responseMs - modelMs` 是本地处理，`totalMs - generationMs` 是前置准备。
- 新增纯函数 `buildTurnTiming` 统一构造，只做单调时钟差值；数据库分解项不回加到总耗时，因此不存在重复计算。生成阶段未开始时 `generationMs` 留空，不用总耗时冒充。
- 失败、超时走原有 catch 分支记录，正常返回走成功分支记录，两条路径都用新的入口起点。

#### 2. 知识检索 no_sources 状态

- 修正前：知识检索返回空数组时，`AssistantTurnContext` 记 `no_sources`，但 `turnDetail.knowledge.status` 记成 `success`。
- 修正后：`TurnKnowledgeStats.status` 增加 `no_sources`，同步清洗白名单、落盘与上报。五种状态口径统一：有结果 `success`、执行完无结果 `no_sources`、异常 `failed`、未要求 `not_needed`、未配置能力 `not_enabled`。

#### 测试与校验（实际执行）

- `yarn test:group-reply-latency`：通过。在原 12 项之外新增 4 组断言，覆盖前置准备计入 totalMs、generationMs 不含前置、本地处理与模型请求可区分、知识检索 `no_sources` / `failed` / `not_needed` / `not_enabled` 两套诊断一致及 `no_sources` 的落盘清洗。
- `yarn test:context-assistant`、`yarn test:model-turn-detail`：回归通过。
- `yarn lint`：通过，0 errors / 9 warnings（既有 Vue 属性顺序）。
- `yarn typecheck`：通过（含 server `tsc`），仅一处既有重复 import warning。
- `yarn build`：通过（2m00s）；仍需仅在该命令临时关闭环境删除保护以清理 Nuxt 自身构建缓存。
- 本轮未重跑 `test:all`；上一轮数据库就绪后的结果为 282 / 286，4 个失败均为环境/测试间干扰且与本轮改动无关。


### 2026-11-26 · 语境助手分段计时（响应头等待 + Body 读取解析）

- 状态：诊断增强完成，专项与工程校验通过；未做任何性能优化，未改模型/提示词/thinking/超时/重试/业务逻辑。
- 测量口径（重要）：本系统请求为非流式（`fetch` 一次性拿 body 再 `response.json()`），**无法测得真正的流式首 Token 时间**。`headersMs` 只是「请求发出到响应头到达」的等待，近似 TTFB 但**不是首 Token**；`bodyMs` 是完整 Body 读取 + JSON 解析耗时。只能测这两个阶段，不声称测得首 Token。
- 字段（全部可选、经白名单清洗与上界夹取）：`startedAt` / `headersAt`（fetch resolve）/ `bodyAt`（`response.json()` resolve）/ `endedAt`（epoch ms），派生 `headersMs` = headersAt - startedAt、`bodyMs` = bodyAt - headersAt；`durationMs` 仍是总耗时。
- 覆盖范围：`startAssistantRequest` 新增 `markHeaders()`（fetch resolve 时）与 `markBody()`（`response.json()` resolve 时）；http_error 记响应头、非 JSON 记响应头不记 body、超时/取消两者都不记，时钟回跳（阶段乱序）视为 unavailable，均不伪造。
- 兼容：旧字段（`firstByteAt`/`ttfbMs`/`tailMs`）上线前即更正、尚无真实数据，直接替换为新字段，无需兼容读取。
- 测试：`test-assistant-request-diagnostics` 新增分段计时单测（成功派生 / 仅响应头 / 完全未测量 / 时钟回跳 / body 乱序 / 重复 mark 只记第一次）；`test-context-assistant` 新增语境助手集成测试（成功 / 401 / 非 JSON / 超时 / 不泄密）。
- 校验：`test:assistant-turn-context`、`test:model-turn-detail`、`test:context-assistant` 通过；`lint` 0 errors / 9 warnings；`typecheck` 通过；`build` 通过。
- 文档：`docs/assistant-collaboration-plan.md` 补充 12a 分段计时小节。

---

## 2026-12-08 · 批次 3 历史遗留任务重新盘点

- **审查性质：** 只读代码与文档盘点；本次没有修改业务代码、测试代码、数据库或运行配置。
- **代码审查基准：** `c5eef9c9fdce1d8fa0507a60c71c36f1dc09b443`。
- **文档更新基准：** 更新前 `main` 上本文件 blob `0a58b64f7186308726b1c2a72641ee0b9ca9280e`。本节是对 2026-12-02《批次3完整设计审核包》历史状态的当前覆盖记录。
- **范围边界：** 本节不继续 P1-J-2，不改变其既有进度与授权边界。历史设计完成不等于代码完成；代码存在也不等于生产接线与验收完成。
- **验证限制：** 本轮通过 GitHub 源码和测试文件进行静态核对，未在本机运行测试、未连接真实 QQ/模型/数据库，也未核验生产环境变量的实际取值。因此“测试文件存在”不等于“本轮测试已执行通过”。

### 一、状态口径

- **已完成：** 本次核对的代码已覆盖该事项的目标实现；不再重复实施。
- **部分完成：** 基础函数、数据结构或局部接线存在，但仍缺业务执行点、生产接线或约定的测试。
- **未实施：** 没有找到满足设计要求的实现。
- **已废弃：** 产品决定不再保留；仍存在的代码属于待移除残留，不代表功能完成。

### 二、K1–K9 能力与权限接线

| 编号 | 当前状态 | 已有代码 / 测试证据 | 剩余工作 |
|---|---|---|---|
| K1 `direct` 逐条消息传递 | 已完成 | `server/utils/channel-adapter/onebot/serve.ts` 构造 OneBot 消息并交给 `pipeline.ts`；管道消息类型保留 direct 信息；发送器 AST 测试约束 OneBot handoff 入口 | 不重复实施；后续回归保留 direct 与来源消息映射断言 |
| K2 统一触发者解析 | 部分完成 | `server/utils/channel-adapter/turn-trigger.ts` 的 `resolveTurnTrigger()`；`scripts/test-turn-trigger.ts` 覆盖触发者判定 | 自主生图仍走旧 `isAutonomousImageEligible()`；把统一触发结果接到自主生图资格与授权决策，更新 `scripts/test-image-request-policy.ts` |
| K3 能力授权与凭证消费 | 部分完成 | `server/utils/channel-adapter/onebot/capability-turn.ts` 提供 turn/authorize/consume 基础机制；`scripts/test-onebot-capability-turn.ts` 覆盖凭证与轮次基础行为 | 把授权、凭证签发/消费接入每个真实能力执行点；主人身份不得绕过凭证链；覆盖拒绝、过期、重复消费、异常与并发 |
| K4 主动语音逐条来源索引 | 部分完成 | `server/utils/channel-adapter/voice-request-index.ts` 提供逐条请求索引；`scripts/test-turn-trigger.ts` 有索引测试 | `pipeline.ts` 仍有整轮 `messages.some()` 布尔判定；改为按请求消息来源解析、授权和选择，避免其他成员的请求借用主人身份 |
| K5 随机语音主人触发门 | 已完成 | `server/utils/voice.ts` 的 `planVoiceReply()`；`scripts/test-voice.ts` 覆盖主人/非主人、概率、强制请求与冷却；管道使用触发者结果 | 不重复实施；主动语音请求的授权属于 K3/K4，不应混入随机语音主人门回归 |
| K6 表情包候选逐张来源授权 | 部分完成 | 候选结构已有 `sourceMessageId`、`authorKey`；`scripts/test-sticker-collect.ts` 覆盖来源字段；`scripts/test-turn-trigger.ts` 覆盖候选映射 | 在收藏/收集执行前按每张候选来源授权；排除 AI 自身、只读观察及不可信来源；补拒绝与混合来源测试 |
| K7 能力执行处于轮次上下文 | 已完成 | `message-handoff.ts` 通过 `control.turn.run()` 包装执行；`scripts/test-onebot-sender-ast.ts` 检查 handoff 的 turn.run 接线 | 不重复实施；保留 AST 结构断言 |
| K8 显式命令关联实际执行点 | 部分完成 | `capability-command.ts` 解析命令；QQ 管道和网页聊天将 `capabilityCommands` 作为类型化输入传递；`scripts/test-capability-command.ts` 覆盖解析边界 | 当前测试仍明确断言没有命令消费方；将命令与实际能力计划点连接，并在执行点重新校验身份、目标、能力与凭证；不得把解析成功当成执行成功 |
| K9 K1–K8 完整接线测试 | 部分完成 | 已有 `test-turn-trigger.ts`、`test-onebot-capability-turn.ts`、`test-onebot-sender-ast.ts`、`test-capability-command.ts` 等基础测试 | 补跨解析→身份→授权→消费→执行→发送的业务接线测试；覆盖 QQ 与网页入口、拒绝路径和异常路径；不另造重复测试框架 |

**实施边界：** K1、K5、K7 不重做。K2、K3、K4、K6、K8 是能力接线剩余主体；K9 在接线完成后补端到端结构与行为测试。

### 三、W 系列测试与协调事项

| 事项 | 当前状态 | 证据与剩余工作 |
|---|---|---|
| W9 专项接线测试 | 未实施 | 未找到覆盖设计约定的完整专项测试；基于现有真实执行点补测试，不以已有通用测试替代 |
| W11 专项接线测试 | 未实施 | 补主动语音固定提示、主回复调用点及语音投递约束的专项断言 |
| W13 出站语音结构与测试 | 部分完成 | 出站语音结构已进入业务路径；`scripts/test-onebot-at-delivery.ts` 仍有旧 `voice` / `voiceSettings` 夹具，需按当前结构更新并覆盖成功、明确拒绝、未知结果与元数据失败 |
| W14 AST 发送边界 | 已完成基础实现 | `scripts/test-onebot-sender-ast.ts` 使用 TypeScript Program/TypeChecker 检查传输调用点、网关 fetch、OneBot handoff、轮次包装和管道依赖；群公告移除时同步删去公告传输白名单 |
| W15 专项接线测试 | 未实施 | 未找到完整专项测试；按原设计补齐真实调用点和反向约束 |
| P3-8 / 第十九轮断言维护 | 部分完成 | 新的 K2/K4/K6 测试已存在，但旧断言仍留在 `test-image-request-policy.ts`、`test-onebot-at-delivery.ts`、`test-capability-command.ts` 等文件；逐条对照第十九轮清单更新，不把测试文件存在等同于断言完成 |

### 四、群公告功能移除

**产品状态：已废弃。代码状态：未移除。** 2026-11-30 已确认废弃群公告；当前代码仍保留业务实现、配置、管理界面、数据库模型和测试。

已确认的残留位置：

- `server/utils/channel-adapter/onebot/announcement.ts`：公告识别、草稿、确认、发布、审计及持久化流程。
- `server/utils/channel-adapter/onebot/serve.ts`：公告请求与确认发布接线。
- `server/utils/channel-adapter/onebot/client.ts`：`sendOnebotGroupNotice()` 传输入口。
- `server/utils/channel-adapter/onebot/configure.ts`、`runner.ts`：公告开关配置及连接运行配置。
- `server/api/admin/channels/index.post.ts`、`shared/types/qq.ts`、`app/pages/qq.vue`：管理 API、类型和管理界面字段。
- `prisma/schema.prisma`：`OnebotGroupAnnouncement` 模型。
- `server/utils/channel-connection-delete.ts`、`server/utils/character-delete.ts`：关联删除清理。
- `scripts/test-onebot-group-announcement.ts`、`package.json`：专项测试及脚本入口。
- `scripts/test-onebot-sender-ast.ts`：仍把 `sendOnebotGroupNotice` 列入传输白名单。

**后续实施清单：**

1. 删除公告消息识别、草稿生成、确认发布和审计业务。
2. 删除 `sendOnebotGroupNotice` 及公告专用传输白名单。
3. 删除连接配置字段、API 保存逻辑、共享类型和 QQ 管理界面。
4. 删除 Prisma 模型，并新增向前迁移处理既有数据；不得改写已发布的历史迁移。
5. 清理连接删除、角色删除及孤儿清理中的关联逻辑。
6. 删除公告专项测试和 package script。
7. 更新 AST 测试、功能总表、开发文档及历史说明中的“当前功能”表述。

上述步骤应作为同一实施批次规划，避免业务代码删除后留下类型、迁移、管理 UI 或 AST 白名单断裂。

### 五、R19 停用行为、Web / Worker 检查

**总体状态：停用基础设施部分存在；完整 Web / Worker 停用行为未完成。**

#### R19 基础配置

- `server/utils/capability-ttl.ts`：能力凭证 TTL 读取与校验。
- `server/plugins/capability-ttl.ts`：Nitro 启动时读取 TTL 快照；文件说明当前仅是只读快照，尚无路由或 Worker gating。
- `scripts/run-onebot-adapter.ts`：独立 OneBot 适配器读取能力 TTL 与未绑定身份策略。
- `server/utils/channel-adapter/onebot/capability-turn.ts`：能力凭证和轮次运行时基础机制。

**剩余工作：** 核对部署环境中的配置值和缺失/非法行为；不能仅凭配置读取函数存在就标记停用完成。

#### W-1～W-10 Web 停用检查

**状态：未完成。** 按原设计逐个保护会产生外部付费模型调用的角色接口：

1. 在解密 API Key、解析模型配置、构造模型端点和发起外部请求之前检查停用状态。
2. 停用时返回 HTTP 503 和固定 `statusMessage`「这个功能暂时不可用。」。
3. 不创建网页请求轮次，不改变登录、角色归属和既有参数校验语义。
4. 只读模型清单等接口保持可用。
5. 管理员专用 `local/draw` 不纳入；生图测试的本机引擎分支照常。
6. 三个聊天类连接测试照常；社交评估测试停用时拒绝。
7. 为每个受保护接口补停用/启用双态测试，并核对前端对 503 的处理。

不得使用全局拦截器无差别阻断普通聊天、记忆、语境助手等允许继续运行的能力。

#### W-11 / W-12 Worker 停用与队列行为

**状态：未完成。**

- W-11：社交评估 Worker 在任何外部模型请求前检查统一停用状态。
- W-12：停用期间在领取任务之前跳过社交评估任务，不增加 `attemptCount`、不写失败记录，任务留在队列；其他八类 Worker 任务继续运行。
- 领取后才发现状态转为停用时，必须释放任务回队列，不消耗重试次数、不写失败记录。
- 检查必须覆盖创建评估记录前、首次 `fetch` 前及提高预算的重试 `fetch` 前，不能只在 Worker 启动时检查一次。

现有 `scripts/run-memory-worker.ts` 会调用 `processNextSocialRelationshipAssessmentTask()`；`server/utils/social-relationship-assessment-ai.ts` 中有领取、处理与模型请求逻辑；`server/utils/social-relationship-queue.ts` 有数据库领取流程。当前队列的 assistant-enabled 检查不能替代 R19 停用检查。

#### W-13 Nitro / Worker 数据库协调

**状态：未实施。**

原设计要求 Nitro 和 Worker 各自完成 R19 校验后写入协调记录；社交评估每次真正发起外部模型请求前读取两边状态和配置指纹。任一进程未完成校验、状态不一致或协调行读取失败，都拒绝外部调用。

Worker 侧必须覆盖四个检查点：领取前、创建评估记录前、首次 `fetch` 前、预算提升重试的 `fetch` 前。两进程共用统一判定函数。领取后被拒绝的任务走无惩罚释放路径。Worker 校验失败只冻结社交评估能力，不应导致其他 Worker 停机。

**实施前仍需明确：** 协调表字段、部署实例标识、配置指纹算法、状态版本/过期语义、迁移策略和故障恢复测试。不能把业务任务队列表误认为协调表。

### 六、未绑定身份过期清理（P3-7）

**状态：基础机制已实施；生产参数与完整验收待完成。**

已有实现：

- `server/utils/channel-adapter/onebot/pending-identity-scan.ts`：独立过期策略、扫描和宿主可达性相关清理逻辑。
- `server/utils/channel-adapter/onebot/capability-turn.ts`：pending 身份发布、绑定和结束处理。
- `server/utils/channel-adapter/onebot/resource-ledger.ts`：资源登记与结算。
- `server/utils/channel-adapter/onebot/resource-cleanup-scheduler.ts`：资源清理调度。
- `scripts/run-onebot-adapter.ts`：读取 `YILING_ONEBOT_PENDING_IDENTITY` 并创建扫描运行时。

**不重复实现扫描器。剩余工作：**

1. 核对生产环境 `YILING_ONEBOT_PENDING_IDENTITY` 与 `YILING_ONEBOT_RESOURCE_LIFECYCLE` 的实际配置。
2. 核对 TTL、扫描间隔、最大等待和资源上限是否符合原设计，不以开发默认值冒充生产值。
3. 对显式释放、到期扫描、宿主弱引用失效、扫描异常续约、到期但仍可绑定等边界补齐测试。
4. 验证派生触发与定时扫描双触发、FIFO 槽推进、失败后恢复和进程退出清理。
5. 记录真实运行观察；本次静态审查未验证生产负载或长时间运行行为。

### 七、P3 历史事项状态

| 编号 | 当前状态 | 结论与剩余工作 |
|---|---|---|
| P3-1 发送器三态 | 已完成 | `inspectSenderDelivery()` 已有 bound / never_bound / ended 判定并接入发送器；保留回归，不重新设计 |
| P3-2 拒绝留痕 | 部分完成（设计完成、实现未完成） | 拒绝原因、数据最小化和 turnId 关联已有设计；ModelUsage 载体方案已撤回，独立载体/进程日志与保留期限仍待决策；决策后实施与测试 |
| P3-3 权限先于预算 | 部分完成 | 看图相关路径已有 authorize→consume→预算/执行顺序；其他能力执行点仍需接线，并核对预算检查与真正扣减的区别及并发保证 |
| P3-4 轮次生命周期 | 已完成 | `turn.run()` 同步进入、嵌套拒绝、幂等结束、异常收尾及本轮集合清理已有实现与测试；不重新实施 |
| P3-5 主人身份统一 | 已完成 | `isOwnerActor()` 已用于 QQ 主人身份判断；主人身份与 kind 正交，且不绕过 R19 / authorize / consume；网页端归属仍使用 Character.ownerId |
| P3-6 AST 发送边界 | 已完成基础实现 | `test-onebot-sender-ast.ts` 已用 Program/TypeChecker 检查发送调用点和依赖边界；公告移除时同步调整白名单 |
| P3-7 身份生命周期 | 部分完成 | 扫描器、独立 TTL、资源账本和运行时接线已存在；生产参数与故障恢复验收待完成 |
| P3-8 测试断言追溯 | 部分完成 | 已有后续测试补充，但第十九轮清单需逐条核对，旧断言和 W 专项仍待维护 |
| P3-9 / R19 停用 | 部分完成 | TTL 读取与基础凭证机制存在；Web / Worker gating、队列冻结和跨进程协调未完成 |

### 八、后续实施任务总表

按依赖关系排列；不代表本次已授权实施。

**A. 能力接线**

- A1：K2 自主生图改用统一触发者解析与授权。
- A2：K3 各能力执行点接入凭证签发、授权与消费。
- A3：K4 主动语音按请求来源逐条授权和选择。
- A4：K6 表情包候选逐张授权后再收集。
- A5：K8 显式命令关联实际能力计划点。
- A6：K9 补齐跨解析、身份、授权、消费、执行和发送的接线测试。

**B. 测试维护**

- B1：补 W9 / W11 / W15 专项接线测试。
- B2：更新 W13 出站语音测试夹具。
- B3：更新自主生图旧资格断言。
- B4：补表情包混合来源与逐张授权测试。
- B5：更新显式命令“无消费方”的过时断言。
- B6：按第十九轮 P3-8 清单逐项核销，不重复已有覆盖。

**C. 停用机制**

- C1：Web 受保护接口停用检查及 HTTP 503 测试。
- C2：Worker 社交评估停用检查。
- C3：停用期间队列不领取及领取后无惩罚释放。
- C4：Nitro / Worker 协调表、部署标识和配置指纹。
- C5：四个外部请求前检查点及跨进程故障测试。
- C6：核验生产 TTL 配置和恢复行为。

**D. 群公告移除**

- D1：移除业务识别、草稿、确认、发布和审计。
- D2：移除传输入口与 AST 白名单。
- D3：移除 API、配置、类型和管理界面。
- D4：新增向前迁移，删除模型及关联清理代码。
- D5：删除专项测试、脚本入口并更新文档。

**E. 生命周期与设计收尾**

- E1：P3-2 拒绝留痕载体与保留期限决策后实施。
- E2：P3-3 剩余能力执行点和预算并发保证验收。
- E3：P3-7 生产参数、故障注入和真实运行观察。
- E4：P3-8 历史测试清单最终核销。

### 九、推荐实施顺序

1. **能力接线批次：** A1–A5；完成后实施 A6。
2. **测试维护批次：** B1–B6，确认测试与实际执行点一致。
3. **停用机制批次：** C1–C6，Web 与 Worker 分层实施，跨进程协调单独验收。
4. **群公告移除批次：** D1–D5 同批规划数据库、类型、UI、AST 和测试变更。
5. **历史收尾批次：** E1–E4；需要产品决策的先确认，不用占位值冒充已定方案。

### 十、明确不重做与边界

- P3-1、P3-4：代码已完成，不重新设计或实施。
- P3-5：主人身份纯函数与语义已落地，不重做。
- P3-6：AST 符号解析基础设施已落地，不另造框架。
- P3-7：扫描器与资源账本已存在，只补生产核验和验收。
- K1、K5、K7：不重复实施。
- 群公告：产品上已废弃，但代码移除尚未完成。
- 本清单不包含 P1-J-2 的继续实施工作；P1-J-2 保持其独立进度记录与授权边界。

**本节结论：** 批次 3 已从“设计完成、代码未动”的历史状态，演变为“部分基础设施已落地、部分业务接线仍缺、停用机制与群公告移除仍欠账”。后续以第八节任务总表为实施入口；每项完成后必须同时更新代码证据、测试证据和本进度文档状态。

---
## 2026-12-08 · P1-J-2 B3-1 第三轮设计收口

- **基准：** 377aa6d5ba11b2e036a851b5cb9e62629c9bb62d。
- **本轮性质：** 仅更新 B3-1 设计与盘点文档；未修改业务代码、Prisma Schema、迁移或运行配置；未连接数据库或真实网关。
- **新增设计：** 明确数据库执行身份分层、合成身份验证器、独立证据验证者、超级用户隔离、受保护路径显式写集；采纳出站闭合门与归属变更门及严格受限 ABANDONED；明确冻结期间普通入站继续、授权性新建进入待处理队列；补充实际消费字段、probe-custom-face-send.ts、J2-4 输方零计数。
- **仍待项目主人决定：** 生产独立见证位置；生产认证断言签发边界；生产证据验证者部署；是否接受 ABANDONED 产品语义。
- **下一步：** GLM 对设计 §16–§19 及入口盘点第三轮补充做增量复核。通过后，再单独确认 B3-2 隔离环境实施授权。
- **授权边界：** 未授权生产 API 接线、真实 OneBot 请求、生产删除／解绑／换号或新代启用。SnowLuma v2.4.0 的 G0 阻塞保持不变。

---
## 2026-12-08 · P1-J-2 B3-2 隔离实施授权

- **授权依据：** GLM 对 5ea566c71092da082674275512c038f0435eed16 的第三轮增量复核结论：可以正式授权 B3-2 隔离环境实施，但三处前置设计须先定稿。
- **本次文档基准：** 5ea566c71092da082674275512c038f0435eed16。
- **授权范围：** 仅限独立隔离 Schema／迁移、独立数据库角色和最小权限、受控例程、普通触发器、事务证明、合成身份验证器、合成证据验证者、双门状态机、FakeTransport／FakeGateway 及隔离故障测试。
- **迁移落点：** prisma/b3-2-isolated/schema.prisma、prisma/b3-2-isolated/migrations/；专用 runner 位于 scripts/b3-2-isolated/。绝不进入 prisma/migrations/，不由生产启动器或现有测试的 prisma migrate deploy 调用。
- **身份边界：** 表所有者与超级用户属于受信任部署／维护边界，不属于运行时攻击模型；业务运行角色和隔离测试运行角色均不得为超级用户、表所有者或受限写例程所有者成员。触发器在表所有者上下文仍先比较授权投影，授权变化必须有有效写集证明。
- **入站暂存：** 必须保存可重建原消息的完整正文、消息段、事件与路由元数据及持久附件引用；采用加密、访问审计、幂等、保留期限、容量和死信控制。重放只入库和进记忆，不补发回复。无上游确认／重发且本地持久 spool 同时失败时无法承诺绝对不丢，列为生产 G0 限制。
- **实施中必须完成：** 同步 §2／§3 状态机与 ABANDONED 双门语义；补写集逐项恰好消费一次及实际集合相等的提交前校验；隔离验证七类受保护表和指定 FK 行为。
- **独立后续批次：** scripts/probe-custom-face-send.ts 不属于 B3-2，归入 B3-3「生产直发旁路封闭」，由项目主人另行授权执行者并独立复核。B3-3 未验收前不开放生产接线或新代。
- **当前状态：** B3-2 已获隔离实施授权；第一份迁移尚未开始。先完成 §20.1／§20.2 的静态隔离门禁设计，再创建隔离迁移。
- **禁止事项：** 不改生产迁移目录、不改生产启动路径、不接生产 Web／Worker／适配器、不发送真实 OneBot／SnowLuma 请求、不提交生产管理变更、不启用生产新代。

- **现有迁移链静态基线已核对：** package.json 的 db:migrate:deploy；scripts/launch-prod.mjs Docker 启动迁移；scripts/desktop-supervisor.mjs → scripts/desktop-pg-migrations.mjs 桌面迁移；scripts/setup.ts 初始化迁移；.github/workflows/phase-0-validation.yml 的 CI 迁移。隔离门禁须覆盖这些入口和所有迁移 helper，不能只检查生产启动器。

### 2026-12-08 · B3-2 第零步：隔离迁移防护实施记录

- **代码基准：** B3-2 第零步从 main 的文档授权基准之后开始；本次代码只增加静态边界门禁和生产分发排除，不创建隔离 Schema／迁移，不连接数据库或网关。
- **新增测试：** scripts/test-b3-2-migration-isolation.mjs；package.json 注册 test:b3-2-migration-isolation。测试检查默认 Prisma config、Docker／桌面／开发迁移入口、CI 工作流、生产迁移目录、test:all 自动发现及生产分发排除。
- **初版 CI：** 当时在 phase-0-validation.yml 单独执行门禁，并将 Dockerfile 纳入触发路径。复核修复已将该门禁归入共享 `test:all`，现行独立 Job 用于构建 Docker 及检查最终镜像。
- **生产分发：** Docker runtime 只复制 prisma/schema.prisma 与 prisma/migrations，并排除 scripts/b3-2-isolated；Windows 桌面分发包采用同样的生产 Schema／迁移白名单，并过滤隔离 runner。
- **初版边界：** 当时尚未提供独立 Schema、Prisma config 和 Runner。三者已在后续复核修复中落地，第一份隔离迁移仍未创建。初版未修改生产启动命令或默认 Prisma config，也未连接数据库／网关。
- **初版验证快照：** 当时「B3-2 隔离迁移边界门禁」步骤已通过，整条 CI 尚在运行，`check:tests`、lint、构建与全量测试尚未取得最终结论。 [当次 Actions 运行](https://github.com/is0612/yiling-space/actions/runs/48000241564)
- **当时阶段：** B3-2 第零步初版代码已写入 main，核心静态隔离门禁曾单步通过。基准运行随后结束，共享全量测试失败。第一份隔离迁移未开始。

<a id="p1-j-2-b3-2-zero-review"></a>

### 2026-12-08 · B3-2 第零步复核修复

- **基准与范围。** `cc7d879cbbd77ba772405f820c13874813c7cdd0`。修复共享测试计划、公开 CI 引用、生产打包隔离、专用 Runner／Prisma config 及客户端输出位置。新增镜像构建与产物检查 job。未创建隔离迁移，生产迁移目录、业务代码及现有出站行为未变。
- **实测身份与生成。** 一次性 PostgreSQL 16 实例的合法用户、数据库、实例和隔离标记通过只读探针，错误标记被拒绝。专用配置实际完成 Prisma `validate` 和 `generate`，隔离 Client 写入 `.data/b3-2-isolated/generated`。共享测试计划只执行离线替身，拒绝遗漏专用变量和不合格目标。
- **实际本地验收。** 在一次性 PostgreSQL 上完整执行 `yarn verify:local`，共享测试 301/301 通过、无跳过，lint 0 错误（9 条既有 Vue 警告）、typecheck 和 Nuxt 生产构建通过。独立隔离门禁、测试计划、隐私号码扫描也通过。本地 Docker `runtime` 实际构建并在无网容器复跑产物断言。桌面执行了复制和产物正反夹具，本轮未构建完整安装包。
- **结构验收。** 默认 Prisma 配置 AST、COPY/ADD、桌面复制调用、生产迁移内容和隔离资产目录均有边界检查。复核同时补齐 `shared`、`src`、`public` 和服务端配置的 CI 路径，以及任意层级的大小写测试目录和脚本排除。
- **实际远端验收。** 代码候选 `bc652bc0abca0cb3b38f51a9e634badc24b2d404` 在验证分支 `docs/project-blueprint` 完整运行，`validate`、全新 clone、Windows 安装引擎和生产 Docker 4 个 job 均通过。本次仅向验证分支推送。收尾核对时远端 `main` 已指向同一代码候选。 [完整 Actions 运行](https://github.com/is0612/yiling-space/actions/runs/48007820254)
- **复核修复提交。** `634d243a` 加固第零步门禁、Runner、独立 Prisma 配置和产物隔离。`bc652bc0` 补齐嵌套测试资产及 Docker 输入触发。`f810f535` 记录验收，此提交的 GitHub Actions 最终通过。 [最终 Actions 运行](https://github.com/is0612/yiling-space/actions/runs/48010818025)
- **后续边界。** 第零步工作和 [B3-1 设计](../reviews/2026-12-08-B3-1-管理变更两阶段协调设计.md#208-第零步复核修复)同步。隔离流程未连接业务库或真实网关，第一份隔离迁移仍未创建。

<a id="p1-j-2-b3-2-zero-closeout"></a>

### 2026-12-08 · B3-2 第零步收尾

- **GLM 最终增量复核。** 第零步有条件通过。N1～N4、N7 是收尾事项，满足后可进入第一份隔离迁移的编写。N5 的一次性实例约束必须在实际执行首份隔离迁移前落实并验证。N6 的子进程最小环境变量传递留作后续改进。
- **收尾范围。** N1 固定隔离迁移目录和首行标记，拒绝外链。N2 解析 YAML，核对实际且无条件的 Docker 构建和无网产物校验。N3 增加 JSON、Source Map 和 TXT 内容检查。N4 将 `tools/` 纳入递归引用扫描。N7 同步设计与协作索引。第一份隔离迁移未创建，G0 仍不通过。生产库、生产管理 API、真实网关和新代启用均不在本轮范围。 [设计与规则](../reviews/2026-12-08-B3-1-管理变更两阶段协调设计.md#209-第零步最终收尾)
- **实测。** 收尾门禁、测试计划、脚本 ESLint、typecheck、隐私号码扫描及生产 Docker 构建和无网产物断言通过。负例覆盖空迁移目录、Windows 目录联接、Linux 文件与目录符号链接、被删或跳过的 Docker Job／步骤、大小写及 UTF-16 产物，以及嵌套工具引用。`yarn verify:local` 在无业务 `.env` 的临时检出与一次性 PostgreSQL 上运行，共享套件 300/301 通过、无跳过。唯一失败项是未修改的 OneBot 隔离套件，其模拟提交回报丢失断言失败。随后在原基准和另一套一次性 PostgreSQL 上单独复验通过。本轮未将全量结果记为全绿。
- **独立复核追补。** 加固扫描根大小写变体、Docker 工作流主分支和 PR 触发、UTF-16 工具源码及文本、JSON／Source Map Unicode 转义，并将 `tools/**` 加入工作流路径触发。最新门禁、同一共享测试计划、脚本 ESLint 与既有真实构建产物上的新版无网断言均通过。独立复核已复查追补差异，原范围内未发现剩余 P0/P1/P2。追补后未重跑完整本地链或远端 Actions。
- **主线复验。** 指定基准 `f810f535` 之后，收尾已进入 `7d80c097`。复验补强 UTF-8/UTF-16 解码失败关闭，非法字节和流末尾截断字符均被拒绝。专项复跑通过，其中 Docker 工作流负变异 12 项、源码负变异 17 项（另验目录联接）、产物文本负变异 13 项。生产 Docker 重新构建及无网产物断言通过。在临时 Git 工作树及独立 PostgreSQL 16 上完整运行 `yarn verify:local`，301/301 通过、零跳过，lint 0 错误、9 条既有警告，typecheck 与生产构建通过。远端 Actions 未重跑。

### B3-2 · N5 一次性数据库

已在 PostgreSQL 16 Docker 正反夹具中核对实际容器、tmpfs、系统标识和 SQL 登录身份，验证并发消费仅一方成功及销毁后旧证明不可用。该次验收时首份隔离迁移尚未创建。 [独立交接](../reviews/2026-12-08-B3-2-N5-一次性实例验收.md)

### B3-2 · 第一阶段隔离数据库基础

从 `546b065a` 落地首份隔离 SQL、独立模型和同会话迁移 Runner。只允许在一次性目标中消费证明与应用固定迁移。生产迁移及业务接线不在范围。 [角色、结构与验收交接](../reviews/2026-12-08-B3-2-第一阶段隔离数据库交接.md)

<a id="p1-j-2-b3-2-stage-2-review"></a>

### 2026-12-09 · B3-2 第二阶段实施前独立复核

- **基准与第一阶段结项。** 当前 `main` 为 `9b9402a0f9a807705dded04a6bcb2fe01a543513`。第一阶段已通过工程验收。项目主人报告 GitHub Actions #1383 全部通过。本次未复跑第一阶段验收。上文第零步与 N5 的进度按各自记录日期理解。
- **第二阶段状态。** 已完成实施前独立增量复核，GLM 结论为有条件通过。报告记录 P0 A–E、P1 F–N、P2 O–P、事务证明建议和六批参照顺序。匿名 PostgreSQL 16.15 探针仅记录数据库行为，其结果不计入 B3-2 验收。见[独立增量复核记录](../reviews/2026-12-09-B3-2-第二阶段实施前独立增量复核.md)。
- **实施授权。** 仅第 1 批获得有限实施授权，范围为隔离探针测试、多迁移 Runner 和第一阶段 CHECK 耦合断言同步。第 2 批及后续批次等待第 1 批完成并经独立复核，以及项目主人确认 P0 设计修订。本次仅整理文档。
- **生产边界。** 生产数据库、生产管理 API、真实 OneBot／SnowLuma 网关与新账号代次继续禁止接线。真实解绑、删除、换号和消息发送继续禁止。SnowLuma v2.4.0 的 G0 核验仍未通过。







<a id="p1-j-2-b3-2-p0-v05"></a>

### 2026-12-10 · B3-2 第二阶段 P0 v0.5 草案

- 代码基准：main / 43a21c00a6c3b5995c1f748ae956bf1292663a8d；v0.4 基准：main / 095047ab25131f332560e4842c99288608832d7c。
- 双模型报告：DeepSeek 有条件通过（1 条款级 P0、6 P1）；GLM 5.4 不通过（0 P0、3 P1，另有 P2/P3）。两者均指出提交门缺少真实业务行回读；DeepSeek 已用 PG16.15 复现伪造消费/终态后提交成功。
- 新增文档：docs/reviews/2026-12-10-B3-2-第二阶段P0设计合同-v0.5.md；docs/reviews/2026-12-10-B3-2-第二阶段P0-v0.4-双模型独立复核归并.md。
- v0.5 收敛：真实行回读与封闭 tableId 映射；rowId NOT NULL；plan/seal/proof 身份函数矩阵；MANAGEMENT_C 当前事务 proof 守卫和复合 FK；第一批测试旧断言处置表；FK/metadata/深度/锁序/迁移 runner/旁路清单修订。
- 状态：v0.5 待 DeepSeek 与 GLM 5.4 窄范围独立复核；第二阶段第 2 批未授权。未修改业务代码、Schema、迁移、测试或生产配置。




<a id="p1-j-2-b3-2-p0-v10"></a>

### 2026-12-10 · B3-2 第二阶段 P0 设计合同 v0.10 修订稿

- **复核报告。** v0.9 第五轮两份独立报告分别为 GLM `b0c19bc7`（P0 0、P1 3、P2 8、P3 5）与 DeepSeek `61973c08`（P0 0、P1 2、P2 9、P3 7），均为有条件通过且不构成第二批授权。两份报告均声明 PostgreSQL 16 实测为 0；GLM 仅运行 Prisma 7.10.1 `migrate diff --help`，确认 A4 应使用 `--to-schema`。
- **共同阻断。** 第一批 operations/proof fixture 仍由 migrator 会话直接插入，与新增 fixture-only INSERT 守卫冲突；窄转换负例存在不可构造分支。GLM 另发现延迟提交门核验 READY_FOR_COMMIT 与同事务已转 COMMITTED 的最终状态矛盾；两份报告均要求保留旧测试安全意图。
- **v0.10 修订。** 明确 BEFORE 守卫核验 READY_FOR_COMMIT、延迟门核验最终 COMMITTED；固定窄转换判定顺序，将 phase/operation 等 proof 绑定错配统一归入 proof_mismatch，并移除不可构造的第二批必测标签；第一批 operations/proof fixture 改由专用 fixture 登录和固定 seed/proof-head 创建，子夹具使用动态 UUID，CHECK 负例使用 CHECK-only 结构探针。
- **DDL/权限补齐。** 要求空表断言后删除旧 proof.writeSet；固定合成投影表及 ORDINARY proof-head/prepare/seal/execute 函数签名；新增 internal_trigger_function_registry；固定 proof INSERT 双重身份守卫；明确 stage2 fixture 独立角色及属性检查、table_owner→writer 成员关系、writer 临时 schema CREATE 与撤销；窄 UPDATE 不再改 updatedAt。
- **旧测试与工具链。** 合并第一批旧断言处置总表；Prisma 7.10.1 A4 使用 `--to-schema`；明确 A1→A2→A3→A4 顺序、第四批正式状态机与第五批 ABANDONED/活性边界。
- **新增文档。** [B3-2 第二阶段 P0 设计合同 v0.10](../reviews/2026-12-10-B3-2-第二阶段P0设计合同-v0.10.md)。
- **当前状态。** v0.10 待 GLM 5.4 与 DeepSeek 第六轮独立复核；DDL 设计交付物尚未冻结，A1–A7 尚未执行；第二阶段第 2 批未授权。本轮只新增设计修订与进度记录，未修改业务代码、Prisma Schema、隔离 Schema、迁移、测试、生产配置或数据库，未连接生产数据库、`yiling-hub-db` 或真实网关。

<a id="p1-j-2-b3-2-p0-v09"></a>

### 2026-12-10 · B3-2 第二阶段 P0 设计合同 v0.9 修订稿

- **复核基准。** v0.8 双模型独立窄范围复核报告位于 `main / 7b97010b9970ea880f8d2c50388674f7045fd900`。GLM 5.4 结论为有条件通过（P0 0、P1 2、P2 7、P3 3）；DeepSeek 结论为有条件通过（P0 0、P1 6、P2 14、P3 4）。两份报告均未执行 PostgreSQL 16 实测；全部 P1 均阻断第二批授权。
- **代码基准核对。** 比较 `43a21c00..7b97010b` 共 14 个提交，差异文件全部位于 `docs/`，`prisma/`、`scripts/`、`server/`、`app/`、`shared/` 与 `package.json` 零变化。本轮直接复核第一批迁移、bootstrap、runner、基础约束测试与行为探针源码。
- **P1 修订。** v0.9 增加 operations BEFORE INSERT 身份守卫，要求先校验 session_user/current_user 再覆写 initiatorLoginRole；在同一个 `b32_guard_foundation` operations 分支中登记 commitProofId 唯一窄转换，不扩张普通五列可变白名单、不增加第二个 BEFORE UPDATE 触发器；补齐 proof/operation 复合关系与 COMMITTED 双向 CHECK。
- **对象与权限。** 明确 proof、write_set_items、write_set_seals、write_consumptions、write_finalizations、版本注册表和 proof 头延迟提交门；补齐 fixture bootstrap、table_owner-owned seed 函数 EXECUTE 授权上下文、writer 列级 UPDATE/最小 SELECT、seed 独立事务及 public/probe owner 断言范围。
- **负例与旧断言。** 闭合 PZ001–PZ004 标签集合；第二批不提前加入 ABANDONED 状态机；区分 ACL SQLSTATE/42501 与权限变异后 PZ001；登记第一批位置式 INSERT、phase、旧 COMMITTED 正例、迁移数硬编码等测试处置；修复 EXCEPTION 测试与正式函数禁吞错规则的边界。
- **A1–A7 与授权门槛。** A1 增加交替 SET LOCAL ROLE 与间接成员关系验证；A4 改为使用冻结 DDL 临时迁移 SQL并直接调用 Prisma CLI，不经仓库 runner；明确 A 层授权前原型与 B 层实施后验收，消除循环前置。
- **新增文档。** [B3-2 第二阶段 P0 设计合同 v0.9](../reviews/2026-12-10-B3-2-第二阶段P0设计合同-v0.9.md)。
- **当前状态。** v0.9 待 GLM 5.4 与 DeepSeek 第五轮独立窄范围复核；独立 DDL 设计交付物尚未冻结，A1–A7 尚未执行；第二阶段第 2 批仍未授权。本轮只新增设计合同与进度记录，未修改业务代码、Prisma Schema、隔离 Schema、迁移、测试、生产配置或数据库，未连接生产数据库、`yiling-hub-db` 或真实网关。

<a id="p1-j-2-b3-2-p0-v08"></a>

### 2026-12-10 · B3-2 第二阶段 P0 设计合同 v0.8 修订稿

- **复核基准。** v0.7 双模型独立窄范围复核报告随提交 `7eb008bf8ded82019fcfaec9ee341b59c63fd3ec` 入库。GLM 5.4 与 DeepSeek 均评为有条件通过，均未发现 P0，均指出 2 项阻断第二批授权的 P1；两份报告均未执行 PostgreSQL 16 实测。
- **P1 收敛。** v0.8 将生产登录与一次性 fixture login 定义为两个不相交 allowlist；明确 fixture 的 proof-head、operation seed、operation commit probe 三个独立入口、各自 owner/SECURITY/EXECUTE 边界；operation seed 由 table_owner-owned SECURITY DEFINER fixture 函数执行，调用者 session_user 保持为 fixture login，数据库覆写 initiatorLoginRole。
- **权限与 owner。** 增加生产/fixture 双向 EXECUTE 隔离断言、fixture public schema USAGE 与内部表零直接权限、fixture 角色缺失时迁移失败关闭；统一 owner 转移、EXECUTE 授权、REVOKE CREATE、对象创建上下文与 runner RESET ROLE 顺序。
- **其余问题收敛。** 前像固定存放在 plan 行；prepare 不得自行加锁；固定函数指纹输入与触发器函数覆盖；统一真实探针 schema 名 `b32_behavior_probe`；明确保留第一批重复消费吞错探针并以正式表 ACL/守卫/提交门负例替代原正式表构造；PZ001–PZ004 改为强制映射并固定 MANAGEMENT_C 的 `PZ004 / empty_plan` 失败路径。
- **历史条款与批次。** 新增 v0.5/v0.6/v0.7 旧条款替代清单；明确 initiatorLoginRole 列与覆写仍属第二批，正式 operations INSERT 入口归第四批；转换表守卫归第四批，ABANDONED 进入条件与活性恢复归第五批。
- **授权前验证。** A1–A7 固定输入、执行顺序、仓库外临时原型留存方式及 A4 临时 Prisma Schema 输入；顺序为 DDL 设计交付物冻结并双模型复核 → A1–A7 → 项目主人确认 → 单独实施授权。
- **新增文档。** [B3-2 第二阶段 P0 设计合同 v0.8](../reviews/2026-12-10-B3-2-第二阶段P0设计合同-v0.8.md)。
- **当前状态。** v0.8 待 GLM 5.4 与 DeepSeek 再次独立窄范围复核；DDL 设计交付物及 A1–A7 尚未完成；第二阶段第 2 批仍未授权。本轮仅新增 v0.8 设计合同与进度记录，未修改业务代码、Schema、迁移、测试、生产配置或数据库，未连接生产数据库、`yiling-hub-db` 或真实网关。

<a id="p1-j-2-b3-2-p0-v07"></a>

### 2026-12-10 · B3-2 第二阶段 P0 设计合同 v0.7 修订稿

- **复核基准。** GLM 5.4 与 DeepSeek 分别独立复核 v0.5 + v0.6，报告随提交 `27daeac0a2087b0807bb63a1f40fc254d2f67101` 入库。GLM 结论为有条件通过，但列出 7 项授权前阻断 P1；DeepSeek 结论为不通过，列出 2 项 P0 与 7 项阻断 P1。两份报告均未进行 PG16 实测。
- **主要裁定。** 保留方案 A，但第二批新增仅测试用途的 MANAGEMENT_C proof-head fixture；窄 UPDATE 局部守卫可通过，COMMIT 因缺 plan/seal 必须拒绝；已提交旧 MANAGEMENT_C proof 引用测试移交第四批。禁止 table_owner 直接 DML 作为夹具旁路。
- **权限修订。** 补齐 writer 临时 schema CREATE → 函数 owner 转移 → REVOKE CREATE 的待实测路径；永久 schema USAGE 与逐表/列 ACL；函数体 SHA-256、正式 allowlist 范围及第一批 `b32_behavior_probe` 隔离。明确 migrator/table_owner 属部署信任边界。
- **证明与测试修订。** 前像来源改为可信代码边界 + ACL + allowlist + 静态扫描，不声称数据库能识别同一 writer 上下文中的调用来源；前像字段进入 CHECK 矩阵；增加 proof 到四张 evidence 子表的 FK；保留第一批重复消费吞错行为探针；定义专用守卫/提交门 SQLSTATE；将授权前探针与第二批实施后验收拆为 A/B 两层。
- **新增文档。** [B3-2 第二阶段 P0 设计合同 v0.7](../reviews/2026-12-10-B3-2-第二阶段P0设计合同-v0.7.md)。
- **当前状态。** v0.7 待 DeepSeek 与 GLM 5.4 再次独立窄范围复核；§7.1 A1–A7 仍须一次性 PG16 实测；第二阶段第 2 批仍未授权。本轮只新增设计文档与进度记录，未修改业务代码、Schema、迁移、测试、生产配置或数据库，未连接生产数据库、`yiling-hub-db` 或真实网关。

<a id="p1-j-2-b3-2-p0-v06"></a>

### 2026-12-10 · B3-2 第二阶段 P0 设计合同 v0.6 修订稿

- **基准。** 代码事实基准仍为 `main / 43a21c00a6c3b5995c1f748ae956bf1292663a8d`；v0.5 文档基准为 `feba0782000a182b782416dee31622e85d8e65d9`；两份 v0.5 独立复核报告及其提交基准为 `a4ae2181b0bf3eb0786b188eb989917ebd0d3dcb`。本轮文档修订提交：`a9c141e39cb8912a497eeb50e63713a43cddc02f`。
- **复核结论归并。** DeepSeek 对 v0.5 评为有条件通过（2 P0、4 P1、9 P2、5 P3）；GLM 5.4 评为有条件通过（0 P0、3 P1、6 P2、1 P3）。两份报告均指出 MANAGEMENT_C 合法正例按现文不可实施、NULL 规则与“所有列 NOT NULL”冲突、第一批旧断言处置表不完整。DeepSeek 另指出 writer 函数 owner 转移缺少角色成员关系，以及 writer 上下文无法仅靠触发器身份/深度区分获批入口与未登记调用。
- **本轮裁定。** 采用方案 A：第二批 MANAGEMENT_C 只验证拒绝侧和窄守卫局部判定，不实现 MANAGEMENT_C plan/seal 正向提交路径；该路径归第四批。补充 writer 角色图前置；写集改为权威前像 + 真实最终像双重核验；修订动作相关 NULL/CHECK、tableId/rowId、严格单行读取、consumption/finalization 复合 FK、旧测试处置表及 writer 来源保证边界。
- **授权前验证。** 新增 6 项一次性 PostgreSQL 16 / Prisma Runner 验证门槛，覆盖 writer owner 转移、MANAGEMENT_C 复合 FK、Prisma migrate diff 往返、延迟门异常传播、伪造前像/最终像、MERGE/COPY 与 writer allowlist。未执行这些探针，不得将其标记为通过。
- **当前状态。** 新增[ v0.6 设计合同修订稿](../reviews/2026-12-10-B3-2-第二阶段P0设计合同-v0.6.md)。待 DeepSeek 与 GLM 5.4 分别独立复核；第二阶段第 2 批仍未授权。本轮仅新增设计文档和进度记录，未修改业务代码、隔离 Schema、迁移、测试、生产配置或数据库，未连接生产数据库、`yiling-hub-db` 或真实网关。

<a id="p1-j-2-b3-2-p0-v04"></a>

### 2026-12-10 · B3-2 第二阶段 P0 设计合同 v0.4 草案

- 代码基准：`main / 43a21c00a6c3b5995c1f748ae956bf1292663a8d`；文档基准：`main / 2d7043f79e1499e05a1febee28073a3fd33cd474`。
- 新增文档：docs/reviews/2026-12-10-B3-2-第二阶段P0设计合同-v0.4.md。v0.4 在 v0.3 完整文本后增加第 12 节规范性修订条款；若前文冲突，以第 12 节为准。
- 主要收敛：prepare→seal→execute 两段式 ORDINARY 流程；proof 头延迟提交门；增加 AFTER finalization 记录；SECURITY/owner/身份矩阵；全函数异常扫描；proof/operation 双向配对；ON CONFLICT 负例；隔离 Prisma 与第一批测试同步。
- 后续阻断：第三批正式投影和凭据指纹；第四批完整状态机、阶段 A FK 与容量；第五批审批/verifier 信任根、ABANDONED 活性及新代开启条件矛盾；第六批暂存状态转换。
- 状态：v0.4 待 DeepSeek 与 GLM 5.4 独立增量复核；第二批未授权。未修改业务代码、生产 Schema、迁移、测试或生产配置。
<a id="p1-j-2-b3-2-v03-merge-ledger"></a>

### 2026-12-09 · B3-2 第二阶段 P0 v0.3 双模型合并复核问题台账

- **复核基准：** `main` / `43a21c00a6c3b5995c1f748ae956bf1292663a8d`。DeepSeek 与 GLM 5.4 分别独立复核 v0.3；两份报告均未发现 P0，均认为第 2 批尚不具备授权条件。
- **共同核心问题：** 第二份迁移及第一批测试/Prisma 同步不完整；`commitProofId` 需要专用守卫分支；提交门的挂载、零消费拒绝和最终状态证明需明确；函数 SECURITY 模式、所有者与身份检查需形成完整矩阵；第二批与第三批正式业务投影的边界需澄清。
- **DeepSeek 独立补充：** 第二批测试投影与第三批正式投影分层；提交门必须覆盖零消费；计划/消费与最终状态需防假消费；双向外键配对需由提交门或复合约束真正保证；阶段 A 复合外键延迟属性需逐项裁定；证明表未来迁移不得依赖空表假设。
- **GLM 5.4 独立补充：** 明确普通计划追加与专用封存例程，解决 MANAGEMENT_C 的批次边界；异常吞噬扫描覆盖隔离 schema 全部函数；审查 ON CONFLICT 假消费；审批身份需考虑生产单一 Web DB 登录；补充 evidenceThrough 非权威性，以及 B3-1 新代开启/ABANDONED 的继承矛盾。
- **批次归属原则：** 第 2 批仅交付证明头、不可变计划、封存、消费、提交门、直接守卫/函数结构断言、隔离模型与夹具同步；第三批负责七类业务表正式授权投影及实际 SQL 路径审查；第四批负责阶段 A 管理协调/容量与相关状态；第五批负责双门、ABANDONED、独立审批信任根及新代开启语义；第六批负责入站暂存状态转换。跨批前置可在第 2 批写成接口/夹具约束，但不得提前实现后续批次机制。
- **当前决定：** 先形成合并问题台账，不直接起草 v0.4，不修改业务代码、Schema、迁移、测试或生产配置。台账详见[双模型合并复核问题台账](../reviews/2026-12-09-B3-2-第二阶段P0-v0.3-双模型合并复核问题台账.md)。
- **授权状态：** 第二阶段第 2 批仍未授权；生产数据库、生产 Worker/Web、真实网关、生产管理提交及新代启用继续未授权。
<a id="p1-j-2-b3-2-p0-v03"></a>

### 2026-12-09 · B3-2 第二阶段 P0 设计合同 v0.3 修订稿

- **来源基准：** 已恢复用户上传的完整《B3-2 第二阶段 P0 设计合同修订 v0.2》（1352 行）；结合 d79e2090 中的 v0.2 独立复核报告及 GLM 增量复核发现形成 v0.3。代码事实基准仍为 208afa7476716a3494eb8f0f51bd0c305f710d3b。
- **核心修订：** R2-1 将业务行守卫深度 1 与消费记录 BEFORE INSERT 深度 2 分开并要求消费深度严格等于 2；R2-2 明确既有 finalH NOT NULL、writeSet JSONB NOT NULL、证明 operationId NOT NULL 的迁移处理，以及操作表新增 commitProofId／initiatorLoginRole 和可延迟关联；R2-3 改为独立追加式计划条目与独立封存记录，封存或首次消费后不得追加。
- **实施前置：** 已将 R1-1～R1-5 写入合同，包括锁序替代声明、父行 FOR UPDATE、冻结语义、权威验证记录、视图／触发器函数扫描和逐对象结构差异白名单。
- **后续批次：** R3-1～R3-6 保留为第三批前置设计阻断，覆盖完整模型凭据／端点、凭据方案决策、实际读取键、Conversation.metadata、JSONB 活性写入和七类业务表 TRUNCATE。R1-6、R1-7、R2-4 也已明确归属。
- **批次边界：** 第 2 批仅限证明头、计划条目、封存、消费、延迟提交门及其直接权限／目录断言／隔离测试；阶段 A 容量准入在第 4 批，双门与 ABANDONED 在第 5 批，入站暂存状态转换在第 6 批。
- **状态：** 设计修订稿待 GLM 独立增量复核；复核通过后仍须项目主人明确授权。没有修改业务代码、Schema、迁移、测试或生产配置。
- **生产边界：** 生产数据库、生产 Worker/Web、真实 OneBot／SnowLuma、生产管理提交及新代启用均未授权。详见[完整 v0.3 合同](../reviews/2026-12-09-B3-2-第二阶段P0设计合同-v0.3.md)。
<a id="p1-j-2-b3-2-p0-v02-review"></a>

### 2026-12-09 · B3-2 第二阶段 P0 设计合同 v0.2 独立复核

- **复核基准：** `main` / `208afa7476716a3494eb8f0f51bd0c305f710d3b`。只读复核，未修改业务代码、Schema、迁移、测试或生产配置；不重新验收第一阶段和第二阶段第 1 批。
- **结论：** v0.2 有条件通过（设计层）。第 2 批当前仍未获实施授权。必须先修订 R2-1、R2-2、R2-3，经 GLM 独立增量复核，再由项目主人确认授权。
- **第 2 批实施前置：** R1-1～R1-5 分别涉及统一锁序与父行 `FOR UPDATE`、冻结范围普通写拒绝、双门权威证据来源、writer 视图／触发器函数静态扫描、隔离结构差异白名单，须在对应实现前定稿。
- **第 3 批阻断：** R3-1～R3-6 涉及模型凭据与端点投影、凭据指纹方案、其他出站配置键、Conversation.metadata 分类、JSONB 活性整列写回及业务表 TRUNCATE 权限。凭据方案须由项目主人选择，未确认前不得自行选型。
- **其他补充：** R1-6、R1-7 按字段矩阵与路由核验实现；R2-4 的暂存状态转换须单独修订第一阶段守卫，容量准入纳入阶段 A。
- **证据边界：** 已核对首份隔离迁移中的 `finalH NOT NULL`、证明表 `writeSet JSONB NOT NULL`、证明 `operationId NOT NULL`、操作表缺少 `commitProofId` 与发起登录角色列；现有 PostgreSQL 夹具消费守卫仍为 `pg_trigger_depth() < 2`。项目提供的一次性 PostgreSQL 16.15 探针记录不作为本轮完整工程验收证据。
- **生产边界：** 生产数据库、生产 Worker/Web、真实 OneBot／SnowLuma、生产管理提交及新代启用均未授权。详见[独立复核报告](../reviews/2026-12-09-B3-2-第二阶段P0设计合同-v0.2-独立复核.md)。

<a id="p1-j-2-b3-2-stage-2-batch-1"></a>

### 2026-12-09 · B3-2 第二阶段第 1 批

- **基准与范围。** `main` / `3688a75d82726e51cacc1bd88c393d18c53ffdc2`，开工时工作区干净。只实施隔离 Runner 多迁移、数据库行为测试与基础 CHECK 断言调整。现行合同、Schema、SQL 迁移与生产入口保持不变。
- **Runner 与验收。** 迁移账本须匹配本地有序前缀及原 SHA-256。兼容旧单条账本，DDL 与记录同事务提交。失败或结果不明即销毁已消费证明的实例，不重试。一次性 PostgreSQL 16.15 覆盖迁移顺序、历史异常、事务回滚、真实角色与 13 组行为。见[第 1 批交接](../reviews/2026-12-09-B3-2-第二阶段第1批隔离数据库交接.md)。
- **独立复核修正。** 基于 `d4a43e9e`，一次性消费改为原子发布尝试令牌并读回，区分本方确认、他方获胜与结果不明。结果不明时销毁原已核验实例，明确报告销毁失败。补充 FK BEFORE 守卫的 CASCADE／SET NULL 回滚及 Worker 成功提交探针。详见[第 1 批交接](../reviews/2026-12-09-B3-2-第二阶段第1批隔离数据库交接.md#第-1-批独立复核修正)。
- **待独立复核。** FK 隐式写的 BEFORE／AFTER 身份与深度不同，P0 C 必须据此再审设计。第二批仍未授权，须等本批独立复核和 P0 修订确认。未连接生产或业务数据库、真实网关，未发送消息。
