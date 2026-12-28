# Capability Spec: Cross-Host Packaging & Sanitized Distribution (`packaging-distribution`)

## ADDED Requirements

### Requirement: Sanitized Public Seed Kit
The repository `kit/` directory SHALL contain sanitized seed assets (`POLICY.md`, `INDEX.md`, `contracts/openspec.md`, `contracts/md-asset-spec.md`, `glue/openspec+md-asset.md`, `_inbox/.gitkeep`, `_archived/.gitkeep`) with zero personal local paths, zero secrets, public repository URLs for `source`, and <= 5 hard guardrail clauses per contract card so that `lint --public-check` passes with zero errors and zero warnings.

#### Scenario: Seed kit passes public lint cleanly
- **WHEN** `init` seeds a temporary directory from `kit/` and `lint --public-check --json` runs
- **THEN** `passed` is `true` with `0` errors and `0` warnings.

### Requirement: Portable Skill, Bot Template, and Cross-Host Plugin Manifests
The repository SHALL provide a portable `skills/contract-advisor/SKILL.md`, a portable `bot/SOUL.md`, and valid cross-host plugin manifests (`orca-plugin.json`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `.mcp.json`) wired to the built MCP server entrypoint without GUI panels or personal paths.

#### Scenario: Manifests parse as valid JSON and reference existing entrypoints
- **WHEN** all JSON plugin manifests are parsed and their referenced paths are checked
- **THEN** every manifest is valid JSON and all referenced skill directories and MCP server entrypoints exist in the repository.

### Requirement: Safe Local Installer Script (`scripts/install-local.mjs`)
`scripts/install-local.mjs` SHALL support `--dry-run` and `--home <path>` options to preview or install the registry seed kit and portable Skill under a target home directory without overwriting existing contract cards and without touching the real user home directory when `--home` is supplied.

#### Scenario: Dry-run installer against an isolated temporary HOME
- **WHEN** `node scripts/install-local.mjs --home <tempHome> --dry-run` runs
- **THEN** it exits 0, reports the exact planned operations under `<tempHome>`, and leaves both `<tempHome>` and the real user home unmodified.
