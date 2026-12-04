# Wan 3.0 网关测试矩阵

2026-12-04 核对。范围为 ModelSell 的 `POST /v1/videos`（`openai-video`）和
`POST /v1/video/generations`（`video-generations`）及各自的任务查询接口。
标准版 `wan3.0-video` 与 `wan3.0-video-prime` 共用用例，运行时由所选模型 ID
决定路由。范围内的 Wan 参数、素材边界和执行前提见
[原生覆盖矩阵](wan3-coverage-matrix.md)与[用例索引](wan3-case-matrix.md)。

原生五套 Suite 的 187 个 Case 增加两份协议定义，Case ID、原生定义及执行标记沿用
原值。每个网关协议各有连通性、基础功能、参数拒绝、完整自动测试和完整矩阵五个
Suite。自动套件的 70 个 Case 包含 35 个正向与 35 个负向。完整矩阵中的 117 个模板
继续禁用，四个未进入原生 Suite 的模型修改 Case 仍保留其既有范围。

| 合同 | 适配规则 | 通过条件 |
| --- | --- | --- |
| 模型与请求格式 | Run 注入 `model`。文本通过 `prompt`，Wan 素材通过 `metadata.input.media`，Wan 参数通过 `metadata.parameters`。显式 `false`、`0`、`-1` 与省略分别保留。 | 按各 Case 的正负向预期检查提交与查询结果。 |
| 创建与轮询 | 两个创建路径各查询同路径下的公共任务 ID。用例使用 `workflow.mode: wait`。 | 正向用例要求所有 HTTP 交换成功、任务到达成功终态并返回有效 HTTP(S) 视频地址。 |
| `/v1/videos` 终态 | 视频对象使用顶层 `status: completed`、`video_url` 或 `metadata.url`。 | 同一视频对象中的状态和地址同时满足断言。 |
| `/v1/video/generations` 终态 | 任务记录使用 `data.status: SUCCESS` 和 `data.result_url`。Wan 文档中的顶层视频对象也可按其自身字段验收。 | 状态和地址来自同一种响应结构。 |
| 实际输出时长 | 四个时长断言用例读取视频对象的 `metadata.usage` 或任务记录的 `data.data.usage`。 | 有 `output_video_duration` 时与目标值比较。只有该字段缺失时才读取 `duration`。 |
| 提交校验 | 参数拒绝可返回 HTTP 400 或 422，错误字段位于顶层或 `error` 对象。 | 只发生提交交换，且返回匹配原生验证错误的结构化证据，或网关输入校验错误与目标字段的消息。 |
| 终态校验 | 视频对象使用 `failed`，任务记录使用 `FAILURE`，从 `error` 或上游快照读取结构化错误。 | 已取得终态及对应参数拒绝证据。普通 HTTP 4xx、额度错误和通用任务失败均不足以通过。 |
| 禁用素材与产物模板 | 保留原生素材输入、缺失文本的测试条件及各自的 fixture/oracle 前提。 | 模板保持禁用。启用仅素材模板前还需确认所选渠道接受省略 `prompt` 的请求。 |
| 禁用传输与环境模板 | 网关负责上游异步请求头，原生空值和错误值模板在网关侧记录异步生成成功的预期。非法 Content-Type、畸形 JSON、鉴权和地域分流需要独立的传输或环境 fixture。 | 对应模板保留禁用。鉴权模板检查 HTTP 401 或 403 及明确的认证错误。有效载荷占位不会替代畸形 JSON 或自定义请求头。 |

三个边界样本按网关实际转换调整。原生 `input: null` 在网关侧等效为空输入，检查
省略有效文本和素材后的拒绝。字符串 `"5"` 可被转换为时长 5，因此时长类型负例使用
布尔值。分辨率数字 `720` 可被转换为 `720P`，因此分辨率类型负例使用布尔值。
原生协议仍保留这三个用例的原始请求。畸形素材自动负例补充有效文本，使网关可以将
拒绝归因于素材结构或字段。

这套矩阵面向已开通 Wan 3.0 的对应网关渠道。完整自动套件包含高时长成功用例。
时长断言需要所选网关暴露实际输出时长。
本地验证覆盖两模型、两协议共 280 个自动用例执行组合。回归使用模拟的提交和查询
响应，并检查无关字段的错误、额度或鉴权错误、通用终态失败和错误输出时长均无法通过。
本机 New API Wan 转换器将 140 个正向请求转换为原生提交，预校验拒绝 132 个负向
请求，余下 8 个请求保留无效的提示词或素材 URL 类型供上游校验。账户权限、渠道覆盖和
真实生成结果仍需实际调用确认。 [本地回归](../../../internal/protocols/wan_gateway_matrix_test.go)

- [百炼 Wan 3.0 原生 API](https://docs.bailian.console.aliyun.com/zh/model-studio/wan3-video-generation-api-reference)
- [ModelSell Wan 3.0 通用字段与结果格式](https://token.xhh.com/zh/docs/api-reference/wan/video-generation)
- [ModelSell 任务记录查询](https://token.xhh.com/docs/api-reference/视频系列/getVideoGeneration)
