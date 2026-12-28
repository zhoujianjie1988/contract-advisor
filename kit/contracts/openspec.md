---
id: CTR-001
slug: openspec
title: OpenSpec — 面向 AI 编程助手的规范驱动开发（SDD）变更契约
version: "2.4.2"
axis: ["code-evolution", "agent-plugin"]
role: "primary"
status: "active"
summary: "中大型或存量代码库功能演进、插件开发，需先对齐行为契约再写代码并随迭代回写主规范时。"
source: "https://github.com/Fission-AI/OpenSpec"
created_at: "2026-12-24"
updated_at: "2026-12-24"
---

# CTR-001：OpenSpec（v2.4.2）— 代码变更契约

> **定位**：面向存量与演进式软件工程的**轻量、增量（Delta）代码变更契约**。用 Git 仓库内的纯 Markdown 契约替代易逝的聊天记录，通过 `explore → propose → apply → verify → archive` 闭环让文档随代码同步演进。

## 1. 适用与跳过边界

- **适用**：中大型软件系统、存量代码库演进、需要跨会话或多 Agent 接力的功能开发、AI 插件/CLI 工具工程研发。
- **直接跳过**：几行明确的小 Bugfix、文案微调、一次性探索脚本（避免过度仪式感）。
- **变通模式**：纯重构 / 工具链整理 / 文档调整且**不改变外部可观测行为**时，在变更 `.openspec.yaml` 中声明 `skip_specs: true`，保留 `proposal / design / tasks`，不要为了过校验硬凑 Spec。

## 2. 核心结构模型

```text
openspec/
├── config.yaml                 # 项目 context + 产物 rules + schema/preset + lifecycle
├── specs/<capability>/spec.md  # 【单一真相源】持久能力边界：### Requirement + SHALL/MUST + #### Scenario (WHEN/THEN)
└── changes/
    ├── <change-name>/          # 【变更隔离区】proposal.md + specs/**/spec.md (Delta) + design.md(可选) + tasks.md
    └── archive/                # 【历史归档】YYYY-MM-DD-<change-name>/（Delta 合并进主 specs 后归档）
```

- **Delta 四种操作**：`ADDED Requirements` / `MODIFIED Requirements`（必须含完整更新后条款与场景）/ `REMOVED Requirements`（含 Reason & Migration）/ `RENAMED Requirements`。
- **v2.x 进阶能力（按需启用，不强塞）**：`.agents/skills/` 统一技能标准、`/openspec` 技能路由器（v2.2）、`lifecycle:` 生命周期动作（v2.3）、`presets` 跨项目模板仓库（v2.4）、`stores` 跨仓独立规划仓库（Beta）。

## 3. 🛡️ 可提取的硬边界条款（供溯源引用）

- **`[CTR-001@2.4.2#H1]` 规划边界隔离**：规划阶段（`propose`）只产出契约与计划，严禁顺手修改业务代码；经人类或上游确认后再进入实施（`apply`）。
- **`[CTR-001@2.4.2#H2]` Spec 只写外部行为契约**：`specs/` 只描述外部可观测行为、输入输出与边界条件（`SHALL/MUST` + `WHEN/THEN`），不写死内部类名、函数名或临时实现步骤（实现决策放 `design.md`）。
- **`[CTR-001@2.4.2#H3]` 任务可验证且测试同组落地**：`tasks.md` 每条任务须附明确验证方式（命令/测试/可观测结果），每个功能任务组须同步落地对应测试，禁止将测试全部堆到最后一组。
- **`[CTR-001@2.4.2#H4]` 归档与校验闭合**：实施完成后须通过自动化测试与规范校验（如 `openspec validate --strict` 或独立视角核验），再将 Delta 合并回主 `specs/` 并归档，保持单一真相不漂移。

## 4. 🧭 推荐参考用法（Comply or Explain）

- **标准 4 步节奏**：`/openspec-explore`（思路不清先只读探索）→ `/openspec-propose`（生成四件套并人工精审）→ **切换干净上下文**跑 `/openspec-apply-change` → `/openspec-archive-change`。
- **单 Change 粒度**：按 1 个可独立交付/合并的 PR 拆分，建议 `tasks.md` 控制在 5–15 条以内；过大则拆成连续小 Change。
- **推荐 `openspec/config.yaml` 精简骨架**：
  ```yaml
  schema: spec-driven
  context: |
    技术栈、核心目录分工、跨平台/部署环境约束、不可违背的系统红线。
  rules:
    specs:
      - 用外部可观测行为描述需求，不写死内部实现类名
    tasks:
      - 每条任务必须写明验证命令或测试断言；测试随功能同组落地
  ```

## 5. 插件与 AI-Native 工具开发可直接借鉴的 5 项设计精华

当开发给其他 Agent 使用的插件 / MCP / CLI 时，推荐参考 OpenSpec 源码架构（非强约束）：
1. **确定性外壳 + 薄 Skill 大脑**：状态机、DAG 依赖、格式校验、原子写入/回滚做成确定性代码；意图理解与路由交给极薄 `SKILL.md`。
2. **面向 Agent 的自愈报错契约**：工具 `--json` 报错带结构化 `code`、`recovery: "agent" | "user"` 与可执行 `fix` 指令。
3. **薄路由 + 按需加载**：用轻量入口路由表 + `references/` 按需读取，防止巨型系统提示词污染上下文。
4. **规划与高危执行解耦**：只读预检/方案确认与实际写操作显式分离。
5. **跨工具适配层**：核心能力沉入 CLI/MCP，技能优先遵循 `.agents/skills/` 共享标准，平台差异由薄 Adapter 处理。
