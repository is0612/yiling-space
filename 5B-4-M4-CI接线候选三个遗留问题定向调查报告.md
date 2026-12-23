# 5B-4 M4 正式 CI 接线候选三个遗留问题定向调查报告

- **调查日期**：2026-12-23
- **调查范围**：R1（GitHub Environment 保护规则）、R2（job 级 348 分钟超时）、R3（Runner 失响应时的独立宿主监督与清理保证）
- **仓库与分支**：`is0612/yiling-space` / `main`
- **当前候选 HEAD**：`22ce13650b8cb659839ab5762b13210f5559e94a`（短 SHA `22ce1365`）
- **执行边界**：只读调查，未推送提交、未运行正式 M4 CI、未修改冻结方案 `5B-4 v0.6` 或上游合同 `5B v0.4`、未修改 M2/M3 已验收代码。

---

## 1. 当前候选基准

| 项目 | 实测结果 | 备注 |
| --- | --- | --- |
| 仓库 / 远端 | `origin` → `https://github.com/is0612/yiling-space.git` | `git remote -v` 核实 |
| 当前分支 | `main`（跟踪 `origin/main`） | `git status -sb` 输出 `## main...origin/main` |
| HEAD SHA | `22ce13650b8cb659839ab5762b13210f5559e94a` | 与任务书指定候选一致 |
| 工作区状态 | 干净（本次调查新增本报告文件前无未提交改动） | 保留当前候选，不提交、不推送 |
| 领先远端提交数 | **0 个提交**（本地 `origin/main` 与 `origin/HEAD` 均已指向 `22ce1365`） | **与任务书所写“领先远端 4 个提交”存在差异**，见下说明 |
| M4 工作流文件 | `.github/workflows/b32-5b4-main.yml`（76 行，3,830 字节） | 修改时间 `2026/12/23 14:48:22` |
| 原 N5 工作流文件 | `.github/workflows/phase-0-validation.yml`（11,539 字节） | 保持原样，无 `timeout-minutes`、无 `environment` |
| 包命令 | `package.json:365`：`"check:b32-5b4-docker": "node scripts/test-b32-5b4-docker.mjs"` | 无参入口 |

**前提偏差说明（仅记录事实）**：
1. `git rev-list --left-right --count origin/main...HEAD` 返回 `0  0`，本地 `origin/main` 已指向 `22ce1365`。近期 4 个提交为 `9c2c1143`、`697e46d6`、`90900f78`、`22ce1365`。因本次未联网执行 `git fetch`/`git ls-remote`，仅确认本地远端跟踪引用状态；建议项目主人在 GitHub 网页确认远端 `main` 实际 HEAD 及是否已触发任何运行。
2. `docs/development/PROJECT_PROGRESS.md:5` 描述“临时证据在 `RUNNER_TEMP` 外独立目录”，但实际代码 `scripts/test-b32-5b4-docker.mjs:962–967` 使用 `mkdtempSync(path.join(realBase, 'b5-m4-'))` 在 `RUNNER_TEMP` 下（并断言不在仓库工作区 `cwd` 下）创建独占目录，并在 `finally` 中 `rmSync(claim.dir, { recursive: true, force: true })` 删除（L1016）。后续顺手勘误文档表述即可，不影响本次三项遗留问题裁定。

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

## 3. R2：job 级 348 分钟超时裁定

### 3.1 348 分钟的来源与测算依据（已核实）
- `.github/workflows/b32-5b4-main.yml`：
  - `jobs.n5-disposable-docker.timeout-minutes`: **348**（L12）
  - 镜像拉取步骤 `timeout-minutes`: **5**（L35）
  - M4 Runner 步骤 `timeout-minutes`: **323**（L46），对应 `scripts/test-b32-5b4-docker.mjs:904` 中 `m4Budget = { workerMs: 450000, attachMs: 465000, instanceMs: 480000, runnerMs: 19380000 }`（`40 × 480s + 180s = 19,380s = 323 min`）
  - 同 VM 最终清理步骤 `timeout-minutes`: **5**（L50）
- `docs/reviews/2026-12-23-5B-4-M3-M4接续任务书.md:64–73` 预算分解：
  `15（N5 前序与常规收尾候选） + 5（镜像准备） + 323（M4 Runner） + 5（独立失败清理候选） = 348 分钟`；相对 GitHub-hosted runner 平台上限 `360 分钟` 留出 `12 分钟` 平台余量。
- **历史实测对照**（`docs/development/PROJECT_PROGRESS.md:13–14`）：
  - N5 历史公开 run `#1768`（`51137059714`）总实耗：`454 秒`（7 分 34 秒）。
  - 本地 M2（4 例）宿主合计：`64.295 秒`（最慢 `18.218 秒`）；M3（36 例）合计：`885.495 秒`（最慢 `33.457 秒`）；两批向量最慢：`98.399 秒`。
  - 历史实测简单相加约 **25 分钟**，348 分钟约为实测总和的 **14 倍**。

### 3.2 与冻结合同及 X4 裁定的关系与偏差
- **X4 正式裁定**（`docs/reviews/2026-12-21-B3-2-第二阶段第五批5B-4-M0项目主人正式裁定记录.md:35`）：Worker 450 秒、attach 465 秒、单实例 480 秒等**仅作测量候选，不得直接作为正式 CI 上限启用**；M4 完整 40 实例须在 M2/M3 实测后单独测算并批准。
- **冻结方案 `5B-4 v0.6`**（§7.2 L332、§8.2 第 8 项 L422）：明确要求“N5 只保留 `name`、`runs-on`、`steps`，不加 `timeout-minutes`”。
- **实际偏差**：
  - 原 `.github/workflows/phase-0-validation.yml` 保持不变（符合约束）。
  - 新独立工作流 `.github/workflows/b32-5b4-main.yml` 新增了 job 级 `timeout-minutes: 348` 及 step 级 `5 / 323 / 5`，且 `scripts/test-b3-2-migration-isolation.mjs:442,447,469–473,481` 已将它们硬编码为守卫断言。这属于**尚未获得项目主人正式书面批准的候选偏差**，不能由技术调查报告擅自确认为正式合同约束。

### 3.3 超时时 GitHub Actions 与 Runner 的实际行为（官方文档确认）
依据 GitHub Docs（[Actions limits](https://docs.github.com/en/actions/reference/limits)、[Workflow cancellation reference](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-cancellation)）：
1. GitHub-hosted runner 平台默认硬上限为 **6 小时（360 分钟）**；达到 `timeout-minutes` 或 360 分钟后，平台终止/取消作业。
2. 触发取消时，服务端重新评估未完成步骤的 `if` 条件：`if: always()` 步骤会继续评估为 `true` 并执行。
3. 对被取消步骤，Runner 先向入口进程发送 `SIGINT`（最多等 `7,500 ms`），再发送 `SIGTERM`（最多等 `2,500 ms`），仍未退出则强制杀死进程树。
4. **5 分钟取消超时**：取消流程超过 **5 分钟**后，服务端会强制终止所有仍在运行的被取消作业和步骤。
5. 对清理与证据的影响：
   - 正常达到 `348 分钟` 时，Runner 步骤收到取消信号退出，随后 `if: always()` 清理步骤（自身 `timeout-minutes: 5`）有机会按 `yiling.b5.batch` 标签删除残留容器和网络。
   - **风险**：若 Runner 步骤在 5 分钟内未能退完或 Docker daemon 无响应，清理步骤会被平台强制中止，同 job 清理证据缺失，此时须判失败并依赖 VM 销毁兜底。

### 3.4 R2 结论与推荐最小修改方案
- **是否保留 348 分钟**：**技术上可作为防止异常挂死的平台级安全阀，但治理上必须由项目主人重新裁定**，不得把测量候选冒充为正式性能合同上限。
- **是否需要修改代码**：取决于项目主人选择：
  - **推荐方案 A（最小改动，推荐）**：项目主人书面批准将 `348 / 5 / 323 / 5` 明确定义为“首轮独立 M4 工作流的**安全阀上限**（非性能基线，且不改变原 N5 无 `timeout-minutes` 的冻结约束）”，并在进度记录中登记窄范围偏差。**无需改动 YAML、Runner 和守卫代码。**
  - **方案 B（收紧预算）**：依据 M2/M3 实测（约 16 分钟）加 N5 前序（约 8 分钟）及充足安全余量，由项目主人指定新的 M4 数值，同步修改 `b32-5b4-main.yml`（job/step）、`scripts/test-b32-5b4-docker.mjs:904`（`m4Budget`）和 `scripts/test-b3-2-migration-isolation.mjs`（对应断言）。

---

## 4. R3：Runner 失响应时的独立宿主监督与清理保证

### 4.1 GitHub-hosted Runner VM 生命周期（官方文档确认）
依据 GitHub Docs（[GitHub-hosted runners](https://docs.github.com/en/actions/concepts/runners/github-hosted-runners)）：
- 除单核 runner（运行于共享 VM 上的容器）外，每个标准 GitHub-hosted runner 都是**全新的一次性虚拟机（VM）**。`b32-5b4-main.yml:10` 使用 `ubuntu-latest`，属标准 GitHub-hosted Linux VM。
- 作业完成后该一次性 VM 会被废弃回收，后续作业获得全新的 VM 镜像，因此**残留容器、网络和 `RUNNER_TEMP` 临时证据不会跨作业持久化到其他工作流或租户**。
- **平台限制**：GitHub 公开文档**不提供** VM 销毁的固定最大时间 SLA，也不提供供外部验证原 VM 及其 Docker 资源已彻底移除的独立查询接口。

### 4.2 六类运行情况与清理行为矩阵

| 运行情况 | Runner 内部 `finally` (`rmSync`) | 同 job `if: always()` 标签清理与复核 | 平台 VM 销毁兜底 | 清理保证边界与残余风险 |
| --- | --- | --- | --- | --- |
| 1. 正常成功结束 | 执行，删除 `RUNNER_TEMP/b5-m4-*` | 执行，按 `yiling.b5.batch` 检查容器与网络为 0 | 作业结束后销毁 | 完整实证；最可靠路径 |
| 2. 测试失败（非零退出） | 执行，删除 `RUNNER_TEMP/b5-m4-*` | 执行，强制删除同批容器/网络并复核为 0 | 作业结束后销毁 | 依赖 Docker daemon 可响应；正常情况有确定证据 |
| 3. Job 超时（348 分钟） | 可能执行（若进程响应 `SIGINT`/`SIGTERM`） | 服务端重算 `if: always()`，获执行机会（上限 5 分钟） | 强制终止后销毁 | 若原步骤卡死/daemon 阻塞超过取消窗口，清理证据缺失 |
| 4. 用户主动取消 | 可能执行（取决于进程树退出时机） | 服务端重算 `if: always()`，获执行机会（上限 5 分钟） | 取消结束后销毁 | 同上；有条件安全 |
| 5. Runner 进程失响应（卡死/崩溃/OOM/失联） | **不保证执行** | **无法执行**（与失响应进程同处 Runner 控制下） | 最终由平台超时回收并销毁 | **无同 VM 实时销毁确认**，仅靠一次性 VM 销毁隔离 |
| 6. VM 或宿主基础设施异常 | **无法执行** | **无法执行** | 由云平台编排层销毁/下线受损 VM | **无实时证明**；按 v0.6 §7.2 缺证判失败 |

### 4.3 是否需要新增独立宿主监督
- **在 GitHub-hosted runner 边界内不可行**：工作流代码无法控制 VM 外部的宿主机；而新增一个独立的 GitHub-hosted cleanup job 会被调度到**另一台 VM**，无法访问原 VM 的 Docker daemon 或文件系统（`PROJECT_PROGRESS.md:5` 已准确指出这一限制）。
- 若要实现“独立于 Runner 进程的同宿主实时监督与销毁证明”，只能改用 self-hosted runner 或自定义托管基础设施，这会显著扩大 M4 变更面、引入新的持久化安全风险，且超出“最小实现”原则。

### 4.4 R3 结论与推荐最小处理方案
- **清理保证边界**：`if: always()` 仅保障情况 1–2 以及大部分可控的情况 3–4；**无法**保障情况 5–6 的同 VM 实时清理证据。
- **是否需要新增实现**：**不建议在 GitHub-hosted runner 上新增同 VM 独立监督或跨 job 假兜底。**
- **推荐最小处理方案**：保留现有三层防线（Runner `finally` 删临时目录 + `batchCleanup` + `if: always()` 按 `yiling.b5.batch` 标签强删复核），并由项目主人书面确认接受以下风险边界：
  - 正常/失败/可控超时：以同 job 清理复核为准，缺证判失败；
  - 极端 Runner 失响应 / VM 异常：接受一次性 GitHub-hosted VM 销毁作为最终状态隔离兜底，但该次运行**按缺证失败处理，不得宣称已实时核验容器销毁**。

---

## 5. 综合结论（按证据属性分类）

| 分类 | 内容 |
| --- | --- |
| **已实测 / 本地核实** | 1. 本地 HEAD 与 `origin/main` 均指向 `22ce1365`，工作区干净（与任务书“领先 4 提交”描述不符）。<br>2. `.github/workflows/b32-5b4-main.yml` 仅限 `main` push，无额外 job，原 N5 `.github/workflows/phase-0-validation.yml` 未改动。<br>3. `m4Budget` 固定 323 分钟，临时证据在 `RUNNER_TEMP/b5-m4-*`（工作区 `cwd` 外）创建并在 `finally` 删除。<br>4. `m4Context()` 与隔离守卫均无法证明 GitHub 端审批规则已真实生效。 |
| **官方文档确认** | 1. 工作流首次引用不存在的 Environment 会自动创建且无任何保护规则。<br>2. Free/Pro/Team 套餐下 Required reviewers 仅限公开仓库；私有仓库需 Enterprise。<br>3. GitHub-hosted runner 默认 job 硬上限 360 分钟；取消时 `if: always()` 会继续执行，强制终止窗口 5 分钟。<br>4. 标准 `ubuntu-latest` 为每次作业全新创建并在结束后销毁的一次性 VM，但不提供外部销毁 SLA 或实时核验接口。 |
| **设计建议** | 1. 不新增跨 job 清理，不引入 self-hosted 监督。<br>2. 优先采用方案 A（批准 348/5/323/5 作为平台安全阀，保留原 N5 不设 `timeout-minutes`）。 |
| **待项目主人裁定** | 1. R1：在 GitHub 核实并确认 `b32-5b4-main` 的可见性、套餐、Required reviewers、仅 `main` 分支限制及 `vars.B5_M4_APPROVED_SHA`。<br>2. R2：裁定保留 348 分钟作为安全阀（方案 A），或按实测重定值（方案 B）。<br>3. R3：书面确认是否接受“GitHub-hosted 一次性 VM 销毁兜底、极端缺证判失败”的边界。<br>4. 确认本地 `origin/main` 已在 `22ce1365` 的原因（是否此前已推送）。 |
| **待实施** | 若项目主人选择 R1 核实 + R2 方案 A + R3 接受边界：**无需修改源码与工作流**，仅需补录 `PROJECT_PROGRESS.md` 的 `RUNNER_TEMP` 表述勘误与三项裁定记录。若选择 R2 方案 B，则同步修改 `b32-5b4-main.yml`、`test-b32-5b4-docker.mjs`、`test-b3-2-migration-isolation.mjs` 3 个文件。 |
| **待 GPT 独立验收** | 待 GPT 周额度恢复后，复核本报告、项目主人三项裁定及 GitHub Environment 实际配置证据，再决定是否放行首次正式 M4 CI 运行。 |

---

## 6. 下一步建议（最小步骤）

1. **项目主人核查 GitHub 设置（阻断项，R1）**：确认 `is0612/yiling-space` 仓库可见性及远端 `main` 当前 SHA；创建或核实 `b32-5b4-main` 环境，启用 Required reviewers 与仅 `main` 分支限制。
2. **项目主人书面裁定（R2 + R3）**：明确选择 R2（方案 A 保留 348 分钟作为安全阀，或方案 B 指定新值）以及是否接受 R3 的一次性 VM 销毁边界。
3. **GPT 独立复核与交接**：将本报告与上述核查/裁定结果一并交给恢复额度后的 GPT 复核；在此之前保持 `22ce1365` 现状，不推送新提交、不启动正式 M4 CI。
