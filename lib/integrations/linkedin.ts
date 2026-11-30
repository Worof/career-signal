/**
 * OFFICIAL LinkedIn integration — Member Post Analytics API (part of LinkedIn's Community Management API).
 *
 * What this can and cannot do (as documented by LinkedIn):
 *  ✅ Aggregated post metrics for the signed-in member: IMPRESSION, MEMBERS_REACHED, REACTION, COMMENT, RESHARE.
 *  ❌ Profile views, search appearances and audience demographics are NOT exposed for personal profiles.
 *     Get those from LinkedIn's own Analytics → Export file (Import LinkedIn export page).
 *  🔒 Access is granted by LinkedIn: your developer app must be approved for the Community Management API and the
 *     `r_member_postAnalytics` scope. Until then this stays disabled and the rest of the app is unaffected.
 *
 * No scraping, cookies or hidden endpoints — only OAuth 3-legged consent by the member.
 * NOTE: request/response details below follow LinkedIn's published docs and have NOT been exercised against a live,
 * approved app (the author has no approval yet). Treat the first live run as a test.
 */

export const LINKEDIN_SCOPES = ["openid", "profile", "r_member_postAnalytics"] as const;
export const MEMBER_METRICS = ["IMPRESSION", "MEMBERS_REACHED", "REACTION", "COMMENT", "RESHARE"] as const;
export type MemberMetric = (typeof MEMBER_METRICS)[number];

type Env = Record<string, string | undefined>;

export interface LinkedInConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  apiVersion: string;
}

export function getLinkedInConfig(env: Env = process.env): LinkedInConfig | null {
  const clientId = env.LINKEDIN_CLIENT_ID;
  const clientSecret = env.LINKEDIN_CLIENT_SECRET;
  const site = env.NEXT_PUBLIC_SITE_URL;
  if (!clientId || !clientSecret || !site) return null;
  return {
    clientId,
    clientSecret,
    redirectUri: `${site.replace(/\/+$/, "")}/api/linkedin/callback`,
    apiVersion: env.LINKEDIN_API_VERSION || "202606", // YYYYMM; LinkedIn retires old versions, so this is overridable
  };
}

/** Enabled only when explicitly switched on AND fully configured (incl. the token encryption key). */
export function isLinkedInApiEnabled(env: Env = process.env): boolean {
  return env.LINKEDIN_API_ENABLED === "true" && getLinkedInConfig(env) !== null && Boolean(env.TOKEN_ENCRYPTION_KEY);
}

export function buildAuthorizeUrl(cfg: LinkedInConfig, state: string): string {
  const u = new URL("https://www.linkedin.com/oauth/v2/authorization");
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", cfg.clientId);
  u.searchParams.set("redirect_uri", cfg.redirectUri);
  u.searchParams.set("state", state);
  u.searchParams.set("scope", LINKEDIN_SCOPES.join(" "));
  return u.toString();
}

export class LinkedInError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "LinkedInError";
  }
}

export async function exchangeCode(cfg: LinkedInConfig, code: string, fetchImpl: typeof fetch = fetch): Promise<{ accessToken: string; expiresInSec: number; scope: string | null }> {
  const res = await fetchImpl("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: cfg.redirectUri, client_id: cfg.clientId, client_secret: cfg.clientSecret }),
  });
  if (!res.ok) throw new LinkedInError("LinkedIn rejected the authorisation code.", res.status);
  const json = (await res.json()) as { access_token?: string; expires_in?: number; scope?: string };
  if (!json.access_token) throw new LinkedInError("LinkedIn returned no access token.");
  return { accessToken: json.access_token, expiresInSec: json.expires_in ?? 5_184_000, scope: json.scope ?? null };
}

const rest = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `(year:${y},month:${m},day:${d})`;
};

export interface MemberTotals {
  impressions: number | null;
  members_reached: number | null;
  reactions: number | null;
  comments: number | null;
  reposts: number | null;
}

/** One request per metric (MEMBERS_REACHED supports TOTAL aggregation only). A metric LinkedIn didn't return stays null — never 0. */
export async function fetchMemberTotals(
  cfg: Pick<LinkedInConfig, "apiVersion">,
  accessToken: string,
  range: { from: string; to: string },
  fetchImpl: typeof fetch = fetch,
): Promise<MemberTotals> {
  const out: Record<MemberMetric, number | null> = { IMPRESSION: null, MEMBERS_REACHED: null, REACTION: null, COMMENT: null, RESHARE: null };

  for (const metric of MEMBER_METRICS) {
    const url =
      `https://api.linkedin.com/rest/memberCreatorPostAnalytics?q=me&queryType=${metric}&aggregation=TOTAL` +
      `&dateRange=(start:${rest(range.from)},end:${rest(range.to)})`;
    const res = await fetchImpl(url, {
      headers: { authorization: `Bearer ${accessToken}`, "x-restli-protocol-version": "2.0.0", "linkedin-version": cfg.apiVersion, accept: "application/json" },
    });
    if (res.status === 401) throw new LinkedInError("Your LinkedIn connection expired. Reconnect to continue.", 401);
    if (res.status === 403) throw new LinkedInError("LinkedIn denied access: this app isn’t approved for the Member Post Analytics API (r_member_postAnalytics).", 403);
    if (res.status === 429) throw new LinkedInError("LinkedIn rate limit reached. Try again later.", 429);
    if (!res.ok) throw new LinkedInError(`LinkedIn returned HTTP ${res.status}.`, res.status);
    const json = (await res.json()) as { elements?: Array<{ count?: number }> };
    const count = json.elements?.find((e) => typeof e.count === "number")?.count;
    out[metric] = typeof count === "number" ? count : null;
  }
  return { impressions: out.IMPRESSION, members_reached: out.MEMBERS_REACHED, reactions: out.REACTION, comments: out.COMMENT, reposts: out.RESHARE };
}
