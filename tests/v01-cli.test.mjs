import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_BIN = path.resolve(__dirname, "..", "bin", "contract-advisor.mjs");

function runCliRaw(args) {
  try {
    const stdout = execFileSync(process.execPath, [CLI_BIN, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { status: 0, stdout, stderr: "" };
  } catch (err) {
    return {
      status: err.status ?? 1,
      stdout: String(err.stdout ?? ""),
      stderr: String(err.stderr ?? ""),
    };
  }
}

function runCliJson(args) {
  const res = runCliRaw([...args, "--json"]);
  assert.ok(res.stdout.trim().length > 0, `Expected JSON stdout for args: ${args.join(" ")}`);
  const parsed = JSON.parse(res.stdout);
  return { status: res.status, json: parsed };
}

describe("V0.1 Core Deterministic CLI", () => {
  let tmpRoot;

  before(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "contract-advisor-v01-"));
  });

  after(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("init initializes a fresh registry with Git commit and is idempotent on re-run", () => {
    const regDir = path.join(tmpRoot, "reg-init");
    const first = runCliJson(["init", "--dir", regDir]);
    assert.equal(first.status, 0);
    assert.equal(first.json.ok, true);
    assert.equal(first.json.data.gitInitialized, true);
    assert.ok(first.json.data.commit, "Expected initial git commit hash");
    assert.ok(first.json.data.created.includes("POLICY.md"));
    assert.ok(first.json.data.created.includes("INDEX.md"));
    assert.ok(first.json.data.created.includes("contracts/openspec.md"));
    assert.ok(first.json.data.created.includes("contracts/md-asset-spec.md"));
    assert.ok(first.json.data.created.includes("glue/openspec+md-asset.md"));

    // Modify an existing contract card and re-run init to verify idempotency
    const openspecPath = path.join(regDir, "contracts", "openspec.md");
    const marker = "\n<!-- custom local note -->\n";
    fs.appendFileSync(openspecPath, marker, "utf8");

    const second = runCliJson(["init", "--dir", regDir]);
    assert.equal(second.status, 0);
    assert.equal(second.json.ok, true);
    assert.equal(second.json.data.gitInitialized, false);
    assert.equal(second.json.data.created.length, 0);
    assert.ok(second.json.data.skipped.includes("contracts/openspec.md"));
    assert.ok(fs.readFileSync(openspecPath, "utf8").endsWith(marker));
  });

  it("lint passes cleanly with --public-check on a freshly initialized seed registry", () => {
    const regDir = path.join(tmpRoot, "reg-lint-clean");
    runCliJson(["init", "--dir", regDir]);

    const res = runCliJson(["lint", "--dir", regDir, "--public-check"]);
    assert.equal(res.status, 0);
    assert.equal(res.json.ok, true);
    assert.equal(res.json.data.passed, true);
    assert.equal(res.json.data.summary.errors, 0);
    assert.equal(res.json.data.summary.warnings, 0);
    assert.equal(res.json.data.summary.contracts, 2);
    assert.equal(res.json.data.summary.glue, 1);
  });

  it("lint detects all 7 deterministic check categories accurately", () => {
    const regDir = path.join(tmpRoot, "reg-lint-all7");
    runCliJson(["init", "--dir", regDir]);

    // 1) Orphan / missing INDEX entry + 2) incomplete frontmatter + 3) >5 guardrails
    // + 4) broken provenance tag + 5) missing local source + 7) synthetic secret & local path
    const syntheticToken = ["ghp", "A1b2C3d4E5f6G7h8I9j0K1l2M3"].join("_");
    const fakeLocalDir = "/Users/alice/nonexistent-contract-repo";
    const badCard = `---
id: CTR-003
slug: broken-sample
title: Broken Sample Contract
version: "1.0.0"
axis: ["code-evolution"]
status: "active"
source: "${fakeLocalDir}"
created_at: "2026-12-28"
---

# CTR-003: Broken Sample

## 3. 🛡️ Hard Guardrails

- **[CTR-003@1.0.0#G1]** Rule one.
- **[CTR-003@1.0.0#G2]** Rule two.
- **[CTR-003@1.0.0#G3]** Rule three.
- **[CTR-003@1.0.0#G4]** Rule four.
- **[CTR-003@1.0.0#G5]** Rule five.
- **[CTR-003@1.0.0#G6]** Rule six exceeds the limit.

Cross reference to missing card [CTR-999@1.0.0#X1] and missing clause [CTR-001@2.4.2#NOPE].
Leaked credential: ${syntheticToken}
Local path in body: /Users/alice/private/notes.md
`;
    fs.writeFileSync(path.join(regDir, "contracts", "broken-sample.md"), badCard, "utf8");

    // 6) Pending draft in _inbox/
    fs.writeFileSync(path.join(regDir, "_inbox", "20261228_draft.md"), "# Pending draft\n", "utf8");

    // Local lint
    const localLint = runCliJson(["lint", "--dir", regDir]);
    assert.equal(localLint.status, 1);
    assert.equal(localLint.json.ok, true);
    assert.equal(localLint.json.data.passed, false);

    const codes = new Set(localLint.json.data.findings.map((f) => f.code));
    assert.ok(codes.has("INDEX_MISSING_ENTRY"), "Check 1: INDEX_MISSING_ENTRY");
    assert.ok(codes.has("FRONTMATTER_INCOMPLETE"), "Check 2: missing updated_at");
    assert.ok(codes.has("GUARDRAIL_COUNT_EXCEEDED"), "Check 3: >5 guardrails");
    assert.ok(codes.has("PROVENANCE_CARD_NOT_FOUND"), "Check 4: missing card ref");
    assert.ok(codes.has("PROVENANCE_CLAUSE_NOT_FOUND"), "Check 4: missing clause ref");
    assert.ok(codes.has("SOURCE_PATH_NOT_FOUND"), "Check 5: nonexistent local source");
    assert.ok(codes.has("INBOX_PENDING_DRAFT"), "Check 6: _inbox draft detected");
    assert.ok(codes.has("SECRET_LEAKAGE"), "Check 7: secret token detected");
    assert.ok(codes.has("LOCAL_PATH_WARNING"), "Check 7: local path warning");

    // Ensure secret preview is redacted and never echoes raw synthetic token
    const secretFinding = localLint.json.data.findings.find((f) => f.code === "SECRET_LEAKAGE");
    assert.ok(!secretFinding.message.includes(syntheticToken), "Secret finding must redact token");

    // Public-check mode upgrades local source & local paths to errors
    const pubLint = runCliJson(["lint", "--dir", regDir, "--public-check"]);
    assert.equal(pubLint.status, 1);
    const pubCodes = new Set(pubLint.json.data.findings.map((f) => f.code));
    assert.ok(pubCodes.has("PUBLIC_LOCAL_SOURCE"), "Check 5 (--public-check): local source");
    assert.ok(pubCodes.has("PUBLIC_LOCAL_PATH_LEAKAGE"), "Check 7 (--public-check): local path error");
  });

  it("list and show filter by axis and inspect card guardrails", () => {
    const regDir = path.join(tmpRoot, "reg-query");
    runCliJson(["init", "--dir", regDir]);

    const allList = runCliJson(["list", "--dir", regDir]);
    assert.equal(allList.status, 0);
    assert.equal(allList.json.data.contracts.length, 2);
    assert.equal(allList.json.data.glue.length, 1);

    const filtered = runCliJson(["list", "--dir", regDir, "--axis", "exploration-provenance"]);
    assert.equal(filtered.status, 0);
    assert.equal(filtered.json.data.contracts.length, 1);
    assert.equal(filtered.json.data.contracts[0].id, "CTR-002");

    const shown = runCliJson(["show", "openspec", "--dir", regDir]);
    assert.equal(shown.status, 0);
    assert.equal(shown.json.data.card.id, "CTR-001");
    assert.equal(shown.json.data.card.guardrails.length, 4);
    assert.ok(shown.json.data.card.definedClauses.includes("H1"));
    assert.ok(shown.json.data.card.definedClauses.includes("H4"));
  });

  it("route matches axes, attaches glue cards, builds compact bundle, and warns when >3 contracts match", () => {
    const regDir = path.join(tmpRoot, "reg-route");
    runCliJson(["init", "--dir", regDir]);

    const mixed = runCliJson([
      "route",
      "--dir",
      regDir,
      "--query",
      "build an AI plugin with multi-branch scientific experiments and open-source sanitization",
    ]);
    assert.equal(mixed.status, 0);
    assert.equal(mixed.json.data.primary.id, "CTR-001");
    assert.equal(mixed.json.data.overlays.length, 1);
    assert.equal(mixed.json.data.overlays[0].id, "CTR-002");
    assert.equal(mixed.json.data.glue.length, 1);
    assert.equal(mixed.json.data.glue[0].id, "GLUE-001");
    assert.equal(mixed.json.data.overloadWarning, null);
    assert.ok(mixed.json.data.bundle.hardGuardrails.length <= 5);
    assert.ok(mixed.json.data.bundle.compactText.includes("GLUE-001"));

    // Add 2 more contracts on code-evolution/agent-plugin to trigger >3 overload circuit breaker
    for (const num of [3, 4]) {
      const card = `---
id: CTR-00${num}
slug: extra-${num}
title: Extra Contract ${num}
version: "1.0.0"
axis: ["code-evolution", "agent-plugin"]
role: "overlay"
status: "active"
created_at: "2026-12-28"
updated_at: "2026-12-28"
---

# CTR-00${num}

## 3. 🛡️ Hard Guardrails

- **[CTR-00${num}@1.0.0#E1]** Extra rule ${num}.
`;
      fs.writeFileSync(path.join(regDir, "contracts", `extra-${num}.md`), card, "utf8");
    }

    const overloaded = runCliJson([
      "route",
      "--dir",
      regDir,
      "--axis",
      "code-evolution,exploration-provenance",
    ]);
    assert.equal(overloaded.status, 0);
    assert.equal(overloaded.json.data.contracts.length, 4);
    assert.ok(overloaded.json.data.overloadWarning, "Expected overload warning when >3 contracts match");
    assert.ok(overloaded.json.data.overloadWarning.includes("4 contracts"));
  });

  it("returns structured self-healing error envelopes under --json", () => {
    const regDir = path.join(tmpRoot, "reg-errors");
    runCliJson(["init", "--dir", regDir]);

    const notFound = runCliJson(["show", "CTR-404", "--dir", regDir]);
    assert.equal(notFound.status, 1);
    assert.equal(notFound.json.ok, false);
    assert.equal(notFound.json.error.code, "CARD_NOT_FOUND");
    assert.equal(notFound.json.error.recovery, "agent");
    assert.ok(notFound.json.error.fix.includes("list"));

    const unknownCmd = runCliJson(["nonexistent-cmd"]);
    assert.equal(unknownCmd.status, 1);
    assert.equal(unknownCmd.json.ok, false);
    assert.equal(unknownCmd.json.error.code, "UNKNOWN_COMMAND");
    assert.equal(unknownCmd.json.error.recovery, "agent");
    assert.ok(unknownCmd.json.error.fix.length > 0);

    const missingReg = runCliJson(["list", "--dir", path.join(tmpRoot, "does-not-exist")]);
    assert.equal(missingReg.status, 1);
    assert.equal(missingReg.json.ok, false);
    assert.equal(missingReg.json.error.code, "REGISTRY_NOT_FOUND");
    assert.ok(missingReg.json.error.fix.includes("init"));
  });
});
