import { afterEach, describe, expect, it, vi } from "vitest";
import { GeminiProvider } from "@/lib/ai/gemini";
import { OpenAICompatibleProvider } from "@/lib/ai/openai-compatible";
import { FallbackProvider } from "@/lib/ai/fallback";
import { AIError, type AIProvider } from "@/lib/ai/provider";
import { describeAI, getAIProvider, resolveChain } from "@/lib/ai";

afterEach(() => vi.unstubAllGlobals());

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const status = (code: number) => new Response("secret body that must never be surfaced", { status: code });
const IMG = { mediaType: "image/png" as const, base64: "QUJD" };

describe("GeminiProvider", () => {
  it("sends the key in a header (not the URL), JSON mode, system prompt and inline image", async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok({ candidates: [{ content: { parts: [{ text: '{"a":1}' }] } }] }));
    vi.stubGlobal("fetch", fetchMock);
    const text = await new GeminiProvider("KEY123", "gemini-test").completeText({ system: "SYS", user: "USER", image: IMG });
    expect(text).toBe('{"a":1}');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/models/gemini-test:generateContent");
    expect(url).not.toContain("KEY123");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("KEY123");
    const body = JSON.parse(init.body as string);
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.system_instruction.parts[0].text).toBe("SYS");
    expect(body.contents[0].parts[0].inline_data).toEqual({ mime_type: "image/png", data: "QUJD" });
  });
  it("turns blocked or empty responses into AIError", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok({ promptFeedback: { blockReason: "SAFETY" } })));
    await expect(new GeminiProvider("k", "m").completeText({ system: "", user: "" })).rejects.toBeInstanceOf(AIError);
  });
  it("gives actionable hints and never leaks response bodies", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(status(404)));
    const err = (await new GeminiProvider("k", "nope").completeText({ system: "", user: "" }).catch((e: unknown) => e)) as Error;
    expect(err.message).toMatch(/model not found/i);
    expect(err.message).not.toContain("secret body");
  });
});

describe("OpenAICompatibleProvider (Groq / OpenRouter / Ollama)", () => {
  it("posts chat completions with a bearer token and JSON mode for text", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => ok({ choices: [{ message: { content: '{"ok":true}' } }] }));
    vi.stubGlobal("fetch", fetchMock);
    const p = new OpenAICompatibleProvider({ name: "groq", baseUrl: "https://api.groq.com/openai/v1", apiKey: "gk", model: "m", jsonMode: true });
    expect(await p.completeText({ system: "S", user: "U" })).toBe('{"ok":true}');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer gk");
    const body = JSON.parse(init.body as string);
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.messages[0]).toEqual({ role: "system", content: "S" });
  });
  it("needs no key for local Ollama and refuses images unless vision is enabled", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => ok({ choices: [{ message: { content: "{}" } }] }));
    vi.stubGlobal("fetch", fetchMock);
    const text = new OpenAICompatibleProvider({ name: "ollama", baseUrl: "http://localhost:11434/v1", model: "llama3.2" });
    await text.completeText({ system: "", user: "" });
    expect((fetchMock.mock.calls[0]![1] as RequestInit).headers).not.toHaveProperty("authorization");
    await expect(text.completeText({ system: "", user: "", image: IMG })).rejects.toBeInstanceOf(AIError);
    const vision = new OpenAICompatibleProvider({ name: "ollama", baseUrl: "http://localhost:11434/v1", model: "llava", supportsVision: true });
    await vision.completeText({ system: "", user: "U", image: IMG });
    const body = JSON.parse((fetchMock.mock.calls[1]![1] as RequestInit).body as string);
    expect(body.messages[1].content[0].image_url.url).toBe("data:image/png;base64,QUJD");
    expect(body.response_format).toBeUndefined();
  });
});

describe("FallbackProvider", () => {
  const fake = (name: string, vision: boolean, impl: () => Promise<string>): AIProvider => ({ name, model: "m", supportsVision: vision, completeText: impl });
  it("moves to the next provider when one is rate-limited, and reports who answered", async () => {
    const a = fake("a", true, async () => { throw new AIError("429", "provider"); });
    const b = fake("b", true, async () => "from-b");
    const f = new FallbackProvider([a, b]);
    expect(await f.completeText({ system: "", user: "" })).toBe("from-b");
    expect(f.lastUsed()).toBe("b:m");
    expect(f.name).toBe("a → b");
  });
  it("skips text-only providers for screenshots", async () => {
    const textOnly = vi.fn(async () => "text");
    const f = new FallbackProvider([fake("t", false, textOnly), fake("v", true, async () => "vision")]);
    expect(await f.completeText({ system: "", user: "", image: IMG })).toBe("vision");
    expect(textOnly).not.toHaveBeenCalled();
  });
  it("explains what to add when nothing can read images", async () => {
    const f = new FallbackProvider([fake("t", false, async () => "x")]);
    await expect(f.completeText({ system: "", user: "", image: IMG })).rejects.toThrow(/Gemini key/);
  });
  it("throws the last error when every provider fails, and does not swallow programmer errors", async () => {
    const f = new FallbackProvider([fake("a", true, async () => { throw new AIError("one", "provider"); }), fake("b", true, async () => { throw new AIError("two", "timeout"); })]);
    await expect(f.completeText({ system: "", user: "" })).rejects.toThrow("two");
    const g = new FallbackProvider([fake("a", true, async () => { throw new TypeError("bug"); })]);
    await expect(g.completeText({ system: "", user: "" })).rejects.toThrow("bug");
  });
});

describe("provider selection from env", () => {
  it("returns null when nothing is configured (app keeps working)", () => {
    expect(getAIProvider({})).toBeNull();
    expect(describeAI({}).configured).toBe(false);
  });
  it("auto-detects every configured provider, free ones first", () => {
    const chain = resolveChain({ ANTHROPIC_API_KEY: "a", GROQ_API_KEY: "g", GEMINI_API_KEY: "m" });
    expect(chain.map((p) => p.name)).toEqual(["gemini", "groq", "anthropic"]);
  });
  it("honours AI_PROVIDER ordering and ignores unconfigured or unknown ids", () => {
    const chain = resolveChain({ AI_PROVIDER: "groq, bogus ,gemini", GROQ_API_KEY: "g", GEMINI_API_KEY: "m" });
    expect(chain.map((p) => p.name)).toEqual(["groq", "gemini"]);
    expect(resolveChain({ AI_PROVIDER: "gemini" }).length).toBe(0);
  });
  it("treats Groq and Ollama as text-only unless a vision model is named", () => {
    expect(resolveChain({ GROQ_API_KEY: "g" })[0]!.supportsVision).toBe(false);
    expect(resolveChain({ GROQ_API_KEY: "g", GROQ_VISION_MODEL: "v" })[0]!.supportsVision).toBe(true);
    expect(resolveChain({ OLLAMA_BASE_URL: "http://localhost:11434/" })[0]).toMatchObject({ name: "ollama", supportsVision: false });
  });
  it("ignores a localhost Ollama URL on Vercel (serverless can't reach your laptop) but allows a hosted one", () => {
    expect(resolveChain({ VERCEL: "1", OLLAMA_BASE_URL: "http://localhost:11434" }).length).toBe(0);
    expect(resolveChain({ VERCEL: "1", OLLAMA_BASE_URL: "http://127.0.0.1:11434" }).length).toBe(0);
    expect(resolveChain({ VERCEL: "1", OLLAMA_BASE_URL: "https://ollama.example.com" }).length).toBe(1);
    expect(resolveChain({ OLLAMA_BASE_URL: "http://localhost:11434" }).length).toBe(1); // local dev still works
  });
  it("only enables OpenRouter when a model is named (free model ids rotate)", () => {
    expect(resolveChain({ OPENROUTER_API_KEY: "k" }).length).toBe(0);
    expect(resolveChain({ OPENROUTER_API_KEY: "k", OPENROUTER_MODEL: "x/y:free" })[0]!.model).toBe("x/y:free");
  });
  it("describeAI never exposes keys", () => {
    expect(JSON.stringify(describeAI({ GEMINI_API_KEY: "SUPERSECRET" }))).not.toContain("SUPERSECRET");
  });
});
