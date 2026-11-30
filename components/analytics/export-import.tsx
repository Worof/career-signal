"use client";

import { useRef, useState } from "react";
import { FileSpreadsheet, Loader2 } from "lucide-react";
import { Alert } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { ReviewForm, type ReviewRow } from "./review-form";
import { confirmFileImportAction } from "@/app/(dashboard)/analytics/import/actions";
import type { ParsedExport } from "@/lib/linkedin/export-parser";

const n = (v: number | null) => (v === null ? null : v);

export function ExportImport() {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedExport | null>(null);
  const [nonce, setNonce] = useState(0);
  const [posts, setPosts] = useState<Array<ParsedExport["posts"][number] & { selected: boolean }>>([]);

  async function send(file: File) {
    setError(null);
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/imports/linkedin", { method: "POST", body: fd });
      const json = (await res.json().catch(() => ({}))) as { parsed?: ParsedExport; error?: string };
      if (!res.ok || !json.parsed) throw new Error(json.error ?? "The file couldn’t be read.");
      setParsed(json.parsed);
      setPosts(json.parsed.posts.map((p) => ({ ...p, selected: p.url !== null && p.impressions !== null })));
      setNonce((x) => x + 1);
    } catch (e) {
      setParsed(null);
      setError(e instanceof Error ? e.message : "The file couldn’t be read.");
    } finally {
      setBusy(false);
    }
  }

  const rows: ReviewRow[] = (parsed?.segments ?? []).map((s) => ({ dimension: s.dimension, name: s.name, percentage: s.percentage === null ? "" : String(s.percentage), count: s.member_count === null ? "" : String(s.member_count), estimated: s.estimated }));

  return (
    <div className="space-y-6">
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void send(f); }}
        className="flex flex-col items-center gap-3 rounded-lg border-2 border-dashed bg-card px-6 py-12 text-center">
        {busy ? <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden /> : <FileSpreadsheet className="h-8 w-8 text-muted-foreground" aria-hidden />}
        <p className="font-medium">{busy ? "Reading your file…" : "Drop your LinkedIn analytics export here"}</p>
        <p className="text-sm text-muted-foreground">.xlsx or .csv · up to 4 MB · the file itself is not stored</p>
        <input ref={input} id="export-file" type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" className="sr-only"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void send(f); e.target.value = ""; }} />
        <Button onClick={() => input.current?.click()} disabled={busy} aria-busy={busy}>Choose a file</Button>
      </div>

      {parsed ? (
        <div className="space-y-4">
          <Alert tone="info" title="What we found — please check it against LinkedIn">
            {parsed.detected.length ? <ul className="list-disc pl-5">{parsed.detected.map((d) => <li key={d}>{d}</li>)}</ul> : "Nothing recognisable yet."}
          </Alert>
          <ReviewForm
            key={nonce}
            action={confirmFileImportAction}
            confidence={null}
            warnings={parsed.warnings}
            rows={rows}
            posts={[]}
            submitLabel="Confirm and import"
            defaults={{
              source_type: "profile_analytics",
              reporting_period_start: parsed.period.start ?? "",
              reporting_period_end: parsed.period.end ?? "",
              impressions: n(parsed.metrics.impressions), members_reached: n(parsed.metrics.members_reached),
              reactions: n(parsed.metrics.reactions), comments: n(parsed.metrics.comments), reposts: n(parsed.metrics.reposts),
            }}
            extra={posts.length > 0 ? (
              <fieldset className="space-y-2 rounded-lg border p-4">
                <legend className="px-1 text-sm font-medium">Top posts in this export</legend>
                <p className="text-xs text-muted-foreground">Selected posts are added to Content Intelligence with their impressions. Posts you already have (same URL) are reused; an existing period is never overwritten.</p>
                <input type="hidden" name="post_count" value={posts.length} />
                {posts.map((p, i) => (
                  <label key={p.url ?? i} className="flex items-start gap-3 text-sm">
                    <input type="checkbox" className="mt-1 h-4 w-4" checked={p.selected} onChange={() => setPosts(posts.map((x, j) => (j === i ? { ...x, selected: !x.selected } : x)))} />
                    <input type="hidden" name={`post_sel_${i}`} value={p.selected ? "1" : "0"} />
                    <input type="hidden" name={`post_url_${i}`} value={p.url ?? ""} />
                    <input type="hidden" name={`post_date_${i}`} value={p.publishedAt ?? ""} />
                    <input type="hidden" name={`post_imp_${i}`} value={p.impressions ?? ""} />
                    <span className="min-w-0"><span className="block truncate font-medium">{p.url}</span>
                      <span className="text-xs text-muted-foreground">{p.publishedAt ?? "date unknown"} · {p.impressions?.toLocaleString("en-US") ?? "—"} impressions</span></span>
                  </label>
                ))}
              </fieldset>
            ) : null}
          />
        </div>
      ) : null}
    </div>
  );
}
