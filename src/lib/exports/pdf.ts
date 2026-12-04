import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

function loadFontDataUri(fileName: string): string {
  const fontPath = path.join(process.cwd(), "public", "fonts", fileName);
  const base64 = fs.readFileSync(fontPath).toString("base64");
  return `data:font/woff2;base64,${base64}`;
}

export async function renderBilingualPdf(params: {
  locale: "ar" | "en";
  title: string;
  subtitle?: string;
  headers: string[];
  rows: string[][];
}): Promise<Buffer> {
  const dir = params.locale === "ar" ? "rtl" : "ltr";
  const arabicFont = loadFontDataUri("ibm-plex-sans-arabic-400.woff2");
  const arabicBold = loadFontDataUri("ibm-plex-sans-arabic-700.woff2");
  const latinFont = loadFontDataUri("ibm-plex-sans-latin-400.woff2");
  const latinBold = loadFontDataUri("ibm-plex-sans-latin-700.woff2");

  const escapeHtml = (s: string) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const html = `<!doctype html>
<html lang="${params.locale}" dir="${dir}">
<head>
<meta charset="utf-8" />
<style>
  @font-face { font-family: 'IBMPlexArabic'; src: url('${arabicFont}') format('woff2'); font-weight: 400; }
  @font-face { font-family: 'IBMPlexArabic'; src: url('${arabicBold}') format('woff2'); font-weight: 700; }
  @font-face { font-family: 'IBMPlexSans'; src: url('${latinFont}') format('woff2'); font-weight: 400; }
  @font-face { font-family: 'IBMPlexSans'; src: url('${latinBold}') format('woff2'); font-weight: 700; }
  body {
    font-family: ${params.locale === "ar" ? "'IBMPlexArabic', 'IBMPlexSans'" : "'IBMPlexSans', 'IBMPlexArabic'"}, sans-serif;
    margin: 28px;
    color: #0f172a;
    font-size: 12px;
  }
  header { border-bottom: 2px solid #0f766e; padding-bottom: 10px; margin-bottom: 18px; }
  h1 { margin: 0 0 4px; font-size: 18px; color: #0f766e; }
  p.sub { margin: 0; color: #475569; font-size: 11px; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  th, td { border: 1px solid #cbd5e1; padding: 7px 10px; text-align: start; }
  th { background: #f1f5f9; font-weight: 700; }
</style>
</head>
<body>
  <header>
    <h1>${escapeHtml(params.title)}</h1>
    ${params.subtitle ? `<p class="sub">${escapeHtml(params.subtitle)}</p>` : ""}
  </header>
  <table>
    <thead>
      <tr>${params.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr>
    </thead>
    <tbody>
      ${params.rows
        .map(
          (r) =>
            `<tr>${r.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`
        )
        .join("")}
    </tbody>
  </table>
</body>
</html>`;

  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });

  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "load" });
    const pdf = await page.pdf({
      format: "A4",
      printBackground: true,
      margin: { top: "14mm", right: "14mm", bottom: "14mm", left: "14mm" },
    });
    return Buffer.from(pdf);
  } finally {
    await browser.close();
  }
}
