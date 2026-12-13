# 咸话咸说 · 数字人短视频试播手册（D92 pilot runbook）

面向操作者的手册。每条命令、每个 brief 键都对应插件里已发布的实现；手册与代码不同步即为缺陷。
括号里的英文是代码里的真实键名与命令，照抄即可。

试播共三种形态：

| 形态 | `format` | 画面 |
| --- | --- | --- |
| 波形（编辑版口播） | `editorial` | 封面图 Ken-Burns + 字幕 + 声波条 + `AI生成` 角标 |
| 分屏画中画 | `hybrid-pip` | 上述画面 + 主播圆形气泡，只在指定时间窗出现 |
| 全屏口播 | `avatar` | 合成主播铺满画面 + 字幕 + 角标 |

模板在 `examples/pilot/{editorial,hybrid-pip,avatar}.brief.yaml`，直接复制改名即可。

---

## 1. 准备素材

1. **文案与配音**：VoxCPM2 生成解说音频（`media/episode.wav`）。长度按形态取：

   | 形态 | 音频长度 | 说明 |
   | --- | --- | --- |
   | `editorial` | 45 s 左右 | 模板默认 45 s，`durationTargetSec` 默认 60 s，取短者 |
   | `hybrid-pip`（分屏） | 45 s | 气泡只出现在两个窗口里，整段音频仍是 45 s |
   | `avatar`（全屏） | **15–18 s** | 一次 MuseTalk 任务；模型上限 25 s（约 533 s，见 §4），但实测只覆盖到 15 s |

2. **主播肖像**（`portrait`，`hybrid-pip` / `avatar` 必填）：正脸、纯色背景、方形裁切，`.png`/`.jpg`/`.webp`。
   只用本人的或已获得同意的肖像。
3. **封面与配图**（`images`，`editorial` / `hybrid-pip` 至少一张）：第一张同时作为 Content 的 `coverPath`。
4. **平台文案**：每平台分发的标题、正文、话题标签写在发布时的文案里，**不写进 brief**（brief 里的 CTA 是全平台通用的）。

## 2. 写 brief

最小可用样例（模板里的注释更全）：

```yaml
title: 咸话咸说 试播 · 画中画
audio: media/episode.wav          # 45 s
images: [media/cover.png]
format: hybrid-pip                # editorial | hybrid-pip | avatar
style: salty-pilot                # 咸话咸说 CTA + 品牌角标 + AI生成 always
portrait: media/host.png          # avatar / hybrid-pip 必填
clipId: C0000-02                  # 运营台账编号 C<集号>-<序号>，会写进 Content
presenterWindows:                 # 仅在 hybrid-pip；单位是成片时间轴（t=0 是第一帧）
  - { startSec: 0, endSec: 12 }
  - { startSec: 33, endSec: 45 }
```

规则（全部在渲染前校验，失败不会花 GPU 时间）：

- `presenterWindows` 必须按顺序、不重叠、长度大于 0，且结束时间不超过成片长度；空数组会被拒绝（想关掉气泡就用 `editorial`）。
- 每个窗口对应一次 MuseTalk 任务，窗口数与产物一一对应。窗口建议 8–15 s。
- `clipId` 必须是 `C` + 4 位集号 + `-` + 2 位序号（如 `C0012-02`）。
- 全屏 `avatar` 用 `clip: { startSec: 0, endSec: 18 }` 限定渲染区间，因为整段音频就是一次任务。
- GPU 提供者与卡型写在 runtime 里，不写进 brief（见 §3 的 `runtime_file`）。

## 3. 渲染

分步调试（三阶段，可在本地逐步看产物）：

```bash
# 1) 把 brief 解析成生成器请求：<run_dir>/<run_id>/request.json
kk stage run video-prepare examples/pilot/hybrid-pip.brief.yaml runs/20260101 pilot-01 runtime.yaml

# 2) 渲染（本地 editorial）；GPU 形态用同一入口，provider 由 runtime 决定
kk executor run video-gen --in runs/20260101/pilot-01/request.json --out runs/20260101/pilot-01/content.json

# 3) 校验成片确实是这一跑的产物（时长、分辨率、编码、时间戳）
kk stage run video-verify runs/20260101 pilot-01
```

正式一次跑完（推荐）：工作流交接、日志、校验都在里面。

```bash
spur workflow run kk-video-generate.yaml --vars '{
  "brief_file": "/abs/examples/pilot/hybrid-pip.brief.yaml",
  "run_dir": "/abs/runs/20260101",
  "runtime_file": "/abs/runtime.yaml",
  "works_root": "/abs/.works"
}'
```

`runtime.yaml`（`hybrid-pip` / `avatar` 需要 GPU；`editorial` 本地即可）：

```yaml
provider: musetalk
colab:
  gpu: T4
```

产物都在 `<run_dir>/<run_id>/`：`request.json`、`content.json`、`video.mp4`、`verification.json`、
`presenter-timing.jsonl`（有主播任务时）、`public/`（渲染用的暂存素材）。
**重跑必须换新的 `run_id`**：已经存在产物的目录会被拒绝，避免把上一跑的成片当成这一次的结果。

## 4. 看懂 `presenter-timing.jsonl` 与 600 s 预算

每个主播任务一行 JSON：

```json
{"window":1,"startSec":0,"endSec":12,"audioSec":12,"estimateSec":370,"totalSec":431.2,
 "stageSec":{"allocate":38.4,"upload":6.1,"exec":371.5,"download":9.8,"stop":5.4},
 "bootstrapSec":145.2,"inferenceSec":225.2,"clipId":"C0000-02"}
```

- `estimateSec`：提交前的估算，`220 + 12.5 × audioSec`（T4 实测模型，0534 按五次真实任务重标，估算比实测高 1–7%）。
- `stageSec`：runner 自己量的分段耗时；没执行到的阶段不会有键。
- `bootstrapSec` / `inferenceSec`：worker 自己报的（`env ready after`、`inference done after`），推理 = 后者 − 前者；读不到就是 `null`，不是猜的。
- `totalSec`：这一任务的台账总时长（CCU 记账用的就是它）。

**预算规则：任何单个 MuseTalk 任务都必须 < 600 s，估算超过 540 s（90%）会在提交前被拒绝。**
被拒时错误信息里带窗口编号、音频长度、估算值和上限——缩短窗口或缩短音频，**不要改超时**。

何时停下来上报：

1. 窗口估算被拒（≈25 s 以上）：先按 §2 改窗口；仍不合格就上报，不要拆分音频硬凑。
2. `durationSec` 接近 600 s（例如 ≥ 540 s）：记下该行 JSON，作为下一轮实测标定。
3. `inferenceSec` 明显偏离估算（> 30%）：记下来，这一集不再追加窗口。
4. 任何一次任务失败：`colab-musetalk-worker-<n>.log` 有完整 worker 输出，连同窗口编号一起上报。

## 5. 成片验收清单（发布前逐条打勾）

机器可判定的（看 `content.json`、`verification.json`、抽帧）：

- [ ] 时长等于 brief 的钩子窗口/`clip` 长度（`metadata.durationSec`，与 `ffprobe` 差 < 0.25 s）。
- [ ] 1080×1920、H.264 + AAC、约 30 fps（`verification.json` 已校验）。
- [ ] 首帧与末帧都能看到 `AI生成` 角标，且**只有一个**（分屏形态最容易出双角标）。
- [ ] 分屏形态：气泡只在 `presenterWindows` 内出现，窗口之间看不到气泡，进出是硬切。
- [ ] 字幕、标题、气泡都不压在底部 480 px / 右侧 162 px 的平台 UI 区域内。
- [ ] 结尾 CTA 是「完整节目见播客 · 搜索「咸话咸说」」。
- [ ] 口型与音频对齐：窗口首尾没有"闭嘴说话"，气泡内没有明显延迟。
- [ ] `presenter-timing.jsonl` 每行 `totalSec` < 600，且与 `estimateSec` 同量级。

只能人工做的（仓库外，操作者自己确认）：

- [ ] 每个平台的分发文案、话题标签（简短平台差异写在文案里）。
- [ ] 平台侧的"AI 生成内容"声明开关已打开（微信视频号/小红书/抖音等各自的声明项）。
- [ ] 肖像授权与出镜同意仍有效；真人实名/资质状态符合平台要求。
- [ ] 运营台账已登记本集 `clipId` 与各平台发布链接。

## 6. 常见拒绝与处理

| 报错关键词 | 含义 | 处理 |
| --- | --- | --- |
| `presenterWindows` … `ends after the video ends` | 窗口超出成片长度 | 缩短窗口或延长音频 |
| `presenterWindows` … `overlaps` / `starts before` | 窗口重叠或没排序 | 按时间顺序重排 |
| `presenterWindows need visualMode "hybrid-pip"` | 在 editorial/avatar 上写了窗口 | 删掉窗口或换 `format` |
| `estimated at … over the …s budget` | 单个任务放不进 600 s | 缩短窗口/音频（§4） |
| `presentation.aiLabel "off" cannot hide the AI生成 label` | 在主播形态里想关角标 | 删掉该键（法律要求，不可关） |
| `needs a presenter clip per presenter window` | 窗口数与产物不匹配 | 重新渲染，不要手工拼接片段 |
| `video runtime … is missing` | `runtime_file` 路径不对 | 用绝对路径重跑 |
