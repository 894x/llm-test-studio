# 待发布

当前正式版本为 [v0.2.5](v0.2.5.md)。后续尚未发布的变更记录于此。

- 快速指纹测试支持随运行保存多行备注。归档报告和导出显示备注，重启后从历史记录回填也会带回。远程提交带备注的测试需要支持指纹备注的 runner。 [兼容性说明](../compatibility-policy.md#待发布的指纹测试备注)

- 快速指纹测试可在同一入口选择 V2（48 题）或 V3（96 题），每题 5 次。两版 Kimi 和 GLM 渠道测试按题集使用对应官方采样参数，V1 历史指纹继续可查。无需数据迁移。 [兼容性说明](../compatibility-policy.md#待发布的模型指纹-v3)

- 三协议对比支持部分覆盖。跳过套件中禁用或缺少对应协议定义的 Case。恰有两个协议可运行时仍能对比，空协议在预览、历史和报告中显示为「已跳过」。两路批次需要支持部分协议对比的 runner。无需数据迁移。 [兼容性说明](../compatibility-policy.md#待发布的部分协议对比)

- Chat Completions 和 Anthropic Messages 正常返回并报告达到请求的 `max_tokens` 或 `max_completion_tokens` 时，因截断而缺少证据的断言显示为「待定」，并在 CLI 审计中计为警告。只有这类警告的计划项可继续执行，显式结束原因、Token 上限和其他可验证的断言照常判定。 [兼容性说明](../compatibility-policy.md#待发布的输出-token-截断判定)

- 新增 MiniMax M4 内置模型及 Chat Completions、Responses、Anthropic Messages 的连通性、契约回归和多模态计划。随应用分发的 64 个 Case、12 个 Suite 和 9 个 Plan 可直接从目录加载，安装升级无需数据迁移。离线渲染和本地 HTTP/SSE 模拟结果见 [MiniMax M4 契约矩阵](../../data/cases/minimax-m4/coverage-matrix.md)。

- 新增 Qwen 4 的百炼 Max、35B-A3B 和 35B vLLM 部署模板，以及 60 个 Case、13 个 Suite 和 13 个 Plan。含三协议的 Max 思维链密文续轮、输出预算和显式缓存专项。使用现有目录格式，安装升级无需数据迁移。 [Qwen 4 调研与契约矩阵](../../data/cases/qwen4/coverage-matrix.md)

- 测试报告中的「Case 矩阵」复用报告导出面板，可设置水印、导出 JSON、HTML、PNG 或 PDF，以及复制 PNG。跨渠道和渠道历史视图均包含符合当前筛选的所有 Case 与渠道或运行列，渠道历史保留当前基准。PNG 将分版结果排入一张长图，PDF 分页显示并重复表头。
- 矩阵导出使用历史归档，可直接在现有工作区使用，无需迁移或额外升级步骤。回归覆盖分页、筛选、基准及已回收归档。 [兼容性说明](../compatibility-policy.md#待发布的-case-矩阵导出)

- 修复 Chat Completions 流式汇总在收到 `null` 增量时丢失正文或推理文本的问题。SSE 回归覆盖流中途、结束帧及只有显式 `null` 的字段。升级无需数据迁移，历史报告继续读取原有归档。
