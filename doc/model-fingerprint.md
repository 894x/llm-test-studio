# 模型指纹采样 V2

V2 是桌面端当前的内置指纹题集。它包含 48 道 Case 和 1 个 Suite，采用 OpenAI Chat Completions 单轮、非流式请求。七类题的配额和每道题的观测目标见 [V2 题稿](model-fingerprint-v2-probes.md)。

1. 在「模型与渠道」配置欲核验的渠道及模型映射。
2. 在「快速测试 → 指纹测试」选择渠道和模型，填写并发数和单请求超时。默认并发 8、超时 30 秒。也可在「计划」中运行「模型指纹采样 V2 · 48 × 5」。每道题发送 5 次，共 240 个请求，无预热。
3. 报告归档后，从指纹测试历史或「报告」都会打开同一详情页。右上角「报告导出」提供 JSON、HTML、PNG、PDF 和复制 PNG。完整样本要求 48 道题各有 5 条 HTTP 200 且正常结束的响应。符合这一条件但格式不合要求的答案计入 OTHER。超时、请求失败和截断计入样本缺口。

## 参考指纹与报告

V2 内置 DeepSeek Flash 官方基线。采集于北京时间 2026 年 12 月 9 日，使用 DeepSeek 官方 `deepseek-flash` 接口，关闭思考模式。单批覆盖 48 道探针，每题 5 条有效响应，共 240 条。打开 V2 报告或点击「重新对比」即可查看相似度和排名，无需再次请求渠道。[DeepSeek Chat Completions 文档](https://api-docs.deepseek.com/api/create-chat-completion/)

Kimi K3.1 Pro 的 V2 基线于同日 02:42–02:46 从 Moonshot 官方接口采集，使用 `reasoning_effort: low`。共 48 道探针、每题 5 条有效响应，与 DeepSeek Flash 共同参与 V2 候选排序。报告标明各基线的推理设置。[Moonshot Chat Completions 文档](https://platform.kimi.com/docs/api/chat)

内置参考样本按批次保存于 `data/fingerprints/v2`，每个模型可提供成对的 `<模型>.json` 采样配置和 `<模型>-reference.json` 计数文件。配置和 Case 请求定义参与摘要校验。参考样本尚未采齐时，可将 DeepSeek 官方端点的完整 V2 报告加入本地参考库。同一个 Run 只计一次。

比较使用逐题 Jensen–Shannon 距离的平均值，换算为 0–100 分。已有有效响应的题目才参与预览分。报告会标明归档题集版本，雷达图按该版本的类别展示分项结果。当前单批基线可用于相似度对比，批次间稳定性和身份匹配阈值仍待校准。

V1 和 V2 共用指纹报告页及导出、复制入口。已归档的 V1 报告可从快速测试历史或「报告」打开，继续使用 V1 的探针和参考指纹，已有答卷无需重跑。V1 采样定义只用于读历史，快速测试继续运行 V2。两版基线独立保存。
