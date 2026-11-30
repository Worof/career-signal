import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getUserOrNull } from "@/lib/auth";
import { encryptToken } from "@/lib/crypto/token";
import { exchangeCode, getLinkedInConfig, isLinkedInApiEnabled, LinkedInError } from "@/lib/integrations/linkedin";

export const runtime = "nodejs";

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const done = (status: string) => {
    const res = NextResponse.redirect(`${origin}/settings?linkedin=${status}`);
    res.cookies.set("li_oauth_state", "", { path: "/api/linkedin", maxAge: 0 });
    return res;
  };

  const ctx = await getUserOrNull();
  if (!ctx) return NextResponse.redirect(`${origin}/login?next=/settings`);
  const cfg = getLinkedInConfig();
  if (!isLinkedInApiEnabled() || !cfg) return done("disabled");
  if (searchParams.get("error")) return done("denied"); // user cancelled or LinkedIn refused the scope

  const state = searchParams.get("state") ?? "";
  const cookie = request.cookies.get("li_oauth_state")?.value ?? "";
  const code = searchParams.get("code");
  if (!code || !state || !cookie || !same(state, cookie)) return done("error");

  try {
    const token = await exchangeCode(cfg, code);
    const { error } = await ctx.supabase.from("linkedin_connections").upsert(
      {
        user_id: ctx.user.id,
        access_token_enc: encryptToken(token.accessToken),
        expires_at: new Date(Date.now() + token.expiresInSec * 1000).toISOString(),
        scope: token.scope,
      },
      { onConflict: "user_id" },
    );
    return done(error ? "error" : "connected");
  } catch (e) {
    return done(e instanceof LinkedInError ? "error" : "error");
  }
}
