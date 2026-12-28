# Design: Contract-Advisor Local Upgrade (V0.1–V0.3)

## Architecture Overview
`contract-advisor` follows OpenSpec's deterministic-shell + thin-skill philosophy:
- **Deterministic Core (`src/`)**: Pure TypeScript (ESM, `NodeNext` / `Node22`) compiled to `dist/` using `tsc`, with zero runtime npm dependencies and zero LLM API calls.
- **Thin Entrypoints (`bin/contract-advisor.mjs`, `mcp/server.mjs`)**: Executable Node scripts delegating directly to `dist/cli.js` and `dist/mcp/server.js`.
- **Portable Knowledge & Governance Layer (`kit/`, `skills/`, `bot/`)**: Pure Markdown seed registry, cross-host Skill, and Bot SOUL template.
- **Cross-Host Distribution (`orca-plugin.json`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `.mcp.json`, `scripts/install-local.mjs`)**: Zero-GUI manifests registering the thin stdio MCP server and Skill.

## Module Breakdown (`src/`)
- `src/types.ts`: Shared interfaces for cards, guardrails, lint findings, route results, and JSON envelopes.
- `src/errors.ts`: `AdvisorError` with structured `{ code, message, recovery, fix }` serialization.
- `src/frontmatter.ts`: Deterministic YAML-subset frontmatter parser/serializer + guardrail bullet & provenance tag extractor (`[CTR-NNN@ver#TAG1,#TAG2]`).
- `src/leakage.ts`: Deterministic scanner for secret tokens (assembled safely from non-secret pattern parts) and local filesystem paths (`/Users/...`, `/home/...`, `C:\Users\...`).
- `src/registry.ts`: Registry loader, `INDEX.md` parser/renderer, Git helper (`execFileSync("git", ...)` with argument arrays — no shell interpolation).
- `src/commands/init.ts`: Idempotent seed copy from `kit/` + `git init` + initial commit.
- `src/commands/lint.ts`: All 7 deterministic lint checks with severity classification (`error` vs `warning`) and `--public-check` enforcement.
- `src/commands/query.ts`: `list`, `show`, and 4-axis `route` (keyword + axis scoring, primary skeleton vs overlay selection, glue matching, `> 3` overload circuit breaker, compact context bundle).
- `src/commands/governance.ts`: `check-draft`, `apply` (preserving `created_at`, updating `updated_at`/`version`, regenerating `INDEX.md`, committing snapshot), `archive` (moving to `_archived/` with `status: "archived"`), and `rollback` (dirty-tree & commit-depth guard + `git revert --no-edit HEAD`).
- `src/cli.ts`: Argument parser, command dispatcher, `--json` & human-readable formatters, exit code handling.
- `src/mcp/server.ts`: Zero-dependency stdio JSON-RPC 2.0 MCP server supporting both `Content-Length` framed and newline-delimited messages, exposing `contract_index`, `contract_get`, `contract_lint`, `contract_route`, and `contract_check_draft`.

## Key Design Decisions
1. **Guardrail Extraction & Count (`<= 5`)**: Guardrail bullets in contract cards are extracted from Section `🛡️` / hard-guardrail bullet lines containing the card's own provenance tags `[CTR-NNN@ver#TAG]`. In `kit/contracts/md-asset-spec.md`, the 8 extractable clauses are grouped into 5 concise hard-guardrail bullets carrying combined clause tags (e.g. `[CTR-002@1.0.0#R8,#R10]`) so every referenced clause tag resolves while keeping count `<= 5`.
2. **INDEX.md Synchronization**: `apply` and `archive` deterministically regenerate `INDEX.md` from the live active `contracts/*.md`, `glue/*.md`, and `_archived/*.md` files while preserving the registry's human-readable Markdown table structure, axis overview, and quick command reference.
3. **Zero Shell Injection**: All Git operations use `execFileSync("git", args, { cwd })` with explicit argument arrays.
4. **Live Registry Isolation**: Default registry directory resolves via `--dir` > `CONTRACT_ADVISOR_DIR` > `~/.orca/contracts`. All automated tests always pass an isolated `os.tmpdir()` directory.
