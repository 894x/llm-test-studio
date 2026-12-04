# Seedance 2.x 火山方舟 API 覆盖矩阵

核对日期为 2026-12-04。范围是火山方舟北京区原生 API 的 `POST /api/v3/contents/generations/tasks` 和随后对新任务的 `GET /api/v3/contents/generations/tasks/{id}`。包含文生视频、首帧和首尾帧、全模态参考、编辑、延长、样片，以及任务提交与终态。运行时按 Suite 说明选择对应的 Model ID。已有 Case 和 Suite 可继续通过原入口执行。

| 文档中的系列 | 精确模型版本 | 与用例选择相关的差异 |
| --- | --- | --- |
| 2.0 | `doubao-seedance-2-0-260128` | 4–15 秒或自动时长，480p–4K，音频参考须搭配图或视频 |
| 2.0 Fast、Mini | `doubao-seedance-2-0-fast-260128`、`doubao-seedance-2-0-mini-260615` | 同 2.0 的时长和参考规则，输出分辨率限 480p、720p |
| 2.5 | `doubao-seedance-2-5-260628` | 4–30 秒或自动时长，480p–4K，支持仅音频参考、MOV、样片 |
| 2.5 Flash | `doubao-seedance-2-5-flash-261115` | 同 2.5 的时长和任务类型规则，输出分辨率限 480p、720p，素材数量上限较低 |

以下各行的 A–E 均为 2026-12-04 核对的官方文档。历史 1.x 模型、其他网关的兼容接口、既有任务的列举和删除由各自契约定义。

- A [创建视频生成任务](https://console.volcengine.com/ark/region:cn-beijing/docs/create-video-generation-task-api)
- B [查询视频生成任务](https://console.volcengine.com/ark/region:cn-beijing/docs/get-video-generation-task-api)
- C [Seedance 2.0 系列](https://docs.volcengine.com/docs/ark/seedance-2-0?lang=zh)
- D [Seedance 2.5 系列](https://console.volcengine.com/ark/region:cn-beijing/docs/seedance-2-5)
- E [火山方舟错误码](https://console.volcengine.com/ark/region:cn-beijing/docs/error-codes)

## 判定与执行条件

- **生成成功**要求首次 POST 成功并返回任务 ID，GET 查询同一任务得到成功终态和视频 URL。字段有查询回显时，断言目标值或可接受范围。视频 URL 校验格式，媒体内容另需下载解码。
- **提交拒绝**要求首次 POST HTTP 400、相符的方舟错误码和错误信息、无任务 ID。媒体文件规则欠缺公开的校验阶段时，另接受创建成功后查询到的 `failed`，且两条路径各有完整断言。
- **任务失败**要求 POST 成功、确实轮询、GET HTTP 2xx、同一任务处于 `failed` 终态，以及对应的 `error.code`、非空错误信息和无视频结果。2.5 任务类型冲突和类型识别不符分别核对 `InvalidParameter.TaskTypeConstraint`、`InvalidParameter.TaskTypeMismatch`。
- T0 为加载、请求生成与本地模拟。T1 为普通生成，T2 为参数拒绝或应进入失败终态的请求，T3 为长时长、高分辨率、多媒体或依赖外部上下文的运行。新增 Case 均为非默认。真实执行须依 Suite 说明选择模型和素材。

## 创建与查询契约

| 字段或交互 | 形状、默认与依赖 | 必测值和判定 | 适用模型、来源和档位 | Case 或待补验证 |
| --- | --- | --- | --- | --- |
| POST、GET、JSON 请求、Bearer | 有效账号及模型，提交返回 `id`，查询路径使用该 ID | 成功和拒绝路径分别核对首请求、任务 ID、轮询与终态。缺失、无效鉴权期待 401 `AuthenticationError` | 全部 A/B/E，T0–T2 | 生成、拒绝、失败用例覆盖路由及有权账户前提。缺失和无效凭证需要单独的渠道绑定 |
| `model` | 必填字符串，Model ID 或推理 Endpoint ID，运行绑定写入 | 当前各模型、未知 ID 404、缺失、错误类型 | 全部 A/C/D/E，T0/T2 | Suite 列明型号。Case 模板无法改写运行绑定，未知 ID 需在测试渠道配置 |
| `content` | 必填、非空的对象数组 | 纯文本、合法媒体组合、缺省、null、空数组、对象和非法项 | 全部 A，T1/T2 | `s2.content.*`、`s2.reference.*`、V001–V006 |
| `content[*].type`、`text` | 项的判别字段必填。提示词项必有文本，媒体输入可省略提示词 | 支持的各类项、缺失、未知类型、错误 JSON 类型。文档的中英文长度是建议值 | 全部 A，T1/T2 | `s2.content.*` |
| `image_url`、`video_url`、`audio_url` 及各自 `.url` | 匹配的对象及字符串地址必填。图片与音频支持 Base64，三个媒体类型支持公网 URL 与已授权素材 ID | 对象缺失或类型错误、地址缺失或类型错误、图片坏 Base64、可用样例。账号内素材 ID 和真人授权另需实物 | 全部 A/C/D，T1/T2 | `s2.content.*`、`s2.image.*`、`s2.reference.*` |
| `content[*].role`、组合 | 单首帧可省略角色。首尾帧须各有对应角色。参考媒体须有类型匹配的角色且与帧模式互斥 | 首帧缺省、首尾帧、仅尾帧、两张首帧、角色错误、首帧与参考混合、音频单独及有效组合 | 全部 A/C/D，T1/T2 | `s2.frames.*`、`s2.content.*`、`s2.reference.*` |
| 图片尺寸、比例和数量 | 宽高 300–6000 px，宽高比 0.4–2.5。参考数量按 2.0、2.5 Flash、2.5 分别为 9、10、30 | 两侧相邻值、端点、普通中间值、各数量上限及上限加一。首尾帧同图允许，异比例按首帧适配 | A/C/D，T1–T3 | `s2.image.*`、`s2.frames.*`、`s2.reference.*` |
| 图片、音频体积与请求体 | 图片严格小于 30 MB，音频单段最多 15 MB，请求最多 64 MB | 各自阈值前后、恰好阈值、Base64 与 URL 传法、有效/无效编码 | A，T3 | 需要可控大素材和独立上传请求。当前 Case 文档和请求渲染有更低的大小上限 |
| 视频约束 | MP4/MOV、公网 URL/素材 ID。每段 2–15 或 2–30 秒，编辑至少 4 秒。总长最多 15 或 30 秒。每段最多 200 MB、24–60 FPS、边长 300–6000、宽高比 0.4–2.5。像素区间下限 407696，上限 2.0 为 8295044、2.5 为 8847360 | 单段/总长与各几何、编码、大小、帧率边界分别改变一项。数量上限为 3/5/10，数量测试需用各段时长合计仍合规的不同视频 | A/C/D，T1–T3 | `s2.reference.*`、`s2.omni.*` 使用官方素材覆盖正常视频与部分相邻条件。精确边界需要可控制作并供方舟访问的视频集 |
| 音频约束 | WAV/MP3，单段及总长 2.0 最多 15 秒、2.5 最多 30 秒，单段至少 2 秒；数量 3/5/10 | min−1、min、区间内部、max、max+1。总长与数量分别保持另一约束有效 | A/C/D，T1–T3 | `s2.audio.*` 使用可重现音频样本。输入编码、体积和素材 ID 的覆盖情况单独记录 |
| `duration` | 整数，2.0 的区间为 4–15，2.5 为 4–30；支持 `-1`，2.5 缺省为自动，编辑仅允许 `-1` | 3、4、区间内、15/16、30/31、-1/-2、缺省与类型错误。核对业务结果和最终秒数 | A/B/C/D，T1–T3 | `s2.duration.*`、`s2.omni.*`。2.0 当前创建文档未指定确切缺省秒数 |
| `resolution` | 字符串，缺省 720p。各模型至少支持 480p/720p，标准 2.0、2.5 另支持 1080p/4k | 显式各档与缺省核对回显，未知枚举、数值类型、轻量型号高分辨率拒绝 | A/B/C/D，T1–T3 | `s2.resolution.*` |
| `ratio` | 字符串，缺省 adaptive 或显式六种固定比例；2.5 的帧、编辑及延长场景仅允许 adaptive | 六种枚举、adaptive 与缺省、无效枚举及类型。任务依赖分为提交拒绝和已创建任务失败 | A/B/C/D，T1/T2 | `s2.ratio.*`、`s2.frames.*`、`s2.omni.*`、`s2.failure.*` |
| `generate_audio` | 布尔值，缺省 true | 缺省、true、false 核对查询回显，非法类型拒绝 | A/B，T1/T2 | `s2.audio-output.*`，音轨存在与声道数另需下载 |
| `watermark` | 布尔值，缺省 false | 缺省、true、false 可成功生成；错误类型拒绝 | A，T1/T2 | `s2.watermark.*`。画面水印实际像素另需解码 |
| `output_format` | 2.5 系列的 mp4 或 mov，缺省 mp4 | 缺省、显式两种及错误枚举、类型，核对查询回显 | A/B/D，T1/T2 | `s2.format.*` |
| `return_last_frame` | 布尔值，缺省 false | 缺省、false 无尾帧 URL，true 返回 URL，错误类型拒绝 | A/B，T1/T2 | `s2.last-frame.*`。JPEG、宽高及水印依赖媒体验证 |
| `execution_expires_after` | 整数秒，3600–259200，缺省 172800 | min−1、min、区间内、max、max+1、缺省和错误类型 | A/B，T1/T2 | `s2.expires.*` 断言设置的秒数。实际排队超时见终态行 |
| `priority` | 整数 0–9，缺省 0，同一 Endpoint 内排队优先。B 列出 2.0 系列与 2.5 标准版回显 | 缺省、-1、0、5、9、10、非整数 | A/B，T1–T3 | `s2.priority.*`。队列排序和 Flash 回显需独立证据 |
| `safety_identifier` | 可选英文字符串，最多 64 字符，稳定且每用户唯一 | 缺省、1/32/64 字符、65、非法类型，合法值必须原样返回 | A/B，T1/T2 | `s2.safety.*`，使用合成标识 |
| `callback_url` | 可选通知地址，状态变化时 POST，成功/失败通知有重试约定 | 省略、错误类型、有效地址收到规定状态与内容，受控超时验证重试 | A/B，T2/T3 | `s2.callback.*`。可控公网回调接收端与回执无法由当前轮询 Case 断言 |
| `tools`、`tools[*].type` | 可选对象数组，唯一文档工具为 `web_search`，模型决定是否执行 | 缺省、合法启用、数组错误、type 缺失/错误/未知；使用时计数与工具字段 | A/B/C/D，T1–T3 | `s2.tools.*`。搜索开通、使用次数与实时结果需要独立证据 |
| `omni_reference_task_type` | 2.5 系列的 auto、reference、edit、extend，缺省 auto。编辑需要视频且 4–30 秒、adaptive、自动时长，延长需要视频且 adaptive | 每个枚举、缺省、错误枚举/类型、缺视频、编辑/延长参数冲突。显式请求前置拒绝，auto 的冲突与模型识别不符进入失败终态 | A/B/D/E，T1–T3 | `s2.omni.*`、`s2.failure.*` |
| `draft`、`content[*].draft_task.id` | 2.5 标准版。样片 480p，缺省 false。第二次提交使用同模型有效样片 ID，分辨率必须 1080p 或 4k，自动复用的字段禁止覆盖。新样片 ID 14 天，以前的样片按 7 天规则 | 创建样片和正式视频、非法 Draft 分辨率/类型、缺失或非法 ID、复用字段冲突、跨模型和过期 | A/B/D，T1–T3 | `s2.draft.*`。第二阶段依赖同一账号真实 ID，自动串联、跨模型和过期需额外验证 |
| 任务状态、错误、取消和过期 | queued/running 可继续查询；succeeded、failed、cancelled、expired 结束。一般任务 ID 7 天，下载地址 24 小时，2.5 系列最多 100 次下载 | 模拟非终态后成功或失败、任务 ID 一致、首次拒绝和轮询错误不算任务失败、取消/过期独立于 failed | B/D/E，T0–T3 | `s2.failure.*` 和本地模拟。实际取消、排队超时与到期后的查询或下载依赖可控任务和时间 |
| 查询结果字段与计量 | id/model/status/content、error、created_at/updated_at、draft、duration/frames、framespersecond、分辨率/比例/音频/格式、优先级、用户标识、服务等级、过期设置、tools/usage；成功时可取视频及可选尾帧 | 任务 ID 一致、返回视频、字段级断言、计量 `total_tokens=completion_tokens`；2.x 不支持 Flex。旧接口的 frames 等以已发布契约验证 | B/C/D，T1–T3 | `s2.result.*`、各参数用例。端点别名、工具实际用量、真视频规格和下载限制需额外证据 |


## 场景 Suite

[Suite 清单](../../suites/seedance/seedance-2x.suite-profiles.json)收录可运行用例的有序成员及模型要求。运行时为选中的 Suite 绑定一个适用模型和渠道。按协议执行 CLI 的 `--all-cases` 会包含全部启用的自动 Case，按场景选择 Suite 或显式 Case ID 可以匹配模型和测试费用。

| 场景 | Suite key 后缀 | 主要证据 |
| --- | --- | --- |
| 输出规格与参数 | `output-parameters`、`duration-2-0`、`parameters-2-5`、`high-resolution` | 最终输出的时长、宽高比、分辨率、音频、帧、格式或成功生成 |
| 非法输入 | `invalid-input`、`invalid-input-2-0`、`invalid-input-2-5`、`invalid-resolution-light` | 按文档断言提交拒绝或媒体验证导致的失败终态 |
| 排队参数 | `scheduling`、`priority` | 过期设置和优先级回显、拒绝不合法的输入 |
| 首尾帧和参考素材 | `frames`、`image-boundaries`、`reference-2-0`、`multimodal-reference`、`reference-2-5` | 首尾帧角色、可用的全模态组合、图片尺寸和宽高比 |
| 参考数量及时长 | `reference-count-2-0`、`reference-count-2-5-flash`、`reference-count-2-5`、`audio-duration-2-0`、`audio-duration-2-5` | 参考图片和音频数量界限、音频单段和总时长、2.0 的三段视频 |
| 编辑与异步失败 | `editing-2-5`、`task-failure-2-5`、`task-classification-2-5` | 成功编辑或延长、首尾帧比例冲突、根据模型对编辑意图的判定核对任务类型错误 |
| 特定能力 | `draft-2-5`、`web-search` | 样片开关及 480p 约束、联网搜索配置及可取得的用量 |

Suite key 以 `seedance.` 开头。编辑、视频参考和分类场景引用方舟文档中的公开视频样本。图片采用合成 PNG，音频采用可由请求模板重建的合成 WAV。上游访问公开样例以及搜索开通情况属于真实执行的前提。

## 验证与剩余条件

- 本次新增 193 条 Case，其中 86 条预期生成成功，66 条预期提交拒绝，34 条可在提交或任务阶段发现无效媒体或参数，5 条要求任务失败终态，另有 2 条样片成片 Case 等待同账号有效的样片 ID，保持禁用。生成的 25 个新 Suite 与原连通性 Suite 共引用 197 条启用 Case。
- 可重复的本地证据包括编解码校验、Suite 引用与生成一致性、CLI 请求预览、内联 PNG/WAV 解码，以及来自本地 HTTPS 响应的提交与轮询判定。模型分类、上游策略、真成片和计费有待实跑采证。
- 视频素材的精确时长与合计时长、数量、容器、帧率、尺寸、像素和体积的剩余边界需要独立可控的公网样本。图片和音频的格式、体积、素材 ID、64 MB 请求限制、回调重试、下载时效、取消、过期与历史样片 ID 也需要额外素材、运行环境或请求能力。上述行按各自前提保留为部分覆盖或待验证。
- 生成的文件使用现有 Case 3、Suite 1 结构，运行中由原生 Seedance 协议负责请求与轮询。已有标识、已保存引用和连通性 Suite 均可按原方式读取。
