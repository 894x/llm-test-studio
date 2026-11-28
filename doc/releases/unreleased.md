# 待发布

当前正式版本为 [v0.2.2](v0.2.2.md)。

- 快速性能测试默认使用 60 秒首字超时。首个正文或推理内容按时到达后，继续读取响应流。
  本地 HTTP 回归覆盖 OpenAI Chat、OpenAI Responses 和 Anthropic Messages 的首字超时、
  慢速尾流和旧任务的整请求超时。远程执行和降级要求见[兼容性政策](../compatibility-policy.md)。

- 快速测试可将一个套件或计划并行投递到 OpenAI Chat、OpenAI Responses 和
  Anthropic Messages。报告页按用例对齐三种协议，支持查看原始证据。
  桌面和 runner 共用 SQLite v5 迁移及执行能力检查，升级与降级见
  [兼容性政策](../compatibility-policy.md)。Kimi K3.1 TTL 本地验收覆盖
  计划每路 18 次请求、套件每路 14 次请求，以及单路缺失 MSH 头时的报告结果。

- 协议对比报告每个协议显示一列用例总结果。TTFT、TPOT 和请求证据
  可在用例展开后查看。MSH 响应头数值与 usage 冲突时，新运行的 MSH
  分项判失败。旧报告的存在性
  通过显示为「MSH 头齐全（旧规则）」。

- Kimi 缓存与 TTL 综合对账新增必过的 MSH 响应头检查。5m 和 1h 两档头均须
  合法且齐全。报告执行详情显示独立 MSH 结果。规则适用于新修订的内置用例，
  既有报告按保存的结论展示。升级与降级说明见[兼容性政策](../compatibility-policy.md)。
  本地验证覆盖三协议 JSON/SSE、缺整组或单档响应头、重复及非法值、重复读取时
  第二步缺头，以及历史两项详情和新增三项详情。对两份保存的 Chat 报告做了只读回放，
  两份均重现 5 个非流式通过、5 个流式因缺 MSH 头失败。前端全量 1192 个测试通过。

- Kimi 缓存与 TTL 综合对账的 5m、1h JSON/SSE 读取用例改用随机首发前缀，
  第二次原样重发。三协议新批次即使用同一个 seed 提交也会换前缀。
  本地 HTTP 回归验证跨批次隔离与逐字节重放。执行端能力及降级要求见
  [兼容性政策](../compatibility-policy.md)。
