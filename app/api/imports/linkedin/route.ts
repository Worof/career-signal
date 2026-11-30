import { NextResponse } from "next/server";
import { getUserOrNull } from "@/lib/auth";
import { MAX_IMPORT_BYTES, readExportFile } from "@/lib/linkedin/read-file";

export const runtime = "nodejs";
export const maxDuration = 30;

/** Parses a LinkedIn analytics export and returns what it found for REVIEW. Nothing is saved and the file is not stored. */
export async function POST(request: Request) {
  const ctx = await getUserOrNull();
  if (!ctx) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid upload." }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "No file received." }, { status: 400 });
  if (file.size > MAX_IMPORT_BYTES) return NextResponse.json({ error: "The file is larger than 4 MB." }, { status: 413 });

  const result = await readExportFile(new Uint8Array(await file.arrayBuffer()));
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 415 });
  return NextResponse.json({ parsed: result.parsed });
}
