# 5B-4 M4 正式 CI 接线候选三个遗留问题定向调查报告（修订版）

- **调查日期**：2026-12-23
- **修订说明**：依据初步独立复核意见，补充修订 R2 Job 级三键合同偏差（含 `environment` / `env` / `timeout-minutes` 完整偏差分析，撤回直接倾向批准方案 A 的表述）、R3 对照 `v0.6 §7.2` 宿主独立监督的冻结合同阻断项认定，以及依据 `v0.6 §7.1` 的 M4 阶段准入前置条件核查。
- **调查范围**：R1（GitHub Environment 保护规则）、R2（Job 级配置合同偏差与 348 分钟超时）、R3（Runner 失响应时的宿主独立监督要求与清理保证）、M4 阶段准入前置条件
- **仓库与分支**：`is0612/yiling-space` / `main`
- **当前候选 HEAD**：`22ce13650b8cb659839ab5762b13210f5559e94a`（短 SHA `22ce1365`）
- **执行边界**：只读调查与报告修订，未修改源码、工作流、冻结合同 `5B-4 v0.6` 或上游合同 `5B v0.4`，未推送提交，未运行正式 M4 CI。

---

## 1. 当前候选基准

| 项目 | 实测结果 | 备注 |
| --- | --- | --- |
| 仓库 / 远端 | `origin` → `https://github.com/is0612/yiling-space.git` | `git remote -v` 核实 |
| 当前分支 | `main`（跟踪 `origin/main`） | `git status -sb` 输出 `## main...origin/main` |
| HEAD SHA | `22ce13650b8cb659839ab5762b13210f5559e94a` | 与任务书指定候选一致 |
| 工作区状态 | 干净（除本调查报告外无未提交改动） | 保留当前候选，不提交、不推送 |
| 领先远端提交数 | **0 个提交**（本地 `origin/main` 与 `origin/HEAD` 均已指向 `22ce1365`） | **与任务书所写“领先远端 4 个提交”存在差异**，见下说明 |
| M4 工作流文件 | `.github/workflows/b32-5b4-main.yml`（76 行，3,830 字节） | 修改时间 `2026/12/23 14:48:22` |
| 原 N5 工作流文件 | `.github/workflows/phase-0-validation.yml`（11,539 字节） | 保持原样，仅 `name`、`runs-on`、`steps` 三键 |
| 包命令 | `package.json:365`：`"check:b32-5b4-docker": "node scripts/test-b32-5b4-docker.mjs"` | 无参入口 |

**前提偏差说明（仅记录事实）**：
1. `git rev-list --left-right --count origin/main...HEAD` 返回 `0  0`，本地 `origin/main` 已指向 `22ce1365`。近期 4 个提交为 `9c2c1143`、`697e46d6`、`90900f78`、`22ce1365`。因本次未联网执行 `git fetch`/`git ls-remote`，仅确认本地远端跟踪引用状态；建议项目主人在 GitHub 网页确认远端 `main` 实际 HEAD 及是否已触发任何运行。
2. `docs/development/PROJECT_PROGRESS.md:5` 描述“临时证据在 `RUNNER_TEMP` 外独立目录”，但实际代码 `scripts/test-b32-5b4-docker.mjs:962–967` 使用 `mkdtempSync(path.join(realBase, 'b5-m4-'))` 在 `RUNNER_TEMP` 下（并断言不在仓库工作区 `cwd` 下）创建独占目录，并在 `finally` 中 `rmSync(claim.dir, { recursive: true, force: true })` 删除（L1016）。后续顺手勘误文档表述即可，不影响本次三项遗留问题认定。

---

## 2. R1：GitHub Environment `b32-5b4-main` 保护规则核查

### 2.1 当前代码与文档实测（已核实）
- `.github/workflows/b32-5b4-main.yml:11` 声明 `environment: b32-5b4-main`，L13–14 仅绑定 `B5_M4_APPROVED_SHA: ${{ vars.B5_M4_APPROVED_SHA }}`。
- `scripts/test-b32-5b4-docker.mjs:154–166` 的 `m4Context()` 只校验环境变量 `CI`、`GITHUB_ACTIONS`、`GITHUB_REPOSITORY`、`GITHUB_EVENT_NAME`、`GITHUB_REF`、`GITHUB_JOB`、`GITHUB_WORKFLOW_REF`、`GITHUB_SHA`、`GITHUB_RUN_ID`、`GITHUB_RUN_ATTEMPT`、`B5_M4_APPROVED_SHA === env.GITHUB_SHA` 及派生标签 `B5_M4_BATCH`。**代码只能验证变量一致，不能证明人工审批真正发生。**
- `scripts/test-b3-2-migration-isolation.mjs:446–449` 守卫仅断言 YAML 文本中包含 `environment: "b32-5b4-main"` 和 `vars.B5_M4_APPROVED_SHA`。
- 仓库内多份文档（如 `docs/security.md`、`docs/development/PROJECT_PROGRESS.md:14` 提及公开 Actions `#1768`）均按公开仓库口径管理。

### 2.2 官方文档规则确认（已核实）
依据 GitHub Docs（[Deployments and environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)、[Managing environments for deployment](https://docs.github.com/actions/deployment/targeting-different-environments/using-environments-for-deployment)）：
1. **自动创建无保护环境风险**：任何能编辑工作流的人都可以通过 YAML 引用自动创建新环境；若环境未预先在仓库 Settings 中创建，**自动创建的环境没有任何保护规则或 secrets**。只有仓库管理员可以配置保护规则。
2. **Required reviewers 可用性与套餐/可见性矩阵**：
   - **公开仓库**：所有现行 GitHub 套餐（Free / Pro / Team / Enterprise）均支持 Environments、Required reviewers（最多 6 人/团队）、Prevent self-review、Wait timer、Deployment branches and tags、取消管理员绕过（Allow administrators to bypass）。
   - **私有仓库**：GitHub Free 不支持配置环境；GitHub Pro / Team 可创建环境并配置部署分支限制与变量，但 **Required reviewers、Wait timer、管理员绕过限制及自定义规则仅限公开仓库**。私有仓库如需 Required reviewers，需要 GitHub Enterprise。
3. **部署分支限制**：支持配置 `Selected branches and tags`，仅允许匹配 `GITHUB_REF` 的 `main` 分支部署（`refs/heads/main`）。
4. **单人仓库自审注意**：若开启 `Prevent self-review`，触发 push 的提交者无法自行批准；若仅有项目主人一人维护且需本人审批，需关闭 `Prevent self-review` 或指定第二位有至少 read 权限的审查者。

### 2.3 无法访问 / 待核实项
本调查环境无 GitHub 管理员凭证，无法直接访问 `is0612/yiling-space` 的 **Settings → Environments** 页面；此前只读 API 查询返回 HTTP 403。因此以下状态**无法确认**：
- `b32-5b4-main` 环境当前是否已创建。
- 仓库当前实际可见性（`public` 或 `private`）及账号套餐。
- 是否已配置 Required reviewers 及具体审查者列表。
- 是否已配置部署分支限制为仅 `main`。
- 是否已取消管理员绕过保护规则（或按项目要求保留）。
- 是否已在环境或仓库中配置 `vars.B5_M4_APPROVED_SHA`。

### 2.4 R1 结论与替代方案
- **当前实际保护状态**：**未核实（按未生效处理）**。YAML 声明 `environment: b32-5b4-main` 不等于审批门禁已生效。
- **缺失的配置 / 待主人操作**：由项目主人登录 GitHub `is0612/yiling-space` → **Settings → Environments** 手动核实或创建 `b32-5b4-main`，确认 Required reviewers 可用且已启用、部署分支限制为仅 `main`，并在每次获批运行时同步绑定 `vars.B5_M4_APPROVED_SHA`。
- **替代方案（仅当仓库为私有且套餐不支持 Required reviewers 时）**：改用 `workflow_dispatch` 手动触发并在外部完成书面审批（会改变“仅 `main` push 触发”范围，须项目主人另行裁定并同步修改工作流与隔离守卫）；或保持公开仓库使用 Free/Pro/Team 的原生 Required reviewers。
- **是否具备正式运行条件**：**否**。在项目主人提供 Settings 截图或已认证 API 核实结果前，禁止依赖自动创建环境运行正式 M4。

---

## 3. R2：Job 级配置合同偏差与 348 分钟超时分析

### 3.1 冻结三键限制与当前 M4 工作流的完整偏差对照（已核实）
- **冻结条款依据**：`5B-4 v0.6` §7.2（L332）与 §8.2 第 8 项（L422）明确规定：
  > “N5 job 只允许 `name`、`runs-on`、`steps` 三键，不增加 `timeout-minutes`。只用内部 watchdog 限制 Runner 生命周期，N5 串行预算和平台上限分开核对（§7.2）。”
- **实际键集对照**：

| 工作流文件 | Job 标识 | 实际 Job 级键集合 | 相对 `v0.6 §8.2` 三键限制的偏差 |
| --- | --- | --- | --- |
| `.github/workflows/phase-0-validation.yml`（原 N5） | `n5-disposable-docker` | `name`、`runs-on`、`steps`（共 3 键） | **无偏差**（符合冻结约束） |
| `.github/workflows/b32-5b4-main.yml`（M4 候选） | `n5-disposable-docker` | `name`、`runs-on`、`environment`、`timeout-minutes`、`env`、`steps`（共 6 键） | **新增 3 个 Job 级配置键**，见下逐项拆解 |

- **三项新增 Job 级配置逐项偏差分析**：
  1. **`environment: b32-5b4-main`（L11）**：
     - **用途**：用于承接 GitHub Environment 人工审批与分支部署限制。
     - **合同偏差**：超出 `v0.6 §8.2` 三键限制；且如 R1 所述，YAML 声明本身不证明审批已生效。同时，新增独立工作流与独立 job 实例本身已涉及对 `v0.6 §3.2、§8` 的窄范围偏差（`2026-12-23-5B-4-M3-M4接续任务书.md:56`）。
  2. **`env: { B5_M4_APPROVED_SHA: ${{ vars.B5_M4_APPROVED_SHA }} }`（L13–14）**：
     - **用途**：将仓库/环境变量传入 Runner，由 `m4Context()`（`test-b32-5b4-docker.mjs:161–162`）核对 `B5_M4_APPROVED_SHA === GITHUB_SHA`。
     - **合同偏差**：超出 `v0.6 §8.2` 三键限制；且依据 `v0.6 §7.1`（L321），“环境字段只用于上下文一致性检查，不作为授权来源”。`env` 注入仅是上下文绑定手段，不能替代受控发布授权。
  3. **`timeout-minutes: 348`（L12，及配套 step 级 `5 / 323 / 5`）**：
     - **来源与测算依据**：`15（N5 前序候选） + 5（镜像拉取 L35） + 323（M4 Runner L46，对应 `m4Budget = 40 × 480s + 180s = 19,380s`） + 5（同 VM 最终清理 L50） = 348 分钟`，相对平台 360 分钟硬上限余 12 分钟（`2026-12-23-5B-4-M3-M4接续任务书.md:64–73`）。
     - **历史实测对照**（`docs/development/PROJECT_PROGRESS.md:13–14`）：N5 历史公开 run `#1768`（`51137059714`）实耗 `454 秒`（7 分 34 秒）；本地 M2（4 例）合计 `64.295 秒`（最慢 `18.218 秒`）；M3（36 例）合计 `885.495 秒`（最慢 `33.457 秒`）；两批向量最慢 `98.399 秒`。历史实测简单相加约 **25 分钟**，348 分钟约为实测总和的 **14 倍**。
     - **合同偏差**：不仅超出 `v0.6 §8.2`“不增加 `timeout-minutes`”的冻结限制，而且直接沿用了 X4 明确限定为“仅作测量候选、不得直接作为正式 CI 上限”的单实例 480 秒推导值（`M0 项目主人正式裁定记录.md:35`）。
- **守卫固化现状**：`scripts/test-b3-2-migration-isolation.mjs:442,446–449,465–473,481` 已将上述 **6 键结构**及 `348 / 5 / 323 / 5` 硬编码为正向断言与变异拒绝用例。因此当前候选已将未经正式批准的三项 Job 级配置偏差固化进了守卫测试中。

### 3.2 超时时 GitHub Actions 与 Runner 的实际行为（官方文档确认）
依据 GitHub Docs（[Actions limits](https://docs.github.com/en/actions/reference/limits)、[Workflow cancellation reference](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-cancellation)）：
1. GitHub-hosted runner 平台默认硬上限为 **6 小时（360 分钟）**；达到 `timeout-minutes` 或 360 分钟后，平台终止/取消作业。
2. 触发取消时，服务端重新评估未完成步骤的 `if` 条件：`if: always()` 步骤会继续评估为 `true` 并执行。
3. 对被取消步骤，Runner 先向入口进程发送 `SIGINT`（最多等 `7,500 ms`），再发送 `SIGTERM`（最多等 `2,500 ms`），仍未退出则强制杀死进程树。
4. **5 分钟取消超时**：取消流程超过 **5 分钟**后，服务端会强制终止所有仍在运行的被取消作业和步骤。
5. 对清理与证据的影响：达到 `348 分钟` 时，若 Runner 步骤在取消窗口内退出，同 job 的 `if: always()` 清理步骤（上限 5 分钟）有机会按 `yiling.b5.batch` 删除残留容器和网络；但若原步骤卡死或 Docker daemon 无响应超过 5 分钟，清理步骤会被强制中止，清理证据缺失，按 `v0.6 §7.2` 须判失败。

### 3.3 R2 结论与待裁定选项（不预先批准任何方案）
- **当前状态**：**存在 3 项未获正式批准的 Job 级合同偏差**（`environment`、`env`、`timeout-minutes: 348` 均超出 `v0.6 §8.2` 三键限制，且 `348 / 323` 沿用了 X4 测量候选值）。本次调查**不直接批准**保留 348 分钟或任何偏差方案，仅提交完整偏差清单供项目主人与 ChatGPT 独立复核裁定：
  - **待裁定项 2A（三键限制豁免范围）**：是否书面批准独立 M4 工作流 `.github/workflows/b32-5b4-main.yml` 豁免 `v0.6 §8.2` 三键限制，允许新增 `environment`、`env` 与（如保留）`timeout-minutes`，同时保持原 N5 工作流 `.github/workflows/phase-0-validation.yml` 严格遵守三键约束。
  - **待裁定项 2B（超时数值处置，二选一或另定）**：
    - *备选 1（保留 348/5/323/5 作为平台安全阀）*：书面明确其仅作防止异常挂死的平台安全阀、非 X4 正式性能合同上限，并同步豁免 `v0.6 §8.2` 该项限制（无需修改 YAML/Runner/守卫代码）。
    - *备选 2（按 M2/M3 与 N5 实测重算并收紧，或移除 Job 级 `timeout-minutes`）*：依据历史实测（约 25 分钟）加明确安全余量由项目主人重新核定 M4 预算，或移除 Job 级 `timeout-minutes` 仅留 Runner 内部单调时钟控制；选择此项须同步修改 `b32-5b4-main.yml`、`scripts/test-b32-5b4-docker.mjs:904` 及 `scripts/test-b3-2-migration-isolation.mjs`。

---

## 4. R3：Runner 失响应时的宿主独立监督要求与清理保证

### 4.1 冻结合同要求与 GitHub-hosted VM 生命周期的本质差异
- **冻结合同 `5B-4 v0.6 §7.2` 原文要求**：
  - L332：“Runner 内部执行硬上限从本入口启动至退出，由其单调时钟和独立监督控制。”
  - L350：“**宿主独立监督在 Runner 失响应时按原标签及完整 ID 销毁并核消失，平台中断导致缺证仍判失败。**”
- **GitHub-hosted Runner 生命周期（官方文档确认）**：
  - 依据 GitHub Docs（[GitHub-hosted runners](https://docs.github.com/en/actions/concepts/runners/github-hosted-runners)），除单核 runner 外，每个标准 GitHub-hosted runner（含 `ubuntu-latest`）都是全新的一次性 VM，作业结束后由平台废弃回收，残留容器、网络和 `RUNNER_TEMP` 临时证据不会跨作业持久化到其他工作流或租户。
  - **平台限制**：GitHub 公开文档**不提供** VM 销毁的固定最大时间 SLA，也不提供供外部按原标签/完整 ID 核验容器已消失的查询接口。
- **核心合规认定**：**GitHub-hosted VM 自动回收不能等同于 `v0.6 §7.2` 要求的“宿主独立监督”。** 自动回收只能提供事后的租户/作业间状态隔离，**不能**在 Runner 失响应时执行“按原标签及完整 ID 销毁并核消失”的主动监督与可验证取证动作。**不得擅自将 VM 回收认定为 `v0.6 §7.2` 的等价替代。**

### 4.2 六类运行情况与清理行为矩阵

| 运行情况 | Runner 内部 `finally` (`rmSync`) | 同 job `if: always()` 标签清理与复核 | 平台 VM 销毁行为 | 对 `v0.6 §7.2` 的满足度与残余风险 |
| --- | --- | --- | --- | --- |
| 1. 正常成功结束 | 执行，删除 `RUNNER_TEMP/b5-m4-*` | 执行，按 `yiling.b5.batch` 检查容器与网络为 0 | 作业结束后销毁 | 完整实证；满足清理核验 |
| 2. 测试失败（非零退出） | 执行，删除 `RUNNER_TEMP/b5-m4-*` | 执行，强制删除同批容器/网络并复核为 0 | 作业结束后销毁 | 依赖 Docker daemon 可响应；正常情况有确定证据 |
| 3. Job 超时（348 分钟） | 可能执行（若进程响应 `SIGINT`/`SIGTERM`） | 服务端重算 `if: always()`，获执行机会（上限 5 分钟） | 强制终止后销毁 | 若原步骤卡死/daemon 阻塞超过取消窗口，清理证据缺失 |
| 4. 用户主动取消 | 可能执行（取决于进程树退出时机） | 服务端重算 `if: always()`，获执行机会（上限 5 分钟） | 取消结束后销毁 | 同上；有条件满足 |
| 5. Runner 进程失响应（卡死/崩溃/OOM/失联） | **不保证执行** | **无法执行**（与失响应进程同处 Runner 控制下） | 最终由平台超时回收并销毁 | **不满足 §7.2**：无宿主独立监督，无按标签/ID 销毁核验 |
| 6. VM 或宿主基础设施异常 | **无法执行** | **无法执行** | 由云平台编排层销毁/下线受损 VM | **不满足 §7.2**：无实时证明，按 §7.2 缺证判失败 |

### 4.3 是否存在符合冻结要求的实现方式分析
1. **跨 job 清理（GitHub-hosted）**：**不可行**。独立的 GitHub-hosted job 调度在另一台全新 VM 上，无法访问原 VM 的 Docker daemon 或文件系统。
2. **同 VM 内独立于 Runner 进程的后台监督进程（如在 Runner 步骤前启动独立 watchdog 守护进程/systemd 单元，直接监听 Runner PID 与绝对截止并调用本机 Docker socket 按 `yiling.b5.batch` 清理）**：
   - **能力边界**：仅能部分覆盖情况 5 中“Node Runner 进程本身卡死/崩溃，但 VM、OS 与 Docker daemon 仍存活且未被平台 5 分钟取消超时或 360 分钟硬上限强杀”的子集；**无法覆盖** GitHub Actions Runner 代理本身失联被平台强拆、Docker daemon 挂死或情况 6（VM 异常）。
   - **治理约束**：引入额外宿主监督进程/脚本会改变已冻结文件边界与宿主执行模型（且需对照 `M2 一次性最小整改方案 v0.2` L89“不得为证明无残留新增未经批准的宿主守护进程”的审慎原则），须先另行提交设计并获批准。
3. **自托管 Runner（self-hosted runner）+ 外部独立宿主监督**：
   - 理论上可实现独立于 Runner 进程的同宿主监控与按 ID/标签销毁核验，但会彻底改变当前托管 CI 路线，引入持久化主机维护与新的隔离风险，超出最小改动范围。

### 4.4 R3 结论：明确标记为【冻结合同阻断项】
- **阻断项认定**：在当前纯 GitHub-hosted runner 方案下，**无法完全实现 `v0.6 §7.2` 要求的“宿主独立监督在 Runner 失响应时按原标签及完整 ID 销毁并核消失”**，且 GitHub-hosted VM 自动回收**不能**作为其等价替代。此项明确标记为 **M4 正式运行的冻结合同阻断项**。
- **解除阻断的合法路径（仅二选一，均须项目主人书面裁定并经 ChatGPT 独立验收）**：
  - **路径 1（合同/偏差裁定）**：由项目主人明确书面批准对 `v0.6 §7.2` 在托管 CI（M4）场景下的窄范围豁免/修订——承认托管 CI 无法部署 VM 外宿主独立监督，规定极端失响应/VM 异常一律按缺证判失败，不将 VM 销毁宣称为实时核验。
  - **路径 2（工程补齐）**：若坚持不豁免 §7.2，则暂停纯托管 CI 接线，另行提交受控监督方案（例如经专项审批的同 VM 独立监督进程设计以覆盖 Runner 进程级失响应，或迁移至具备外部宿主监督的专用执行环境）。

---

## 5. M4 阶段准入前置条件核查（对照 `v0.6 §7.1`）

依据冻结方案 `5B-4 v0.6 §7.1`（L314、L318、L321–322）：
> “M4 先在受控发布流程核实 **M1–M3 独立验收**、**书面接线授权**、**获准执行的工作流版本与运行范围**、**X5** 及 **预算**，再开放无参入口。开通 M4 全量调用的准入规则与守卫、package、N5 步骤同批审查……环境字段只用于上下文一致性检查，不作为授权来源。”

逐项核对当前实际满足状态：

| 前置准入条件（`v0.6 §7.1`） | 当前核实状态 | 依据与缺口说明 |
| --- | --- | --- |
| 1. M1 独立验收 | **已满足** | M1 已由项目主人关闭，上游清单与验收回执摘要已留存（`PROJECT_PROGRESS.md:42–43, 55`）。 |
| 2. M2 独立验收 | **已满足** | M2 正式四实例测量及 R07 独立恢复签收完成，最终独立验收通过（`PROJECT_PROGRESS.md:31, 51`）。 |
| 3. M3 独立验收 | **已满足** | 2026-12-23 M3 第二次正式测量 36/36 通过独立技术复核、恢复签收与项目主人正式验收，验收回执 SHA-256 `e724f810753beb83a4e51c9d364d3f15f414d6c4bcd9bc13db41170bdcc9381b`（`PROJECT_PROGRESS.md:3`）。 |
| 4. X5 适用性与证据边界 | **已选择口径，待随 M4 同批复核** | 项目主人已选择 X5-A（本地 M1–M3 正式取证归档，M4 为独立 40 例 CI 回归仅发脱敏摘要）；当前代码在 `RUNNER_TEMP/b5-m4-*` 运行并销毁，未上传 Artifact。 |
| 5. 书面接线与正式执行授权 | **未满足（阻断）** | 项目主人目前仅批准“准备首轮 `main` push 接线候选方案”（`2026-12-23-5B-4-M3-M4接续任务书.md:54`），**尚未签发正式 M4 推送与运行的书面授权**。 |
| 6. 获准执行的工作流版本与运行范围 | **未满足（阻断）** | R1（`b32-5b4-main` 保护规则未核实）、R2（Job 级 3 项新增键超出 `v0.6 §8.2` 三键限制）均未完成书面核准。 |
| 7. M4 正式预算与 §7.2 监督要求 | **未满足（阻断）** | R2（348/323 分钟仍为 X4 测量候选值）与 R3（`v0.6 §7.2` 宿主独立监督阻断项）均未闭环。 |

**阶段准入结论**：M1、M2、M3 独立验收前提已满足，**当前仅允许准备 CI 接线候选与离线验证，严禁据此启动正式 M4 CI 运行**；在完成书面授权、R1 实证、R2 偏差裁定、R3 合同阻断项处置以及 ChatGPT 独立验收前，M4 正式运行门禁保持关闭。

---

## 6. 综合结论（按证据属性分类）

| 分类 | 内容 |
| --- | --- |
| **已实测 / 本地核实** | 1. 本地 HEAD 与 `origin/main` 均指向 `22ce1365`，工作区干净（与任务书“领先 4 提交”描述不符）。<br>2. `.github/workflows/b32-5b4-main.yml` 仅限 `main` push，但 Job 级实际包含 **6 键**（新增 `environment`、`env`、`timeout-minutes: 348`），超出 `v0.6 §8.2` 三键限制；原 N5 `.github/workflows/phase-0-validation.yml` 保持 3 键未改动。<br>3. `m4Budget` 固定 323 分钟，临时证据在 `RUNNER_TEMP/b5-m4-*`（工作区 `cwd` 外）创建并在 `finally` 删除。<br>4. `m4Context()` 与隔离守卫均无法证明 GitHub 端审批规则已真实生效。<br>5. M1、M2、M3 独立验收记录已在 `PROJECT_PROGRESS.md` 闭环，但 M4 正式执行书面授权尚未签发。 |
| **官方文档确认** | 1. 工作流首次引用不存在的 Environment 会自动创建且无任何保护规则。<br>2. Free/Pro/Team 套餐下 Required reviewers 仅限公开仓库；私有仓库需 Enterprise。<br>3. GitHub-hosted runner 默认 job 硬上限 360 分钟；取消时 `if: always()` 会继续执行，强制终止窗口 5 分钟。<br>4. 标准 `ubuntu-latest` 为一次性 VM，作业结束后回收，但不提供销毁 SLA 或外部按标签/ID 核验接口。 |
| **冻结合同阻断项** | 1. **R1（保护规则未核实）**：禁止在未确认 `b32-5b4-main` 实际保护规则生效前运行。<br>2. **R2（Job 级三键偏差与预算未核准）**：`environment`、`env`、`timeout-minutes: 348` 均超出 `v0.6 §8.2` 三键限制，且 348/323 沿用 X4 测量候选值，未获正式书面裁定。<br>3. **R3（§7.2 宿主独立监督缺失）**：纯 GitHub-hosted runner 无法满足 `v0.6 §7.2`“宿主独立监督在 Runner 失响应时按原标签及完整 ID 销毁并核消失”，VM 自动回收**不能**视为等价替代。<br>4. **M4 准入（§7.1 正式授权缺失）**：尚未取得正式 M4 执行的书面授权。 |
| **待项目主人裁定** | 1. 核实远端 `main` 当前实际 SHA 及仓库可见性/套餐；在 GitHub Settings 核实或配置 `b32-5b4-main` 的 Required reviewers、仅 `main` 分支限制及 `vars.B5_M4_APPROVED_SHA`。<br>2. 对 R2 三项新增 Job 级键（`environment`、`env`、`timeout-minutes`）及 348/323 分钟预算给出书面裁定（是否豁免独立工作流的三键限制，以及是否按实测重算预算）。<br>3. 对 R3 `v0.6 §7.2` 宿主独立监督阻断项给出书面裁定（选择路径 1 托管 CI 窄范围豁免，或选择路径 2 另行设计受控独立监督方案）。<br>4. 在上述阻断项与独立验收闭环后，另行签发正式 M4 书面接线与执行授权。 |
| **待实施** | 现阶段**不修改源码、工作流与冻结合同**。待项目主人裁定及 ChatGPT 独立验收后再按裁定执行最小必要改动（若保留现有 6 键与 348 分钟且豁免 §7.2，仅需补录裁定与勘误 `PROJECT_PROGRESS.md` 的 `RUNNER_TEMP` 描述；若收紧预算或新增独立监督，则同步修改对应工作流、Runner 与守卫文件）。 |
| **待 ChatGPT 独立验收** | 本修订报告及后续项目主人书面裁定、GitHub Environment 实际配置实证，均提交 **ChatGPT 独立验收**，未通过前不推送新提交、不启动正式 M4 CI。 |

---

## 7. 下一步建议（最小步骤）

1. **提交本修订报告等待 ChatGPT 最终独立验收**：确认 R1、R2（三键完整偏差）、R3（§7.2 冻结合同阻断项）及 M4 阶段准入核查无遗漏。
2. **项目主人核查与书面裁定**：
   - 在 GitHub 核实远端 `main` 状态、仓库可见性/套餐，并核实或配置 `b32-5b4-main` 保护规则（R1）；
   - 对 R2（`environment` / `env` / `timeout-minutes` 三项偏差及预算定值）与 R3（`v0.6 §7.2` 宿主独立监督阻断项）作出书面裁定。
3. **保持冻结与等待放行**：在所有阻断项闭环、项目主人签发正式 M4 书面授权并通过 ChatGPT 独立验收前，保持当前 `22ce1365` 候选不变，不修改源码与工作流、不推送提交、不运行正式 M4 CI。
