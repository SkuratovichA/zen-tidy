import { match } from "ts-pattern";
import { fail, isRecord, ok } from "./domain.ts";
import type { Effort, ProviderId, Result, Settings } from "./domain.ts";
import type { Messages } from "./prompt.ts";

/** The two request formats that cover every provider. */
export type Wire = "anthropic" | "openai";

interface Preset {
  readonly wire: Wire;
  readonly baseUrl: string;
  readonly model: string;
  readonly needsKey: boolean;
}

export const PROVIDERS: Readonly<Record<ProviderId, Preset>> = {
  claude: { wire: "anthropic", baseUrl: "https://api.anthropic.com/v1", model: "claude-haiku-5-5", needsKey: true },
  openrouter: { wire: "openai", baseUrl: "https://openrouter.ai/api/v1", model: "anthropic/claude-haiku-5.5", needsKey: true },
  openai: { wire: "openai", baseUrl: "https://api.openai.com/v1", model: "", needsKey: true },
  custom: { wire: "openai", baseUrl: "", model: "", needsKey: false },
};

export interface ResolvedProvider {
  readonly wire: Wire;
  readonly baseUrl: string;
  readonly model: string;
  readonly apiKey: string;
  readonly effort: Effort;
}

export type SettingsProblem = "missing-address" | "missing-model" | "missing-key";

export const describeSettingsProblem = (problem: SettingsProblem): string =>
  match(problem)
    .with("missing-address", () => "Set the API address in Zen Tidy's settings.")
    .with("missing-model", () => "Set the model in Zen Tidy's settings.")
    .with("missing-key", () => "Paste your API key in Zen Tidy's settings.")
    .exhaustive();

/** A provider preset filled with the user's overrides, or what is missing. */
export function resolveProvider(
  settings: Pick<Settings, "provider" | "apiKey" | "model" | "baseUrl" | "effort">,
): Result<ResolvedProvider, SettingsProblem> {
  const preset = PROVIDERS[settings.provider];
  const baseUrl = (settings.baseUrl.trim() || preset.baseUrl).replace(/\/+$/, "");
  const model = settings.model.trim() || preset.model;
  const apiKey = settings.apiKey.trim();
  if (!baseUrl) return fail("missing-address");
  if (!model) return fail("missing-model");
  if (!apiKey && preset.needsKey) return fail("missing-key");
  return ok({ wire: preset.wire, baseUrl, model, apiKey, effort: settings.effort });
}

export interface HttpRequest {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Readonly<Record<string, unknown>>;
}

/** The HTTP request of one tidy call. */
export function buildRequest(provider: ResolvedProvider, { system, user }: Messages): HttpRequest {
  return match(provider.wire)
    .with("anthropic", () => ({
      url: `${provider.baseUrl}/messages`,
      headers: {
        "content-type": "application/json",
        "x-api-key": provider.apiKey,
        "anthropic-version": "2026-10-21",
      },
      body: {
        model: provider.model,
        max_tokens: 4096,
        system,
        messages: [{ role: "user", content: user }],
        ...(provider.effort ? { output_config: { effort: provider.effort } } : {}),
      },
    }))
    .with("openai", () => ({
      url: `${provider.baseUrl}/chat/completions`,
      headers: {
        "content-type": "application/json",
        ...(provider.apiKey ? { authorization: `Bearer ${provider.apiKey}` } : {}),
      },
      body: {
        model: provider.model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        ...(provider.effort ? { reasoning_effort: provider.effort } : {}),
      },
    }))
    .exhaustive();
}

export type ReplyProblem = "refused" | "empty";

export const describeReplyProblem = (problem: ReplyProblem): string =>
  match(problem)
    .with("refused", () => "The model declined the request.")
    .with("empty", () => "The model returned no text.")
    .exhaustive();

const anthropicText = (json: Record<string, unknown>): string =>
  (Array.isArray(json.content) ? json.content : [])
    .map(block => (isRecord(block) && block.type === "text" && typeof block.text === "string" ? block.text : ""))
    .join("");

const openaiText = (json: Record<string, unknown>): string => {
  const first: unknown = Array.isArray(json.choices) ? json.choices[0] : undefined;
  const message = isRecord(first) ? first.message : undefined;
  return isRecord(message) && typeof message.content === "string" ? message.content : "";
};

/** The text of a provider's reply. */
export function extractReplyText(wire: Wire, json: unknown): Result<string, ReplyProblem> {
  if (!isRecord(json)) return fail("empty");
  if (wire === "anthropic" && json.stop_reason === "refusal") return fail("refused");
  const text = match(wire)
    .with("anthropic", () => anthropicText(json))
    .with("openai", () => openaiText(json))
    .exhaustive();
  return text ? ok(text) : fail("empty");
}
