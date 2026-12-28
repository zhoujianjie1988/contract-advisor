# Capability Spec: Controlled Governance CLI & Thin MCP (`governance-mcp`)

## ADDED Requirements

### Requirement: Read-Only Draft Precheck (`check-draft`)
`contract-advisor check-draft <file> [--dir <path>] [--json]` SHALL validate an incoming contract or glue draft file without modifying the registry, checking frontmatter schema, duplicate/update status against existing cards, hard guardrail count (`<= 5`), cross-card provenance validity, `source` validity, and secret/local-path leakage.

#### Scenario: Valid new or update draft passes precheck
- **WHEN** `check-draft <draftFile> --dir <registry> --json` runs on a well-formed draft with no leakage
- **THEN** the command returns `ok: true`, `data.ready: true`, `data.action` (`"create"` or `"update"`), and zero blocking errors while leaving the registry untouched.

#### Scenario: Draft with secret leakage or excessive guardrails fails precheck
- **WHEN** `check-draft <badDraft> --dir <registry> --json` runs on a draft containing a synthetic secret or more than 5 hard guardrails
- **THEN** `data.ready` is `false` and structured findings identify the blocking issues.

### Requirement: Controlled Upsert with Immutable History (`apply`)
`contract-advisor apply <file> [--dir <path>] [--message <msg>] [--dry-run] [--json]` SHALL validate the draft (refusing on blocking errors), upsert the target card under `contracts/` or `glue/`, preserve the existing card's `created_at` when updating an existing card, refresh `updated_at` and `version`, synchronize `INDEX.md`, and create a local Git commit snapshot. Under `--dry-run`, it MUST report the planned diff/action without mutating any files or Git history.

#### Scenario: Updating an existing contract preserves created_at and commits snapshot
- **WHEN** `apply <updatedCard> --dir <registry> --json` updates an existing card whose `created_at` was `"2026-12-24"`
- **THEN** the written card retains `created_at: "2026-12-24"`, updates `updated_at` and `version`, `INDEX.md` reflects the new version, and a new Git commit is recorded.

#### Scenario: Dry-run performs no writes
- **WHEN** `apply <draftFile> --dir <registry> --dry-run --json` runs
- **THEN** the response reports the planned action and target path while `git status --short` remains unchanged.

### Requirement: Soft Archival (`archive`)
`contract-advisor archive <id> [--dir <path>] [--reason <text>] [--dry-run] [--json]` SHALL move an active contract or glue card to `_archived/`, set its frontmatter `status` to `"archived"` (recording optional `archived_reason` and updating `updated_at`), remove it from active tables in `INDEX.md` while incrementing the archived count, and commit the change in local Git. It MUST NEVER hard-delete archived cards.

#### Scenario: Archiving an active card preserves it under _archived/
- **WHEN** `archive CTR-002 --dir <registry> --reason "superseded" --json` runs
- **THEN** `contracts/md-asset-spec.md` is moved to `_archived/md-asset-spec.md` with `status: "archived"`, `INDEX.md` is updated, and a Git commit is created.

### Requirement: Safe Git Rollback (`rollback`)
`contract-advisor rollback [--dir <path>] [--json]` SHALL inspect the registry Git repository, refuse with a structured error if the working tree has uncommitted modifications or if fewer than two commits exist (no revertible commit above initial commit), and otherwise run `git revert --no-edit HEAD` to safely record a revert commit.

#### Scenario: Rollback reverts the latest apply commit cleanly
- **WHEN** `apply` has committed a change and `rollback --dir <registry> --json` runs on a clean working tree
- **THEN** a revert commit is created, the previous registry state is restored, and `ok: true` is returned with the new commit hash.

#### Scenario: Rollback refuses on a dirty working tree
- **WHEN** an uncommitted file change exists in `<registry>` and `rollback --dir <registry> --json` runs
- **THEN** the process exits non-zero with `error.code: "DIRTY_WORKTREE"` and makes no Git changes.

### Requirement: Thin Zero-Key Stdio MCP Server
The built MCP stdio server SHALL speak JSON-RPC 2.0 over stdin/stdout (supporting both newline-delimited JSON and `Content-Length` framing), default the registry path to `process.env.CONTRACT_ADVISOR_DIR || ~/.orca/contracts`, require zero LLM API keys, and expose five read-only/precheck tools: `contract_index`, `contract_get`, `contract_lint`, `contract_route`, and `contract_check_draft`.

#### Scenario: MCP initialize, tools/list, and tools/call handshake
- **WHEN** a client sends `initialize`, `tools/list`, and `tools/call` for each of the five tools over stdio
- **THEN** the server returns valid JSON-RPC responses listing all five tools and returning structured JSON results without mutating the registry.
