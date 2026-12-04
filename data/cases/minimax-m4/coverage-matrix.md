# MiniMax M4 API 调研与覆盖矩阵

2026-12-04 核对 MiniMax 官方文档。目标是公开的 `MiniMax-M4`，覆盖 `POST /v1/chat/completions`（C）、`POST /v1/responses`（R）、`POST /anthropic/v1/messages`（A）的请求与响应契约，包括 JSON、SSE、文本、图片、视频、自定义工具和服务端搜索。预估 Token、模型目录、媒体上传与旧版原生路由列在矩阵末尾。MiniMax Code 产品行为、其他模型和第三方网关的自定义参数不属于这些端点的契约。

## 官方文档与请求配置

以下来源均于 **2026-12-04** 核对。矩阵中的简称指向对应文档。

- **G**　[模型调用与推理档位](https://platform.minimax.io/docs/guides/text-generation) · [中文发布公告](https://www.minimax.cn/blog/m4)
- **C**　[Chat Completions](https://platform.minimax.io/docs/api-reference/text-chat-openai) · [OpenAI SDK 兼容性](https://platform.minimax.io/docs/api-reference/text-openai-api)
- **R**　[Responses](https://platform.minimax.io/docs/api-reference/responses-create) · [Responses Token 预估](https://platform.minimax.io/docs/api-reference/responses-input-tokens)
- **A**　[Anthropic Messages](https://platform.minimax.io/docs/api-reference/text-chat-anthropic) · [Anthropic SDK 兼容性及 Token 预估](https://platform.minimax.io/docs/api-reference/text-anthropic-api)
- **T**　[客户端工具与交错思考](https://platform.minimax.io/docs/guides/text-m3-function-call) · **W**　[服务端工具](https://platform.minimax.io/docs/guides/server-tools)
- **P**　[自动前缀缓存](https://platform.minimax.io/docs/api-reference/text-prompt-caching) · **E**　[错误码](https://platform.minimax.io/docs/api-reference/errorcode) · [限流](https://platform.minimax.io/docs/guides/rate-limits)
- **F**　[上传媒体](https://platform.minimax.io/docs/api-reference/file-management-upload) · **M**　[模型列表](https://platform.minimax.io/docs/api-reference/models/openai/list-models) · **L**　[原生 Text Generation](https://platform.minimax.io/docs/api-reference/text-post)

| 协议 | 官方国际 Base URL | MiniMax 国内 Base URL | 推理强度 | 输出预算 |
|---|---|---|---|---|
| Chat Completions | `https://api.minimax.io/v1` | `https://api.minimax.cn/v1` | `reasoning_effort` | `max_completion_tokens`，兼容旧字段 `max_tokens` |
| Responses | `https://api.minimax.io/v1` | `https://api.minimax.cn/v1` | `reasoning.effort` | `max_output_tokens` |
| Anthropic Messages | `https://api.minimax.io/anthropic` | `https://api.minimax.cn/anthropic` | `output_config.effort` | `max_tokens` |

M4 总参数 2.74 万亿，每个 Token 激活 660 亿参数，支持文本、图像和视频输入，生成文本。三协议共用 `low`、`medium`、`high`、`xhigh`、`max`，省略时默认 `max`。自适应思考可能在简单一轮中省略思考输出。显式 `none` 被拒绝。C 与 A 端点文档写明输出上限 **262,144**、推荐上限 **131,072**，上下文窗口 **1,000,000** Token。R 文档写明推理消耗计入预算，并描述超预算后的 `incomplete`，未给出该参数的独立数值边界。R 的通用 Schema 把 `minimal` 列在枚举里，M4 专属说明仅列五档，故将其留作待核验项。 [国内模型调用](https://platform.minimax.cn/docs/guides/text-generation) · [国际模型调用](https://platform.minimax.io/docs/guides/text-generation)

截至核对日，国内每百万 Token 输入 ¥5、输出 ¥20、缓存读取 ¥0.30，国际对应 $0.80、$3.10、$0.05。 [国内定价](https://platform.minimax.cn/docs/pricing/overview) · [国际定价](https://platform.minimax.io/docs/pricing/overview)

## 套件与计划

每个协议分别提供连通性、文本与工具回归、参数拒绝、多模态四个 Suite，以及连通性、契约回归、多模态三个 Plan。契约回归 Plan 依次执行回归和拒绝 Suite。每个 Plan 使用 `single` 模式、并发 1、预热 0，各成员执行一次。两轮 Case 会发出两次 HTTP 请求。

| 协议 | 连通性 | 文本与工具回归 | 参数拒绝 | 多模态 |
|---|---:|---:|---:|---:|
| Chat Completions | 2 | 24 | 13 | 8 |
| Responses | 2 | 26 | 10 | 8 |
| Anthropic Messages | 2 | 22 | 14 | 8 |

在桌面端添加对应协议的渠道并绑定 `MiniMax-M4` 后，可从「计划」选择对应条目。上游模型标识区分大小写，由 Run 注入 Case 请求。CLI 可先列出 M4 Case，再对具体 Case 做单次离线渲染。示例使用国际 Chat 接口。

```powershell
go run ./cmd/llm-test-studio audit list --cases-root data/cases/minimax-m4 --suite openai-chat --format human
go run ./cmd/llm-test-studio audit run --dry-run --cases-root data/cases/minimax-m4 --suite openai-chat --base-url https://api.minimax.io/v1 --model MiniMax-M4 --case m4.text
```

多模态 Case 的 Base64 来自合成图形。PNG 为白底蓝色圆形，MP4 为纯绿色画面，10 秒、6 fps、160 × 160，边界 FPS 使用同一素材。图片断言蓝色，视频断言绿色。

缓存、搜索、高输出预算和 `reasoning_split=false` 使用 `manual` 模式。需要单独执行时，将相应 Case 复制到独立目录，在副本中把 `execution_mode` 设为 `automatic`，用 `--cases-root` 指向该目录并显式选择 `--case m4.…`。262,144 和 262,145 两项使用短提示词检查准入与响应，实际最大生成量仍待验证。

## 契约矩阵

Case key 统一加 `m4.` 前缀。所有行作用域均为 MiniMax 官方 `MiniMax-M4`，证据为 T0 本地加载及请求检查，或注明尚无实现。T1 为短请求，T2 为入参/拒绝，T3 为依赖账户、缓存、长预算或外部资源的显式执行。除非文档指定 HTTP 400，Schema 驱动的负例断言 HTTP 400 或 Chat 文档化的明确参数错误码，实际传输形式有待联机核验。

| 行 | 来源 / 协议 | 路径、类型、缺省值与依赖 | 必测分区与结果 | Case / 层级 | 状态 |
|---|---|---|---|---|---|
| H01 | G,C,R,A,E | 各 POST 路径、必填 JSON 与 Bearer；A 支持 `x-api-key`，客户端同时发送 `anthropic-version` | 供应商路由和正常鉴权成功；缺失/无效/过期凭据、错误头、A 双鉴权路径分别核验 | `text`，T1；认证专项 T2 | partial：缺认证和头变体 |
| H02 | G,C,R,A,M,E | `model` 必填字符串，Run 注入 | 正确 ID 回显；缺失、未知或账户无权分别验证；模型列表包含精确 ID | `text`、`model_list`（C），T1 | partial：执行器注入 model，鉴权环境待准备 |
| I01 | C,A,R | `messages`（C/A）数组或 `input`（R）字符串/对象数组，必填；R item 默认 `message` | 普通字符串、消息数组和前序消息；缺失、错类型、空、null 独立检查 | `text`、`history`、`input_missing`、`input_wrong_type`，T1/T2 | partial：空和 null 尚未定性 |
| I02 | C | `messages[].role/name/content`；角色 system/user/assistant/tool，同类角色区分可用 name；content 字符串或带 discriminator 的数组 | 角色历史、文本 part、真实 tool 结果；无效角色、缺 content、错类型 | `history`、`image_png`、`tool_replay`、`invalid_role`，T1/T2 | partial：name 条件和空 content |
| I03 | A | `system` 字符串或 text blocks；`messages[].role/content`；user/assistant 及兼容角色 user_system/group/sample_message_user/sample_message_ai；blocks 另有 mid_conv_system | 两种 system；常规 user/assistant 回合；其他角色、插入部位与错形态 | `history`、`system_blocks`、`invalid_role`，T1/T2 | partial：兼容角色、mid_conv_system 与空块 |
| I04 | R | `instructions` 字符串；`input[].type/role/content`，可含 reasoning、function_call、function_call_output；消息角色 user/assistant/system/developer/tool | system/developer/assistant/user 历史；text parts；reasoning summary、调用及结果的完整历史；非法角色/类型 | `history`、`image_png`、`tool_result_history`、`invalid_role`，T1/T2 | partial：tool 角色和原样动态历史 |
| I05 | A,R | `metadata` 可选；A 的 `user_id` 字符串，R 为字符串键值对象 | 省略、合法合成标识、错类型 | `metadata`，T1 | partial：错类型及账户侧关联 |
| G01 | G,C,R,A | 三协议强度字段是可选枚举；默认 max，M4 不可关闭 | 省略、五档逐一成功；none 400；未知值与错误类型均须拒绝；结果正文有效 | `effort_default`、`effort_low`、`effort_medium`、`effort_high`、`effort_xhigh`、`effort_max`、`effort_none`、`effort_unknown`、`effort_wrong_type`，T1/T2 | covered：证明用法与准入，各档思考量取决于题目 |
| G02 | R,G | `reasoning.effort=minimal` 在通用枚举内，M4 专属五档未列 | 独立核验准入和是否与某档同义 | 待确认供应商行为，T2 | documentation conflict |
| G03 | C,A,G | `thinking.type` 可选；M4 缺省 adaptive；disabled 返回 400 | 省略、adaptive 成功；disabled 拒绝；无效类型/空对象 | `effort_default`、`thinking_adaptive`、`thinking_disabled`，T1/T2 | partial：空对象、无效嵌套类型 |
| G04 | C | `reasoning_split` 可选 boolean；M4 思考单独返回，false 的处置方式未注明 | 缺省、true 且最终文本无 think 标签；false 观测处置；错类型 | `text`、`reasoning_split`、`reasoning_split_false`，T1/T2 | partial：false 观察和错类型未定 |
| G05 | C,A | 主输出预算整数，最小 1，M4 最大 262144；C 旧别名已弃用；实际溢出分别用 length/max_tokens | 0、1、常用值、262144、262145；文档缺省值未知；旧字段单独成功，双字段优先级未公布 | `budget_zero`、`budget_one`、`text`、`output_max`、`output_above`、`legacy_max_tokens`，T1/T2/T3 | partial：数值高边界手动观察，双字段需确认 |
| G06 | R | `max_output_tokens` 整数，思考占预算；无端点专属数值界 | 小预算：HTTP 200，`status=incomplete`、`incomplete_details.reason=max_output_tokens`、无 message；普通预算完成 | `budget_one`、`text`，T1 | partial：最小/最大和省略值缺端点级证据 |
| G07 | C,A,R | `temperature` 数值，固定 1；`top_p` 数值，固定 .95，C/A 传入时仍须在 (0,1] | 省略、合法非默认、C/A 下开界内外/上闭界及上溢；多样本证明实际忽略 | `text`、`sampling_overrides`、`top_p_zero`、`top_p_near_zero`、`top_p_upper`、`top_p_above`，T1/T2/T3 | partial：证明准入，固定采样效果需统计 |
| G08 | C | SDK 文档 `n=1`；忽略 presence_penalty/frequency_penalty/logit_bias；弃用 function_call；无音频输入契约 | 显式 1、0/2、单独改变被忽略字段、废弃字段观察、unsupported audio | `single_choice`，T1/T2 | partial：n 边界、ignored 与音频负例 |
| G09 | A | SDK 文档忽略 `top_k/stop_sequences/mcp_servers/context_management/container`；system、tool 和 blocks 中的 `cache_control.type=ephemeral` 不支持 M4 | stop 命中词仍出现；其他字段分别对照；显式 cache_control 处置仍未注明 | `ignored_stop_sequence`，T1/T2 | partial：其余字段和 cache_control 待核验 |
| G10 | R | `text.format.type` 可选，默认且唯一公开值 text；`parallel_tool_calls/store/truncation/previous_response_id/conversation/safety_identifier` 有固定返回值；M4 `service_tier=null` | 显式 text 和正常正文；分别改变兼容字段并检查固定响应；JSON 格式和服务级别传入处理需核验 | `text_format`、`ignored_parallel`、`ignored_store`、`ignored_truncation`、`ignored_previous_response`、`ignored_conversation`、`ignored_safety_identifier`、`service_tier`，T1/T2 | partial：未承诺格式的拒绝与 service_tier 入参 |
| S01 | C,A,R | `stream` 可选 boolean，默认 false；C `stream_options.include_usage` 默认 false | JSON 省略/显式 false；SSE 完成，C usage 在末帧、A message_stop，R response.completed；错类型 | `text`、`text_stream`、`stream_without_usage`、`stream_wrong_type`，T1/T2 | partial：仅验证代表性事件和终态，断连/重试待验证 |
| S02 | C,A,R | JSON `id/model/object`（A 使用 `type/role`）；C `created/choices[].index/message/finish_reason`，R `created_at/status/output/output_text/error/incomplete_details`，A `content/stop_reason`；思考字段按需（C reasoning_content、A thinking+signature、R reasoning item） | 三协议文本、截断、工具终态；思考出现时需独立且形态正确；C content_filter、安全标志与错误信封，R failed、A pause_turn | `text`、`budget_one`、`tool_call`、`thinking_shape`，T1 | partial：时间戳、R 输出项状态与注解、A SSE stop_sequence，以及专用安全与失败终态待补 |
| S03 | C,A,R,P | 用量整数/算术；C prompt/completion/total 见缓存示例，C SSE 最低保证 total；R input/output/total 与 input_tokens_details.cached_tokens、output_tokens_details.reasoning_tokens；A input/output 与 cache_creation_input_tokens/cache_read_input_tokens | 检查 JSON/SSE 的用量来源、字段类型和适用的总数加和；缓存字段可缺省，出现时非负；分档边界见缓存 | `usage`、`text_stream`、`cache_prefix`，T1/T3 | partial：缓存与思考计量未联机 |
| T01 | C,A,R,T | C function.type/name/parameters/description；R 工具 type/name/parameters/description；A name/input_schema/description；A/R tool_choice 支持 auto；C 使用 tools | 省略/auto、明示所用工具名，校验合成 SKU 的 JSON 参数；缺名称与不支持 choice 区分 | `tool_call`、`tool_stream`、`tool_missing_name`、`tool_choice_unsupported`，T1/T2 | partial：工具集合基数、Schema 关键字与并行未定 |
| T02 | C,A,R,T | C message.tool_calls[].id/type/function.name/arguments 与 tool_call_id；A 为 tool_use.id/name/input、tool_result.tool_use_id/content（string 或块）、thinking/signature；R 为 function_call.call_id/name/arguments 与 function_call_output.call_id/output（string 或块）、reasoning.summary[] | 首轮工具调用，原样回放与匹配 ID，模型给出只存在于结果中的标记；错 ID 与多调用 | `tool_replay`（C 动态）、`tool_result_history`（A/R 固定历史）、`tool_stream`，T1/T2 | partial：A/R 有可选前置块，当前模板不能按类型取动态调用 ID；错 ID、块形结果及多工具待实现 |
| T03 | W,A,R | 服务端 `web_search_20250305`（A）或 `web_search`（R）；A server_tool_use/result/citations 与 pause_turn，R web_search_call/action/status/annotations | 必须观察实际搜索调用及最终回复；额度暂停、续传、失败、流式事件、引用对象 | `server_search` 手动，T3 | partial：只实现 JSON 代表场景 |
| V01 | C,A,R | 文本、图片、视频 union；C 用 URL 对象，A 用 base64 或 url source，R 用 string 或对象；A raw Base64 需 media_type | PNG/JPEG/GIF/WebP 与 URL/Base64；缺 source/url/data、格式错误与错 discriminator | `image_png`、`video_mp4`、`media_missing_source`，T1/T2 | partial：URL、其余 MIME 与错 shape |
| V02 | C,A,R,F | 媒体 `detail=low/default/high`；C/A 的图片和三协议的视频支持 `max_long_side_pixel`；视频 `fps` 默认 2，闭区间 [.2,5]；MOV 的 URL MIME 和 Base64 MIME 有别 | 默认、每档 detail，至少一项可证缩放；FPS .19/.2/默认/5/5.01；MP4/AVI/MOV/MKV、无视频流、mm_file:// | `image_detail_low`、`image_detail_high`、`image_png`、`video_mp4`、`video_fps_min`、`video_fps_max`、`video_fps_below`、`video_fps_above`，T1/T2/T3 | partial：长边、其他格式、上传资源 |
| V03 | C,A,R | 单图 10 MB；内嵌/URL 视频 50 MB，上传 512 MB；Body 128 MB；200 图/20 视频跨历史；宽高为正且比例至多 200:1；时长 (0,30min]；采帧数 `round(duration × fps / 2) × 2` 在 [2, 原始帧数]；缩放帧宽 × 高 × 帧数 ÷ 2 ≤ 301056000，long side 各档 504/672/1288 | 每项测最大值、+1，尺寸/时长下边界；duration 与 fps 联合选点，超采帧和超像素 | 需要可重复的大素材、真实上传和隔离预算，T3 | deferred |
| B01 | G,C,R,A,E | 1,000,000 Token 窗口；输入、历史和输出预算会交互，C/A/R 端点未提供统一准入公式 | Token 预估后做上下文临界三点与不同预算决策表，区分准入超限和输出截断 | 需要精确分词、实测边界与授权，T3 | deferred |
| B02 | P,C,A,R | 自动前缀缓存，按 system → tools → user；C/R 用量下 cached_tokens，A cache_read_input_tokens；R prompt_cache_key；未给出精确 TTL/门槛 | 相同请求重放有正命中；变化前缀、TTL、隔离和 R key 路由对照 | `cache_prefix` 手动、`response_cache_key`，T1/T3 | partial：命中工作流已写，TTL/隔离待供应商条件 |
| E01 | E,C,A,R | transport 400/401/403/404/413/429/500/529 以各端点为准；C 另有 base_resp（如 2013/2014/1039），A error.type/message/request_id，R error.code/message 和失败状态；流式 error | 文档化请求错误；余额、授权、限流、超大 Body、服务端失败和流中断分别核验 | 参数拒绝 Suite，T2；其他需受控账户或上游，T3 | partial |
| X01 | M,R,A,L,F | `GET /v1/models` 与单模型详情，A 模型目录；`POST /v1/responses/input_tokens`、`POST /anthropic/v1/messages/count_tokens`；原生 `/v1/text/chatcompletion_v2`；上传/引用/过期 | 核对模型 ID；Token 预估无生成、格式和大小边界；分别验证原生调用、文件生命周期 | `model_list`（C），T1；其余缺现有 Case 操作入口，T0/T3 | blocked：需要对应操作或独立验证工具 |

## 本地验证记录

- 64 个逻辑 Case，共 143 个协议定义，其中 133 个自动定义通过 CLI 离线渲染。12 个 Suite 通过生成器一致性检查，9 个 Plan 通过真实目录加载和单轮调度校验。
- 52 项本地 HTTP/SSE 模拟覆盖三种协议的响应、截断、参数拒绝、分片工具调用与反例，另核验 Chat 动态回放、缓存前缀复用、合成媒体准入形态。
- 未向 MiniMax 发起推理请求。各协议的上下文边界、真实缓存、服务端搜索、账户错误、全部媒体尺寸与格式仍缺供应商执行证据。
