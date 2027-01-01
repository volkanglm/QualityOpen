import { describe, it, expect, vi, beforeEach } from "vitest";
import * as XLSX from "xlsx";
import type { Language } from "@/types";

const files: { path: string; data: Uint8Array }[] = [];
vi.mock("@tauri-apps/plugin-dialog", () => ({
  save: async (o: { defaultPath: string }) => o.defaultPath,
}));
vi.mock("@tauri-apps/plugin-fs", () => ({
  writeFile: async (path: string, data: Uint8Array) => void files.push({ path, data }),
}));

import { exportCSV, exportExcel, exportWordAPA7, type ExportPayload } from "@/lib/exportData";
import { exportMemberCheckHTML } from "@/lib/exportUtils";
import { codeSynthesisPrompt, qmarsSynthesisPrompt } from "@/lib/ai/synthesisPrompts";

const AT = new Date("2026-03-05T12:00:00").getTime();

function payload(language: Language): ExportPayload {
  return {
    project: { id: "p", name: "Cafe {codes} $& Study" },
    documents: [{ id: "d", projectId: "p", name: "Interview <1>", type: "interview", content: "I felt calm. But not always.", wordCount: 6 }],
    codes: [
      { id: "c1", projectId: "p", name: "Calm", color: "#ff0000", description: "Feeling calm" },
      { id: "c2", projectId: "p", name: "Deep", color: "#00ff00", parentId: "c1" },
    ],
    segments: [
      { id: "s1", projectId: "p", documentId: "d", codeIds: ["c1"], text: "I felt calm.", start: 0, end: 12, memo: "check" },
      { id: "s2", projectId: "p", documentId: "d", codeIds: ["c1"], text: "But not always.", start: 13, end: 28, isDisconfirming: true, disconfirmingNote: "contrast" },
    ],
    syntheses: [{ id: "y", projectId: "p", codeId: "gone", content: "Summary", updatedAt: AT }],
    auditLog: [{ id: "a", projectId: "p", timestamp: AT, action: "CREATE_CODE", targetId: "c1", details: "Created" }],
    language,
  } as unknown as ExportPayload;
}

const TURKISH = /[ğşıİĞŞ]|Kod |Belge|Alıntı|Bulgular|Kaynaklar|segment bulun/;
const text = (d: Uint8Array) => new TextDecoder().decode(d);

beforeEach(() => void (files.length = 0));

describe("exports follow the interface language", () => {
  it("Excel: English sheets, columns and labels without leftover Turkish", async () => {
    await exportExcel(payload("en"));
    const wb = XLSX.read(files[0].data, { type: "array" });
    expect(wb.SheetNames).toEqual(["Codes and Quotes", "Code Tree", "Documents", "AI Syntheses", "Change History"]);
    const rows = wb.SheetNames.map((n) => XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[n]));
    expect(rows[0][0]).toMatchObject({ "Code Name": "Calm", "Usage Count": 2 });
    expect(rows[0][0]["Quotes (with Document Name)"]).toContain("(⚡ DISCONFIRMING) But not always. [Interview <1>] {Note: contrast}");
    expect(rows[3][0]).toMatchObject({ "Code Name": "Unknown code", "Property / Variable": "All documents" });
    expect(rows[4][0]).toMatchObject({ Action: "New code" });
    expect(JSON.stringify(rows)).not.toMatch(TURKISH);
  });

  it("Excel: Turkish keeps its headings", async () => {
    await exportExcel(payload("tr"));
    const wb = XLSX.read(files[0].data, { type: "array" });
    expect(wb.SheetNames[0]).toBe("Kodlar ve Alıntılar");
  });

  it("CSV: German header and file name", async () => {
    await exportCSV(payload("de"));
    await vi.waitFor(() => expect(files).toHaveLength(1));
    expect(files[0].path).toMatch(/_Codes\.csv$/);
    expect(text(files[0].data)).toContain("Codename,Übergeordneter Code,Verwendungen");
  });

  it("Word: English headings, date and intact project name", async () => {
    await exportWordAPA7(payload("en"));
    await vi.waitFor(() => expect(files).toHaveLength(1));
    const zip = XLSX.CFB.read(files[0].data, { type: "buffer" });
    const xml = text(XLSX.CFB.find(zip, "/word/document.xml")!.content as Uint8Array);
    for (const s of ["Findings", "References", "Code Hierarchy", "New code", "Disconfirming Evidence", "2 codes  ·  2 segments"]) {
      expect(xml).toContain(s);
    }
    expect(xml).toContain("project Cafe {codes} $&amp; Study in APA 7 format");
    expect(xml).not.toMatch(TURKISH);
  });

  it("Member check: translated and HTML-escaped", async () => {
    const p = payload("fr");
    await exportMemberCheckHTML(p.documents[0], p.codes, p.segments, "fr");
    const html = text(files[0].data);
    expect(html).toContain('<html lang="fr">');
    expect(html).toContain("<em>Interview &lt;1&gt;</em>");
    expect(html).toContain("Preuves contraires");
    expect(html).not.toMatch(TURKISH);
  });

  it("AI synthesis asks for the interface language", () => {
    expect(codeSynthesisPrompt("es", "Calm", "- q", { key: "Age", value: "30" }).system).toMatch(/"Age: 30"[\s\S]*in Spanish\.$/);
    expect(qmarsSynthesisPrompt("tr", "Calm", "- q").system).toMatch(/in Turkish\.$/);
  });
});
