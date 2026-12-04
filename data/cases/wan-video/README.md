# Wan 3.0 视频 API 边界用例

[English](README.en.md) | [简体中文](README.md)

本目录提供 `wan3.0-video` 和 `wan3.0-video-prime` 共用的内置测试用例。Wan 使用 DashScope 异步任务协议。创建任务后根据 `output.task_id` 轮询 `/api/v1/tasks/{task_id}`，成功任务必须返回 `output.video_url`。

Run 绑定上游模型与凭据，Suite 采用 schema 1 并保存有序 Case 引用和输入映射。

## 目录范围

Wan 3.0 共有 191 个 Case 定义。其中 70 个自动用例、117 个禁用模板和 4 个禁用的模型修改用例。4 个模型修改用例已退出 Suite，完整矩阵 Suite 保留 187 个引用。

Wan 2.x 的内置 Case 和 Suite 已退出可选目录。已保存的引用仍可按原 ID 运行，CLI 可通过原 Case key 显式选择。详见[兼容性说明](../../../doc/compatibility-policy.md#待发布-wan-内置测试目录调整)。

所有内置用例都不是默认用例。Wan 3.0 已落盘 191 个具体 Case，完整清单见 [Wan 3.0 具体测试 Case 矩阵](wan3-case-matrix.md)：70 个自动 Case 覆盖无需外部素材的字段/类型/枚举/默认值/数值边界，117 个禁用模板精确记录素材、环境与产物 oracle 的前置条件。

自动负向用例可在创建阶段 HTTP 400，或创建成功后任务进入 `FAILED` 时通过；两个阶段都必须同时含稳定的 provider `code` 与 `message`，且错误码属于官方 `InvalidParameter` 参数错误族。欠费、鉴权、限流、网关故障或仅有任务受理的 2xx 都不能冒充“边界被正确拒绝”。

## 执行安全

视频生成会计费。可先使用 `--dry-run` 检查选中的版本、请求体和模型注入；真实运行保持 `--concurrency 1`，点击开始或运行命令后直接执行。本次构建只做静态、模拟服务器和 dry-run 验证，没有调用真实百炼接口。

素材输入、音频输入、最长时长成功生成等依赖外部资产或支出较高的 Case 以 `enabled=false` 的具体模板落盘，使用 `fixture://wan3/...` 描述所需确定性素材，并在 Case 描述与矩阵 中记录启用门槛；没有伪造 provider 文件 ID，也不会进入运行计划。

## Wan 3.0 Suite 分层

`wan3.0-video` 与 `wan3.0-video-prime` 共用五个场景 Suite。每次 Run 选择一个模型，可分别执行低成本烟测或自动合同验证，也可查看待素材的完整矩阵。

| 场景 | Case 数 | 组成 | 用途 |
|---|---:|---|---|
| 连通性测试 | 1 | 1 个 2 秒/480P 正向 Case | 最小成本证明鉴权、路由、任务轮询和结果 URL |
| 基本功能测试 | 6 | 5 个短正向 + 1 个必填负向 | 覆盖基础生成、比例、音频、Prompt 扩写、水印与输入校验 |
| 参数拒绝测试 | 35 | 35 个自动负向 | 验证类型、枚举、必填与数值边界在创建或任务终态稳定拒绝 |
| 完整测试（自动可执行） | 70 | 35 个自动正向 + 35 个自动负向 | 不依赖外部 fixture 的完整自动合同集合；包含高时长 Case，成本高于基本功能测试 |
| 完整矩阵（含禁用模板） | 187 | 70 个自动 + 117 个禁用模板 | 仅用于审阅完整合同与后续启用；当前不能直接作为可运行 Plan |

创建 Suite 不会触发真实调用；只有用户启动运行后才执行选中的任务。真实执行应选择前四类自动 Suite；187 Case 的完整矩阵含禁用模板，只有逐项满足 fixture/oracle 前置条件并启用后才能转为可运行 Plan。

## 资料

- [Wan 3.0 视频生成 API](https://help.aliyun.com/zh/model-studio/wan3-video-generation-api-reference)
- [百炼 API 错误码](https://help.aliyun.com/zh/model-studio/error-code/)
- [用户提供的百炼控制台模型页](https://bailian.console.aliyun.com/cn-beijing?tab=api#/api/?type=model&url=3049634)

约束提取日期：2026-09-05。控制台页需要登录态并由前端渲染，本矩阵的可验证依据使用公开的阿里云官方 API 文档。
