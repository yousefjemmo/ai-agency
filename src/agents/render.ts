// Renders the Web Designer's mockup HTML into screenshots and the PDF proposal.
// The mockup is rendered privately in a sandboxed browser: JavaScript is off and
// all network access is blocked except Google Fonts. Nothing is published.
import { chromium, type Browser, type BrowserContext } from "playwright-core";
import { readStored } from "@/lib/files";

export type PhotoRef = { id: string; file_path: string; mime_type: string };

const ORIGIN = "https://mockup.local";
const ALLOWED_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];
const MAX_DESKTOP_HEIGHT = 9000;
const MAX_MOBILE_HEIGHT = 9000;

async function launch(): Promise<Browser> {
  const executablePath = process.env.CHROMIUM_PATH || undefined;
  return chromium.launch({ executablePath, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
}

/** Photo references in the HTML look like photo:<uuid>. */
export function photoIdsIn(html: string): string[] {
  return [...new Set([...html.matchAll(/photo:([0-9a-f-]{36})/g)].map((m) => m[1]))];
}

async function openMockup(browser: Browser, html: string, photos: PhotoRef[], width: number, height: number, scale: number) {
  const ctx: BrowserContext = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: scale, javaScriptEnabled: false,
  });
  const blocked: string[] = [];
  const byId = new Map(photos.map((p) => [p.id, p]));
  const prepared = html.replace(/photo:([0-9a-f-]{36})/g, `${ORIGIN}/photo/$1`);
  await ctx.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === ORIGIN) {
      if (url.pathname === "/") return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: prepared });
      const m = url.pathname.match(/^\/photo\/([0-9a-f-]{36})$/);
      const ref = m ? byId.get(m[1]) : undefined;
      if (ref) return route.fulfill({ status: 200, contentType: ref.mime_type, body: await readStored(ref.file_path) });
      blocked.push(url.href);
      return route.fulfill({ status: 404, body: "" });
    }
    if (url.protocol === "data:" || ALLOWED_HOSTS.includes(url.hostname)) return route.continue();
    blocked.push(url.href);
    return route.abort();
  });
  const page = await ctx.newPage();
  await page.goto(`${ORIGIN}/`, { waitUntil: "load", timeout: 30_000 }).catch(() => {});
  await page.evaluate(() => document.fonts?.ready).catch(() => {});
  return { ctx, page, blocked };
}

async function fullShot(page: import("playwright-core").Page, maxHeight: number, quality: number) {
  const h = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight)).catch(() => 900);
  const width = page.viewportSize()!.width;
  const height = Math.min(h, maxHeight);
  const buf = await page.screenshot({ type: "jpeg", quality, clip: { x: 0, y: 0, width, height }, fullPage: true });
  return { buf, width, height, truncated: h > maxHeight };
}

/** Screenshots in readable pieces (for the AI agents to look at). */
async function chunkShots(page: import("playwright-core").Page, chunkHeight: number, maxChunks: number, quality: number) {
  const total = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight)).catch(() => 900);
  const width = page.viewportSize()!.width;
  const out: Buffer[] = [];
  for (let y = 0; y < total && out.length < maxChunks; y += chunkHeight) {
    out.push(await page.screenshot({ type: "jpeg", quality, fullPage: true, clip: { x: 0, y, width, height: Math.min(chunkHeight, total - y) } }));
  }
  return out;
}

export type RenderResult = {
  desktop: Buffer; desktopHeight: number;
  mobile: Buffer; mobileHeight: number;
  /** Small, readable pieces of the page for the agents. */
  desktopChunks: Buffer[];
  mobileChunks: Buffer[];
  /** Y positions (px) where a section ends: good places for PDF page breaks. */
  desktopBreaks: number[];
  text: string;
  warnings: string[];
};

/** Renders desktop (1440px) and mobile (390px) screenshots. `preview` makes small images for the agents to look at. */
export async function renderMockup(html: string, photos: PhotoRef[], mode: "final" | "preview"): Promise<RenderResult> {
  const browser = await launch();
  try {
    const warnings: string[] = [];
    const missing = photoIdsIn(html).filter((id) => !photos.some((p) => p.id === id));
    if (missing.length) warnings.push(`Unknown photo ids (not uploaded for this project): ${missing.join(", ")}`);

    const d = await openMockup(browser, html, photos, 1440, 900, mode === "final" ? 1 : 0.5);
    const desk = await fullShot(d.page, mode === "final" ? MAX_DESKTOP_HEIGHT : 6000, mode === "final" ? 82 : 55);
    const desktopChunks = mode === "preview" ? await chunkShots(d.page, 1500, 6, 60) : [];
    const text = (await d.page.evaluate(() => document.body?.innerText ?? "").catch(() => "")).slice(0, 20_000);
    const desktopBreaks = await d.page.evaluate(() => {
      const els = document.querySelectorAll("body > *, body > * > section, body > * > div > section, section, header, footer, main > *");
      const ys = new Set<number>();
      els.forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width > window.innerWidth * 0.6 && r.height > 40) ys.add(Math.round(r.bottom + window.scrollY));
      });
      return [...ys].sort((a, b) => a - b);
    }).catch(() => [] as number[]);
    const overflow = await d.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth).catch(() => false);
    if (overflow) warnings.push("Desktop layout is wider than the screen (horizontal scrolling).");
    await d.ctx.close();

    const m = await openMockup(browser, html, photos, 390, 844, mode === "final" ? 2 : 1);
    const mob = await fullShot(m.page, MAX_MOBILE_HEIGHT, mode === "final" ? 80 : 55);
    const mobileChunks = mode === "preview" ? await chunkShots(m.page, 1700, 4, 60) : [];
    const mOverflow = await m.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth).catch(() => false);
    if (mOverflow) warnings.push("Mobile layout is wider than the phone screen (horizontal scrolling). Fix the responsive CSS.");
    await m.ctx.close();

    const blocked = [...new Set([...d.blocked, ...m.blocked])];
    if (blocked.length) warnings.push(`Blocked external resources (only Google Fonts and photo:<id> are allowed): ${blocked.slice(0, 5).join(", ")}`);
    if (desk.truncated) warnings.push(`Desktop page is very long; only the first ${MAX_DESKTOP_HEIGHT}px are shown.`);
    if (!text.trim()) warnings.push("The page has no visible text. Is the HTML valid?");
    return {
      desktop: desk.buf, desktopHeight: desk.height, mobile: mob.buf, mobileHeight: mob.height,
      desktopChunks, mobileChunks, desktopBreaks: desktopBreaks.filter((y) => y < desk.height), text, warnings,
    };
  } finally {
    await browser.close();
  }
}

/** A small preview of an uploaded photo, so agents can see what it shows. */
export async function photoThumbnail(photo: PhotoRef): Promise<Buffer> {
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 640 } });
    const data = (await readStored(photo.file_path)).toString("base64");
    await page.setContent(`<body style="margin:0;background:#fff"><img id="i" src="data:${photo.mime_type};base64,${data}" style="max-width:640px;max-height:640px;display:block"></body>`);
    const box = await page.locator("#i").boundingBox();
    return await page.screenshot({ type: "jpeg", quality: 65, clip: box ?? { x: 0, y: 0, width: 640, height: 640 } });
  } finally {
    await browser.close();
  }
}

// ---------------------------------------------------------------------------
// The PDF proposal (in German, for the business)
// ---------------------------------------------------------------------------
export type ProposalInput = {
  agency: { agencyName: string; logoText: string; email: string; phone: string; website: string };
  businessName: string;
  city: string | null;
  version: number;
  desktop: Buffer; desktopHeight: number;
  mobile: Buffer; mobileHeight: number;
  /** Preferred page-break positions (px), e.g. where sections end. */
  desktopBreaks?: number[];
};

/** Splits a tall screenshot into page slices, preferring to cut where a section ends. */
export function planSlices(totalPx: number, maxPx: number, breaks: number[] = []): [number, number][] {
  const out: [number, number][] = [];
  let y = 0;
  while (y < totalPx - 1) {
    const limit = y + maxPx;
    if (limit >= totalPx) { out.push([y, totalPx]); break; }
    const good = breaks.filter((b) => b > y + maxPx * 0.45 && b <= limit);
    const end = good.length ? good[good.length - 1] : limit;
    out.push([y, end]);
    y = end;
  }
  return out;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export async function buildProposalPdf(p: ProposalInput): Promise<Buffer> {
  const desk = `data:image/jpeg;base64,${p.desktop.toString("base64")}`;
  const mob = `data:image/jpeg;base64,${p.mobile.toString("base64")}`;
  // Desktop screenshot (1440 px wide) shown 180 mm wide, cut into page-sized slices.
  const deskWidthMm = 180;
  const sliceMm = 238;
  const pxPerMm = 1440 / deskWidthMm;
  const slices = planSlices(p.desktopHeight, Math.floor(sliceMm * pxPerMm), p.desktopBreaks);
  const deskSlices = slices.length;
  // Mobile screenshot (390 px wide) shown in phone frames 52 mm wide, one screen per frame.
  const phoneWmm = 52;
  const screenMm = (phoneWmm * 844) / 390;
  const mobHeightMm = (phoneWmm * p.mobileHeight) / 390;
  const screens = Math.min(9, Math.max(1, Math.ceil(mobHeightMm / screenMm)));
  const date = new Date().toLocaleDateString("de-DE", { day: "2-digit", month: "long", year: "numeric" });
  const contact = [p.agency.email, p.agency.phone, p.agency.website].filter(Boolean).map(esc).join(" · ");

  const deskPages = slices.map(([from, to], i) => `
    <section class="page">
      <h2>Startseite – Computer-Ansicht <span>${deskSlices > 1 ? `Teil ${i + 1} von ${deskSlices}` : ""}</span></h2>
      <div class="browser">
        <div class="bar"><i></i><i></i><i></i><b>${esc(p.businessName)}</b></div>
        <div class="viewport" style="height:${((to - from) / pxPerMm).toFixed(2)}mm">
          <img src="${desk}" style="width:${deskWidthMm}mm;margin-top:-${(from / pxPerMm).toFixed(2)}mm">
        </div>
      </div>
    </section>`).join("");

  const phonePages: string[] = [];
  for (let start = 0; start < screens; start += 3) {
    const frames = Array.from({ length: Math.min(3, screens - start) }, (_, k) => {
      const idx = start + k;
      return `<figure class="phone"><div class="screen" style="height:${screenMm.toFixed(1)}mm">
        <img src="${mob}" style="width:${phoneWmm}mm;margin-top:-${(idx * screenMm).toFixed(1)}mm"></div>
        <figcaption>Bildschirm ${idx + 1}</figcaption></figure>`;
    }).join("");
    phonePages.push(`<section class="page"><h2>Smartphone-Ansicht <span>${screens > 3 ? `Teil ${start / 3 + 1}` : ""}</span></h2>
      <p class="lead">So sieht die Website auf dem Handy aus – von oben nach unten gescrollt.</p>
      <div class="phones">${frames}</div></section>`);
  }

  const html = `<!doctype html><html lang="de"><head><meta charset="utf-8"><style>
    @page { size: A4; margin: 14mm 15mm 16mm 15mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: "Helvetica Neue", Arial, sans-serif; color: #0f172a; }
    .page { page-break-after: always; }
    .page:last-child { page-break-after: auto; }
    h2 { font-size: 13pt; margin: 0 0 5mm; display: flex; justify-content: space-between; align-items: baseline; }
    h2 span { font-size: 9pt; font-weight: normal; color: #64748b; }
    .lead { color: #475569; font-size: 10pt; margin: -2mm 0 6mm; }
    .browser { border: 0.3mm solid #cbd5e1; border-radius: 3mm; overflow: hidden; width: ${deskWidthMm}mm; }
    .bar { height: 7mm; background: #f1f5f9; display: flex; align-items: center; gap: 1.5mm; padding: 0 3mm; font-size: 8pt; color: #64748b; }
    .bar i { width: 2.2mm; height: 2.2mm; border-radius: 50%; background: #cbd5e1; display: inline-block; }
    .bar b { margin-left: 4mm; font-weight: normal; }
    .viewport { overflow: hidden; }
    .viewport img, .screen img { display: block; }
    .phones { display: flex; gap: 8mm; justify-content: center; }
    .phone { margin: 0; text-align: center; }
    .screen { width: ${phoneWmm}mm; overflow: hidden; border: 2.4mm solid #0f172a; border-radius: 6mm; background: #0f172a; }
    .phone figcaption { font-size: 8pt; color: #64748b; margin-top: 2mm; }
    .cover { height: 262mm; display: flex; flex-direction: column; }
    .brand { display: flex; align-items: center; gap: 4mm; }
    .logo { width: 13mm; height: 13mm; border-radius: 3mm; background: #0f172a; color: #fff; display: grid; place-items: center; font-weight: bold; font-size: 12pt; }
    .cover h1 { font-size: 30pt; line-height: 1.1; margin: 28mm 0 4mm; }
    .cover .sub { font-size: 14pt; color: #475569; margin: 0; }
    .teaser { margin-top: 14mm; border-radius: 3mm; overflow: hidden; height: 95mm; border: 0.3mm solid #cbd5e1; }
    .teaser img { width: 100%; display: block; }
    .meta { margin-top: auto; font-size: 9.5pt; color: #475569; display: flex; justify-content: space-between; }
    .steps { counter-reset: s; padding: 0; list-style: none; }
    .steps li { counter-increment: s; margin: 0 0 6mm; padding-left: 12mm; position: relative; font-size: 11pt; line-height: 1.5; }
    .steps li::before { content: counter(s); position: absolute; left: 0; top: 0; width: 8mm; height: 8mm; border-radius: 50%; background: #0f172a; color: #fff; display: grid; place-items: center; font-size: 10pt; font-weight: bold; }
    .note { margin-top: 12mm; padding: 5mm; background: #f8fafc; border-radius: 3mm; font-size: 9.5pt; color: #475569; }
  </style></head><body>
    <section class="page cover">
      <div class="brand"><div class="logo">${esc(p.agency.logoText || "")}</div><div><b>${esc(p.agency.agencyName)}</b><br><small style="color:#64748b">${contact}</small></div></div>
      <h1>Ihr Website-Entwurf<br>für ${esc(p.businessName)}</h1>
      <p class="sub">Ein persönlicher Designvorschlag${p.city ? ` · ${esc(p.city)}` : ""}</p>
      <div class="teaser"><img src="${desk}"></div>
      <div class="meta"><span>${date}</span><span>Entwurf, Version ${p.version}</span></div>
    </section>
    ${deskPages}
    ${phonePages.join("")}
    <section class="page">
      <h2>So geht es weiter</h2>
      <ol class="steps">
        <li><b>Entwurf ansehen.</b> Dieser Vorschlag zeigt, wie Ihre Website auf dem Computer und auf dem Smartphone aussehen könnte.</li>
        <li><b>Wünsche besprechen.</b> Farben, Texte, Fotos und Inhalte passen wir gern an Ihre Vorstellungen an.</li>
        <li><b>Online gehen.</b> Nach Ihrer Freigabe setzen wir die Website um und bringen sie online.</li>
      </ol>
      <div class="note">Dies ist ein unverbindlicher Designentwurf. Die gezeigte Website ist noch nicht online.
        Alle Texte und Bilder sind Platzhalter bzw. Vorschläge und werden vor der Umsetzung mit Ihnen abgestimmt.</div>
      <p style="margin-top:14mm;font-size:11pt"><b>${esc(p.agency.agencyName)}</b><br>${contact}</p>
    </section>
  </body></html>`;

  const browser = await launch();
  try {
    const page = await browser.newPage({ javaScriptEnabled: false });
    await page.setContent(html, { waitUntil: "load" });
    return await page.pdf({
      format: "A4", printBackground: true, preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: "<span></span>",
      footerTemplate: `<div style="font-size:7pt;color:#94a3b8;width:100%;padding:0 15mm;display:flex;justify-content:space-between;font-family:Arial">
        <span>${esc(p.agency.agencyName)} · Website-Entwurf für ${esc(p.businessName)}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
    });
  } finally {
    await browser.close();
  }
}
