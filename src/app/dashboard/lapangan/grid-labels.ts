import type { getTranslations } from "next-intl/server";

import { formatRupiah } from "@/lib/format";

import type { ScheduleGridLabels } from "./schedule-grid";

/** Teks grid jadwal dari katalog `courts` (grid.*, counts.*); dipakai halaman Lapangan dan Jadwal. */
export function gridLabels(t: Awaited<ReturnType<typeof getTranslations<"courts">>>): ScheduleGridLabels {
  return {
    other: t("grid.other"),
    range: (start, end) => t("grid.range", { start, end }),
    pay: (b, pay) => {
      if (pay.group === "PERMINTAAN") return t("grid.pay.request");
      if (pay.group === "DP") return t("grid.pay.deposit", { paid: formatRupiah(b.amountDueNow), rest: formatRupiah(b.amountDueOnSite) });
      if (pay.group === "LUNAS") return b.amountDueNow === 0 && b.amountDueOnSite === 0 ? t("grid.pay.free") : t("grid.pay.paid");
      return b.status === "PENDING" ? t("grid.pay.waitingQris") : t("grid.pay.onSite");
    },
    aria: (p) => t("grid.aria", p),
    counts: {
      empty: t("counts.empty"),
      summary: (c) =>
        t("counts.summary", { total: c.total, paid: c.lunas, deposit: c.dp, unpaid: c.belum, requests: c.permintaan }),
    },
  };
}
