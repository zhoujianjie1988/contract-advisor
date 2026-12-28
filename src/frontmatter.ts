import type {
  CardFrontmatter,
  CardKind,
  GuardrailClause,
  ParsedCard,
  ProvenanceRef,
} from "./types.js";

const PROVENANCE_TAG_RE =
  /\[((?:CTR|GLUE)-\d+)@([0-9]+(?:\.[0-9]+)*)((?:#[A-Za-z][A-Za-z0-9_-]*)(?:,#[A-Za-z][A-Za-z0-9_-]*)*)\]/g;

const INLINE_CLAUSE_ALIAS_RE = /[（(](#[A-Za-z]\d+)[）)]/g;

function unquoteScalar(raw: string): string | boolean {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    const inner = trimmed.slice(1, -1);
    return trimmed.startsWith('"')
      ? inner.replace(/\\"/g, '"').replace(/\\\\/g, "\\")
      : inner.replace(/''/g, "'");
  }
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  return trimmed;
}

function parseInlineArray(raw: string): string[] {
  const inner = raw.slice(1, -1).trim();
  if (!inner) return [];
  const items: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i]!;
    if (quote) {
      if (ch === "\\" && quote === '"' && i + 1 < inner.length) {
        current += inner[i + 1]!;
        i += 1;
      } else if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ",") {
      const cleaned = current.trim();
      if (cleaned) items.push(cleaned);
      current = "";
    } else {
      current += ch;
    }
  }
  const tail = current.trim();
  if (tail) items.push(tail);
  return items;
}

export interface FrontmatterParseResult {
  hasFrontmatter: boolean;
  frontmatter: CardFrontmatter;
  body: string;
  bodyStartLine: number;
}

export function parseFrontmatter(content: string): FrontmatterParseResult {
  const normalized = content.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n") && normalized !== "---") {
    return {
      hasFrontmatter: false,
      frontmatter: {},
      body: normalized,
      bodyStartLine: 1,
    };
  }

  const lines = normalized.split("\n");
  let endIndex = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i]!.trim() === "---") {
      endIndex = i;
      break;
    }
  }

  if (endIndex === -1) {
    return {
      hasFrontmatter: false,
      frontmatter: {},
      body: normalized,
      bodyStartLine: 1,
    };
  }

  const fmLines = lines.slice(1, endIndex);
  const data: CardFrontmatter = {};
  let activeArrayKey: string | null = null;

  for (const rawLine of fmLines) {
    const line = rawLine.trimEnd();
    if (!line.trim() || line.trim().startsWith("#")) {
      continue;
    }
    const blockItemMatch = /^\s+-\s+(.*)$/.exec(line);
    if (blockItemMatch && activeArrayKey) {
      const existing = Array.isArray(data[activeArrayKey])
        ? (data[activeArrayKey] as string[])
        : [];
      existing.push(String(unquoteScalar(blockItemMatch[1]!)));
      data[activeArrayKey] = existing;
      continue;
    }

    const kvMatch = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!kvMatch) {
      activeArrayKey = null;
      continue;
    }

    const key = kvMatch[1]!;
    const rawValue = kvMatch[2]!.trim();

    if (rawValue === "") {
      data[key] = [];
      activeArrayKey = key;
    } else if (rawValue.startsWith("[") && rawValue.endsWith("]")) {
      data[key] = parseInlineArray(rawValue);
      activeArrayKey = null;
    } else {
      data[key] = unquoteScalar(rawValue);
      activeArrayKey = null;
    }
  }

  const body = lines.slice(endIndex + 1).join("\n");
  return {
    hasFrontmatter: true,
    frontmatter: data,
    body,
    bodyStartLine: endIndex + 2,
  };
}

function formatYamlString(value: string): string {
  const escaped = value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `"${escaped}"`;
}

const CANONICAL_ORDER = [
  "id",
  "slug",
  "pair",
  "title",
  "version",
  "axis",
  "role",
  "status",
  "summary",
  "source",
  "created_at",
  "updated_at",
  "archived_reason",
];

const UNQUOTED_SAFE_KEYS = new Set(["id", "slug"]);

export function serializeFrontmatter(
  frontmatter: Record<string, unknown>,
  body: string
): string {
  const keys = [
    ...CANONICAL_ORDER.filter((k) => frontmatter[k] !== undefined),
    ...Object.keys(frontmatter).filter(
      (k) => !CANONICAL_ORDER.includes(k) && frontmatter[k] !== undefined
    ),
  ];

  const lines: string[] = ["---"];
  for (const key of keys) {
    const val = frontmatter[key];
    if (val === undefined || val === null) continue;
    if (Array.isArray(val)) {
      const rendered = val.map((item) => formatYamlString(String(item))).join(", ");
      lines.push(`${key}: [${rendered}]`);
    } else if (typeof val === "boolean" || typeof val === "number") {
      lines.push(`${key}: ${String(val)}`);
    } else {
      const str = String(val);
      if (UNQUOTED_SAFE_KEYS.has(key) && /^[A-Za-z0-9._-]+$/.test(str)) {
        lines.push(`${key}: ${str}`);
      } else {
        lines.push(`${key}: ${formatYamlString(str)}`);
      }
    }
  }
  lines.push("---");

  const cleanBody = body.startsWith("\n") ? body : `\n${body}`;
  return `${lines.join("\n")}${cleanBody.endsWith("\n") ? cleanBody : `${cleanBody}\n`}`;
}

export function extractProvenanceTags(
  text: string,
  startLine = 1,
  selfCardId?: string
): {
  guardrails: GuardrailClause[];
  definedClauses: string[];
  provenanceRefs: ProvenanceRef[];
} {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const guardrails: GuardrailClause[] = [];
  const definedSet = new Set<string>();
  const provenanceRefs: ProvenanceRef[] = [];
  const guardrailLines = new Set<number>();

  let inFence = false;
  let inGuardrailSection = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const lineNo = startLine + i;
    const trimmed = line.trim();

    if (/^`{3,}|^~{3,}/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    if (/^#{2,3}\s+/.test(trimmed)) {
      inGuardrailSection =
        /硬边界|Hard\s+Guardrails?|🛡️/i.test(trimmed) &&
        !/参考|Advisory|推荐|🧭/i.test(trimmed);
      continue;
    }

    const isBullet = /^\s*[-*]\s+/.test(line);
    const matches = [...line.matchAll(PROVENANCE_TAG_RE)];

    if (matches.length > 0) {
      for (let mIdx = 0; mIdx < matches.length; mIdx += 1) {
        const match = matches[mIdx]!;
        const rawTag = match[0];
        const cardId = match[1]!;
        const version = match[2]!;
        const clauseStr = match[3]!;
        const clauses = clauseStr
          .split(",")
          .map((c) => c.trim().replace(/^#/, ""))
          .filter(Boolean);

        const isSelf = Boolean(selfCardId && cardId.toUpperCase() === selfCardId.toUpperCase());
        const isLeadingDefinition = isSelf && isBullet && mIdx === 0;

        provenanceRefs.push({
          rawTag,
          cardId: cardId.toUpperCase(),
          version,
          clauses,
          line: lineNo,
          isDefinition: isLeadingDefinition || isSelf,
        });

        if (isSelf) {
          for (const c of clauses) {
            definedSet.add(c);
          }
          if (isBullet && !guardrailLines.has(lineNo)) {
            guardrailLines.add(lineNo);
            guardrails.push({
              rawTag,
              cardId: cardId.toUpperCase(),
              version,
              clauses,
              text: trimmed.replace(/^[-*]\s+/, ""),
              line: lineNo,
            });
          }
        }
      }

      if (selfCardId && isBullet && inGuardrailSection) {
        for (const aliasMatch of line.matchAll(INLINE_CLAUSE_ALIAS_RE)) {
          const alias = aliasMatch[1]!.replace(/^#/, "");
          definedSet.add(alias);
        }
      }
    } else if (selfCardId && inGuardrailSection && isBullet && !guardrailLines.has(lineNo)) {
      guardrailLines.add(lineNo);
      guardrails.push({
        rawTag: "",
        cardId: selfCardId.toUpperCase(),
        version: "",
        clauses: [],
        text: trimmed.replace(/^[-*]\s+/, ""),
        line: lineNo,
      });
    }
  }

  return {
    guardrails,
    definedClauses: [...definedSet],
    provenanceRefs,
  };
}

export function parseCardFile(
  content: string,
  filePath: string,
  relPath: string,
  kind: CardKind
): ParsedCard {
  const { hasFrontmatter, frontmatter, body, bodyStartLine } = parseFrontmatter(content);
  const selfId = typeof frontmatter.id === "string" ? frontmatter.id.trim() : undefined;
  const { guardrails, definedClauses, provenanceRefs } = extractProvenanceTags(
    body,
    bodyStartLine,
    selfId
  );

  return {
    kind,
    filePath,
    relPath,
    hasFrontmatter,
    frontmatter,
    body,
    guardrails,
    definedClauses,
    provenanceRefs,
  };
}
