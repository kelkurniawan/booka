import { Button } from "@/components/ui/button";
import { DEMO_SECTOR_INFO, isDemoSector } from "@/lib/demo/sectors";

import { leaveDemoAccount } from "./leave-action";

/** Bilah penanda akun demo di atas dashboard, dengan jalan kembali ke akun utama. */
export function DemoBar({ sector }: { sector: string | null }) {
  const label = isDemoSector(sector) ? DEMO_SECTOR_INFO[sector].label : "";
  return (
    <div
      data-print="hidden"
      role="note"
      className="bg-primary text-primary-foreground flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm"
    >
      <span className="font-medium">Mode demo: {label}</span>
      <form action={leaveDemoAccount}>
        <Button type="submit" size="sm" variant="secondary">
          Kembali ke akun utama
        </Button>
      </form>
    </div>
  );
}
