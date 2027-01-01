---
name: opencode-go-selfhosted
description: Add an @claude workflow to a repository using zzszmyf/claude-code-action with an OpenCode Go subscription, on the tencent-us self-hosted runner, including DeepSeek web-search MCP (ds-search / claude-deepseek-tools-proxy). Use when onboarding another repository, registering a runner for it, setting OPENCODE_GO_API_KEY, enabling web search/fetch/OCR for Claude, or debugging a failing Claude Code run on self-hosted.
---

# OpenCode Go + tencent-us self-hosted runner

Use this skill when wiring the forked `zzszmyf/claude-code-action` into another
repository. Reference: `docs/opencode-go-selfhosted.md` in this repo.

## 0. Facts to check first

- Runner repo (private): https://github.com/zzszmyf/tencent-us-runner —
  fastest path:
  `scripts/onboard-repo.sh [--pr] [--with-docs-qa] <owner>/<repo> <local-repo-path>`
  (adds workflow with `scripts/*` allowlist, sets secret, registers/starts
  runner, waits online). `--with-docs-qa` also installs
  `templates/docs-qa/` (lint/render/screenshot/preview_slices scripts +
  CLAUDE.md snippet) so doc-QA repos inherit the learning-notes tooling.
  Other scripts: `scripts/setup-runner.sh` (register + start isolated tmux
  runner), `scripts/install-deepseek-tools.sh`, `scripts/status.sh`,
  `docs/state-*.md`. Use these scripts instead of retyping commands.
- Fork: https://github.com/zzszmyf/claude-code-action (public), default branch
  `main`, supports inputs `opencode_api_key`, `opencode_base_url`,
  `opencode_model`, `opencode_opus_model`, `opencode_sonnet_model`,
  `opencode_haiku_model`.
- OpenCode Go endpoint: `https://opencode.ai/inference/go/anthropic` with
  `ANTHROPIC_AUTH_TOKEN` (not `ANTHROPIC_API_KEY`). Key starts with `oc_sk_`,
  created in a **Go-subscribed workspace** at https://opencode.ai/console under
  API keys. Default model aliases (this fork): opus/sonnet/haiku all
  `deepseek-v4.1-flash`.
- `tencent-us` (`ssh tencent-us`, Ubuntu 24.04 x64) already hosts runners bound
  to `zzszmyf/isc-community`. A runner can be bound to **one** repo only, so
  each new repo needs its own runner directory + registration.

## 1. Add the workflow to the target repo

Create `.github/workflows/claude.yml` on a branch, then merge to `main`:

```yaml
name: Claude Code
on:
  issue_comment: { types: [created] }
  pull_request_review_comment: { types: [created] }
  issues: { types: [opened, assigned] }
  pull_request_review: { types: [submitted] }
jobs:
  claude:
    if: |
      (github.event_name == 'issue_comment' && contains(github.event.comment.body, '@claude')) ||
      (github.event_name == 'pull_request_review_comment' && contains(github.event.comment.body, '@claude')) ||
      (github.event_name == 'pull_request_review' && contains(github.event.review.body, '@claude')) ||
      (github.event_name == 'issues' && (contains(github.event.issue.body, '@claude') || contains(github.event.issue.title, '@claude')))
    runs-on: [self-hosted, linux, x64, tencent-us]
    permissions:
      contents: write
      pull-requests: write
      issues: write
      actions: read
    steps:
      - uses: actions/checkout@v6
        with:
          fetch-depth: 1
      - uses: zzszmyf/claude-code-action@main
        with:
          github_token: ${{ secrets.GITHUB_TOKEN }}
          opencode_api_key: ${{ secrets.OPENCODE_GO_API_KEY }}
          # Web search / fetch / OCR via DeepSeek Tools MCP on the runner,
          # plus repo scripts (lint/render/screenshot helpers).
          claude_args: |
            --allowedTools "mcp__deepseek-tools__*,Bash(python3 scripts/*),Bash(bash scripts/*),Bash(/home/ubuntu/.claude/skills/gstack/browse/dist/browse:*)"
            --mcp-config '{"mcpServers":{"deepseek-tools":{"command":"/home/ubuntu/tools/node/bin/node","args":["/home/ubuntu/tools/claude-deepseek-tools-proxy/src/mcp.mjs"]}}}'
```

Notes:

- `github_token: ${{ secrets.GITHUB_TOKEN }}` replaces the Claude GitHub App
  OIDC exchange, so `id-token: write` is not needed and no App install is
  required. `GITHUB_TOKEN` is automatic; never create a secret with that name.
  Its permissions are exactly the job's `permissions:` block.
- `opencode_api_key` is required. Without it the action falls back to the
  default Anthropic API auth and fails validation.
- Cross-repo `uses:` requires the fork to stay public.
- The action denies built-in `WebSearch`/`WebFetch` in tag mode
  (`DISALLOWED_TOOLS`), so without the `claude_args` block above Claude says
  it has no web access. The DeepSeek Tools MCP server supplies
  `deepseek_search`, `deepseek_fetch`, `deepseek_ocr`.

## 2. Set the secret in the target repo

GitHub has no account-level Actions secrets: use a repository secret (or an
organization secret if the repo is in an org). Ask the user for the `oc_sk_...`
key or have them run `gh secret set` themselves (preferred, so the key is not
in chat). Then:

```bash
gh secret set OPENCODE_GO_API_KEY -R <owner>/<repo>   # paste key at prompt
gh secret list -R <owner>/<repo>                      # verify name only
```

Optional smoke test of the key (no secret printed):

```bash
curl -sS https://opencode.ai/inference/go/anthropic/v1/messages \
  -H "Authorization: Bearer $KEY" -H "content-type: application/json" \
  -H "anthropic-version: 2023-06-01" -H "x-opencode-session: ses_test" \
  -d '{"model":"deepseek-v4.1-flash","max_tokens":8,"messages":[{"role":"user","content":"Reply OK"}]}'
```

A valid Go key returns HTTP 200 and `usage.opencode.billing_source == "go"`.
A missing `x-opencode-session` returns 400 `MissingSessionID` (Claude Code
sends its own native session header, so no extra header is needed in CI).

## 3. Register a runner on tencent-us (in tmux)

```bash
TOKEN=$(gh api -X POST repos/<owner>/<repo>/actions/runners/registration-token --jq .token)
ssh tencent-us "bash -s" <<EOF
set -e
mkdir -p ~/actions-runner-<repo> ~/runner-home-<repo>/.local/bin
cd ~/actions-runner-<repo>
[ -f config.sh ] || { cp ~/actions-runner/actions-runner-linux-x64-*.tar.gz . && tar xzf actions-runner-linux-x64-*.tar.gz; }
./config.sh --url https://github.com/<owner>/<repo> --token '$TOKEN' \
  --name tencent-us-<repo> --labels tencent-us --unattended --replace
EOF
```

### CRITICAL: isolate the runner environment

Two sources on `tencent-us` break the runner if inherited:

1. The user's `~/.claude/settings.json` (created by `opencode-console setup`)
   sets `model` (`deepseek-flash[1m]`), `env`, hooks and `apiKeyHelper`.
   Claude Code loads user settings, so the action's model/credentials are
   overridden.
2. The default tmux server's global environment holds `ANTHROPIC_*` and
   `CLAUDE_*` variables from the user's own Claude Code session
   (`tmux show-environment -g`). Starting a runner with `tmux new-session`
   inherits them (including a token).

Start the runner with a **dedicated tmux socket**, a **clean HOME**, and
**sanitized environment**:

```bash
tmux -L <repo>-runner kill-server 2>/dev/null || true
pkill -f "actions-runner-<repo>/bin/Runner.Listener" || true
tmux -L <repo>-runner new-session -d -s runner -c /home/ubuntu/actions-runner-<repo> \
  'exec env -i HOME=/home/ubuntu/runner-home-<repo> USER=ubuntu LOGNAME=ubuntu SHELL=/bin/bash PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin LANG=C.UTF-8 TERM=xterm ./run.sh'
```

Verify the listener has no polluted env:

```bash
cat /proc/$(pgrep -f "actions-runner-<repo>/bin/Runner.Listener" | head -1)/environ \
  | tr '\0' '\n' | grep -E "ANTHROPIC|CLAUDE|OPENCODE|^HOME="
# expect only: HOME=/home/ubuntu/runner-home-<repo>
```

Do not touch the existing tmux sessions (`cc-chaovc-review`) or runners bound to
other repos.

After a restart GitHub may still hold the old session ("A session for this
runner already exists", runner status `offline`) for ~2-3 minutes. Wait until
`gh api repos/<owner>/<repo>/actions/runners --jq '.runners[] | {name,status}'`
shows `online`. If a run stays `queued` after that, cancel it and trigger a new
one with a fresh comment; do not assume label mismatch (labels are
`self-hosted, Linux, X64, tencent-us`, matched case-insensitively).

## 4. Verify end-to-end

Create an issue or comment with `@claude` from a user with write access, e.g.:

```bash
gh issue comment <n> -R <owner>/<repo> --body "@claude Health check: reply with a one-line confirmation. Do not modify files."
```

Wait for the run, then check the issue comment and logs:

```bash
gh run list -R <owner>/<repo> --limit 3
gh run view <run-id> -R <owner>/<repo> --log | grep -E '"model"|is_error|subtype'
```

Success looks like: issue comment from `github-actions` with
`**Claude finished ...**`; log shows `"subtype": "success"`, `"is_error": false`,
and a Go model such as `deepseek-v4.1-flash[1m]`. A result with `is_error: true` and no
error text usually means a user `~/.claude/settings.json` or inherited
`ANTHROPIC_*` env leaked into the runner (see step 3).

## 4.5 Web search on the runner (DeepSeek Tools MCP)

`tencent-us` has the search stack installed under `/home/ubuntu/tools`; this is
global to the machine and reused by every repo using the runner:

- Node 22: `/home/ubuntu/tools/node/bin/node`
- Repo: `/home/ubuntu/tools/claude-deepseek-tools-proxy`
  (`https://github.com/zzszmyf/claude-deepseek-tools-proxy`, formerly referred
  to as ds-search)
- Credentials: `/home/ubuntu/tools/claude-deepseek-tools-proxy/.env` (mode 600) with `DEEPSEEK_API_KEY=sk-...`. The MCP server loads `.env` itself, so
  no GitHub secret is needed for the tools. Copy it from the local checkout
  (`/Users/yifanmeng/Project/claude-deepseek-tools-proxy/.env`) with `scp`,
  never print it.

One-time install if the paths above are missing:

```bash
ssh tencent-us 'bash -s' <<'EOF'
set -e
mkdir -p /home/ubuntu/tools && cd /home/ubuntu/tools
[ -x node/bin/node ] || {
  curl -fsSL https://nodejs.org/dist/v22.12.0/node-v22.12.0-linux-x64.tar.xz -o node.tar.xz
  tar -xJf node.tar.xz && ln -sfn node-v22.12.0-linux-x64 node && rm node.tar.xz
}
[ -d claude-deepseek-tools-proxy/.git ] || \
  git clone --depth 1 https://github.com/zzszmyf/claude-deepseek-tools-proxy.git
EOF
scp /Users/yifanmeng/Project/claude-deepseek-tools-proxy/.env \
  tencent-us:/home/ubuntu/tools/claude-deepseek-tools-proxy/.env
ssh tencent-us 'chmod 600 /home/ubuntu/tools/claude-deepseek-tools-proxy/.env'
```

Smoke test (no key printed):

```bash
ssh tencent-us '/home/ubuntu/tools/node/bin/node \
  /home/ubuntu/tools/claude-deepseek-tools-proxy/bin/ds-tool.mjs \
  search "LLMLingua prompt compression" --count 2 | head -10'
```

MCP server used by workflows: `src/mcp.mjs`, exposing
`deepseek_search`, `deepseek_fetch`, `deepseek_ocr`. Wire it in via
`claude_args` as shown in step 1 (absolute node path + `--allowedTools
"mcp__deepseek-tools__*"` so calls need no approval). Do not use the
`install.sh`/`npm link` route for the runner: there is no Node on the runner's
clean PATH, and the skill must live in the clean HOME.

## 5. Record it

Add a short note under `docs/notes/` in `claude-code-action` with repo, runner
name, tmux socket, test issue/run id, and anything that went wrong. Commit and
push to both the feature branch and `main` of the fork.
