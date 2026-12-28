import { AdvisorError, toErrorEnvelope } from "./errors.js";
import {
  runApply,
  runArchive,
  runCheckDraft,
  runRollback,
} from "./commands/governance.js";
import { runInit } from "./commands/init.js";
import { runLint } from "./commands/lint.js";
import { runList, runRoute, runShow } from "./commands/query.js";

export interface ParsedArgs {
  command: string;
  positionals: string[];
  flags: Record<string, string | boolean>;
}

const VALUE_FLAGS = new Set(["dir", "axis", "query", "message", "reason"]);

export function parseCliArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};
  let command = "";

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]!;
    if (token === "--help" || token === "-h") {
      flags.help = true;
      continue;
    }
    if (token === "--version" || token === "-v") {
      flags.version = true;
      continue;
    }
    if (token.startsWith("--")) {
      const eqIdx = token.indexOf("=");
      if (eqIdx !== -1) {
        const key = token.slice(2, eqIdx);
        flags[key] = token.slice(eqIdx + 1);
      } else {
        const key = token.slice(2);
        if (VALUE_FLAGS.has(key)) {
          const next = argv[i + 1];
          if (next === undefined || next.startsWith("--")) {
            throw new AdvisorError({
              code: "INVALID_ARGS",
              message: `Flag '--${key}' requires a value.`,
              recovery: "agent",
              fix: `Pass a value after '--${key}', e.g. '--${key} <value>'.`,
            });
          }
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
      continue;
    }

    if (!command) {
      command = token;
    } else {
      positionals.push(token);
    }
  }

  return { command, positionals, flags };
}

function getStringFlag(flags: Record<string, string | boolean>, key: string): string | undefined {
  const val = flags[key];
  return typeof val === "string" ? val : undefined;
}

const HELP_TEXT = `contract-advisor — Local-first deterministic engineering contract governance CLI

Usage:
  contract-advisor <command> [options]

Core Commands (V0.1):
  init   [--dir <path>] [--json]                              Initialize registry idempotently from seed kit
  lint   [--dir <path>] [--public-check] [--json]             Run all 7 deterministic registry checks
  list   [--dir <path>] [--axis <a,b>] [--json]               List active contract and glue cards
  show   <id-or-slug> [--dir <path>] [--json]                 Inspect card metadata and hard guardrails
  route  [--query <text>] [--axis <a,b>] [--dir <path>] [--json]  Four-axis routing & compact contract bundle

Governance Commands (V0.2):
  check-draft <file> [--dir <path>] [--json]                  Read-only precheck for incoming card drafts
  apply       <file> [--dir <path>] [--message <msg>] [--dry-run] [--json]  Controlled upsert + INDEX sync + Git commit
  archive     <id>   [--dir <path>] [--reason <text>] [--dry-run] [--json]  Soft-archive card to _archived/ + Git commit
  rollback    [--dir <path>] [--json]                         Safe git revert --no-edit HEAD
`;

export async function runCli(argv: string[]): Promise<number> {
  const wantsJson = argv.includes("--json");

  try {
    const parsed = parseCliArgs(argv);
    const jsonMode = Boolean(parsed.flags.json);

    if (parsed.flags.version) {
      if (jsonMode) {
        process.stdout.write(`${JSON.stringify({ ok: true, data: { version: "0.3.0" } }, null, 2)}\n`);
      } else {
        process.stdout.write("0.3.0\n");
      }
      return 0;
    }

    if (parsed.flags.help || !parsed.command) {
      if (jsonMode) {
        process.stdout.write(`${JSON.stringify({ ok: true, data: { help: HELP_TEXT } }, null, 2)}\n`);
      } else {
        process.stdout.write(HELP_TEXT);
      }
      return 0;
    }

    const dir = getStringFlag(parsed.flags, "dir");

    switch (parsed.command) {
      case "init": {
        const data = runInit({ dir });
        if (jsonMode) {
          process.stdout.write(`${JSON.stringify({ ok: true, data }, null, 2)}\n`);
        } else {
          process.stdout.write(
            `Initialized contracts registry at ${data.dir}\n` +
              `Created: ${data.created.length}, Skipped: ${data.skipped.length}, Commit: ${data.commit ?? "none"}\n`
          );
        }
        return 0;
      }

      case "lint": {
        const data = runLint({
          dir,
          publicCheck: Boolean(parsed.flags["public-check"]),
        });
        if (jsonMode) {
          process.stdout.write(`${JSON.stringify({ ok: true, data }, null, 2)}\n`);
        } else {
          process.stdout.write(
            `Lint ${data.passed ? "PASSED" : "FAILED"} (${data.dir})\n` +
              `Errors: ${data.summary.errors}, Warnings: ${data.summary.warnings}, Contracts: ${data.summary.contracts}, Glue: ${data.summary.glue}, Inbox: ${data.summary.inbox}\n`
          );
          for (const f of data.findings) {
            const loc = f.line ? `${f.file}:${f.line}` : f.file;
            process.stdout.write(`  [${f.severity.toUpperCase()}][C${f.check}:${f.code}] ${loc} — ${f.message}\n`);
          }
        }
        return data.passed ? 0 : 1;
      }

      case "list": {
        const data = runList({ dir, axis: getStringFlag(parsed.flags, "axis") });
        if (jsonMode) {
          process.stdout.write(`${JSON.stringify({ ok: true, data }, null, 2)}\n`);
        } else {
          process.stdout.write(`Contracts (${data.contracts.length}):\n`);
          for (const c of data.contracts) {
            process.stdout.write(`  - ${c.id} (${c.slug}) v${c.version} [${c.axis.join(", ")}] — ${c.title}\n`);
          }
          process.stdout.write(`Glue (${data.glue.length}):\n`);
          for (const g of data.glue) {
            process.stdout.write(`  - ${g.id} [${(g.pair ?? []).join(" + ")}] v${g.version} — ${g.title}\n`);
          }
        }
        return 0;
      }

      case "show": {
        const target = parsed.positionals[0] ?? "";
        const data = runShow({ dir, target });
        if (jsonMode) {
          process.stdout.write(`${JSON.stringify({ ok: true, data }, null, 2)}\n`);
        } else {
          const c = data.card;
          process.stdout.write(`${c.id} (${c.slug ?? (c.pair ?? []).join("+")}) v${c.version} [${c.status}]\n`);
          process.stdout.write(`Path: ${c.relPath}\nGuardrails (${c.guardrails.length}):\n`);
          for (const gr of c.guardrails) {
            process.stdout.write(`  - ${gr.text}\n`);
          }
        }
        return 0;
      }

      case "route": {
        const data = runRoute({
          dir,
          query: getStringFlag(parsed.flags, "query") ?? parsed.positionals.join(" "),
          axis: getStringFlag(parsed.flags, "axis"),
        });
        if (jsonMode) {
          process.stdout.write(`${JSON.stringify({ ok: true, data }, null, 2)}\n`);
        } else {
          process.stdout.write(`${data.bundle.compactText}\n`);
        }
        return 0;
      }

      case "check-draft": {
        const file = parsed.positionals[0] ?? "";
        const data = runCheckDraft({ dir, file });
        if (jsonMode) {
          process.stdout.write(`${JSON.stringify({ ok: true, data }, null, 2)}\n`);
        } else {
          process.stdout.write(
            `Draft check ${data.ready ? "READY" : "BLOCKED"} (${data.action} -> ${data.targetRelPath})\n` +
              `Errors: ${data.summary.errors}, Warnings: ${data.summary.warnings}, Guardrails: ${data.summary.guardrails}\n`
          );
          for (const f of data.findings) {
            process.stdout.write(`  [${f.severity.toUpperCase()}][${f.code}] ${f.message}\n`);
          }
        }
        return data.ready ? 0 : 1;
      }

      case "apply": {
        const file = parsed.positionals[0] ?? "";
        const data = runApply({
          dir,
          file,
          message: getStringFlag(parsed.flags, "message"),
          dryRun: Boolean(parsed.flags["dry-run"]),
        });
        if (jsonMode) {
          process.stdout.write(`${JSON.stringify({ ok: true, data }, null, 2)}\n`);
        } else {
          process.stdout.write(
            `${data.dryRun ? "[DRY-RUN] " : ""}${data.action.toUpperCase()} ${data.id}@${data.version} -> ${data.targetRelPath} (created_at=${data.created_at}, updated_at=${data.updated_at}, commit=${data.commit ?? "none"})\n`
          );
        }
        return 0;
      }

      case "archive": {
        const target = parsed.positionals[0] ?? "";
        const data = runArchive({
          dir,
          target,
          reason: getStringFlag(parsed.flags, "reason"),
          dryRun: Boolean(parsed.flags["dry-run"]),
        });
        if (jsonMode) {
          process.stdout.write(`${JSON.stringify({ ok: true, data }, null, 2)}\n`);
        } else {
          process.stdout.write(
            `${data.dryRun ? "[DRY-RUN] " : ""}ARCHIVED ${data.id}: ${data.fromRelPath} -> ${data.toRelPath} (commit=${data.commit ?? "none"})\n`
          );
        }
        return 0;
      }

      case "rollback": {
        const data = runRollback({ dir });
        if (jsonMode) {
          process.stdout.write(`${JSON.stringify({ ok: true, data }, null, 2)}\n`);
        } else {
          process.stdout.write(
            `Reverted ${data.revertedCommit} -> new commit ${data.newCommit}\n`
          );
        }
        return 0;
      }

      default:
        throw new AdvisorError({
          code: "UNKNOWN_COMMAND",
          message: `Unknown command: '${parsed.command}'.`,
          recovery: "agent",
          fix: "Run 'contract-advisor --help' to list valid commands (init, lint, list, show, route, check-draft, apply, archive, rollback).",
        });
    }
  } catch (err) {
    const envelope = toErrorEnvelope(err);
    const exitCode = err instanceof AdvisorError ? err.exitCode : 1;
    if (wantsJson) {
      process.stdout.write(`${JSON.stringify(envelope, null, 2)}\n`);
    } else {
      process.stderr.write(`Error [${envelope.error.code}]: ${envelope.error.message}\nFix (${envelope.error.recovery}): ${envelope.error.fix}\n`);
    }
    return exitCode;
  }
}

export async function main(): Promise<void> {
  const code = await runCli(process.argv.slice(2));
  process.exitCode = code;
}
