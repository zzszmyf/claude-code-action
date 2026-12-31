# 2026-12-31 — OpenCode Go + tencent-us runner on prompt-ctx

## 1. Fork / action changes

- Fork: `zzszmyf/claude-code-action` (public), branch
  `feat/tencent-us-opencode-go`, fast-forwarded to `main` so downstream can use
  `uses: zzszmyf/claude-code-action@main`.
- Added OpenCode Go inputs (`opencode_api_key`, `opencode_base_url`,
  `opencode_model`, `opencode_opus_model`, `opencode_sonnet_model`,
  `opencode_haiku_model`) to `action.yml` and `base-action/action.yml`.
- `base-action/src/opencode.ts` maps `opencode_api_key` to
  `ANTHROPIC_AUTH_TOKEN` + `ANTHROPIC_BASE_URL=https://opencode.ai/inference/go/anthropic`,
  clears API key / OAuth / WIF vars, and sets Go model aliases (`glm-5.3`,
  `kimi-k3.1-pro`, `hy4-flash`).
- `base-action/src/validate-env.ts` accepts `ANTHROPIC_AUTH_TOKEN` when
  `ANTHROPIC_BASE_URL` is set.
- `examples/` switched to `runs-on: [self-hosted, linux, x64, tencent-us]`;
  `examples/claude.yml` uses the fork + `opencode_api_key`.
- Docs: `docs/opencode-go-selfhosted.md`. Skill:
  `.claude/skills/opencode-go-selfhosted/SKILL.md`.

## 2. prompt-ctx wiring

- Repo: `zzszmyf/prompt-ctx`; `.github/workflows/claude.yml` merged to `main`
  (commits `291a511`, `15f9026`).
  Uses `github_token: ${{ secrets.GITHUB_TOKEN }}` (no Claude GitHub App,
  no `id-token: write`) and `opencode_api_key: ${{ secrets.OPENCODE_GO_API_KEY }}`.
- Secret `OPENCODE_GO_API_KEY` set on the repo on 2026-12-31 13:26 UTC.
  A smoke call to the Go endpoint returned HTTP 200 with
  `billing_source: "go"` (model `hy4-flash`).
  The key was pasted into the chat; rotate it when convenient.

## 3. Runner on tencent-us

- Runner dir: `/home/ubuntu/actions-runner-prompt-ctx` (copied runner tarball
  2.333.1; auto-updated to 2.338.2).
- Registration: `--name tencent-us-prompt-ctx --labels tencent-us`.
  Labels: `self-hosted, Linux, X64, tencent-us`.
- Started in tmux with a **dedicated socket and sanitized env**:
  `tmux -L prompt-ctx-runner new-session -d -s runner ... 'exec env -i HOME=/home/ubuntu/runner-home-prompt-ctx ... ./run.sh'`.
- Note: it is NOT under systemd; after a reboot it must be restarted with the
  same tmux command (or the user may later install it as a service with the same
  clean env).
- Existing runners for `zzszmyf/isc-community` were not touched.

## 4. Test and root causes

- Test issue: https://github.com/zzszmyf/prompt-ctx/issues/2
- Runs:
  - `52973538153` — failed: Claude result `is_error: true`; model was
    `deepseek-flash[1m]` instead of our aliases.
  - `52974117467` — cancelled (queued while runner was reconnecting).
  - `52974733930` — failed with the same `is_error: true`.
  - `52975217462` — **success**: reply posted on issue #2,
    `"subtype": "success"`, `"is_error": false`, model `glm-5.3[1m]`
    (Claude Code's default opus alias → `glm-5.3`).
- Root causes:
  1. The runner ran under `HOME=/home/ubuntu`, so Claude Code loaded the user's
     `~/.claude/settings.json` (from `opencode-console setup`): custom model
     `deepseek-flash[1m]`, hooks, env and `apiKeyHelper`.
  2. Starting tmux in the default tmux server inherited global env vars
     (`ANTHROPIC_*`, `CLAUDE_*`) from the user's own Claude Code session,
     including `ANTHROPIC_MODEL=deepseek-flash[1m]` and a token.
- Fix: dedicated tmux socket `-L prompt-ctx-runner`, `env -i` with
  `HOME=/home/ubuntu/runner-home-prompt-ctx`.
- Restarting a runner caused ~2-3 min of "session for this runner already
  exists" before it reconnected; a run queued meanwhile stayed queued until
  cancelled and re-triggered.

## 5. DeepSeek web search integration (2026-12-31 later)

Problem: on issue #2 Claude answered "Web 检索工具未被授权" — the action denies
built-in `WebSearch`/`WebFetch` in tag mode
(`DISALLOWED_TOOLS: WebSearch,WebFetch`).

Fix — attach the DeepSeek Tools MCP server (repo
`zzszmyf/claude-deepseek-tools-proxy`, formerly called ds-search) on the
runner:

- Node 22 installed at `/home/ubuntu/tools/node` (v22.12.0 linux-x64).
- Repo cloned to `/home/ubuntu/tools/claude-deepseek-tools-proxy`.
- `.env` copied from the local checkout (mode 600, contains
  `DEEPSEEK_API_KEY`); the MCP server loads it itself, so no GitHub secret is
  needed for the tools.
- Smoke test: `ds-tool.mjs search "LLMLingua prompt compression" --count 2`
  returned real results from api.deepseek.com.
- `prompt-ctx` workflow (`8c5168d`, merged to `main`) now passes:

  ```yaml
  claude_args: |
    --allowedTools "mcp__deepseek-tools__*"
    --mcp-config '{"mcpServers":{"deepseek-tools":{"command":"/home/ubuntu/tools/node/bin/node","args":["/home/ubuntu/tools/claude-deepseek-tools-proxy/src/mcp.mjs"]}}}'
  ```

- Verification run `52976794608`: success, `is_error: false`, model
  `glm-5.3[1m]`; Claude reported "DeepSeek Search MCP，共 3 次真实调用" and
  replied with 5 real 2025 papers with arXiv links.
- Other repos on the same runner can reuse the same `claude_args` block.

## 6. Runner repo

Runner changes are versioned separately in the private repo
`zzszmyf/tencent-us-runner` (commit `41e7760`): `scripts/setup-runner.sh`,
`scripts/install-deepseek-tools.sh`, `scripts/status.sh`,
`scripts/stop-runner.sh`, `systemd/actions-runner@.service`,
`docs/state-2026-12-31.md`, `.env.example` (no secrets committed).

## 7. Model switch to DeepSeek V4.1 Flash (2027-01-01)

- Fork default (`OPENCODE_DEFAULT_MODELS`) changed so opus/sonnet/haiku aliases
  all point at `deepseek-v4.1-flash`; docs/skill/README/examples updated.
- `prompt-ctx` (`732fad5`) and `learning-notes` (`e182914`) workflows set
  `opencode_model: deepseek-v4.1-flash` explicitly; `tencent-us-runner`
  onboarding template (`267b9e6`) does the same for new repos.
- Local `~/.claude/settings.json` model restored to
  `opencode-go/deepseek-v4.1-flash`.
- Verification: learning-notes run `52999533575` — success, log
  `"model": "deepseek-v4.1-flash"`, `is_error: false`.

## 8. Follow-ups

- Install the runner as a service (with clean env) if it should survive reboots.
- Rotate the OpenCode Go key that was shared in chat.
- Close test issue #2 when no longer needed.
- Keep `/home/ubuntu/tools` in mind as shared runner state; `.env` there is the
  only copy of the DeepSeek key.
