import { unzipSync, strFromU8 } from "fflate";
import { extractText, getDocumentProxy } from "unpdf";

/** Tekst iz CV-ja: PDF, DOCX ili običan tekst. Slike (skenirani PDF) nemaju tekst — tada se vraća prazno. */
export async function cvText(data: Buffer, mime: string, name: string): Promise<string> {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (mime === "application/pdf" || ext === "pdf") {
    const pdf = await getDocumentProxy(new Uint8Array(data));
    // Red po red (pdf.js označava kraj reda), da CV ostane čitljiv — ne jedan dugačak pasus
    const pages: string[] = [];
    for (let i = 1; i <= Math.min(pdf.numPages, 15); i++) {
      const content = await (await pdf.getPage(i)).getTextContent();
      pages.push(content.items.map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : "") : "")).join(""));
    }
    const text = pages.join("\n\n");
    if (text.trim()) return tidy(text);
    const merged = await extractText(pdf, { mergePages: true });
    return tidy(Array.isArray(merged.text) ? merged.text.join("\n") : merged.text);
  }
  if (mime.includes("wordprocessingml") || ext === "docx") {
    const files = unzipSync(new Uint8Array(data), { filter: (f) => f.name === "word/document.xml" });
    const xml = files["word/document.xml"];
    if (!xml) return "";
    return tidy(
      strFromU8(xml)
        .replace(/<w:tab\/>/g, "\t")
        .replace(/<w:br\/>|<\/w:p>/g, "\n")
        .replace(/<[^>]+>/g, "")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'"),
    );
  }
  if (mime.startsWith("text/") || ext === "txt" || ext === "md") return tidy(data.toString("utf8"));
  return "";
}

const tidy = (s: string) =>
  s
    .replace(/\r/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 40_000);
