<p align="center">
  <img src="apps/desktop/build/appicon.png" width="64" height="64" alt="LLM Test Studio 应用图标">
</p>

<h1 align="center">LLM Test Studio</h1>

<p align="center">
  <strong>开源大模型 API 测试与性能压测工具。</strong><br>
  测试 OpenAI 兼容接口，验证原生 OpenAI Responses 和 Anthropic Messages 接口，
  对比 AI 网关、模型服务商和私有化部署的接口性能。
</p>

<p align="center">
  <strong><a href="https://github.com/894x/llm-test-studio/releases/latest">下载 Windows 或 macOS 版本</a></strong><br>
  <a href="#cli-示例">Go CLI</a> ·
  <a href="#文档">文档</a> ·
  <a href="README.md">English</a>
</p>

<p align="center">
  <img src="assets/readme/hero.svg" width="100%" alt="在不同模型渠道复用 JSON 测试用例，再对比报告中的 Token 时序和 SLA 结果">
</p>

`v0.2.5` 新增两条网关视频协议，扩充 Wan 3.0 和 Seedance 2.x 内置套件，并改进快速测试和报告 Case 矩阵。 [v0.2.5 发布说明](doc/releases/v0.2.5.md)

## 桌面端预览

[![LLM Test Studio 桌面端的大模型 API 用例目录及修订详情](doc/images/llm-test-studio-cases.png)](doc/images/llm-test-studio-cases.png)

<p align="center"><sub>桌面用例目录展示每条测试的请求、执行策略和修订详情。</sub></p>

## 可以测试什么

- **大模型 API 兼容性测试。** 验证请求参数、SSE 流式响应、工具调用、结构化输出、多模态输入、Token 用量和预期错误。
- **大模型 API 压测。** 支持单次请求、固定并发和按每秒请求数发起的开放环负载。测量端到端延迟、首 Token 延迟（TTFT）、每输出 Token 耗时（TPOT）、吞吐和 SLA 失败。
- **AI 网关和模型渠道对比。** 对同一个逻辑模型在多个渠道执行同一计划，选取 2–16 份功能或性能报告，以其中一份为基准对比。可查看请求证据并导出对比结果。
- **视频生成 API 测试。** 测试 Seedance、Wan 和 MiniMax 视频接口，按用例覆盖范围验证各模型的请求、任务轮询和参数错误。
- **大模型数据集评测。** 使用 Inspect AI 在本机运行 GSM8K、AIME、MMLU-Pro 等评测，并在桌面端查看逐样本得分。

## 快速开始

1. 从 [GitHub Releases](https://github.com/894x/llm-test-studio/releases/latest) 下载 Windows amd64 安装程序或 macOS Universal DMG。两种平台也提供 ZIP 包。
2. 打开桌面端的「快速测试」。选择已保存的渠道，或填写 API 地址、上游模型 ID、协议和凭据。
3. 先跑连通性检查或功能测试，再打开报告查看断言结果和请求证据。需要测延迟和吞吐时，选择性能测试。

各平台安装包和升级条件见[发布说明](https://github.com/894x/llm-test-studio/releases)。升级已有安装前，请备份工作区并核对[兼容性与数据升级政策](doc/compatibility-policy.md)。

### CLI 示例

在源码目录中列出内置 OpenAI 兼容 Chat 用例。这一步无需调用服务商接口。

```bash
go run ./cmd/llm-test-studio audit list \
  --suite openai-chat \
  --cases-root data/cases \
  --format human
```

在 Bash 中对网关运行非流式用量兼容性检查。将示例地址、模型 ID 和密钥替换为实际值。可添加 `--dry-run`，只预览请求。

```bash
API_AUDIT_API_KEY='replace-me' go run ./cmd/llm-test-studio audit run \
  --suite openai-chat \
  --cases-root data/cases \
  --base-url https://gateway.example/v1 \
  --model kimi-k3 \
  --case must.usage_non_stream \
  --format human
```

运行 100 次流式请求，最多 10 路并发：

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

开放环压测使用 `--rate` 和 `--duration`，替换 `--requests` 和 `--concurrency`。`--request-file` 接受 JSON 请求体或 `case.json` 文件。在 PowerShell 中，可先用 `$env:API_AUDIT_API_KEY = 'replace-me'` 或 `$env:LOADTEST_API_KEY = 'replace-me'` 设置凭据，再运行对应命令。压测命令使用完整接口 URL。

## 用例到报告的流程

1. **Case（用例）**为支持的每种协议定义请求、工作流和断言。**Suite（套件）**按协议组织用例。
2. **Plan（计划）**设置执行顺序、输入、负载、超时和 SLA 阈值。每个渠道把逻辑模型映射到自己的上游模型 ID。
3. **Run（运行）**绑定目标和凭据，将选中的用例修订与执行配置冻结在快照中。**Report（报告）**记录请求观测及断言结果，可导出 JSON、独立 HTML、PNG 或 PDF。

桌面端和 CLI 共用 Go 运行时。Case、Suite 和 Plan 以文件保存，运行历史和报告保存在本地 SQLite，已保存的渠道密钥使用操作系统凭据服务。桌面端测试向配置的接口发送请求。归档结果如何对齐、选取基准和比较差异，见[报告对比](doc/design/report-comparison.md)。

## 内置用例库

| API 或模型系列 | 用例与文档 |
| --- | --- |
| **OpenAI 兼容 Chat Completions** | [Chat 用例](data/cases/openai-chat)覆盖流式响应、工具调用、推理、多模态输入、用量和错误处理。 |
| **OpenAI Responses 和 Anthropic Messages** | [原生文本接口指南](doc/design/multi-protocol-cases.md)说明支持的协议，以及如何在同一个 Case ID 下分别定义原生请求和断言。 |
| **Kimi 和 GLM** | [Kimi K3 用例目录](data/cases/kimi-k3/README.zh-CN.md)和 [GLM 5.3 API 用例](doc/cases/glm-5.3/README.md)说明各模型的测试场景及覆盖范围。 |
| **Seedance、Wan 和 MiniMax 视频** | 查看 [Seedance 用例](data/cases/seedance)、[Wan 视频 API 用例](data/cases/wan-video/README.md)和 [MiniMax H3 视频 API 用例](data/cases/minimax-video/README.md)。 |

请按实际接口协议和模型选择用例。自动运行使用已启用的自动用例，目录还包含手动场景和停用模板。

## 常见问题

### 能测试自定义 Base URL 的 OpenAI 兼容网关吗？

可以。配置网关的 Base URL、它接受的上游模型 ID 和 API Key。先检查连通性，再用 Chat Completions 用例测试应用实际依赖的能力，例如 SSE 流式响应、工具调用或 Token 用量。

### 如何比较提供同一模型的不同渠道？

把同一个逻辑模型映射到各渠道的上游模型 ID，再用相同输入和负载执行同一计划。在报告对比页面打开归档结果，检查变化的用例并查看各次请求的证据。

### 可以用 CLI 做 API 自动化回归测试吗？

可以。用 `audit list` 查看用例，`audit run` 执行兼容性检查，`load run` 执行压测。审计支持人类可读、JSON 和 JSONL 输出。`audit run --dry-run` 只准备请求。空断言只生成观测结果。

### 哪些平台提供下载？

Windows amd64 和 macOS Universal（Intel 及 Apple Silicon）提供桌面安装包。Linux amd64 与 arm64 下载项是远程执行节点。对应版本的安装包见[发行附件](https://github.com/894x/llm-test-studio/releases/latest)。

## 文档

- [使用 Inspect AI 进行数据集评测](doc/benchmark-testing.md)
- [功能和性能报告对比](doc/design/report-comparison.md)
- [Case 格式与原生协议行为](doc/design/multi-protocol-cases.md)
- [工作区升级和降级要求](doc/compatibility-policy.md)
- [远程执行节点升级](doc/architecture/remote-runner-upgrade.md)
- [发布说明](https://github.com/894x/llm-test-studio/releases)和[待发布改动](doc/releases/unreleased.md)
- [贡献指南](CONTRIBUTING.md)和 [AI 文档索引](llms.txt)

## 从源码构建

### 桌面端

使用 Go 1.26.11、Node.js 24、pnpm 10.30.3 和 Wails CLI v2.15.0。构建前运行 `wails version`，确认结果为 `v2.15.0`。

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

桌面开发时使用 `wails dev -nosyncgomod`。应用会在操作系统的用户配置目录下创建运行数据。

### CLI

```bash
go build -o llm-test-studio ./cmd/llm-test-studio
./llm-test-studio doctor --format human
```

在 Windows PowerShell 中，用 `.\llm-test-studio.exe` 运行二进制文件。

### 验证源码

```bash
go test ./... -count=1
go vet ./...

cd apps/desktop/frontend
pnpm test
pnpm build
```

在仓库根目录运行 `bash scripts/test_llm_benchmark.sh`，用 Go 模拟接口验证独立负载引擎。

## 用例目录与本地数据

<details>
<summary>文件路径、协议 ID 和运行行为</summary>

内置 Case、Suite 和性能 Plan 已嵌入发行包。桌面端创建的定义文件和目录锁文件保存在可执行文件旁的 `data/` 下。CLI 目录命令的 `--cases-root` 默认使用相对于工作目录的 `data/cases`。

| 数据 | 路径 |
| --- | --- |
| Case | `data/cases/<group>/<case>/case.json` |
| Suite | `data/suites/<group>/<suite>/suite.json` |
| 模型配置示例（仅源码） | `data/definitions/models/*.json` |
| 用户模型 | `data/models.json` |
| 渠道及模型映射 | `data/channels.json` |
| 内置性能 Plan（源码，嵌入程序） | `data/performanceplans/*.json` |
| 用户 Plan | `data/plans/<id>.json` |

同一身份的用户 Case 会覆盖内置 Case。Case 使用 schema 2 或 3，以协议为键保存 `definitions`。Suite 使用 schema 1，保存有序 Case 引用和输入绑定。运行时协议 ID 包括 `openai-chat`、`openai-responses`、`anthropic-messages`、`seedance`、`wan-video`、`minimax-video`、`openai-video` 和 `video-generations`。两个网关视频协议分别使用 `/v1/videos` 和 `/v1/video/generations`。

`audit run --seed 42 --inputs '{"prompt":"Hello"}'` 接受所选 Case 声明的输入。省略 `--inputs` 时使用已声明的默认值。`--all-cases` 选择已启用的自动用例。等待行为由 `workflow.mode` 定义。Run 快照保留执行时解析出的输入、配置和修订。

数据集评测使用独立的报告阅读器，需要 `uv` 准备锁定版本的 Python 环境。功能和性能报告对比使用已归档的运行结果。环境准备和评分细节见[数据集评测指南](doc/benchmark-testing.md)。

</details>

## 许可证

LLM Test Studio 源代码、内置 Case 定义和项目自有媒体素材采用 [Apache License 2.0](LICENSE)。归属和授权范围见 [NOTICE](NOTICE)、[第三方声明](THIRD_PARTY_NOTICES.md)和 [Case 及媒体来源声明](data/cases/PROVENANCE.md)。
