# Changelog

All notable changes to `contract-advisor` are documented in this file.

## [0.3.0] - 2026-12-28
### Added
- Sanitized public seed `kit/` (`POLICY.md`, `INDEX.md`, `contracts/openspec.md`, `contracts/md-asset-spec.md`, `glue/openspec+md-asset.md`, `_inbox/.gitkeep`, `_archived/.gitkeep`) passing `lint --public-check` with zero errors and zero warnings.
- Portable cross-host Skill (`skills/contract-advisor/SKILL.md`) and Orca Bot governance template (`bot/SOUL.md`).
- Cross-host plugin manifests (`orca-plugin.json`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `.mcp.json`).
- Safe local installer script (`scripts/install-local.mjs`) with `--dry-run` and `--home <path>` isolation.
- Release documentation (`README.md`, `CHANGELOG.md`, `LICENSE`).

## [0.2.0] - 2026-12-28
### Added
- Controlled governance CLI commands: `check-draft`, `apply` (preserving `created_at`, syncing `INDEX.md`, and creating local Git commits, with `--dry-run`), `archive` (soft-archive to `_archived/` with `status: "archived"`), and `rollback` (safe `git revert --no-edit HEAD` with dirty-tree and commit-depth guards).
- Zero-dependency, zero-API-key stdio MCP server (`src/mcp/server.ts`, `mcp/server.mjs`) exposing `contract_index`, `contract_get`, `contract_lint`, `contract_route`, and `contract_check_draft`.

## [0.1.0] - 2026-12-28
### Added
- OpenSpec specification skeleton (`openspec/config.yaml`, `openspec/specs/`, `openspec/changes/`).
- Core deterministic CLI commands (`init`, `lint`, `list`, `show`, `route`) with `--json` output and self-healing error envelopes (`{ ok: false, error: { code, message, recovery, fix } }`).
- All 7 deterministic `lint` checks including `<= 5` hard guardrail enforcement, cross-card provenance resolution, `--public-check` enforcement, and secret/local-path leakage scanning.
