import { AdvisorError } from "../errors.js";
import { loadRegistry, resolveRegistryDir } from "../registry.js";
import { VALID_AXES, type AxisId, type GuardrailClause, type ParsedCard } from "../types.js";

export interface ListOptions {
  dir?: string;
  axis?: string;
}

export interface CardSummaryItem {
  id: string;
  slug?: string;
  pair?: string[];
  kind: "contract" | "glue";
  title: string;
  version: string;
  axis: string[];
  role: string;
  status: string;
  summary: string;
  source?: string;
  created_at?: string;
  updated_at?: string;
  relPath: string;
  guardrailCount: number;
}

export interface ListResult {
  dir: string;
  axisFilter: AxisId[];
  counts: {
    contracts: number;
    glue: number;
    archived: number;
    inbox: number;
  };
  contracts: CardSummaryItem[];
  glue: CardSummaryItem[];
}

export function parseAxisList(raw?: string): AxisId[] {
  if (!raw || !raw.trim()) return [];
  const parts = raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const invalid = parts.filter((p) => !VALID_AXES.includes(p as AxisId));
  if (invalid.length > 0) {
    throw new AdvisorError({
      code: "INVALID_AXIS",
      message: `Unknown axis value(s): ${invalid.join(", ")}`,
      recovery: "agent",
      fix: `Use one or more valid axes: ${VALID_AXES.join(", ")}.`,
    });
  }
  return [...new Set(parts)] as AxisId[];
}

function toSummary(card: ParsedCard): CardSummaryItem {
  const fm = card.frontmatter;
  return {
    id: fm.id ?? card.relPath,
    slug: fm.slug,
    pair: Array.isArray(fm.pair) ? fm.pair : undefined,
    kind: card.kind,
    title: fm.title ?? fm.slug ?? card.relPath,
    version: fm.version ?? "",
    axis: Array.isArray(fm.axis) ? fm.axis : [],
    role: fm.role ?? (card.kind === "glue" ? "glue" : "overlay"),
    status: fm.status ?? "active",
    summary: fm.summary ?? fm.title ?? "",
    source: fm.source,
    created_at: fm.created_at,
    updated_at: fm.updated_at,
    relPath: card.relPath,
    guardrailCount: card.guardrails.length,
  };
}

export function runList(options: ListOptions = {}): ListResult {
  const dir = resolveRegistryDir(options.dir);
  const axisFilter = parseAxisList(options.axis);
  const reg = loadRegistry(dir);

  const contracts = reg.contracts
    .filter((c) => {
      if (axisFilter.length === 0) return true;
      const cardAxes = Array.isArray(c.frontmatter.axis) ? c.frontmatter.axis : [];
      return axisFilter.some((a) => cardAxes.includes(a));
    })
    .map(toSummary);

  const contractIds = new Set(contracts.map((c) => c.id.toUpperCase()));
  const glue = reg.glue
    .filter((g) => {
      if (axisFilter.length === 0) return true;
      const pair = Array.isArray(g.frontmatter.pair) ? g.frontmatter.pair : [];
      return pair.some((id) => contractIds.has(String(id).toUpperCase()));
    })
    .map(toSummary);

  return {
    dir,
    axisFilter,
    counts: {
      contracts: contracts.length,
      glue: glue.length,
      archived: reg.archived.length,
      inbox: reg.inboxFiles.length,
    },
    contracts,
    glue,
  };
}

export interface ShowOptions {
  dir?: string;
  target: string;
}

export interface ShowResult {
  dir: string;
  card: CardSummaryItem & {
    guardrails: GuardrailClause[];
    definedClauses: string[];
    body: string;
  };
}

export function runShow(options: ShowOptions): ShowResult {
  const dir = resolveRegistryDir(options.dir);
  const query = options.target.trim().toLowerCase();
  if (!query) {
    throw new AdvisorError({
      code: "INVALID_ARGS",
      message: "Card ID or slug is required for 'show'.",
      recovery: "agent",
      fix: `Run 'contract-advisor list --dir "${dir}" --json' and pass an ID or slug to 'show'.`,
    });
  }

  const reg = loadRegistry(dir);
  const all = [...reg.contracts, ...reg.glue];
  const matched = all.find((c) => {
    const id = (c.frontmatter.id ?? "").toLowerCase();
    const slug = (c.frontmatter.slug ?? "").toLowerCase();
    return id === query || slug === query;
  });

  if (!matched) {
    throw new AdvisorError({
      code: "CARD_NOT_FOUND",
      message: `No active contract or glue card matched '${options.target}'.`,
      recovery: "agent",
      fix: `Run 'contract-advisor list --dir "${dir}" --json' to list available IDs and slugs.`,
    });
  }

  return {
    dir,
    card: {
      ...toSummary(matched),
      guardrails: matched.guardrails,
      definedClauses: matched.definedClauses,
      body: matched.body.trim(),
    },
  };
}

const AXIS_KEYWORDS: Record<AxisId, readonly string[]> = {
  "code-evolution": [
    "openspec",
    "spec",
    "code",
    "software",
    "feature",
    "refactor",
    "architecture",
    "codebase",
    "service",
    "backend",
    "frontend",
    "library",
    "代码",
    "软件",
    "工程",
    "演进",
    "重构",
    "架构",
    "立项",
    "规范",
    "功能",
    "系统",
    "迭代",
  ],
  "exploration-provenance": [
    "md-asset",
    "experiment",
    "experiments",
    "research",
    "science",
    "scientific",
    "cryoem",
    "dag",
    "rubric",
    "branch",
    "multi-branch",
    "trial",
    "tuning",
    "exploration",
    "provenance",
    "ledger",
    "科研",
    "实验",
    "探索",
    "多分支",
    "调参",
    "试错",
    "溯源",
    "资产",
    "预研",
    "重跑",
    "裁判",
  ],
  "agent-plugin": [
    "plugin",
    "mcp",
    "cli",
    "skill",
    "hook",
    "agent",
    "bot",
    "orca",
    "claude",
    "codex",
    "tool",
    "插件",
    "智能体",
    "技能",
    "工具",
    "协议",
    "接口",
  ],
  "safety-guardrails": [
    "security",
    "safety",
    "secret",
    "secrets",
    "token",
    "sanitize",
    "sanitization",
    "redact",
    "privacy",
    "open-source",
    "public",
    "permission",
    "delete",
    "guardrail",
    "安全",
    "脱敏",
    "隐私",
    "凭据",
    "密钥",
    "红线",
    "开源",
    "权限",
    "高危",
  ],
};

export interface RouteOptions {
  dir?: string;
  query?: string;
  axis?: string;
}

export interface RoutedContractItem extends CardSummaryItem {
  assignedRole: "primary" | "overlay";
  matchedAxes: AxisId[];
  score: number;
}

export interface RouteResult {
  dir: string;
  query: string;
  matchedAxes: AxisId[];
  contracts: RoutedContractItem[];
  primary: RoutedContractItem | null;
  overlays: RoutedContractItem[];
  glue: Array<CardSummaryItem & { hints: GuardrailClause[] }>;
  overloadWarning: string | null;
  bundle: {
    hardGuardrails: GuardrailClause[];
    advisoryPolicy: string;
    conflictArbitrationOrder: string[];
    compactText: string;
  };
}

export function runRoute(options: RouteOptions = {}): RouteResult {
  const dir = resolveRegistryDir(options.dir);
  const query = (options.query ?? "").trim();
  const explicitAxes = parseAxisList(options.axis);

  if (!query && explicitAxes.length === 0) {
    throw new AdvisorError({
      code: "INVALID_ARGS",
      message: "Provide at least --query <text> or --axis <a,b> for 'route'.",
      recovery: "agent",
      fix: `Run 'contract-advisor route --query "develop an AI plugin" --dir "${dir}" --json' or pass --axis.`,
    });
  }

  const reg = loadRegistry(dir);
  const queryLower = query.toLowerCase();

  const axisScores = new Map<AxisId, number>();
  for (const ax of explicitAxes) {
    axisScores.set(ax, (axisScores.get(ax) ?? 0) + 10);
  }

  if (queryLower) {
    for (const axis of VALID_AXES) {
      let score = 0;
      for (const kw of AXIS_KEYWORDS[axis]) {
        if (queryLower.includes(kw)) {
          score += 1;
        }
      }
      if (score > 0) {
        axisScores.set(axis, (axisScores.get(axis) ?? 0) + score);
      }
    }
  }

  const matchedAxes = [...axisScores.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([ax]) => ax);

  const scoredContracts: Array<{
    card: ParsedCard;
    matchedAxes: AxisId[];
    score: number;
  }> = [];

  for (const card of reg.contracts) {
    const cardAxes = (Array.isArray(card.frontmatter.axis) ? card.frontmatter.axis : []) as AxisId[];
    const overlappingAxes = cardAxes.filter((a) => axisScores.has(a));
    let score = overlappingAxes.reduce((acc, ax) => acc + (axisScores.get(ax) ?? 0), 0);

    if (queryLower) {
      const id = (card.frontmatter.id ?? "").toLowerCase();
      const slug = (card.frontmatter.slug ?? "").toLowerCase();
      if (id && queryLower.includes(id)) score += 10;
      if (slug && queryLower.includes(slug)) score += 10;
    }

    if (score > 0) {
      scoredContracts.push({ card, matchedAxes: overlappingAxes, score });
    }
  }

  scoredContracts.sort((a, b) => {
    const aPrimary = a.card.frontmatter.role === "primary" ? 1 : 0;
    const bPrimary = b.card.frontmatter.role === "primary" ? 1 : 0;
    if (b.score !== a.score) return b.score - a.score;
    if (bPrimary !== aPrimary) return bPrimary - aPrimary;
    return (a.card.frontmatter.id ?? "").localeCompare(b.card.frontmatter.id ?? "");
  });

  // Choose primary skeleton: prefer code-evolution/agent-plugin primary when present, else top scored
  let primaryIndex = scoredContracts.length > 0 ? 0 : -1;
  if (
    scoredContracts.length > 1 &&
    (axisScores.has("code-evolution") || axisScores.has("agent-plugin"))
  ) {
    const primaryCandidate = scoredContracts.findIndex(
      (item) => item.card.frontmatter.role === "primary"
    );
    if (primaryCandidate !== -1) {
      primaryIndex = primaryCandidate;
    }
  }

  const routedContracts: RoutedContractItem[] = scoredContracts.map((item, idx) => ({
    ...toSummary(item.card),
    assignedRole: idx === primaryIndex ? "primary" : "overlay",
    matchedAxes: item.matchedAxes,
    score: item.score,
  }));

  const primary = routedContracts.find((c) => c.assignedRole === "primary") ?? null;
  const overlays = routedContracts.filter((c) => c.assignedRole === "overlay");

  const matchedIds = new Set(routedContracts.map((c) => c.id.toUpperCase()));
  const matchedGlue = reg.glue
    .filter((g) => {
      const pair = Array.isArray(g.frontmatter.pair) ? g.frontmatter.pair : [];
      return pair.length >= 2 && pair.every((id) => matchedIds.has(String(id).toUpperCase()));
    })
    .map((g) => ({
      ...toSummary(g),
      hints: g.guardrails,
    }));

  const overloadWarning =
    routedContracts.length > 3
      ? `Matched ${routedContracts.length} contracts (> 3). Per POLICY.md overload circuit breaker, split this task into smaller phases before applying contracts.`
      : null;

  // Build compact hard guardrail bundle (strictly capped at 5 per POLICY.md)
  const hardGuardrails: GuardrailClause[] = [];
  const seenTags = new Set<string>();
  const orderedSourceCards = [
    ...(primaryIndex >= 0 ? [scoredContracts[primaryIndex]!.card] : []),
    ...scoredContracts.filter((_, idx) => idx !== primaryIndex).map((s) => s.card),
  ];

  for (const card of orderedSourceCards) {
    for (const gr of card.guardrails) {
      if (hardGuardrails.length >= 5) break;
      const key = gr.rawTag || `${card.frontmatter.id}:${gr.line}`;
      if (seenTags.has(key)) continue;
      seenTags.add(key);
      hardGuardrails.push(gr);
    }
    if (hardGuardrails.length >= 5) break;
  }

  const advisoryPolicy =
    "Comply or Explain: Advisory defaults, templates, and glue hints are starting points. If codebase reality favors a simpler or higher-quality design, you may deviate with a 1-2 sentence rationale.";

  const conflictArbitrationOrder = [
    "safety-guardrails",
    "external-interface-compat",
    "primary-skeleton",
    "overlay",
  ];

  const compactLines: string[] = [];
  if (routedContracts.length === 0) {
    compactLines.push("No active contracts matched the given query/axes.");
  } else {
    compactLines.push(
      `1. Composition: Primary=${primary ? `${primary.id} (${primary.slug})` : "none"}; Overlays=${overlays.length > 0 ? overlays.map((o) => `${o.id} (${o.slug})`).join(", ") : "none"}; Glue=${matchedGlue.length > 0 ? matchedGlue.map((g) => g.id).join(", ") : "none"}`
    );
    if (overloadWarning) {
      compactLines.push(`WARNING: ${overloadWarning}`);
    }
    compactLines.push("2. Hard Guardrails (<=5, provenance-tagged):");
    for (const gr of hardGuardrails) {
      compactLines.push(`   - ${gr.text}`);
    }
    if (matchedGlue.length > 0) {
      compactLines.push("3. Glue Boundary Hints (Comply or Explain):");
      for (const g of matchedGlue) {
        for (const h of g.hints) {
          compactLines.push(`   - ${h.text}`);
        }
      }
    }
    compactLines.push(`4. Advisory Policy: ${advisoryPolicy}`);
  }

  return {
    dir,
    query,
    matchedAxes,
    contracts: routedContracts,
    primary,
    overlays,
    glue: matchedGlue,
    overloadWarning,
    bundle: {
      hardGuardrails,
      advisoryPolicy,
      conflictArbitrationOrder,
      compactText: compactLines.join("\n"),
    },
  };
}
