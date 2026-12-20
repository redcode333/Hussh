/**
 * DEMO DATA ONLY. Builds the files the drop zone is tried with. Every value is made up.
 *
 *   node fixtures/make-files.ts [folder]     (default: fixtures/demo-files, not committed)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { strToU8, zipSync, type Zippable } from 'fflate';
import * as XLSX from 'xlsx';

export const PASSWORD = 'not-a-real-pass';
export const CARD = '4111 1111 1111 1111';
export const email = (n: number): string => `demo.person${n}@example.test`;
export const phone = (n: number): string => `+91 90000 ${String(10000 + n)}`;
/** Everything that must not survive cleaning. */
export const RAW = [PASSWORD, CARD, 'demo.person', '+91 90000'];

const CITIES = ['Pune', 'Jaipur', 'Kochi', 'Indore'];
const customers = (rows: number): string[][] => [
  ['id', 'name', 'city', 'email', 'phone', 'password', 'total'],
  ...Array.from({ length: rows }, (_, i) => [
    String(i + 1), `DEMO Customer ${i + 1}`, CITIES[i % CITIES.length]!, email(i + 1), phone(i + 1), PASSWORD, String(100 + i),
  ]),
];

export const csv = (rows = 8): string => `${customers(rows).map((r) => r.join(',')).join('\r\n')}\r\n`;

export const notes = (): string =>
  `Call notes (demo)\nMail ${email(1)} about order 1042.\npassword=${PASSWORD}\nCard on file: ${CARD}\n`;

export const json = (): string =>
  JSON.stringify({ user: email(1), password: PASSWORD, phone: 9000010001, city: 'Pune', tags: [email(2), 'demo'] }, null, 2);

export const yaml = (): string => `service: demo\nowner: ${email(1)}\npassword: ${PASSWORD}\ncontacts:\n  - ${email(2)}\nport: 5432\n`;

export const env = (): string => `APP_NAME=demo\nDB_PASSWORD=${PASSWORD}\nSUPPORT=${email(1)}\nDEBUG=false\n`;

export function xlsx(): Uint8Array {
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(customers(6));
  sheet['H1'] = { t: 's', v: 'formula' };
  sheet['H2'] = { t: 'n', v: 201, f: 'SUM(G2:G3)' };
  sheet['H3'] = { t: 's', v: email(9), f: `CONCAT("${email(9)}")` };
  sheet['D2'] = { ...(sheet['D2'] as XLSX.CellObject), c: [{ a: 'demo', t: `comment about ${email(50)}` }] };
  sheet['!ref'] = 'A1:H7';
  XLSX.utils.book_append_sheet(book, sheet, 'Customers');
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['city', 'total'], ['Pune', 7], ['Kochi', 9]]), 'Totals');
  book.Props = { Author: email(51) };
  return new Uint8Array(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer);
}

const xml = (text: string): string => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');

export function docx(lines = ['Demo offer letter', `Send it to ${email(1)}.`, `Portal password=${PASSWORD}`]): Uint8Array {
  const paragraphs = lines.map((l) => `<w:p><w:r><w:t xml:space="preserve">${xml(l)}</w:t></w:r></w:p>`).join('');
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}</w:body></w:document>`),
  });
}

/** A one-page PDF with real text in it. */
export function pdf(lines = ['Demo invoice', `Bill to ${email(1)}`, `password=${PASSWORD}`]): Uint8Array {
  const text = lines.map((l) => `(${l.replace(/[\\()]/g, '\\$&')}) Tj 0 -18 Td`).join(' ');
  const content = `BT /F1 12 Tf 50 740 Td ${text} ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let out = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return strToU8(out);
}

export const zip = (files: Zippable): Uint8Array => zipSync(files);

export const bundle = (): Uint8Array =>
  zip({
    'notes.txt': strToU8(notes()),
    'data/customers.csv': strToU8(csv(3)),
    'data/more.zip': zip({ 'config.env': strToU8(env()) }),
    'report.pdf': pdf(),
    'photo.png': new Uint8Array([137, 80, 78, 71]),
  });

/** Ten megabytes of zeros, which pack into a few kilobytes. */
export const bomb = (): Uint8Array => zipSync({ 'zeros.txt': new Uint8Array(10 * 1024 * 1024) }, { level: 9 });

export const tooDeep = (): Uint8Array => zip({ 'a.zip': zip({ 'b.zip': zip({ 'c.txt': strToU8(notes()) }) }) });

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const folder = process.argv[2] ?? join(import.meta.dirname, 'demo-files');
  mkdirSync(folder, { recursive: true });
  const files: Record<string, string | Uint8Array> = {
    'notes.txt': notes(), 'customers.csv': csv(), 'config.json': json(), 'config.yaml': yaml(), '.env': env(),
    'customers.xlsx': xlsx(), 'letter.docx': docx(), 'invoice.pdf': pdf(), 'bundle.zip': bundle(), 'bomb.zip': bomb(),
  };
  for (const [name, content] of Object.entries(files)) writeFileSync(join(folder, name), content);
  console.log(`Wrote ${Object.keys(files).length} demo files to ${folder}`);
}
