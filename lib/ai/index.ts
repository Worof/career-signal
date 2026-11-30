import { AnthropicProvider } from "./anthropic";
import { FallbackProvider } from "./fallback";
import { GeminiProvider } from "./gemini";
import { OpenAICompatibleProvider } from "./openai-compatible";
import type { AIProvider } from "./provider";

export type ProviderId = "gemini" | "groq" | "openrouter" | "ollama" | "anthropic";

/** Free options first; the paid provider is only used if explicitly configured. */
export const DEFAULT_ORDER: ProviderId[] = ["gemini", "groq", "openrouter", "ollama", "anthropic"];

type Env = Record<string, string | undefined>;

/** Builds one provider from env vars, or null when it isn't configured. */
export function buildProvider(id: ProviderId, env: Env = process.env): AIProvider | null {
  switch (id) {
    case "gemini": {
      const key = env.GEMINI_API_KEY || env.GOOGLE_API_KEY;
      return key ? new GeminiProvider(key, env.GEMINI_MODEL || "gemini-flash-latest") : null;
    }
    case "groq": {
      const key = env.GROQ_API_KEY;
      if (!key) return null;
      const visionModel = env.GROQ_VISION_MODEL;
      return new OpenAICompatibleProvider({
        name: "groq",
        baseUrl: "https://api.groq.com/openai/v1",
        apiKey: key,
        model: visionModel || env.GROQ_MODEL || "llama-3.3-70b-versatile",
        supportsVision: Boolean(visionModel), // text-only unless you name a vision-capable Groq model
        jsonMode: !visionModel,
      });
    }
    case "openrouter": {
      const key = env.OPENROUTER_API_KEY;
      const model = env.OPENROUTER_MODEL;
      if (!key || !model) return null; // free model names rotate; no safe default
      return new OpenAICompatibleProvider({
        name: "openrouter",
        baseUrl: "https://openrouter.ai/api/v1",
        apiKey: key,
        model,
        supportsVision: env.OPENROUTER_VISION === "true",
        jsonMode: false, // many free models ignore or reject response_format; output is validated anyway
        extraHeaders: { "x-title": "CareerSignal" },
      });
    }
    case "ollama": {
      const base = env.OLLAMA_BASE_URL;
      if (!base) return null;
      // A Vercel function cannot reach localhost. Ignore a local Ollama URL when deployed instead of failing on every call.
      if (env.VERCEL && /^(https?:\/\/)?(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])/i.test(base)) return null;
      const visionModel = env.OLLAMA_VISION_MODEL;
      return new OpenAICompatibleProvider({
        name: "ollama",
        baseUrl: `${base.replace(/\/+$/, "")}/v1`,
        model: visionModel || env.OLLAMA_MODEL || "llama3.2",
        supportsVision: Boolean(visionModel),
        jsonMode: !visionModel,
      });
    }
    case "anthropic": {
      const key = env.ANTHROPIC_API_KEY;
      return key ? new AnthropicProvider(key, env.AI_MODEL || "claude-sonnet-5-5") : null;
    }
  }
}

/**
 * AI_PROVIDER may be one id or a comma-separated fallback chain, e.g. "gemini,groq".
 * When unset, every configured provider is used in DEFAULT_ORDER.
 */
export function resolveChain(env: Env = process.env): AIProvider[] {
  const requested = (env.AI_PROVIDER ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s): s is ProviderId => (DEFAULT_ORDER as string[]).includes(s));
  const order = requested.length > 0 ? requested : DEFAULT_ORDER;
  return order.map((id) => buildProvider(id, env)).filter((p): p is AIProvider => p !== null);
}

/** Returns null when nothing is configured — the rest of the app must keep working. */
export function getAIProvider(env: Env = process.env): AIProvider | null {
  const chain = resolveChain(env);
  if (chain.length === 0) return null;
  return chain.length === 1 ? chain[0]! : new FallbackProvider(chain);
}

export const isAIConfigured = () => getAIProvider() !== null;

/** Names for the UI (never includes keys). */
export function describeAI(env: Env = process.env): { configured: boolean; providers: string[]; vision: boolean } {
  const chain = resolveChain(env);
  return { configured: chain.length > 0, providers: chain.map((p) => `${p.name} (${p.model})`), vision: chain.some((p) => p.supportsVision) };
}

export * from "./provider";
