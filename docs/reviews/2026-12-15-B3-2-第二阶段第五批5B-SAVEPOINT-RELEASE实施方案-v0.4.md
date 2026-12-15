# B3-2 第二阶段第五批 5B · SAVEPOINT / RELEASE 实施方案 v0.4 定向修订稿

## 1. 基准与准入

仓库 `is0612/yiling-space`，分支 `main`，修订基准 `4bceaf75b4d8034115b28850e052af08e92481b0`。v0.3 第二轮独立复核提出 1 项 P2、4 项 P3，本轮修订对照见 §13。§11、§12 保留此前两轮的编号和处理记录。按仓库 P3 设计流程，v0.4 待 GPT 复核，尚未授权 5B 代码实施。以下均为设计、验收预期与估算，本轮 5B PG16.15 实测为 0 项。

| 固定输入 | LF Git Blob 或复核基准 |
| --- | --- |
| [R2 v0.18 SQL 统一整合稿](B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.18-R2-统一整合稿.md) | `2887c9a25b6abd5394c86e67155bc286b9dd3db5` |
| [v0.20 P0 设计合同](2026-12-14-B3-2-第二阶段P0设计合同-v0.20-修订候选.md) | `973999955df053b02ecc261135ed951fcd015fd7` |
| 精确 SQL 附录 v0.1、第一阶段隔离 Migration | `ba6348acb35fdaeebe8568f73dbd1dbf3d3a4f87`、`d01a9d56f101cee64fa66480e2f4eca4cac1fb45` |
| [第四批 ORDINARY 实测报告](2026-12-14-B3-2-第二阶段ORDINARY完整事务链隔离实测.md) | `0d72e765945bfce7c73dd062975720d21de64d16` |
| [5A 实测及 GPT 独立复核记录](2026-12-15-B3-2-第二阶段5A-ORDINARY-UPDATE-DELETE隔离实测.md) | `13c67d929a21f98605c34cc179b6624d15144593`，复核基准 `b6ee95f2`，5A 通过、无 P0/P1/P2 |
| [第五批总体独立审核](2026-12-15-B3-2-第二阶段第五批实施方案独立审核.md) | `190e80d6895683479ce56b5491b1fd93c5aa0812` |
| [5B 独立审核](2026-12-15-B3-2-第二阶段第五批5B-SAVEPOINT-RELEASE实施方案独立审核.md) | `fd5f74586a238dcd9e35d00c79a9bbe4117cc324`，P0/P1/P2/P3 为 0/4/6/3 |
| [v0.2](2026-12-15-B3-2-第二阶段第五批5B-SAVEPOINT-RELEASE实施方案-v0.2.md) | `28bed229a907f8dbe00bbace541a7bac5d941142` |
| [第二轮独立审核](2026-12-15-B3-2-第二阶段第五批5B-SAVEPOINT-RELEASE实施方案-v0.2第二轮独立审核.md) | `70a5ca4395eb1f4e36e87e10f01c31eb6264f5f8` |
| [v0.3](2026-12-15-B3-2-第二阶段第五批5B-SAVEPOINT-RELEASE实施方案-v0.3.md) | `c1ea4a2e04c8531c3cf1371ab6ae9b836dc4fe74` |
| [v0.3 第二轮独立复核](2026-12-15-B3-2-第二阶段第五批5B-SAVEPOINT-RELEASE实施方案-v0.3第二轮独立复核.md) | `9747e32cd72d9e7a256395f0034e91bd790e1ee7` |

实施时先核 LF Blob、场景受测定义与角色闭集。R2 §4.21.1–5 与 v0.20 §3、§9.4–9.5、§12.2–12.3 共同约束本稿。B2-A 比较 proof、consumption、finalization 的实际 tuple xmin。plan、seal 和目标行的 xmin 属于 5A 顶层事务的额外断言。5B 的分域样本既不能沿用此额外断言，也不能用顶层 xid8 或触发深度代替实际写入域判断。

## 2. 实例、源构建与共同序列

- 每个场景及每个构建版本独占一次性 PG16.15 容器、库和随机 schema。复用 N5 的置备、领取及清理链。验证 [N5 固定镜像摘要](../../scripts/b3-2-isolated/disposable.mjs)、`server_version=16.15`、匹配的数字版本号、UTF8/C、独占身份、完整容器 ID、镜像、启动时间、tmpfs、回环端口、集群 system_identifier、库 OID 和标记。禁止业务或生产 DB、网关、正式 SQL、Schema、Migration 和正式权限修改。仅按锁定源片段装配测试实例，目录参照使用独立实例。
- 正式同源组装配触发器、PK、UNIQUE、CHECK、立即 FK、不可变保护、registry 六行、gate 唯一行与真实延迟门，核对定义/引用/权限闭集。L 是置备登录，T 是表 owner，W 是固定写入口及门的 DEFINER，真实 O/M 独立认证。除 §5–§7 登记的探针差异，仅做现有同源对象的静态 schema/固定探针名映射。catalog 核对包括实际函数体、角色、触发器 OID/绑定、DEFERRABLE INITIALLY DEFERRED、关系与读写调用点。不以现有第四批测试构建的列授权便利项替代 R2 的闭集。
- 默认 ORDINARY 夹具用于 A/B/C/D/F1/F-extra。主表唯一 INSERT 目标取 `v1:uuid:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa`，payload 为 `{}`，三个 prepare 文本版本均为 `'1'`。V 核目标不存在、registry/gate 固定、其他业务表无行。记 `H` 为真实 O 的 head → plan prepare → seal，`X` 为 execute。每个箭头均为独立命令周期，必要时从 head 后取得首次未提交 proof 可见性。测试前完整 V 已提交基线记为 `V0`。
- 原 O/M 新顶层 BEGIN 后记录物理代次、backend PID、已分配顶层 xid8、事务时间及 READ COMMITTED。所有快照与命令周期遵守 §3、§4。除表中明确拒绝点，每个步骤都必须成功。若 R2 指定的首错、门顺序、快照或数量偏离，保存该例实际证据并判失败，不改守卫迁就结果。若 F1 的重复 prepare 意外成功，按 R2 单列反例，在协议许可内取快照、RELEASE、实际尝试 COMMIT 并核 V，仍判失败。
- `S` 为保存点前九表快照，`X1` 为成功 execute 后快照，`R` 为回退得到新 T 后快照。`L1` 表示 RELEASE 后快照。每个快照需比较全列完整行多重集。成功的单目标链增量为 proof、plan、seal、consumption、finalization 各一行，目标一行且 payload/版本/摘要、键、时间及绑定相符。无残留表示全九表等于 V0。初始 gate/最终 gate 单列校验，不纳入九表 reader。
- V 为先行建立的独立只读物理连接。被测 BEGIN 前在 READ COMMITTED READ ONLY 事务读 V0 并结束。只有写连接顶层终止且关闭证据得到接纳，才在原 V 会话开新的 READ COMMITTED READ ONLY 事务读终态。V 不参与保存点中间态。已提交夹具准备链用独立写事务，照同一协议确认 COMMIT，再由 V 核已提交行，最后开始被测事务。

## 3. 最小协议观察器（P1-2）

### 3.1 驱动源与实际挂接点

v0.2 已读取 `node_modules` 对应 `yarn.lock` 的 JS 实现，`pg 8.23.1` 与 `pg-protocol 1.16.1` 的包 gitHead 均为 `0980cefebe0ae461da8883703be049fe13ca96cf`。本地 Node v24.21.0 的静态核对不能证明 §3.3 指定环境的运行行为。实施须使用 frozen lockfile、核实际模块解析路径和文件 SHA-256，归档实际 Node 版本/平台。私有成员签名、消费顺序或 socket 身份偏离即停止该环境的协议取证。5B 采用逐命令观察器，完整 5C 适配器与 A01–A13、迁移 Runner 或 L 观察槽另行实施。

| 运行文件 | 核对的源码行为 | SHA-256 |
| --- | --- | --- |
| `pg/lib/client.js` | L84–105 初始化 `_activeQuery`、`_queryQueue`、`_sentQueryQueue` 和 pipeline。L616–645 非流水线 shift/submit，L668–784 入口、客户端读超时、真实 push。L373–396 RFQ 更新 `_txStatus` 后清理/推进队列，L426–444 ErrorResponse 可先清 active 并结束回调 | `ad6aa93c26b0bf26db1f2ebe74216212790a04c41af5585c63760f9fa8322a32` |
| `pg/lib/query.js` | L152–231 submit 选择 simple Query 或无名扩展 Parse/Bind/Describe/Execute/Sync。扩展模式 cork/uncork，禁分页、命名缓存和 COPY | `ecf885185f0ad8b82c680a184d65bc08462fd2adee047218268c35dade9f8913` |
| `pg/lib/connection.js` | L31–36、L137–145 `message` 监听开启已解析通用事件，随后分派 `errorMessage` 等专用事件。L171–207 `_send` 检查 writable 后调用 `stream.write`，L216–226 正常关闭可写 Terminate | `f93e914bf408657f2301393489da561a5a464e9c30f4f51b681b18a21a5f1c84` |
| `pg/lib/result.js` | L50–75、L90–102 行解码与每列 OID/format 解析函数选择 | `6d7193da53f8557600a065e4356626026e8c5baf12c477dc19e439d8f204225c` |
| `pg-protocol/dist/index.js` | L10–14 将同一 socket 的 data 交给 Parser | `e7a99ac02633393d8c3ef16cd6385b8246100d28c838b02420844068429a46c9` |
| `pg-protocol/dist/parser.js` | L26–56 按完整 frame 依序回调，L122–146 分派 DataRow、CommandComplete、ReadyForQuery、ErrorResponse、NoticeResponse，L172–179 取得 RFQ status 与完整命令标签，L228–237 保留 SQL NULL | `6f841aabda7240df44e1b08bbe8e202502ead969576c1ecc17311af48f57f2ef` |
| `pg-protocol/dist/serializer.js` | Query、扩展消息、Sync 与 Terminate 的实际序列化 | `0c81a499cd210334e14bc65ee514b2ecf842588e27533f5e9a461f914d0b9623` |

1. 每个 O/M 使用专属 JS `Client`、已登记回环 `net.Socket`，关闭 SSL、pipeline、binary、驱动 `query_timeout`，无池化和重连。connect 前安装真实 socket 的 error/EOF/close 与低层事件监听，核登录完成的初始 I。认证期间只保留就绪和连接状态，认证帧不进入采集。仅注册固定单命令模板和参数类型，绑定值不进入日志。每次 query 调用前登记连接代次、操作号/周期号、模板摘要、PID 和原父域上下文，检查上一周期已收尾、两队列为空、无 active 或观测器在途。事务控制与 reader 使用单语句 simple `Q`。需要绑定值的固定入口用无名扩展 `P/B/D/E/S`，一个 Sync 对一个 RFQ。禁止多语句、流水线、分页 Flush、并发未完成命令及后台探活。
2. 在实例自身 `_queryQueue.push` 拦截并实际计数，要求唯一入队且对象属于当前周期。在 `_pulseQueryQueue`/submit 处核同对象、ready 状态、`_sentQueryQueue` 为空及唯一在途。补一层原 socket 实例 `write` 包装，委托前逐帧核类型、长度、固定模板身份、是否到期及周期许可。只保留是否实际调用原 write、写入帧数及回调/断线状态。simple 一个帧、扩展五个帧均算一个逻辑发送，另计物理帧数。Node write 返回 false 只表示背压，调用一旦进入真实传输就可能已发送。服务端同周期响应才能确认服务端接收，部分写、写异常、换 socket 或执行路由失去观察视为可能已发。计数取真实调用点、真实 push 与写点三处，不能从 Promise 反推。
3. 在 `connection.on('message')` 入口同步登记 Parser 已接收的新帧，保留只读的固定字段。启动 RFQ、异步消息或旧代事件均不可授予派发。观察器要求每条命令恰一条合法终端（完整 CommandComplete 标签或 ErrorResponse 的白名单 SQLSTATE/固定标签），之后恰一条同周期新 RFQ，校验预期 I/T/E。保留周期内序号、模板摘要、消息名与长度、固定标签、状态及事件序列。用原 socket data 分发返回后的调度边界核驱动 getter、active 和两队列，与 Parser 收到的状态一致后才结束周期。观察监听器中不发 SQL。回调/Promise 只用来交接结果行并处理异常，getter 只用于事后交叉核对。
4. 先在实施阶段用独立受控向量核真实 hook 链路，覆盖正常终止、发送后错误先于 RFQ、错序/重复/截断、反压及迟到帧。可用离线 Parser 固定帧向量验证分类器，数据库场景仍需真实连接与 Parser 证据。若私有 hook 无法看见真实 push、实际 write、所属 socket、Parser 周期或驱动尾状态，记录对应文件/路径、出入计数、缺失事件和障碍，标缺证并停止该路径。证据不得由 Promise 兑现或旧 getter 轮询补齐。协议帧与状态约定见 [PG16 协议流程](https://www.postgresql.org/docs/16/protocol-flow.html) 和 [PG16 消息格式](https://www.postgresql.org/docs/16/protocol-message-formats.html)。

### 3.2 状态、期限与后续许可

按派发前的事务状态、命令及其结果联合分类，不能把所有 SET 统一归为 T。每条命令独立关联同一连接代次、本命令周期的唯一终端和随后唯一的新 ReadyForQuery（RFQ）。启动 I 和前一周期 RFQ 均不可复用。按 §3.1 核驱动尾状态、队列空且无在途后才接纳，§3.3 准入沿用下表。

| 周期结果 | 接纳条件与下一步 |
| --- | --- |
| 事务外 SET 成功 | SET 标签 + 新 I。仅此周期完成后可派发读回。 |
| 事务外 SELECT 成功 | SELECT 标签含正确行数 + 新 I。BEGIN 前的身份查询与设置读回各有自己的周期。 |
| BEGIN 成功 | BEGIN 标签 + 新 T，确认进入显式事务。 |
| SAVEPOINT 成功 | SAVEPOINT 标签 + 新 T。 |
| RELEASE 成功 | RELEASE 标签 + 新 T，继续父域。 |
| ROLLBACK TO 成功 | ROLLBACK 标签 + 新 T。须按命令区分顶层 ROLLBACK，恢复前禁止读取。 |
| 事务内普通 SQL 成功 | 对应完整标签 + 新 T，包括常规入口、SET、预分配 xid8 的 SELECT、身份查询和每次 reader。 |
| 事务内 SET CONSTRAINTS 成功 | SET CONSTRAINTS 标签 + 新 T，按对应场景核门事件。 |
| 事务内语句错误（顶层结束命令另列） | ErrorResponse + 新 E。禁止普通 SQL，只有下列指定恢复或收尾路径可用。 |
| BEGIN 前准入失败，确认未打开事务 | 身份、读回值或登记不符但已接纳完整成功终端与新 I，或完整 ErrorResponse + 同周期新 I。立即停例，零 BEGIN、零 ROLLBACK、零追加 SQL、零 V 后验。仅当无在途、队列空、控制可信且有时限余量时正常 end，核下述关闭三证。关闭超时或缺证强断并按归属销毁。 |
| BEGIN 前准入失败，无法确认空闲或控制失效 | 禁止尝试 ROLLBACK 或探测 SQL，关闭发送闸并强断原 socket，按归属销毁。可能已发送且未确认时严格执行下列 result_unknown 行，不走正常 end。 |
| 保存点内命令首错 | 正确 ErrorResponse 并接纳同周期新 E 才允许一次指定 `ROLLBACK TO SAVEPOINT`。该回滚取得 `ROLLBACK` 标签和新 T 才能 reader/RELEASE/继续。成功 execute 后从 T 回退也要求新 T。等待 E/T 或 aborted 时读取次数为零。 |
| 未派发 COMMIT，允许顶层主动回滚 | E/D 等固定收尾在已接纳 T 或 E、队列空且控制可用的前提下，允许一次 `ROLLBACK`，要求标签 ROLLBACK 与新 I。若 COMMIT 已证明确未交传输，仍需原周期合法新 T/E 和剩余时限才允许同一路径。失败、超时或控制不明即强断。 |
| COMMIT 成功 | 同原物理代次的唯一完整 COMMIT 标签、无错误和新 I。关闭三证获准后才开 V 后验。 |
| COMMIT 明确拒绝 | 同原周期 ErrorResponse、无成功/冲突标签且新 I。保留服务器首错。顶层主动 ROLLBACK 为零。关闭三证获准后才开 V 后验。 |
| COMMIT 返回 ROLLBACK 标签 | 唯一 ROLLBACK 标签、新 I、无 ErrorResponse。分类 `commit_returned_rollback`，该 5B 业务样本失败。追加事务 SQL、重连及 V 后验均为零。 |
| 可能已发送且未确认 | 任一缺帧、未接纳的新 RFQ、COMMIT 尾部 T/E、关联或 getter 冲突、重复、超时、断线，分类 `result_unknown`。发送闸立即不可逆关闭，真实传输强断。追加 query/push/send 全为 0/0/0，零重试、重连、取消命令、正常 end、V 后验和 L 观察。事务终态按未知记录，直接按归属销毁，忽略迟到事件。 |

以单调时钟按 R2 §4.21.4 和 v0.20 §12.2–12.3 记首故障 W0。沿用 v0.20 §12.3 的启动 I 5 秒、单周期 25 秒、服务端 statement_timeout 20 秒、单实例写端工作总计 300 秒（含置备与身份发现）。由独立计时控制，首错后的接收与准许回滚共用原命令截止、工作截止、W0+5 秒的最早者，等于截止即到期。恢复派发及实际 write 前重验余量，截止后无派发。保留接收时间、队列计数和关闭/退场证据。正常终止后关闭独立按 4 秒正常 end、1 秒强断退场预算，须齐备主动 end、同 socket 无错误完整 close、end 完成三证，缺证时取消后验资格。关闭失败保留已确认的提交或拒绝事实。未知状态只做归属清理，禁止以 cleanup SQL 恢复读写资格。终态确认后的授权撤销用原置备角色独立做，V 自身也按逐命令通道单独留证。

### 3.3 运行时与会话准入（第二轮 P2-1、P2-2）

基准 [N5 job](../../.github/workflows/phase-0-validation.yml#L55-L64) 使用 ubuntu-latest、setup-node@v4 和浮动数值 22。[Actions #1605 的 N5 日志](https://github.com/is0612/yiling-space/actions/runs/49449546847/job/152219292502) 记录 x64 缓存与 v22.23.5。由此选定唯一目标 `process.version === 'v22.23.5'`、`process.platform === 'linux'`、`process.arch === 'x64'`。历史日志仅说明该次环境。当前 workflow 尚未固定，§10 的同步改动和下列复验均待授权。

1. 在运行矩阵的同一个 N5 job、同一 Node 可执行文件及锁定依赖下，先核三元组、execPath、二进制摘要、模块路径及 §3.1 源摘要，再逐点复查私有成员及调用顺序。每个实例进程在置备前重验，与向量报告一同写 manifest。版本、平台、架构或文件证据缺失、漂移均停止批次，拒收全部协议证据。本地复验亦须使用一致环境。
2. 用受控回环对端驱动真实 Client、Socket 和 Parser，分别验证 Q 与扩展五帧、分片与合包、write=false 后 drain、错误先于 RFQ、错序/重复/截断、断线、超时及迟到帧。按周期对照 query/push/write、Parser 顺序、getter 和派发闸。刻意延迟 E 和恢复 T，分别证明 E 前零 ROLLBACK TO、T 前零 reader，再验证明确 COMMIT 拒绝和未知结果的 §3.2 零追加规则。保存输入向量编号、预期与实际轨迹、首偏差。任一不可观测或失败即禁止进入数据库矩阵。离线分类器结果不可单独准入。
3. 每个真实 O/M 新物理会话（含两版、前置、授权复拒及换连接）按 §3.2 接纳启动 I 后，另以独立身份 SELECT（SELECT 1 + 新 I）核 session_user、current_user、backend PID 和代次。业务 BEGIN 前以两个独立 Q 周期依次执行 `SET client_min_messages = notice`、`SELECT pg_catalog.current_setting('client_min_messages')`。分别要求 SET + 新 I、SELECT 1 + 新 I，返回恰一行一列文本 `notice`。每个实例 manifest 逐连接保存实际角色、PID、代次、设置目标、实读值、身份、设置与读回三个周期号、终端标签、RFQ 与 §3.1 轨迹引用。禁止用默认值、启动参数或上一连接结果替代。身份、设置、读取、值或记录任一异常立即停实例，按 §3.2 的 BEGIN 前准入失败分支关闭或强断，零 ROLLBACK，不接纳事件计数。后续禁止改写或重置该设置。

## 4. A6 九表 reader 与无损比较（P1-4）

逻辑 `public` 指正式同源装配的目标 schema。随机业务 schema 同步替换返回类型与 FROM。各实例独立生成 T-owned `<reader_schema_random>`。F2 另生成 T-owned `<mirror_schema_random>`，两者名称与 OID 必须各异。R2 的 `b32_a5_probe` 仅为示意占位。manifest 登记两者实际随机名称、OID、owner、ACL 和逐对象映射。每行函数体为 `SELECT p.* FROM <返回的复合类型同名关系> AS p ORDER BY <键>`。无参、无动态 SQL、全列、无键过滤、无 LIMIT。

| 同源实例签名 | 同源返回类型 | 两版固定 ORDER BY | F2 独立实例签名 | F2 返回 SETOF 与 FROM 共用的关系 |
| --- | --- | --- | --- | --- |
| `<reader_schema_random>.read_egress_management_operations()` | `SETOF public.egress_management_operations` | `p."id"` | `<reader_schema_random>.read_egress_management_operations()` | `<mirror_schema_random>.egress_management_operations` |
| `<reader_schema_random>.read_egress_private_transaction_proofs()` | `SETOF public.egress_private_transaction_proofs` | `p."id"` | `<reader_schema_random>.read_egress_private_transaction_proofs()` | `<mirror_schema_random>.egress_private_transaction_proofs` |
| `<reader_schema_random>.read_egress_private_write_set_items()` | `SETOF public.egress_private_write_set_items` | `p."proofId", p."ordinal"` | `<reader_schema_random>.read_egress_private_write_set_items()` | `<mirror_schema_random>.egress_private_write_set_items` |
| `<reader_schema_random>.read_egress_private_write_set_seals()` | `SETOF public.egress_private_write_set_seals` | `p."proofId"` | `<reader_schema_random>.read_egress_private_write_set_seals()` | `<mirror_schema_random>.egress_private_write_set_seals` |
| `<reader_schema_random>.read_egress_private_write_consumptions()` | `SETOF public.egress_private_write_consumptions` | `p."proofId", p."ordinal"` | `<reader_schema_random>.read_egress_private_write_consumptions()` | `<mirror_schema_random>.egress_private_write_consumptions` |
| `<reader_schema_random>.read_egress_private_write_finalizations()` | `SETOF public.egress_private_write_finalizations` | `p."proofId", p."ordinal"` | `<reader_schema_random>.read_egress_private_write_finalizations()` | `<mirror_schema_random>.egress_private_write_finalizations` |
| `<reader_schema_random>.read_b32_synthetic_protected_rows()` | `SETOF public.b32_synthetic_protected_rows` | `p."id"` | `<reader_schema_random>.read_b32_synthetic_protected_rows()` | `<mirror_schema_random>.b32_synthetic_protected_rows` |
| `<reader_schema_random>.read_b32_synthetic_protected_rows_alt()` | `SETOF public.b32_synthetic_protected_rows_alt` | `p."id"` | `<reader_schema_random>.read_b32_synthetic_protected_rows_alt()` | `<mirror_schema_random>.b32_synthetic_protected_rows_alt` |
| `<reader_schema_random>.read_b3_2_version_registry()` | `SETOF public.b3_2_version_registry` | `p."kind", p."version"` | `<reader_schema_random>.read_b3_2_version_registry()` | `<mirror_schema_random>.b3_2_version_registry` |

- 九个正式同源 reader 及九个镜像 reader 各自固定为 T-owned、`LANGUAGE sql VOLATILE PARALLEL UNSAFE SECURITY DEFINER SET search_path = pg_catalog, pg_temp`。镜像返回表中对应的 `SETOF <mirror_schema_random>.<同名表>`，FROM 同一镜像表。L 先核正式目录并建立 T-owned reader schema，T 创建函数。同一部署事务逐签名撤 PUBLIC 和 T 自身普通 EXECUTE。O 场景只给真实 `b3_2_stage2_ordinary_fixture` 该 schema 的 USAGE 与九个签名的 EXECUTE，5B-M 改为真实 `b3_2_stage2_fixture`。授权 grantor 固定 T、无 GRANT OPTION。镜像同样只给真实 O，其构造器 ACL 单列。O/M 均无直接扩展的表读写权。
- 授权前通过保留 USAGE 的目标登录逐签名验证 `SQLSTATE/42501`，目录确认反向登录及 P 无 EXECUTE、owner 普通 EXECUTE 已撤。允许的真实登录在原事务调用时，结合 T-owned DEFINER、直接表读被拒、函数读取成功核权限路径。读毕由同一 grantor 先撤 EXECUTE，保留 USAGE 用新清理会话逐签名复拒 `SQLSTATE/42501`，再撤 USAGE，确认 ACL 无残留并 DROP reader schema/对象。F2 reader 与构造器按独立映射清单撤销和清理。未知结果按 §3.2 直接销毁，清理复拒记不适用及原因，零重连。
- 逐个记录函数、schema、目标关系、row type OID 及完整函数目录。要求 `prorettype = pg_class.reltype`、`proretset = true`、空参数、属性及 ACL 精确相等，源解析的 FROM OID 等于实际业务入口/镜像构造器使用的目标 OID。检查 `pg_attribute` 的 attnum、列名、类型 OID/format_type、NOT NULL、typmod、collation 和键序。proof 保留 13 列、plan 保留 16 列。只按列序解码，拒绝未知 OID/格式、漂移或列数不符。system xmin 由实际 helper 的分支、同域事件和独立夹具证明，九表复合类型只承载全部用户列。跨域结论锚定步骤 6 读取实际 tuple xmin 的条件，两个连接的顶层 XID 不充当 tuple xmin。
- 每次九表读取前后在同物理 O/M 连接以独立固定语句核外层 `session_user=current_user`、backend PID、`pg_current_xact_id_if_assigned()`、事务开始时间和隔离级别，逐 reader 关联独立命令周期及新 T。首次正式 head 后从该连接读到未提交 proof，V0 中没有它。任何保存点中间态的第二条物理连接、过期 T 或 E 都使该快照无效。独立 V 可沿用 L 事务内切 T 的受限验证路径，使用 READ COMMITTED READ ONLY 与同一投影、无损接收器和快照限制。
- 固定服务器和客户端 UTF8、UTC、ISO/YMD 及 `bytea_output=hex`，验证设置与格式。接纳 Parser `RowDescription.fields` 的类型/顺序及 text format。锁定 Parser 的 `DataRow` 将字段长度 −1 保留为 JS null，非 NULL 返回 UTF8 文本。使用本次查询的 text OID identity 解码与 `rowMode:'array'`，接收器比对驱动输出与 Parser 原始字段。SQL NULL 保留单独 null tag，JSONB `null` 保留非空字段与其文本。禁默认类型解析及以 JS `Number`、`Date`、`JSON.parse` 比较业务值。
- bigint 和 xid8 用十进制原串及 BigInt，分别核 int8 有符号和 xid8 无符号范围。时间仅按 §4.1 规范化为 UTC 微秒 ASCII。整数微秒只允许作精确中间表示，禁止作为快照字段或摘要输入。bytea 核 `\x` 后偶数 hex，逐 Buffer 字节比。UUID、布尔、整数、枚举、文本按冻结类型严格比较。JSONB 保留原始文本用于同一构建的恢复全等，同时用精确十进制词法和任意精度系数/指数实现语义比较，按键集合递归比较对象，保留嵌套、数组次序、值类型和 SQL NULL 区别。语义比较以 PG jsonb 等值黄金向量交叉验证，至少含超出 2^53 整数、带微小尾差的小数、等值不同数字表示、对象键序、数组换序及 JSON null。
- 每字段按 `(type_tag, null_tag, length, bytes)` 定界，行再加长度帧，完整行按规范字节计数形成多重集。双向比较行内容及重数，计划的精确增量/恢复必须覆盖所有行。摘要仅供存档。独立编码器向量覆盖错键、额外/缺失/重复行、SQL NULL/JSON null、最后一位整数/微秒/bytea 差和列序/OID 不符。为小夹具设置每表最多 64 行、每快照最多 1 MiB 的初始硬上限，接收过程逐行/字节计数，超限失败，禁截断或对账时按键过滤。

### 4.1 快照字节格式 v1（第二轮 P3-1）

manifest 固定编码版本与下表。按目录确认实际类型及 typmod 后映射，禁止用实例 OID 充当标签。标签为十六进制单字节。

| type_tag | 类型 | 非空字段的 bytes |
| --- | --- | --- |
| 01 / 02 / 03 | int4 / int8 / xid8 | 规范十进制 ASCII，无正号、无多余前导零，零为 0 |
| 04 | bool | 单字节 00 或 01，分别对应假、真 |
| 05 | uuid | 标准小写带连字符 ASCII |
| 06 / 07 / 08 | text / bpchar(64) / ManagementState | 原 UTF8，保留空格和枚举大小写 |
| 09 | timestamptz | UTC ASCII，固定 YYYY-MM-DDTHH:mm:ss.ffffffZ，拒绝非有限值 |
| 0A | bytea | 解 hex 后的原始字节 |
| 0B | jsonb | PG 文本原始 UTF8，语义等值另按 §4 比较 |

字段 = `type_tag:u8 || null_tag:u8 || byte_length:u32 || bytes`。SQL NULL 用 00、长度 0、无载荷，非 NULL 用 01，空串长度 0，JSON null 长度 4。所有 u32 均无符号大端，长度按字节且不含长度前缀。行 = `body_length:u32 || body`，body 为 attnum 升序字段帧串。表 = `row_count:u32 || 行帧串`，按完整行帧无符号字节字典序排列并保留重复项。快照按上表九个 reader 的固定顺序串接九个表帧，空表仍有计数。校验列数、长度边界、规范值和总消耗，拒绝越界、未知标签、截断及尾随字节。编码向量另核空值、跨字节长度、大小端反例与重复行重数。

**09 时间编码向量与转换规则**

仅接受 ISO/YMD、UTC 的 PG 文本 `YYYY-MM-DD HH:mm:ss[.f]+00`，其中可选小数点后为 1–6 位十进制数字。先校验完整输入、四位公元年份（0001–9999）、合法公历日期和 00–23 时、00–59 分秒。将日期与时间间唯一的 ASCII 空格改为 `T`，无小数时补小数点及六个零，否则小数右补零至六位，末尾 `+00` 改为 `Z`。禁止截断、舍入或换算其他偏移。最终 bytes 恰为 27 字节 ASCII，按下列向量逐字节比较。

| PG 输入 | 预期 |
| --- | --- |
| `2026-12-15 01:02:03+00` | `2026-12-15T01:02:03.000000Z` |
| `2026-12-15 01:02:03.4+00` | `2026-12-15T01:02:03.400000Z` |
| 在首例秒后插入小数点、五个零和末位 1 | 首例输出的小数末位由 0 改为 1，与整秒差一微秒 |
| 将首例后缀分别换为 `+08`、`-01`、`+00:00`、`Z` 或在偏移前加七位小数 | 逐个拒绝，不生成字段帧 |
| `infinity`、`-infinity`、首例附加 ` BC`、年份改为三位或五位、日期改为 2 月 30 日 | 逐个拒绝，不生成字段帧 |

## 5. E 主副表边界与独立正控（P1-3）

### 5.1 固定构造和正控

| 组别 | 映射表 | ordinal 1 | ordinal 2 |
| --- | --- | --- | --- |
| E-main | `synthetic_protected_rows` | `v1:uuid:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa`，UPDATE 已存在普通行 | `v1:uuid:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb`，UPDATE 边界行 |
| E-alt | `synthetic_protected_rows_alt` | 同一普通 rowId，UPDATE | 同一边界 rowId，UPDATE |

1. E 的两条声明均在同一表。R2 §4.2 head（L645–661）按主表 0、副表 1 再按去前缀后的 PostgreSQL uuid 排序，`aaaa… < bbbb…`。被测 head 故意反序传声明并按已写入 proof 的 `fixtureTargets` 验证规范化顺序。父域 prepare 严格按普通、边界提交两个 ordinal，核动作/键/新载荷、声明和 planCount=2 的 seal。
2. E 夹具专用构建在真实目标表定义及数据约束已完成、业务 BEFORE/AFTER ROW 守卫尚未绑定的位置，由 T 插入唯一边界行 `bbbb…`，payload `{"e":"edge-before"}`，version `9223372036854775806::int8`。在同一置备事务装齐正式守卫和 ACL 后提交，核绑定前后目录、数据差与 T 写入者。边界种子仅发生在离线构建层。运行期无 T 直接 DML。
3. 前置与终态按实例分开，主、副表各自从第 2 步独立构建，原样版与事件版不共享数据。
   - E-positive-main / E-positive-alt 的 V0 只有对应表的 max−1 边界行，无普通行、无前置证据。唯一被测动作是 O 在完整保护下以单目标 ordinal 1 对 `bbbb…` 走正式 head/prepare/seal/execute/COMMIT，更新为 `{"e":"edge-max"}`、version `9223372036854775807`。事件版 COMMIT 预期 1/1。确认关闭后 V 核 max 行及 proof/plan/seal/consumption/finalization 各一行增量。正控至此结束。
   - E-main / E-alt 先核相同的离线种子，再各自在本实例重复上述边界 UPDATE 作为第一笔前置提交，另以独立 O 事务正式 INSERT `aaaa…`，payload `{"e":"ordinary-before"}`、version 1。两笔各核 COMMIT + 新 I、关闭及 V 已提交值。仅这两组的被测 V0 包含两条业务行和两套前置证据，逐 proof 登记，继续第 4–5 步。
4. 新的被测事务在父域对普通行计划 `{"e":"ordinary-after"}`、对 max 行计划 `{"e":"edge-after"}`，用真实 O 生成 H，原连接核两条 plan 和 seal 后存 S。此时无本轮的消费或最终证据，S 保留 V0 的前置提交证据。随后 `SAVEPOINT a6_execute`，用一次真实 execute 试两条计划。
5. 事件版在这一个 execute 周期必须按序捕获 ordinal 1 BEFORE → 消费一行 → AFTER → 最终证据一行 → `execute_row_count(one) = 1` → `execute_counted = 1`。ordinal 2 的 UPDATE 因正式 `version < max` 条件更新零行，真实 BEFORE/AFTER 均零，诊断 `execute_row_count(zero) = 0`（影响行数），`execute_counted = 0`（事件次数），随后 `PZ003/consumption_mismatch`。从本次被测 BEGIN 至顶层回滚，deferred gate 全程 0/0，前置提交独立计数。失败语句之后不派发 reader。接纳新 E 后 `ROLLBACK TO`，接纳新 T 再读 R，必须全九表等于 S，包含父域新 H 和两笔前置证据，ordinal 1 变化均已撤销。顶层主动 ROLLBACK + 新 I。V 等已提交 V0，父域 H 亦无残留。夹具 INSERT 层和事件层各自有差异清单，见 §9。

## 6. 5B-M 空 plan 的真实提交拒绝（P1-1）

完整正式同源构建包含 operations INSERT 正式守卫、foundation 窄转换守卫、proof BEFORE、真实延迟门、精确的 T/W ownership、M EXECUTE 和正式列权限，目录独立核查。正式 seed 是 T-owned，正式 head 和 commit_probe 是 W-owned。以同一真实 M 角色建立独立物理连接并验证 session_user。不得复用 F2 gate-only 构造器。

1. 前置新物理连接 M-seed 完成 §3.3，核真实 M 登录、PID 后 BEGIN，调用 `b3_2_operation_fixture_seed() RETURNS uuid`，走正式 INSERT 守卫，实际 COMMIT，取得 COMMIT + 新 I 并核关闭。用 V 的只读事务保存 V0，READY_FOR_COMMIT、`commitProofId IS NULL`、initiatorLoginRole 为 M，保留 operation 全列。种子事务预期零 proof 和零门事件。
2. M-seed 已关闭且 V0 已确认后，以相同 M 凭据新建 M-test 物理连接，禁止复用 Client 或 socket。重做 §3.3，重验 `session_user=current_user=b3_2_stage2_fixture`、新 backend PID、连接代次与 socket 身份，分别归档两组记录。M-test 独立 BEGIN 并登记本次顶层 xid8，调用 `b3_2_managec_proof_head_fixture(uuid) RETURNS uuid`，按返回的 proofId 与原连接 reader 核 phase=MANAGEMENT_C、固定绑定、fixtureTargets 为 SQL NULL，V0 无此 proof。随后调用 `b3_2_operation_fixture_commit_probe(uuid) RETURNS void`。函数内部用 `UPDATE … RETURNING … INTO`、ROW_COUNT 和返回列比较验证一行，客户端只能接收 VOID 调用结果。使用正式固定 `b32_a3_commit_update_verified` NOTICE 和同连接 reader 证明合法窄转换，operation 仅由 READY/NULL 变为 COMMITTED/该 proofId，全列其他不变。头和转换后各取一次九表快照，plan、seal、consumption、finalization 零增量。
3. 发真实 COMMIT。门步骤 1 和步骤 2（M 来源绑定）完成，步骤 3 因 `COUNT(plan)=0` 首错 `PZ004/empty_plan`，门进入 1、完成 0，步骤 4/5/6/7 及 seal 读取均为零。接纳 ErrorResponse 和同周期新 I，顶层主动 ROLLBACK 为零。
4. 写连接按协议关闭后，V 在新只读事务核 operation 全列等于种子 V0，状态恢复 READY_FOR_COMMIT、commitProofId 为 NULL、initiatorLoginRole 为 M。五张证据表无新增，synthetic、registry 和 gate 与基线全等。第四批 ORDINARY N1 的空 plan 与 5B-M 的 phase、登录和 operation 恢复证据分别归档。5D 的 MANAGEMENT_C 非空 plan 步骤 4 防御分支有独立授权边界。

## 7. F2 独立镜像与 16 列追加（P2-3）

按 R2 §4.20.5、§4.20.6.1、§4.21.3 F2 建独占 gate-only 镜像。L 创建 §4 两个随机 schema。T 在 `<mirror_schema_random>` 复制九表及其复合类型、registry 六行，保留列序、类型、collation、NULL、CHECK、键、索引与立即 RI。另复制第一批 `egress_fixed_gate` 精确关系形状、约束及唯一 `id=1` 行，V 单列核前后全值。逐调用点映射表、类型、regclass、helper 和门的 OID，禁止回读正式表。唯一业务触发器为镜像 proof 上 W 的真实延迟门，不绑定正式 proof BEFORE、plan INSERT 等守卫。九个 reader 只建在 `<reader_schema_random>`，各自返回 `SETOF <mirror_schema_random>.<table>`，静态 FROM 同一镜像表。按 §4 核两个命名空间及返回类型、关系 OID。

### 7.1 镜像函数与拒绝条件（第二轮 P2-4、P3-2）

下列三个签名均限定在 `<mirror_schema_random>`，逐一冻结为 T-owned、`LANGUAGE plpgsql SECURITY DEFINER VOLATILE PARALLEL UNSAFE CALLED ON NULL INPUT SET search_path = pg_catalog, pg_temp`。仅静态全限定引用，无默认参数、动态 SQL 或额外入口。

| 签名与返回 | 普通 EXECUTE | 固定职责 |
| --- | --- | --- |
| `build_ordinary_gate_fixture() RETURNS pg_catalog.uuid` | O | 从空基线构造唯一完整链，返回实际新 proofId |
| `append_extra_plan() RETURNS pg_catalog.void` | O | 对已核对的唯一链只追加 ordinal 2 |
| `b3_2_ordinary_scope_helper(p_proof_id pg_catalog.uuid) RETURNS TABLE(plan_ordinal pg_catalog.int8, proof_xmin pg_catalog.xid, consumption_xmin pg_catalog.xid, finalization_xmin pg_catalog.xid)` | W | 原样保留 R2 §3.1 的锁定与读取分支，仅映射镜像依赖 |

- 两个构造器先核 current_user=T，否则 `PZ001/identity_context`，再核 session_user=O，否则 `PZ001/session_not_allowed`，要求触发深度 0，否则 `PZ001/identity_context`。在同一 O 父事务内自行取得 backend PID、顶层 xid8、transaction_timestamp，与 §2 原连接记录逐项交叉验证。禁止传入身份、键或事务值。下述数据前提不符均在写前报 `PZ002/plan_state`，零新增行和门事件，写后断言失败则整条语句失败，按 §3.2 收尾。
- build 首个数据检查按 R2 检查当前 PID/xid 已有 proof 即拒，保留唯一键。要求镜像业务与证据表空、固定 registry/gate 正确。按 R2 的 13 列公式写唯一 ORDINARY 头，sessionRole=O、writerRole=W、operationId 为 SQL NULL，实际写入者为 T。按 §2 默认单 INSERT 在同一域写 ordinal 1、单条 seal、目标、consumption 与 finalization，每次恰一行，核唯一新头及无 ordinal 2。第一次 SET 须由实际门验证成功。
- append 只在 §8 F2 的回退、RELEASE 及 R=S 后调用。按当前 PID/xid 要求恰一头且无旁头，核时间、角色、phase、空 operationId、版本与唯一声明。要求只有一条完整 ordinal 1，主表、INSERT、第一键、载荷及摘要全符，seal 数量字段为 1，目标与两份执行证据逐列匹配，无第二键或 ordinal 2。缺失、冗余、错绑定、错误表义和重复追加均拒绝。
- helper 依 R2 先核 current_user=T、session_user=O，错误分别同上。NULL 入参须深度 0，锁镜像 `egress_fixed_gate WHERE id=1 FOR UPDATE`，缺行报 `PZ002/plan_state`，成功返回空集。非 NULL 须深度 1，两种深度错误均报 `PZ001/identity_context`。按 proofId、当前 PID/顶层 xid、ORDINARY、空 operationId、sessionRole=真实登录、writerRole=W 过滤，proof 内连 plan，按 proofId/ordinal 左连 consumption、finalization，按 ordinal 升序返回全部行及三份真实 xmin，保留缺项 NULL。无结果报 `PZ001/proof_mismatch`。不向 helper 加入构造器的单 ordinal 限制，F2 步骤 5 拒绝应先于该读取。

### 7.2 追加行与权限

按下表显式列 INSERT。原目标为默认主表 INSERT，第二键固定 `v1:uuid:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb`，摘要按 R2 投影 v1，以相同 newPayload 和第二键重算，不能复制原 newDigest。

| 序号 | 精确列 | 构造规则 |
| --- | --- | --- |
| 1 | proofId | 当前唯一头、同原 plan |
| 2 | ordinal | 2 |
| 3 | tableId | 同原 plan（主表） |
| 4 | action | 同原 plan（INSERT） |
| 5 | rowId | 固定第二键 |
| 6 | operationId | SQL NULL |
| 7 | oldRowExisted | false |
| 8 | beforeImageVersion | 原值 1 |
| 9 | oldKey | SQL NULL |
| 10 | oldDigest | SQL NULL |
| 11 | newKey | 固定第二键 |
| 12 | newDigest | SHA-256(UTF8(jsonb::text({tableId, rowId: 第二键, payload: 原 newPayload}))) |
| 13 | projectionVersion | 原值 1 |
| 14 | digestVersion | 原值 1 |
| 15 | rowIdEncodingVersion | 原值 1 |
| 16 | newPayload | 原对象 `{}` |

检查真实 ROW_COUNT=1。其余行全部与追加前相等，追加周期门进入/完成均为零。原 O 用 §4 的九个镜像 reader 核追加只产生第二条完整 plan 行。F2 第一次提前门通过后回退并 RELEASE。第二次入门由实际 COMMIT 触发，在步骤 5 因声明长度 1、plan 数量 2 首错。该构造计为镜像，不计作正式 prepare 可追加。

- 镜像 schema 由 T 撤 PUBLIC 和无关授权，构建事务内暂授 W USAGE/CREATE，转门给 W，W 临授 T 门 EXECUTE 用于绑定，绑定后 W 撤门所有普通 EXECUTE，T 撤 W CREATE。W 仅留镜像 USAGE、门所需列级 SELECT 和 T→W helper EXECUTE。helper 由 T 以 owner 权限读取和锁行。三个 T 函数均撤 PUBLIC、T 普通 EXECUTE 及其他非清单授权。O 仅有镜像 USAGE 与两个构造器 EXECUTE，无表权、helper 或门执行权。授 EXECUTE 前保留 USAGE，以真实 O 逐构造器确认 `SQLSTATE/42501`，再由 T 单独提交精确授权。
- reader schema 另按 §4 独立撤权，仅授 O USAGE 与九个精确 reader EXECUTE，W/M/P 无该路径。两套均无 GRANT OPTION。终态确认后各原 grantor 按 schema 分账撤权，两个构造器及九个 reader 保留对应 USAGE 逐签名复拒，再撤 USAGE。核 W 列权和 helper 授权回收，先清 reader 后清镜像，核正式资产无对象或 ACL 残留。未知结果遵守 §3.2。

## 8. 独立场景矩阵（P2-1、P2-2）

每格列出的快照均为 §4 全值。失败有首错即应按 §3.2 定位响应与新状态。固定事件版的门次数记为“进入/完成”。列出的零是断言。原样版核同一命令结果、快照、首错和终态，测试新增 NOTICE 计数不适用。除 C3-release 的 COMMIT 实际次数待测，各正控有 COMMIT 标签和同周期新 I，各 COMMIT 拒绝例有 ErrorResponse 和同周期新 I。全矩阵要求已确认关闭后再读 V。

| 独立场景 | 原连接前置、执行及快照 | 门、首错及零读取 | 结束与 V 终态 |
| --- | --- | --- | --- |
| A | V0，父域 H、S。① SAVEPOINT 内 execute → ② 取 X1 → ③ ROLLBACK TO → ④ 接纳同周期新 T → ⑤ 取 R 并核 R=S → ⑥ RELEASE → ⑦ 同一父域重新 execute → ⑧ 取第四份快照，核每 ordinal 仅一套证据和正确最终像 → ⑨ `SET CONSTRAINTS ALL IMMEDIATE` | ⑩ 核 SET 1/1 且步骤 1–7 通过。禁止在保存点内、RELEASE 前、第二次 execute 前或第四份快照前提前 SET | ⑪ COMMIT/I，预期额外门 0/0。以 PG16.15 实测为准，意外进入记录偏差并判失败。V 仅见原计划增量 |
| B | V0。父域 H，S。保存点内 X，X1。ROLLBACK TO → 新 T，R=S。不重做 X，直接 COMMIT | SET 零次。COMMIT 1/0，步骤 6 缺证据 `PZ004/set_mismatch`，步骤 7 零读取 | 拒绝/I，零补回滚，V=V0 |
| C1 | V0。父域 H，S。保存点内 X，X1。提前 SET 失败 → 新 E → ROLLBACK TO → 新 T，R=S。直接 COMMIT | SET 1/0，步骤 6 同域不等。COMMIT 1/0，步骤 6 缺证据，两次均 `PZ004/set_mismatch`，两周期步骤 7 均零读 | 拒绝/I，零补回滚，V=V0 |
| C2 | V0。父域 H+X，S。保存点仅包 SET，成功后原连接快照等于 S。回退 R=S，RELEASE 后 L1=S | SET 1/1。COMMIT 1/1，累计两次进入/两次完成。实际 final image 读取发生于两次成功周期 | COMMIT/I，V 仅原链增量 |
| C3-rollback | V0。保存点前 S 无被测写。同一子域 H+X、SET 成功后取全量。回退 R=S，RELEASE 后仍等 S | SET 成功周期 1/1，步骤 7 正常读取最终像。后续顶层 COMMIT 周期预期 gate 0/0、最终像读取 0 | COMMIT/I，V=V0，proof、四张其余证据表及目标的差量同时消失 |
| C3-release | 独立 V0。S。同一子域 H+X，SET 在 RELEASE 前于子域成功。取快照，RELEASE 后 L1 等于子域已检查状态 | SET 1/1。COMMIT 记录实际进入/完成次数与步骤，不预设 0 或 1 | COMMIT/I，V 仅原链增量。若成功与全值不符，或有异常门结果，退回设计 |
| C4 | V0。父域 H（proof/plan/seal 全在父域），S。子域 X，X1。RELEASE，L1 与 X1 全等，证据仍可见，直接 COMMIT | SET 零次。COMMIT 1/0，实际 helper 返回 tuple xmin，命中与父 proof 的同域比较失败分支，步骤 6 `PZ004/set_mismatch`，步骤 7 零读 | 拒绝/I，零补回滚，V=V0 |
| C5 | 独立 §9 变体。V0、父域 H 和 S，子域 X 和 X1。提前 SET 成功时全值等于 X1。回退 R=S，无重做，直接 COMMIT | SET 1/1（仅变体）且读到步骤 7。COMMIT 1/0，恢复的门在步骤 6 缺证据 `PZ004/set_mismatch`，步骤 7 零读。C1 两构建为同输入正式谓词对照 | 拒绝/I，零补回滚，V=V0 |
| D 回退 | V0。顶层 BEGIN，独立命令 `SELECT pg_catalog.pg_current_xact_id()` 预分配 xid8 并记录周期，S 无 proof。保存点内 H，无 X，取排入门后的九表快照。首次触发前回退，R=S 且 XID/PID/事务时间连续。SET、RELEASE | SET 成功 0/0，COMMIT 0/0，均零最终像读。同源不回退对照给出实际门触发与首错证据 | COMMIT/I，V=V0 |
| D 不回退 | 独立 V0。同法预分配 xid8，S。保存点内 H 后取快照，无 X、不回退，直接 SET | SET 1/0，步骤 6 缺证据 `PZ004/set_mismatch`，零步骤 7 读。仅建 proof 的 empty_plan 不作为此对照 | 收新 E，主动 ROLLBACK + 新 I，V=V0 |
| E-main / E-alt | 每表独立组，按 §5 两笔前置提交后，父域 H、S，子域一次 X 部分执行。失败状态 E 内读取零。回退得新 T 后 R=S，完整 proof/plan/seal 保留 | ordinal 1 `execute_row_count(one) = 1`、`execute_counted = 1`。ordinal 2 `execute_row_count(zero) = 0`、`execute_counted = 0`、BEFORE/AFTER 各 0。execute 首错 `PZ003/consumption_mismatch`。整个 E 被测事务 deferred gate 0/0 | 主动 ROLLBACK/I，V=V0 |
| E-positive-main / E-positive-alt | 每表独立正控，V 核构建时 max−1。原 O 在完整守卫下正式 UPDATE，全链原连接取值，按 §5 | COMMIT 1/1，完整 gate 与真实 max 最终像 | COMMIT/I，V 证明 max 行及该笔链增量 |
| F1 | V0。父域 H+X 得 S。`f_check` 内仅 SET，回退/RELEASE，R=S。`f_append` 内正式重复 prepare，失败收 E，回退/RELEASE，第二次 R=S | SET 1/1。重复 prepare 周期在 `PZ002/plan_state` 前 `prepare_repeat = 1`，后续 `prepare_plan_bound_check = 0`、`prepare_seal_read = 0`、`prepare_plan_insert = 0`，该周期 gate 0/0。COMMIT 1/1 | COMMIT/I，V 仅原一条计划及完整链 |
| F2 | 独立镜像 V0。固定构造器产生完整链得 S。`f_check` 内 SET，回退/RELEASE 后 R=S。追加并读全量快照，仅新增精确 ordinal 2 | SET 1/1。追加零门。COMMIT 1/0，在步骤 5 声明数与 plan 数不等处 `PZ004/set_mismatch`，步骤 6/7 均零 | 拒绝/I，零补回滚，镜像 V=V0 |
| F-extra | 独立 V0。父域 H+X。先在父域 SET 成功，取 S，再建保存点后无业务写直接回退，R=S，同一父事务继续 COMMIT | SET 成功周期 1/1，步骤 7 正常读取最终像。回退不恢复保存点前已完成门，后续顶层 COMMIT 周期预期 gate 0/0、最终像读取 0 | COMMIT/I，V 仅原链 |
| 5B-M | §6 的独立种子已提交。V0。新 M 事务 head 及窄转换后各取快照，无保存点 | COMMIT 1/0，步骤 3 `PZ004/empty_plan`，零步骤 4–7 及 seal 读 | 拒绝/I，零补回滚，V=V0，operation 恢复 READY/NULL |

R2 §4.21.3 同段的 plan 结构探针单独登记，不计作保存点行为。三个独立一次性结构夹具保留精确 SQL 的全部数据约束与 proof FK，行为触发器省略并登记。先用显式 16 列模板构造受约束的合法头和一条对照。正控同一 proof 下用不同 rowId/合法新 ordinal 成功。负控一用 SQL NULL rowId 应首错 `SQLSTATE/23502`、column=rowId。负控二使用合法相同 proof/tableId/rowId 与不同 ordinal，应首错 `SQLSTATE/23505`、constraint=b32_plan_proof_table_row_key。负控确认 E 后顶层回滚至 I，正控实际提交，独立 V 核完整结构夹具增量或无残留。其他既有 helper ACL/上下文、A5 和顶层业务入口分支保留各自验收归属。5C 专属协议向量由 §3 的最小观察器提供记录字段及拒收分类，本批不新增真实 5C 向量。

## 9. 事件与变体证据（P2-4、P2-5）

### 9.1 固定事件与关联

- 两版均以 §3.3 的 NOTICE 设置和读回周期为准入前提。原样版使用对应构建的正式同源定义或已登记的 C5/F2/E 变体定义。事件版仅增加以下固定 NOTICE。逐函数移除登记的语句后应与对应原样版逐字节相等。正式已存在的 `b32_a3_commit_update_verified` 两版均保留。
- 门通用固定事件为 `gate_enter`（R2 L5730 附近 BEGIN 后首判断前）、`gate_done`（L6452 最终成功 RETURN NULL 前）。通用门及分支事件的载荷只含固定枚举、实际 proof `TG_RELID`、绑定匹配与 W/O/M 身份匹配布尔。固定扩展枚举如下表。场景相关事件出现在哪个原命令从接收器关联，禁止从客户端文字、外部连接或自由 SQL 拼接 NOTICE。
- 由观测器附加实例/连接代次、命令号、Parser 帧序号、时刻、PID 和顶层 xid8 绑定。子事务和同域关系由实际 helper/guard 分支及完整快照互证。事件不输出行、proofId、业务数据、凭据或原始错误文。所有事件分支只在已存在判断、读取、诊断或计数边界插入，不新加 SQL 查询、异常捕获或改变 FOUND/ROW_COUNT。对预期零的结论同时保留所在命令的完成/错误标签、新 RFQ、先后快照与独立对照。D 与不回退对照、F-extra 与 C2 各提供同源正反证，禁止凭 NOTICE 缺失单独断言删除内部队列事件。

| 取证位置 | 固定枚举和次数判据 |
| --- | --- |
| 门步骤 2→3、空 plan、管理非空分支、seal 实际首读（R2 L5894–5917） | `gate_head_source_ok`、`gate_3_empty`、`gate_4_phase_check`（在管理非空 IF 前）、`gate_5_seal_read`。5B-M 前两项各 1 次、后两项零，亦核零后续分支。 |
| 门步骤 5 声明与 plan 数量比较、步骤 6 集合缺失分支及同域条件（R2 §4.14.2 L6008–6015、L6158–6261） | `gate_5_decl_count_mismatch`、`gate_6_enter`、`gate_6_evidence_missing`（实际零或不全的证据数）、`gate_6_scope_check`（调用同源 helper 前）、`gate_6_scope_mismatch`（同域 IF 的异常前）、`gate_6_scope_pass`（同一 IF 后），逐周期对照 §8。C5 另标变体身份，仍须出现 helper 真正到达读取模式的固定标志。 |
| 同源 helper 读分支（R2 §3.1 L383–412） | `scope_read_enter` 在非 NULL proofId 的身份、深度检查后及实际 RETURN QUERY 前，`scope_read_done` 在其行存在性检查通过后且函数结束前。只带固定模式和 T/O 上下文匹配位。C1 提前、C4 COMMIT 与 C5 提前均必须各命中 1 次，C1/C5 的回退后 COMMIT 及 B 在更早缺证据分支拒绝，helper 两事件均零。 |
| 门步骤 7 最终像读点（R2 L6363、L6378、L6383、L6394、L6399、L6433、L6438） | `gate_7_enter`、`gate_7_read_finalization`、`gate_7_count_main/alt`、`gate_7_read_main/alt`、`gate_7_count_deleted_main/alt` 为按单一表分支展开的字面枚举，逐一核计数和表选择。步骤 3/5/6 首错时仅该命令周期的步骤 7 事件全部为零。C3-rollback 和 F-extra 分开核 SET 成功周期的正常最终像读取与后续顶层 COMMIT 周期的零读取。 |
| F1 正式 prepare 重复键、F2 固定追加 | F1 在 R2 §4.5.2 的已有重复键 RAISE 前发一次 `prepare_repeat`。重复 prepare 周期要求 `prepare_repeat = 1`，数量上限、seal 检查和 plan INSERT 三个后续点分别为 `prepare_plan_bound_check = 0`、`prepare_seal_read = 0`、`prepare_plan_insert = 0`，该周期所有 gate 事件为 0。F2 在自己构造器实际成功 ROW_COUNT 断言后发 `mirror_append_one`，不产生门事件。无自由参数载荷。 |
| E 的真实执行/行级守卫 | 正式 execute 的 GET DIAGNOSTICS 后和成功计数后发 `execute_row_count`、`execute_counted`。业务 BEFORE/AFTER 真实入点发 `row_before`、`row_after`，在已核写一行后发 `consumed_one`、`finalized_one`。载荷限枚举 ordinal 1/2、结果 one/zero/unexpected 和声明绑定。被测 execute 周期的守卫入点按固定合成主键白名单关联 ordinal，成功标志核实际 plan ordinal。每个 ordinal 各有一条行数诊断，`execute_row_count(one/zero)` 的值为受影响行数，依次为 1、0。`execute_counted` 按事件次数核，依次为 1、0。ordinal 2 的 `row_before`、`row_after`、`consumed_one`、`finalized_one` 各 0。两笔前置和独立正控是各自的单目标链，使用独立命令编号和单目标映射（ordinal 1）。 |

### 9.2 变体与派生账本

| 变体 | 冻结的单层差异与对照 |
| --- | --- |
| 正式同源事件层 | 仅 §9.1 的固定插入点，源 SQL、映射关系、触发绑定、身份、错误和既有 NOTICE 均保留。每例配对应原样实例。 |
| C5 单点 | 仅将 R2 L6257–6258 步骤 6 的两项 xmin 失配谓词，在该例独立同源副本中替换为 `scope.proof_xmin IS DISTINCT FROM scope.proof_xmin`。谓词恒 false，保留 `FROM …ordinary_scope_helper(v_proof_id)`、EXISTS 形态及其前后的集合、版本、摘要、顺序与最终像检查。禁止 `AND FALSE` 提前折叠整个读路径。事件版核 helper 读取模式实际进入并返回，相同原件/变体的单点 diff 留档。若 PG 优化使 helper 未进真实读路径，停止并复核这个变体。C1 双版本作未绕过同域谓词的正式对照。 |
| F2 镜像层 | §7 独立镜像与本例构造器/九 reader 及 ACL 是结构差，`append_extra_plan()` 为相对基础 gate-only 镜像的唯一追加写入口。镜像基线、镜像原样 F2 和 F2 事件层分别留源差，避免把只省略 plan INSERT 守卫误作正式构建的唯一差异。 |
| E 夹具层 | 相对完整同源只在绑定业务守卫之前多一条固定 INSERT，主/副各自生成模板和记录派生链。分别存 T 写 max−1 行的构建记录、目录封闭、真实 O 递增至 max、普通 INSERT 提交及 V0、被测父子域、顶层收尾。E-positive 是独立实例。 |
| E 事件层 | 以相同 E 夹具构建为父件，仅在 execute 诊断、成功计数和两个业务守卫真实位置加 §9.1 的固定事件，依次核 ordinal 1 的两个真实守卫及证据、ordinal 2 零命中和首错。 |

每个变体必须存原件/变体 LF SHA-256、规范化源差和允许变化的固定 SQL 坐标，源与实装函数体逐个摘要、触发器与关系 OID 和绑定、目录/约束/ACL 均按阶段取证。限缩的 schema 映射在清单中列出各关系和调用点，保留实际 OID 与跨实例规范身份。派生账本以实例/场景/构建/父件 SHA 开头，收录搭建事务、对象与角色 OID、提交前后快照、夹具前置 proof 关联、阶段 SQL/脚本 SHA、预期与实测结果、命令周期与偏差、撤权/复拒/对象清理和销毁。空字段须有明确不适用原因。B91 核日志及证据无密钥、连接串或认证帧等敏感内容，B92 核原标签与完整 ID 消失。取证完整的合成数据按受限本地存储归档，公开 CI 只输出固定诊断与安全摘要。

## 10. CI、回归与未决项（P2-6）

- 未来经授权才添加 `check:b32-savepoint-docker` 独立入口，在 `.github/workflows/phase-0-validation.yml` 的 N5 job 中紧跟 5A，依赖同一固定镜像与锁定 Node/Yarn 安装，串行且不跳过。同步 package 命令、`scripts/test-b3-2-migration-isolation.mjs` 的 `isolatedFiles`、精确命令和 N5 steps 列表、缺项/改序/条件跳过的结构反例、Docker 和桌面分发排除断言。共享 `test:all` 仅保持现有静态隔离检查。
- 获授权后须在同一变更将 N5 的 setup-node 输入固定为 `node-version: "22.23.5"`，同步将 [隔离断言](../../scripts/test-b3-2-migration-isolation.mjs#L257) 的对应项精确改为 `{ uses: "actions/setup-node@v4", with: { "node-version": "22.23.5", cache: "yarn" } }`。数值 22、字符串主版本、版本范围及不同补丁均须触发失败。静态断言与 §3.3 实际进程复验缺一不可。
- 复用既有 Docker/B0 生命周期，协议与快照优先放在独立 5B 模块。若动 `bootstrap-docker.mjs`、`ordinary-chain-source.mjs`、`proof-probe-source.mjs` 等共享部件，先列影响和第四批、5A 生成 SQL/默认输入对比，并执行 `yarn check:b32-ordinary-chain-docker`、`yarn check:b32-ordinary-update-delete-docker` 完整回归。5B 首轮还需要 N5 生命周期、迁移隔离守卫、定向语法/Lint/隐私、真实构建产物排除证据及本地/远程执行记录。

### 10.1 单批串行估算（第二轮 P3-3）

| 项目 | 规模 | 预算 |
| --- | --- | --- |
| 主矩阵 | A、B、C 六支、D 两支、E 两支、F 三支、5B-M 共 16 支，加 E-positive 两支。18 × 原样/事件两版 + 3 个单版结构探针 = 39 个独立实例 | 每例 15–25 秒，共 585–975 秒 |
| 目录参照 | 单独 1 个完整同源实例，导出基准目录，含 PG jsonb 等值对照 | 15–25 秒 |
| 纯协议向量 | 每批 1 组，受控回环与离线帧，不开 PG | 预留 10–30 秒 |
| 纯编码向量 | 每批 1 组，离线字节与语义对照，不开 PG | 预留 5–10 秒 |

以 5A 约 12 秒/实例为参照增列快照成本。5B 共 40 个 PG 实例及两组非 PG 向量，串行合计 615–1040 秒（10 分 15 秒至 17 分 20 秒），不含既有 N5 阶段、安装、拉镜像和排队时间。完整 job 耗时须另加既有步骤实耗。估算不改变 §3.2 截止条件。首轮分项记录置备、目录、快照、业务、销毁及向量实耗，归档最慢样本和超时原因。若拆分串行步骤，保持同一运行环境与全部对照并同步结构断言。

- 当前待办为GPT 复核 v0.4 与项目主人批准实施，之后同步精确版本与隔离断言，确认私有驱动 hook 的运行时可用性、无损解码向量、权限读回和 PG16.15 事件行为。C3-release 的提交门次数、C5 实际 helper/事件恢复、D 清除、E 部分执行、F 重入和 5B-M 原值恢复须以实测裁定。任何未知、分支漂移或清理缺证都留实际结果与阻塞点，等方案复核。5C、5D、5E、正式迁移及生产接线在本稿范围之外。

## 11. 首轮独立审核意见对应表（第二轮已核销）

| 审核项 | 本稿修订位置 | 核销依据 |
| --- | --- | --- |
| P1-1 | §6、§8 | 独立完整 5B-M，真实 M 种子先提交、VOID 窄转换、空 plan 步骤 3 与 V 全值恢复 |
| P1-2 | §3.1–3.2 | 锁定包源码、query/queue/socket/Parser、真实 E/T/I、关闭及未知零后续 |
| P1-3 | §5、§8–9 | 两张表各两条有序 UPDATE、max−1 装配与独立正控、部分执行及九表恢复 |
| P1-4 | §4 | 九函数签名、权限复拒、目录与同连接无损全值 |
| P2-1 | §8–9 | 各保存点快照、首错、门次数、读取命中与零读取 |
| P2-2 | §8 的两条 D、§3.2 | 顶层预分配、新 E/I 收尾、同源独立对照 |
| P2-3 | §4、§7、§8–9 | 镜像九 reader、构造器、显式 16 列、独立 ACL 与全值快照 |
| P2-4 | §3、§8–9.1 | 固定枚举与真实命令周期、D/F 对照、E ordinal 事件 |
| P2-5 | §9.2 | 分层 SHA、源差、OID/ACL、派生账本、实际结果及清理 |
| P2-6 | §10 | 专用 CI 入口、共享代码回归、实例成本与预算落点 |
| P3-1 / P3-2 / P3-3 | §8 C3-release、§4、§9.2 | COMMIT 次数按实测，统一 reader 命名，B91/B92 脱敏与清理 |

## 12. v0.3 对 v0.2 第二轮独立审核的修订记录

| 项目 | 修订位置 | 复核重点 |
| --- | --- | --- |
| P2-1 | §3.3、§9.1 | 每条 O/M 连接显式设置、读回、双周期与 manifest，失败停例 |
| P2-2 | §3.1、§3.3、§10 | 精确 Node 三元组、CI 与隔离断言同步方案、同环境 hook 和受控向量准入 |
| P2-3 | §8 A | 第四份快照后才 SET，核步骤 1–7 后提交，额外入门判失败 |
| P2-4 | §4、§7 | 两个随机 schema 分工、类型与 FROM、固定门行、helper 和 ACL |
| P3-1 | §4.1 | 标签、长度、端序及字段、行、表帧 |
| P3-2 | §7.1–7.2 | 两构造器与 helper 属性、身份、数据前提及拒绝路径 |
| P3-3 | §5–6、§10.1 | 单行正控与双行基线、M 双连接、39 例及额外成本 |

## 13. v0.4 定向修订与取证前置条件

| v0.3 复核项 | 修订前 | v0.4 验收要求 |
| --- | --- | --- |
| P2-1 | SET 成功统一写作 T，未定义准入失败收尾 | §3.2–3.3 逐命令区分 I/T/E，未 BEGIN 时零回滚，按确认状态关闭或强断 |
| P3-1 | UTC 文本和整数微秒并列 | §4–4.1 固定 27 字节 ASCII，补齐转换与拒绝向量 |
| P3-2 | F1 重复周期笼统写为全零 | §8、§9.1 重复键事件一次，后续三个探针及门事件为零 |
| P3-3 | E 成功计数未区分目标 | §5、§8、§9.1 按 ordinal 分开核行数、成功计数与行级事件 |
| P3-4 | 最终像零读取未标周期 | §8、§9.1 两例 SET 正常读取，只有后续 COMMIT 预期零入门、零读取 |

运行时目标保持 `v22.23.5 / linux / x64`。基准 N5 workflow 尚未固定精确版本，隔离脚本断言尚未同步，私有 hook 尚未在目标环境重新完成受控协议向量验证。三项均为实际协议取证的前置门禁，全部完成前不得接纳协议证据。详见 §3.3、§10。

本轮仅修订 Markdown，保留 v0.3 及全部独立审核原件。待 GPT 复核和项目主人授权，未实施代码，5B PG16.15 实测仍为 0 项。
