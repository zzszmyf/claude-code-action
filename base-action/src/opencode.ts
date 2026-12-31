/**
 * OpenCode Go / Console support.
 *
 * OpenCode Go is a subscription that serves an Anthropic Messages-compatible
 * endpoint at https://opencode.ai/inference/go/anthropic. Claude Code talks to
 * it through ANTHROPIC_BASE_URL and authenticates with ANTHROPIC_AUTH_TOKEN
 * (sent as a bearer token), not ANTHROPIC_API_KEY. See:
 * https://opencode.ai/docs/console/harnesses/claude-code/
 */

export const OPENCODE_GO_BASE_URL =
  "https://opencode.ai/inference/go/anthropic";

/**
 * Default OpenCode Go model IDs for the Claude Code model aliases.
 *
 * OpenCode Go translates requests for models that do not speak Anthropic
 * Messages, so every alias has to point at a Go model ID. This fork defaults
 * every alias (including haiku, used for background tasks) to DeepSeek V4.1
 * Flash. Override with opencode_model / opencode_*_model or claude_args
 * `--model`. Keep IDs in sync with https://opencode.ai/inference/go/v1/models.
 */
export const OPENCODE_DEFAULT_MODELS = {
  opus: "deepseek-v4.1-flash",
  sonnet: "deepseek-v4.1-flash",
  haiku: "deepseek-v4.1-flash",
} as const;

export type OpenCodeEnv = Record<string, string | undefined>;

/**
 * Point Claude Code at the OpenCode gateway when `opencode_api_key`
 * (OPENCODE_API_KEY) is set.
 *
 * Returns true when OpenCode was configured. The env object is mutated in
 * place; it defaults to process.env, and is a parameter so tests can pass a
 * copy.
 */
export function applyOpenCodeConfig(env: OpenCodeEnv = process.env): boolean {
  const apiKey = env.OPENCODE_API_KEY?.trim();
  if (!apiKey) return false;

  env.ANTHROPIC_AUTH_TOKEN = apiKey;
  env.ANTHROPIC_BASE_URL =
    env.OPENCODE_BASE_URL?.trim() || OPENCODE_GO_BASE_URL;

  // OpenCode Go authenticates with ANTHROPIC_AUTH_TOKEN, and Claude Code
  // prefers an API key over an auth token. Clear any other Claude credentials
  // so a leftover key, OAuth token, or workload identity config cannot take
  // precedence.
  delete env.ANTHROPIC_API_KEY;
  delete env.CLAUDE_CODE_OAUTH_TOKEN;
  delete env.ANTHROPIC_FEDERATION_RULE_ID;
  delete env.ANTHROPIC_ORGANIZATION_ID;
  delete env.ANTHROPIC_SERVICE_ACCOUNT_ID;
  delete env.ANTHROPIC_WORKSPACE_ID;
  delete env.ANTHROPIC_OIDC_AUDIENCE;

  // OpenCode Go requires the client to send a session ID. Claude Code sends
  // its own native session header, which Go recognizes, so no custom header
  // is needed here.
  //
  // Leave ANTHROPIC_MODEL unset unless `opencode_model` is provided: the SDK
  // uses options.model (ANTHROPIC_MODEL) over `--model` in claude_args, so
  // setting a default here would stop `claude_args: --model <id>` from
  // choosing a model per run. When unset, Claude Code starts on the sonnet
  // alias below.
  const model = env.OPENCODE_MODEL?.trim();
  if (model) env.ANTHROPIC_MODEL = model;
  env.ANTHROPIC_DEFAULT_OPUS_MODEL =
    env.OPENCODE_OPUS_MODEL?.trim() || model || OPENCODE_DEFAULT_MODELS.opus;
  env.ANTHROPIC_DEFAULT_SONNET_MODEL =
    env.OPENCODE_SONNET_MODEL?.trim() || OPENCODE_DEFAULT_MODELS.sonnet;
  env.ANTHROPIC_DEFAULT_HAIKU_MODEL =
    env.OPENCODE_HAIKU_MODEL?.trim() || OPENCODE_DEFAULT_MODELS.haiku;

  return true;
}
