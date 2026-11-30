"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { fdObject, importExportPosts, importReviewed, readSegments } from "@/lib/services/import.service";
import { fail, type ActionState } from "@/lib/utils/action-state";

/** Confirms a reviewed LinkedIn analytics-export import. The file itself is never stored — only the values the user confirmed. */
export async function confirmFileImportAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, user } = await requireUser();
  const raw = fdObject(fd);
  const seg = readSegments(fd);
  if (seg.error) return fail(seg.error);

  const res = await importReviewed(supabase, user.id, raw, seg.rows, { dataSource: "csv" });
  if (!res.ok) return res.state;

  const start = String(raw.reporting_period_start ?? "");
  const end = String(raw.reporting_period_end ?? "");
  const posts = /^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end) ? await importExportPosts(supabase, user.id, fd, { start, end }) : { imported: 0, skipped: 0 };

  revalidatePath("/", "layout");
  redirect(`${res.redirectTo}${res.redirectTo.includes("?") ? "&" : "?"}posts=${posts.imported}`);
}
