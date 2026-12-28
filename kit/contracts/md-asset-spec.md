---
id: CTR-002
slug: md-asset-spec
title: md-asset-spec — 通用 Markdown 资产与非线性探索过程规范
version: "1.0.0"
axis: ["exploration-provenance", "safety-guardrails"]
role: "primary-or-overlay"
status: "active"
summary: "科研分析、AI 模型调参、多分支方案预研，需标准化管理数据/工具/只读裁判/试错 DAG 与脱敏归档时。"
source: "https://github.com/zhoujianjie1988/md-asset-spec"
created_at: "2026-12-24"
updated_at: "2026-12-24"
---

# CTR-002：md-asset-spec（v1.0.0）— 资产与非线性探索契约

> **定位**：跨领域通用、面向“人类 + 大模型 / AI 智能体协同”的 **Markdown 资产标准化沉淀 + 非线性多分支探索溯源契约**。不依赖重型数据库，用纯 Markdown（统一四段 YAML 头 + 正文）与轻量追加日志（`ledger.tsv` + `ops.jsonl`）解决静态资产互通与多分支试错复盘。

## 1. 适用与跳过边界

- **适用**：科研计算分析（如冷冻电镜、生物信息、新材料）、AI 模型调参实验、多分支技术方案预研；需要记录多次重跑、跳过最新选旧版、双分支临时合并、实体试样（`physical_sample`）、算力成本 `cost`、只读评判标准 `Rubric` 以及 `L0~L2-V` 分级脱敏共享的场景。
- **不适用作为主骨架**：常规确定性软件业务功能 CRUD 迭代（此类应以 `CTR-001` `openspec` 为主骨架）。

## 2. 核心结构模型

- **统一四段头骨架**：`meta`（基础标识）+ `features / spec`（业务特征与接口）+ `ref / impl`（外部存储/实物试样/部署调用指针）+ `extras`（兜底扩展）。
- **三档渐进填写**：
  - **极简档（日常起步仅 4 字段）**：`meta.id`、`meta.name`、`meta.description`、`explore.based_on` + 正文；
  - **协作档**：补全参数、指标、`tool_ref`、`cost` 与 `ledger.tsv` / `ops.jsonl`；
  - **共享归档档**：补全 `L0~L2-V` 权限、哈希校验与 6 项脱敏清单（`sanitized: true`）。
- **三类核心主体**：
  1. **跨项目复用主体（7 类）**：`Team/User`、`Agent`、`Data`（含快照）、`Tool`（含失效边界与部署）、`Flow`（上下游串联守卫）、`Rubric`（只读三轨裁判）、`Knowledge`（正向规则 + 异常排错）；
  2. **项目内固定主体（2 类）**：`Project`（立项定型 + 新人接手引导）、`Trace`（交互精炼摘要 + 原始日志精确行号锚点）；
  3. **非线性探索三件套**：每次独立新建 `try_*.md`（靠 `based_on` + `retry_of` 构成 DAG）+ 按需横向对比 `choice_*.md` + 总台账 `ledger.tsv` 与变动流水 `ops.jsonl`。

## 3. 🛡️ 可提取的硬边界条款（映射 10 条校验规则与脱敏红线，供溯源引用）

- **`[CTR-002@1.0.0#R1,#R3,#R6]` ID 唯一与引用可解析**：作用域内 `meta.id` 唯一并遵循标准前缀（`team:`、`user:`、`agent:`、`proj:`、`data:`、`tool:`、`flow:`、`rubric:`、`kb:`、`try_`、`choice_`、`trace_`）；`based_on`、`retry_of`、`tool_ref`、`rubric_ref` 等引用必须指向真实存在实体，且上游电子数据 `ref.tier` 不得为 `purged`。
- **`[CTR-002@1.0.0#R4,#R5]` 探索 DAG 严格有向无环**：所有探索记录的 `based_on` 构成严格 DAG，严禁循环依赖；`retry_of` 仅指向同项目更早尝试。
- **`[CTR-002@1.0.0#R7,#R9]` 只读裁判防篡改与串联守卫前置校验**：被 `choice_*.md` 引用的 `Rubric` 必须满足 `spec.readonly == true`，探索期间严禁在同版本号下私改合格阈值；命中 `flow` 的 `param_guards` 或 `co_input_invariants` 时须在执行前通过校验。
- **`[CTR-002@1.0.0#R8,#R10]` 已完成尝试锁定与严禁物理删除**：`try_*.md` 完成后其输入引用、参数、客观指标与原始哈希锁定，改参重跑**必须新建独立 `.md` 并填 `retry_of`**；`ops.jsonl` 须为合法 JSON 且 `op` 属标准枚举（`try_add`、`choice_record`、`branch_fork`、`branch_merge`、`mark_removed`、`handoff`、`file_purge`、`asset_promote`），**严禁物理删除历史 `try_*.md` 与 `choice_*.md`**。
- **`[CTR-002@1.0.0#D1]` 跨组/开源脱敏门禁**：`L0/L1-*` 仅留私有区；发布 `L2-P` 或对外开源前，必须剥离真实私有 `ref.uri`、个人/主机/机构敏感串，过 6 项脱敏检查清单并标记 `sanitized: true`。

## 4. 🧭 推荐参考用法（Comply or Explain）

- **三级阅读顺序与上下文预算**：先读总索引/摘要（`≤100` 字）→ 命中后再按需读全文 → 最后按 `ref` 外部指针查大文件或原始日志行号，避免撑爆模型上下文。
- **极简起步模板（4 字段）**：
  ```markdown
  ---
  meta:
    id: "try_006_b"
    name: "第 2 次参数尝试"
    description: "收缩参数范围，验证能否消除串扰。"
  explore:
    based_on: ["try_005"]
  ---
  （正文记录关键观察与结论）
  ```
- **完整源快速指针（相对源仓库路径，按需深读）**：
  - 完整规范全文：`spec/v1.0/specification.md`
  - 六角色评审纪要：`spec/v1.0/design_rationale.md`
  - 全部空白模板：`templates/INDEX.md`
  - 10 条校验规则与脱敏清单：`checklists/`
  - 端到端实战样例（CryoEM）：`examples/cryoem_apof/`
