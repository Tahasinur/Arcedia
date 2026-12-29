import { createHmac } from 'node:crypto';
import type { License } from './listings.js';

export interface PdfSection {
  heading: string;
  lines: string[];
}

export interface PdfDocumentSpec {
  title: string;
  subtitle?: string;
  metadata?: Record<string, string>;
  sections: PdfSection[];
  footer?: string;
}

/** Escapes text for PDF literal string objects (`(...)`) and strips non-ASCII control characters. */
function pdfText(input: string): string {
  const ascii = input
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7e]/g, '?')
    .trim();
  return ascii.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapLine(text: string, maxChars = 84): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [''];
  if (cleaned.length <= maxChars) return [cleaned];
  const words = cleaned.split(' ');
  const out: string[] = [];
  let cur = '';
  for (const word of words) {
    if (!cur) {
      cur = word.length > maxChars ? word.slice(0, maxChars) : word;
      continue;
    }
    if (cur.length + 1 + word.length <= maxChars) {
      cur += ` ${word}`;
    } else {
      out.push(cur);
      cur = word.length > maxChars ? word.slice(0, maxChars) : word;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * Generates a valid, standalone PDF 1.4 document with standard Helvetica fonts and an exact xref
 * table. Zero native/runtime dependencies so both Tax Invoices and Signed License Certificates
 * work deterministically in every Node container and test environment.
 */
export function buildPdf(spec: PdfDocumentSpec): Buffer {
  const ops: string[] = [];
  let y = 760;

  const drawText = (text: string, size: number, bold = false, x = 50) => {
    if (y < 60) return;
    const font = bold ? 'F2' : 'F1';
    ops.push(`BT /${font} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${pdfText(text)}) Tj ET`);
    y -= Math.round(size * 1.45);
  };

  drawText('ARCEDIA', 10, true);
  y += 2;
  drawText(spec.title, 20, true);
  if (spec.subtitle) drawText(spec.subtitle, 11, false);
  y -= 6;
  ops.push(`0.85 0.86 0.92 RG 1 w 50 ${y} m 562 ${y} l S`);
  y -= 18;

  if (spec.metadata) {
    for (const [k, v] of Object.entries(spec.metadata)) {
      for (const line of wrapLine(`${k}: ${v}`, 86)) {
        drawText(line, 10, false);
      }
    }
    y -= 10;
  }

  for (const section of spec.sections) {
    if (y < 90) break;
    drawText(section.heading, 12, true);
    for (const raw of section.lines) {
      for (const line of wrapLine(raw, 86)) {
        drawText(line, 10, false);
      }
    }
    y -= 8;
  }

  if (spec.footer) {
    ops.push('0.85 0.86 0.92 RG 0.5 w 50 56 m 562 56 l S');
    ops.push(`BT /F1 8 Tf 1 0 0 1 50 42 Tm (${pdfText(spec.footer)}) Tj ET`);
  }

  const stream = ops.join('\n') + '\n';
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}endstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
  ];

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')];
  const offsets: number[] = [0];
  let cursor = chunks[0].length;
  for (const obj of objects) {
    offsets.push(cursor);
    const buf = Buffer.from(obj, 'utf8');
    chunks.push(buf);
    cursor += buf.length;
  }

  const xrefStart = cursor;
  const xrefLines = [`xref`, `0 ${objects.length + 1}`, '0000000000 65535 f '];
  for (let i = 1; i <= objects.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n `);
  }
  xrefLines.push(
    `trailer`,
    `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
    `startxref`,
    String(xrefStart),
    '%%EOF\n',
  );
  chunks.push(Buffer.from(xrefLines.join('\n'), 'utf8'));
  return Buffer.concat(chunks);
}

/** Standard EULA clauses printed on Arcedia Signed License Certificates. */
export function licenseTerms(license: License): string[] {
  if (license === 'commercial') {
    return [
      'Commercial License: Grants the named buyer a non-exclusive, worldwide, perpetual license to incorporate the deliverable(s) into commercial and non-commercial games, interactive media, and promotional materials.',
      'Restrictions: Redistribution, resale, or sublicensing of the raw standalone asset files as a competing asset pack or template is prohibited.',
    ];
  }
  return [
    'Personal License: Grants the named buyer a non-exclusive, worldwide license to use the deliverable(s) in personal, educational, and non-commercial game or mod projects.',
    'Restrictions: Commercial distribution, resale, or standalone redistribution of the raw asset files is prohibited without upgrading to a Commercial License.',
  ];
}

/** Deterministic HMAC-SHA256 verification seal printed on invoices and license certificates. */
export function signCertificate(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex').slice(0, 32).toUpperCase();
}
