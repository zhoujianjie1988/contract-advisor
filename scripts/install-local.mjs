#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");
const KIT_DIR = path.join(REPO_ROOT, "kit");
const SKILL_SRC = path.join(REPO_ROOT, "skills", "contract-advisor", "SKILL.md");

function parseArgs(argv) {
  const opts = {
    dryRun: false,
    home: os.homedir(),
    contractsDir: null,
    skipSkill: false,
    skipRegistry: false,
    force: false,
    json: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      opts.dryRun = true;
    } else if (arg === "--skip-skill") {
      opts.skipSkill = true;
    } else if (arg === "--skip-registry") {
      opts.skipRegistry = true;
    } else if (arg === "--force") {
      opts.force = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--home") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("Flag '--home' requires a directory path.");
      }
      opts.home = path.resolve(next);
      i += 1;
    } else if (arg.startsWith("--home=")) {
      opts.home = path.resolve(arg.slice("--home=".length));
    } else if (arg === "--contracts-dir") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("Flag '--contracts-dir' requires a directory path.");
      }
      opts.contractsDir = path.resolve(next);
      i += 1;
    } else if (arg.startsWith("--contracts-dir=")) {
      opts.contractsDir = path.resolve(arg.slice("--contracts-dir=".length));
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return opts;
}

function collectFiles(rootDir, currentDir, out) {
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(rootDir, full, out);
    } else if (entry.isFile()) {
      out.push(path.relative(rootDir, full));
    }
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(
      `Usage: node scripts/install-local.mjs [options]\n\n` +
        `Options:\n` +
        `  --home <path>           Target HOME directory (defaults to current user HOME)\n` +
        `  --contracts-dir <path>  Override target contracts registry path (default: <home>/.orca/contracts)\n` +
        `  --dry-run               Preview planned actions without writing files\n` +
        `  --skip-registry         Do not initialize the contracts registry\n` +
        `  --skip-skill            Do not install the portable SKILL.md\n` +
        `  --force                 Overwrite existing installed SKILL.md (never overwrites existing contract cards)\n` +
        `  --json                  Emit structured JSON summary\n`
    );
    return;
  }

  const targetHome = opts.home;
  const contractsDir = opts.contractsDir || path.join(targetHome, ".orca", "contracts");
  const skillDest = path.join(targetHome, ".agents", "skills", "contract-advisor", "SKILL.md");

  const plan = {
    dryRun: opts.dryRun,
    home: targetHome,
    contractsDir,
    skillDest,
    registry: {
      skipped: opts.skipRegistry,
      create: [],
      preserve: [],
      commit: null,
    },
    skill: {
      skipped: opts.skipSkill,
      action: "skip",
      path: skillDest,
    },
  };

  if (!opts.skipRegistry) {
    const kitFiles = [];
    collectFiles(KIT_DIR, KIT_DIR, kitFiles);
    kitFiles.sort();
    for (const rel of kitFiles) {
      const dest = path.join(contractsDir, rel);
      const norm = rel.replace(/\\/g, "/");
      if (fs.existsSync(dest)) {
        plan.registry.preserve.push(norm);
      } else {
        plan.registry.create.push(norm);
      }
    }

    if (!opts.dryRun) {
      const { runInit } = await import("../dist/commands/init.js");
      const res = runInit({ dir: contractsDir, kitDir: KIT_DIR });
      plan.registry.create = res.created;
      plan.registry.preserve = res.skipped;
      plan.registry.commit = res.commit;
    }
  }

  if (!opts.skipSkill) {
    const skillExists = fs.existsSync(skillDest);
    if (!skillExists) {
      plan.skill.action = "create";
    } else if (opts.force) {
      plan.skill.action = "overwrite";
    } else {
      plan.skill.action = "preserve";
    }

    if (!opts.dryRun && (plan.skill.action === "create" || plan.skill.action === "overwrite")) {
      fs.mkdirSync(path.dirname(skillDest), { recursive: true });
      fs.copyFileSync(SKILL_SRC, skillDest);
    }
  }

  if (opts.json) {
    process.stdout.write(`${JSON.stringify({ ok: true, data: plan }, null, 2)}\n`);
  } else {
    process.stdout.write(`${opts.dryRun ? "[DRY-RUN] " : ""}contract-advisor local installer\n`);
    process.stdout.write(`  Target HOME:      ${plan.home}\n`);
    process.stdout.write(`  Contracts Dir:    ${plan.contractsDir}\n`);
    if (!opts.skipRegistry) {
      process.stdout.write(
        `  Registry Seed:    create=${plan.registry.create.length}, preserve=${plan.registry.preserve.length}${plan.registry.commit ? `, commit=${plan.registry.commit}` : ""}\n`
      );
    }
    if (!opts.skipSkill) {
      process.stdout.write(`  Portable Skill:   ${plan.skill.action} -> ${plan.skill.path}\n`);
    }
  }
}

main().catch((err) => {
  process.stderr.write(`Installer error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
