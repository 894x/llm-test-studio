# Kimi K3.1 Pro 渠道整改验收

## 范围与运行方式

依据《kimi-k3.1-pro 整改需求》2026-12-09 的十个编号；测试对象是配置了对应端点的 **目标渠道**，Run 的模型应绑定 `kimi-k3.1-pro`。覆盖 Chat Completions、Messages 和 Responses，不改网关本身，不将目标渠道的验收策略套到 Moonshot 官方、Anthropic 官方或其他供应商。

运行时在快测选择对应协议，再搜索 `Kimi K3.1 Pro 渠道整改` 选择专项 Suite。Suite 不会替用户选择渠道、模型或凭据。请先用短请求验收，外部视频、缓存和上下文使用分开的手动 Suite，不进入原有 Kimi Plan 或默认回归。运行任一在线 Suite 都可能产生费用。

| Suite | 协议 | 入口与成本 |
| --- | --- | --- |
| 短请求验收 | Chat Completions / Messages / Responses | 每协议独立执行，基础协议与参数回归（T1 / T2） |
| 视频 URL 手动复测 | Messages | 输入测试者控制、目标渠道可访问的 HTTPS MP4 URL；不要放私网地址、凭据或签名链接 |
| 视频识别与输入用量 | Messages | 仅用于支持视频的渠道。每种输入发两次请求；URL 须指向测试者控制的纯绿色 MP4，文件名不要提示颜色。只跑 base64 Case 时无需 URL。 |
| 严格 Anthropic 用量手动复测 | Messages | 仅用于目标渠道承诺不暴露 Kimi 扩展用量的模式 |
| 缓存手动复测 | Messages / Responses | Responses 核验四种回显组合及正写入用量；Messages 分别验证 1h 存活和 5m 过期，流式/非流式每个 Case 包含一次 6 分钟等待，不要以即时复测替代 |
| 1M 上下文手动观察 | Chat Completions | T3；需要准备窗内/窗外两个合成文本，确认渠道限额后手动运行 |

公开契约参考见现有的 [K3.1 Pro Chat 覆盖矩阵](../data/cases/kimi-k3.1-pro/coverage-matrix.md)、[三协议检查](kimi-protocol-checks.md) 和 [缓存用量说明](kimi-cache-usage.md)。本专项以附件的渠道观察及复测目标为准；下面显式区分附件复现、补充探针和待确认的验收口径。

## 逐项复测口径

| 附件编号 | Case / 关键分区 | 判定依据与限制 |
| --- | --- | --- |
| R1.1 | Responses `instructions` 对象 | 使用附件中的对象变体，要求 HTTP 400、`error.type=invalid_request_error` 和非空消息；500 或 400 错误类型都失败。 |
| R1.2 | Chat `logprobs=true` + `top_logprobs=5` × 默认 / `thinking.type=disabled` | 200 不够；要求正文和原生 token logprobs，且候选中有数值 logprob。逐个检查返回 token、候选 logprob 的类型和非正数值，每组允许 1–5 个候选（不把不足 5 个一概认定为错误）；关闭思考时要求无可见推理。两个变体各是一条 Case，不用 0 或 20 替代 5。 |
| R1.3 | Chat 未知 `reasoning_effort`；Messages `max_tokens` 缺失、0、负数，`tools`、`system`、`output_config` 类型及 `thinking.type` 非法枚举/类型；Responses `input` 对象 | 400 且原生错误类型/消息；Messages 额外要求 `type=error`。覆盖附件可识别的样本及明确列出的输入类别。附件没有 18+5 条完整原始清单，不能将补充探针冒充原样复现。 |
| R2.1 | Chat 两种 `chat_template_kwargs`，以及 Chat / Messages `thinking.type=disabled` | 允许有正文且无可见推理的 200，或明确指出 thinking 参数不支持的规范 400。普通 400、接受但仍返回推理均不通过。附件的表格与采集样本形态不完全一致，因此分别测试；Messages 使用实际采集的原生关闭开关，并要求没有 `thinking` 或 `redacted_thinking` 内容块。 |
| R3.1 | Messages base64、URL 视频 | 按附件给出的「不支持则拒绝」目标，要求 400 且消息明确提示不支持视频。保留上述严格拒绝策略。对宣称支持视频的渠道，另选「视频识别与输入用量」：相同提示的纯文本对照须答 NONE，增加绿色视频后须答 GREEN，且响应中的输入 token 数须高于对照。该结果验证本次素材和报告用量，不证明实际账单或任意视频理解能力。URL 无默认值。 |
| R4.1 | 三协议 SSE charset；Messages `stop_sequence`、`usage.inference_geo`、`signature_delta`；Responses 可空字段 | SSE 必须结束且响应头为 UTF‑8；未采集响应头判不可判定，采集后缺 charset 判失败。Messages 非流式要求 `stop_sequence` 存在（null 或字符串），用量不得包含 `inference_geo`；流式推理要求非空签名事件及合并后签名。附件未列出 Responses 原工具的九字段明细；当前显式探针集合为 `error`、`incomplete_details`、`instructions`、`metadata`、`previous_response_id`、`reasoning`、`conversation`、`usage`、`completed_at`，缺键或错误类型均失败。允许 null；非 null 时 instructions / previous_response_id 为字符串，completed_at 为整数，其余为对象。类型参考[仓库 Kimi Responses 字段表](../data/cases/kimi-k3/responses-coverage-matrix.md)，不声称与附件原工具逐项相同。 |
| R4.2 | Chat `max_tokens=1` | 要求 200、`finish_reason=length` 且原始 `usage.completion_tokens=1`。独立稳定性 Plan 串行执行十次，使用每条请求记录统计，不能自动推断渠道长期可用性。逐次记录结果；503 不会因为另一次通过而被覆盖。单次复测不代表稳定性统计。 |
| R4.3 | Messages 普通 `id`、SSE `message_start.message.id` | 要求 `msg_` 前缀；拒绝 OpenAI 用量路径 `completion_tokens_details`、`output_tokens_details.reasoning_tokens`，保留既有 Kimi 扩展 `output_tokens_details.thinking_tokens`。另有独立的严格 Anthropic 手动 Suite，在普通/流式都禁止整个 `output_tokens_details`。不要同时用互斥的 Kimi 原生用量与严格 Anthropic 口径要求同一响应。 |
| R4.4 | Responses 5m/1h × JSON/SSE；Messages `system[0].cache_control.ttl=1h` × JSON/SSE | Responses 检查原生顶层回显的 `mode`、`ttl` 与正 `cache_write_tokens`；Messages 核对首发写入 1h 档、不写入 5m 档，等待至少 6 分钟后原样重发并从同一前缀命中。另有块级 5m 对照，6 分钟后需未命中且重新写入 5m 档。顶层 `cache_control` 成功不能替代块级验收。 |
| R5.1 | Chat 1M 窗内 / 窗外观察 | 窗内输入应由匹配的 tokenizer 或服务端计数准备，成功响应必须返回 943,710–1,048,575 的 `usage.prompt_tokens`（为输出留 1 token）。窗外须由服务端报出 `model token limit: 1048576`，且 `requested` 明确大于该值；不接受 413 或未提供计数的通用 400 作为模型窗口证据。工具没有测定官方 tokenizer，也不把字符数当 token 数。 |

## 兼容性和验证

新增当前 schema 3 Case、schema 1 Suite、内置 Plan 和本地测试；不改旧 Case/Suite/Plan ID、断言、历史报告、公开协议、Wails 版本或用户数据。没有迁移或弃用；使用更新后的内置目录即可。见下方显式执行模式的兼容限制；旧版本不包含新 Suite。SSE 响应头检查需要已有的 `http_header_evidence` 能力；无法采集时不会假报通过。Messages TTL 用例沿用既有多步骤能力。

本地测试使用 HTTP/SSE 夹具验证请求及 verdict。缓存延时的正反判定使用合成证据，不在单元测试中等待六分钟。此处未运行付费渠道或构造实际 1M 请求；实时通过率、缓存存活和实际 tokenizer 边界仍须通道侧验证。

第一轮本地验证（2026-12-09）：34 个逻辑 Case（37 份协议定义），8 个独立 Suite；三个 manifest 的生成器 `--check` 均通过，生成器自身 7 个单元测试通过，`go test ./data/cases ./data/suites ./engine/apiaudit -count=1` 通过。当前无法取得在线官方文档内容，因此未将渠道整改口径重新宣称为最新官方契约；仍以仓库已记录的参考资料和附件复测目标为依据。

## 显式执行与稳定性 Plan（第二轮）

- `execution_mode: explicit` 表示用户明确选择 Case、Suite 或 Plan 后由执行器运行，不是人工判定。`manual` 仍然不可自动执行；`automatic` 的默认与 `--all-cases` 选择行为不变。`explicit` 不允许设为默认。原有发布 Case 的模式不变。
- 15 个耗时、输入依赖或渠道专用 Case 保持独立，选中后才执行。URL 和上下文输入无默认值，缺值仍拒绝。不要直接运行全部缓存 Case，Messages 四项串行约需 24 分钟等待，另计请求耗时。
- 新增三个协议的短请求验收 Plan 以及 Chat 输出上限稳定性 Plan（串行十次）。短请求 Plan 不包含显式 Case。报告保留逐次 HTTP 状态，可据 503 次数/10 样本计算发生率；没有新增全局聚合报表。
- 远程 runner 需声明 `explicit_case_execution` 才接受含新模式的作业；未声明时拒绝提交，旧 `automatic`/`manual` 数据与任务不受影响。旧版程序不认识新模式，若回退需移除或归档用新模式自定义的 Case 及引用它们的 Plan/Suite，保留备份；不能用旧版重新执行新定义。历史报告使用封存快照，不修改历史数据或数据库。
- 仍未获取原工具的 18+5 完整样本和九字段规范；1M 精确 tokenizer 与超过 4 MiB 的输入路径仍未实现。未在线执行任何渠道，不推断服务端整改结果。
当前专项：38 个逻辑 Case、41 份协议定义、9 个 Suite、4 个 Plan。R1.3 的深层参数组合、R2.1 的 Responses 和流式关闭开关尚未完整覆盖；不能将本地夹具通过等同渠道整改通过。
