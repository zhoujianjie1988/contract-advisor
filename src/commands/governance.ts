import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AdvisorError } from "../errors.js";
import { parseCardFile, serializeFrontmatter } from "../frontmatter.js";
import { isLocalFilesystemPath, scanContentForLeakage } from "../leakage.js";
import {
  commitRegistrySnapshot,
  getCommitCount,
  getHeadSha,
  gitExec,
  isGitRepo,
  isWorkingTreeClean,
  loadRegistry,
  renderIndexMarkdown,
  resolveRegistryDir,
  todayIsoDate,
} from "../registry.js";
import { MAX_HARD_GUARDRAILS } from "./lint.js";
import type { CardKind, LintFinding, ParsedCard } from "../types.js";

export interface CheckDraftOptions {
  dir?: string;
  file: string;
}

export interface CheckDraftResult {
  dir: string;
  draftFile: string;
  ready: boolean;
  action: "create" | "update";
  kind: CardKind;
  targetRelPath: string;
  existingCard: {
    id: string;
    version: string;
    created_at?: string;
    relPath: string;
  } | null;
  summary: {
    errors: number;
    warnings: number;
    guardrails: number;
  };
  findings: LintFinding[];
}

function inferDraftKind(rawContent: string, draftPath: string): CardKind {
  const probe = parseCardFile(rawContent, draftPath, path.basename(draftPath), "contract");
  const id = typeof probe.frontmatter.id === "string" ? probe.frontmatter.id.toUpperCase() : "";
  if (id.startsWith("GLUE-") || Array.isArray(probe.frontmatter.pair)) {
    return "glue";
  }
  return "contract";
}

function computeTargetRelPath(
  card: ParsedCard,
  existing: ParsedCard | undefined,
  draftFile: string
): string {
  if (existing) {
    return existing.relPath;
  }
  if (card.kind === "contract") {
    const slug =
      (typeof card.frontmatter.slug === "string" && card.frontmatter.slug.trim()) ||
      path.basename(draftFile, ".md");
    return `contracts/${slug}.md`;
  }
  const base =
    Array.isArray(card.frontmatter.pair) && card.frontmatter.pair.length >= 2
      ? card.frontmatter.pair.map((p) => p.toLowerCase()).join("+")
      : (card.frontmatter.id ?? path.basename(draftFile, ".md")).toLowerCase();
  return `glue/${base}.md`;
}

export function runCheckDraft(options: CheckDraftOptions): CheckDraftResult {
  const dir = resolveRegistryDir(options.dir);
  const rawFile = options.file?.trim();
  if (!rawFile) {
    throw new AdvisorError({
      code: "INVALID_ARGS",
      message: "Draft file path is required for 'check-draft'.",
      recovery: "agent",
      fix: `Pass a Markdown draft path: 'contract-advisor check-draft <draft.md> --dir "${dir}" --json'.`,
    });
  }

  const draftPath = path.resolve(rawFile);
  if (!fs.existsSync(draftPath) || !fs.statSync(draftPath).isFile()) {
    throw new AdvisorError({
      code: "DRAFT_NOT_FOUND",
      message: `Draft file not found: ${draftPath}`,
      recovery: "agent",
      fix: "Verify the draft file path and re-run check-draft.",
    });
  }

  const reg = loadRegistry(dir);
  const rawContent = fs.readFileSync(draftPath, "utf8");
  const kind = inferDraftKind(rawContent, draftPath);
  const draft = parseCardFile(rawContent, draftPath, path.basename(draftPath), kind);
  const findings: LintFinding[] = [];

  if (!draft.hasFrontmatter) {
    findings.push({
      check: 2,
      code: "FRONTMATTER_MISSING",
      severity: "error",
      file: draftPath,
      line: 1,
      message: "Draft file is missing a YAML frontmatter block.",
      fix: "Add YAML frontmatter with id, version, slug/pair, title, and status.",
    });
  }

  const fm = draft.frontmatter;
  const requiredFields =
    kind === "contract" ? ["id", "slug", "version"] : ["id", "pair", "version"];
  for (const field of requiredFields) {
    const val = fm[field];
    const missing =
      val === undefined ||
      val === null ||
      (typeof val === "string" && val.trim() === "") ||
      (Array.isArray(val) && val.length === 0);
    if (missing) {
      findings.push({
        check: 2,
        code: "FRONTMATTER_INCOMPLETE",
        severity: "error",
        file: draftPath,
        message: `Draft is missing required frontmatter field '${field}'.`,
        fix: `Add '${field}' to the draft's YAML frontmatter.`,
      });
    }
  }

  if (kind === "glue" && Array.isArray(fm.pair) && fm.pair.length < 2) {
    findings.push({
      check: 2,
      code: "FRONTMATTER_INVALID_PAIR",
      severity: "error",
      file: draftPath,
      message: "Glue draft 'pair' must contain at least 2 contract IDs.",
      fix: `Set pair: ["CTR-001", "CTR-002"] in ${draftPath}.`,
    });
  }

  const draftId = typeof fm.id === "string" ? fm.id.trim().toUpperCase() : "";
  const allActive = [...reg.contracts, ...reg.glue];
  const existing = draftId
    ? allActive.find((c) => (c.frontmatter.id ?? "").toUpperCase() === draftId)
    : undefined;

  if (existing && existing.kind !== kind) {
    findings.push({
      check: 2,
      code: "CARD_KIND_CONFLICT",
      severity: "error",
      file: draftPath,
      message: `ID '${draftId}' exists as a '${existing.kind}' card, cannot overwrite with '${kind}'.`,
      fix: "Use a new card ID or match the existing card kind.",
    });
  }

  if (kind === "contract" && typeof fm.slug === "string" && fm.slug.trim()) {
    const slugLower = fm.slug.trim().toLowerCase();
    const slugConflict = reg.contracts.find(
      (c) =>
        (c.frontmatter.slug ?? "").toLowerCase() === slugLower &&
        (c.frontmatter.id ?? "").toUpperCase() !== draftId
    );
    if (slugConflict) {
      findings.push({
        check: 2,
        code: "SLUG_CONFLICT",
        severity: "error",
        file: draftPath,
        message: `Slug '${fm.slug}' is already used by existing contract '${slugConflict.frontmatter.id}'.`,
        fix: "Choose a unique slug or update the existing contract ID.",
      });
    }
  }

  // Hard guardrail limit check
  if (kind === "contract" && draft.guardrails.length > MAX_HARD_GUARDRAILS) {
    findings.push({
      check: 3,
      code: "GUARDRAIL_COUNT_EXCEEDED",
      severity: "error",
      file: draftPath,
      message: `Draft defines ${draft.guardrails.length} hard guardrails (limit <= ${MAX_HARD_GUARDRAILS}).`,
      fix: `Consolidate hard guardrails in ${draftPath} to <= ${MAX_HARD_GUARDRAILS} bullets.`,
    });
  }

  // Cross-card provenance & glue pair validation against registry + draft itself
  const effectiveMap = new Map<string, ParsedCard>();
  for (const card of allActive) {
    const id = card.frontmatter.id?.toUpperCase();
    if (id) effectiveMap.set(id, card);
  }
  if (draftId) {
    effectiveMap.set(draftId, draft);
  }

  if (kind === "glue" && Array.isArray(fm.pair)) {
    for (const pairId of fm.pair) {
      const key = String(pairId).trim().toUpperCase();
      if (!effectiveMap.has(key)) {
        findings.push({
          check: 4,
          code: "GLUE_PAIR_BROKEN",
          severity: "error",
          file: draftPath,
          message: `Glue draft references unknown contract '${pairId}' in pair.`,
          fix: "Reference active contract IDs that already exist in the registry.",
        });
      }
    }
  }

  for (const ref of draft.provenanceRefs) {
    const target = effectiveMap.get(ref.cardId);
    if (!target) {
      findings.push({
        check: 4,
        code: "PROVENANCE_CARD_NOT_FOUND",
        severity: "error",
        file: draftPath,
        line: ref.line,
        message: `Provenance tag ${ref.rawTag} references unknown card '${ref.cardId}'.`,
        fix: `Fix provenance tag ${ref.rawTag} to reference an existing card.`,
      });
      continue;
    }
    if (target.frontmatter.version && ref.version !== target.frontmatter.version) {
      findings.push({
        check: 4,
        code: "PROVENANCE_VERSION_MISMATCH",
        severity: "error",
        file: draftPath,
        line: ref.line,
        message: `Provenance tag ${ref.rawTag} targets version '${ref.version}', expected '${target.frontmatter.version}'.`,
        fix: `Update tag to ${ref.cardId}@${target.frontmatter.version}.`,
      });
    }
    if (!ref.isDefinition) {
      for (const clause of ref.clauses) {
        if (!target.definedClauses.includes(clause)) {
          findings.push({
            check: 4,
            code: "PROVENANCE_CLAUSE_NOT_FOUND",
            severity: "error",
            file: draftPath,
            line: ref.line,
            message: `Provenance tag ${ref.rawTag} references undefined clause '#${clause}' on '${ref.cardId}'.`,
            fix: `Use one of the defined clauses on '${ref.cardId}': ${target.definedClauses.map((c) => `#${c}`).join(", ") || "none"}.`,
          });
        }
      }
    }
  }

  // Source validation
  if (typeof fm.source === "string" && fm.source.trim() && isLocalFilesystemPath(fm.source)) {
    const resolved = fm.source.startsWith("~/")
      ? path.resolve(os.homedir(), fm.source.slice(2))
      : fm.source.replace(/^file:\/\//, "");
    if (!fs.existsSync(resolved)) {
      findings.push({
        check: 5,
        code: "SOURCE_PATH_NOT_FOUND",
        severity: "error",
        file: draftPath,
        message: `Local source path does not exist: ${fm.source}`,
        fix: "Provide an existing local path or a public repository URL.",
      });
    } else {
      findings.push({
        check: 5,
        code: "LOCAL_SOURCE_WARNING",
        severity: "warning",
        file: draftPath,
        message: `Draft uses a local source path (${fm.source}); replace with a public URL before sharing publicly.`,
      });
    }
  }

  // Leakage scan
  const leaks = scanContentForLeakage(rawContent, {
    includeLocalPaths: true,
    skipSourceFrontmatterLine: true,
  });
  for (const leak of leaks) {
    if (leak.kind === "secret") {
      findings.push({
        check: 7,
        code: "SECRET_LEAKAGE",
        severity: "error",
        file: draftPath,
        line: leak.line,
        message: `Potential secret detected (${leak.rule}): ${leak.preview}`,
        fix: `Strip credentials from line ${leak.line} before applying this draft.`,
      });
    } else {
      findings.push({
        check: 7,
        code: "LOCAL_PATH_WARNING",
        severity: "warning",
        file: draftPath,
        line: leak.line,
        message: `Local filesystem path detected in draft body: ${leak.preview}`,
        fix: "Consider replacing personal paths with repo-relative pointers.",
      });
    }
  }

  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.filter((f) => f.severity === "warning").length;

  return {
    dir,
    draftFile: draftPath,
    ready: errors === 0,
    action: existing ? "update" : "create",
    kind,
    targetRelPath: computeTargetRelPath(draft, existing, draftPath),
    existingCard: existing
      ? {
          id: existing.frontmatter.id ?? "",
          version: existing.frontmatter.version ?? "",
          created_at: existing.frontmatter.created_at,
          relPath: existing.relPath,
        }
      : null,
    summary: {
      errors,
      warnings,
      guardrails: draft.guardrails.length,
    },
    findings,
  };
}

export interface ApplyOptions {
  dir?: string;
  file: string;
  message?: string;
  dryRun?: boolean;
}

export interface ApplyResult {
  dir: string;
  dryRun: boolean;
  action: "create" | "update";
  id: string;
  targetRelPath: string;
  previousVersion: string | null;
  version: string;
  created_at: string;
  updated_at: string;
  indexSynced: boolean;
  commit: string | null;
}

export function runApply(options: ApplyOptions): ApplyResult {
  const check = runCheckDraft({ dir: options.dir, file: options.file });
  if (!check.ready) {
    throw new AdvisorError({
      code: "DRAFT_VALIDATION_FAILED",
      message: `Draft failed precheck with ${check.summary.errors} blocking error(s).`,
      recovery: "agent",
      fix: `Fix the reported findings and re-run 'contract-advisor check-draft "${check.draftFile}" --dir "${check.dir}" --json'.`,
      details: { findings: check.findings },
    });
  }

  const rawContent = fs.readFileSync(check.draftFile, "utf8");
  const draft = parseCardFile(rawContent, check.draftFile, check.targetRelPath, check.kind);
  const today = todayIsoDate();

  const preservedCreatedAt =
    check.existingCard?.created_at ||
    (typeof draft.frontmatter.created_at === "string" && draft.frontmatter.created_at.trim()) ||
    today;

  const updatedAt =
    typeof draft.frontmatter.updated_at === "string" &&
    draft.frontmatter.updated_at.trim() &&
    draft.frontmatter.updated_at.trim() !== check.existingCard?.created_at
      ? draft.frontmatter.updated_at.trim()
      : today;

  const normalizedFrontmatter: Record<string, unknown> = {
    ...draft.frontmatter,
    status: draft.frontmatter.status || "active",
    created_at: preservedCreatedAt,
    updated_at: updatedAt,
  };

  const renderedCard = serializeFrontmatter(normalizedFrontmatter, draft.body);
  const id = String(draft.frontmatter.id ?? "");
  const version = String(draft.frontmatter.version ?? "");

  if (options.dryRun) {
    return {
      dir: check.dir,
      dryRun: true,
      action: check.action,
      id,
      targetRelPath: check.targetRelPath,
      previousVersion: check.existingCard?.version ?? null,
      version,
      created_at: preservedCreatedAt,
      updated_at: updatedAt,
      indexSynced: false,
      commit: null,
    };
  }

  const targetFullPath = path.join(check.dir, check.targetRelPath);
  fs.mkdirSync(path.dirname(targetFullPath), { recursive: true });
  fs.writeFileSync(targetFullPath, renderedCard, "utf8");

  const reloaded = loadRegistry(check.dir);
  const nextIndex = renderIndexMarkdown(
    reloaded.contracts,
    reloaded.glue,
    reloaded.archived.length
  );
  fs.writeFileSync(path.join(check.dir, "INDEX.md"), nextIndex, "utf8");

  const commitMsg =
    options.message?.trim() ||
    `chore(contracts): ${check.action} ${id}@${version}`;
  const commit = commitRegistrySnapshot(check.dir, commitMsg);

  return {
    dir: check.dir,
    dryRun: false,
    action: check.action,
    id,
    targetRelPath: check.targetRelPath,
    previousVersion: check.existingCard?.version ?? null,
    version,
    created_at: preservedCreatedAt,
    updated_at: updatedAt,
    indexSynced: true,
    commit,
  };
}

export interface ArchiveOptions {
  dir?: string;
  target: string;
  reason?: string;
  dryRun?: boolean;
}

export interface ArchiveResult {
  dir: string;
  dryRun: boolean;
  id: string;
  fromRelPath: string;
  toRelPath: string;
  status: "archived";
  reason: string | null;
  indexSynced: boolean;
  commit: string | null;
}

export function runArchive(options: ArchiveOptions): ArchiveResult {
  const dir = resolveRegistryDir(options.dir);
  const query = options.target?.trim().toLowerCase();
  if (!query) {
    throw new AdvisorError({
      code: "INVALID_ARGS",
      message: "Card ID or slug is required for 'archive'.",
      recovery: "agent",
      fix: `Run 'contract-advisor list --dir "${dir}" --json' and pass an active card ID to 'archive'.`,
    });
  }

  const reg = loadRegistry(dir);
  const allActive = [...reg.contracts, ...reg.glue];
  const card = allActive.find(
    (c) =>
      (c.frontmatter.id ?? "").toLowerCase() === query ||
      (c.frontmatter.slug ?? "").toLowerCase() === query
  );

  if (!card) {
    throw new AdvisorError({
      code: "CARD_NOT_FOUND",
      message: `No active contract or glue card matched '${options.target}'.`,
      recovery: "agent",
      fix: `Run 'contract-advisor list --dir "${dir}" --json' to inspect active cards.`,
    });
  }

  const baseName = path.basename(card.filePath);
  let archiveName = baseName;
  const archiveDir = path.join(dir, "_archived");
  if (fs.existsSync(path.join(archiveDir, archiveName))) {
    const stem = path.basename(baseName, ".md");
    const suffix = card.frontmatter.version || todayIsoDate();
    archiveName = `${stem}-${suffix}.md`;
  }
  const toRelPath = `_archived/${archiveName}`;
  const id = card.frontmatter.id ?? card.relPath;
  const reason = options.reason?.trim() || null;

  if (options.dryRun) {
    return {
      dir,
      dryRun: true,
      id,
      fromRelPath: card.relPath,
      toRelPath,
      status: "archived",
      reason,
      indexSynced: false,
      commit: null,
    };
  }

  const updatedFm: Record<string, unknown> = {
    ...card.frontmatter,
    status: "archived",
    updated_at: todayIsoDate(),
  };
  if (reason) {
    updatedFm.archived_reason = reason;
  }

  fs.mkdirSync(archiveDir, { recursive: true });
  fs.writeFileSync(
    path.join(archiveDir, archiveName),
    serializeFrontmatter(updatedFm, card.body),
    "utf8"
  );
  fs.unlinkSync(card.filePath);

  const reloaded = loadRegistry(dir);
  const nextIndex = renderIndexMarkdown(
    reloaded.contracts,
    reloaded.glue,
    reloaded.archived.length
  );
  fs.writeFileSync(path.join(dir, "INDEX.md"), nextIndex, "utf8");

  const commitMsg = reason
    ? `chore(contracts): archive ${id} (${reason})`
    : `chore(contracts): archive ${id}`;
  const commit = commitRegistrySnapshot(dir, commitMsg);

  return {
    dir,
    dryRun: false,
    id,
    fromRelPath: card.relPath,
    toRelPath,
    status: "archived",
    reason,
    indexSynced: true,
    commit,
  };
}

export interface RollbackOptions {
  dir?: string;
}

export interface RollbackResult {
  dir: string;
  revertedCommit: string;
  newCommit: string;
}

export function runRollback(options: RollbackOptions = {}): RollbackResult {
  const dir = resolveRegistryDir(options.dir);
  if (!fs.existsSync(dir)) {
    throw new AdvisorError({
      code: "REGISTRY_NOT_FOUND",
      message: `Contracts registry directory does not exist: ${dir}`,
      recovery: "agent",
      fix: `Pass --dir pointing to an initialized contracts registry.`,
    });
  }

  if (!isGitRepo(dir)) {
    throw new AdvisorError({
      code: "NOT_A_GIT_REPO",
      message: `Registry directory is not a Git repository: ${dir}`,
      recovery: "user",
      fix: `Initialize Git history via 'contract-advisor init --dir "${dir}"' before using rollback.`,
    });
  }

  if (!isWorkingTreeClean(dir)) {
    throw new AdvisorError({
      code: "DIRTY_WORKTREE",
      message: `Refusing to rollback: working tree in '${dir}' has uncommitted changes.`,
      recovery: "user",
      fix: `Inspect uncommitted edits with 'git -C "${dir}" status' and commit or clean them before retrying rollback.`,
    });
  }

  const commitCount = getCommitCount(dir);
  if (commitCount < 2) {
    throw new AdvisorError({
      code: "NO_REVERTIBLE_COMMIT",
      message: `Refusing to rollback: only ${commitCount} commit(s) exist in '${dir}'.`,
      recovery: "user",
      fix: "Rollback requires at least one commit after the initial seed commit.",
    });
  }

  const revertedCommit = getHeadSha(dir) ?? "HEAD";
  let hasIdentity = true;
  try {
    execFileSync("git", ["config", "user.name"], { cwd: dir, stdio: "ignore" });
    execFileSync("git", ["config", "user.email"], { cwd: dir, stdio: "ignore" });
  } catch {
    hasIdentity = false;
  }

  const revertArgs = hasIdentity
    ? ["revert", "--no-edit", "HEAD"]
    : [
        "-c",
        "user.name=contract-advisor",
        "-c",
        "user.email=contract-advisor@local",
        "revert",
        "--no-edit",
        "HEAD",
      ];
  gitExec(dir, revertArgs);

  const newCommit = getHeadSha(dir) ?? "HEAD";
  return {
    dir,
    revertedCommit,
    newCommit,
  };
}
