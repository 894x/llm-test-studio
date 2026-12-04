# 待发布

当前正式版本为 [v0.2.2](v0.2.2.md)。

- Wan 3.0 标准版和 Prime 在原生协议下共用五个场景 Suite，运行时选择实际模型。25 个 Wan 2.x
  Case 和 15 个 Suite 退出可选目录。已保存的 Plan 和旧 Prime Suite 引用继续解析，CLI
  仍支持通过 `--case` 显式选择旧 Case。升级说明见[兼容性政策](../compatibility-policy.md#待发布-wan-内置测试目录调整)。

- Wan 3.0 标准版和 Prime 的完整测试矩阵可在两个网关协议下选择。每条协议提供五个
  场景 Suite，包含 70 个自动用例和 117 个禁用模板。原生 Wan Suite 继续可用。
  请求映射、断言和前置条件见[网关测试矩阵](../../data/cases/wan-video/wan3-gateway-matrix.md)。

- 快速功能测试新增 `/v1/videos` 和 `/v1/video/generations` 两个协议选项。选择
  对应的连通性套件，即可测试 Wan 3、MiniMax H3 和 Seedance 的创建、轮询和结果解析。
  模型下拉内置 Wan 3.0 标准版和 Prime、Seedance 2.0 标准版、Fast 和 Mini、
  Seedance 2.5 标准版和 Flash，以及 MiniMax H3。手动填写地址时可按所选网关或原生
  协议选择模型，也可以直接填写渠道提供的模型 ID。模型下拉按内容向右展开，空间不足时
  长 ID 自动换行。远程执行和降级见[兼容性政策](../compatibility-policy.md)。

- 修复独立 HTML 报告中的详情入口。点击单份报告的用例名、结论色块或对比报告的结果格，会打开对应的归档请求。
  已有历史报告可直接重新导出。

- 桌面 HTML 报告新增「请求与响应」附录，按用例、请求 ID 和步骤展示已归档的
  请求体、响应体及 SSE 事件。历史报告可直接重新导出，载荷沿用采集时的脱敏与大小限制。
  纯性能报告没有归档载荷时会在附录中提示。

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
