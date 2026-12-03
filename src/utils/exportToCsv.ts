/**
 * Minimal, dependency-free CSV export with proper escaping.
 */

export interface CsvColumn<T> {
  header: string;
  value: (row: T) => string | number | null | undefined;
}

function escapeCsvValue(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const s = String(value);
  // Values containing commas, quotes or newlines must be quoted, and any
  // embedded quote doubled (RFC 4180).
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Build a CSV file from `rows` and trigger a browser download.
 * A UTF-8 BOM is prepended so Excel renders ₹ and other non-ASCII
 * characters correctly.
 */
export function exportToCsv<T>(
  filename: string,
  rows: T[],
  columns: CsvColumn<T>[],
): void {
  const lines = [
    columns.map((c) => escapeCsvValue(c.header)).join(','),
    ...rows.map((row) => columns.map((c) => escapeCsvValue(c.value(row))).join(',')),
  ];

  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}