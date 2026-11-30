import { parseCsv, parseLinkedInExport, type ParsedExport, type Sheets } from "./export-parser";

export const MAX_IMPORT_BYTES = 4 * 1024 * 1024;

export type FileKind = "xlsx" | "csv";

/** Decides by content, not by the client-supplied name or MIME type. XLSX is a ZIP ("PK\x03\x04"). */
export function sniffFileKind(bytes: Uint8Array): FileKind | null {
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return "xlsx";
  const head = bytes.slice(0, 2048);
  if (head.includes(0)) return null; // binary that isn't a zip
  return "csv";
}

export async function readExportFile(bytes: Uint8Array): Promise<{ ok: true; parsed: ParsedExport } | { ok: false; error: string }> {
  if (bytes.length === 0) return { ok: false, error: "The file is empty." };
  if (bytes.length > MAX_IMPORT_BYTES) return { ok: false, error: "The file is larger than 4 MB." };
  const kind = sniffFileKind(bytes);
  if (!kind) return { ok: false, error: "That doesn’t look like an .xlsx or .csv file." };

  try {
    let sheets: Sheets;
    if (kind === "csv") {
      sheets = { csv: parseCsv(new TextDecoder("utf-8").decode(bytes)) };
    } else {
      const { default: readXlsxFile } = await import("read-excel-file/node");
      const all = await readXlsxFile(Buffer.from(bytes));
      sheets = {};
      for (const s of all.slice(0, 20)) sheets[s.sheet] = (s.data as Sheets[string]).slice(0, 5000);
    }
    return { ok: true, parsed: parseLinkedInExport(sheets) };
  } catch {
    return { ok: false, error: "The file couldn’t be read. Export it again from LinkedIn and retry." };
  }
}
