// @vitest-environment node
import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { decryptToken, encryptToken } from "@/lib/crypto/token";
import { buildAuthorizeUrl, exchangeCode, fetchMemberTotals, getLinkedInConfig, isLinkedInApiEnabled, LinkedInError } from "@/lib/integrations/linkedin";

const KEY = randomBytes(32).toString("base64");

describe("token encryption (AES-256-GCM)", () => {
  it("round-trips and never contains the plaintext", () => {
    const enc = encryptToken("AQV-secret-token", KEY);
    expect(enc.startsWith("v1.")).toBe(true);
    expect(enc).not.toContain("AQV-secret-token");
    expect(decryptToken(enc, KEY)).toBe("AQV-secret-token");
  });
  it("uses a fresh IV every time", () => expect(encryptToken("x", KEY)).not.toBe(encryptToken("x", KEY)));
  it("rejects tampering and the wrong key", () => {
    const enc = encryptToken("tok", KEY);
    const parts = enc.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decryptToken(parts.join("."), KEY)).toThrow();
    expect(() => decryptToken(enc, randomBytes(32).toString("base64"))).toThrow();
  });
  it("refuses a missing or short key", () => {
    expect(() => encryptToken("x", undefined)).toThrow(/32 random bytes/);
    expect(() => encryptToken("x", Buffer.from("short").toString("base64"))).toThrow(/32 random bytes/);
  });
});

describe("LinkedIn API config", () => {
  const env = { LINKEDIN_CLIENT_ID: "id", LINKEDIN_CLIENT_SECRET: "sec", NEXT_PUBLIC_SITE_URL: "https://app.example.com/", TOKEN_ENCRYPTION_KEY: KEY, LINKEDIN_API_ENABLED: "true" };
  it("is disabled unless flagged AND fully configured", () => {
    expect(isLinkedInApiEnabled({})).toBe(false);
    expect(isLinkedInApiEnabled({ ...env, LINKEDIN_API_ENABLED: "false" })).toBe(false);
    expect(isLinkedInApiEnabled({ ...env, TOKEN_ENCRYPTION_KEY: undefined })).toBe(false);
    expect(isLinkedInApiEnabled({ ...env, LINKEDIN_CLIENT_SECRET: undefined })).toBe(false);
    expect(isLinkedInApiEnabled(env)).toBe(true);
  });
  it("builds the authorise URL with state and only the needed scopes", () => {
    const cfg = getLinkedInConfig(env)!;
    expect(cfg.redirectUri).toBe("https://app.example.com/api/linkedin/callback");
    const u = new URL(buildAuthorizeUrl(cfg, "STATE123"));
    expect(u.origin + u.pathname).toBe("https://www.linkedin.com/oauth/v2/authorization");
    expect(u.searchParams.get("state")).toBe("STATE123");
    expect(u.searchParams.get("scope")).toBe("openid profile r_member_postAnalytics");
    expect(u.searchParams.get("client_secret")).toBeNull();
  });
});

describe("LinkedIn API calls (mocked)", () => {
  const cfg = getLinkedInConfig({ LINKEDIN_CLIENT_ID: "id", LINKEDIN_CLIENT_SECRET: "sec", NEXT_PUBLIC_SITE_URL: "https://x.io" })!;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  it("exchanges a code for a token", async () => {
    const f = vi.fn().mockResolvedValue(json({ access_token: "T", expires_in: 100, scope: "a b" }));
    expect(await exchangeCode(cfg, "CODE", f as unknown as typeof fetch)).toEqual({ accessToken: "T", expiresInSec: 100, scope: "a b" });
    const body = (f.mock.calls[0]![1] as RequestInit).body as URLSearchParams;
    expect(body.get("grant_type")).toBe("authorization_code");
    expect(body.get("code")).toBe("CODE");
  });
  it("surfaces a rejected code without leaking the response", async () => {
    const f = vi.fn().mockResolvedValue(new Response("nope", { status: 400 }));
    await expect(exchangeCode(cfg, "bad", f as unknown as typeof fetch)).rejects.toBeInstanceOf(LinkedInError);
  });
  it("requests each metric with TOTAL aggregation, the version header and a Rest.li date range; missing stays null", async () => {
    const f = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("queryType=IMPRESSION")) return json({ elements: [{ count: 6400 }] });
      if (url.includes("queryType=MEMBERS_REACHED")) return json({ elements: [{ count: 4200 }] });
      if (url.includes("queryType=REACTION")) return json({ elements: [{ count: 0 }] });
      return json({ elements: [] }); // COMMENT, RESHARE: nothing returned
    });
    const t = await fetchMemberTotals(cfg, "TOKEN", { from: "2026-10-01", to: "2026-10-31" }, f as unknown as typeof fetch);
    expect(t).toEqual({ impressions: 6400, members_reached: 4200, reactions: 0, comments: null, reposts: null });
    const [url, init] = f.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("q=me&queryType=IMPRESSION&aggregation=TOTAL");
    expect(url).toContain("dateRange=(start:(year:2026,month:10,day:1),end:(year:2026,month:10,day:31))");
    expect(init.headers).toMatchObject({ authorization: "Bearer TOKEN", "linkedin-version": "202606", "x-restli-protocol-version": "2.0.0" });
    expect(f).toHaveBeenCalledTimes(5);
  });
  it("maps 401 / 403 / 429 to clear, actionable errors", async () => {
    for (const [status, re] of [[401, /expired/], [403, /isn’t approved/], [429, /rate limit/]] as const) {
      const f = vi.fn().mockResolvedValue(new Response("x", { status }));
      await expect(fetchMemberTotals(cfg, "T", { from: "2026-10-01", to: "2026-10-31" }, f as unknown as typeof fetch)).rejects.toThrow(re);
    }
  });
});
