# Tasks: Contract-Advisor Local Upgrade (V0.1–V0.3)

## Phase 1: Project Scaffold & V0.1 Core Deterministic CLI
- [x] **1.1 Scaffold TypeScript project & sanitized `kit/` seed files**
  - Create `package.json`, `tsconfig.json`, `.gitignore`, and sanitized `kit/` (`POLICY.md`, `INDEX.md`, `contracts/openspec.md`, `contracts/md-asset-spec.md`, `glue/openspec+md-asset.md`, `_inbox/.gitkeep`, `_archived/.gitkeep`).
  - Verify: `npm install` succeeds and `npm run typecheck` runs cleanly.
- [x] **1.2 Implement core parsing, error envelope, leakage scanner, and registry modules (`src/types.ts`, `src/errors.ts`, `src/frontmatter.ts`, `src/leakage.ts`, `src/registry.ts`)**
  - Verify: `npm run typecheck` passes with strict mode enabled.
- [x] **1.3 Implement V0.1 CLI commands (`init`, `lint`, `list`, `show`, `route`) and entrypoint (`bin/contract-advisor.mjs`)**
  - Verify: `npm run build` compiles cleanly to `dist/` and `node bin/contract-advisor.mjs --help` exits 0.
- [x] **1.4 Co-located V0.1 tests (`tests/v01-cli.test.mjs`)**
  - Cover `init` idempotency, all 7 `lint` checks (including `--public-check`), `list`, `show`, `route` with glue attachment and `> 3` overload warning, and `--json` self-healing error envelope.
  - Verify: `node --test tests/v01-cli.test.mjs` passes 100%.

## Phase 2: V0.2 Controlled Governance CLI & Thin Stdio MCP
- [x] **2.1 Implement governance commands (`check-draft`, `apply`, `archive`, `rollback`)**
  - Verify: `npm run typecheck && npm run build` passes cleanly.
- [x] **2.2 Implement thin stdio MCP server (`src/mcp/server.ts`, `mcp/server.mjs`)**
  - Expose `contract_index`, `contract_get`, `contract_lint`, `contract_route`, `contract_check_draft`.
  - Verify: `npm run build` compiles `dist/mcp/server.js`.
- [x] **2.3 Co-located V0.2 tests (`tests/v02-governance-mcp.test.mjs`)**
  - Cover `check-draft`, `apply` (`--dry-run`, `created_at` preservation, `INDEX.md` sync, Git commit), `archive` (soft-archive to `_archived/`), `rollback` (revert + dirty-tree guard + single-commit guard), and MCP stdio JSON-RPC protocol (`initialize`, `tools/list`, `tools/call`).
  - Verify: `node --test tests/v02-governance-mcp.test.mjs` passes 100%.

## Phase 3: V0.3 Cross-Host Packaging, Docs, Verification & Spec Archive
- [x] **3.1 Author portable Skill (`skills/contract-advisor/SKILL.md`), Bot template (`bot/SOUL.md`), cross-host plugin manifests (`orca-plugin.json`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `.mcp.json`), `scripts/install-local.mjs`, and release docs (`README.md`, `CHANGELOG.md`, `LICENSE`)**
  - Verify: All JSON manifests parse cleanly and reference valid paths.
- [x] **3.2 Co-located V0.3 tests (`tests/v03-packaging.test.mjs`)**
  - Cover manifest validity, `kit/` public lint cleanliness, `scripts/install-local.mjs --home <tmp> --dry-run` (and actual install into isolated `<tmp>`), and repo-wide zero-leakage scan.
  - Verify: `node --test tests/v03-packaging.test.mjs` passes 100%.
- [x] **3.3 Full verification, read-only live smoke test, OpenSpec sync & archive**
  - Sync delta specs into `openspec/specs/` and archive change under `openspec/changes/archive/2026-12-28-v0-1-to-v0-3-local-upgrade/`.
  - Verify: `npm run typecheck && npm run build && npm test`, read-only smoke test `node bin/contract-advisor.mjs lint --dir ~/.orca/contracts --json`, `git -C ~/.orca/contracts status --short` empty, zero personal local paths or real secret occurrences in tracked files, clean `git status`.
