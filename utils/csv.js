// Reads CSV text (as Excel's "Save As > CSV" writes it) into rows of fields:
// quoted fields may hold commas, quotes ("") and line breaks; blank lines are
// dropped. The separator is a comma, or a semicolon when the first line has
// more of those (Excel in some regions).
function parseCsv(text) {
  const source = String(text ?? '').replace(/^﻿/, '');
  const firstLine = source.split(/\r?\n/, 1)[0];
  const separator = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char !== '"') field += char;
      else if (source[i + 1] === '"') { field += '"'; i += 1; }
      else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === separator) { row.push(field); field = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i += 1;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += char;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((fields) => fields.some((value) => value.trim()));
}

// A CSV file's bytes as text: UTF-8, or Windows-1252 (Excel's plain "CSV" on
// Windows) when the bytes are not UTF-8, so "Ñ" survives either way.
function decodeCsv(bytes) {
  const utf8 = new TextDecoder('utf-8').decode(bytes);
  return utf8.includes('�') ? new TextDecoder('windows-1252').decode(bytes) : utf8;
}

module.exports = { parseCsv, decodeCsv };
