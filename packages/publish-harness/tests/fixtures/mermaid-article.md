# Multilingual Mermaid fixture

Intro paragraph before any diagram: 图表示例 — 図の例 — diagram sample.

```mermaid
flowchart TD
  A[输入 Input] --> B[渲染 Render]
  B --> C[发布 Publish]
```

Diagram one caption: 流程图 — フロー図 — flow overview.

```mermaid
sequenceDiagram
  participant 用户 as 用户 User
  participant 服务 as サービス Service
  用户->>服务: 请求 Request
  服务-->>用户: 响应 Response
```

Diagram two caption: 时序图 — シーケンス図 — sequence overview.

```mermaid
stateDiagram-v2
  [*] --> Draft
  Draft --> Published: 发布 publish
  Published --> [*]
```

Diagram three caption: 状态图 — 状態図 — state overview.

| Column A | Column B |
| --- | --- |
| 中文 | English |
| 日本語 | Done |

Ordinary image: ![existing chart](assets/ordinary.png)

Ordinary code fence (not Mermaid):

````markdown
```mermaid
flowchart TD
  Inside --> Fence
```
````

Closing paragraph after all blocks.
