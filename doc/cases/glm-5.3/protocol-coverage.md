# GLM 5.3、GLM 5.3 Flash 与 DeepSeek V4.1 Flash 接口覆盖

核对日期为 2026-12-07。范围为智谱普通 Model API 的 `glm-5.3`（Chat、Responses、Messages）、`glm-5.3-flash`（模型页明确列出的 Chat），以及 DeepSeek 直连 `deepseek-flash`（V4.1-Flash-1017 的 Chat、Responses、Messages）。FlashX、Coding Plan、第三方网关、独立的搜索、语音和 OCR 服务使用不同接入契约。DeepSeek `/beta` 与文件上传的测试前置条件在表中列出。厂商调用为零。

| 代号 | 2026-12-07 官方来源 |
|---|---|
| ZC | [GLM-5.3](https://docs.bigmodel.cn/cn/guide/models/text/glm-5.3)、[GLM-5.3-Flash](https://docs.bigmodel.cn/cn/guide/models/vlm/glm-5.3-flash)、[Chat OpenAPI](https://docs.bigmodel.cn/api-reference/模型-api/对话补全.md)、[流式用量](https://docs.bigmodel.cn/cn/guide/capabilities/streaming) |
| ZR | [Responses](https://docs.bigmodel.cn/cn/guide/develop/responses/introduction)、[创建 Response](https://docs.bigmodel.cn/api-reference/response/创建-response) |
| ZA | [Claude API 兼容](https://docs.bigmodel.cn/cn/guide/develop/claude/introduction) |
| DC | [Chat](https://api-docs.deepseek.com/zh-cn/api/create-chat-completion/)、[思考模式](https://api-docs.deepseek.com/zh-cn/guides/thinking_mode/)、[模型列表](https://api-docs.deepseek.com/zh-cn/api/list-models/) |
| DR | [Responses](https://api-docs.deepseek.com/zh-cn/api/create-response/)、[兼容表](https://api-docs.deepseek.com/zh-cn/guides/responses_api/) |
| DA | [Messages](https://api-docs.deepseek.com/zh-cn/api/create-message/)、[兼容表](https://api-docs.deepseek.com/zh-cn/guides/anthropic_api/) |
| DT | [Chatbot 扩展](https://api-docs.deepseek.com/zh-cn/guides/build_a_chatbot/)、[工具调用](https://api-docs.deepseek.com/zh-cn/guides/tool_calls/)、[错误码](https://api-docs.deepseek.com/zh-cn/quick_start/error_codes/)、[缓存](https://api-docs.deepseek.com/zh-cn/guides/kv_cache/)、[FIM](https://api-docs.deepseek.com/zh-cn/api/create-completion/) |

## 请求、响应和生命周期清单

| 契约与协议 | 需要验证的场景和可观察结果 | 来源 / 层级 |
|---|---|---|
| 传输、鉴权、路由 | 各协议 URL、POST、JSON、渠道凭据、上游模型，响应 `id`、模型、类型、正文和终止状态。鉴权缺失/错误、模型缺失/空/null/类型错误/未知单独检查。 | ZC/ZR/ZA/DC/DR/DA，T0–T2 |
| 消息信封 | Chat `messages`、Responses `input`、Messages `messages` 的缺失、空和错误形状。有效角色、角色排序、历史和原生内容块。DeepSeek `latest_reminder` 必须紧邻其后的 user。 | ZC/ZR/ZA/DC/DR/DA，T1–T2 |
| 思考 | GLM Chat 默认 max，仅 enabled，low/high/max，`clear_thinking` 及历史回放。DeepSeek 默认 high，可关闭，档位、兼容别名、显式模式优先，区分思考/正文，工具历史缺失返回 400。 | ZC/DC/DR/DA，T1–T2 |
| 采样 | GLM Chat 温度 `[0,1]`、`top_p [0.01,1]`，两位小数，`do_sample` 条件。DeepSeek 温度 `[0,2]`；Chat `top_p (0,1]`，Flash 思考时限幅、非思考固定值。检查准入与概率语义。 | ZC/DC/DR/DA，T1–T3 |
| 输出预算 | GLM Chat `max_tokens [1,131072]`，智谱 Responses `max_output_tokens`。DeepSeek Chat `[1,393216]`，默认随模式变化，Messages 上限裁剪。测试最小值、越界、自然完成、截断和总上下文预算。 | ZC/ZR/DC/DR/DA，T1–T3 |
| 停止词、生成概率 | GLM 1 与 4 文档冲突。DeepSeek Chat 字符串或 1–16 个字符串，每个 1–512 UTF-8 字节，含多字节边界。`top_logprobs [0,20]` 依赖 `logprobs`。 | ZC/DC/DA，T1–T2 |
| 结构化输出 | 普通文本、JSON 对象，验证固定属性和类型。缺失/错误格式、提示词要求和截断。DeepSeek Messages 的 `output_config.format` 为忽略字段。 | ZC/ZR/DC/DR/DA，T1–T2 |
| SSE 与用量 | 三种协议的终止、正文和工具增量、缺失终止、缓存字段和用量。智谱 Chat `chunk_include_usage` 为累计值；DeepSeek Chat `include_usage` 控制非末块 null 与省略，末块仍保留 finish 和用量。 | ZC/ZR/ZA/DC/DR/DA，T0–T2 |
| 函数工具 | 工具名、schema、参数 JSON、选择模式、流式拼接、ID 匹配、结果和思考回传。DeepSeek 思考时禁止强制选择，Responses `tool_search` 和 Messages `tool_addition` 分别验证，智谱 Flash `tool_stream` 资料冲突。 | ZC/ZR/ZA/DC/DR/DA/DT，T1–T3 |
| 会话状态 | 智谱 Responses `store`、`previous_response_id`、后续获取/删除和 7 天有效期。DeepSeek Responses 无状态，回放输出 item 和历史；Messages 回放 content blocks；工具调用和结果使用原生 ID。 | ZR/DR/DA，T1–T3 |
| 图片/视频/文档 | GLM-5.3 Chat 仅文本；Flash URL/Base64、多图、50/51、图片小于 5M 且最大 6000×6000、视频 URL/格式/200M、文件 `file_id`/`file_url`/`file_data` 三选一。DeepSeek JPEG/PNG/GIF/WebP、URL 8192 字符、detail、协议原生来源互斥、文件 ID 及引用位置。 | ZC/DC/DR/DA/DT，T1–T3 |
| 服务端扩展 | 搜索/读链接、引用及回传、标题、内容安全和 usage。智谱工具包括 retrieval、web_search、MCP。需要控制素材、可验证来源和账号配置。 | ZC/DC/DR/DA/DT，T1–T3 |
| 缓存、限速和中断 | 缓存首次/复用、读/写计数、错位前缀，429 和恢复，断开时的完成状态和剩余用量。 | ZC/DC/DR/DA/DT，T3，协议断流可 T0 模拟 |
| Beta 与 Files | DeepSeek Chat 前缀续写使用 `/beta`。FIM 使用 `/beta/completions`，Files 需要上传/引用/获取/删除的独立生命周期。 | DC/DT，T1–T3 |

## 当前目录证据

Studio 渠道可填写以下完整地址。实际验证在执行器中用模拟 HTTP 传输替代请求，厂商调用为零。

| 协议 | 智谱直连 | DeepSeek 直连 |
|---|---|---|
| Chat Completions | `https://open.bigmodel.cn/api/paas/v4/chat/completions` | `https://api.deepseek.com/chat/completions` |
| Responses | `https://open.bigmodel.cn/api/v1/responses` | `https://api.deepseek.com/responses` |
| Anthropic Messages | `https://open.bigmodel.cn/api/anthropic/v1/messages` | `https://api.deepseek.com/anthropic/v1/messages` |

| 范围 | 连通性 | 基本功能 | 参数拒绝 | 自动回归 | 完整设计 | 多模态 |
|---|---:|---:|---:|---:|---:|---:|
| GLM 5.3 Chat | 1 | 14 | 96 | 161 | 208 | — |
| GLM 5.3 Responses | 1 | 6 | 13 | 30 | 30 | — |
| GLM 5.3 Messages | 1 | 5 | 3 | 8 | 8 | — |
| GLM 5.3 Flash Chat | 1 | 12 | 77 | 129 | 131 | 3 |
| DeepSeek Flash Chat | 1 | 23 | 38 | 89 | 90 | 6 |
| DeepSeek Flash Responses | 1 | 19 | 23 | 61 | 61 | 6 |
| DeepSeek Flash Messages | 1 | 21 | 26 | 68 | 68 | 3 |

同一场景可被多个 Suite 引用。`glm53.connectivity` 和 `glm53.tools.roundtrip` 的各协议定义沿用 Chat 现有 ID，Flash Chat 引用同一个 Case。`ds41.connectivity`、`ds41.history.replay`、`ds41.tools.roundtrip` 和 `ds41.media.base64` 各自用一个 ID 承载三个原生协议定义。

| 契约 | 当前实现和余项 |
|---|---|
| 传输与信封 | 连通性、上游模型身份及多个信封负例已实现。原始鉴权和模型字段负例受请求绑定限制。 |
| 生成控制 | GLM 原生 Chat 规则和 Responses 的同范围参数共享 ID。DeepSeek 已实现思考开关和档位、采样范围、停止词与概率边界。默认/上限的实际用量、限幅统计和组合上下文仍需执行。 |
| 结构化与流式 | JSON 语义、DeepSeek Responses JSON Schema、Chat 使用原始 SSE 块核对用量位置。断流和错误响应需用模拟传输，长流的逐块计量还需真实样本。 |
| 工作流 | 智谱存储 ID 续接、DeepSeek 无状态回放、工具 ID 匹配、多协议工具和延迟加载已实现。外部工具、独立文件操作和服务端过期仍有前置条件。 |
| 多模态 | Flash 内联图片和文档、DeepSeek 三协议内联图片和来源拒绝已实现。Flash 50/51 图为禁用 Case，URL、视频、远程文件 ID 和资源边界需提供测试资产。 |
| 扩展和容量 | DeepSeek 良性内容安全开关和枚举已实现。联网/读链接、标题、Beta 续写为手工观察。安全拒答、缓存实际命中、限速、最大输出和长上下文仍缺供应商证据。 |

## 不能由当前本地执行证明的边界

- 运行器绑定渠道凭据和模型字段。被绑定覆盖的负例保留原 Case ID 和手工状态，不能计入自动拒绝覆盖。
- 智谱 Responses 当前的创建协议不能执行 retrieve、list input items、delete 或跨 7 天的有效期。DeepSeek Files 上传和 FIM `/completions` 缺少相应的运行器协议。Chat 前缀续写需要单独使用 Beta 基址。
- 远程合成媒体、真实文件 ID、检索库、联网结果和安全策略依赖环境。尺寸、大小、数量上限、长上下文、缓存、限速和概率统计需要受控素材或额外执行预算。
- 智谱 `stop` 数量和 Flash `tool_stream` 的文档冲突保留为观察项。GLM 5.3 Flash 的 Responses 和 Messages 暂无模型页接入依据。
