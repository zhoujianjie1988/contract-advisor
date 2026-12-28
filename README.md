# Contract-Advisor（契约参谋）

> Local-first, zero-API-key engineering contract governance toolkit: deterministic CLI, thin 5-tool stdio MCP server, portable cross-host Skill, and Orca Bot template.

## Positioning & Division of Labor with `H2A-Playbook`

| System | Storage Root | Owns What |
| :--- | :--- | :--- |
| **`contract-advisor`（契约参谋）** | `~/.orca/contracts/` | **Engineering contracts & structural boundaries**: which spec/protocol/safety contracts apply (`OpenSpec`, `md-asset-spec`, custom contracts), 4-axis routing, `<= 5` hard guardrails, cross-card glue boundaries, and deterministic linting. |
| **`H2A-Playbook`（经验总结）** | `~/.orca/experience/` | **Human↔Agent & Agent↔Agent collaboration lessons**: communication patterns, review checklists, and workflow retrospectives. |

Both directories are independent, plain human-readable Markdown backed by local Git snapshots, and never touch Obsidian Vaults.

## Core Design Principles

1. **Deterministic Core + Zero API Key**: Node >= 22, pure TypeScript, zero runtime npm dependencies, zero embedded LLM API keys, zero external LLM calls. All reasoning stays in your host Agent or Bot.
2. **Self-Healing `--json` Contract**: Every CLI command supports `--json`. Operational errors emit `{ "ok": false, "error": { "code", "message", "recovery": "agent" | "user", "fix" } }`.
3. **Immutable History & Safe Rollback**:
   - `init` is idempotent and never overwrites existing contract or glue cards.
   - `apply` preserves existing `created_at`, refreshes `updated_at` and `version`, syncs `INDEX.md`, and creates a local Git commit snapshot.
   - `archive` soft-archives cards into `_archived/` with `status: "archived"` (never hard-deletes).
   - `rollback` verifies a clean working tree and safely runs `git revert --no-edit HEAD`.
4. **Advisor, Not Micromanager**: Hard guardrails are capped at `<= 5` per contract card and tagged for provenance (`[CTR-001@2.4.2#H1]`); advisory defaults follow **Comply or Explain**.

## Quickstart

```bash
npm install
npm run build
npm test

# Initialize an isolated registry
node bin/contract-advisor.mjs init --dir /tmp/my-contracts --json

# Run all 7 deterministic lint checks
node bin/contract-advisor.mjs lint --dir /tmp/my-contracts --public-check --json

# Route a hybrid software + experimentation task
node bin/contract-advisor.mjs route \
  --dir /tmp/my-contracts \
  --query "develop an AI plugin with multi-branch research experiments and sanitization" \
  --json
```

## CLI Reference

### V0.1 Core Deterministic CLI
- `contract-advisor init [--dir <path>] [--json]` — Idempotently seed a registry from `kit/` and create an initial Git commit.
- `contract-advisor lint [--dir <path>] [--public-check] [--json]` — Run 7 read-only checks:
  1. `INDEX.md` vs `contracts/*.md` & `glue/*.md` consistency
  2. Frontmatter completeness (`id`, `slug`/`pair`, `version`, `status`, `created_at`, `updated_at`)
  3. Hard guardrail count `<= 5` per contract card
  4. Cross-card provenance tag integrity (`[CTR-002@1.0.0#D1]`, glue `pair` references)
  5. `source` validation (local paths must exist; flagged under `--public-check`)
  6. `_inbox/` pending draft detection
  7. Deterministic secret token & local-path leakage scanner
- `contract-advisor list [--dir <path>] [--axis <a,b>] [--json]` — List active contracts and glue cards.
- `contract-advisor show <id-or-slug> [--dir <path>] [--json]` — Inspect card metadata, guardrails, and body.
- `contract-advisor route [--query <text>] [--axis <a,b>] [--dir <path>] [--json]` — 4-axis routing (`code-evolution`, `exploration-provenance`, `agent-plugin`, `safety-guardrails`), matching `glue/` cards, `> 3` overload warning, and compact context bundle.

### V0.2 Controlled Governance CLI
- `contract-advisor check-draft <file> [--dir <path>] [--json]` — Read-only precheck for incoming drafts.
- `contract-advisor apply <file> [--dir <path>] [--message <msg>] [--dry-run] [--json]` — Controlled upsert preserving `created_at`, syncing `INDEX.md`, and committing a Git snapshot.
- `contract-advisor archive <id> [--dir <path>] [--reason <text>] [--dry-run] [--json]` — Soft-archive card to `_archived/` and commit.
- `contract-advisor rollback [--dir <path>] [--json]` — Safe `git revert --no-edit HEAD` with dirty-tree guard.

## Thin Stdio MCP Server

Entrypoint: `node mcp/server.mjs` (zero API key; defaults to `CONTRACT_ADVISOR_DIR` or `~/.orca/contracts`).

| Tool | Mode | Purpose |
| :--- | :--- | :--- |
| `contract_index` | Read-only | List active contracts & glue cards (optional axis filter) |
| `contract_get` | Read-only | Inspect a card by ID or slug with extracted guardrails |
| `contract_lint` | Read-only | Run all 7 deterministic registry checks |
| `contract_route` | Read-only | 4-axis routing, glue hints, overload warning & compact bundle |
| `contract_check_draft` | Read-only | Precheck an incoming Markdown contract/glue draft |

## Cross-Host Packaging & Local Installer

- **Orca**: `orca-plugin.json` + `bot/SOUL.md`
- **Claude Code**: `.claude-plugin/plugin.json`
- **Codex**: `.codex-plugin/plugin.json` + `.mcp.json`
- **Portable Skill**: `skills/contract-advisor/SKILL.md`
- **Local Installer (preview first)**:
  ```bash
  node scripts/install-local.mjs --dry-run
  # Or test against an isolated HOME:
  node scripts/install-local.mjs --home /tmp/test-home --dry-run
  ```

## License

MIT — see [LICENSE](./LICENSE).
