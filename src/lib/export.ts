import writeXlsxFile, { type Row } from 'write-excel-file/browser';
import { safeCsvCell } from './format';

export function downloadCsv(filename: string, columns: string[], rows: Record<string, unknown>[]): void {
  const lines = [
    columns.map(safeCsvCell).join(','),
    ...rows.map((r) => columns.map((c) => safeCsvCell(r[c])).join(',')),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function downloadExcel(filename: string, columns: string[], rows: Record<string, unknown>[]): Promise<void> {
  const headerRow: Row = columns.map((c) => ({
    value: c.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()),
    fontWeight: 'bold' as const,
  }));
  const dataRows: Row[] = rows.map((r) =>
    columns.map((c) => {
      const v = r[c];
      if (typeof v === 'number' && Number.isFinite(v)) {
        return { type: Number, value: v };
      }
      return { type: String, value: v === null || v === undefined ? '' : String(v) };
    }),
  );
  const outName = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  await writeXlsxFile([headerRow, ...dataRows], undefined, { worker: false }).toFile(outName);
}
