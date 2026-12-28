import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { extractProvenanceTags } from "../frontmatter.js";
import { isLocalFilesystemPath, scanContentForLeakage } from "../leakage.js";
import { loadRegistry, resolveRegistryDir } from "../registry.js";
import type { LintFinding, LintResult, ParsedCard } from "../types.js";

export const MAX_HARD_GUARDRAILS = 5;

export interface LintOptions {
  dir?: string;
  publicCheck?: boolean;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function resolveLocalPath(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("~/")) {
    return path.resolve(os.homedir(), trimmed.slice(2));
  }
  if (trimmed.startsWith("file://")) {
    return trimmed.slice("file://".length);
  }
  return trimmed;
}

function checkFrontmatter(card: ParsedCard, findings: LintFinding[]): void {
  if (!card.hasFrontmatter) {
    findings.push({
      check: 2,
      code: "FRONTMATTER_MISSING",
      severity: "error",
      file: card.relPath,
      line: 1,
      message: "Card is missing YAML frontmatter block.",
      fix: "Add YAML frontmatter with id, version, status, created_at, updated_at, and slug/pair.",
    });
    return;
  }

  const fm = card.frontmatter;
  const required =
    card.kind === "contract"
      ? ["id", "slug", "version", "status", "created_at", "updated_at"]
      : ["id", "pair", "version", "status", "created_at", "updated_at"];

  for (const field of required) {
    const val = fm[field];
    const isEmpty =
      val === undefined ||
      val === null ||
      (typeof val === "string" && val.trim() === "") ||
      (Array.isArray(val) && val.length === 0);
    if (isEmpty) {
      findings.push({
        check: 2,
        code: "FRONTMATTER_INCOMPLETE",
        severity: "error",
        file: card.relPath,
        message: `Missing required frontmatter field '${field}'.`,
        fix: `Add '${field}' to the YAML frontmatter in ${card.relPath}.`,
      });
    }
  }

  if (card.kind === "glue" && Array.isArray(fm.pair) && fm.pair.length < 2) {
    findings.push({
      check: 2,
      code: "FRONTMATTER_INVALID_PAIR",
      severity: "error",
      file: card.relPath,
      message: `Glue card 'pair' must reference at least 2 contract IDs (found ${fm.pair.length}).`,
      fix: `Update 'pair' in ${card.relPath} to list the stitched contract IDs, e.g. ["CTR-001", "CTR-002"].`,
    });
  }

  for (const dateField of ["created_at", "updated_at"] as const) {
    const val = fm[dateField];
    if (typeof val === "string" && val.trim() !== "" && !ISO_DATE_RE.test(val.trim())) {
      findings.push({
        check: 2,
        code: "FRONTMATTER_DATE_FORMAT",
        severity: "warning",
        file: card.relPath,
        message: `Field '${dateField}' value '${val}' is not YYYY-MM-DD.`,
        fix: `Format '${dateField}' as YYYY-MM-DD in ${card.relPath}.`,
      });
    }
  }
}

export function runLint(options: LintOptions = {}): LintResult {
  const dir = resolveRegistryDir(options.dir);
  const publicCheck = Boolean(options.publicCheck);
  const reg = loadRegistry(dir);
  const findings: LintFinding[] = [];

  const allActiveCards: ParsedCard[] = [...reg.contracts, ...reg.glue];
  const cardById = new Map<string, ParsedCard>();
  const validLocalSources = new Set<string>();

  // Check 2: Frontmatter completeness & duplicate ID detection
  for (const card of allActiveCards) {
    checkFrontmatter(card, findings);
    const id = typeof card.frontmatter.id === "string" ? card.frontmatter.id.trim().toUpperCase() : "";
    if (id) {
      if (cardById.has(id)) {
        findings.push({
          check: 2,
          code: "DUPLICATE_CARD_ID",
          severity: "error",
          file: card.relPath,
          message: `Duplicate card ID '${id}' also defined in ${cardById.get(id)!.relPath}.`,
          fix: `Assign a unique card ID to ${card.relPath}.`,
        });
      } else {
        cardById.set(id, card);
      }
    }
  }

  // Check 1: INDEX.md consistency vs contracts/*.md & glue/*.md
  if (!reg.index.exists) {
    findings.push({
      check: 1,
      code: "INDEX_MISSING",
      severity: "error",
      file: "INDEX.md",
      message: "INDEX.md is missing from the registry.",
      fix: `Run 'contract-advisor init --dir "${dir}"' or regenerate INDEX.md.`,
    });
  } else {
    const indexContractById = new Map(reg.index.contracts.map((e) => [e.id, e]));
    const indexGlueById = new Map(reg.index.glue.map((e) => [e.id, e]));

    for (const card of reg.contracts) {
      const id = card.frontmatter.id?.toUpperCase();
      if (!id) continue;
      const entry = indexContractById.get(id);
      if (!entry) {
        findings.push({
          check: 1,
          code: "INDEX_MISSING_ENTRY",
          severity: "error",
          file: "INDEX.md",
          message: `Contract card '${id}' (${card.relPath}) is missing from INDEX.md.`,
          fix: `Add '${id}' to INDEX.md or run 'contract-advisor apply' to resync INDEX.md.`,
        });
      } else {
        if (entry.relPath && entry.relPath !== card.relPath) {
          findings.push({
            check: 1,
            code: "INDEX_STALE_PATH",
            severity: "error",
            file: "INDEX.md",
            line: entry.line,
            message: `INDEX.md lists '${id}' at '${entry.relPath}', but card is at '${card.relPath}'.`,
            fix: `Update the path for '${id}' in INDEX.md to '${card.relPath}'.`,
          });
        }
        if (entry.version && card.frontmatter.version && entry.version !== card.frontmatter.version) {
          findings.push({
            check: 1,
            code: "INDEX_STALE_VERSION",
            severity: "error",
            file: "INDEX.md",
            line: entry.line,
            message: `INDEX.md lists '${id}' version '${entry.version}', but card frontmatter has '${card.frontmatter.version}'.`,
            fix: `Update version for '${id}' in INDEX.md to '${card.frontmatter.version}'.`,
          });
        }
      }
    }

    for (const entry of reg.index.contracts) {
      const matched = cardById.get(entry.id);
      if (!matched || matched.kind !== "contract") {
        findings.push({
          check: 1,
          code: "INDEX_ORPHAN_ENTRY",
          severity: "error",
          file: "INDEX.md",
          line: entry.line,
          message: `INDEX.md references contract '${entry.id}' which does not exist in contracts/.`,
          fix: `Remove orphan entry '${entry.id}' from INDEX.md or restore its card file.`,
        });
      }
    }

    for (const card of reg.glue) {
      const id = card.frontmatter.id?.toUpperCase();
      if (!id) continue;
      const entry = indexGlueById.get(id);
      if (!entry) {
        findings.push({
          check: 1,
          code: "INDEX_MISSING_ENTRY",
          severity: "error",
          file: "INDEX.md",
          message: `Glue card '${id}' (${card.relPath}) is missing from INDEX.md.`,
          fix: `Add '${id}' to INDEX.md or resync via 'contract-advisor apply'.`,
        });
      } else {
        if (entry.relPath && entry.relPath !== card.relPath) {
          findings.push({
            check: 1,
            code: "INDEX_STALE_PATH",
            severity: "error",
            file: "INDEX.md",
            line: entry.line,
            message: `INDEX.md lists '${id}' at '${entry.relPath}', but glue card is at '${card.relPath}'.`,
            fix: `Update the path for '${id}' in INDEX.md to '${card.relPath}'.`,
          });
        }
        if (entry.version && card.frontmatter.version && entry.version !== card.frontmatter.version) {
          findings.push({
            check: 1,
            code: "INDEX_STALE_VERSION",
            severity: "error",
            file: "INDEX.md",
            line: entry.line,
            message: `INDEX.md lists '${id}' version '${entry.version}', but glue card has '${card.frontmatter.version}'.`,
            fix: `Update version for '${id}' in INDEX.md to '${card.frontmatter.version}'.`,
          });
        }
      }
    }

    for (const entry of reg.index.glue) {
      const matched = cardById.get(entry.id);
      if (!matched || matched.kind !== "glue") {
        findings.push({
          check: 1,
          code: "INDEX_ORPHAN_ENTRY",
          severity: "error",
          file: "INDEX.md",
          line: entry.line,
          message: `INDEX.md references glue card '${entry.id}' which does not exist in glue/.`,
          fix: `Remove orphan entry '${entry.id}' from INDEX.md or restore its file.`,
        });
      }
    }

    const dc = reg.index.declaredCounts;
    if (dc.contracts !== undefined && dc.contracts !== reg.contracts.length) {
      findings.push({
        check: 1,
        code: "INDEX_COUNT_MISMATCH",
        severity: "warning",
        file: "INDEX.md",
        message: `INDEX.md header declares ${dc.contracts} contracts, but contracts/ contains ${reg.contracts.length}.`,
        fix: "Sync the summary counts in INDEX.md.",
      });
    }
    if (dc.glue !== undefined && dc.glue !== reg.glue.length) {
      findings.push({
        check: 1,
        code: "INDEX_COUNT_MISMATCH",
        severity: "warning",
        file: "INDEX.md",
        message: `INDEX.md header declares ${dc.glue} glue cards, but glue/ contains ${reg.glue.length}.`,
        fix: "Sync the summary counts in INDEX.md.",
      });
    }
    if (dc.archived !== undefined && dc.archived !== reg.archived.length) {
      findings.push({
        check: 1,
        code: "INDEX_COUNT_MISMATCH",
        severity: "warning",
        file: "INDEX.md",
        message: `INDEX.md header declares ${dc.archived} archived cards, but _archived/ contains ${reg.archived.length}.`,
        fix: "Sync the archived count in INDEX.md.",
      });
    }
  }

  // Check 3: Hard guardrail count <= 5 per contract card
  for (const card of reg.contracts) {
    if (card.guardrails.length > MAX_HARD_GUARDRAILS) {
      findings.push({
        check: 3,
        code: "GUARDRAIL_COUNT_EXCEEDED",
        severity: "error",
        file: card.relPath,
        message: `Contract card '${card.frontmatter.id ?? card.relPath}' defines ${card.guardrails.length} hard guardrails (limit <= ${MAX_HARD_GUARDRAILS}).`,
        fix: `Consolidate or trim hard guardrail bullets in ${card.relPath} to at most ${MAX_HARD_GUARDRAILS} clauses.`,
      });
    }
  }

  // Check 4: Cross-card provenance tag integrity & glue pair references
  for (const g of reg.glue) {
    if (Array.isArray(g.frontmatter.pair)) {
      for (const pairId of g.frontmatter.pair) {
        const key = String(pairId).trim().toUpperCase();
        if (!cardById.has(key)) {
          findings.push({
            check: 4,
            code: "GLUE_PAIR_BROKEN",
            severity: "error",
            file: g.relPath,
            message: `Glue card '${g.frontmatter.id ?? g.relPath}' references unknown pair contract '${pairId}'.`,
            fix: `Update 'pair' in ${g.relPath} to reference existing active contract IDs.`,
          });
        }
      }
    }
  }

  const validateRefs = (fileLabel: string, refs: ParsedCard["provenanceRefs"]): void => {
    for (const ref of refs) {
      const target = cardById.get(ref.cardId);
      if (!target) {
        findings.push({
          check: 4,
          code: "PROVENANCE_CARD_NOT_FOUND",
          severity: "error",
          file: fileLabel,
          line: ref.line,
          message: `Provenance tag ${ref.rawTag} references unknown card '${ref.cardId}'.`,
          fix: `Fix or remove the broken provenance tag ${ref.rawTag} in ${fileLabel}.`,
        });
        continue;
      }

      if (target.frontmatter.version && ref.version !== target.frontmatter.version) {
        findings.push({
          check: 4,
          code: "PROVENANCE_VERSION_MISMATCH",
          severity: "error",
          file: fileLabel,
          line: ref.line,
          message: `Provenance tag ${ref.rawTag} targets version '${ref.version}', but '${ref.cardId}' is at version '${target.frontmatter.version}'.`,
          fix: `Update tag version in ${fileLabel} to ${ref.cardId}@${target.frontmatter.version}.`,
        });
      }

      if (!ref.isDefinition) {
        for (const clause of ref.clauses) {
          if (!target.definedClauses.includes(clause)) {
            findings.push({
              check: 4,
              code: "PROVENANCE_CLAUSE_NOT_FOUND",
              severity: "error",
              file: fileLabel,
              line: ref.line,
              message: `Provenance tag ${ref.rawTag} references undefined clause '#${clause}' on card '${ref.cardId}'.`,
              fix: `Verify clause IDs defined in ${target.relPath} (${target.definedClauses.map((c) => `#${c}`).join(", ") || "none"}).`,
            });
          }
        }
      }
    }
  };

  for (const card of allActiveCards) {
    validateRefs(card.relPath, card.provenanceRefs);
  }
  if (reg.policyRaw) {
    const policyTags = extractProvenanceTags(reg.policyRaw, 1, undefined);
    validateRefs("POLICY.md", policyTags.provenanceRefs);
  }

  // Check 5: source validation
  for (const card of reg.contracts) {
    const src = typeof card.frontmatter.source === "string" ? card.frontmatter.source.trim() : "";
    if (!src) continue;
    if (isLocalFilesystemPath(src)) {
      if (publicCheck) {
        findings.push({
          check: 5,
          code: "PUBLIC_LOCAL_SOURCE",
          severity: "error",
          file: card.relPath,
          message: `Contract '${card.frontmatter.id ?? card.relPath}' uses a local filesystem source path under --public-check: ${src}`,
          fix: `Replace 'source' in ${card.relPath} with a public repository URL (https://...).`,
        });
      } else {
        const resolved = resolveLocalPath(src);
        if (!fs.existsSync(resolved)) {
          findings.push({
            check: 5,
            code: "SOURCE_PATH_NOT_FOUND",
            severity: "error",
            file: card.relPath,
            message: `Local source path does not exist on disk: ${src}`,
            fix: `Update 'source' in ${card.relPath} to an existing local directory/file or public URL.`,
          });
        } else {
          validLocalSources.add(src);
        }
      }
    }
  }

  // Check 6: _inbox/ pending draft detection
  for (const inboxRel of reg.inboxFiles) {
    findings.push({
      check: 6,
      code: "INBOX_PENDING_DRAFT",
      severity: "warning",
      file: inboxRel,
      message: `Pending draft detected in _inbox/: ${inboxRel}`,
      fix: `Run 'contract-advisor check-draft "${path.join(dir, inboxRel)}" --dir "${dir}"' to review and apply or clean up.`,
    });
  }

  // Check 7: Deterministic secret & local-path leakage scanner
  const filesToScan: Array<{ rel: string; content: string; isCard: boolean; isIndex: boolean }> = [];
  if (reg.policyRaw !== null) {
    filesToScan.push({ rel: "POLICY.md", content: reg.policyRaw, isCard: false, isIndex: false });
  }
  if (reg.index.exists) {
    filesToScan.push({ rel: "INDEX.md", content: reg.index.raw, isCard: false, isIndex: true });
  }
  for (const card of [...allActiveCards, ...reg.archived]) {
    filesToScan.push({
      rel: card.relPath,
      content: fs.readFileSync(card.filePath, "utf8"),
      isCard: true,
      isIndex: false,
    });
  }
  for (const inboxRel of reg.inboxFiles) {
    const full = path.join(dir, inboxRel);
    filesToScan.push({
      rel: inboxRel,
      content: fs.readFileSync(full, "utf8"),
      isCard: false,
      isIndex: false,
    });
  }

  for (const item of filesToScan) {
    const matches = scanContentForLeakage(item.content, {
      includeLocalPaths: true,
      skipSourceFrontmatterLine: !publicCheck && item.isCard,
    });

    for (const m of matches) {
      if (m.kind === "secret") {
        findings.push({
          check: 7,
          code: "SECRET_LEAKAGE",
          severity: "error",
          file: item.rel,
          line: m.line,
          message: `Potential secret detected (${m.rule}): ${m.preview}`,
          fix: `Remove the credential from ${item.rel} (line ${m.line}) and rotate the secret if real.`,
        });
      } else if (m.kind === "local-path") {
        if (!publicCheck && item.isIndex && validLocalSources.has(m.preview)) {
          continue;
        }
        findings.push({
          check: 7,
          code: publicCheck ? "PUBLIC_LOCAL_PATH_LEAKAGE" : "LOCAL_PATH_WARNING",
          severity: publicCheck ? "error" : "warning",
          file: item.rel,
          line: m.line,
          message: `Local user filesystem path detected: ${m.preview}`,
          fix: publicCheck
            ? `Replace local path in ${item.rel} (line ${m.line}) with a public URL or repo-relative pointer.`
            : `Consider replacing personal local path in ${item.rel} (line ${m.line}) with a repo-relative pointer for portability.`,
        });
      }
    }
  }

  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.filter((f) => f.severity === "warning").length;

  return {
    dir,
    publicCheck,
    passed: errors === 0,
    summary: {
      errors,
      warnings,
      contracts: reg.contracts.length,
      glue: reg.glue.length,
      archived: reg.archived.length,
      inbox: reg.inboxFiles.length,
    },
    findings,
  };
}
