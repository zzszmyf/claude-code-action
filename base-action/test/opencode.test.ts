#!/usr/bin/env bun

import { describe, test, expect } from "bun:test";
import {
  applyOpenCodeConfig,
  OPENCODE_DEFAULT_MODELS,
  OPENCODE_GO_BASE_URL,
} from "../src/opencode";

describe("applyOpenCodeConfig", () => {
  test("does nothing without an OpenCode API key", () => {
    const env: Record<string, string | undefined> = {
      ANTHROPIC_API_KEY: "sk-ant-test",
    };

    expect(applyOpenCodeConfig(env)).toBe(false);
    expect(env).toEqual({ ANTHROPIC_API_KEY: "sk-ant-test" });
  });

  test("points Claude Code at OpenCode Go with ANTHROPIC_AUTH_TOKEN", () => {
    const env: Record<string, string | undefined> = {
      OPENCODE_API_KEY: "oc_sk_test",
    };

    expect(applyOpenCodeConfig(env)).toBe(true);
    expect(env.ANTHROPIC_AUTH_TOKEN).toBe("oc_sk_test");
    expect(env.ANTHROPIC_BASE_URL).toBe(OPENCODE_GO_BASE_URL);
    expect(env.ANTHROPIC_DEFAULT_OPUS_MODEL).toBe(OPENCODE_DEFAULT_MODELS.opus);
    expect(env.ANTHROPIC_DEFAULT_SONNET_MODEL).toBe(
      OPENCODE_DEFAULT_MODELS.sonnet,
    );
    expect(env.ANTHROPIC_DEFAULT_HAIKU_MODEL).toBe(
      OPENCODE_DEFAULT_MODELS.haiku,
    );
    // Leave ANTHROPIC_MODEL unset so claude_args --model can still choose.
    expect(env.ANTHROPIC_MODEL).toBeUndefined();
  });

  test("clears other Claude credentials so the auth token wins", () => {
    const env: Record<string, string | undefined> = {
      OPENCODE_API_KEY: "oc_sk_test",
      ANTHROPIC_API_KEY: "sk-ant-leftover",
      CLAUDE_CODE_OAUTH_TOKEN: "oauth-leftover",
      ANTHROPIC_FEDERATION_RULE_ID: "fdrl_test",
      ANTHROPIC_ORGANIZATION_ID: "org-test",
      ANTHROPIC_SERVICE_ACCOUNT_ID: "svac_test",
      ANTHROPIC_WORKSPACE_ID: "wrkspc_test",
      ANTHROPIC_OIDC_AUDIENCE: "https://api.anthropic.com",
    };

    expect(applyOpenCodeConfig(env)).toBe(true);
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBeUndefined();
    expect(env.ANTHROPIC_FEDERATION_RULE_ID).toBeUndefined();
    expect(env.ANTHROPIC_ORGANIZATION_ID).toBeUndefined();
    expect(env.ANTHROPIC_SERVICE_ACCOUNT_ID).toBeUndefined();
    expect(env.ANTHROPIC_WORKSPACE_ID).toBeUndefined();
    expect(env.ANTHROPIC_OIDC_AUDIENCE).toBeUndefined();
    expect(env.ANTHROPIC_AUTH_TOKEN).toBe("oc_sk_test");
  });

  test("honors explicit base URL and model inputs", () => {
    const env: Record<string, string | undefined> = {
      OPENCODE_API_KEY: "oc_sk_test",
      OPENCODE_BASE_URL: "https://opencode.ai/inference/anthropic",
      OPENCODE_MODEL: "deepseek-v4.1-flash",
      OPENCODE_OPUS_MODEL: "glm-5.3-flash",
      OPENCODE_SONNET_MODEL: "kimi-k3.1-pro",
      OPENCODE_HAIKU_MODEL: "hy4-flash",
    };

    expect(applyOpenCodeConfig(env)).toBe(true);
    expect(env.ANTHROPIC_BASE_URL).toBe(
      "https://opencode.ai/inference/anthropic",
    );
    expect(env.ANTHROPIC_MODEL).toBe("deepseek-v4.1-flash");
    expect(env.ANTHROPIC_DEFAULT_OPUS_MODEL).toBe("glm-5.3-flash");
    expect(env.ANTHROPIC_DEFAULT_SONNET_MODEL).toBe("kimi-k3.1-pro");
    expect(env.ANTHROPIC_DEFAULT_HAIKU_MODEL).toBe("hy4-flash");
  });

  test("uses opencode_model for the opus alias when no opus model is set", () => {
    const env: Record<string, string | undefined> = {
      OPENCODE_API_KEY: "oc_sk_test",
      OPENCODE_MODEL: "deepseek-v4.1-flash",
    };

    expect(applyOpenCodeConfig(env)).toBe(true);
    expect(env.ANTHROPIC_MODEL).toBe("deepseek-v4.1-flash");
    expect(env.ANTHROPIC_DEFAULT_OPUS_MODEL).toBe("deepseek-v4.1-flash");
  });

  test("ignores whitespace-only keys", () => {
    const env: Record<string, string | undefined> = {
      OPENCODE_API_KEY: "   ",
    };

    expect(applyOpenCodeConfig(env)).toBe(false);
    expect(env.ANTHROPIC_AUTH_TOKEN).toBeUndefined();
  });
});
