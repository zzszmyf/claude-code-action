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

## 5. Follow-ups

- Install the runner as a service (with clean env) if it should survive reboots.
- Rotate the OpenCode Go key that was shared in chat.
- Close test issue #2 when no longer needed.
