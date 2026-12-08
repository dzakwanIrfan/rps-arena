# 10. How Our AI Tools Connect

This week I went through the AI tools we run. This page is my sketch of how they connect, plus the PR where I added one eval and one Claude Code skill to the AGS Assistant: [ags-assistant #316](https://bitbucket.org/accelbyte/ags-assistant/pull-requests/316).

![How our AI tools connect](m10-prove/ai-tools-map.png)

*Teal numbers mark what my PR adds, and a lock marks read-only access. Counts are from ags-assistant `4fb4b084`.*

## How each connection works

| Connection | What goes over it | How I know |
| --- | --- | --- |
| Customer → Support Coordinator | A customer types `/ask` in Slack or Discord. Support Coordinator answers from Kapa (public docs) or opens a ticket in the Jira Support Inbox. | Support Coordinator specs on Confluence. I don't have its code. |
| Support Coordinator → AGS Assistant | A solutions architect clicks "Ask AI Assistant" on the ticket. Support Coordinator calls `POST /api/projects/:id/prompt`. Customers can't trigger this. | Same specs. |
| Studio engineer → Support Coordinator → AGS Assistant (dashed) | Teammate on Assistant. Each studio has its own Slack app. A binding ties the app, the channel, the studio and one Assistant project. Messages carry an HMAC-signed envelope, and the Assistant builds the studio scope from the binding, never from the message text. Built and tested, not deployed. | Teammate on Assistant specs 00 to 09. |
| Inside AGS Assistant | Input guardrail, then the main processor (Claude Agent SDK `query()`), then the output guardrail. One request makes two sessions: a parent for the guardrails and a child for the main run. Each project is one YAML file in `projectconfig/`. | ags-assistant code, and my local run, where the answer came from session 2 under session 1. |
| AGS Assistant → internal MCP servers | Each project picks the servers it gets. `run_ags_api` only sends GET and HEAD, so an agent reading customer tickets can't change customer data. | `src/processor/internalmcp.ts`, `src/internaltools/agsmcp.ts` |
| AGS Assistant → repo worktrees | The agent reads AGS code and docs with Read, Grep and Glob from git worktrees. There is no vector database. A read path policy checks real paths, so a symlinked repo is refused. | `src/security/readpaths.ts`. That's why my local setup uses a git worktree of the docs repo. |
| AGS Assistant and Code Reviewer Agent → Claude on Bedrock | Both call Claude through `us.` inference profiles. The reviewer gets its AWS role through IRSA. My local Assistant used an AWS profile. | `bedrock-assume-role.sh` in code-reviewer-agent, and my local run. |
| Pull request → Code Reviewer Agent | It's not a service. A Jenkins job installs the `ab-eng` plugin, runs `claude -p` with the code-reviewer agent, and posts the review as PR comments. | `pr-review.sh` and `Jenkinsfile` in code-reviewer-agent. |
| Engineer → AI Plugins → MCP servers | One content tree is compiled into plugins for Claude Code, Codex, Cursor, Kiro and opencode, plus a generic format. The Claude Code plugin adds the AGS API MCP and the Teammate memory and wiki servers. The Codex one also bundles the Extend SDK MCP. | The plugin files installed on my machine (version 0.11.0). |

## My PR: one eval, one skill

[ags-assistant #316](https://bitbucket.org/accelbyte/ags-assistant/pull-requests/316) is open for review. It adds four files and changes nothing under `src/`.

**Eval DOCS-01** asks `ags-docs-search` for the recommended maximum size of one Cloud Save record and what to use for more. It passes only if the answer says 1 MB, names Binary Cloud Save, cites `cloud-save/index.mdx`, gives the docs portal URL, and the tool calls follow the project's own steps. I took the expected value from the docs file itself (line 41), not from an earlier answer.

| Run | Result | Time | Cost | Tool calls denied |
| --- | --- | --- | --- | --- |
| First run | passed | 182 s | $0.45 | 21 of 36 |
| Break run, expected value changed to 2 MB | failed on `exact_value` only | 63 s | $0.12 | 3 of 12 |
| Re-run after the revert | passed | 93 s | $0.38 | 8 of 19 |

The break run matters most to me. An eval I've never seen fail could be checking nothing.

**Skill `add-promptfoo-eval`** writes down how evals are done in this repo: where expected values come from, which provider to use, the config conventions, how to check tool calls (the first call is always `ToolSearch`), how to use an LLM grader on Bedrock, and the break run. The promptfoo README in the repo still describes an older layout, so this was the gap I hit myself. I tested it in fresh Claude Code sessions. It loaded for "Plan a promptfoo eval case for the ags-private-docs-search project…" and stayed out for a question about a Jest test.

## What the eval showed me

Most of the run time went to refused tool calls. `get_doc_repo_path` returns the root of the docs repo, and that root holds `.mcp.json` and a few env example files. The read path policy refuses a search in any folder that contains files like those, so every Grep or Glob at the root is denied until the agent narrows down to `docs/`. That's why one run took 3 minutes and another took 1.

I didn't fix it in this PR, because the fix changes how a production project behaves. The PR description suggests two options: point the search at the `docs/` folder, or have `get_doc_repo_path` return it. The eval now reports the denial count on every run, so the effect of a fix will show up.

## What I didn't verify

- Support Coordinator, Teammate and the plugin source repo are from their Confluence specs. I haven't read their code.
- Whether production `ags-docs-search` hits the same denials. The config and the docs repo are the same, but I only ran it locally.

## Sources

- [ags-assistant #316](https://bitbucket.org/accelbyte/ags-assistant/pull-requests/316), my PR
- ags-assistant at `4fb4b084`: `projectconfig/`, `src/processor/internalmcp.ts`, `src/internaltools/agsmcp.ts`, `src/security/readpaths.ts`, `tests/promptfoo/`
- code-reviewer-agent: `pr-review.sh`, `bedrock-assume-role.sh`, `Jenkinsfile`
- Confluence specs: Support Coordinator, Teammate on Assistant 00 to 09, AI Plugins
- My local run of ags-assistant with `ags-docs-search` on 2026-12-08
