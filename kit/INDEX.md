# 契约母库总索引（INDEX）

> 位置：`~/.orca/contracts/`（独立于 Obsidian · 纯 Markdown + 本地 Git 快照可回滚）  
> 当前规模：**正式契约卡 2 张** · **交界缝合卡 1 张** · **已归档 0**  
> 治理中枢：**`契约参谋` Bot**（其他任务对话**只读查阅**；新增或修订统一经 `check-draft` 预检并由主人确认后入库）

## 四轴覆盖总览

- **轴 1 · 代码演进（`code-evolution`）**：`CTR-001`（`openspec`）
- **轴 2 · 探索与溯源（`exploration-provenance`）**：`CTR-002`（`md-asset-spec`）
- **轴 3 · Agent 插件（`agent-plugin`）**：`CTR-001`（`openspec`）
- **轴 4 · 安全与脱敏红线（`safety-guardrails`）**：`CTR-002`（`md-asset-spec`）

## 正式契约卡清单

| 编号 | Slug | 版本 | 所属轴 | 默认角色 | 一句话适用时机 | 创建 / 更新 | 摘要卡路径 | 完整源 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `CTR-001` | `openspec` | `2.4.2` | `code-evolution`, `agent-plugin` | `primary` | 中大型或存量代码库功能演进、插件开发，需先对齐行为契约再写代码并随迭代回写主规范时。 | 2026-12-24 / 2026-12-24 | `contracts/openspec.md` | `https://github.com/Fission-AI/OpenSpec` |
| `CTR-002` | `md-asset-spec` | `1.0.0` | `exploration-provenance`, `safety-guardrails` | `primary-or-overlay` | 科研分析、AI 模型调参、多分支方案预研，需标准化管理数据/工具/只读裁判/试错 DAG 与脱敏归档时。 | 2026-12-24 / 2026-12-24 | `contracts/md-asset-spec.md` | `https://github.com/zhoujianjie1988/md-asset-spec` |

## 交界缝合卡清单（`glue/`）

| 编号 | 组合 | 版本 | 适用混合场景 | 文件路径 |
| :--- | :--- | :--- | :--- | :--- |
| `GLUE-001` | `CTR-001` + `CTR-002` | `1.0.0` | 开发软件系统/AI 插件（代码持续迭代），且系统运行期需要产出或管理多分支实验、科研资产与探索记录时。 | `glue/openspec+md-asset.md` |

## 常用口令（CLI / MCP / `契约参谋` Bot）

- **`目录` / `contract-advisor list`**：查看当前全部正式契约卡与交界缝合卡
- **`看 CTR-001` / `contract-advisor show CTR-001`**：查看指定契约卡或交界卡详情
- **`【契约咨询】<需求描述>` / `contract-advisor route --query "<需求>"`**：获取四轴路由 + 硬边界 + 参考建议契约包
- **`巡检母库` / `contract-advisor lint`**：检查索引一致性、硬边界数量、跨卡溯源、源可达性、`_inbox/` 与脱敏红线
- **`撤销` / `contract-advisor rollback`**：安全回滚最近一次母库变更（`git revert`）
