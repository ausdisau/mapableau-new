import { ConnectorError } from "./abs-contract.mjs";

const MAX_CHAT_CHARS = 42000;

// The ABS CSV can contain quoted commas, escaped quotes, CRLF and quoted newlines.
function walkCsv(text, onHeader, onRow) {
  let columns = null, field = "", row = [], inQuotes = false, afterQuote = false;
  function bad() { throw new ConnectorError("invalid_abs_csv", "The ABS CSV was malformed. No partial observations were returned."); }
  function finishRow() {
    row.push(field);
    if (row.length > 1 || row[0] !== "") {
      if (!columns) {
        columns = row;
        if (!columns.includes("STRUCTURE_ID") && !columns.includes("DATAFLOW") && !columns.includes("DATAFLOW_ID")) bad();
        onHeader(columns);
      } else {
        if (row.length !== columns.length) bad();
        onRow(row);
      }
    }
    row = []; field = ""; afterQuote = false;
  }
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c !== '"') { field += c; continue; }
      if (text[i + 1] === '"') { field += '"'; i++; continue; }
      inQuotes = false; afterQuote = true; continue;
    }
    if (c === ",") { row.push(field); field = ""; afterQuote = false; }
    else if (c === "\r" || c === "\n") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      finishRow();
    } else if (c === '"' && !field && !afterQuote) inQuotes = true;
    else if (c === '"' || afterQuote) bad();
    else field += c;
  }
  if (inQuotes) bad();
  if (row.length || field || afterQuote) finishRow();
  return columns || [];
}

export function csvPage(text, offset, limit) {
  let count = 0, chars = 0, closedPage = false;
  const rows = [];
  const columns = walkCsv(text, () => {}, row => {
    if (count >= offset && rows.length < limit && !closedPage) {
      const length = JSON.stringify(row).length;
      if (length > MAX_CHAT_CHARS && !rows.length) throw new ConnectorError("row_too_large", "One observation exceeds the chat limit. Use the source download.");
      if (chars + length > MAX_CHAT_CHARS) closedPage = true;
      else { rows.push(row); chars += length; }
    }
    count++;
  });
  return { columns, rows, total_rows: count, returned: rows.length, offset,
    next_offset: offset + rows.length < count ? offset + rows.length : null };
}

export function filterCsv(text, selections) {
  const lines = [];
  let checks;
  const escape = value => /[",\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
  const write = row => lines.push(row.map(escape).join(","));
  walkCsv(text, columns => {
    checks = Object.entries(selections).map(([dim, values]) => {
      const index = columns.indexOf(dim);
      if (index < 0) throw new ConnectorError("invalid_snapshot", "An expected dimension was missing from the saved ABS table.");
      return [index, values];
    });
    write(columns);
  }, row => { if (checks.every(([index, values]) => values.has(row[index]))) write(row); });
  return lines.join("\r\n") + "\r\n";
}
