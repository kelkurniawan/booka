/** Kode "BK-7F3A21" (atau tanpa BK/tanda hubung/spasi) jadi rentang id uuid; null jika bukan 6 hex. */
export function codeToIdRange(input: string): { gte: string; lte: string } | null {
  const m = /^(?:bk)?[\s-]*([0-9a-f]{6})$/i.exec(input.trim());
  if (!m) return null;
  const p = m[1].toLowerCase();
  return {
    gte: `${p}00-0000-0000-0000-000000000000`,
    lte: `${p}ff-ffff-ffff-ffff-ffffffffffff`,
  };
}
