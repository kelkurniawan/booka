export type Cell = string | number | null;
export type CsvSection = { title: string; rows: Cell[][] };

// Sel diawali karakter ini dibaca Excel/Sheets sebagai rumus; nama layanan dan kode voucher dari pengguna.
const FORMULA = /^[=+\-@\t\r]/;

export function csvCell(v: Cell): string {
  if (v === null) return "";
  if (typeof v === "number") return String(v);
  const s = FORMULA.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** UTF-8 BOM, koma, CRLF; satu blok per bagian (baris judul, baris data, baris kosong). */
export function toCsv(sections: CsvSection[]): string {
  const blocks = sections.map((s) => [[s.title], ...s.rows].map((r) => r.map(csvCell).join(",")).join("\r\n"));
  return "﻿" + blocks.join("\r\n\r\n") + "\r\n";
}
