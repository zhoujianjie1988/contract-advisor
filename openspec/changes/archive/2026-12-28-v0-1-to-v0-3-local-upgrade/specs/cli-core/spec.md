# Capability Spec: Core Deterministic CLI (`cli-core`)

## ADDED Requirements

### Requirement: Structured JSON & Self-Healing Error Envelope
All CLI commands SHALL support a `--json` flag. Successful invocations under `--json` MUST emit a JSON object with `{ "ok": true, "data": ... }` to stdout. Any operational or usage error under `--json` MUST exit non-zero and emit `{ "ok": false, "error": { "code", "message", "recovery", "fix" } }` where `recovery` is either `"agent"` or `"user"` and `fix` is a concrete actionable remediation.

#### Scenario: Unknown or malformed command arguments under --json
- **WHEN** a caller invokes the CLI with an unknown subcommand or missing required argument alongside `--json`
- **THEN** the process exits non-zero and prints valid JSON with `ok: false`, a non-empty `error.code`, `error.recovery` in `["agent", "user"]`, and an actionable `error.fix`.

### Requirement: Idempotent Registry Initialization (`init`)
`contract-advisor init [--dir <path>] [--json]` SHALL initialize a contract registry directory from the bundled sanitized seed kit, ensure `_inbox/` and `_archived/` directories exist, initialize a local Git repository if not already initialized, and create an initial Git commit when changes exist. Running `init` on an already-initialized registry MUST be idempotent and MUST NOT overwrite existing contract cards, glue cards, `POLICY.md`, or `INDEX.md`.

#### Scenario: Fresh initialization in an empty directory
- **WHEN** `init --dir <tempDir> --json` runs on an empty directory
- **THEN** `POLICY.md`, `INDEX.md`, seed `contracts/*.md`, seed `glue/*.md`, `_inbox/`, and `_archived/` are created, a local `.git` repository exists with an initial commit, and the command reports created files.

#### Scenario: Re-running init preserves modified existing cards
- **WHEN** an existing card in `<tempDir>/contracts/` is edited and `init --dir <tempDir> --json` is invoked again
- **THEN** the modified card content remains untouched and is listed as skipped rather than overwritten.

### Requirement: Deterministic Registry Linter (`lint`)
`contract-advisor lint [--dir <path>] [--public-check] [--json]` SHALL deterministically run seven checks over a registry without mutating any files:
1. Consistency between `INDEX.md` and active `contracts/*.md` and `glue/*.md` files (missing, orphan, or stale version/status entries).
2. Required frontmatter completeness (`id`, `slug` for contracts or `pair` for glue, `version`, `status`, `created_at`, `updated_at`).
3. Hard guardrail count `<= 5` per contract card.
4. Cross-card provenance tag integrity (every `[CTR-NNN@ver#TAG]` or `[GLUE-NNN@ver#TAG]` reference resolves to an existing active card and defined clause tag, and `pair` references resolve to active contracts).
5. `source` field validation (local filesystem paths MUST exist on disk; under `--public-check`, any local filesystem path MUST be flagged).
6. Detection of pending draft files in `_inbox/`.
7. Deterministic secret token and local-path leakage scanning across registry files.

#### Scenario: Public seed kit passes strict public lint
- **WHEN** `lint --dir <initializedKitDir> --public-check --json` runs on a freshly initialized registry
- **THEN** `data.passed` is `true`, `data.summary.errors` is `0`, and no secret or local-path leakage findings are reported.

#### Scenario: Broken provenance, excess guardrails, stale index, inbox draft, and secret leakage are detected
- **WHEN** a registry contains an unlisted card, missing frontmatter field, a contract card with more than 5 hard guardrails, a broken `[CTR-999@1.0.0#X1]` tag, a non-existent local `source`, a file in `_inbox/`, and a synthetic secret token
- **THEN** `lint --json` exits non-zero and reports distinct structured findings covering all seven checks without modifying the registry.

### Requirement: Listing & Inspecting Cards (`list` and `show`)
`contract-advisor list [--dir <path>] [--axis <axis>] [--json]` SHALL list active contract cards and glue cards, optionally filtered by one or more axes.
`contract-advisor show <id-or-slug> [--dir <path>] [--json]` SHALL look up a contract or glue card by ID (case-insensitive) or slug and return its parsed frontmatter metadata, extracted hard guardrails, provenance tags, and Markdown body.

#### Scenario: Filter by axis and inspect a contract card
- **WHEN** `list --axis exploration-provenance --json` runs followed by `show openspec --json`
- **THEN** `list` returns matching contracts and related glue cards, and `show` returns `CTR-001` metadata, extracted guardrails (`H1`–`H4`), and full content.

#### Scenario: Inspecting a non-existent card
- **WHEN** `show CTR-404 --json` runs
- **THEN** the process exits non-zero with `ok: false`, `error.code: "CARD_NOT_FOUND"`, `error.recovery: "agent"`, and a suggested `list` command in `error.fix`.

### Requirement: Four-Axis Routing & Overload Circuit Breaker (`route`)
`contract-advisor route [--query <text>] [--axis <a,b>] [--dir <path>] [--json]` SHALL classify the request across the four orthogonal axes (`code-evolution`, `exploration-provenance`, `agent-plugin`, `safety-guardrails`), select matched contracts (designating a primary skeleton and overlays), attach matching `glue/` cards whose `pair` is satisfied, emit a compact context bundle with provenance-tagged guardrails, and raise an explicit overload warning whenever more than 3 contracts match.

#### Scenario: Mixed software and exploration query matches contracts and glue card
- **WHEN** `route --query "develop an AI plugin with multi-branch research experiments and sanitization" --json` runs
- **THEN** `CTR-001` and `CTR-002` are matched, `GLUE-001` is attached, a primary skeleton and overlay assignment are returned, and a compact context bundle is included.

#### Scenario: More than 3 matched contracts triggers overload warning
- **WHEN** a registry has 4 active contracts matching the query or requested axes
- **THEN** `route --json` sets `data.overloadWarning` with a non-empty recommendation to split the task into phases.
