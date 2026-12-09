// A tiny PDF writer with no dependencies: A4 pages, the built-in Helvetica fonts, filled rectangles, lines and text.
// Enough for a payslip. Text is limited to Latin-1 (the PDF "WinAnsi" encoding); other characters become "?".
// Coordinates are in points from the TOP-LEFT corner (like the browser PDF code), converted here to PDF's bottom-left.
export const A4 = { width: 595, height: 842 };

// Helvetica widths (1/1000 em) for ASCII 32..126, used for right-aligning and wrapping. Bold is a little wider, so
// widths are scaled up for it. Characters outside the table count as 556 (a digit).
const W = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];

export const textWidth = (text, size, bold = false) => {
  let units = 0;
  for (const ch of String(text)) {
    const c = ch.charCodeAt(0);
    units += c >= 32 && c <= 126 ? W[c - 32] : 556;
  }
  return (units / 1000) * size * (bold ? 1.06 : 1);
};

// Splits text into lines no wider than maxWidth
export const wrap = (text, size, maxWidth, bold = false) => {
  const out = [];
  let line = "";
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && textWidth(next, size, bold) > maxWidth) {
      out.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) out.push(line);
  return out;
};

const latin1 = (s) => String(s).replace(/[^\x20-\x7e\xa0-\xff]/g, (c) => (c === "–" || c === "—" ? "-" : c === "’" || c === "‘" ? "'" : "?"));
const esc = (s) => latin1(s).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
const n = (v) => Number(v.toFixed(2)).toString();
const rgb = (c) => c.map((x) => n(x / 255)).join(" ");

export class PdfDocument {
  constructor() {
    this.pages = [];
  }

  addPage() {
    this.pages.push([]);
    return this;
  }

  get ops() {
    if (!this.pages.length) this.addPage();
    return this.pages[this.pages.length - 1];
  }

  rect(x, y, w, h, { fill = null, stroke = null, lineWidth = 0.6 } = {}) {
    const ops = [`${n(lineWidth)} w`];
    if (fill) ops.push(`${rgb(fill)} rg`);
    if (stroke) ops.push(`${rgb(stroke)} RG`);
    ops.push(`${n(x)} ${n(A4.height - y - h)} ${n(w)} ${n(h)} re ${fill && stroke ? "B" : fill ? "f" : "S"}`);
    this.ops.push(ops.join("\n"));
    return this;
  }

  line(x1, y1, x2, y2, { color = [0, 0, 0], width = 0.5 } = {}) {
    this.ops.push(`${n(width)} w ${rgb(color)} RG ${n(x1)} ${n(A4.height - y1)} m ${n(x2)} ${n(A4.height - y2)} l S`);
    return this;
  }

  // font: "regular" | "bold"; align: "left" | "right"
  text(str, x, y, { size = 10, bold = false, color = [0, 0, 0], align = "left", maxWidth = null } = {}) {
    let s = String(str);
    if (maxWidth) while (s.length > 1 && textWidth(s, size, bold) > maxWidth) s = `${s.slice(0, -2)}…`; // keep it on one line
    const px = align === "right" ? x - textWidth(s, size, bold) : x;
    this.ops.push(`BT /${bold ? "F2" : "F1"} ${n(size)} Tf ${rgb(color)} rg ${n(px)} ${n(A4.height - y)} Td (${esc(s.replace(/…/g, "..."))}) Tj ET`);
    return this;
  }

  toBuffer() {
    if (!this.pages.length) this.addPage();
    const objects = []; // index = object number - 1
    const add = (body) => objects.push(body) && objects.length;
    const catalog = add("");
    const pagesObj = add("");
    const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    const kids = [];
    for (const ops of this.pages) {
      const content = ops.join("\n");
      const stream = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
      kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${A4.width} ${A4.height}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${stream} 0 R >>`));
    }
    objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
    objects[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;

    let out = "%PDF-1.4\n";
    const offsets = [];
    objects.forEach((body, i) => {
      offsets.push(out.length);
      out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    });
    const xref = out.length;
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
    out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(out, "latin1");
  }
}
