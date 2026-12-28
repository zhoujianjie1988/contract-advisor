export type AxisId =
  | "code-evolution"
  | "exploration-provenance"
  | "agent-plugin"
  | "safety-guardrails";

export const VALID_AXES: readonly AxisId[] = [
  "code-evolution",
  "exploration-provenance",
  "agent-plugin",
  "safety-guardrails",
] as const;

export type CardKind = "contract" | "glue";

export interface GuardrailClause {
  rawTag: string;
  cardId: string;
  version: string;
  clauses: string[];
  text: string;
  line: number;
}

export interface ProvenanceRef {
  rawTag: string;
  cardId: string;
  version: string;
  clauses: string[];
  line: number;
  isDefinition: boolean;
}

export interface CardFrontmatter {
  id?: string;
  slug?: string;
  pair?: string[];
  title?: string;
  version?: string;
  axis?: string[];
  role?: string;
  status?: string;
  summary?: string;
  source?: string;
  created_at?: string;
  updated_at?: string;
  archived_reason?: string;
  [key: string]: unknown;
}

export interface ParsedCard {
  kind: CardKind;
  filePath: string;
  relPath: string;
  hasFrontmatter: boolean;
  frontmatter: CardFrontmatter;
  body: string;
  guardrails: GuardrailClause[];
  definedClauses: string[];
  provenanceRefs: ProvenanceRef[];
}

export type LintSeverity = "error" | "warning";

export interface LintFinding {
  check: number;
  code: string;
  severity: LintSeverity;
  file: string;
  line?: number;
  message: string;
  fix?: string;
}

export interface LintSummary {
  errors: number;
  warnings: number;
  contracts: number;
  glue: number;
  archived: number;
  inbox: number;
}

export interface LintResult {
  dir: string;
  publicCheck: boolean;
  passed: boolean;
  summary: LintSummary;
  findings: LintFinding[];
}

export interface ErrorPayload {
  code: string;
  message: string;
  recovery: "agent" | "user";
  fix: string;
  details?: Record<string, unknown>;
}

export interface ErrorEnvelope {
  ok: false;
  error: ErrorPayload;
}

export interface SuccessEnvelope<T> {
  ok: true;
  data: T;
}

export type CliEnvelope<T> = SuccessEnvelope<T> | ErrorEnvelope;
