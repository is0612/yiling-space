# 忆灵空间 UI 统一改造计划

**实施计划 · 2026-12-03**　第一阶段已获准实施。后续批次经项目主人确认后开展，实机截图和验收结论按批记录。设计规范见 [UI_DESIGN_SYSTEM.md](UI_DESIGN_SYSTEM.md)。2026-12-07 补充第 5 节，记录 B5 系列（加载状态与首屏骨架）的实施结果；第 1–4 节仍是 2026-12-03 的计划原文，其中「待批准」「待实施」等描述是当时的状态。

**实施范围补充。** 前端改造采用桌面优先策略，电脑浏览器和 Electron 主要验收宽度为 1440px 和 1920px，1280px 验证最低支持布局。手机和平板布局及其专项验收移出本轮范围。

## 1. 本次核对与优先级

本地 `main` 的完整提交为 `eca808956adeaa9d1cbe3d36cc402730bb0a7d51`，与上一轮审查一致，开始时工作区干净。重新枚举得到 44 个页面 Vue 文件、40 个组件 Vue 文件。Nuxt 4、Vue 3、TypeScript、Element Plus 已由项目配置与锁文件确认。默认布局挂载 `AppShell`，全局样式从 Nuxt 加载，角色模型设置单独导入 `model-settings.css`。[Nuxt 配置](nuxt.config.ts) · [依赖与脚本](package.json) · [锁文件](yarn.lock) · [默认布局](app/layouts/default.vue)

下表 P0/P1 表示**用户体验整改顺序**。实施风险等级另按[仓库审查规范](docs/development/代码审查与变更验收规范.md)逐批评定。

| 顺序 | 源码确认的现状 | 第一阶段设计与验收目标 |
|---|---|---|
| P0 当前角色 | `AppShell.vue` 的 `handleCharacterSwitch` 处理侧栏底部的角色切换。 | 保留完整桌面侧栏和唯一的角色选择器。验收长名称、零/单/多角色、读取失败、键盘切换与迟到响应。 |
| P0 筛选 | 全局 `.chip.on` 深底白字；聊天 `.conv-chips .chip` 为 24px、选中浅粉；任务页 `.chips .chip.on` 重写前景和背景；形象档案版本筛选沿用全局样式。 | 公共层先定义标准/紧凑两档和完整状态；用这三个调用位置核对文字、计数、焦点和禁用。逐页移交，先处理试点。 |
| P1 标题 | `PageHeader` 给返回、说明、动作留位，`AppShell` 从路由元数据渲染 h1。日常生活与成长总览正文又各有 h1。 | 第一阶段定单一页名和各级内容标题。在这两个已知位置做最小标题修正，后续推广才调整整页布局。 |
| P1 重要文字 | 角色菜单「当前」、`StaleMemoryAudit` 的结果、置信度等为 11px；形象档案版本时间 `.vp-time` 使用仅供装饰的 `--faint`。 | 第一阶段定量尺和文字色，并纳入上述小范围修正。至少 12px，普通信息文字在实际背景上 ≥4.5∶1。 |
| 随页修正 容器 | 聊天 `.card` 10px 且无边框，日常生活卡片为 14px 并描边，扮演面板为 12px。同层级面板边界不一致。 | 随既定批次把上述面板收敛到容器档 10px，其他元素按[设计规范第 3 节](UI_DESIGN_SYSTEM.md)选档。固定高度消息工作区、可滚长文和任务记录行分别验收。 |

证据位置可检索上述选择器与组件名。[AppShell](app/components/AppShell.vue) · [main.css](app/assets/css/main.css) · [聊天](app/pages/chat.vue) · [任务](app/pages/tasks.vue) · [形象档案](app/pages/visual-profile.vue) · [日常生活](app/pages/daily-life.vue) · [成长总览](app/pages/growth/index.vue) · [失效记忆审查](app/components/StaleMemoryAudit.vue) · [扮演](app/pages/roleplay.vue)

本次执行 `node scripts/check-tokens.mjs --budget=0`，输出 **88 个文件通过**。脚本检查颜色和部分字号，字号黑名单是 13、15、17px；没有覆盖 11px 重要文字、最终颜色对比度、焦点或响应式入口。本轮证据为源代码、静态检查、色值计算和项目文档；登录态手工操作、读屏和截图列入下文待验收项。[检查实现](scripts/check-tokens.mjs)

## 2. 公共组件怎么用

| 对象 | 处理建议 | 需要守住的现有调用约定 |
|---|---|---|
| [AppShell](app/components/AppShell.vue)、[useActiveCharacter](app/composables/useActiveCharacter.ts) | 调整前者的布局和可访问名称；复用后者。默认角色入口只有一个可见且可聚焦的触发器。零角色复用去创建入口。 | 同一份角色列表、选择状态和切换函数。路径角色页替换路径 ID，其他角色页停在相应页面；现有 query/cookie、导航 replace、首屏选择均走原路径。保留账号菜单、管理员分组、桌面绑定与退出入口。 |
| [PageHeader](app/components/PageHeader.vue)、[SectionTitle](app/components/SectionTitle.vue)、[顶栏元数据](app/utils/topbar.ts) | 复用返回入口、说明、动作槽和区块标题；统一字号和间距。嵌套标题按真实层级用 h3。 | `PageHeader` 的 `backTo/backLabel`、`#actions`，`SectionTitle` 的 `#action` 分属不同组件。保留既有目标地址和槽位。 |
| [main.css](app/assets/css/main.css) 的按钮、筛选、标签及 Element Plus 映射 | 公共层提供筛选标准/紧凑样式及状态配对；普通操作优先 `el-button`，已有原生按钮保留事件和名称。状态标签沿用 `el-tag` 或静态文本样式。 | 先识别调用点是筛选、路由导航、信息标记还是动作。尤其 `qq.vue` 的展示型 chip 不应获得筛选语义。局部迁移采用限定作用域的样式，核清覆盖顺序再移除重复规则。 |
| [PagerBar](app/components/PagerBar.vue) 与任务页的 `el-pagination` | 固定页大小复用 PagerBar 的 `compact/flush`；可增加当前页读屏标记。任务页保留 Element Plus 的页大小选择。 | 前者保留 `update:page`、越界纠正、单页只显计数；后者保留 20/50/100、筛选后回第一页、加载中的禁用及两类 change 事件。 |
| [AccessibleDialog](app/components/AccessibleDialog.vue)、`el-dialog/el-drawer/ElMessageBox` | 复用现有容器，统一标题、按钮顺序、边距和窄屏宽度。保留知识页现有 AccessibleDialog、日记的编辑弹窗与历史抽屉、任务详情弹窗。 | `open/close`、`closeDisabled`、初始焦点、Tab 循环、关闭回焦、滚动锁、传送到页面外层的弹层样式按实际实现验收。 |
| [MemorySectionNavigation](app/components/MemorySectionNavigation.vue)、[StatCard](app/components/StatCard.vue) | 前者复用分区导航、当前页和角色查询参数。后者用于确实需要数字比较的区域。 | 分区使用链接语义。来源、日记正文、审查建议都保留其内容结构。 |
| [CharacterModelSettings](app/components/CharacterModelSettings.vue)、[ApiKeyInput](app/components/ApiKeyInput.vue)、[模型设置样式](app/assets/css/model-settings.css) | 第四阶段仅收敛分区、字段和操作外观，复用既有领域组件。 | 角色模型配置、助手覆写及凭据查看/清除沿用原有边界；模型密钥与渠道令牌分别按本页面策略显示。 |

第一批可直接复用原组件、样式变体和既有处理函数。若某种交互确实在多个页面重复，先列出两个具体调用点、不同点以及必须保留的事件，再判断是否值得抽组件。

## 3. 分批范围与放行条件

### 第一阶段 · 公共设计基础

1. **角色入口。** 获取桌面改前样例，保留完整侧栏、导航和角色切换器；管理员与普通用户各走一次。切换后保留页面场景及角色上下文。全局任务与独立扮演界面仍明确显示各自实际归属。
2. **交互控件。** 在公共层统一按钮、筛选、静态标签、分页和弹层焦点。先以试点调用位置验证样式优先级，再分批启用。只读标签不会变成可点击项，危险按钮不会因统一品牌色而失去辨识度。
3. **标题与小字。** 先改公共规则及本阶段点名的位置。页面主体各有一个 h1。实际取色核验版本时间、当前角色和审查结果，在三个桌面宽度检查可读性。

**出口**为两项 P0 流程与两个 P1 的最小样本均通过。保留改前/改后截图与手工记录。每个子批独立评审，出现跨角色显示、关键操作不可达或重复请求，即停在该子批定位；涉及业务逻辑的问题另记并单独审定。

### 第二阶段 · 三个代表页面

| 试点 | 桌面阅读与操作顺序 | 桌面操作通过条件 |
|---|---|---|
| [聊天](app/pages/chat.vue) | 当前角色、模型状态 → 左侧历史/归档会话 → 右侧上下文、消息与可展开来源 → 输入区。聚焦发送和模型状态，复制/更多维持次级。 | 1280px 起同时可达会话列表、消息与输入区。Enter 发送、Shift+Enter 换行、中文输入法选词不发送；归档会话保持只读。切角色或快速换会话后，迟到结果不得覆盖正在看的消息。 |
| [日记手账](app/pages/journal.vue) | 已实施。固定日期目录 → 月份和日期 → 日记/手账分段 → 640px 阅读栏及来源、版本 → 编辑或历史。 | 同数据对照、功能和工程结果见[本批进度](docs/development/PROJECT_PROGRESS.md#journal-desktop-ui)。 |
| [任务监控](app/pages/tasks.vue) | 已实施。定高工作台：异常提示 → 带计数的筛选与搜索 → 任务、角色、范围、状态、尝试次数、最近活动（列表自身滚动）→ 固定分页。整行打开详情，维护动作独立放置。 | 角色、任务与状态列清晰可读。用键盘走完「筛失败 / 待重试 → 打开详情 → 返回 → 改每页条数」。失败、待重试、运行中卡住三者仍可准确辨认。同数据对照、功能和工程结果见[本批进度](docs/development/PROJECT_PROGRESS.md#tasks-desktop-ui)。 |

**推广决策。** 三个试点分别提交同数据、同视口的对照图、交互结果和例外表。验收人应能在聊天确认对象并发送、在日记找到某日记录的来源、在任务页定位某个角色的异常及处置入口。三条链路、无障碍和并发回归都通过后，由主人决定是否推广及采用哪些例外。

### 第三、四阶段 · 页面优先级清单

以下编号表示**阶段内顺序**。大页面按一个可验收的用户流程拆批，不能把整张清单当作一次改动。

| 阶段 / 顺序 | 页面与实际落点 | 建议布局与验收点 |
|---|---|---|
| 三 / 1 | [首页](app/pages/index.vue)、[角色管理](app/pages/characters/index.vue) | 首页异常优先、角色卡靠左，窄屏退掉壁纸。角色管理保持角色列表与详情配对。用零角色、单角色、多角色和模型未配置样例查归属与下一步操作。 |
| 三 / 2 | [形象档案](app/pages/visual-profile.vue)、[日常生活](app/pages/daily-life.vue)、[角色扮演](app/pages/roleplay.vue) | 档案保留素材预览与草稿/正式版本；时间、保存与发布同屏可辨。日常按当下安排与时间线阅读，照片可收窄。扮演保留人设、存档、对话三块，同屏可认出当前存档及群/私人范围。 |
| 三 / 3 | [记忆总览](app/pages/growth/memory/index.vue)、[DaysWorkspace](app/components/DaysWorkspace.vue)、[SnapshotsWorkspace](app/components/SnapshotsWorkspace.vue)、[MemoryWorkspace](app/components/MemoryWorkspace.vue)、[互动经验](app/pages/growth/memory/interaction-experiences.vue) | 忆泡按日期与事件、快照按周期与版本、长期记忆按列表与来源。保留筛选、分页、角色及私人/公开归属信息；审查结果和来源时间用可读文字。以「结论 → 来源 → 返回」验收。 |
| 三 / 4 | [成长总览](app/pages/growth/index.vue)、[社交](app/pages/growth/social/index.vue)及 [SocialFriendsWorkspace](app/components/SocialFriendsWorkspace.vue)、[语言](app/pages/growth/language.vue)、[反思](app/pages/growth/reflection.vue)、[知识](app/pages/growth/knowledge/index.vue)、[自我认知](app/pages/growth/self-understanding.vue) | 先读结论与状态，再看证据。社交评估、反思或知识候选保留接受/暂缓/驳回等各自已有操作及终态。成长事件投递等次级路由随原入口回归。 |
| 三 / 随主流程 | `app/pages/characters/[id]/settings/` 中记忆周期、表情包、梗语录等子页 | 复用字段和列表规范，保留至角色管理的返回路径。仅有兼容路由、占位或未获确认再推广的入口，按下文范围处理。 |
| 四 / 1 | [角色模型设置](app/pages/characters/%5Bid%5D/settings/model.vue)、[QQ 渠道](app/pages/qq.vue)、[QqChannelChain](app/components/QqChannelChain.vue) | 模型设置采用管理密度，导航仍属于具体角色。对话、语音、视觉各分节；保存、测试分开。QQ 页保留连接链路、绑定对象、状态及原有可见条件，操作和凭据字段逐项核对。 |
| 四 / 2 | [用户管理](app/pages/users.vue)、[系统设置](app/pages/settings.vue)、[AccountSecurityPanel](app/components/AccountSecurityPanel.vue) | 列表优先身份与状态，编辑和确认分别在原入口。普通用户、管理员及桌面本机身份分开验证。登录/注册沿用独立布局，仅回归公共控件和文字样式。 |

**范围说明。** 按项目主人决定，本地观察（`app/pages/local-observe.vue`）排除在全部 UI 改造与专项验收之外。已决定废弃的 QQ 群公告排除。成长状态页使用 `GrowthPlaceholder`，保留占位。目标、偏好等在仓库仍有路由但未列入当前侧栏首要入口，本计划只做公共层兼容核对；不据此新增入口。旧 `/models`、`/memory`、`/days`、`/snapshots`、`/identities` 和旧角色详情等按原重定向逐条测试。历史转发各自保留的参数以其本身实现为准。[进度与废弃决定](docs/长期协作上下文.md) · [导航](app/components/AppShell.vue) · [状态占位](app/pages/growth/state.vue) · [旧模型入口](app/pages/models.vue)

**阶段三出口**为已迁移页面通过切角色、来源回访、版本/草稿和旧链接回归；公共样式例外记回规范。**阶段四出口**为普通用户与管理员入口、配置生效范围、凭据显示和任务处置均按原行为通过，浏览器与桌面窗口各走查一次。

## 4. 工程风险与回归清单

使用虚构角色甲、乙，分别准备可区分的会话、日记和来源记录。测试账号与凭据用隔离环境的样例。对照图使用相同数据、视口、缩放和页面状态；交接写明提交、页面、角色/身份、操作、预期、实测、未验项。

| 风险 / 实施后必测动作 | 判定标准 | 已有依据或专项 |
|---|---|---|
| 角色栏重复挂载或改错导航。用有效路径 ID 与不同的 `?c=` 打开设置页；缺少查询参数时再进入角色页；桌面窗口缩到 1280px 后再切换。 | 路径 ID 优先；无显式选择沿用现有 cookie 与合法回退。始终只有一个可操作的外壳选择器；角色名、数据及目标路径一致，单次选择不引起双导航。 | [useActiveCharacter](app/composables/useActiveCharacter.ts)、[AppShell](app/components/AppShell.vue)。旧书签按具体路由验证，含既有保留的 query/hash。 |
| 请求乱序。甲加载中切到乙，令甲较晚返回；聊天另测快速切会话，日记打开历史后换人，长期记忆加载来源时换人。 | 乙页绝不呈现或操作甲的消息、历史或来源。刷新、分页和返回不会带回失效的弹窗。 | `test:chat-session-state`、`test:journal-page-races`、`test:memory-page-races`、`test:days-page-races`、`test:snapshot-page-races`，补登录态实测。 |
| 聊天输入与日记编辑回归。用中文输入法联测发送、换行、发送失败、归档；编辑日记、查看版本、恢复并重读。 | 发送次数、目标会话和失败反馈与基准相同；日记编辑对象、日期、版本和恢复结果与原行为相符。 | [聊天处理](app/pages/chat.vue)、[日记监听与编辑](app/pages/journal.vue)；`test:journal`，涉及持久化验证时在隔离库运行 `test:journal-flow-db`。 |
| 任务筛选、计数与处置混淆。快速换筛选、搜索、切 20/50/100，点选同名不同角色的任务并尝试重试/取消。 | 结果对应最终筛选，页码按原行为重置，角色与任务 ID 对应；详情显示真实状态，仅在原有条件下展示/执行处置。既有确认取消后无动作，确认一次只触发一次。 | [任务监控](app/pages/tasks.vue)。界面事件通过隔离实例或模拟响应核对；`test:memory-job-lease` 检查租约相关逻辑，不能代替 UI 验收。 |
| 全局 CSS、scoped 选择器、Element Plus 优先级及浮层挂载位置相互覆盖。检查静态 chip、已选计数、hover/focus 并存、分页、下拉与弹窗。 | 标准/紧凑选中配色一致；展示标签不可误点，数字可读。浮层在页面外层也能得到同一字号、焦点和边界。新样式局部启用，旧别名和其他页面各抽检一次。 | [全局样式](app/assets/css/main.css)、[形象档案](app/pages/visual-profile.vue)、[QQ 渠道](app/pages/qq.vue)、`check:tokens`。 |
| 权限、配置与数据范围被外观误导。分别用普通用户、管理员检查导航；对照模型 Key 的原显示规则和渠道凭据留空保存语义；扮演页查看群档提示。 | 显示、保存、清除、测试、取消仍作用于原对象；标签如实表示角色级、账号级、系统级及存档范围。截图不含真实凭据和用户内容。 | `test:unified-model-settings`、`test:users-page-races`、`test:roleplay`；[扮演范围](docs/roleplay.md)、[仓库领域约束](CLAUDE.md)。 |
| 桌面窗口缩小和键盘。按 1920、1440、1280px 跑三试点，检查较小桌面窗口的基本容错；含长角色名、长内容、零结果、错误后重试；用 Tab、Shift+Tab、Esc 和读屏走查。 | 无关键操作被遮挡或只在 hover 出现；焦点可见，弹层只关闭当前层并正确回焦。信息文字 ≥12px、普通文字 ≥4.5∶1。用键盘能识别选中项。 | [可访问弹窗](app/components/AccessibleDialog.vue)、[设计规范第七、八节](UI_DESIGN_SYSTEM.md)。实际显示按浏览器和 Electron 的最终渲染采样。 |

### 实施、验证与撤回

- 实施前在相同环境采集桌面基线；记录所用视口、角色数、数据量和空/错/忙状态。先核对 `git diff` 的业务处理函数、路由规则、API 和权限边界；出现新增业务依赖则单独提案。
- 改 Vue 后执行 `yarn check:sfc`，另按批运行 `yarn check:tokens`、`yarn typecheck`、`yarn lint`、适用专项与 `yarn build`。涉及发布前回归按仓库要求使用 `yarn verify:local`；数据库专项在隔离库执行。视觉、读屏和真实桌面窗口验收单独记录。[测试约定](docs/test-organization.md) · [脚本清单](package.json)
- 公共层按控件分批，每个试点单独迁移。发现串角色、错误处置、丢失来源、分页能力缺失或关键操作不可达时，该批退回原样式/原展示结构，再用同一场景复测。布局撤回应只涉及展示差异，原处理函数与数据不在撤回范围内。
- 每批交接记录实际差异、专项结果、截图、未验项与业务例外。普通展示按 P1 审查；共用交互或跨页影响按实际风险进入 P2 复审。需要更改权限、数据归属或任务行为时，退出当前 UI 批次并由主人另行决定。

**本轮交接（2026-12-03 当时的状态）**　两份方案已形成，公共层和三个试点均待批准实施。已执行仓库状态、源码/路由清点和只读样式检查；浏览器、Electron、无障碍及流程用例为后续验收任务。主人本轮审核的是公共规则、前三个试点及推广条件。此后的实施结果见[进度总表](docs/development/PROJECT_PROGRESS.md)和下文第 5 节。

<a id="b5-loading-skeleton"></a>

## 5. B5 系列 · 加载状态与首屏骨架（实施记录）

2026-12-07 按本地 `main` 的 `7c5f4f1a` 核对。五个批次都已合并到 `main`，最后一笔 UI 代码提交是 `7c5f4f1a`，其后只有文档提交。批次编号不按提交先后排列，下表按提交顺序记录。

状态用词沿用[进度总表的口径](docs/development/PROJECT_PROGRESS.md#status-legend)：已合并不等于 CI 全绿，CI 全绿也不等于真实使用验收通过。对应的现行规范见[设计规范第 5 节](UI_DESIGN_SYSTEM.md)。

### 5.1 B5-1 · 加载、空态、失败状态分离

- **实施目标**　把四处「空态兼做加载」拆开。原来读取中直接显示空态的容器，用户会先看到「还没有内容」，加载失败也会显示成空数据。
- **实际修改范围**　三个文件，只改模板分支和对应样式，文案、请求时序、竞态守卫和错误处理未改。
  - `app/components/MemoryWorkspace.vue`：记忆详情弹窗与回收站的读取中改用 `.dialog-loading`（转圈加原有文案），不再套 `.empty-state`。回收站真正的空态和错误态保持原样。
  - `app/pages/growth/knowledge/index.vue`：候选区新增独立的加载分支 `.loading-note`。空态只剩两种真实空数据的文案，失败仍显示 `ErrorState`。
  - `app/components/ModelCallLogsDialog.vue`：`el-table` 的 `empty-text` 不再承担加载提示，加载期留空，由外层 `v-loading` 表达。
- **对应提交**　`5e6fb718`。
- **验收状态**　已合并到 `main`。提交记录写明 `test:memory-page-races`、`test:knowledge-page-races`、`test:model-call-logs`、`test:page-load-states`、`check:sfc`、`check:tokens`、`typecheck`、`lint` 通过，并在无头浏览器里核对了四处各自的三种状态。GitHub Actions 在 `71fbd7ea` 的运行整体通过，那次运行包含本批改动。独立复核的记录本文档没有收录。Electron 和读屏的真实使用验收未做。
- **遗留事项**　弹窗内的加载用转圈，整页列表的首次加载用骨架，这是有意的区分，不是未完成项。

### 5.2 B5-4 · 人设列表加载与对话详情加载范围分离

- **实施目标**　人设列表加载时不再用遮罩盖住整页，侧栏保持可操作；对话详情的加载只遮对话主区。
- **实际修改范围**　只有 `app/pages/roleplay.vue`。`.roleplay-layout` 去掉整页的 `v-loading`；人设「刷新」按钮改用 `el-button` 自带的 `loading` 状态，顺带避免重复点击；对话区的加载文案从 `el-empty` 的描述移到遮罩的 `element-loading-text`，`el-empty` 只在没有详情加载时出现。请求时序、详情与列表各自的版本守卫（`detailVersion`、`listVersion`）和错误分支未改。
- **对应提交**　`71fbd7ea`。
- **验收状态**　已合并到 `main`，该提交的 GitHub Actions 整体通过。提交记录写明 `test:roleplay`、`test:page-load-states`、`check:sfc`、`lint` 通过，并在五档宽度下用无头浏览器核对了遮罩范围、快速切换存档时不回填旧响应、失败和空态的显示。独立复核的记录本文档没有收录。Electron 和读屏的真实使用验收未做。
- **遗留事项**　无本批新增的遗留。

### 5.3 B5-2 · 四个页面的首屏骨架重构

- **实施目标**　目标、成长总览、阶段总结、用户管理四个页面的首屏骨架改成与真实内容相同的结构，缩小加载完成后的布局跳变。
- **实际修改范围**　`app/pages/growth/goals.vue`、`app/pages/growth/index.vue`、`app/components/SnapshotsWorkspace.vue`、`app/pages/users.vue` 四个文件的模板和样式。
  - 目标页去掉盖在 130px 空盒上的加载遮罩，改成卡片骨架；空态和失败分支连成一条分支链，列表加上 `aria-busy`。
  - 成长总览把 6 行通用骨架换成整页结构骨架，骨架外层不再套一层卡片底。
  - 阶段总结把四条固定高度的灰条换成两行真实行结构，复用 `.snap-row` 的间距和内边距。
  - 用户管理把三行块状骨架换成两行真实的五列结构，行的最小高度与真实行一致（60px）。
- **对应提交**　`f8c6c7e9`。
- **验收状态**　已合并到 `main`。提交记录写明相关的页面专项、`check:sfc`、`check:tokens`、`lint` 和类型检查通过，尺寸在 1440、1280、1100 三档用无头浏览器实测。GitHub Actions 在本提交有两处失败：`validate` 作业的「全部测试（共享清单，去重执行）」，以及 Windows 安装引擎作业的「验证真实文件锁、ACL 和安装引擎」。前者与本批无关，原因见 5.6；后者的原因没有查过，后续提交的同一作业已通过，本批只改了四个页面的模板和样式。本批做过独立复核，复核指出的骨架偏差由 B5-2a 修正（依据是 B5-2a 的提交记录，复核原文本文档没有收录）。
- **遗留事项**　复核指出的偏差在本批尚未修正，清单见 5.4 的「实际修改范围」。

### 5.4 B5-2a · 骨架尺寸修正、响应式调整与结构测试

- **实施目标**　修正 B5-2 复核指出的骨架与真实内容的尺寸偏差，让骨架在窄屏下跟随真实内容的断点，并用测试守住骨架结构。
- **实际修改范围**　同样四个文件，另加 `scripts/test-page-load-states.ts`（新增四组模板结构断言）。
  - **目标页**：骨架卡从三行补到四行文字，页脚按钮按 Element Plus 默认的 32px 对齐，张数从三张改为两张。单卡骨架高 219，真实的手工记录卡高 218.2。两张骨架共 453，三张共 687，真实的空状态高 293：画两张，加载后落到空态时高度减少 160；画三张会减少 394。真实的「两张结果」页高 477，两张骨架只比它矮 24。带来源的真实卡高 244.2，带来源和最近进展的真实卡高 268，骨架只对齐最常见的手工记录卡。
  - **成长总览**：领域入口从三个改为四个，与 `domains` 的条数一致；补上页脚占位；分区标题占位从 `span` 改成 `div`，避开 ≤540 下的隐藏规则；数字注释改用 `<p>`，跟随真实断点。骨架区高 1582，正常数据高 1613，相差 2%。
  - **阶段总结**：骨架行的每一段改用真实行的行盒，标签从两枚加到三枚，行高由内容决定，不再写死。标题条的宽度从行宽的 56% 改为 40%（真实标题约占 39%），因为 56% 会把三枚标签挤到第二行。调整后多栏下的骨架行高 153.1，常规真实行高 157.7；调整前骨架行高 175.1，比常规真实行高约 17。单栏下骨架行高 153.1，调整前后相同。
  - **用户管理**：骨架的时间格加上 `.time`，操作格包进 `.row-actions`，让 ≤1080 和 ≤820 的真实规则同样作用于骨架行。820px 宽时骨架行高 98，真实行高 100。
- **对应提交**　`e93facbb`。
- **验收状态**　已合并到 `main`。提交记录写明相关页面专项、`check:sfc`、`check:tokens`、`check:privacy`、`lint` 和类型检查通过，十项变异（删骨架分支、少画行、少画入口、删页脚、标题改回 `span`、写死高度等）都能被测试拦住。GitHub Actions 在「全部测试（共享清单，去重执行）」失败，与本批无关，原因见 5.6。独立复核的记录本文档没有收录。
- **遗留事项**
  - 成长总览的骨架画的是正常数据的整页结构。读取失败时页面只剩标题和错误提示；空数据时主视觉、数字、领域入口和页脚仍在，但各分区的列表位置只有一行提示。这两种状态都比骨架矮，加载完成后页面高度仍会缩短。具体的高度差没有记录在案。
  - 目标页的骨架只对齐手工记录卡。真实内容是带来源或带最近进展的卡时，加载后卡片会变高。
  - 阶段总结多栏下的骨架行比常规真实行矮 4.6。
  - 结构测试的盲区和格式敏感点见 5.6。

### 5.5 B5-3 第一阶段 · 圆角令牌化与结构测试工具抽取

- **实施目标**　把骨架样式里的字面量圆角换成令牌，并把读取模板结构的测试工具抽到公共文件。本阶段不改 DOM、布局和尺寸，也不抽取视觉骨架组件。B5-3 只完成了第一阶段。
- **实际修改范围**　七个文件。
  - `app/assets/css/main.css`：在 `:root` 新增 `--radius-pill: 999px`。
  - 四个页面的骨架规则里，七处字面量圆角换成令牌：目标页和成长总览的 `.sk-button`、成长总览的 `.sk-domain-icon`、用户管理的 `.sk-avatar` 改用 `var(--radius-sm)`（8px）；阶段总结和成长总览的 `.sk-chip`、用户管理的 `.sk-pill` 改用 `var(--radius-pill)`（999px）。
  - 新增 `scripts/lib/skeleton-assert.ts`，提供读取模板 AST、按类名和指令取值、断言加载分支的工具。四个页面各自的断言仍留在 `scripts/test-page-load-states.ts`。
- **对应提交**　`7c5f4f1a`。
- **验收状态**　已合并到 `main`，有条件通过独立复核（2026-12-07）。条件与 UI 代码无关，是全量测试自 `a6f18180` 起失败，见 5.6。
  - 圆角令牌：`--radius-sm` 和 `--radius-pill` 都只在 `main.css` 的 `:root` 定义一次，全仓库没有第二处定义，`main.css` 由 Nuxt 全局加载。
  - 布局尺寸：提交记录写明四个页面在 1440、1100、1000、821、820、540 六档宽度下，改前改后共 1104 项尺寸测量逐项一致。独立复核没有重做页面级测量，做法是用真实的 `:root` 和七条骨架规则在浏览器里对比令牌写法与字面量写法，七条规则乘六档宽度共 42 组，计算后的圆角和盒尺寸全部一致。圆角本身不参与布局，所以只要变量取值与原字面量相同，尺寸就不会变。
  - 测试保护：抽取前后断言总数相同。独立复核在隔离副本里重做了十项变异，全部被拦住；给 `domains` 数组加 `as const`、重排 CSS 空白，都不会误报。
  - 工程检查：`test:page-load-states`、`test:goals-page`、`test:snapshot-page-races`、`test:empty-state`、`check:sfc`、`check:tokens`、`check:privacy`、`check:tests`、`lint` 通过。GitHub Actions 的类型检查、隐私门禁、样式契约门禁、ESLint、生产构建、OpenAPI 契约、全新 clone 安装和 Windows 安装引擎各步骤通过，只有「全部测试（共享清单，去重执行）」失败。
- **遗留事项**
  - 骨架里还有三处圆角没有令牌化：成长总览的 `.sk-art`（10px）、`.sk-stat-value`（6px）、`.sk-h3`（4px）。前两处有现成的令牌（`--radius`、`--radius-xs`），4px 没有对应的令牌。
  - `check:tokens` 不检查圆角。
  - 结构测试的盲区和格式敏感点见 5.6。

### 5.6 跨批次的遗留与已知问题

- **结构测试的盲区。** `scripts/test-page-load-states.ts` 里的骨架结构断言只看模板结构和几条样式的原文，下面这些改动不会被它发现：
  - 目标页页脚高度的检查用 `height: 32px` 做文本匹配，写成 `min-height: 32px` 也能通过。
  - 用户管理页检查「≤820 隐藏时间格」「≤820 操作格整行」两条规则是否存在，但不检查它们是否写在 ≤820 的媒体查询里。挪进一个永不生效的媒体查询也能通过。
  - 阶段总结只检查第一条 `.snap-row.is-skeleton` 规则里有没有写死高度，在第二条同名规则里写死不会被发现。
  - 骨架分支外面再套一层永远不成立的条件，测试不会发现。
- **结构测试的格式敏感点。** 下面两种格式变化会让测试失败或报错，但骨架本身没有问题：
  - `const domains = [...]` 结尾的 `]` 必须顶格写，否则测试直接抛出类型错误，没有说明信息。
  - `v-if` 的表达式按原文整串比较，引号内多出空格（例如 `v-if=" loading "`）会判定为找不到加载分支。
- **全量测试失败（不属于 B5）。** GitHub Actions 的全量测试从 `a6f18180` 起一直失败，失败的是 `scripts/test-private-channel-history-db.ts` 第 51 行的断言：私聊历史里平台消息 ID 为空的用户消息，原文应被保留。`a6f18180` 是「统一公开历史投影」的代码提交，它新增的 `server/utils/public-chat-history.ts` 规定：私聊里平台消息 ID 为空的用户消息，内容显示为不可用。这条规则与该测试的断言相反，两者只能改其中一个，属于需要项目主人决定的问题。B5-2、B5-2a 和 B5-3 的提交都在 `a6f18180` 之后，它们自己的 GitHub Actions 运行都因这一项失败。在不含 B5-3 改动的基准提交 `e93facbb` 上本地运行，同样在这一行失败。CI 的日志需要登录才能查看，「之前几次失败也是这一条」是根据失败的步骤和本地复现推断的。
- **真实使用验收。** 五个批次都只做了无头浏览器实测和脚本级测试，Electron 窗口、读屏软件和项目主人的实际走查都没有记录。
- **B5 系列完成不等于 UI 改造结束。** 本计划第 1–4 节列出的其他页面和放行条件仍然有效，是否继续以及下一批做什么由项目主人决定。
