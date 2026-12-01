import { SectionCard } from "./section-card";

/** Pengganti satu bagian yang gagal; bagian lain tetap tampil. Muat ulang = URL yang sama. */
export function SectionError({
  id,
  title,
  message = "Bagian ini gagal dimuat.",
  retryHref,
}: {
  id: string;
  title: string;
  message?: string;
  retryHref: string;
}) {
  return (
    <SectionCard id={id} title={title}>
      <div role="alert" className="flex flex-col items-start gap-2">
        <p className="text-muted-foreground text-sm">{message}</p>
        <a href={retryHref} className="hover:bg-muted inline-flex min-h-11 items-center rounded-md border px-3 text-sm font-medium">
          Muat ulang bagian ini
        </a>
      </div>
    </SectionCard>
  );
}
