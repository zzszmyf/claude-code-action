# OpenCode Go + Self-Hosted Runner (fork 说明)

> runner 的脚本和机器状态另外沉淀在私有仓库
> [`zzszmyf/tencent-us-runner`](https://github.com/zzszmyf/tencent-us-runner)：
> `scripts/setup-runner.sh`、`scripts/install-deepseek-tools.sh`、
> `docs/state-*.md`。新仓库接入优先用那里的脚本。

这个 fork 在官方 action 的基础上加了两件事：

1. 支持用 **OpenCode Go 订阅** 驱动 Claude Code（新增 `opencode_*` 输入）。
2. `examples/` 下的示例 workflow 改为跑在 **`tencent-us` self-hosted runner** 上。

> 仓库自身的 `.github/workflows/`（`claude.yml`、`claude-review.yml`、`test-*.yml`、
> `workflow-hardening.yml`）仍然使用 GitHub 托管的 `ubuntu-24.04-firewall` runner，
> 这是本仓库自己的安全策略，不受此 fork 改动影响。

## 1. OpenCode Go 接入

Claude Code 使用 Anthropic Messages API。OpenCode Go 为它提供了一个兼容端点
（[官方文档](https://opencode.ai/docs/console/harnesses/claude-code/)）：

| 配置项                           | 值                                           |
| -------------------------------- | -------------------------------------------- |
| `ANTHROPIC_BASE_URL`             | `https://opencode.ai/inference/go/anthropic` |
| `ANTHROPIC_AUTH_TOKEN`           | `oc_sk_...`（Go 订阅 workspace 的 API key）  |
| `ANTHROPIC_DEFAULT_OPUS_MODEL`   | 默认 `deepseek-v4.1-flash`                   |
| `ANTHROPIC_DEFAULT_SONNET_MODEL` | 默认 `deepseek-v4.1-flash`                   |
| `ANTHROPIC_DEFAULT_HAIKU_MODEL`  | 默认 `deepseek-v4.1-flash`（后台任务用）     |

注意：

- 必须用 `ANTHROPIC_AUTH_TOKEN`，**不是** `ANTHROPIC_API_KEY`。Action 在设置
  `opencode_api_key` 时会自动清掉 `ANTHROPIC_API_KEY`、`CLAUDE_CODE_OAUTH_TOKEN`
  和 WIF 变量，避免它们抢先生效。
- key 必须来自 **订阅了 Go 的 workspace**；free 模型只能在 OpenCode 里用，其它
  harness 会收到 403。CI/共享机器建议用 owner/admin 创建的 service account key。
- OpenCode Go 要求请求带稳定的 session ID。Claude Code 发的原生 session header
  会被 Go 识别，不需要额外配置。
- 可用模型列表：`curl https://opencode.ai/inference/go/v1/models`。

### Action 输入

| 输入                    | 默认值                                       | 说明                                                                             |
| ----------------------- | -------------------------------------------- | -------------------------------------------------------------------------------- |
| `opencode_api_key`      | 空                                           | 设置后启用 OpenCode Go 模式；存为 secret，例如 `OPENCODE_GO_API_KEY`             |
| `opencode_base_url`     | `https://opencode.ai/inference/go/anthropic` | 改用 Console 按量付费时设为 `https://opencode.ai/inference/anthropic`            |
| `opencode_model`        | 空                                           | 作为 `ANTHROPIC_MODEL`。留空时可用 `claude_args: --model <id>` 或走 sonnet alias |
| `opencode_opus_model`   | 空                                           | opus alias 的模型；留空时用 `opencode_model`，仍为空则 `deepseek-v4.1-flash`     |
| `opencode_sonnet_model` | 空                                           | sonnet alias 的模型；默认 `deepseek-v4.1-flash`                                  |
| `opencode_haiku_model`  | 空                                           | haiku alias（后台任务）的模型；默认 `deepseek-v4.1-flash`                        |

示例见 [`examples/claude.yml`](../examples/claude.yml)。

### 权限模式

设置了自定义 `ANTHROPIC_BASE_URL` 时，action 不再默认开启 auto mode（安全审查
可能依赖网关透传）。`@claude` tag 模式会回落到 `acceptEdits`；如果走 agent 模式
或你的网关支持 auto mode，可在 `claude_args` 中显式加 `--permission-mode auto`，
或显式指定 `--permission-mode acceptEdits`。

## 2. tencent-us self-hosted runner

`tencent-us` 是 Ubuntu 24.04 x64 机器。现有 runner 只注册给了
`zzszmyf/isc-community`，GitHub 的一个 runner 同一时间只能绑定一个仓库/组织，所以
**需要为 fork（或使用该 action 的目标仓库）在 tencent-us 上新增一个 runner**。

### 注册 runner（在 tencent-us 上执行）

1. 在 GitHub 仓库（`zzszmyf/claude-code-action` 或目标仓库如
   `zzszmyf/prompt-ctx`）的 Settings → Actions → Runners → New self-hosted runner
   页面获取 `./config.sh` 命令和 registration token；或在本地用
   `gh api -X POST repos/<owner>/<repo>/actions/runners/registration-token --jq .token`。
2. 在 tencent-us 上：

```bash
mkdir -p ~/actions-runner-<repo> ~/runner-home-<repo>/.local/bin
cd ~/actions-runner-<repo>
cp ~/actions-runner/actions-runner-linux-x64-*.tar.gz . && tar xzf actions-runner-linux-x64-*.tar.gz
./config.sh --url https://github.com/zzszmyf/<repo> \
  --token <REGISTRATION_TOKEN> \
  --name tencent-us-<repo> \
  --labels tencent-us --unattended --replace

# 用独立的 tmux socket + 干净的环境启动（见下面“必须隔离环境”）
tmux -L <repo>-runner new-session -d -s runner -c /home/ubuntu/actions-runner-<repo> \
  'exec env -i HOME=/home/ubuntu/runner-home-<repo> USER=ubuntu LOGNAME=ubuntu SHELL=/bin/bash PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin LANG=C.UTF-8 TERM=xterm ./run.sh'
```

默认标签 `self-hosted`、`Linux`、`X64` 会自动加上，所以 workflow 用
`runs-on: [self-hosted, linux, x64, tencent-us]` 即可选中这台机器。

### 必须隔离 runner 的环境（重要）

`tencent-us` 上有两个会污染 runner 的东西，2026-12-31 首次跑 `prompt-ctx` 时就是
被它们坑到 `is_error: true`：

1. `/home/ubuntu/.claude/settings.json`（用户自己跑 `opencode-console setup` 生成的）
   里有 `model: deepseek-flash[1m]`、hooks、env、apiKeyHelper。Claude Code 会加载
   user settings，导致 action 设置的模型和凭证被覆盖。所以 runner 的 `HOME` 必须
   指向一个干净目录（如 `/home/ubuntu/runner-home-<repo>`）。
2. 默认 tmux server 的全局环境里有用户自己 Claude Code 会话留下的 `ANTHROPIC_*`、
   `CLAUDE_*` 变量（`tmux show-environment -g` 可见，包括 `ANTHROPIC_MODEL` 和
   token）。直接用默认 tmux 起 runner 会继承它们。所以要用 **独立 socket**
   （`tmux -L <repo>-runner`）并且 `env -i ...`。

如果要用 `systemd`/`svc.sh` 常驻，也要给服务设置 `Environment=HOME=/home/ubuntu/runner-home-<repo>`
和干净环境，不要让它继承用户环境。

验证：

```bash
cat /proc/$(pgrep -f "actions-runner-<repo>/bin/Runner.Listener" | head -1)/environ \
  | tr '\0' '\n' | grep -E "ANTHROPIC|CLAUDE|OPENCODE|^HOME="
# 只应看到 HOME=/home/ubuntu/runner-home-<repo>
```

重启 runner 后 GitHub 可能还会保留旧 session（`A session for this runner already exists`，
状态 `offline`）约 2-3 分钟；等 `gh api repos/<owner>/<repo>/actions/runners` 显示
`online` 后再触发。如果此时新的 run 一直 `queued`，取消后用新评论重新触发即可。

### Runner 环境要求

- 能访问公网：`github.com`、`api.anthropic.com`（GitHub App token 交换）、
  `opencode.ai`、`claude.ai`（安装 Claude Code CLI）、npm/bun 源等。
- `git`、`curl`、`bash`；Bun 由 action 里的 `oven-sh/setup-bun` 自动安装；
  Claude Code CLI 由 action 自动安装。
- 建议使用**一次性（ephemeral）runner**，避免 job 之间残留 home 目录和全局 git
  配置；如果用持久 runner，任务被强杀后注意检查 `~/.gitconfig` 里的
  `safe.bareRepository` 等配置。
- 如果要使用 `allowed_non_write_users` 的进程隔离，还需要 `sudo` + `apt-get` 安装
  `bubblewrap`/`socat`（装不了会自动跳过）。

### 联网搜索 / 抓网页 / OCR（DeepSeek Tools MCP）

action 在 tag 模式下会禁用内置 `WebSearch`/`WebFetch`，所以要给 runner 挂
DeepSeek Tools MCP server（仓库 `zzszmyf/claude-deepseek-tools-proxy`，之前也叫
ds-search）。tencent-us 上已安装在：

- Node 22：`/home/ubuntu/tools/node/bin/node`
- 仓库：`/home/ubuntu/tools/claude-deepseek-tools-proxy`
- 凭证：`/home/ubuntu/tools/claude-deepseek-tools-proxy/.env`（600 权限，
  `DEEPSEEK_API_KEY=sk-...`，MCP server 自己会读，不需要 GitHub secret）

一次性安装命令与 smoke test 见
`.claude/skills/opencode-go-selfhosted/SKILL.md` 的 "4.5 Web search on the
runner"。

workflow 里在 `with:` 下加：

```yaml
claude_args: |
  --allowedTools "mcp__deepseek-tools__*"
  --mcp-config '{"mcpServers":{"deepseek-tools":{"command":"/home/ubuntu/tools/node/bin/node","args":["/home/ubuntu/tools/claude-deepseek-tools-proxy/src/mcp.mjs"]}}}'
```

提供 `deepseek_search`、`deepseek_fetch`、`deepseek_ocr` 三个工具；多个仓库可以
复用同一段 `claude_args`。

### 目标仓库里的 workflow

以 `zzszmyf/prompt-ctx` 为例，文件为 `.github/workflows/claude.yml`：

```yaml
name: Claude Code
on:
  issue_comment: { types: [created] }
  pull_request_review_comment: { types: [created] }
  issues: { types: [opened, assigned] }
  pull_request_review: { types: [submitted] }
permissions:
  contents: write
  pull-requests: write
  issues: write
  id-token: write
  actions: read
jobs:
  claude:
    if: |
      (github.event_name == 'issue_comment' && contains(github.event.comment.body, '@claude')) ||
      (github.event_name == 'pull_request_review_comment' && contains(github.event.comment.body, '@claude')) ||
      (github.event_name == 'pull_request_review' && contains(github.event.review.body, '@claude')) ||
      (github.event_name == 'issues' && (contains(github.event.issue.body, '@claude') || contains(github.event.issue.title, '@claude')))
    runs-on: [self-hosted, linux, x64, tencent-us]
    steps:
      - uses: actions/checkout@v6
        with:
          fetch-depth: 1
      - uses: zzszmyf/claude-code-action@main
        with:
          opencode_api_key: ${{ secrets.OPENCODE_GO_API_KEY }}
```

准备事项：

- 在目标仓库（或组织级）添加 secret `OPENCODE_GO_API_KEY`。
- 跨仓库引用要求 fork 仓库是 **public**；`@main` 会随 fork 变化，稳定后建议打 tag
  并 pin 到具体 commit SHA。
- GitHub 侧身份：安装官方 Claude GitHub App 到目标仓库，或者传
  `github_token: ${{ secrets.GITHUB_TOKEN }}`（需要 `permissions:` 里的写权限）。
