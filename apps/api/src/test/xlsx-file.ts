import { deflateRawSync } from 'node:zlib';

/** A small .xlsx with one sheet, as a spreadsheet program writes it: texts shared, numbers in place, everything compressed. */
export function xlsxFile(rows: readonly Record<string, string | number>[]): Buffer {
  const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const texts: string[] = [];
  const sheetRows = rows.map((row, index) => {
    const cells = Object.entries(row).map(([column, value]) =>
      typeof value === 'number'
        ? `<c r="${column}${index + 1}" s="1"><v>${value}</v></c>`
        : `<c r="${column}${index + 1}" t="s"><v>${texts.push(value) - 1}</v></c>`,
    );
    return `<row r="${index + 1}">${cells.join('')}</row>`;
  });
  return zip({
    'xl/sharedStrings.xml': `<sst>${texts.map(text => `<si><t xml:space="preserve">${escape(text)}</t></si>`).join('')}</sst>`,
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${sheetRows.join('')}</sheetData></worksheet>`,
  });
}

function zip(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text, 'utf8'));
    const local = Buffer.alloc(30);
    local.write('PK\x03\x04', 'latin1');
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.write('PK\x01\x02', 'latin1');
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    locals.push(local, Buffer.from(name), data);
    directory.push(entry, Buffer.from(name));
    offset += 30 + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...directory, end]);
}
