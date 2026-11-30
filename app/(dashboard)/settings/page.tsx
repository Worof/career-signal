import type { Metadata } from "next";
import Link from "next/link";
import { AvatarForm, DeleteAccount, LinkedInSync, ProfileForm, ScoringForm } from "@/components/forms/settings-forms";
import { isLinkedInApiEnabled } from "@/lib/integrations/linkedin";
import { Alert } from "@/components/ui/misc";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, PageHeader } from "@/components/ui/misc";
import { describeAI } from "@/lib/ai";
import { requireUser } from "@/lib/auth";
import { sanitizeWeights } from "@/lib/calculations/audience-fit";
import { getGoal, getPreferences, getProfile } from "@/lib/services/goals.service";
import { formatSynonyms } from "@/lib/validations/goals";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ linkedin?: string }> }) {
  const sp = await searchParams;
  const ai = describeAI();
  const { supabase, user } = await requireUser();
  const [profile, goal, prefs] = await Promise.all([getProfile(supabase, user.id), getGoal(supabase, user.id), getPreferences(supabase, user.id)]);
  const liEnabled = isLinkedInApiEnabled();
  const { data: liConn } = liEnabled ? await supabase.from("linkedin_connections").select("expires_at, last_synced_at").eq("user_id", user.id).maybeSingle() : { data: null };
  const conn = liConn as { expires_at: string; last_synced_at: string | null } | null;
  const connected = Boolean(conn && Date.parse(conn.expires_at) > Date.now());
  const today = new Date().toISOString().slice(0, 10);
  const monthAgo = new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10);
  const goalList = (label: string, v: string[] | undefined) => (
    <div><dt className="text-sm font-medium">{label}</dt><dd className="mt-1 flex flex-wrap gap-1.5">{v?.length ? v.map((x) => <Badge key={x} tone="primary">{x}</Badge>) : <span className="text-sm text-muted-foreground">Not set</span>}</dd></div>
  );

  return (
    <>
      <PageHeader title="Settings" />
      <div className="space-y-6">
        <Card><CardHeader><CardTitle>Profile</CardTitle><CardDescription>{user.email}</CardDescription></CardHeader><CardContent className="space-y-6">
          <ProfileForm fullName={profile?.full_name ?? ""} timezone={profile?.timezone ?? "UTC"} period={prefs?.preferred_reporting_period ?? "30d"} />
          <AvatarForm hasAvatar={Boolean(profile?.avatar_url)} />
        </CardContent></Card>

        <Card><CardHeader className="flex-row items-start justify-between space-y-0"><div className="space-y-1"><CardTitle>Career objectives & targets</CardTitle><CardDescription>The reference point for your Audience Fit Score.</CardDescription></div>
          <Link href="/onboarding?edit=1" className={buttonVariants({ variant: "outline", size: "sm" })}>Edit</Link></CardHeader>
          <CardContent><dl className="grid gap-4 sm:grid-cols-2">{goalList("Job titles", goal?.target_job_titles)}{goalList("Industries", goal?.target_industries)}{goalList("Companies", goal?.target_companies)}{goalList("Seniority", goal?.target_seniority)}{goalList("Locations", goal?.target_locations)}</dl></CardContent></Card>

        <Card><CardHeader><CardTitle>Audience Fit scoring</CardTitle><CardDescription>Adjust how much each dimension counts and teach the matcher your synonyms.</CardDescription></CardHeader>
          <CardContent><ScoringForm weights={sanitizeWeights(goal?.scoring_weights)} synonymsText={formatSynonyms(goal?.synonyms ?? {})} /></CardContent></Card>

        <Card><CardHeader><CardTitle>LinkedIn data</CardTitle><CardDescription>Real numbers, no scraping. Two routes:</CardDescription></CardHeader>
          <CardContent className="space-y-4 text-sm">
            {sp.linkedin === "connected" ? <Alert tone="success">LinkedIn connected.</Alert> : null}
            {sp.linkedin === "denied" ? <Alert tone="warning">LinkedIn access was not granted.</Alert> : null}
            {sp.linkedin === "error" ? <Alert tone="error">The LinkedIn connection failed. Please try again.</Alert> : null}
            <div><p className="font-medium">1. Import LinkedIn’s analytics export <Badge tone="positive">available</Badge></p>
              <p className="mt-1 text-muted-foreground">Includes impressions, top posts <em>and audience demographics</em>, which LinkedIn’s API doesn’t provide for personal profiles.</p>
              <Link href="/analytics/import" className={buttonVariants({ variant: "outline", size: "sm", className: "mt-2" })}>Import export file</Link></div>
            <div className="border-t pt-4"><p className="font-medium">2. Official LinkedIn API (Member Post Analytics) <Badge tone={connected ? "positive" : "neutral"}>{connected ? "connected" : liEnabled ? "not connected" : "not enabled"}</Badge></p>
              {!liEnabled ? <p className="mt-1 text-muted-foreground">Needs LinkedIn to approve your developer app for the Community Management API (scope <code>r_member_postAnalytics</code>). Setup steps are in the README.</p>
                : connected ? <div className="mt-2"><LinkedInSync defaultFrom={monthAgo} defaultTo={today} lastSynced={conn?.last_synced_at ?? null} /></div>
                : <a href="/api/linkedin/connect" className={buttonVariants({ size: "sm", className: "mt-2" })}>Connect LinkedIn</a>}
            </div>
          </CardContent></Card>

        <Card><CardHeader><CardTitle>Integrations</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
          <p className="flex flex-wrap items-center gap-2">AI providers <Badge tone={ai.configured ? "positive" : "neutral"}>{ai.configured ? "configured" : "not configured"}</Badge>{ai.providers.map((n) => <Badge key={n} tone="outline">{n}</Badge>)}</p>
          {ai.configured && !ai.vision ? <p className="text-xs text-muted-foreground">No image-capable provider: screenshot extraction is off. Add a free Gemini key to enable it.</p> : null}
          <p className="text-xs text-muted-foreground">AI runs inside your Vercel deployment and calls the provider’s cloud API — nothing depends on your own computer.</p>
          <p className="text-xs text-muted-foreground">CareerSignal never scrapes LinkedIn. Data comes from what you enter or upload.</p></CardContent></Card>

        <Card className="border-negative/30"><CardHeader><CardTitle>Danger zone</CardTitle><CardDescription>Permanently delete your account and everything in it.</CardDescription></CardHeader>
          <CardContent><DeleteAccount email={user.email ?? ""} enabled={Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY)} /></CardContent></Card>
      </div>
    </>
  );
}
