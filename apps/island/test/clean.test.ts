import { createMaskSession, detect, rehydrate } from '@hussh/engine';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import * as demo from '../../../fixtures/make-files.ts';
import { cleanFile, kindOf, LIMITS, outName } from '../src/main/logic/files/clean.ts';
import { maskable } from '../src/shared/findings.ts';

const run = async (name: string, content: string | Uint8Array, over: Partial<Parameters<typeof cleanFile>[2]> = {}) => {
  const session = createMaskSession();
  const bytes = typeof content === 'string' ? strToU8(content) : content;
  const result = await cleanFile(name, bytes, { session, salt: 'demo-salt', ...over });
  return { ...result, session, text: strFromU8(result.bytes) };
};

/** Nothing of medium severity or worse, other than our own placeholders. */
const left = (text: string) =>
  maskable(detect(text)).filter((f) => f.severity !== 'low' && !/^\[[A-Z_]+_\d+\]/.test(f.value)).map((f) => `${f.type}: ${f.value}`);

const expectClean = (text: string) => {
  for (const raw of demo.RAW) expect(text).not.toContain(raw);
  expect(left(text)).toEqual([]);
};

describe('names', () => {
  it('knows what it can read, and says nothing for the rest', () => {
    expect(['a.txt', 'a.MD', '.env', '.env.local', 'a.py', 'a.ps1', 'a.yml', 'a.tsv'].map(kindOf))
      .toEqual(['text', 'text', 'text', 'text', 'text', 'text', 'yaml', 'csv']);
    expect(['a.json', 'a.xlsx', 'a.docx', 'a.pdf', 'a.zip'].map(kindOf)).toEqual(['json', 'xlsx', 'docx', 'pdf', 'zip']);
    expect(['a.png', 'a.xls', 'a.doc', 'Makefile', 'a.exe'].map(kindOf)).toEqual([null, null, null, null, null]);
  });

  it('puts .hussh before the extension', () => {
    expect(['report.csv', 'a.b.tar.zip', 'letter.docx', 'scan.pdf', '.env', '.env.local'].map(outName))
      .toEqual(['report.hussh.csv', 'a.b.tar.hussh.zip', 'letter.hussh.md', 'scan.hussh.md', 'env.hussh.env', 'env.local.hussh.env']);
  });
});

describe('text files', () => {
  it('masks values with the engine’s placeholders and keeps the rest', async () => {
    const out = await run('notes.txt', demo.notes());
    expectClean(out.text);
    expect(out.text).toBe('Call notes (demo)\nMail [EMAIL_1] about order 1042.\npassword=[SECRET_1]\nCard on file: [CARD_1]\n');
    expect(rehydrate(out.text, out.session.vault)).toBe(demo.notes());
    expect(out.counts).toMatchObject({ email: 1, card: 1, 'secret-assignment': 1 });
    expect(out.before).toBeGreaterThanOrEqual(80);
    expect(out.after).toBeLessThanOrEqual(25);
  });

  it('keeps JSON valid, numbers included', async () => {
    const out = await run('config.json', demo.json());
    expectClean(out.text);
    const parsed = JSON.parse(out.text) as Record<string, unknown>;
    expect(Object.keys(parsed)).toEqual(['user', 'password', 'phone', 'city', 'tags']);
    expect(parsed['phone']).toMatch(/^\[PHONE_\d\]$/);
    expect(parsed['city']).toBe('Pune');
  });

  it('keeps a YAML value a string, not a list', async () => {
    const out = await run('config.yaml', demo.yaml());
    expectClean(out.text);
    expect(out.text).toContain("password: '[SECRET_1]'");
    expect(out.text).toMatch(/ {2}- '\[EMAIL_\d\]'/);
    expect(out.text).toContain('port: 5432');
  });

  it('cleans an .env file line by line', async () => {
    const out = await run('.env', demo.env());
    expectClean(out.text);
    expect(out.text.split('\n').map((l) => l.split('=')[0])).toEqual(['APP_NAME', 'DB_PASSWORD', 'SUPPORT', 'DEBUG', '']);
  });

  it('reads UTF-16, as PowerShell writes it, and writes it back the same way', async () => {
    const out = await run('notes.log', new Uint8Array(Buffer.from(`\ufeff${demo.notes()}`, 'utf16le')));
    expect([...out.bytes.slice(0, 2)]).toEqual([0xff, 0xfe]);
    expectClean(Buffer.from(out.bytes).toString('utf16le'));
  });

  it('leaves bytes it cannot read as UTF-8 as they were', async () => {
    const bytes = new Uint8Array(Buffer.from(`caf\xe9 password=${demo.PASSWORD}\n`, 'latin1'));
    const out = await run('old.txt', bytes);
    expect(Buffer.from(out.bytes).toString('latin1')).toBe('caf\xe9 password=[SECRET_1]\n');
  });

  it('refuses a file that is not really text', async () => {
    await expect(run('photo.txt', new Uint8Array([0, 1, 2, 0, 3]))).rejects.toThrow(/not look like a text file/i);
  });

  it('finds things in a long file, across its pieces', async () => {
    const filler = 'an ordinary line about the weather\n'.repeat(20_000);
    const seen: number[] = [];
    const out = await run('big.log', `${demo.email(1)}\n${filler}${demo.email(1)}\n${demo.email(2)}\n`, { progress: (f) => seen.push(f) });
    expect(out.text.startsWith('[EMAIL_1]\n')).toBe(true);
    expect(out.text.endsWith('[EMAIL_1]\n[EMAIL_2]\n')).toBe(true);
    expect(seen.length).toBeGreaterThan(2);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
  });
});

describe('tables', () => {
  it('keeps the columns and rows of a CSV, and changes only cells with findings', async () => {
    const out = await run('customers.csv', demo.csv());
    expectClean(out.text);
    const before = demo.csv().split('\r\n').map((l) => l.split(','));
    const after = out.text.split('\r\n').map((l) => l.split(','));
    expect(after.length).toBe(before.length);
    expect(after[0]).toEqual(before[0]);
    expect(after[1]).toEqual(['1', 'DEMO Customer 1', 'Pune', '[EMAIL_1]', '[PHONE_1]', '[SECRET_1]', '100']);
    // Eight different emails in one file is a bulk leak, though each cell holds one.
    expect(out.before).toBe(100);
    expect(out.after).toBeLessThanOrEqual(25);
    // Counted by value: one password, used in every row.
    expect(out.counts).toEqual({ email: 8, phone: 8, 'secret-assignment': 1 });
  });

  it('keeps tabs in a TSV', async () => {
    const out = await run('a.tsv', `name\temail\nDEMO\t${demo.email(1)}\n`);
    expect(out.text).toBe('name\temail\nDEMO\t[EMAIL_1]\n');
  });

  it('keeps the sheets of a workbook, masks cells, and turns formulas into text', async () => {
    const out = await run('customers.xlsx', demo.xlsx());
    const book = XLSX.read(out.bytes, { type: 'array', cellFormula: true });
    expect(book.SheetNames).toEqual(['Customers', 'Totals']);
    const sheet = book.Sheets['Customers']!;
    expect(sheet['!ref']).toBe('A1:H7');
    expect((sheet['D2'] as XLSX.CellObject).v).toBe('[EMAIL_1]');
    expect((sheet['H2'] as XLSX.CellObject)).toMatchObject({ t: 's', v: '=SUM(G2:G3)' });
    expect((sheet['H2'] as XLSX.CellObject).f).toBeUndefined();
    expect((book.Sheets['Totals']!['B2'] as XLSX.CellObject).v).toBe(7);
    // Nothing anywhere in the package: no comment, author or cached value.
    const everything = Object.values(unzipSync(out.bytes)).map((b) => strFromU8(b)).join('\n');
    for (const raw of demo.RAW) expect(everything).not.toContain(raw);
  });
});

describe('documents', () => {
  it('writes a Word file as cleaned text', async () => {
    const out = await run('letter.docx', demo.docx());
    expect(out.outName).toBe('letter.hussh.md');
    expect(out.note).toBe('Cleaned as text — layout not kept');
    expectClean(out.text);
    expect(out.text).toContain('Demo offer letter');
    expect((await mammoth.extractRawText({ buffer: Buffer.from(demo.docx()) })).value).toContain(demo.PASSWORD);
  });

  it('writes a PDF as cleaned text', async () => {
    const out = await run('invoice.pdf', demo.pdf());
    expect(out.outName).toBe('invoice.hussh.md');
    expect(out.note).toBe('Cleaned as text — layout not kept');
    expectClean(out.text);
    expect(out.text).toContain('Demo invoice');
  });

  it('says when a PDF has no text to read', async () => {
    await expect(run('scan.pdf', demo.pdf([]))).rejects.toThrow(/no text/i);
  });
});

describe('zip files', () => {
  it('cleans every file it can read, inner zips too, and leaves the others out', async () => {
    const out = await run('bundle.zip', demo.bundle());
    expect(out.outName).toBe('bundle.hussh.zip');
    const files = unzipSync(out.bytes);
    expect(Object.keys(files).sort()).toEqual(['data/customers.csv', 'data/more.zip', 'notes.txt', 'report.md']);
    const inner = unzipSync(files['data/more.zip']!);
    for (const bytes of [files['notes.txt']!, files['data/customers.csv']!, files['report.md']!, inner['config.env']!]) {
      expectClean(strFromU8(bytes));
    }
    expect(out.note).toContain('1 file left out');
  });

  it('masks a name that gives something away', async () => {
    const out = await run('a.zip', demo.zip({ [`${demo.email(1)}.txt`]: strToU8('hello'), '../up.txt': strToU8('hi') }));
    expect(Object.keys(unzipSync(out.bytes)).sort()).toEqual(['[EMAIL_1].txt', 'up.txt']);
  });

  it.each([
    ['a zip bomb', () => demo.bomb(), /zip bomb/i],
    ['zips three deep', () => demo.tooDeep(), /two deep/i],
    ['too many files', () => demo.zip(Object.fromEntries(Array.from({ length: LIMITS.zipFiles + 1 }, (_, i) => [`${i}.txt`, strToU8('x')]))), /200 files/],
    ['a damaged zip', () => strToU8('not a zip at all'), /could not open/i],
    ['nothing it can read', () => demo.zip({ 'a.png': new Uint8Array([1]) }), /nothing in this zip/i],
  ])('refuses %s', async (_name, make, reason) => {
    await expect(run('x.zip', make())).rejects.toThrow(reason);
  });

  it('refuses a workbook that is a bomb inside', async () => {
    await expect(run('x.xlsx', demo.bomb())).rejects.toThrow(/zip bomb/i);
  });
});

describe('what may leave the laptop', () => {
  it('lists types, severities and hashes, never values', async () => {
    const out = await run('customers.csv', demo.csv());
    const sent = JSON.stringify({ findings: out.findings, counts: out.counts });
    for (const raw of demo.RAW) expect(sent).not.toContain(raw);
    expect(left(sent)).toEqual([]);
    expect(out.findings.find((f) => f.type === 'secret-assignment')?.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    // Fingerprints only where the engine allows one.
    expect(out.findings.filter((f) => f.type === 'email').every((f) => !f.fingerprint)).toBe(true);
  });
});

describe('a file with nothing in it', () => {
  const plain = 'city,total\nPune,7\n';

  it('says there is nothing to clean', async () => {
    expect((await run('a.csv', plain)).clean).toBe(true);
    expect((await run('a.csv', demo.csv())).clean).toBe(false);
  });

  it('is not clean when the value is only in a comment or a header', async () => {
    const book = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([['city'], ['Pune']]);
    (sheet['A2'] as XLSX.CellObject).c = [{ a: 'demo', t: `password=${demo.PASSWORD}` }];
    XLSX.utils.book_append_sheet(book, sheet, 'Cities');
    const xlsx = await run('a.xlsx', new Uint8Array(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer));
    expect(xlsx.clean).toBe(false);
    expect(xlsx.counts['secret-assignment']).toBe(1);

    const parts = unzipSync(demo.docx(['Nothing here']));
    parts['word/header1.xml'] = strToU8(`<w:hdr><w:p><w:r><w:t>Send it to ${demo.email(1)}</w:t></w:r></w:p></w:hdr>`);
    const docx = await run('a.docx', zipSync(parts));
    expect(docx.clean).toBe(false);
    expect(docx.counts.email).toBe(1);
  });

  it('says what it could not check in a zip', async () => {
    const out = await run('a.zip', demo.zip({ 'a.txt': strToU8('hello'), 'photo.png': new Uint8Array([1]) }));
    expect(out).toMatchObject({ clean: true, unchecked: 1 });
  });

  it('says what a cleaned workbook leaves behind', async () => {
    expect((await run('a.xlsx', demo.xlsx())).kept).toContain('Values only, comments and styling not kept');
  });
});
