---
name: contract-advisor
description: "Consult a local-first engineering contract registry (~/.orca/contracts/) before new project kickoff, major architecture changes, AI plugin development, or multi-spec hybrid work via read-only files, deterministic CLI, zero-key MCP tools, or the Contract Advisor Bot; submit sanitized proposal drafts for human-approved governance."
---

# Skill: Contract-Advisor（契约参谋跨宿主接入协议）

Local-first, human-readable engineering contracts live at `~/.orca/contracts/` (override with `CONTRACT_ADVISOR_DIR`), independent of Obsidian and backed by local Git snapshots.

## When to Trigger (Avoid Over-Process)

- **Use when**: starting a new repository or major feature, designing an AI plugin / MCP / CLI / Skill, or combining software evolution with multi-branch scientific/AI experimentation and safety/sanitization boundaries.
- **Skip when**: fixing a 1–2 line bug, tweaking copy, or running a throwaway script. Consult **at most once before planning**; do not interrupt active coding with repeated contract lookups.

## Workflow A: Pre-Planning Contract Lookup (3 Interoperable Paths)

Pick whichever interface is available in your host (Orca, Claude Code, Codex, or Antigravity):

1. **Zero-Key MCP Tools (Fastest, Structured)**:
   - Call `contract_route({ query, axis })` for 4-axis matching, glue boundary cards, and a compact `<= 5` hard-guardrail bundle.
   - Call `contract_index()` / `contract_get({ id_or_slug })` to inspect specific cards (`CTR-001`, `CTR-002`, `GLUE-001`).
   - Call `contract_lint({ public_check: true })` to audit registry health read-only.
2. **Deterministic CLI (`--json`)**:
   ```bash
   contract-advisor route --query "<one-line project scope>" --json
   contract-advisor show CTR-001 --json
   contract-advisor lint --json
   ```
3. **Direct Read-Only Files or Orca Bot (Fallback / Ambiguous Trade-offs)**:
   - For a single clear contract, read `~/.orca/contracts/INDEX.md` and the matched `contracts/*.md` read-only.
   - For ambiguous multi-contract trade-offs in Orca, send a 4-field consultation (`项目/任务类型`, `当前阶段`, `四轴特征`, `具体困惑`) to the `契约参谋` Bot (`orca bot chats --bot 契约参谋 --json`).

### How to Apply a Contract Pack (Advisor, Not Micromanager)
- **Hard Guardrails (`<= 5`, provenance-tagged)**: strictly obey (security, sanitization, external compatibility, immutable history).
- **Advisory Defaults (`Comply or Explain`)**: high-quality starting points. If codebase reality favors a simpler or better design, deviate freely and note your rationale in 1–2 sentences.

## Workflow B: Proposing a New Contract or Revision (When Requested)

1. Draft a sanitized Markdown card (zero secrets, zero personal local paths, `<= 5` hard guardrails).
2. Run read-only precheck first:
   - MCP: `contract_check_draft({ file })`
   - CLI: `contract-advisor check-draft <draft.md> --json`
3. Submit the prechecked draft to the `契约参谋` Bot (or ask the owner to review and run `contract-advisor apply <draft.md> --dry-run` before committing).
4. **Offline fallback**: if the governance Bot is unreachable, place the sanitized draft into `~/.orca/contracts/_inbox/<YYYYMMDD_HHMM>_<short-slug>.md`.

## Strict Boundaries

- Development sessions MUST treat `~/.orca/contracts/` as **read-only**; never directly overwrite `contracts/`, `glue/`, `INDEX.md`, or `POLICY.md` without explicit owner approval via the governance workflow.
- Never write to Obsidian Vaults, never embed API keys/tokens/passwords, and never share private paths in public repositories.
