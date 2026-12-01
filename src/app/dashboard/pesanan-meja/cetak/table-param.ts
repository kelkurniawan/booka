import { z } from "zod";

/**
 * `?meja=` halaman cetak QR. undefined: semua meja. Id: satu meja.
 * null: bukan uuid (atau dikirim ganda), yang tanpa ini dilempar Postgres (22P02).
 */
export function parsePrintTableParam(meja: string | string[] | undefined): string | null | undefined {
  if (meja === undefined || meja === "") return undefined;
  return typeof meja === "string" && z.guid().safeParse(meja).success ? meja : null;
}
