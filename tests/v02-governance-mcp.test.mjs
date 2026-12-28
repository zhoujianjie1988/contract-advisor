import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_BIN = path.resolve(__dirname, "..", "bin", "contract-advisor.mjs");
const MCP_BIN = path.resolve(__dirname, "..", "mcp", "server.mjs");

function runCliJson(args) {
  try {
    const stdout = execFileSync(process.execPath, [CLI_BIN, ...args, "--json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { status: 0, json: JSON.parse(stdout) };
  } catch (err) {
    return {
      status: err.status ?? 1,
      json: JSON.parse(String(err.stdout ?? "{}")),
    };
  }
}

function gitLogCount(dir) {
  return Number(
    execFileSync("git", ["rev-list", "--count", "HEAD"], { cwd: dir, encoding: "utf8" }).trim()
  );
}

function sendMcpSession(env, messages, framing = "ndjson") {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [MCP_BIN], {
      env: { ...process.env, ...env },
      stdio: ["pipe", "pipe", "pipe"],
    });

    const responses = [];
    let stderr = "";
    let outBuf = Buffer.alloc(0);

    const expectedResponses = messages.filter((m) => m.id !== undefined).length;

    const tryParse = () => {
      if (framing === "content-length") {
        while (outBuf.length > 0) {
          const idx = outBuf.indexOf("\r\n\r\n");
          if (idx === -1) break;
          const header = outBuf.subarray(0, idx).toString("utf8");
          const m = /Content-Length:\s*(\d+)/i.exec(header);
          if (!m) break;
          const len = Number(m[1]);
          const bodyStart = idx + 4;
          if (outBuf.length < bodyStart + len) break;
          const body = outBuf.subarray(bodyStart, bodyStart + len).toString("utf8");
          outBuf = outBuf.subarray(bodyStart + len);
          responses.push(JSON.parse(body));
        }
      } else {
        while (true) {
          const nl = outBuf.indexOf("\n");
          if (nl === -1) break;
          const line = outBuf.subarray(0, nl).toString("utf8").trim();
          outBuf = outBuf.subarray(nl + 1);
          if (line) responses.push(JSON.parse(line));
        }
      }
      if (responses.length >= expectedResponses) {
        child.stdin.end();
      }
    };

    child.stdout.on("data", (chunk) => {
      outBuf = Buffer.concat([outBuf, chunk]);
      tryParse();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", () => resolve({ responses, stderr }));

    for (const msg of messages) {
      const payload = JSON.stringify(msg);
      if (framing === "content-length") {
        child.stdin.write(`Content-Length: ${Buffer.byteLength(payload, "utf8")}\r\n\r\n${payload}`);
      } else {
        child.stdin.write(`${payload}\n`);
      }
    }
  });
}

describe("V0.2 Controlled Governance CLI & Thin Stdio MCP", () => {
  let tmpRoot;

  before(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "contract-advisor-v02-"));
  });

  after(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("check-draft validates new/update drafts and blocks secret leakage or >5 guardrails", () => {
    const regDir = path.join(tmpRoot, "reg-draft");
    runCliJson(["init", "--dir", regDir]);

    const goodDraftPath = path.join(tmpRoot, "plugin-arch.md");
    fs.writeFileSync(
      goodDraftPath,
      `---
id: CTR-003
slug: plugin-arch
title: Agent Plugin Architecture Contract
version: "1.0.0"
axis: ["agent-plugin"]
role: "overlay"
status: "active"
summary: "Standard deterministic shell + thin skill pattern for AI agent plugins."
source: "https://github.com/example/plugin-arch"
---

# CTR-003: Plugin Architecture

## 3. 🛡️ Hard Guardrails

- **[CTR-003@1.0.0#P1]** Deterministic core handles state transitions and validation.
- **[CTR-003@1.0.0#P2]** Every CLI command provides structured --json self-healing errors.
`,
      "utf8"
    );

    const okRes = runCliJson(["check-draft", goodDraftPath, "--dir", regDir]);
    assert.equal(okRes.status, 0);
    assert.equal(okRes.json.ok, true);
    assert.equal(okRes.json.data.ready, true);
    assert.equal(okRes.json.data.action, "create");
    assert.equal(okRes.json.data.targetRelPath, "contracts/plugin-arch.md");

    // Draft with synthetic secret and 6 guardrails
    const badDraftPath = path.join(tmpRoot, "bad-draft.md");
    const fakeKey = ["AK", "IA9988776655443322"].join("");
    fs.writeFileSync(
      badDraftPath,
      `---
id: CTR-004
slug: bad-draft
title: Bad Draft
version: "1.0.0"
axis: ["safety-guardrails"]
status: "active"
---

# CTR-004

## 3. 🛡️ Hard Guardrails

- **[CTR-004@1.0.0#B1]** One
- **[CTR-004@1.0.0#B2]** Two
- **[CTR-004@1.0.0#B3]** Three
- **[CTR-004@1.0.0#B4]** Four
- **[CTR-004@1.0.0#B5]** Five
- **[CTR-004@1.0.0#B6]** Six
- Key: ${fakeKey}
`,
      "utf8"
    );

    const badRes = runCliJson(["check-draft", badDraftPath, "--dir", regDir]);
    assert.equal(badRes.status, 1);
    assert.equal(badRes.json.data.ready, false);
    const codes = new Set(badRes.json.data.findings.map((f) => f.code));
    assert.ok(codes.has("GUARDRAIL_COUNT_EXCEEDED"));
    assert.ok(codes.has("SECRET_LEAKAGE"));

    // Registry must remain untouched by check-draft
    assert.equal(gitLogCount(regDir), 1);
  });

  it("apply supports --dry-run, creates/updates cards preserving created_at, syncs INDEX.md, and commits", () => {
    const regDir = path.join(tmpRoot, "reg-apply");
    runCliJson(["init", "--dir", regDir]);
    assert.equal(gitLogCount(regDir), 1);

    const newDraft = path.join(tmpRoot, "new-ctr003.md");
    fs.writeFileSync(
      newDraft,
      `---
id: CTR-003
slug: plugin-arch
title: Agent Plugin Architecture Contract
version: "1.0.0"
axis: ["agent-plugin"]
role: "overlay"
status: "active"
summary: "Standard deterministic shell + thin skill pattern for AI agent plugins."
source: "https://github.com/example/plugin-arch"
---

# CTR-003: Plugin Architecture

## 3. 🛡️ Hard Guardrails

- **[CTR-003@1.0.0#P1]** Deterministic core handles state transitions and validation.
`,
      "utf8"
    );

    // Dry-run does not mutate files or commits
    const dryRes = runCliJson(["apply", newDraft, "--dir", regDir, "--dry-run"]);
    assert.equal(dryRes.status, 0);
    assert.equal(dryRes.json.data.dryRun, true);
    assert.equal(dryRes.json.data.action, "create");
    assert.equal(fs.existsSync(path.join(regDir, "contracts", "plugin-arch.md")), false);
    assert.equal(gitLogCount(regDir), 1);

    // Real apply creates card, syncs INDEX.md, and commits
    const createRes = runCliJson([
      "apply",
      newDraft,
      "--dir",
      regDir,
      "--message",
      "feat: add CTR-003 plugin-arch",
    ]);
    assert.equal(createRes.status, 0);
    assert.equal(createRes.json.data.action, "create");
    assert.equal(createRes.json.data.indexSynced, true);
    assert.ok(createRes.json.data.commit);
    assert.equal(gitLogCount(regDir), 2);
    assert.ok(fs.readFileSync(path.join(regDir, "INDEX.md"), "utf8").includes("CTR-003"));

    // Update existing CTR-001 (created_at was 2026-12-24) with a draft that tries to overwrite created_at
    const updateDraft = path.join(tmpRoot, "update-openspec.md");
    fs.writeFileSync(
      updateDraft,
      `---
id: CTR-001
slug: openspec
title: OpenSpec — Updated
version: "2.4.2"
axis: ["code-evolution", "agent-plugin"]
role: "primary"
status: "active"
summary: "Updated summary for OpenSpec."
source: "https://github.com/Fission-AI/OpenSpec"
created_at: "2099-01-01"
updated_at: "2026-12-28"
---

# CTR-001: OpenSpec Updated

## 3. 🛡️ Hard Guardrails

- **[CTR-001@2.4.2#H1]** Planning boundary isolation.
- **[CTR-001@2.4.2#H2]** Spec writes external observable behavior only.
- **[CTR-001@2.4.2#H3]** Co-located verification tests per task group.
- **[CTR-001@2.4.2#H4]** Archive and validate closure.
`,
      "utf8"
    );

    const updateRes = runCliJson(["apply", updateDraft, "--dir", regDir]);
    assert.equal(updateRes.status, 0);
    assert.equal(updateRes.json.data.action, "update");
    assert.equal(updateRes.json.data.created_at, "2026-12-24", "created_at MUST be preserved");
    assert.equal(updateRes.json.data.updated_at, "2026-12-28");
    assert.equal(gitLogCount(regDir), 3);

    // Registry still passes strict public lint
    const lintAfter = runCliJson(["lint", "--dir", regDir, "--public-check"]);
    assert.equal(lintAfter.status, 0);
    assert.equal(lintAfter.json.data.passed, true);
  });

  it("archive soft-archives cards to _archived/ and rollback safely reverts commits with guards", () => {
    const regDir = path.join(tmpRoot, "reg-archive-rollback");
    runCliJson(["init", "--dir", regDir]);

    // Rollback on single initial commit must refuse
    const earlyRollback = runCliJson(["rollback", "--dir", regDir]);
    assert.equal(earlyRollback.status, 1);
    assert.equal(earlyRollback.json.ok, false);
    assert.equal(earlyRollback.json.error.code, "NO_REVERTIBLE_COMMIT");

    // Archive GLUE-001 (dry-run first)
    const dryArch = runCliJson(["archive", "GLUE-001", "--dir", regDir, "--reason", "retired", "--dry-run"]);
    assert.equal(dryArch.status, 0);
    assert.equal(dryArch.json.data.dryRun, true);
    assert.equal(fs.existsSync(path.join(regDir, "glue", "openspec+md-asset.md")), true);

    // Real soft-archive
    const archRes = runCliJson(["archive", "GLUE-001", "--dir", regDir, "--reason", "superseded"]);
    assert.equal(archRes.status, 0);
    assert.equal(archRes.json.data.status, "archived");
    assert.equal(archRes.json.data.toRelPath, "_archived/openspec+md-asset.md");
    assert.equal(fs.existsSync(path.join(regDir, "glue", "openspec+md-asset.md")), false);
    const archivedContent = fs.readFileSync(
      path.join(regDir, "_archived", "openspec+md-asset.md"),
      "utf8"
    );
    assert.ok(archivedContent.includes('status: "archived"'));
    assert.ok(archivedContent.includes('archived_reason: "superseded"'));
    assert.ok(fs.readFileSync(path.join(regDir, "INDEX.md"), "utf8").includes("已归档 1"));

    // Dirty working tree guard on rollback
    const dirtyFile = path.join(regDir, "untracked-edit.md");
    fs.writeFileSync(dirtyFile, "dirty", "utf8");
    const dirtyRollback = runCliJson(["rollback", "--dir", regDir]);
    assert.equal(dirtyRollback.status, 1);
    assert.equal(dirtyRollback.json.error.code, "DIRTY_WORKTREE");
    fs.unlinkSync(dirtyFile);

    // Clean rollback restores GLUE-001 via git revert --no-edit HEAD
    const rbRes = runCliJson(["rollback", "--dir", regDir]);
    assert.equal(rbRes.status, 0);
    assert.equal(rbRes.json.ok, true);
    assert.ok(rbRes.json.data.revertedCommit);
    assert.ok(rbRes.json.data.newCommit);
    assert.equal(fs.existsSync(path.join(regDir, "glue", "openspec+md-asset.md")), true);
    assert.equal(fs.existsSync(path.join(regDir, "_archived", "openspec+md-asset.md")), false);
    assert.equal(gitLogCount(regDir), 3);
  });

  it("MCP stdio server handles initialize, tools/list, and tools/call over NDJSON and Content-Length", async () => {
    const regDir = path.join(tmpRoot, "reg-mcp");
    runCliJson(["init", "--dir", regDir]);

    const draftFile = path.join(tmpRoot, "mcp-draft.md");
    fs.writeFileSync(
      draftFile,
      `---
id: CTR-005
slug: mcp-sample
title: MCP Sample Contract
version: "1.0.0"
axis: ["agent-plugin"]
status: "active"
---

# CTR-005

## 3. 🛡️ Hard Guardrails

- **[CTR-005@1.0.0#M1]** Always remain read-only during precheck.
`,
      "utf8"
    );

    const messages = [
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05" } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "contract_index", arguments: {} } },
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "contract_get", arguments: { id_or_slug: "CTR-001" } },
      },
      {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "contract_lint", arguments: { public_check: true } },
      },
      {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: { name: "contract_route", arguments: { query: "AI plugin + multi-branch research" } },
      },
      {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "contract_check_draft", arguments: { file: draftFile } },
      },
    ];

    const ndjson = await sendMcpSession({ CONTRACT_ADVISOR_DIR: regDir }, messages, "ndjson");
    assert.equal(ndjson.stderr, "");
    assert.equal(ndjson.responses.length, 7);

    // 1) initialize
    assert.equal(ndjson.responses[0].result.serverInfo.name, "contract-advisor");
    // 2) tools/list
    const toolNames = ndjson.responses[1].result.tools.map((t) => t.name);
    assert.deepEqual(toolNames, [
      "contract_index",
      "contract_get",
      "contract_lint",
      "contract_route",
      "contract_check_draft",
    ]);
    // 3) contract_index
    const idxPayload = JSON.parse(ndjson.responses[2].result.content[0].text);
    assert.equal(idxPayload.ok, true);
    assert.equal(idxPayload.data.contracts.length, 2);
    // 4) contract_get
    const getPayload = JSON.parse(ndjson.responses[3].result.content[0].text);
    assert.equal(getPayload.data.card.id, "CTR-001");
    // 5) contract_lint
    const lintPayload = JSON.parse(ndjson.responses[4].result.content[0].text);
    assert.equal(lintPayload.data.passed, true);
    // 6) contract_route
    const routePayload = JSON.parse(ndjson.responses[5].result.content[0].text);
    assert.equal(routePayload.data.glue[0].id, "GLUE-001");
    // 7) contract_check_draft
    const draftPayload = JSON.parse(ndjson.responses[6].result.content[0].text);
    assert.equal(draftPayload.data.ready, true);
    assert.equal(draftPayload.data.action, "create");

    // Also verify Content-Length framing compatibility
    const framed = await sendMcpSession(
      { CONTRACT_ADVISOR_DIR: regDir },
      [
        { jsonrpc: "2.0", id: "cl-1", method: "initialize", params: {} },
        { jsonrpc: "2.0", id: "cl-2", method: "tools/list" },
      ],
      "content-length"
    );
    assert.equal(framed.responses.length, 2);
    assert.equal(framed.responses[0].id, "cl-1");
    assert.equal(framed.responses[1].result.tools.length, 5);
  });
});
