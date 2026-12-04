# Qwen 4 调研与 API 契约矩阵

核对日期 **2026-12-04**。主范围为阿里云百炼 `qwen4-max`、`qwen4-35b-a3b` 的 Chat Completions（C）、Responses（R）与 Anthropic Messages（A），含同步、SSE、工具、结构化输出和各协议公开的多模态形态。附带 Qwen 团队发布的 `Qwen/Qwen4-35B-A3B` 权重在 vLLM 的 Chat 请求形态测试。原生 DashScope、Batch、训练与媒体生命周期在矩阵末尾记录。

## 关键差异

- **两个正式模型都支持 100 万 Token 上下文。** Max 在百炼的非思考/思考输出上限分别为 131,072 / 262,144，输入上限分别为 991,808 / 983,616。35B 的模型页标为 128K / 256K 输出与 991K / 983K 输入，且输入和输出无法同时达到各自上限。原 `qwen4-max-preview` 已下线，其模型 ID 当前由百炼重定向至正式 Max。[Max 模型页](https://help.aliyun.com/zh/model-studio/qwen4-max) · [35B 模型页](https://help.aliyun.com/zh/model-studio/qwen4-35b-a3b)
- **Max 专属思维链摘要与密文。** Chat 返回 `encrypted_content`，Responses 返回 reasoning item 的 `encrypted_content`，Messages 返回 thinking block 的 `signature`。SSE 的原始密文事件、汇总后的内容和续轮请求均可对账。供应商允许未实际思考或加密失败时缺少密文，所以专项选用需要计算的题目并把密文存在作为该探针的通过条件。[思维链摘要与加密](https://help.aliyun.com/zh/model-studio/cot-summary)
- **Max 的输出预算规则有代际变化。** Chat 的 `max_tokens` 等价于 `max_completion_tokens`，都限制思考与回答之和。Chat 的 `thinking_budget` 与 `reasoning_effort` 互斥。真实档位是 `low/high/xhigh`；Chat、Responses 支持 `minimal/medium/max` 映射，Messages 支持 `medium/max`，三套接口的关闭方式分别是 `enable_thinking=false`、`reasoning.effort=none` 和 `thinking.type=disabled`。[API 兼容升级](https://help.aliyun.com/zh/model-studio/api-compatibility-upgrade-notice) · [Max 模型页](https://help.aliyun.com/zh/model-studio/qwen4-max)
- **结构化输出分协议。** 35B 进入 JSON Object 支持列表；Max 的 Chat/Responses 另有 JSON Schema 示例。Messages 的通用 Schema 配置对 Qwen 4 降级为普通 JSON 模式，提示词仍需含 JSON 关键词。Chat 的前缀续写以及覆盖 `detail` 的 `max_pixels` 也作为 Max 专项。[结构化输出](https://help.aliyun.com/zh/model-studio/qwen-structured-output) · [Messages API](https://help.aliyun.com/zh/model-studio/anthropic-api-messages) · [前缀续写](https://help.aliyun.com/zh/model-studio/partial-mode)
- **Responses 有存储协议和 PDF 输入。** 可用 `previous_response_id` 续轮，存储 ID 有效期为 7 天。两个模型都列入 `input_file` 支持范围，普通 PDF 需公网 URL，默认页数上限 10，最大 100 MB。端点的 `input_video` 文档仅列出 Omni；本次 Qwen 4 视频用例采用 Chat。[Responses API](https://help.aliyun.com/zh/model-studio/qwen-api-via-openai-responses)
- **35B 自托管有不同的推理请求形态。** vLLM 的 `chat_template_kwargs.reasoning_effort` 支持 `off/low/high/xhigh`，文档默认 `high`；分离的思考增量可能使用 `reasoning` 或 `reasoning_content`。用例按该部署和模型别名绑定，启动参数与 Tokenizer 见官方配方。[Qwen 官方模型卡](https://huggingface.co/Qwen/Qwen4-35B-A3B) · [vLLM 配方](https://recipes.vllm.ai/Qwen/Qwen4-35B-A3B)

## 连接与执行

| 目标 | Base URL 示例 | 按协议发出的路由 |
|---|---|---|
| 百炼北京 Chat / Responses | `https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1` | `/compatible-mode/v1/chat/completions` 或 `/compatible-mode/v1/responses` |
| 百炼北京 Messages | `https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/apps/anthropic` | `/apps/anthropic/v1/messages` |
| 35B vLLM Chat | 配置现有服务的 OpenAI 兼容 Base URL | `/v1/chat/completions` |

模型和凭据由 Run 注入。百炼 Messages 接受 Bearer 或 `x-api-key`，仓库执行器使用 Bearer。默认的两条连通性 Case 各执行一次，分别核验 JSON 与 SSE。两种百炼模型共用百炼 Plan；名称带 Max 专项的 Plan 绑定 `qwen4-max`，自托管计划绑定 vLLM 暴露的 `Qwen/Qwen4-35B-A3B`。套件成员由各协议的 `qwen4.suite-profiles.json` 维护。

| 协议 | 百炼连通性 | 百炼契约回归 | 百炼多模态 | Max 专项 | 35B vLLM |
|---|---:|---:|---:|---:|---:|
| Chat Completions | 2 | 18 | 2 | 24 | 3 |
| Responses | 2 | 17 | 1 | 15 |  |
| Anthropic Messages | 2 | 18 | 1 | 8 |  |

缓存、搜索、PDF、超长输出属于单独启用的 `manual` Case。若需从 CLI 单独运行，可将相应 Case 复制到隔离目录，修改副本的 `execution_mode` 为 `automatic`，用 `--cases-root` 和 `--case` 明确选中。PDF Case 的 `pdf_url` 需要指向可访问的单页 PDF，页面明文包含 `QWEN4_PDF_824`。下列命令仅做离线渲染。

```powershell
go run ./cmd/llm-test-studio audit run --dry-run --cases-root data/cases/qwen4 --suite openai-chat --base-url https://workspace-example.cn-beijing.maas.aliyuncs.com/compatible-mode/v1 --model qwen4-max --case q4.text
```

## 来源与覆盖

来源均于 **2026-12-04** 核对。模型规格见上方两款模型页，其他简称如下。

- **C** [Chat Completions](https://help.aliyun.com/zh/model-studio/qwen-api-via-openai-chat-completions) · **R** [Responses](https://help.aliyun.com/zh/model-studio/qwen-api-via-openai-responses) · **A** [Anthropic Messages](https://help.aliyun.com/zh/model-studio/anthropic-api-messages)
- **T** [深度思考](https://help.aliyun.com/zh/model-studio/deep-thinking) · **E** [思维链摘要与加密](https://help.aliyun.com/zh/model-studio/cot-summary) · **U** [API 兼容性升级](https://help.aliyun.com/zh/model-studio/api-compatibility-upgrade-notice)
- **J** [结构化输出](https://help.aliyun.com/zh/model-studio/qwen-structured-output) · **P** [前缀续写](https://help.aliyun.com/zh/model-studio/partial-mode) · **K** [显式缓存](https://help.aliyun.com/zh/model-studio/explicit-cache-qwen4)
- **W** [联网搜索](https://help.aliyun.com/zh/model-studio/web-search) · **X** [错误码](https://help.aliyun.com/zh/model-studio/error-code) · **L** [Qwen4 官方权重与部署](https://github.com/QwenLM/Qwen4) · **V** [vLLM 配方](https://recipes.vllm.ai/Qwen/Qwen4-35B-A3B)

Case key 以 `q4.` 开头。T1 为短调用，T2 为接口拒绝，T3 为缓存、联网、长预算或依赖外部素材的调用。表中“已实现”的场景仍需供应商实测，最后一列记录设计覆盖和剩余边界。Schema 驱动的负例使用 400 与机器可识别的错误形态核对参数拒绝，服务端行为尚待联机对账。

| 项 | 来源 / 适用 | 请求、响应路径与规则 | 场景及期望 | Case / 层级 | 状态 |
|---|---|---|---|---|---|
| H01 | C,R,A,X / 百炼两模型 | POST、JSON、地区 WorkspaceId、必需凭据与 model；A Bearer 或 x-api-key | 三路有效调用、准确模型回显；认证失败、请求头覆盖及地区账户配置 | `text`、`text_stream`，T1 | partial：401/403、头变体与地区差异 |
| H02 | C,R,A,X / 百炼两模型 | C/A `messages` 数组；R `input` 字符串或对象数组；`stream` bool 默认为 false | 合法输入、历史、缺失、错类型、空、null；流模式错类型 | `text`、`history`、`text_missing`、`text_wrong_type`、`stream_type`，T1/T2 | partial：空值、错误角色和枚举 |
| H03 | C,R,A / 百炼两模型 | C system/user/assistant/tool；A 独立 system，user/assistant text/body；R instructions、message、reasoning、工具及其结果 union | 历史只在早先消息中提供信息；不同输入容器、角色与异常顺序 | `history`、`tool_result_history`、`max_responses_tool_order`，T1/T2 | partial：name、metadata 与所有 union 变体 |
| G01 | T,C,R,A / 百炼两模型 | 非思考配置按协议映射；思考开启时 C reasoning_content、R reasoning item、A thinking block | 开启 SSE 后出现原生思考且有正确正文；显式关闭时无可见思考 | `thinking_off`、`thinking_stream`，T1 | partial：百炼 35B 模式默认值待对账 |
| G02 | C,R,A,T / Max | 默认 high；low/high/xhigh；C/R minimal/medium/max，A medium/max；C/R none | 省略、各有效档位及别名、关闭、未知值；用单次结果核验准入 | `max_effort_low`、`max_effort_high`、`max_effort_xhigh`、`max_effort_minimal`、`max_effort_medium`、`max_effort_max`、`max_effort_none`、`max_effort_unknown`，T1/T2 | partial：实际力度统计、默认档位对照 |
| G03 | C,T / Max | `thinking_budget` 正整数；1–4096 / 4097–131072 / 131073–262144 映射三档；与 `reasoning_effort` 互斥，二者省略时 high 与 131072 | 0、1、4096、4097、131072、131073、262144、262145；合法区间及互斥拒绝 | `max_budget_one`、`max_budget_zero`、`max_budget_boundary_low`、`max_budget_boundary_high`、`max_budget_conflict`，T1/T2/T3 | partial：131072 附近与更高预算待验证 |
| G04 | C,R,A,U / Max | C `max_tokens` 已弃用，同 `max_completion_tokens` 共计思考+正文，超限 `length`；R `max_output_tokens` 最小 16，超限 `incomplete` | C 小值两轮对照，各有非零思考且用量 ≤16；R 15 拒绝、16 准入且截断；两模式最大值、A 预算及双别名优先级 | `max_output_alias`、`max_responses_minimum`、`max_responses_below_minimum`、`max_upper_output`，T1/T2/T3 | partial：实际生成上限与双别名优先级 |
| G05 | C,R,A / 百炼两模型 | temperature C/A [0,2)，top_p、top_k、n、seed、repetition/presence/frequency penalty、stop 各有协议支持与默认值 | 代表合法值、temperature 上开边界、C/A 停止序列实际截断，其他按各端点边界 | `temperature_ceiling`、`sampling_valid`、`stop_sequence`，T1/T2 | partial：采样控制统计和其余数值/字节边界 |
| G06 | C / Max | `logprobs` boolean 默认 false；`top_logprobs` [0,5] 且只在 logprobs=true 生效 | 0、5、6；输出正文 token 概率和候选数，缺依赖行为 | `max_logprobs_zero`、`max_logprobs_five`、`max_logprobs_above`，T1/T2 | partial：负下界、缺依赖、流式概率 |
| S01 | C,R,A / 百炼两模型 | id、model、对象类型、文本、原生终态；C [DONE]、A message_stop、R response.completed；C SSE include_usage | 正常 JSON/SSE、用量帧、输出语义及终态；断流、事件顺序、异常传输 | `text`、`text_stream`、`usage`、`thinking_stream`，T1/T2 | partial：断流重连、provider error 与长流 |
| S02 | C,R,A,K / 百炼两模型 | C prompt/completion/total，R input/output/total，A input/output（A 的 input 排除缓存）；嵌套思考、图像/视频、置信度字段按场景出现 | 非负整数、加和、思考明细、媒体用量；缓存读写见 K 行 | `usage`、`text_stream`、`max_output_alias`、`max_pixels_priority`，T1 | partial：所有子明细与计费对账 |
| E01 | E,C,R,A / Max | C `thinking_display=summarized` 与 preserve_thinking；R `reasoning.summary=auto`；A `thinking.display=summarized` | SSE 必须保留密文帧/完成项/signature_delta，聚合结果要与原始密文一致 | `max_encrypted_stream`，T1 | partial：本文实现文本流程，媒体、工具轮次密文待测 |
| E02 | E,C,R,A / Max | C 回传 message.encrypted_content；R `store=false` 后客户端回传 reasoning item 与 message；A 回传完整 thinking block 和 signature | 原样递交首轮实际密文，核验后续请求和正确的续轮答案；失败、缺失和多块 | `max_encrypted_replay`，T1 | partial：R 复用文档的单 reasoning + 单 message 形态；通用数组展开与异常细分待补 |
| J01 | J,C,R,A / 百炼两模型 | C response_format / R text.format 为 json_object；A output_config.format 使用 json_schema 载体，Qwen 4 触发普通 JSON；提示词必须含 JSON | 合法 JSON 且字段值正确；去掉关键词得到 400 | `json_object`、`json_keyword_required`，T1/T2 | covered：代表有效/无关键词场景 |
| J02 | J,C,R / Max | `json_schema` name/strict/schema，required、additionalProperties；无需 JSON 关键词 | 对照有诱导字段的提示，校验对象只含 schema 要求的字段和类型；错 schema 与复杂关键字 | `max_strict_schema`，T1/T2 | partial：各 Schema 关键字和复杂度 |
| P01 | P,C / Max | 尾部 assistant `partial=true`，其 content 为固定前缀；结果是续写片段 | 一次 JSON 和一次 SSE，用前缀拼接完整 JSON，再核验键值 | `max_partial`、`max_partial_stream`，T1 | partial：无效位置、空前缀、阶段式恢复 |
| T01 | C,R,A / 百炼两模型 | tools 的名称、描述、JSON Schema；tool_choice 自动、强制、禁用、指定及适用限制；并行开关 | 用确定性合成参数校验 ID、工具名、参数对象；SSE 参数分片；多调用与 choice 分区 | `tool_call`、`tool_stream`，T1 | partial：并行和全部 choice 组合 |
| T02 | C,R,A / 百炼两模型 | C tool_call_id、A tool_use_id、R call_id；R output 紧跟对应 function_call；成功须用到工具结果 | Chat 动态回传，R/A 固定合法历史；R 乱序拒绝；多工具调用与错误 ID | `chat_tool_replay`、`tool_result_history`、`max_responses_tool_order`，T1/T2 | partial：R/A 任意顺序动态回传、多个调用 |
| T03 | R / Max | custom 自由文本工具、namespace、function、allowed_tools、工具结果可含 input_image | custom 工具返回自由文本和 ID；再回传输出，检查命名空间和图像类型 | `max_responses_custom_tool`，T1 | partial：命名空间、动态结果与自定义工具 SSE |
| T04 | W,C,R,A / 百炼两模型 | C enable_search/forced_search/search_strategy/include_tool_usage；R web_search_call；A server_tool_use/result/max_uses | 证明真实搜索及业务正文；计费、预算、多个策略与引用 | `server_search`，T3 | partial：手动，联机行为和计费待观察 |
| R01 | R / 百炼两模型 | previous_response_id 有效期 7d；store 默认 true；conversation 互斥；previous 轮 instructions 不继承；官方建议间隔约 300ms | 正确 ID 续轮，延迟和请求关联对账；无存储、过期、跨会话、取回与删改 | `response_id_replay`，T1/T2 | partial：生命周期需扩展操作 |
| R02 | R / 百炼两模型 | background 默认 false；background=true 需 store=true；queued/in_progress 至 completed/failed，可取回/取消/接续流 | background+store=false 400；合法异步须确认最终终态及输出 | `response_background_store_conflict`，T2 | blocked：完整后台流程需 GET、cancel、resume 操作 |
| V01 | C,R,A / 百炼两模型 | C image_url 对象，R input_image 字符串，A image/source，均含各自的 Base64 形态 | 稳定合成 PNG、URL、损坏 MIME 与尺寸边界；明确各路由原生输入 | `image_png`，T1/T2 | partial：URL、格式和像素数量上界 |
| V02 | C / Max，C 视频两模型 | Chat video_url MP4，Max 另支持 base64 frame list；detail=low/auto/high，max_pixels 优先于 detail；图像/视频预算不同 | 两种视频输入，原生图像用量证明压缩优先级；帧数、FPS、像素及字节边界 | `video_mp4`、`max_video_frames`、`max_pixels_priority`，T1/T3 | partial：全部媒体格式、分辨率、数量与 FPS |
| V03 | R / 百炼两模型 | input_file/file_url 公网 PDF；100 MB、常规 10 页；50 页 OCR 任务依赖 qwen3.5-ocr | 单页合成标记、10/11 页、100 MB 边界、不可访问 URL | `pdf_url`，T3 | deferred：需公网可用的合成文件 |
| K01 | K,C,R,A / 百炼两模型 | ≥1024 Token；C/R 顶层 mode implicit/explicit，C/R 断点字段，A cache_control；5m/1h 及不匹配 TTL | 首轮冷写入为正，按 TTL 对账；复用发生并无新写入；错误 TTL；1h 跨 6min 对照 | `cache_5m`、`cache_1h`、`cache_hour_after_6m`、`cache_invalid_ttl`，T2/T3 | partial：缓存重置、TTL 真实过期、4 断点/20 个内容块及隔离 |
| L01 | L,V / vLLM 35B | Chat、reasoning_effort=off/low/high/xhigh，默认 high；preserve_thinking、reasoning / reasoning_content | 非思考短文本与 SSE 结果、独立思考增量，兼容两种字段名；强度、解析器与多轮保留对照 | `local_text`、`local_effort_off`、`local_effort_low`，T1 | partial：运行时版本、两档深度和长上下文待真实部署 |
| X01 | C,R,A,X / 百炼两模型 | 上下文和生成预算交互，媒体极限，RPM/TPM；C/R error envelope、A error.type/message | 精确临界输入、限流、额度、授权、服务错误、不兼容模型 | 参数类由现有拒绝 Case 覆盖，其他 T3 | deferred：需要计划专用账户、精确 Token 或大素材 |
| X02 | C,R,A,Max 模型页 | 原生 DashScope text/multimodal、Batch、文件、模型目录和训练；R Conversations、GET、Cancel、Delete；A count_tokens | 每个端点按自身生命周期设计，含资源过期和拒绝，不把提交成功作业务成功 | 当前运行器没有对应原生操作 | blocked：需该协议或独立执行器 |

## 本地验证

- 60 个逻辑 Case 含 122 个协议定义，其中 107 个自动定义。按适用范围分别绑定百炼 Max、百炼 35B 和 vLLM 35B，CLI 共离线渲染 164 组模型和 Case 请求。13 个 Suite 通过生成器一致性检查，13 个 Plan 通过工作区目录和单轮调度验证。
- 本地 HTTP/SSE 传输模拟覆盖了 62 个判定样本，包括三种密文原始帧与续轮、错误密文、错误答复、JSON 字段类型、存储 ID、上下界截断、像素用量及模拟时间推进后的 1h 缓存。
- 百炼与自托管端点仍待联机验证。文本媒体为合成素材，沿用仓库的蓝圆 PNG、绿色 MP4，并新增内嵌的 1024 × 1024 蓝圆样本来比较图像 Token。
