import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AdvisorError } from "./errors.js";
import { parseCardFile } from "./frontmatter.js";
import type { AxisId, ParsedCard } from "./types.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function resolveKitDir(): string {
  return path.resolve(__dirname, "..", "kit");
}

export function resolveRegistryDir(explicitDir?: string): string {
  const raw =
    explicitDir?.trim() ||
    process.env.CONTRACT_ADVISOR_DIR?.trim() ||
    path.join(os.homedir(), ".orca", "contracts");
  if (raw.startsWith("~/")) {
    return path.resolve(os.homedir(), raw.slice(2));
  }
  return path.resolve(raw);
}

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export interface IndexContractEntry {
  id: string;
  slug?: string;
  version?: string;
  relPath?: string;
  source?: string;
  line: number;
}

export interface IndexGlueEntry {
  id: string;
  version?: string;
  relPath?: string;
  line: number;
}

export interface ParsedIndex {
  exists: boolean;
  raw: string;
  contracts: IndexContractEntry[];
  glue: IndexGlueEntry[];
  declaredCounts: {
    contracts?: number;
    glue?: number;
    archived?: number;
  };
}

function stripBackticks(cell: string): string {
  return cell.trim().replace(/^`+|`+$/g, "").trim();
}

export function parseIndexMarkdown(raw: string): ParsedIndex {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const contracts: IndexContractEntry[] = [];
  const glue: IndexGlueEntry[] = [];
  const declaredCounts: ParsedIndex["declaredCounts"] = {};

  const countContractsMatch = /正式契约卡\s+(\d+)\s+张/.exec(raw);
  if (countContractsMatch) declaredCounts.contracts = Number(countContractsMatch[1]);
  const countGlueMatch = /交界缝合卡\s+(\d+)\s+张/.exec(raw);
  if (countGlueMatch) declaredCounts.glue = Number(countGlueMatch[1]);
  const countArchivedMatch = /已归档\s+(\d+)/.exec(raw);
  if (countArchivedMatch) declaredCounts.archived = Number(countArchivedMatch[1]);

  let currentHeaders: string[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i]!.trim();
    if (!trimmed.startsWith("|")) {
      if (trimmed !== "") currentHeaders = [];
      continue;
    }

    const cells = trimmed
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());

    if (cells.length === 0) continue;
    if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;

    const firstCell = stripBackticks(cells[0] ?? "");
    if (!/^(?:CTR|GLUE)-\d+$/i.test(firstCell)) {
      currentHeaders = cells.map((c) => c.toLowerCase());
      continue;
    }

    const lineNo = i + 1;
    const findCol = (predicates: RegExp[]): string | undefined => {
      for (let c = 0; c < currentHeaders.length; c += 1) {
        const h = currentHeaders[c]!;
        if (predicates.some((re) => re.test(h))) {
          return cells[c] !== undefined ? stripBackticks(cells[c]!) : undefined;
        }
      }
      return undefined;
    };

    if (/^CTR-\d+$/i.test(firstCell)) {
      const slug = findCol([/slug/i]) ?? (cells[1] ? stripBackticks(cells[1]) : undefined);
      const version = findCol([/版本|version/i]) ?? (cells[2] ? stripBackticks(cells[2]) : undefined);
      const relPath =
        findCol([/摘要卡路径|文件路径|path/i]) ??
        cells.map(stripBackticks).find((c) => c.startsWith("contracts/"));
      const source = findCol([/完整源|source/i]);
      contracts.push({
        id: firstCell.toUpperCase(),
        slug,
        version,
        relPath,
        source,
        line: lineNo,
      });
    } else if (/^GLUE-\d+$/i.test(firstCell)) {
      const version = findCol([/版本|version/i]);
      const relPath =
        findCol([/文件路径|path/i]) ??
        cells.map(stripBackticks).find((c) => c.startsWith("glue/"));
      glue.push({
        id: firstCell.toUpperCase(),
        version,
        relPath,
        line: lineNo,
      });
    }
  }

  return {
    exists: true,
    raw,
    contracts,
    glue,
    declaredCounts,
  };
}

export interface LoadedRegistry {
  dir: string;
  policyPath: string;
  policyRaw: string | null;
  indexPath: string;
  index: ParsedIndex;
  contracts: ParsedCard[];
  glue: ParsedCard[];
  archived: ParsedCard[];
  inboxFiles: string[];
}

function readMarkdownDir(dirPath: string, relPrefix: string, kind: "contract" | "glue"): ParsedCard[] {
  if (!fs.existsSync(dirPath)) return [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const cards: ParsedCard[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
    const full = path.join(dirPath, entry.name);
    const content = fs.readFileSync(full, "utf8");
    const rel = `${relPrefix}/${entry.name}`;
    cards.push(parseCardFile(content, full, rel, kind));
  }
  cards.sort((a, b) => (a.frontmatter.id ?? a.relPath).localeCompare(b.frontmatter.id ?? b.relPath));
  return cards;
}

export function loadRegistry(dir: string): LoadedRegistry {
  if (!fs.existsSync(dir)) {
    throw new AdvisorError({
      code: "REGISTRY_NOT_FOUND",
      message: `Contracts registry directory does not exist: ${dir}`,
      recovery: "agent",
      fix: `Run 'contract-advisor init --dir "${dir}"' to initialize a registry, or pass --dir pointing to an existing registry.`,
    });
  }

  const policyPath = path.join(dir, "POLICY.md");
  const policyRaw = fs.existsSync(policyPath) ? fs.readFileSync(policyPath, "utf8") : null;

  const indexPath = path.join(dir, "INDEX.md");
  const index: ParsedIndex = fs.existsSync(indexPath)
    ? parseIndexMarkdown(fs.readFileSync(indexPath, "utf8"))
    : { exists: false, raw: "", contracts: [], glue: [], declaredCounts: {} };

  const contracts = readMarkdownDir(path.join(dir, "contracts"), "contracts", "contract");
  const glue = readMarkdownDir(path.join(dir, "glue"), "glue", "glue");

  const archivedDir = path.join(dir, "_archived");
  const archived: ParsedCard[] = [];
  if (fs.existsSync(archivedDir)) {
    for (const entry of fs.readdirSync(archivedDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
      const full = path.join(archivedDir, entry.name);
      const content = fs.readFileSync(full, "utf8");
      const tentative = parseCardFile(content, full, `_archived/${entry.name}`, "contract");
      const kind =
        typeof tentative.frontmatter.id === "string" &&
        tentative.frontmatter.id.toUpperCase().startsWith("GLUE-")
          ? "glue"
          : "contract";
      archived.push(kind === "glue" ? { ...tentative, kind: "glue" } : tentative);
    }
  }

  const inboxDir = path.join(dir, "_inbox");
  const inboxFiles: string[] = [];
  if (fs.existsSync(inboxDir)) {
    for (const entry of fs.readdirSync(inboxDir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      if (entry.name === ".gitkeep" || entry.name === ".DS_Store") continue;
      inboxFiles.push(`_inbox/${entry.name}`);
    }
    inboxFiles.sort();
  }

  return {
    dir,
    policyPath,
    policyRaw,
    indexPath,
    index,
    contracts,
    glue,
    archived,
    inboxFiles,
  };
}

function summarizeCard(card: ParsedCard): string {
  if (typeof card.frontmatter.summary === "string" && card.frontmatter.summary.trim()) {
    return card.frontmatter.summary.trim().replace(/\|/g, "\\|");
  }
  if (typeof card.frontmatter.title === "string" && card.frontmatter.title.trim()) {
    return card.frontmatter.title.trim().replace(/\|/g, "\\|");
  }
  return card.relPath;
}

const AXIS_LABELS: Record<AxisId, string> = {
  "code-evolution": "轴 1 · 代码演进（`code-evolution`）",
  "exploration-provenance": "轴 2 · 探索与溯源（`exploration-provenance`）",
  "agent-plugin": "轴 3 · Agent 插件（`agent-plugin`）",
  "safety-guardrails": "轴 4 · 安全与脱敏红线（`safety-guardrails`）",
};

export function renderIndexMarkdown(
  contracts: ParsedCard[],
  glue: ParsedCard[],
  archivedCount: number
): string {
  const sortedContracts = [...contracts].sort((a, b) =>
    (a.frontmatter.id ?? a.relPath).localeCompare(b.frontmatter.id ?? b.relPath)
  );
  const sortedGlue = [...glue].sort((a, b) =>
    (a.frontmatter.id ?? a.relPath).localeCompare(b.frontmatter.id ?? b.relPath)
  );

  const axisOrder: AxisId[] = [
    "code-evolution",
    "exploration-provenance",
    "agent-plugin",
    "safety-guardrails",
  ];

  const axisLines = axisOrder.map((axis) => {
    const matched = sortedContracts.filter(
      (c) => Array.isArray(c.frontmatter.axis) && c.frontmatter.axis.includes(axis)
    );
    const value =
      matched.length > 0
        ? matched
            .map((c) => `\`${c.frontmatter.id ?? "?"}\`（\`${c.frontmatter.slug ?? c.relPath}\`）`)
            .join("、")
        : "（暂无）";
    return `- **${AXIS_LABELS[axis]}**：${value}`;
  });

  const contractRows = sortedContracts.map((c) => {
    const fm = c.frontmatter;
    const axes = Array.isArray(fm.axis) ? fm.axis.map((a) => `\`${a}\``).join(", ") : "-";
    const dates = `${fm.created_at ?? "-"} / ${fm.updated_at ?? "-"}`;
    const src = fm.source ? `\`${fm.source}\`` : "-";
    return `| \`${fm.id ?? "-"}\` | \`${fm.slug ?? "-"}\` | \`${fm.version ?? "-"}\` | ${axes} | \`${fm.role ?? "-"}\` | ${summarizeCard(c)} | ${dates} | \`${c.relPath}\` | ${src} |`;
  });

  const glueRows = sortedGlue.map((g) => {
    const fm = g.frontmatter;
    const pair = Array.isArray(fm.pair) ? fm.pair.map((p) => `\`${p}\``).join(" + ") : "-";
    return `| \`${fm.id ?? "-"}\` | ${pair} | \`${fm.version ?? "-"}\` | ${summarizeCard(g)} | \`${g.relPath}\` |`;
  });

  const lines: string[] = [
    "# 契约母库总索引（INDEX）",
    "",
    "> 位置：`~/.orca/contracts/`（独立于 Obsidian · 纯 Markdown + 本地 Git 快照可回滚）  ",
    `> 当前规模：**正式契约卡 ${sortedContracts.length} 张** · **交界缝合卡 ${sortedGlue.length} 张** · **已归档 ${archivedCount}**  `,
    "> 治理中枢：**`契约参谋` Bot**（其他任务对话**只读查阅**；新增或修订统一经 `check-draft` 预检并由主人确认后入库）",
    "",
    "## 四轴覆盖总览",
    "",
    ...axisLines,
    "",
    "## 正式契约卡清单",
    "",
    "| 编号 | Slug | 版本 | 所属轴 | 默认角色 | 一句话适用时机 | 创建 / 更新 | 摘要卡路径 | 完整源 |",
    "| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |",
    ...(contractRows.length > 0
      ? contractRows
      : ["| - | - | - | - | - | （暂无正式契约卡） | - | - | - |"]),
    "",
    "## 交界缝合卡清单（`glue/`）",
    "",
    "| 编号 | 组合 | 版本 | 适用混合场景 | 文件路径 |",
    "| :--- | :--- | :--- | :--- | :--- |",
    ...(glueRows.length > 0 ? glueRows : ["| - | - | - | （暂无交界缝合卡） | - |"]),
    "",
    "## 常用口令（CLI / MCP / `契约参谋` Bot）",
    "",
    "- **`目录` / `contract-advisor list`**：查看当前全部正式契约卡与交界缝合卡",
    "- **`看 CTR-001` / `contract-advisor show CTR-001`**：查看指定契约卡或交界卡详情",
    '- **`【契约咨询】<需求描述>` / `contract-advisor route --query "<需求>"`**：获取四轴路由 + 硬边界 + 参考建议契约包',
    "- **`巡检母库` / `contract-advisor lint`**：检查索引一致性、硬边界数量、跨卡溯源、源可达性、`_inbox/` 与脱敏红线",
    "- **`撤销` / `contract-advisor rollback`**：安全回滚最近一次母库变更（`git revert`）",
    "",
  ];

  return lines.join("\n");
}

export function gitExec(dir: string, args: string[]): string {
  try {
    return execFileSync("git", args, {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch (err) {
    const stderr =
      err && typeof err === "object" && "stderr" in err
        ? String((err as { stderr?: unknown }).stderr ?? "").trim()
        : "";
    throw new AdvisorError({
      code: "GIT_ERROR",
      message: `Git command failed (git ${args.join(" ")}): ${stderr || (err instanceof Error ? err.message : String(err))}`,
      recovery: "user",
      fix: `Inspect the Git repository state in "${dir}" using 'git status'.`,
    });
  }
}

export function isGitRepo(dir: string): boolean {
  return fs.existsSync(path.join(dir, ".git"));
}

export function isWorkingTreeClean(dir: string): boolean {
  const out = gitExec(dir, ["status", "--porcelain"]);
  return out.length === 0;
}

export function getCommitCount(dir: string): number {
  try {
    const out = gitExec(dir, ["rev-list", "--count", "HEAD"]);
    return Number(out) || 0;
  } catch {
    return 0;
  }
}

export function getHeadSha(dir: string): string | null {
  try {
    return gitExec(dir, ["rev-parse", "--short", "HEAD"]);
  } catch {
    return null;
  }
}

export function commitRegistrySnapshot(dir: string, message: string): string | null {
  if (!isGitRepo(dir)) {
    gitExec(dir, ["init"]);
  }
  gitExec(dir, ["add", "-A"]);
  const staged = gitExec(dir, ["status", "--porcelain"]);
  if (!staged) {
    return getHeadSha(dir);
  }
  let hasIdentity = true;
  try {
    execFileSync("git", ["config", "user.name"], { cwd: dir, stdio: "ignore" });
    execFileSync("git", ["config", "user.email"], { cwd: dir, stdio: "ignore" });
  } catch {
    hasIdentity = false;
  }
  const commitArgs = hasIdentity
    ? ["commit", "-m", message]
    : [
        "-c",
        "user.name=contract-advisor",
        "-c",
        "user.email=contract-advisor@local",
        "commit",
        "-m",
        message,
      ];
  gitExec(dir, commitArgs);
  return getHeadSha(dir);
}
