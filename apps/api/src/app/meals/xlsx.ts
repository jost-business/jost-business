import { inflateRawSync } from 'node:zlib';

/** A row of a sheet: the column's letters and the cell as text; empty cells are absent. */
export type SheetRow = Record<string, string>;

/** Far more than the food table needs, far less than a zip bomb wants. */
const MAX_ENTRY_BYTES = 200 * 1024 * 1024;

/**
 * Reads one sheet of an .xlsx file (a zip of XML files). Written for one
 * file we choose ourselves, the food table: values as text, no formulas,
 * dates or styles. That is little enough to not take a library for it, the
 * common ones being unmaintained on npm or large.
 */
export function readSheet(file: Buffer, sheet: number): SheetRow[] {
  const entries = zipEntries(file);
  const text = (name: string): string => {
    const entry = entries.get(name);
    if (!entry) throw new Error(`Not the expected .xlsx file: it has no ${name}`);
    return entry().toString('utf8');
  };
  const shared = entries.has('xl/sharedStrings.xml')
    ? [...text('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(match => richText(match[1]))
    : [];

  return [...text(`xl/worksheets/sheet${sheet}.xml`).matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)].map(([, cells = '']) => {
    const row: SheetRow = {};
    for (const [, column, attributes, content = ''] of cells.matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const type = /\bt="(\w+)"/.exec(attributes)?.[1];
      const value = type === 'inlineStr' ? richText(content) : decode(/<v[^>]*>([^<]*)<\/v>/.exec(content)?.[1] ?? '');
      const cell = (type === 's' ? shared[Number(value)] : value)?.trim();
      if (cell) row[column] = cell;
    }
    return row;
  });
}

/** The text of a cell with formatting inside is split into runs. */
function richText(xml: string): string {
  return decode([...xml.matchAll(/<t\b[^>]*>([^<]*)<\/t>/g)].map(match => match[1]).join(''));
}

function decode(xml: string): string {
  return xml
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&'); // last, or "&amp;lt;" would become "<"
}

/** The files of a zip by name, each unpacked when asked for. */
function zipEntries(zip: Buffer): Map<string, () => Buffer> {
  // The directory is at the end; its own end record holds where it starts
  const end = zip.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  if (end < 0) throw new Error('Not a zip file');
  const entries = new Map<string, () => Buffer>();
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    entries.set(name, () => {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + size);
      if (method === 0) return data;
      if (method === 8) return inflateRawSync(data, { maxOutputLength: MAX_ENTRY_BYTES });
      throw new Error(`Cannot unpack ${name}: compression method ${method}`);
    });
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return entries;
}
