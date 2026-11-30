import type { Metadata } from "next";
import Link from "next/link";
import { ExportImport } from "@/components/analytics/export-import";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";

export const metadata: Metadata = { title: "Import LinkedIn export" };

export default function ImportPage() {
  return (
    <>
      <PageHeader title="Import your LinkedIn analytics" description="Real numbers straight from LinkedIn — including the audience demographics that no public API provides." actions={<Link href="/analytics/new" className="text-sm text-primary hover:underline">Enter numbers manually instead →</Link>} />
      <Card className="mb-6">
        <CardHeader><CardTitle>How to get the file</CardTitle><CardDescription>This is LinkedIn’s own export, so it is allowed and nothing is scraped.</CardDescription></CardHeader>
        <CardContent>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm">
            <li>On LinkedIn, open your profile and choose <strong>Analytics</strong> (Content performance or Post impressions).</li>
            <li>Pick the date range you want (for example the last 30 days).</li>
            <li>Click <strong>Export</strong> (top right) to download an <code>.xlsx</code> file.</li>
            <li>Drop it below. You review every value before anything is saved.</li>
          </ol>
          <p className="mt-3 text-xs text-muted-foreground">The export’s layout differs between accounts and changes over time, so CareerSignal looks for recognisable tables and shows you exactly what it found. If something is missed, correct it in the review form or tell us.</p>
        </CardContent>
      </Card>
      <ExportImport />
    </>
  );
}
