import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { DIMENSIONS } from "@/lib/constants";
import { createSnapshot, deleteSnapshot } from "@/lib/services/analytics.service";
import { createPost, savePostMetrics } from "@/lib/services/content.service";
import { dbErrorMessage, fail, parseWith, type ActionState } from "@/lib/utils/action-state";
import { snapshotSchema } from "@/lib/validations/analytics";
import { postMetricSchema } from "@/lib/validations/content";

const segmentRowSchema = z.object({
  dimension: z.enum(DIMENSIONS),
  segment_name: z.string().trim().min(1).max(200),
  percentage: z.number().min(0).max(100).nullable(),
  member_count: z.number().int().min(0).nullable(),
  is_estimated: z.boolean().default(false),
});
export type SegmentRow = z.infer<typeof segmentRowSchema>;

/** FormData → string-only object. */
export function fdObject(fd: FormData): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string") o[k] = v;
  return o;
}

/** Collects seg_*_N fields into rows. Rows without a name are ignored; bad rows are reported. */
export function readSegments(fd: FormData): { rows: SegmentRow[]; error?: string } {
  const count = Math.min(Number(fd.get("seg_count") ?? 0) || 0, 200);
  const rows: SegmentRow[] = [];
  for (let i = 0; i < count; i++) {
    const name = String(fd.get(`seg_name_${i}`) ?? "").trim();
    if (!name) continue;
    const pct = String(fd.get(`seg_pct_${i}`) ?? "").trim();
    const cnt = String(fd.get(`seg_count_${i}`) ?? "").trim();
    const r = segmentRowSchema.safeParse({
      dimension: fd.get(`seg_dim_${i}`),
      segment_name: name,
      percentage: pct === "" ? null : Number(pct),
      member_count: cnt === "" ? null : Number(cnt),
      is_estimated: fd.get(`seg_est_${i}`) === "1",
    });
    if (!r.success) return { rows: [], error: `Audience row ${i + 1} (“${name}”) has an invalid value.` };
    if (r.data.percentage === null && r.data.member_count === null) return { rows: [], error: `Audience row ${i + 1} (“${name}”) needs a percentage or a count.` };
    rows.push(r.data);
  }
  return { rows };
}

export type ImportResult = { ok: true; redirectTo: string; notes: string[] } | { ok: false; state: ActionState };

/**
 * Persists a REVIEWED import (screenshot or file). Shared so both paths validate identically.
 * Multi-step writes are compensated: a snapshot is removed again if its segments fail to save.
 */
export async function importReviewed(
  supabase: SupabaseClient,
  userId: string,
  raw: Record<string, unknown>,
  segments: SegmentRow[],
  opts: { dataSource: "screenshot" | "csv"; jobId?: string },
): Promise<ImportResult> {
  const notes: string[] = [];

  if (raw.source_type === "post_analytics") {
    const parsed = parseWith(postMetricSchema, { ...raw, post_id: raw.post_id || "00000000-0000-4000-8000-000000000000" });
    if (!parsed.ok) return { ok: false, state: parsed.state };
    let postId = String(raw.post_id ?? "");
    if (!postId) {
      const title = String(raw.new_post_title ?? "").trim();
      if (!title) return { ok: false, state: fail("Choose the post these metrics belong to, or enter a title for a new post.") };
      const created = await createPost(supabase, userId, { title, post_url: null, post_text: null, content_type: "text", topics: [], published_at: null });
      if (created.error || !created.data) return { ok: false, state: fail(dbErrorMessage(created.error)) };
      postId = (created.data as { id: string }).id;
    }
    const metrics = await savePostMetrics(supabase, userId, { ...parsed.data, post_id: postId }, opts.dataSource === "screenshot" ? "screenshot" : "manual");
    if (metrics.error) return { ok: false, state: fail(dbErrorMessage(metrics.error)) };
    if (segments.length > 0) {
      const ins = await supabase.from("audience_segments").insert(segments.map((s) => ({ ...s, user_id: userId, post_id: postId, data_source: opts.dataSource })));
      if (ins.error) return { ok: false, state: fail(dbErrorMessage(ins.error)) };
    }
    return { ok: true, redirectTo: `/content/${postId}`, notes };
  }

  const parsed = parseWith(snapshotSchema, raw);
  if (!parsed.ok) return { ok: false, state: parsed.state };
  const snap = await createSnapshot(supabase, userId, parsed.data, { dataSource: opts.dataSource, uploadJobId: opts.jobId ?? null });
  if (snap.error || !snap.data) return { ok: false, state: fail(dbErrorMessage(snap.error)) };
  const snapshotId = (snap.data as { id: string }).id;
  if (segments.length > 0) {
    const ins = await supabase.from("audience_segments").insert(segments.map((s) => ({ ...s, user_id: userId, analytics_snapshot_id: snapshotId, data_source: opts.dataSource })));
    if (ins.error) {
      await deleteSnapshot(supabase, snapshotId);
      return { ok: false, state: fail(dbErrorMessage(ins.error)) };
    }
  }
  return { ok: true, redirectTo: `/analytics/${snapshotId}?created=1`, notes };
}

/** Top posts from a LinkedIn export: reuse a post with the same URL, otherwise create it, then record its metrics. */
export async function importExportPosts(supabase: SupabaseClient, userId: string, fd: FormData, period: { start: string; end: string }): Promise<{ imported: number; skipped: number }> {
  const count = Math.min(Number(fd.get("post_count") ?? 0) || 0, 100);
  let imported = 0, skipped = 0;
  for (let i = 0; i < count; i++) {
    if (fd.get(`post_sel_${i}`) !== "1") continue;
    const url = String(fd.get(`post_url_${i}`) ?? "").trim();
    const date = String(fd.get(`post_date_${i}`) ?? "").trim();
    const imp = Number(fd.get(`post_imp_${i}`));
    if (!/^https?:\/\//i.test(url) || !Number.isFinite(imp) || imp < 0) { skipped++; continue; }

    const existing = await supabase.from("posts").select("id").eq("post_url", url).maybeSingle();
    let postId = (existing.data as { id: string } | null)?.id;
    if (!postId) {
      const title = `LinkedIn post${/^\d{4}-\d{2}-\d{2}$/.test(date) ? ` · ${date}` : ""}`;
      const created = await createPost(supabase, userId, {
        title, post_url: url, post_text: null, content_type: "text", topics: [], published_at: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
      });
      if (created.error || !created.data) { skipped++; continue; }
      postId = (created.data as { id: string }).id;
    }
    const start = /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= period.end ? date : period.start;
    const m = await savePostMetrics(supabase, userId, { post_id: postId, reporting_period_start: start, reporting_period_end: period.end, impressions: Math.round(imp), reactions: null, comments: null, reposts: null, clicks: null, profile_activity: null }, "manual");
    if (m.error) skipped++; else imported++; // duplicate period for the same post is skipped, never overwritten
  }
  return { imported, skipped };
}
