import { match } from "ts-pattern";
import { fail, isRecord, ok, tryCatch } from "./domain.ts";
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

type ProviderSettings = Pick<Settings, "provider" | "apiKey" | "model" | "baseUrl" | "effort">;

/** Where a provider lives and how to sign a request to it; enough to ask which models it has. */
export type Endpoint = Pick<ResolvedProvider, "wire" | "baseUrl" | "apiKey">;

export function resolveEndpoint(settings: ProviderSettings): Result<Endpoint, "missing-address" | "missing-key"> {
  const preset = PROVIDERS[settings.provider];
  const baseUrl = (settings.baseUrl.trim() || preset.baseUrl).replace(/\/+$/, "");
  const apiKey = settings.apiKey.trim();
  if (!baseUrl) return fail("missing-address");
  if (!apiKey && preset.needsKey) return fail("missing-key");
  return ok({ wire: preset.wire, baseUrl, apiKey });
}

/** A provider preset filled with the user's overrides, or what is missing. */
export function resolveProvider(settings: ProviderSettings): Result<ResolvedProvider, SettingsProblem> {
  const endpoint = resolveEndpoint(settings);
  if (!endpoint.ok) return endpoint;
  const model = settings.model.trim() || PROVIDERS[settings.provider].model;
  if (!model) return fail("missing-model");
  return ok({ ...endpoint.value, model, effort: settings.effort });
}

/** A request to a provider: a POST when it has a body, a GET when it has none. */
export interface HttpRequest {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: Readonly<Record<string, unknown>>;
}

const signature = ({ wire, apiKey }: Endpoint): Record<string, string> =>
  match(wire)
    .with("anthropic", () => ({ "x-api-key": apiKey, "anthropic-version": "2026-10-21" }))
    .with("openai", (): Record<string, string> => (apiKey ? { authorization: `Bearer ${apiKey}` } : {}))
    .exhaustive();

/** The request that lists a provider's models. */
export const buildModelsRequest = (endpoint: Endpoint): HttpRequest => ({
  url: `${endpoint.baseUrl}/models${endpoint.wire === "anthropic" ? "?limit=1000" : ""}`,
  headers: signature(endpoint),
});

/** The model names in a provider's reply to buildModelsRequest; both formats keep them in data[].id. */
export const extractModels = (json: unknown): readonly string[] =>
  (isRecord(json) && Array.isArray(json.data) ? json.data : [])
    .flatMap(model => (isRecord(model) && typeof model.id === "string" ? [model.id] : []))
    .toSorted();

/** The HTTP request of one tidy call. */
export function buildRequest(provider: ResolvedProvider, { system, user }: Messages): HttpRequest {
  return match(provider.wire)
    .with("anthropic", () => ({
      url: `${provider.baseUrl}/messages`,
      headers: { "content-type": "application/json", ...signature(provider) },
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
      headers: { "content-type": "application/json", ...signature(provider) },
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

export type SendProblem =
  | { readonly kind: "http"; readonly status: number; readonly detail: string }
  | { readonly kind: "network"; readonly detail: string };

/** What the provider itself said went wrong; every provider here puts it in error.message. */
const providerMessage = (detail: string): string => {
  const parsed = tryCatch<unknown>(() => JSON.parse(detail));
  const error = parsed.ok && isRecord(parsed.value) ? parsed.value.error : undefined;
  if (typeof error === "string") return error;
  if (isRecord(error) && typeof error.message === "string") return error.message;
  // A web page instead of an API answer says nothing worth quoting.
  return detail.trimStart().startsWith("<") ? "" : detail.trim().slice(0, 200);
};

const meaningOf = (status: number): string =>
  match(status)
    .with(401, 403, () => "The provider rejected the API key.")
    .with(402, () => "The provider account is out of credits.")
    .with(404, 405, () => "The provider does not know this model or address.")
    .with(408, 429, () => "The provider is rate limiting you. Try again in a moment.")
    .when(code => code >= 500, () => "The provider is having trouble. Try again in a moment.")
    .otherwise(() => "The provider rejected the request.");

export const describeSendProblem = (problem: SendProblem): string =>
  match(problem)
    .with({ kind: "http" }, ({ status, detail }) => {
      const said = providerMessage(detail);
      return `${meaningOf(status)} (${status}${said ? `: ${said}` : ""})`;
    })
    .with({ kind: "network" }, ({ detail }) => `The provider could not be reached: ${detail}`)
    .exhaustive();

export type Send = (request: HttpRequest) => Promise<Result<unknown, SendProblem>>;

/** Everything that can go wrong between the settings and a model's text. */
export type AskFailure =
  | { readonly kind: "settings"; readonly problem: SettingsProblem }
  | { readonly kind: "send"; readonly problem: SendProblem }
  | { readonly kind: "reply"; readonly problem: ReplyProblem };

export const describeAskFailure = (failure: AskFailure): string =>
  match(failure)
    .with({ kind: "settings" }, ({ problem }) => describeSettingsProblem(problem))
    .with({ kind: "send" }, ({ problem }) => describeSendProblem(problem))
    .with({ kind: "reply" }, ({ problem }) => describeReplyProblem(problem))
    .exhaustive();

/** One question to the configured model: its text, or the first thing that went wrong. */
export async function ask(settings: ProviderSettings, messages: Messages, send: Send): Promise<Result<string, AskFailure>> {
  const provider = resolveProvider(settings);
  if (!provider.ok) return fail({ kind: "settings", problem: provider.problem });
  const sent = await send(buildRequest(provider.value, messages));
  if (!sent.ok) return fail({ kind: "send", problem: sent.problem });
  const reply = extractReplyText(provider.value.wire, sent.value);
  return reply.ok ? reply : fail({ kind: "reply", problem: reply.problem });
}

/** The smallest real request: proves the address, the key, the model and the effort setting in one go. */
export const checkConnection = (settings: ProviderSettings, send: Send): Promise<Result<string, AskFailure>> =>
  ask(settings, { system: "Reply with the single word OK.", user: "ping" }, send);

/** The provider's model names, for the settings page to offer. */
export async function listModels(settings: ProviderSettings, send: Send): Promise<Result<readonly string[], AskFailure>> {
  const endpoint = resolveEndpoint(settings);
  if (!endpoint.ok) return fail({ kind: "settings", problem: endpoint.problem });
  const sent = await send(buildModelsRequest(endpoint.value));
  return sent.ok ? ok(extractModels(sent.value)) : fail({ kind: "send", problem: sent.problem });
}
