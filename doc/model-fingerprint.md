# 模型指纹采样

有效样本、相似度公式、候选排名和矩阵的解读方式见 [模型指纹评判标准](model-fingerprint-evaluation.md)。

V4 是快速测试的默认版本：在 V3 的 96 道题基础上**保留 66 道高区分探针，按原类别和中英 48:48 槽位替换 30 道低区分或仅区分非思考模式的探针**（替换题序 33、40、42、48、53、55、58、61–65、71–81、84、88–93），每题采样 10 次（共 960 次）。V3 保持 96 × 5 次，仍可选。V3 沿用 39 道 V2 探针，替换原题序中的 07、12、15、16、18、22、27、28、45，并保留 30、31、42、47 供复核。七类配额在 V3 与 V4 中均为偏好选择 24、措辞判断 20、数据边界 20、处理策略 12、指令遵循 8、代码语义 6、短推理 6。探针采用 OpenAI Chat Completions 单轮、非流式请求，选项固定为 A、B、C、D。每题的观测目标随 Case 保存。[V2 题稿](model-fingerprint-v2-probes.md)

1. 在「模型与渠道」配置欲核验的渠道及模型映射。
2. 在「快速测试 → 指纹测试」选择题集版本、渠道和模型，填写并发数和单请求超时。默认并发 8、超时 30 秒。V4 每轮 960 个请求，V3 每轮 480 个请求，V2 每轮 240 个请求，均无预热。V4 比 V3 多一倍请求，实际费用和耗时视渠道而定。也可在「计划」中运行相应的内置采样计划。
3. 报告归档后，从指纹测试历史或「报告」都会打开同一详情页。右上角「报告导出」提供 JSON、HTML、PNG、PDF 和复制 PNG。V4 完整样本要求 96 道题各有 10 条 HTTP 200 且正常结束的响应（V3 为每题 5 条）。失败不自动补采。符合这一条件但格式不合要求的答案计入 OTHER。超时、请求失败和截断计入样本缺口。

开始前可填写多行备注。提交后的备注会显示在归档报告及其导出中，重启后从测试历史回填也会恢复。

V3 内置 DeepSeek Flash、Kimi K3、Kimi K3.1 Pro、GLM-5.3、GLM-5.3-Flash 和 GLM-5.4 的官方基线。每个模型采一批，96 道探针各 5 条有效响应，共 480 条。六个基线于北京时间 2026 年 12 月 9 日采集。V3 报告可逐一对比该版本的候选模型。V1–V3 的历史报告继续按各自版本查询原有参考库。

V4 内置 DeepSeek Flash、DeepSeek-V4-Pro、Kimi K3、Kimi K3.1 Pro、GLM-5.3、GLM-5.3-Flash、GLM-5.4、MiniMax-M4、MiniMax-M3、Qwen4-Max 和 Qwen3.8-Max 共十一款官方基线。每个模型均覆盖清洗后的 96 道探针、每题 10 条有效响应，共 960 条，采集于北京时间 2026 年 12 月 10–11 日。报告、对比矩阵与内置矩阵均直接使用这十一份 V4 完整官方基线（`V4 参考 · 960 / 960 条`），不再沿用 V3 参考。V1–V3 的历史报告继续按各自版本查询原有参考库，已归档的原始样本、旧导出文件与 V1–V3 参考均不改写。

## 参考指纹与报告

V2 内置 DeepSeek Flash 官方基线。采集于北京时间 2026 年 12 月 9 日，使用 DeepSeek 官方 `deepseek-flash` 接口，关闭思考模式。单批覆盖 48 道探针，每题 5 条有效响应，共 240 条。打开 V2 报告或点击「重新对比」即可查看相似度和排名，无需再次请求渠道。[DeepSeek Chat Completions 文档](https://api-docs.deepseek.com/api/create-chat-completion/)

Kimi K3.1 Pro 的 V2 基线于同日 02:42–02:46 从 Moonshot 官方接口采集，使用 `reasoning_effort: low`。共 48 道探针、每题 5 条有效响应，与 DeepSeek Flash 共同参与 V2 候选排序。报告标明各基线的推理设置。[Moonshot Chat Completions 文档](https://platform.kimi.com/docs/api/chat)

Kimi K3 的 V2 基线于同日 02:57–03:01 从 Moonshot 官方接口以 `kimi-k3` 和 `reasoning_effort: low` 采集。48 道探针各有 5 条有效响应，作为独立候选，与 DeepSeek Flash、Kimi K3.1 Pro 一起参与排序。[Moonshot Chat Completions 文档](https://platform.kimi.com/docs/api/chat)

V2–V4 按模型应用对应题集的采样参数，保留原题干与选项。Kimi K3、K3.1 Pro 与 V4 的 MiniMax-M4 使用 `reasoning_effort: low` 和 `max_completion_tokens: 2048`；V4 的 MiniMax-M3 在此基础上启用 `reasoning_split: true` 以将思考内容从正文中拆分；V4 的 Qwen4-Max、Qwen3.8-Max 使用 `reasoning_effort: low` 和 `max_tokens: 2048`。GLM-5.3、GLM-5.3-Flash、GLM-5.4 以及 V4 的 DeepSeek Flash、DeepSeek-V4-Pro 使用 `thinking.type: enabled`、`reasoning_effort: low` 和 `max_tokens: 2048`（V4 全部十一款内置参考统一采用低思考档）。V2–V3 的 DeepSeek Flash 保持 `thinking.type: disabled` 和 `max_tokens: 64`。所有请求均为单轮非流式。相似度反映各模型在所记录生成设置下的答案分布。渠道需支持并透传这些参数。旧报告保留各自当时的请求和答卷。

内置参考样本按题集版本和批次保存于 `data/fingerprints/v2`、`data/fingerprints/v3` 与 `data/fingerprints/v4`。每个模型使用成对的 `<模型>.json` 采样配置和 `<模型>-reference.json` 计数文件。配置和 Case 请求定义参与摘要校验。用于录入的 Run 不与自身的参考计数评分，同一个 Run 只计一次。渠道对比矩阵在对应单元格标注已录入。

比较使用逐题 Jensen–Shannon 距离的平均值，换算为 0–100 分。已有有效响应的题目才参与预览分。报告会标明归档题集版本，雷达图按该版本的类别展示分项结果。当前单批基线可用于相似度对比，批次间稳定性和身份匹配阈值仍待校准。

四个版本共用指纹报告页及导出、复制入口。已归档的 V1–V3 报告可从快速测试历史或「报告」打开，按原题集和基线对比，已有答卷无需重跑。V1 采样定义只用于读取历史。
