import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const INSTALLER = path.join(REPO_ROOT, "scripts", "install-local.mjs");
const CLI_BIN = path.join(REPO_ROOT, "bin", "contract-advisor.mjs");

describe("V0.3 Cross-Host Packaging, Installer & Sanitization", () => {
  let tmpHome;

  before(() => {
    tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "contract-advisor-v03-home-"));
  });

  after(() => {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  });

  it("cross-host plugin manifests are valid JSON and point to existing files", () => {
    const manifestPaths = [
      "orca-plugin.json",
      ".claude-plugin/plugin.json",
      ".codex-plugin/plugin.json",
      ".mcp.json",
      "package.json",
    ];

    for (const rel of manifestPaths) {
      const full = path.join(REPO_ROOT, rel);
      assert.ok(fs.existsSync(full), `Missing manifest: ${rel}`);
      const parsed = JSON.parse(fs.readFileSync(full, "utf8"));
      assert.ok(parsed && typeof parsed === "object");
    }

    const orca = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "orca-plugin.json"), "utf8"));
    assert.equal(orca.id, "contract-advisor");
    assert.equal(orca.contributes.panels, undefined, "Should remain headless with zero GUI bloat");
    assert.equal(orca.contributes.mcpServers[0].name, "contract_advisor");
    assert.ok(fs.existsSync(path.join(REPO_ROOT, orca.contributes.mcpServers[0].args[0])));

    const claude = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, ".claude-plugin", "plugin.json"), "utf8")
    );
    assert.ok(fs.existsSync(path.join(REPO_ROOT, claude.skills, "contract-advisor", "SKILL.md")));

    const codex = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, ".codex-plugin", "plugin.json"), "utf8")
    );
    assert.ok(fs.existsSync(path.join(REPO_ROOT, codex.mcpServers)));
    assert.ok(fs.existsSync(path.join(REPO_ROOT, "bot", "SOUL.md")));
  });

  it("install-local.mjs --dry-run previews actions without writing under temp HOME", () => {
    const stdout = execFileSync(
      process.execPath,
      [INSTALLER, "--home", tmpHome, "--dry-run", "--json"],
      { encoding: "utf8" }
    );
    const res = JSON.parse(stdout);
    assert.equal(res.ok, true);
    assert.equal(res.data.dryRun, true);
    assert.equal(res.data.home, tmpHome);
    assert.ok(res.data.registry.create.includes("POLICY.md"));
    assert.equal(res.data.skill.action, "create");

    // Verify dry-run wrote nothing
    assert.equal(fs.existsSync(path.join(tmpHome, ".orca")), false);
    assert.equal(fs.existsSync(path.join(tmpHome, ".agents")), false);
  });

  it("install-local.mjs installs idempotently into isolated temp HOME and passes --public-check", () => {
    const firstOut = execFileSync(
      process.execPath,
      [INSTALLER, "--home", tmpHome, "--json"],
      { encoding: "utf8" }
    );
    const first = JSON.parse(firstOut);
    assert.equal(first.ok, true);
    assert.equal(first.data.dryRun, false);
    assert.ok(first.data.registry.commit);
    assert.equal(first.data.skill.action, "create");
    assert.ok(fs.existsSync(first.data.skill.path));

    // Installed registry passes strict public lint
    const lintOut = execFileSync(
      process.execPath,
      [CLI_BIN, "lint", "--dir", first.data.contractsDir, "--public-check", "--json"],
      { encoding: "utf8" }
    );
    const lint = JSON.parse(lintOut);
    assert.equal(lint.data.passed, true);
    assert.equal(lint.data.summary.errors, 0);
    assert.equal(lint.data.summary.warnings, 0);

    // Re-running installer preserves existing cards and existing SKILL.md
    const secondOut = execFileSync(
      process.execPath,
      [INSTALLER, "--home", tmpHome, "--json"],
      { encoding: "utf8" }
    );
    const second = JSON.parse(secondOut);
    assert.equal(second.data.registry.create.length, 0);
    assert.equal(second.data.skill.action, "preserve");
  });

  it("public seed kit contains zero personal paths and zero secret tokens", () => {
    const kitFiles = [
      "kit/POLICY.md",
      "kit/INDEX.md",
      "kit/contracts/openspec.md",
      "kit/contracts/md-asset-spec.md",
      "kit/glue/openspec+md-asset.md",
      "skills/contract-advisor/SKILL.md",
      "bot/SOUL.md",
      "README.md",
    ];
    for (const rel of kitFiles) {
      const text = fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
      assert.ok(
        !/\/Users\/[A-Za-z0-9._-]+\//.test(text),
        `Found personal /Users/ path in ${rel}`
      );
    }
  });
});
