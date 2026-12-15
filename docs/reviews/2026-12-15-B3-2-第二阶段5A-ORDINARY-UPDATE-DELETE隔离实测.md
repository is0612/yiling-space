# B3-2 第二阶段 5A · ORDINARY UPDATE / DELETE 隔离实测

2026-12-15（北京时间），`is0612/yiling-space` 的 `main`，基准 `ac0149983363234abf0ecd1b186faa1cb0719451`。开始时工作区干净。实测时使用本地工作区。按仓库 P3 执行，设计依据为[第五批独立审核](2026-12-15-B3-2-第二阶段第五批实施方案独立审核.md) §5.1、§7.2 与项目主人确认的 B1-A、B2-A。

**本地 PostgreSQL 16.15 实测通过，GPT 独立复核通过。** 八个场景各运行原样版和固定 NOTICE 版，共 16 个场景实例，另有一个独立目录参照实例。每个实例只跑一次。四种正控均真实 COMMIT，四种负控均在预定位置首错并回滚。前置 INSERT 只用来准备旧行。未改正式 SQL、权限关系、Schema 或迁移，未执行正式 Migration，未连接业务数据库或网关。

## 八个场景

两版结果一致。下表五表数量按 proof、plan、seal、consumption、finalization 的顺序描述。所有负控的 SQLSTATE 和固定消息均为 `PZ002 / plan_state`。

| 场景 | 实际入口及结果 | 独立 V 读回 | 五表变化 |
| --- | --- | --- | --- |
| 5A-P1 | 主表 UPDATE，COMMIT / I | 1 行，版本 1 → 2，甲 → 乙 | 各新增 1 |
| 5A-P2 | 副表 UPDATE，COMMIT / I | 1 行，版本 1 → 2，甲 → 乙 | 各新增 1 |
| 5A-P3 | 主表 DELETE，COMMIT / I | 0 行，rowExists=false，actualDigest=oldDigest | 各新增 1 |
| 5A-P4 | 副表 DELETE，COMMIT / I | 0 行，rowExists=false，actualDigest=oldDigest | 各新增 1 |
| 5A-N1 | 主表 UPDATE，proof-head 找不到目标，R2 第 690 行 | 0 行，无目标可锁 | 各 0 → 0 |
| 5A-N2 | 副表 DELETE，proof-head 找不到目标，R2 第 690 行 | 0 行，无目标可锁 | 各 0 → 0 |
| 5A-N3 | 主表 UPDATE，prepare 判投影相等，R2 第 1286 行 | 版本 1，甲，原 xmin 和摘要不变 | 各 1 → 1，夹具全列不变 |
| 5A-N4 | 副表 DELETE，prepare 拒绝 SQL 非 NULL 对象，R2 第 1221 行 | 版本 1，甲，原 xmin 和摘要不变 | 各 1 → 1，夹具全列不变 |

- 有旧行的六例由真实 O 登录，声明单个 INSERT 目标，经第四批固定 head、prepare、seal、execute、触发器和延迟门完成 COMMIT / I（XID 757）。V 用独立 L 登录、事务内切 T，读取实际行与证据，核对后回滚读事务。再用另一 O 连接开新顶层事务，PID、XID 均与前置不同。另一张合成表及 operations 全程为空。N1/N2 从空实例开始。
- head 成功后 V 分别竞争固定门和真实目标行，两次 FOR UPDATE NOWAIT 均得 `55P03`，每次独立回滚，O 保持 T 状态。N1/N2 的 FOR UPDATE 未命中，事件在 proof 写入前即结束。所有负控在 E 状态显式 ROLLBACK 回 I。事务结束后 V 重新 NOWAIT 读取门和目标表，均无阻塞。N3/N4 的未提交 proof 由 head 返回 UUID 和事件定位，V 只承担基线与终态验证。
- N3 从 V 的 OLD 重排 payload 键，先验证两份投影文本不同、PostgreSQL `jsonb = jsonb` 为真，再用该输入调用 prepare。拒绝发生在 R2 计算摘要之前。N4 传入合成对象，正控 DELETE 绑定 SQL NULL。
- V 核对实际主键、payload、版本、时间原文、全列证据和原始 xmin。正控各表从夹具 1 条变为 2 条，按本次 proofId 分离新增记录。
- **B2-A 合同要求** consumption 和 finalization 的 tuple xmin 分别等于 proof 的 tuple xmin。本次正控三者均为 759。
- **5A 额外断言** 在本次无 SAVEPOINT 的顶层事务中，[`verifySet()`](../../scripts/b3-2-isolated/test-ordinary-update-delete.mjs#L83-L105) 还核对 proof.xmin 与当前 XID 的低 32 位，并在 plan、seal 的全列比对中断言两者的 xmin 均等于 proof.xmin（本次均为 759）。UPDATE 后目标行存在时，`verifySet()` 还断言最终目标行的 `current.xmin` 必须等于 `proof.xmin`。B2-A 的通用同域要求不涵盖 plan、seal 或最终目标行。

## 旧行、最终像与封存

主副表的 tableId 分别为 `synthetic_protected_rows` 和 `synthetic_protected_rows_alt`，rowId 为 `v1:uuid:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa`。甲为 `{"n":1,"tag":"甲"}`，乙为 `{"n":2,"tag":"乙"}`。V 读取真实行，按 {tableId,rowId,payload} 取 PostgreSQL jsonb::text 的 UTF-8 字节，在 Node 独立计算 SHA-256。行版本另验，plan.beforeImageVersion 固定为 1。

| 表 | OLD 甲摘要 | UPDATE NEW 乙摘要 |
| --- | --- | --- |
| 主 | `1b6361d05a44806a65a746b8fc72213ba0eb01fc747b77249dd3956abf8bc011` | `72d8e244109e3f42d2f571a419e1b33847ee5d415cc59c08706060e27987f530` |
| 副 | `f31f7e0ec168c1750d9104f646b6b2926aee7fcac63b3326b5caf4764556a5ea` | `f63da5730b8d716a5abd3670cc3e8953d1ed2e8adc4b5671fa26d4296d72438c` |

每个正控 ordinal=1、operationId=NULL、oldRowExisted=true、oldKey=rowId。UPDATE 的 newKey=rowId，DELETE 的 newKey、newPayload、newDigest 均为 SQL NULL。consumption 的表、行、动作和两摘要逐列对齐。finalization 的 UPDATE 为 true 和新摘要，DELETE 为 false 和旧摘要。四个时间列与各自事务的 transaction_timestamp() 精确到微秒一致。按 v0.20 §2.3 从实读 proof 和 plan 的 15 项有序条目重建封存数组，独立重算与 seal.planDigest 一致，planCount=1。

| 正控构建 | 本轮 proofId | planDigest |
| --- | --- | --- |
| 5A-P1-plain | `51b209de-1b14-4f9b-95e7-cee97ae0a287` | `1c3755548be0b658ce41e4fad97089598be1e44cb41be10fca5524439a8f6b9a` |
| 5A-P1-events | `3c3ab18d-fe59-474b-9023-10ecb87b279a` | `15205bc0ad0238a0ee1f528217dfa9fcdec74654842554c1c07a36128a024ee5` |
| 5A-P2-plain | `7eea424f-98bf-4dd1-a925-54135eeca031` | `7ddb2b76c9a398b67a89d97afcd1f699ed3f3f818e831221c753131c037838db` |
| 5A-P2-events | `75936799-17c6-4817-85a3-eca6139ed29d` | `eb8366f838407ecb1e3440f07ee4b0c5961e10092f00fd2d79d31504236afc63` |
| 5A-P3-plain | `cad8282b-3c71-4b7e-9c30-875a863d0de9` | `a508c3d08aa7dc2967180d2efb77f64750fd898bf3c275a18e84a7251de741d4` |
| 5A-P3-events | `4322a8e4-9bcf-4313-899c-543d4e84330e` | `2b5dbe6e65a7c650cd5fda0036025aaeeb4af7913a72991fd3f9f4b9f286d4e0` |
| 5A-P4-plain | `3956827b-a4df-43e0-9b10-1775f0e58654` | `e29a0719f97d6df0becca0b8a88b59946bc178b28fbd9cb4fb8ea0d41a742c09` |
| 5A-P4-events | `11884d90-e5bc-4f35-9546-00152123233f` | `684d4eaa1c07700188764ea6b3a134f3cf83cad4d01418b4714dd2ef336172fe` |

## 事件与首错证据

原样版无事件。事件版只增加 39 个固定 NOTICE 位点。对同一 schema，移除这些语句后与基准原样版逐字节相等。第四批原样、事件两版生成 SQL 也分别与基准一致。正控每例实收 34 个事件，提交前 23 个，COMMIT 期间 11 个。按当前身份 / 登录身份，除 helper 内为 T/O，其余均 W/O。每条逐项断言 PID、XID、角色、深度和固定结果。

1. 深度 0 依次 head → helper(lock) → locked → lockReturned → targetLock(held)。深度 1 为 proofBefore → proofGenerated。
2. prepare(0) → planBefore(1) → planChecked(1) → seal(0) → sealBefore(1) → sealChecked(1) → execute(0)。
3. syntheticBefore(1) → consumptionBefore(2) → consumedOne(1) → syntheticAfter(1) → finalRead(1) → finalizationBefore(2) → finalizedOne(1) → affectedOne(0) → executed(0)。前后触发器按 TG_WHEN、TG_LEVEL、表名、动作和实际 OLD/NEW 判断。AFTER 回读 UPDATE 一行和 DELETE 零行。
4. gate1 至 gate6 → helper(scope) → scopeRead → gate7 → gateCount → gatePassed，均深度 1。第 6 步完成集合及同域判断，第 7 步实读 UPDATE 一行、DELETE 零行。
5. N1/N2 共 6 个事件，targetLock(missing) 后为 missingTarget。N3/N4 共 9 个事件，prepare 后分别为 equalProjection、deleteNonNull。无 planBefore、execute 或门事件。两版都断言发生错误的 SQL 调用、SQLSTATE 和固定标签。

## 实例与对象身份

Node v24.21.0，Yarn 1.22.22。镜像 `postgres:16.15-alpine@sha256:aa6cb33cf4c19c765cefcf48d96176258800870a9a1e930ad126200f9d825139`。容器内核对 16.15、独立 system_identifier、随机标识、镜像、启动时间、tmpfs、回环端口、数据库 OID 与会话身份。17 个系统标识和容器 ID 各自唯一。独立参照容器 `12dff242141d`，schema `b32_reference_475fe7f64d796eed`，构建参照后回滚并核对消失。

下表容器取 ID 前 12 位，schema 前缀均为 `b32_ordinary_`。PID 按前置 O、本轮 O、独立 V 排列。A11 和 A15 分别为 head 与 prepare 首错。

| 构建 | 容器 | schema 后缀 | PID | XID | 事件 | 提交或首错 |
| --- | --- | --- | --- | --- | --- | --- |
| 5A-P1-plain | `ef4da842ff9d` | `1e4ca378a7fa19c6` | 160 / 161 / 159 | 759 | 0 | COMMIT |
| 5A-P1-events | `832ff8e51d9b` | `26e2bf60949327db` | 165 / 166 / 164 | 759 | 34 | COMMIT |
| 5A-P2-plain | `b30e621bca0d` | `1070e52ddd593692` | 157 / 158 / 156 | 759 | 0 | COMMIT |
| 5A-P2-events | `14d5a86fd305` | `f640b1a41dca63f5` | 157 / 158 / 156 | 759 | 34 | COMMIT |
| 5A-P3-plain | `c33bcf60426d` | `108b66c445514266` | 164 / 165 / 163 | 759 | 0 | COMMIT |
| 5A-P3-events | `8939b8ebdea9` | `72ebe26887c2ea36` | 164 / 165 / 163 | 759 | 34 | COMMIT |
| 5A-P4-plain | `e0f664017169` | `7359df27433f876d` | 163 / 164 / 162 | 759 | 0 | COMMIT |
| 5A-P4-events | `aab34237aaf4` | `2537bd5bdf4dc6ab` | 163 / 164 / 162 | 759 | 34 | COMMIT |
| 5A-N1-plain | `547ecdee9489` | `49e36de2c92d283f` | - / 163 / 162 | 757 | 0 | A11 |
| 5A-N1-events | `09ed0eb70f3f` | `7b61ae95b0d5d4ac` | - / 163 / 162 | 757 | 6 | A11 |
| 5A-N2-plain | `5e163b3489b0` | `a955c53787c363c3` | - / 157 / 156 | 757 | 0 | A11 |
| 5A-N2-events | `c8829c179644` | `d7d573c90833f9be` | - / 158 / 157 | 757 | 6 | A11 |
| 5A-N3-plain | `3970d1b3b419` | `8d61623a7e90be91` | 157 / 158 / 156 | 759 | 0 | A15 |
| 5A-N3-events | `c4e53b4d9e63` | `1c53303937f960b1` | 158 / 159 / 157 | 759 | 9 | A15 |
| 5A-N4-plain | `08364fab91e9` | `9e79d8a817ce64fb` | 158 / 159 / 157 | 759 | 0 | A15 |
| 5A-N4-events | `e77b3bea96a0` | `05172af9b7889b93` | 157 / 158 / 156 | 759 | 9 | A15 |

每例 C02 与参照逐项核对 10 表、14 索引、6 外键、枚举、15 个函数的签名、属性与映射后函数体 SHA-256、128 项列授权及 19 个非内部触发器。178 条语句的 216 处引用与 26 对对象映射一致。源与各探针的下列本地 OID 数字恰好相同，按各实例、schema、对象名和签名分别解析。前缀 OID 表示十进制对象号。

| 对象（按列举次序） | 源 / 探针的对象号 |
| --- | --- |
| ManagementState、gate、operations、registry | OID16408、OID16421、OID16426、OID16500 |
| proof、plan、seal、consumption、finalization | OID16435、OID16444、OID16465、OID16475、OID16488 |
| 主表、副表 | OID16509、OID16517 |
| helper、head、prepare、seal、execute | OID16568、OID16569、OID16571、OID16576、OID16580 |
| proof、plan、seal、consumption、finalization 的插入守卫 | OID16573、OID16574、OID16578、OID16584、OID16588 |
| 合成 BEFORE、AFTER、提交门、foundation 守卫、拒绝变更 | OID16582、OID16586、OID16590、OID16592、OID16567 |

两表 BEFORE 分别为 OID16606、OID16607（tgtype 31），AFTER 为 OID16609、OID16610（29）。消费与最终证据插入触发器为 OID16608、OID16611（7）。proof 提交门 OID16630（5）绑定 OID16590，检查 tgconstraint、关联表、DEFERRABLE 和 INITIALLY DEFERRED。目录同时核对函数绑定、启用状态、参数、父触发器与条件。

16 个探针均完成 C31 撤销临时入口执行权、schema 使用权及 DROP 后查空。17 个实例均通过 B90 生命周期复验、B91 凭据检查与 B92 按标签和完整 ID 查空。结束后本机同标签容器清单为空。

## 输入与证据定位

启动前按 LF 计算工作区 Git Blob，全部吻合。B1-A、B2-A 以本轮确认记录为准，未改冻结文件。

| 输入 | Blob |
| --- | --- |
| R2 v0.18 | `2887c9a25b6abd5394c86e67155bc286b9dd3db5` |
| v0.20 P0 | `973999955df053b02ecc261135ed951fcd015fd7` |
| 精确 SQL 附录 v0.1 | `ba6348acb35fdaeebe8568f73dbd1dbf3d3a4f87` |
| 第一阶段隔离 migration | `d01a9d56f101cee64fa66480e2f4eca4cac1fb45` |
| 第四批实测报告 | `0d72e765945bfce7c73dd062975720d21de64d16` |
| 第五批独立审核 | `190e80d6895683479ce56b5491b1fd93c5aa0812` |

本机 `.data/b32-5a-2e958b96/five.log` 保存 917 条结构化记录，文件 SHA-256 为 `d56d5161532532d8a03d120df7228261da755c595d27dcf2859530cb85902270`。该目录由 Git 忽略。重跑独立命令可按 run、code 查同类证据，随机值会变化。B01 为实例，A01 为输入，R01/C02 为目录，A02/F03 为基线，A10 至 A20 为事务与事件，A21 为 V 实读全列（含 consumption、finalization、时间、xmin 和实际合成投影），A22 为增量比对。未记录凭据、连接串、原始认证帧或业务数据。

| scripts 下的运行文件 | SHA-256（实测工作区字节） |
| --- | --- |
| `test-b32-ordinary-update-delete-docker.mjs` | `4647efd501040f7279703a8513a4ae3ee4d9265fc4451df6d9361f6be21aefbb` |
| `b3-2-isolated/bootstrap-docker.mjs` | `9f29cfa0e4cc7dafc0b5b8fc90b17c24baa996ebbd1e5ced002dee94ec64fd2d` |
| `b3-2-isolated/disposable.mjs` | `be8f837e9c7a8401f63e4ea92d55769d09c3f8bad20b270e41093059d78780fe` |
| `b3-2-isolated/paths.mjs` | `92e3fd2ad9c2a91447428878dabc8be7c3da3fc42197b114df4270189e0a4efe` |
| `b3-2-isolated/test-b0.mjs` | `f5e67d98708d62c131f82342c43d1866f5daa2f08d6c1f2a9c66b02cd960dfdb` |
| `b3-2-isolated/proof-probe-source.mjs` | `40ce99919e0addda2e28dff46c93279ecddbafc1799e9621c71700b99779ce24` |
| `b3-2-isolated/ordinary-chain-source.mjs` | `de8ee21b49db956070631d3662d475c8dda90b4d91a623755a8822841f188806` |
| `b3-2-isolated/test-ordinary-chain.mjs` | `ccf2e4517f73ebcaa6dfeedccac985df3344154487e35d38a03c8683aadeaa5c` |
| `b3-2-isolated/test-ordinary-update-delete.mjs` | `232989f41e33453b837afd23be91575a9c553bad0a1fb47903b506ac1ef82dd0` |

## 实际差异与验收

- 新增 `scripts/test-b32-ordinary-update-delete-docker.mjs`、`scripts/b3-2-isolated/test-ordinary-update-delete.mjs` 及本报告。
- 修改 `scripts/b3-2-isolated/` 下的 `bootstrap-docker.mjs`、`ordinary-chain-source.mjs`、`test-ordinary-chain.mjs`，记录实例身份、提供固定追踪点并复用目录、V 和清理逻辑。第四批默认输入与断言保留。
- 修改 `package.json`、`.github/workflows/phase-0-validation.yml`、`scripts/test-b3-2-migration-isolation.mjs` 和 `docs/development/PROJECT_PROGRESS.md`。N5 job 在第四批之后独立运行 5A，生命周期命令自身仍只负责实例测试。共享清单只运行静态隔离门禁。Docker 排除目录及 test-* 模式、桌面脚本过滤和产物校验接线通过静态及夹具检查，本次未构建发布镜像或桌面安装包。

| 本机命令 | 结果 |
| --- | --- |
| `yarn check:b32-ordinary-update-delete-docker` | 通过，八场景双构建，201.16 秒 |
| `yarn check:b32-ordinary-chain-docker` | 通过，第四批 8 例及独立参照，88.62 秒 |
| `yarn test:b3-2-migration-isolation` | 通过，拒绝 18 个工作流变体、17 个文件系统变体和 13 个文本产物变体 |
| `yarn check:n5-disposable-docker` | 通过，1 接受、18 拒绝，95.09 秒 |
| `node --check`、`node node_modules/eslint/bin/eslint.js` | 六个改动脚本通过 |
| `node scripts/check-privacy.mjs` 定向检查、`git diff --check` | 通过，含新增文件。未配置本机昵称名单，仅查号码 |

启动时 Docker 引擎未运行且本机缺指定镜像，启动 Docker Desktop 并按固定摘要拉取后完成测试。首次 ESLint 调用因 PowerShell 把六条路径合成一个参数而未匹配文件，改用本地 CLI 逐参数传入后通过。无数据库场景失败或设计偏差。

仅验收 5A，未实施 5B–5E，未验证 A6 协议。DDL 冻结、正式迁移及生产接线均不在本次授权内。

## 推送后验收记录

提交 `5fd558d4` 的 [Actions #1605](https://github.com/is0612/yiling-space/actions/runs/49449546847) **整体失败**。[N5 一次性 PostgreSQL](https://github.com/is0612/yiling-space/actions/runs/49449546847/job/152219292502) 全部通过，包含第五批 5A。Windows 安装引擎、生产 Docker 镜像与隔离资产检查、全新 clone 安装均通过。[validate](https://github.com/is0612/yiling-space/actions/runs/49449546847/job/152219292504) 在全仓隐私门禁失败（353 处、45 个文件），后续共享 `test:all`、ESLint、Nuxt 生产构建等步骤跳过。

本次按 GPT 复核意见同步文档，未修改或重跑数据库测试，未处理历史隐私问题。本轮复核基准为 `b6ee95f2`，5A 已获 GPT 独立复核通过，无 P0/P1/P2 遗留问题。
