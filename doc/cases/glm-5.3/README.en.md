# GLM-5.3 Cases and Suites

[简体中文](README.md)

These cases target Zhipu's standard Model API. Map the logical model to upstream `glm-5.3` at run time and select Chat Completions, Responses, or Anthropic Messages. The protocols share a Case ID for each logical scenario. Each protocol's `definitions` entry supplies the native request, assertions, and multi-turn steps. The GLM-5.3-Flash Chat suites also reference applicable GLM text Cases.

## Suites

The table shows suite membership by protocol. A Case can appear in multiple protocols or suites.

| Protocol | Connectivity | Basic | Parameter rejection | Automatic regression | Full design |
|---|---:|---:|---:|---:|---:|
| Chat Completions | 1 | 14 | 96 | 161 | 208 |
| Responses | 1 | 6 | 13 | 30 | 30 |
| Anthropic Messages | 1 | 5 | 3 | 8 | 8 |

Chat regression includes streaming usage, thinking, JSON, tool replay, and parameter boundaries. Responses adds continuation by stored ID. Messages adds native content-block replay. The connectivity Suite exposes an editable prompt for Quick Test. Disabled Cases in the full design retain their prerequisites. Authentication and model-field rejection Cases need transport control over the raw request.

## Use in Studio

1. Enter the full request URL in the channel. Use `https://open.bigmodel.cn/api/paas/v4/chat/completions` for Chat, `https://open.bigmodel.cn/api/v1/responses` for Responses, and `https://open.bigmodel.cn/api/anthropic/v1/messages` for Messages.
2. Configure credentials and the upstream model in the channel. Start with the connectivity or basic Suite. History and tool replay scenarios make two requests.
3. Use standard Model API admission rules and error codes. See the [Zhipu model documentation](https://docs.bigmodel.cn/cn/guide/models/text/glm-5.3) for Coding Plan, account eligibility, and gateway differences.

## Local verification

Run these commands from the repository root. To check another protocol, replace both `openai-chat` directories on the first line with `openai-responses` or `anthropic-messages`.

```powershell
python .agents/skills/api-boundary-test-case-design/scripts/build_scenario_suites.py --cases-root data/cases --suites-root data/suites/openai-chat --manifest data/suites/openai-chat/glm-5.3.suite-profiles.json --check
python .agents/skills/api-boundary-test-case-design/scripts/audit_case_coverage.py data/cases --key-prefix glm53. --include-disabled
go test ./data/cases ./data/suites ./engine/apiaudit -count=1
```

See [protocol coverage and gaps for the three models](protocol-coverage.md), the [Chat coverage matrix](coverage-matrix.md), and the [historical validation record for 2026-09-08](validation.md). This verification uses local catalogs, simulated HTTP, and simulated SSE. It makes zero provider calls.
