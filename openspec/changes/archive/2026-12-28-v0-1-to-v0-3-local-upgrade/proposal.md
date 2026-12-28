# Proposal: Contract-Advisor Local Upgrade (V0.1–V0.3)

## Summary
Build `contract-advisor` as a standalone, local-first, zero-API-key engineering contract governance toolkit across three continuous phases:
- **V0.1 Core Deterministic CLI**: `init`, `lint`, `list`, `show`, `route` with `--json` output and structured self-healing error envelopes.
- **V0.2 Controlled Governance CLI & Thin Stdio MCP**: `check-draft`, `apply`, `archive`, `rollback`, plus a thin read-only/precheck stdio MCP server (`contract_index`, `contract_get`, `contract_lint`, `contract_route`, `contract_check_draft`).
- **V0.3 Cross-Host Packaging & Release Documentation**: sanitized public seed `kit/`, portable `skills/contract-advisor/SKILL.md`, `bot/SOUL.md`, cross-host plugin manifests (`orca-plugin.json`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `.mcp.json`), `scripts/install-local.mjs`, and release documentation (`README.md`, `CHANGELOG.md`, `LICENSE`).

## Motivation
The existing `~/.orca/contracts/` registry is maintained manually via pure Markdown and a Bot prompt. Deterministic validation (index consistency, guardrail budgets, cross-card provenance links, secret/path leakage), 4-axis routing, controlled Git-snapshotted writes, and cross-host MCP/Skill distribution eliminate drift and make the registry portable without introducing LLM API keys or heavy UI bloat.

## Out of Scope
- Frontend GUI or desktop panels.
- Remote GitHub push or automated remote repository creation.
- Modifying any live user `~/.orca/contracts/`, `~/.orca/bots/`, or `~/.gemini/` directories.
- Embedded LLM calls or external network dependencies during runtime or tests.
