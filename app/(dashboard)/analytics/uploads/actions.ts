"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { UPLOADS_BUCKET } from "@/lib/constants";
import { fdObject, importReviewed, readSegments } from "@/lib/services/import.service";
import { deleteUploadFully, getUpload, processUpload } from "@/lib/services/upload.service";
import { dbErrorMessage, fail, succeed, type ActionState } from "@/lib/utils/action-state";
import { uuid } from "@/lib/validations/common";

const refresh = () => revalidatePath("/", "layout");

/**
 * Confirms a reviewed extraction. Nothing is imported until the user submits this form,
 * and each upload can be imported exactly once.
 */
export async function confirmImportAction(jobId: string, _prev: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, user } = await requireUser();
  if (!uuid.safeParse(jobId).success) return fail("Invalid upload.");
  const job = await getUpload(supabase, jobId);
  if (!job) return fail("Upload not found.");
  if (job.processing_status === "completed") return fail("This upload has already been imported.");

  const raw = fdObject(fd);
  const seg = readSegments(fd);
  if (seg.error) return fail(seg.error);

  const res = await importReviewed(supabase, user.id, raw, seg.rows, { dataSource: "screenshot", jobId: job.id });
  if (!res.ok) return res.state;

  await supabase.from("upload_jobs").update({ processing_status: "completed", source_type: String(raw.source_type) }).eq("id", job.id);
  refresh();
  redirect(res.redirectTo);
}

export async function deleteUploadAction(id: string, redirectTo?: string): Promise<ActionState> {
  const { supabase } = await requireUser();
  if (!uuid.safeParse(id).success) return fail("Invalid upload.");
  const job = await getUpload(supabase, id);
  if (!job) return fail("Upload not found.");
  const res = await deleteUploadFully(supabase, job);
  if (res.error) return fail(dbErrorMessage(res.error));
  refresh();
  if (redirectTo) redirect(redirectTo);
  return succeed("Upload and file deleted.");
}

export async function retryUploadAction(id: string): Promise<ActionState> {
  const { supabase } = await requireUser();
  if (!uuid.safeParse(id).success) return fail("Invalid upload.");
  const job = await getUpload(supabase, id);
  if (!job) return fail("Upload not found.");
  if (job.processing_status === "completed") return fail("This upload has already been imported.");
  const file = await supabase.storage.from(UPLOADS_BUCKET).download(job.storage_path);
  if (file.error || !file.data) return fail("Could not read the stored file.");
  const res = await processUpload(supabase, job, new Uint8Array(await file.data.arrayBuffer()));
  refresh();
  return res.status === "failed" ? fail(res.error ?? "Extraction failed again.") : succeed("Extraction finished. Review the values below.");
}
