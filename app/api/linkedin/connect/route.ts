import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { getUserOrNull } from "@/lib/auth";
import { buildAuthorizeUrl, getLinkedInConfig, isLinkedInApiEnabled } from "@/lib/integrations/linkedin";

export const runtime = "nodejs";

/** Starts LinkedIn's 3-legged OAuth. A random `state` is bound to this browser by an httpOnly cookie (CSRF protection). */
export async function GET(request: Request) {
  const origin = new URL(request.url).origin;
  const ctx = await getUserOrNull();
  if (!ctx) return NextResponse.redirect(`${origin}/login?next=/settings`);
  const cfg = getLinkedInConfig();
  if (!isLinkedInApiEnabled() || !cfg) return NextResponse.redirect(`${origin}/settings?linkedin=disabled`);

  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(buildAuthorizeUrl(cfg, state));
  res.cookies.set("li_oauth_state", state, { httpOnly: true, secure: origin.startsWith("https"), sameSite: "lax", path: "/api/linkedin", maxAge: 600 });
  return res;
}
