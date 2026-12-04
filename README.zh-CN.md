<p align="right">
  <a href="README.md">English</a> · <strong>简体中文</strong>
</p>

<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="LLM Test Studio 是面向 LLM 服务商、AI 网关与私有化部署的本地优先渠道验收与基准测试平台">
</p>

<p align="center">
  <strong>面向 LLM 服务商、AI 网关与私有化部署的本地优先渠道验收与基准测试平台。</strong><br>
  在每条渠道上运行同一组版本化测试，验证兼容性与性能，并为每个上线结论保留可复核证据。
</p>

<p align="center">
  <code>Wails + React 桌面端</code> · <code>Go CLI</code> · <code>SQLite</code> · <code>操作系统凭据存储</code>
</p>

> [!NOTE]
> LLM Test Studio 已采用 Apache-2.0 许可证公开开源。修改已发布契约或升级存量数据前，请阅读[兼容性与数据升级政策](doc/compatibility-policy.md)。

[v0.2.2](doc/releases/v0.2.2.md) 更新：兼容 Chat 流式最终用量位置，统一报告状态标签。远程 runner 需单独更新才能使用解析修复；现有数据格式和历史结论保持不变。

## 产品实证

<p align="center">
  <img src="./doc/images/llm-test-studio-cases.png" width="100%" alt="真实运行的 LLM Test Studio Windows 桌面应用，展示可复用测试 Case 与支持修订追踪的 Case 详情">
</p>

<p align="center"><sub>真实 Windows 桌面构建 · 支持修订追踪的 Case 目录 · 不是概念稿或生成式 UI</sub></p>

Case 目录是产品的中心，而不是藏在一次运行背后的配置页面。Case 是可检查、可修订的长期资产，可以组合为 Suite 和 Plan，在不同服务商或网关 Endpoint 上执行，并一路追溯到最终报告。

## 在投入生产前验收渠道

一次成功的 HTTP 响应，并不能证明某个 LLM Endpoint 已经适合承载生产流量。同一个逻辑模型在不同服务商、网关、地域或私有化部署上的实际行为可能不同。LLM Test Studio 将这种不确定性转换为可重复执行的验收结论：

- **协议兼容性** — 验证请求参数、流式事件、工具调用、多模态输入、Usage 字段和错误行为。
- **能力真实性** — 证明模型或 Endpoint 宣称支持的能力，确实能够满足应用所依赖的行为。
- **负载下的性能** — 通过单次请求、固定并发或开放环流量测量延迟、Token 时序、吞吐、排队延迟和调度压力。
- **运行可靠性** — 区分传输、协议、语义、超时和 SLA 失败，而不是将它们压缩成一个成功率。
- **可审计证据** — 为每个结论固定准确的 Case、目标、负载配置、SLA 和运行环境。

网关负责承载和路由生产流量；LLM Test Studio 负责在上线前，以及服务商、模型、网关或部署发生变化后，验证这些路径。

## 为什么是 Case-first 测试

多数 LLM 测试始于一段 Prompt、一个脚本或一次性的仪表盘运行。这适合探索，却很难复用或在之后审计。LLM Test Studio 将测试定义作为可持续维护的资产：

- **Case 比 Run 更长久** — 请求、预期行为和断言保存在可移植的 `case.json` 文件中。
- **测试意图与基础设施分离** — 逻辑模型映射到每个渠道实际使用的上游模型名，因此同一个 Case 可以测试不同服务商或网关。
- **每次运行都可复现** — Plan、Model、Channel、Case 修订、负载配置、SLA 和环境会固定到不可变快照中。
- **结论保留证据** — 请求结果区分传输、协议、语义与 SLA 失败，再生成统一的封存报告模型。
- **桌面端与自动化语义一致** — Wails 应用和适合脚本调用的 CLI 共用同一个 Go Application Core 与领域规则。

## 从渠道验收到证据

```text
版本化 Test Case ──> Suite ──> Plan ──> 不可变 Run Snapshot
                           目标 + 负载 + SLA          │
                                                       ▼
                                          Result + Evidence ──> Report
```

可复用边界是准确的 Case 修订。Suite 组合 Case 引用；Plan 定义执行顺序、输入、负载、超时和 SLA 阈值；Run 解析当前修订、绑定所选渠道和模型，并在执行前固定完整输入。这样，测试意图就不会与某个恰好承载该模型的服务商 Endpoint 耦合。

## 快速开始

### 使用桌面发行包

前往 [GitHub Releases](https://github.com/894x/llm-test-studio/releases) 查看可用构建。Tag 发行流程已配置为生成 Windows amd64 安装包和压缩包，以及 macOS universal DMG 和 ZIP。目前尚未提供 Linux 桌面发行包。

推送 `v*` 版本标签后，会对该标签对应的提交执行共享 CI 工作流。Go 检查、前端检查和全历史密钥扫描必须全部通过，才能开始打包和发布 GitHub Release。

### 构建桌面应用

要求：Go 1.26+ 并使用 Go 1.26.11 工具链、Node.js 24、pnpm 10.30.3 和 Wails v2.15.0。

```bash
go install github.com/wailsapp/wails/v2/cmd/wails@v2.15.0
wails version

cd apps/desktop/frontend
pnpm install --frozen-lockfile
pnpm test
pnpm build

cd ..
wails build -nosyncgomod
```

桌面开发时使用 `wails dev -nosyncgomod` 代替 `wails build -nosyncgomod`。首次启动后，结构化应用数据会创建在操作系统的用户配置目录下。

### 构建 CLI

```bash
go build -o llm-test-studio ./cmd/llm-test-studio
./llm-test-studio doctor --format human
```

在 Windows PowerShell 中，请使用 `.\llm-test-studio.exe` 运行二进制文件。


### 当前协议运行时

桌面端与 CLI 审计执行共用 `openai-chat`、`openai-responses`、`anthropic-messages`、`seedance`、`wan-video`、`minimax-video`、`openai-video` 和 `video-generations` 协议运行时。两个网关视频协议分别使用 `/v1/videos` 和 `/v1/video/generations`。Case 文件使用 schema 2 或 3，包含显式稳定 ID 和以协议为 key 的 `definitions`；每份定义独立保存原生输入、请求体、工作流和断言。Suite 选择一个协议，使用 schema 1，保存有序 Case 引用和输入绑定。Plan 保留各条目的负载、预热、协议设置与随机种子。Run 统一绑定一个模型、渠道和凭据。

CLI `audit run --seed 42 --inputs '{"prompt":"Hello"}'` 只接受所选 Case 声明的输入；省略 `--inputs` 时使用已声明默认值。`--all-cases` 选择已启用的自动 Case，手动或停用项会明确报错。`--dry-run` 仅准备请求，不联网，也不声称断言已通过。等待行为由 `workflow.mode` 定义，替代 `--no-wait`。

内置目录包含 1,123 个 Case、104 个 Suite 和 34 个 Plan。K3 Responses 基础套件包含 230 个已启用自动 Case；适用范围和覆盖缺口见 [Kimi 目录](data/cases/kimi-k3/README.zh-CN.md)。模型和凭据属于 Run 绑定。空断言仅产生观察结果，不计入断言通过率。格式变化和历史数据影响见[多协议 Case 与原生文本接口](doc/design/multi-protocol-cases.md)。

<details>
<summary><strong>CLI 示例</strong></summary>

列出内置 OpenAI 兼容 Case（包含 Kimi 模型）：

```bash
go run ./cmd/llm-test-studio audit list \
  --suite openai-chat \
  --cases-root data/cases \
  --format human
```

在 Bash 或其他 POSIX shell 中运行一个兼容性 Case：

```bash
API_AUDIT_API_KEY='replace-me' go run ./cmd/llm-test-studio audit run \
  --suite openai-chat \
  --cases-root data/cases \
  --base-url https://gateway.example/v1 \
  --model kimi-k3 \
  --case must.usage_non_stream \
  --format human
```

运行固定并发负载测试：

```bash
LOADTEST_API_KEY='replace-me' \
LOADTEST_URL='https://gateway.example/v1/chat/completions' \
LOADTEST_MODEL='kimi-k3' \
go run ./cmd/llm-test-studio load run \
  --requests 100 \
  --concurrency 10 \
  --stream \
  --input-tokens 100 \
  --max-tokens 10 \
  --output load-result.json
```

使用 `--rate` 和 `--duration` 配置开放环调度。使用 `--request-file data/cases/<group>/<case>/case.json` 读取 Case 请求体。支持 `http://` 和 `https://` 接口；需要传输机密性时请使用 HTTPS。

不要直接通过命令参数传递凭据，因为 shell 可能把它们保留在历史记录中。Windows PowerShell 用户可以先通过 `$env:VARIABLE_NAME = 'value'` 设置相同变量，再运行命令。

</details>

## 可以运行什么

- 无需预先建立完整 Catalog，即可快速测试 URL、Model 或已保存 Channel。
- 创建和维护内置或用户自定义测试 Case。
- 将准确的 Case 修订组合成可复用的 Suite 和 Plan。
- 使用单次请求、固定并发或开放环负载运行测试，并配置请求超时与 SLA 阈值。
- 通过原生 Go 执行引擎运行 OpenAI Chat、OpenAI Responses、Anthropic Messages、Kimi、GLM、Seedance、Wan 和 MiniMax 兼容性 Case。
- 对同一个逻辑模型选择两个或更多渠道进行比较。
- 使用 Inspect AI 运行本机数据集评测，管理下载与缓存，查看逐样本评分及报告。详见[数据测试指南](doc/benchmark-testing.md)。
- 选择 2–8 份已归档功能或性能报告，切换基准、筛选差异并导出。详见[报告对比](doc/design/report-comparison.md)。
- 查看运行历史、请求级结果、延迟与 Token 指标、失败维度、SLA 结论和环境快照。
- 将同一份报告导出为 JSON、独立 HTML、PNG 或 PDF。
- 通过 CLI 执行兼容性审计和负载测试，并获得稳定的 JSON、JSONL 或人类可读输出。

## 内置 Case 库

仓库目前包含 1,123 个可移植 Case，按编写目录和唯一 Case ID 统计：

| Case 目录 | 数量 | 重点 |
| --- | ---: | --- |
| `openai-chat` | 517 | Chat 兼容性、Kimi 和 GLM 契约、流式响应、工具调用、推理、多模态输入和用量 |
| `openai-responses` | 208 | K3 原生 Responses 参数、工具、推理、结构化输出、缓存和拒绝边界 |
| `kimi-cache-usage` | 20 | 三种文本协议的缓存用量、响应头和 TTL 证据 |
| `kimi-cache-ttl` | 2 | 三种文本协议的 JSON/SSE 延迟缓存读取 |
| `kimi-protocol` | 4 | 响应结构、流式完整性、推理输出和用量一致性 |
| `seedance` | 6 | 文本、图片、视频和混合参考视频请求 |
| `wan-video` | 216 | Wan 视频创建、任务轮询、各模型参数边界和媒体素材模板 |
| `minimax-video` | 149 | MiniMax H3 创建、轮询、参数拒绝和依赖媒体的场景 |
| `gateway-video` | 1 | Wan 3、MiniMax H3 和 Seedance 的网关视频连通性 |
| **合计** | **1,123** | **808 个已启用自动 Case、107 个已启用手动 Case、208 个已停用 Case** |

Kimi Chat Case 已计入 `openai-chat`。该目录中的部分 Case 还在相同 ID 下定义了原生 `openai-responses` 或 `anthropic-messages` 行为，这些协议定义不重复计数。104 个 Suite 覆盖全部八种运行时协议。34 个内置 Plan 包括 18 个性能预设（三种文本协议各六种：快速检查、基准测试、持续负载、容量阶梯、无缓存输入和缓存后缀）、3 个输入 Token 阶梯计划，以及 13 个功能或混合计划。

内置 Case 是测试起点，不代表每个 Case 都适用于每个模型。统计包含手动场景和停用模板；自动执行仅允许选择已启用的自动 Case。Plan 执行前会验证协议兼容性。

用户 Case 以 `data/cases/<group>/<case>/case.json` 形式保存在桌面可执行文件旁，可以在不携带 API Key 的情况下复制、审查、版本管理和分享。合并两个来源时，相同身份的用户 Case 会覆盖内置 Case。

定义数据统一采用以下布局。源码路径相对于仓库根目录；桌面路径相对于可执行文件，Wails 开发和本地构建时位于 `apps/desktop/build/bin` 下。

| 数据 | 源码 / 桌面路径 |
| --- | --- |
| Case | `data/cases/<group>/<case>/case.json` |
| Suite | `data/suites/<group>/<suite>/suite.json` |
| 模型说明 fixture（仅源码） | `data/definitions/models/*.json` |
| 用户模型 | `data/models.json` |
| 渠道及模型映射 | `data/channels.json` |
| 内置性能计划（源码，嵌入程序） | `data/performanceplans/*.json` |
| 用户计划 | `data/plans/<id>.json` |

内置 Case、Suite 和性能 Plan 从 `data/` 嵌入可执行文件，全新发行包无需另行复制目录。桌面编辑的数据和目录锁文件写入可执行文件旁的 `data/`。CLI 的 `--cases-root` 默认为相对于工作目录的 `data/cases`，从其他位置启动时请显式指定路径。

已有安装请先关闭应用，再将原先位于可执行文件旁的 `cases/`、`suites/`、`plans/`、`models.json`、`channels.json` 连同修订文件和锁文件一起移动到 `data/`。保持可执行文件的安装目录不变，即可继续使用现有密钥环凭据。应用只读取新路径。SQLite 运行历史、报告和日志继续使用原有用户配置目录。

## 领域模型

| 概念                    | 含义                                                            |
| ----------------------- | --------------------------------------------------------------- |
| **Model**         | 被测试的逻辑模型，不等同于某个服务商的模型名称。                |
| **Channel**       | 一条可调用的服务路径，包含 Base URL、协议、启用状态和凭据引用。 |
| **Channel Model** | 某个逻辑模型在特定渠道实际使用的上游模型名。                    |
| **Test Case**     | 版本化的请求、预期结果和断言集合。                              |
| **Suite**         | 一组准确 Case 修订组成的可复用集合。                            |
| **Plan**          | 测试意图：Case、候选目标、负载配置和 SLA 阈值。                 |
| **Run**           | 一次带有不可变输入快照的执行。                                  |
| **Report**        | JSON、HTML、PNG 和 PDF 导出共同使用的、经过验证的结论。         |

## 架构

```text
Wails + React desktop ──┐
                        ├── Go Application Core ──┬── 执行引擎
llm-test-studio CLI ────┘                         ├── SQLite repository
                                                  ├── 操作系统凭据存储
                                                  ├── 文件系统 authored 目录
                                                  └── 报告渲染器
```

桌面端与 CLI 共用相同的应用服务和领域规则，不依赖 Python 或 Streamlit 运行时。

<details>
<summary><strong>仓库目录</strong></summary>

- `apps/desktop` — Wails binding 与 React/Tailwind 桌面界面。
- `cmd/llm-test-studio` — 具有版本协议的 CLI 命令与 JSON/JSONL 输出。
- `internal/application` — 目录、运行、对比、报告和工作区编排。
- `internal/execution` 与 `engine` — 负载和兼容性执行引擎。
- `internal/persistence/sqlite` — 运行态 Schema 与运行证据 repository。
- `data/cases` — 按协议分组的内置可分享 Case。
- `data/suites` — 内置 Suite 定义及场景清单。
- `data/definitions` — 不含秘密的模型定义 fixture。

</details>

## 安全与本地数据

- 测试定义会拒绝携带凭据的 Header、凭据字段和类似凭据的值。
- Channel Key 通过操作系统凭据服务保存；更新 Key 会创建新的凭据修订。
- 持久化应用数据只包含凭据引用、脱敏后缀和指纹，不包含明文秘密。
- 报告与结果只包含测量数据和脱敏证据元数据，不包含 Authorization Header 或凭据字节。
- Model、Channel、Channel Model、Test Case、Suite 与 Plan 定义全部由文件保存。SQLite 只保存运行态数据：不可变 Run 快照、Result、Evidence、Comparison、性能报告与封存 Report。
- 默认拒绝明文 HTTP Endpoint，显式启用的 loopback 测试除外。

## 当前范围

- LLM Test Studio 会直接调用并验证配置的 Endpoint；它不是生产流量网关、路由器或服务商 SDK。
- 产品聚焦 Endpoint 验收和对比证据，不负责维护公共模型排行榜，也不分析 API 边界以下的推理硬件性能。
- 历史报告对比支持 2–8 份功能或性能报告。数据集评测使用独立报告阅读器，暂不加入此矩阵。
- 数据测试在本机执行，需要 `uv` 并准备锁定版本的 Python 环境。24 个评测条目包含不同年份与变体，不是 24 个互不相关的基准家族。
- Case 复用遵守协议兼容性，不能把 Case 绑定到不兼容的 Model 或 Channel。
- 已配置的桌面发行目标是 Windows amd64 和 macOS universal。Wails 支持的其他平台可以尝试从源码构建。

## 验证源码 Checkout

```bash
go test ./... -count=1
go vet ./...

cd apps/desktop/frontend
pnpm test
pnpm build
```

旧 Bash benchmark 继续作为独立的负载引擎验收 fixture，其 Mock LLM 已使用 Go 实现：

```bash
bash scripts/test_llm_benchmark.sh
```

## 许可证

LLM Test Studio 源代码、内置 Case 定义和项目自有媒体 fixture 均采用 [Apache License 2.0](LICENSE)。归属和授权范围详见 [NOTICE](NOTICE)、[第三方声明](THIRD_PARTY_NOTICES.md)与 [Case 及媒体来源声明](data/cases/PROVENANCE.md)。

## 开源状态

LLM Test Studio 已正式公开开源。贡献需要保持受支持的用户接口兼容，并通过随应用发布的迁移代码完成常规数据升级；内部实现可以与调用方同步演进。SQLite 升级现已覆盖从代码历史识别的最近十种不同存储结构，并配有经过校验的备份和历史 fixture。[兼容性与数据升级政策](doc/compatibility-policy.md)列出了准确的来源提交、历史任务只读限制、档案导出命令和剩余发布验收工作。这不表示已经升级任何实际用户安装。

请以每次发布说明为准，确认可用安装包、支持的升级来源版本，以及签名和公证状态。外部媒体 fixture 的稳定性与二进制签名、公证仍是独立验证项，源码公开不代表这些工作已经完成。
