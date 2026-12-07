# GLM-5.3 Case 与 Suite

[English](README.en.md)

适用于智谱普通 Model API。运行时把逻辑模型映射到上游 `glm-5.3`，并选择 Chat Completions、Responses 或 Anthropic Messages。三个协议通过同一个 Case ID 共享逻辑场景，各自的 `definitions` 提供原生请求、断言和多轮步骤。GLM-5.3-Flash 的 Chat 套件也引用适用的 GLM 文本 Case。

## 套件

下表为各协议套件的成员数。同一个 Case 可能在不同协议或不同套件中出现。

| 协议 | 连通性 | 基本功能 | 参数拒绝 | 自动回归 | 完整设计 |
|---|---:|---:|---:|---:|---:|
| Chat Completions | 1 | 14 | 96 | 161 | 208 |
| Responses | 1 | 6 | 13 | 30 | 30 |
| Anthropic Messages | 1 | 5 | 3 | 8 | 8 |

Chat 的自动回归包括流式用量、思考、JSON、工具回传和参数边界。Responses 增加存储 ID 续接，Messages 增加原生内容块回放。带可编辑提示词的连通性 Suite 可用于快速测试。完整设计中的禁用 Case 保留其前置条件。鉴权和模型字段负例需要使用能够控制原始请求的传输。

## 在 Studio 中使用

1. 在渠道里填对应协议的完整请求地址。Chat 用 `https://open.bigmodel.cn/api/paas/v4/chat/completions`，Responses 用 `https://open.bigmodel.cn/api/v1/responses`，Messages 用 `https://open.bigmodel.cn/api/anthropic/v1/messages`。
2. 在渠道中配置凭据和上游模型，先选连通性或基本功能 Suite。历史或工具回传场景包含两次请求。
3. 使用普通 Model API 的准入规则和错误码。Coding Plan、账户接入限制和网关行为另见 [智谱模型文档](https://docs.bigmodel.cn/cn/guide/models/text/glm-5.3)。

## 本地验证

在仓库根目录运行以下命令。检查其他协议时，把首行两个 `openai-chat` 目录同时替换为 `openai-responses` 或 `anthropic-messages`。

```powershell
python .agents/skills/api-boundary-test-case-design/scripts/build_scenario_suites.py --cases-root data/cases --suites-root data/suites/openai-chat --manifest data/suites/openai-chat/glm-5.3.suite-profiles.json --check
python .agents/skills/api-boundary-test-case-design/scripts/audit_case_coverage.py data/cases --key-prefix glm53. --include-disabled
go test ./data/cases ./data/suites ./engine/apiaudit -count=1
```

见 [三个模型的协议覆盖与缺口](protocol-coverage.md)、[Chat 覆盖矩阵](coverage-matrix.md) 及 [2026-09-08 历史验证记录](validation.md)。本次验证使用本地目录、模拟 HTTP 和 SSE，厂商调用为零。
