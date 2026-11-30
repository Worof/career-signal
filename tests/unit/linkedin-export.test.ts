// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCsv, parseLinkedInExport, toISODate, toNumber, type Sheets } from "@/lib/linkedin/export-parser";
import { readExportFile, sniffFileKind } from "@/lib/linkedin/read-file";

describe("cell helpers", () => {
  it("parses numbers with thousands separators, rejects text", () => {
    expect(toNumber("1,234")).toBe(1234);
    expect(toNumber(7)).toBe(7);
    expect(toNumber("n/a")).toBeNull();
    expect(toNumber(null)).toBeNull();
  });
  it("parses LinkedIn's US dates, D/M when unambiguous, ISO, and month names", () => {
    expect(toISODate("10/1/2026")).toBe("2026-10-01");
    expect(toISODate("25/10/2026")).toBe("2026-10-25");
    expect(toISODate("2026-10-31")).toBe("2026-10-31");
    expect(toISODate("Oct 5, 2026")).toBe("2026-10-05");
    expect(toISODate(new Date(Date.UTC(2026, 9, 9)))).toBe("2026-10-09");
    expect(toISODate("31/31/2026")).toBeNull();
  });
});

describe("parseLinkedInExport (synthetic layouts)", () => {
  it("reads labelled totals and the period range", () => {
    const r = parseLinkedInExport({ DISCOVERY: [["Overall Performance", "Oct 1, 2026 - Oct 31, 2026"], ["Impressions", "6,400"], ["Members reached", 4200]] });
    expect(r.metrics.impressions).toBe(6400);
    expect(r.metrics.members_reached).toBe(4200);
    expect(r.period).toEqual({ start: "2026-10-01", end: "2026-10-31" });
  });
  it("derives totals and period from a daily table when no summary exists", () => {
    const r = parseLinkedInExport({ E: [["Date", "Impressions", "Engagements"], ["10/1/2026", 100, 5], ["10/2/2026", 50, 1]] });
    expect(r.metrics.impressions).toBe(150);
    expect(r.metrics.engagements).toBe(6);
    expect(r.period).toEqual({ start: "2026-10-01", end: "2026-10-02" });
    expect(r.warnings.join(" ")).toMatch(/reactions\/comments\/reposts/);
  });
  it("keeps the summary value and warns when daily rows disagree", () => {
    const r = parseLinkedInExport({ A: [["Impressions", 1000]], B: [["Date", "Impressions"], ["10/1/2026", 10]] });
    expect(r.metrics.impressions).toBe(1000);
    expect(r.warnings.join(" ")).toMatch(/add up to 10/);
  });
  it("never invents values: an unrelated sheet yields nulls and a clear warning", () => {
    const r = parseLinkedInExport({ S: [["Name", "Age"], ["Ann", 30]] });
    expect(r.metrics.impressions).toBeNull();
    expect(r.segments).toEqual([]);
    expect(r.warnings.join(" ")).toMatch(/Nothing recognisable/);
  });
  it("converts fraction percentages per category, handles '<1%', and ignores company size", () => {
    const s: Sheets = { D: [["Category", "Value", "Percentage"], ["Job titles", "Recruiter", 0.14], ["Job titles", "Engineer", 0.1], ["Companies", "Acme", "<1%"], ["Company size", "11-50", 0.2], ["Locations", "Cairo", "35%"]] };
    const r = parseLinkedInExport(s);
    const get = (n: string) => r.segments.find((x) => x.name === n)!;
    expect(get("Recruiter").percentage).toBe(14);
    expect(get("Acme")).toMatchObject({ percentage: 0.5, estimated: true, dimension: "company" });
    expect(get("Cairo").percentage).toBe(35);
    expect(r.segments.some((x) => x.name === "11-50")).toBe(false);
    expect(r.warnings.join(" ")).toMatch(/converted to percent/);
    expect(r.warnings.join(" ")).toMatch(/Skipped categories/);
  });
  it("does not misread already-percent numbers as fractions", () => {
    const r = parseLinkedInExport({ D: [["Category", "Value", "Percentage"], ["Industries", "Tech", 38], ["Industries", "Marketing", 14]] });
    expect(r.segments.map((x) => x.percentage)).toEqual([38, 14]);
  });
  it("merges side-by-side top-post tables by URL", () => {
    const r = parseLinkedInExport({ T: [["Post URL", "Post publish date", "Engagements", null, "Post URL", "Post publish date", "Impressions"], ["u1", "10/9/2026", 40, null, "u1", "10/9/2026", 2800]] });
    expect(r.posts).toEqual([{ url: "u1", publishedAt: "2026-10-09", impressions: 2800, engagements: 40 }]);
  });
});

describe("real .xlsx round trip (fixture written with openpyxl)", () => {
  const bytes = new Uint8Array(readFileSync("tests/fixtures/linkedin-export.xlsx"));
  it("is recognised as xlsx by content", () => expect(sniffFileKind(bytes)).toBe("xlsx"));
  it("parses metrics, period, posts and demographics", async () => {
    const res = await readExportFile(bytes);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const p = res.parsed;
    expect(p.metrics).toMatchObject({ impressions: 6400, members_reached: 4200, engagements: 37 });
    expect(p.period).toEqual({ start: "2026-10-01", end: "2026-10-31" });
    expect(p.posts).toHaveLength(2);
    expect(p.posts[0]).toMatchObject({ publishedAt: "2026-10-09", impressions: 2800, engagements: 40 });
    const by = (d: string) => p.segments.filter((s) => s.dimension === d);
    expect(by("job_title").map((s) => [s.name, s.percentage])).toEqual([["Data Scientist", 18], ["Recruiter", 14], ["Marketing Manager", 10]]);
    expect(by("location")[0]?.percentage).toBe(30);
    expect(by("company")[0]).toMatchObject({ name: "Acme AI", estimated: true });
    expect(p.segments.some((s) => s.name.includes("employees"))).toBe(false);
  });
});

describe("file validation", () => {
  it("parses quoted CSV", () => {
    expect(parseCsv('Category,Value,Percentage\r\n"Job titles","Eng, Sr",12%\n')).toEqual([["Category", "Value", "Percentage"], ["Job titles", "Eng, Sr", "12%"]]);
  });
  it("reads a CSV export end to end", async () => {
    const csv = new TextEncoder().encode("Category,Value,Percentage\nJob titles,Recruiter,12%\n");
    const res = await readExportFile(csv);
    expect(res.ok && res.parsed.segments[0]).toMatchObject({ dimension: "job_title", name: "Recruiter", percentage: 12 });
  });
  it("rejects empty, binary and oversized input", async () => {
    expect((await readExportFile(new Uint8Array())).ok).toBe(false);
    expect((await readExportFile(new Uint8Array([1, 0, 2, 0, 3]))).ok).toBe(false);
    expect((await readExportFile(new Uint8Array(4 * 1024 * 1024 + 1))).ok).toBe(false);
  });
  it("fails gracefully on a corrupt zip", async () => {
    const res = await readExportFile(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 9, 9, 9, 9]));
    expect(res).toEqual({ ok: false, error: expect.stringMatching(/couldn’t be read/) });
  });
});
