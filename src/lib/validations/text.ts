/**
 * Postgres menolak NUL (`\u0000`) di kolom text dengan 22P05, jadi isian
 * publik yang lolos Zod bisa jatuh jadi 500. Karakter kontrol C0 lain juga
 * tidak pernah sah di isian, kecuali tab dan baris baru di teks multi-baris.
 */
export const CONTROL_CHAR_MESSAGE = "Teks berisi karakter yang tidak didukung. Hapus lalu ketik ulang.";

const ANY_CONTROL = /[\u0000-\u001f\u007f]/;
// Tab (09), LF (0a), dan CR (0d) dibolehkan.
const CONTROL_EXCEPT_LINES = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

/** Untuk `.refine`: nama, kode, atribusi (satu baris). */
export const isSingleLineText = (value: string) => !ANY_CONTROL.test(value);

/** Untuk `.refine`: catatan dan deskripsi (boleh tab dan baris baru). */
export const isMultiLineText = (value: string) => !CONTROL_EXCEPT_LINES.test(value);
