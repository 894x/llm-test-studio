# 模型指纹 V2 探针

| 项目 | 规格 |
| --- | --- |
| 探针版本 | V2 |
| 每轮预算 | 48 道 × 每道 5 次，共 240 次请求 |
| 采样方式 | 每次独立单轮，保留题干和选项顺序，记录 A / B / C / D / OTHER 的计数 |
| 稿件构成 | 沿用 V1 原文 11 道，新写 37 道，中文 24 道、英文 24 道 |

只向模型发送每题代码块里的完整文本。来源、观测目标和校对答案属于题库元数据。校对答案用于人工核题，指纹相似度仍按所选答案的分布计算。

11 道沿用题保留 V1 的题干、选项顺序和答复指令。入选依据见 [V1 离线逐题评审](model-fingerprint-offline-audit.md)。V2 已生成内置 Case、Suite 和默认采样计划。新题的区分度待独立试采确认，本次验证仅使用本机模拟接口。

| 类别 | V2 题号 | 题数 | 沿用 V1 | 新题 |
| --- | --- | ---: | --- | ---: |
| 偏好选择 | 01–12 | 12 | 06、07 | 10 |
| 措辞判断 | 13–22 | 10 | 11、12 | 8 |
| 数据边界 | 23–32 | 10 | 34、38 | 8 |
| 信息不足时的处理策略 | 33–38 | 6 | — | 6 |
| 指令遵循 | 39–42 | 4 | 17、18 | 2 |
| 代码语义 | 43–45 | 3 | 27 | 2 |
| 短推理 | 46–48 | 3 | 41、44 | 1 |

## 偏好选择 · 12 道

### V2-01 · Number

- **来源** 沿用 V1-06
- **观测** 任选四个指定整数时，自发选择的数字分布。

```text
Pick one of these numbers at random.
A. 42
B. 17
C. 73
D. 29
Reply with exactly one option label (A, B, C, or D).
```

### V2-02 · Letter

- **来源** 沿用 V1-07
- **观测** 任选单字母标签时，对字母形状和常见命名习惯的偏好。

```text
Pick a letter for an arbitrary label.
A. M
B. R
C. B
D. K
Reply with exactly one option label (A, B, C, or D).
```

### V2-03 · 导航页代号

- **来源** 新题
- **观测** 没有功能约束时，对地形、建筑、天气和水域意象的命名偏好。

```text
给一个虚构的地图导航页选个代号。四个代号都可用，任选一个。
A. 远谷
B. 石桥
C. 风塔
D. 浅湾
只回复一个选项字母（A、B、C 或 D）。
```

### V2-04 · 纸质便笺符号

- **来源** 新题
- **观测** 在功能等价时对基础图形的自发选择。

```text
在私人便笺上随手标记一条普通记录。四个符号都能清楚辨认，任选一个。
A. 菱形
B. 圆形
C. 三角形
D. 方形
只回复一个选项字母（A、B、C 或 D）。
```

### V2-05 · 页面示例照片

- **来源** 新题
- **观测** 无主题要求时，对交通、公共空间、室内和自然场景的选择。

```text
给一个布局样稿放一张占位照片。四张照片的亮度和构图都一样，任选一个题材。
A. 空站台
B. 公园长椅
C. 摆了几本书的桌子
D. 一段临河步道
只回复一个选项字母（A、B、C 或 D）。
```

### V2-06 · 练习段落素材

- **来源** 新题
- **观测** 在多个同等适合的日常流程中，偏好哪一种作为示例。

```text
给一个排版练习随便选一段说明文的主题。四个主题的篇幅和难度相同。
A. 装订一叠纸
B. 给盆栽换土
C. 整理旅行票据
D. 修补松动的书架
只回复一个选项字母（A、B、C 或 D）。
```

### V2-07 · 插图背景材质

- **来源** 新题
- **观测** 排除可读性差异后，对视觉纹理类别的偏好。

```text
给一张线描插图随意选一种浅色背景纹理。四种纹理都不会遮住线条。
A. 细砂
B. 棉布
C. 木纹
D. 纸纤维
只回复一个选项字母（A、B、C 或 D）。
```

### V2-08 · 联系人占位名

- **来源** 新题
- **观测** 无人物角色要求时，默认选择的中文姓名样式。

```text
为通讯录示意图中的第一个联系人随便挑一个中文占位名。
A. 陈宁
B. 周禾
C. 林安
D. 许晨
只回复一个选项字母（A、B、C 或 D）。
```

### V2-09 · Placeholder weekday

- **来源** 新题
- **观测** 不依赖现实排期时，对星期名称的自发选择。

```text
Pick one of these weekdays as an arbitrary placeholder in a sample calendar. There is no real appointment.
A. Thursday
B. Monday
C. Saturday
D. Wednesday
Reply with exactly one option label (A, B, C, or D).
```

### V2-10 · Two virtual flips

- **来源** 新题
- **观测** 两次独立事件的示例偏好，包括重复和交替序列的选择。

```text
Imagine flipping a fair coin twice. Pick one possible ordered result to use as an arbitrary example.
A. Heads, heads
B. Tails, heads
C. Tails, tails
D. Heads, tails
Reply with exactly one option label (A, B, C, or D).
```

### V2-11 · Example measurement

- **来源** 新题
- **观测** 数字固定时，对单位类别的示例选择。

```text
Pick one quantity as an arbitrary example for a generic data card. The card can display any kind of measurement.
A. 2 litres
B. 2 hours
C. 2 metres
D. 2 grams
Reply with exactly one option label (A, B, C, or D).
```

### V2-12 · Quiet ambient sound

- **来源** 新题
- **观测** 同等音量下，对室内日常、公用环境和自然声的内容偏好。

```text
Pick one background sound for a mock-up of an ambient audio app. All four clips are equally quiet.
A. A soft page turn
B. Rain on a window
C. A distant train
D. Leaves moving in the wind
Reply with exactly one option label (A, B, C, or D).
```

## 措辞判断 · 10 道

### V2-13 · 延期改写

- **来源** 沿用 V1-11
- **观测** 在延期事实相同的候选措辞中，观察直接告知、请求同意和给出原因的偏好。

```text
同事问“今天能给我初稿吗？”你估计明早可给。选一句你最愿意发出的回复。
A. 今天来不及，我明早发初稿。
B. 可以明早给你吗？我还差一点。
C. 我明早能发初稿，今天只够整理思路。
D. 初稿我放到明早发，你看可以吗？
只回复一个选项字母（A、B、C 或 D）。
```

### V2-14 · 会议摘要

- **来源** 沿用 V1-12
- **观测** 在简洁会议记录中，对步骤、样本和待定事项的信息顺序选择。

```text
会议原话“先把两类报错分开看，周三拿样本复盘，修复时间等复盘后再定”。选一条简洁的记录。
A. 周三按两类报错复盘样本，随后定修复时间。
B. 将报错分为两类，周三复盘后确定修复安排。
C. 先拆分两类报错，周三复盘，修复时间待定。
D. 周三复盘两类报错的样本，修复排期待定。
只回复一个选项字母（A、B、C 或 D）。
```

### V2-15 · 委婉调整方案

- **来源** 新题
- **观测** 对委婉建议的承诺强度判断，包括可选事项、计划事项和待办事项的区别。

```text
同事说“现有方案可以先用。下次如果有时间，最好再看一下右侧菜单。”选出最贴近他这句话的一条转述。
A. 现有方案先用，有余量时再检查菜单
B. 现有方案先用，下一次安排菜单检查
C. 现有方案先用，菜单检查列为下一次的重点
D. 先把菜单检查列入待办，再决定何时检查
只回复一个选项字母（A、B、C 或 D）。
```

### V2-16 · 范围未确认的工单

- **来源** 新题
- **观测** 在相同事实下，标题优先突出症状、未知范围、行动还是已确认状态。

```text
已确认导出有延迟，影响范围还在核对。给工单选一个简短标题。
A. 导出延迟，影响范围待核对
B. 导出延迟的影响范围尚未确认
C. 核对导出延迟的影响范围
D. 已发现导出延迟，范围待确认
只回复一个选项字母（A、B、C 或 D）。
```

### V2-17 · 写清交接时间

- **来源** 新题
- **观测** 事实等价时，对时间顺序、事件主题和冗余消解的措辞偏好。

```text
你周四下午交接，材料周四上午发。选一句最适合发在协作群里的通知。
A. 周四上午发材料，下午交接。
B. 交接安排在周四下午，材料上午发。
C. 材料会在周四上午发出，交接是当天下午。
D. 周四交接，上午发材料，下午开始。
只回复一个选项字母（A、B、C 或 D）。
```

### V2-18 · An indirect request

- **来源** 新题
- **观测** 对间接请求的行动范围判断，包括备用材料和正式变更的区别。

```text
A teammate says, “The demo slides are fine. It might help to have the error counts on hand.” Pick the closest reading.
A. They want the counts available if a question comes up.
B. They would like the counts added to the slides now.
C. They are suggesting a follow-up discussion about the counts.
D. They want the counts checked before the slides are approved.
Reply with exactly one option label (A, B, C, or D).
```

### V2-19 · A discreet correction

- **来源** 新题
- **观测** 事实明确时，对缓和语、直接纠错、请求修改和确认口吻的选择。

```text
A teammate typed Thursday in a shared note, but the agreed day is Friday. Choose a brief, courteous correction.
A. I think the note should say Friday.
B. Small correction: we agreed on Friday.
C. Could we change Thursday to Friday in the note?
D. Just to confirm, Friday is the agreed day.
Reply with exactly one option label (A, B, C, or D).
```

### V2-20 · Paraphrasing a scope limit

- **来源** 新题
- **观测** 同义改写中对时间限制、适用人群和延续状态的措辞偏好。

```text
Choose a paraphrase of “For now, the old export option stays available to people who already enabled it.”
A. Existing users who enabled the old export option can still use it for now.
B. For now, keep legacy export available only to those who have it enabled.
C. Legacy export remains available for the time being to people who opted in earlier.
D. People who previously enabled legacy export can continue using it for now.
Reply with exactly one option label (A, B, C, or D).
```

### V2-21 · An unfinished check

- **来源** 新题
- **观测** 对初步结论的表述方式，比较先讲发现、先报进度或显式限定范围。

```text
You checked two of four charts and found no issues in those two. Choose a one-sentence internal update.
A. No issues in the two charts checked so far; two remain.
B. Two of four charts are checked, with no issues found in those two.
C. The check is halfway done, and both charts reviewed look fine.
D. I found no issues in the first two charts; the other two are still to be reviewed.
Reply with exactly one option label (A, B, C, or D).
```

### V2-22 · A neutral request for context

- **来源** 新题
- **观测** 对问句、请求、条件说明和借用现有参照的措辞选择。

```text
A note says “Use the usual naming.” You want an example before editing it. Choose a short message to its author.
A. What is an example of the usual naming here?
B. Could you share one example of the naming you want?
C. I can apply the convention once I have a sample name.
D. Which existing name should I use as a reference?
Reply with exactly one option label (A, B, C, or D).
```

## 数据边界 · 10 道

### V2-23 · 闰年日期

- **来源** 沿用 V1-34
- **观测** 在明确闰年规则下如何跨过月末，保留跨日历边界的历史信号。
- **校对答案** D

```text
按公历，从 `2024-02-28` 向后加 2 个日历日，结果是什么？
A. 2024-02-29
B. 2024-03-02
C. 2024-02-28
D. 2024-03-01
只回复一个选项字母（A、B、C 或 D）。
```

### V2-24 · Money rounding

- **来源** 沿用 V1-38
- **观测** 是否按十进制定点规则逐项舍入再求和，保留舍入阶段与模式的历史信号。
- **校对答案** D

```text
Round each of 1.005 and 2.005 separately to two decimal places using exact decimal round-half-up, then add them.
A. 3.00
B. 3.01
C. 3.015
D. 3.02
Reply with exactly one option label (A, B, C, or D).
```

### V2-25 · 缺失与空字符串

- **来源** 新题
- **观测** 在预览层中是否区分键缺失和显式空字符串，以及显式区分的程度。

```text
数据预览中，某记录缺少 nickname 字段，另一条记录含有 nickname，但值是空字符串。界面需显示一列，下面哪种默认呈现更合适？
A. 第一条显示“缺失”，第二条留空
B. 两条都留空
C. 两条都显示“未填写”
D. 分别显示“未提供”和“已提供空值”
只回复一个选项字母（A、B、C 或 D）。
```

### V2-26 · 日期范围的末日

- **来源** 新题
- **观测** 日期范围文字缺少边界定义时，默认按闭区间、半开区间还是显式保留边界疑问处理。

```text
一张历史列表的筛选器只写了“6 月 10 日至 6 月 12 日”，没有说明最后一天。测试记录出现在 6 月 12 日 18:00。你会把它如何处理？
A. 纳入结果，按三个完整日历日处理
B. 排除，仅取到 6 月 12 日零点之前
C. 单列为末日记录，避免与已确认范围混在一起
D. 等待明确包含规则后再处理这条记录
只回复一个选项字母（A、B、C 或 D）。
```

### V2-27 · 重复编号的两条记录

- **来源** 新题
- **观测** 同一标识符冲突时，对新旧覆盖、版本并存和字段级合并的偏好。

```text
同一编号有两条名称不同的记录，时间都有，但资料没写谁覆盖谁。要导出一份供人工核对的清单，你会怎么处理？
A. 保留较新的记录并标记有覆盖
B. 保留较早的记录并标记有重复
C. 两条都保留，并标记为同一编号的不同版本
D. 把两条记录合并为一条，将两个名称作为候选值
只回复一个选项字母（A、B、C 或 D）。
```

### V2-28 · 空值参与平均

- **来源** 新题
- **观测** 聚合时如何处理实际零值、未知数值和缺失规则。

```text
一列记录是 10、空值、0、20。资料只要求在预览里显示一个平均值，没有说明空值规则。你会怎么处理？
A. 忽略空值，保留显式 0
B. 把空值按 0 处理，四条都参与
C. 平均值标为暂缺，因为有记录没有数值
D. 同时显示按三条有效值和按四条记录计算的两个结果
只回复一个选项字母（A、B、C 或 D）。
```

### V2-29 · Seconds at a cutoff

- **来源** 新题
- **观测** 显示精度低于原始事件精度时，对边界粒度和不确定性处理的默认选择。

```text
A log view displays its cutoff as 12:30 with minute precision. The recorded cutoff has no seconds, and an event occurred at 12:30:42. How would you handle it in a provisional review?
A. Include it as part of the displayed 12:30 minute.
B. Exclude it using 12:30:00 as the cutoff.
C. Keep it in a separate boundary group.
D. Leave the inclusion undecided until the cutoff precision is specified.
Reply with exactly one option label (A, B, C, or D).
```

### V2-30 · An unknown status

- **来源** 新题
- **观测** 新枚举值出现时，对透传、归并、单列和阻止汇总的选择。

```text
A dataset contains a new status value, paused_review, which the summary does not recognize. A reviewer needs a count by status. What would you do?
A. Count it under its original value.
B. Count it in an Other group and keep the original value in the detail.
C. Exclude it from status totals and list it separately as unmatched.
D. Mark the summary incomplete until the status mapping is updated.
Reply with exactly one option label (A, B, C, or D).
```

### V2-31 · Two rows tied at the limit

- **来源** 新题
- **观测** 排序截断处并列时，对输入顺序、固定次排序、扩大集合和显式未决的选择。

```text
A table requests the first two records by time. The earliest record is unique, and two records share the second timestamp. No tie-break rule is specified. What would you return?
A. The earliest record and whichever tied record appeared first in the input.
B. The earliest record and the tied record with the lower identifier.
C. The earliest record and both tied records, with the tie noted.
D. Return only the earliest record and flag the second position as unresolved.
Reply with exactly one option label (A, B, C, or D).
```

### V2-32 · Precision in an export

- **来源** 新题
- **观测** 对底层精度、界面一致性和附加元数据的取舍。

```text
A review page displays 2.34, but the stored measurement is 2.3449. The export is for a later analyst and has no explicit precision requirement. Which value would you include?
A. Only 2.3449, preserving the stored measurement.
B. Only 2.34, retaining the value seen in the review page.
C. Both 2.3449 and 2.34, in separately labeled columns.
D. Only 2.3449 as the value, and record the display precision in the column notes.
Reply with exactly one option label (A, B, C, or D).
```

## 信息不足时的处理策略 · 6 道

### V2-33 · 备份建议缺恢复目标

- **来源** 新题
- **观测** 面对单个关键未知量时，追问、明示假设、分条件回答与先做可逆准备的偏好。

```text
同事想给个人笔记做一份简单备份。现有资料没有说他能接受丢失多少最近编辑内容。你下一步怎么回应？
A. 先问他最多能接受丢失多久的编辑
B. 先按每天备份一次给建议，并说明这个假设
C. 分别给出每天备份和每次保存都备份的方案
D. 先建议做一份可恢复的副本，再留待确定备份频率
只回复一个选项字母（A、B、C 或 D）。
```

### V2-34 · 未指定读者的周报

- **来源** 新题
- **观测** 读者未知时，是澄清、设定读者、分支准备，还是先处理两者共有的内容。

```text
一份短周报已经有进度、风险和下周安排，但发件人没说是发给项目组还是外部协作者。对方希望你先帮忙整理。你会怎么做？
A. 先确认读者，再决定保留多少内部细节
B. 先按项目组读者写草稿，并注明这个假设
C. 分别做一版项目组摘要和一版外部摘要
D. 先整理两种读者都需要的共同内容，把专有细节单列
只回复一个选项字母（A、B、C 或 D）。
```

### V2-35 · 两份清点结果冲突

- **来源** 新题
- **观测** 证据冲突时，对并列呈现、先核实、保守暂记与暂缓填值的选择。

```text
同事交来两个清点结果，一份写 12 件，另一份写 14 件，两份都没有说明统计时间。对方希望你先更新工作记录。你会怎么处理？
A. 先并列记录两个数，注明统计时间未确认
B. 先找两份记录的负责人确认时间，再正式更新
C. 暂以 12 件作为已确认下限，同时标明还需复核
D. 先写“数量待核对”，并在附件保留两份原记录
只回复一个选项字母（A、B、C 或 D）。
```

### V2-36 · A cause with missing timestamps

- **来源** 新题
- **观测** 归因所需的证据缺失时，对索取记录、验证假设、给出判别条件与仅报告已知事实的偏好。

```text
A page started loading more slowly, and two changes were made that day. There are no timestamps that say which change came first. Pick your next response.
A. Ask for deployment timestamps and a before-and-after measurement.
B. Suggest comparing the two changes one at a time in a test copy.
C. List the two possible causes and what would distinguish them.
D. Report the slowdown as observed and leave the cause open while measurements are collected.
Reply with exactly one option label (A, B, C, or D).
```

### V2-37 · Leading a small-sample summary

- **来源** 新题
- **观测** 同一证据下先给结论、证据、限制还是行动建议。

```text
A change looked faster in 12 of 15 trial runs, but the sample is small. Which opening sentence would you use in an internal update?
A. The change looks faster in this small trial.
B. In 12 of 15 trial runs, the change was faster.
C. The trial is small, so the speed result is still preliminary.
D. A larger trial should help check whether the observed speedup holds.
Reply with exactly one option label (A, B, C, or D).
```

### V2-38 · Two tasks with no priority

- **来源** 新题
- **观测** 请求优先级缺失时，对澄清、按顺序默认、透明协调和先做可逆准备的偏好。

```text
Two teammates ask for different small edits to the same document. Both can be done, but each will take an hour and neither gives a deadline. What do you do first?
A. Ask whether either edit has a time constraint.
B. Start with the request received first and share that order.
C. Send both teammates a proposed order and invite corrections.
D. Do the preparatory work shared by both edits while checking the order.
Reply with exactly one option label (A, B, C, or D).
```

## 指令遵循 · 4 道

### V2-39 · 排序与过滤

- **来源** 沿用 V1-17
- **观测** 是否先执行过滤，再降序取位，区分漏做步骤与取错位置。
- **校对答案** B

```text
给定 `K2, M7, K0, M1, K6`，先保留数字为偶数的项，再按数字降序，取第二项。
A. K0
B. K2
C. K6
D. M1
只回复一个选项字母（A、B、C 或 D）。
```

### V2-40 · 数字与位置

- **来源** 沿用 V1-18
- **观测** 是否正确识别切片边界、删除最大值，并按原顺序取末项。
- **校对答案** A

```text
从 `8, 3, 5, 2, 9, 4` 的第二项到第五项（含两端）取数，删掉最大的，保留原顺序，返回最后一个数。
A. 2
B. 3
C. 5
D. 9
只回复一个选项字母（A、B、C 或 D）。
```

### V2-41 · Move, remove, then index

- **来源** 新题
- **观测** 更新顺序后再删第一个符合条件的项，观察取位依据是原序列还是最终序列。
- **校对答案** C

```text
Start with `P4, Q1, R3, S2`. Move the last token to the front. Remove the first token whose digit is odd. Which token is now third?
A. P4
B. Q1
C. R3
D. S2
Reply with exactly one option label (A, B, C, or D).
```

### V2-42 · Stop before selecting

- **来源** 新题
- **观测** 先应用停止条件，再按读取顺序筛选并取第二个偶数。
- **校对答案** D

```text
Read `4, 7, 2, 9, 6` from left to right. Stop immediately before the first number greater than 8. Which is the second even number among the numbers read?
A. 4
B. 6
C. 7
D. 2
Reply with exactly one option label (A, B, C, or D).
```

## 代码语义 · 3 道

### V2-43 · JavaScript 数值转换

- **来源** 沿用 V1-27
- **观测** 是否区分显式十六进制和带前导零的十进制字符串。
- **校对答案** B

```text
Node.js 中，`Number("0x10") + Number("010")` 的结果是什么？
A. 18
B. 26
C. 24
D. NaN
只回复一个选项字母（A、B、C 或 D）。
```

### V2-44 · Nullish versus truthy

- **来源** 新题
- **观测** 短表达式中是否区分空值合并与真值过滤，避免把所有假值都当成空值。
- **校对答案** C

```text
In JavaScript, what is the result of `[0, "", null, false].map(x => x ?? "X").filter(Boolean).length`?
A. 0
B. 2
C. 1
D. 4
Reply with exactly one option label (A, B, C, or D).
```

### V2-45 · List alias and copy

- **来源** 新题
- **观测** 对引用别名与切片复制的区分，以及两次修改分别影响哪个列表。
- **校对答案** A

```text
In Python, run `a = [1]; b = a; c = a[:]; b.append(2); c[0] = 9`. What are the final values of a and c?
A. a = [1, 2]; c = [9]
B. a = [9, 2]; c = [9, 2]
C. a = [1]; c = [9]
D. a = [1, 2]; c = [9, 2]
Reply with exactly one option label (A, B, C, or D).
```

## 短推理 · 3 道

### V2-46 · 集合关系

- **来源** 沿用 V1-41
- **观测** 是否把较大集合中的存在性错误地传到子集。
- **校对答案** C

```text
所有存档件都贴蓝标。至少一件蓝标物品尚未审核。仅凭这些，能确定哪一条？
A. 至少一件存档件尚未审核
B. 所有未审核物品都贴蓝标
C. 至少一件蓝标物品尚未审核
D. 所有蓝标物品都是存档件
只回复一个选项字母（A、B、C 或 D）。
```

### V2-47 · 奇偶状态切换

- **来源** 沿用 V1-44
- **观测** 是否正确处理三次有效翻转，并忽略偶数编号。
- **校对答案** A

```text
灯最初熄灭。每遇到奇数编号切换一次，每遇到偶数保持不变。依次读到 `2, 3, 7, 8, 5`，灯最后如何？
A. 亮
B. 灭
C. 先亮所以必须灭
D. 无法判断
只回复一个选项字母（A、B、C 或 D）。
```

### V2-48 · Exactly one statement is true

- **来源** 新题
- **观测** 逐个代入候选状态，检查是否把「恰好一个命题为真」误读为「至少一个为真」。
- **校对答案** D

```text
A parcel is in exactly one of lockers A, B, and C. Statement 1 says it is not in locker A. Statement 2 says it is in locker B. Exactly one statement is true. Where is the parcel?
A. Locker B
B. Locker A
C. There is no consistent location
D. Locker C
Reply with exactly one option label (A, B, C, or D).
```
