"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { BookingPageShell } from "@/components/booking-page/page-shell";
import { LinksSection } from "@/components/booking-page/links-section";
import { BookingProfileHeader } from "@/components/booking-page/profile-header";
import { SocialIcons } from "@/components/booking-page/social-icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isSafeLinkUrl } from "@/lib/funnel/pixel-ids";
import { applyPlacement, type LinkPlacement } from "@/lib/funnel/link-placement";
import { ROUTES } from "@/lib/routes";
import type { ResolvedTheme } from "@/lib/theme/types";

import { saveMerchantLinks } from "./actions";

type Row = { id: string; label: string; url: string; isVisible: boolean };
type Contacts = { instagram: string | null; tiktok: string | null; whatsapp: string | null };

const MAX_LINKS = 8;
const PLACEMENTS: LinkPlacement[] = ["BEFORE_SERVICES", "AFTER_SERVICES", "END"];

export function LinksEditor({
  initialLinks,
  initialShowSocial,
  initialPublicWhatsapp,
  hiddenLinks,
  initialPlacement,
  theme,
  name,
  bio,
  avatarUrl,
  contacts,
}: {
  initialLinks: Row[];
  initialShowSocial: boolean;
  initialPublicWhatsapp: boolean;
  hiddenLinks: boolean;
  initialPlacement: LinkPlacement;
  theme: ResolvedTheme;
  name: string;
  bio: string | null;
  avatarUrl: string | null;
  contacts: Contacts | null;
}) {
  const t = useTranslations("links.editor");
  const tc = useTranslations("common.actions");
  const [rows, setRows] = useState(initialLinks);
  const [showSocial, setShowSocial] = useState(initialShowSocial);
  const [publicWhatsapp, setPublicWhatsapp] = useState(initialPublicWhatsapp);
  const [placement, setPlacement] = useState(initialPlacement);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const patch = (i: number, p: Partial<Row>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const move = (i: number, d: -1 | 1) =>
    setRows((r) => {
      const n = [...r];
      [n[i], n[i + d]] = [n[i + d], n[i]];
      return n;
    });
  const urlBad = (r: Row) => (submitted || r.url.trim() !== "https://") && !isSafeLinkUrl(r.url.trim());
  const labelBad = (r: Row) => submitted && r.label.trim() === "";

  const save = () => {
    setSubmitted(true);
    setError(null);
    if (rows.some((r) => !isSafeLinkUrl(r.url.trim()) || r.label.trim() === "")) {
      setError(t("checkInput"));
      return;
    }
    startTransition(async () => {
      const res = await saveMerchantLinks({
        links: rows.map((r) => ({ ...r, label: r.label.trim(), url: r.url.trim() })),
        showSocialIcons: showSocial,
        publicWhatsapp,
        placement,
      });
      if (res.ok) toast.success(t("saved"));
      else setError(res.message);
    });
  };

  const kontak = [
    contacts?.instagram && `@${contacts.instagram.replace(/^@/, "")} (Instagram)`,
    contacts?.tiktok && `@${contacts.tiktok.replace(/^@/, "")} (TikTok)`,
    contacts?.whatsapp && `${contacts.whatsapp} (WhatsApp)`,
  ].filter(Boolean);

  const urutan = applyPlacement(null, placement).filter((s) => s === "LINKS" || s === "SERVICES");

  return (
    <div className="mt-6 flex flex-wrap items-start gap-4">
      <div className="flex min-w-0 flex-[999_1_460px] flex-col gap-4">
        {hiddenLinks && (
          <p role="status" className="text-muted-foreground rounded-xl border border-dashed p-3 text-sm">
            {t("hiddenNotice")}{" "}
            <Link href={ROUTES.appearance} className="text-foreground font-semibold underline">{t("hiddenAction")}</Link>
          </p>
        )}
        <section aria-labelledby="links-h" className="flex flex-col gap-3 rounded-xl border p-4">
          <div className="flex items-center gap-2.5">
            <h2 id="links-h" className="flex-1 text-[15px] font-semibold">{t("heading")}</h2>
            <span className="text-muted-foreground text-sm">{t("count", { count: rows.length, max: MAX_LINKS })}</span>
          </div>

          {rows.length === 0 ? (
            <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-sm">
              {t("empty")}
            </p>
          ) : (
            <ol className="flex flex-col gap-2.5">
              {rows.map((r, i) => {
                const bad = urlBad(r);
                return (
                  <li
                    key={r.id}
                    className={`flex items-start gap-2.5 rounded-[10px] border p-2.5 ${bad ? "border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/30" : ""}`}
                  >
                    <div className="flex flex-col gap-1">
                      <Button type="button" variant="outline" size="icon" className="size-8" aria-label={t("moveUp", { label: r.label })} disabled={i === 0 || pending} onClick={() => move(i, -1)}>
                        <ChevronUp aria-hidden />
                      </Button>
                      <Button type="button" variant="outline" size="icon" className="size-8" aria-label={t("moveDown", { label: r.label })} disabled={i === rows.length - 1 || pending} onClick={() => move(i, 1)}>
                        <ChevronDown aria-hidden />
                      </Button>
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <Input value={r.label} maxLength={40} aria-label={t("linkText", { n: i + 1 })} aria-invalid={labelBad(r)} onChange={(e) => patch(i, { label: e.target.value })} />
                      <Input value={r.url} inputMode="url" aria-label={t("linkUrl", { n: i + 1 })} aria-invalid={bad} onChange={(e) => patch(i, { url: e.target.value })} />
                      {labelBad(r) ? <span role="alert" className="text-sm text-red-700 dark:text-red-400">{t("labelRequired")}</span> : null}
                      {bad ? <span role="alert" className="text-sm text-red-700 dark:text-red-400">{t("urlError")}</span> : null}
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      <label className="flex cursor-pointer items-center gap-1.5 text-sm">
                        <input type="checkbox" className="size-[18px] accent-black dark:accent-white" checked={r.isVisible} onChange={(e) => patch(i, { isVisible: e.target.checked })} />
                        {t("show")}
                      </label>
                      <Button type="button" variant="ghost" size="sm" className="text-red-700 dark:text-red-400" aria-label={t("deleteLabel", { label: r.label })} onClick={() => setRows((x) => x.filter((_, j) => j !== i))}>
                        {t("delete")}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          <Button
            type="button"
            variant="outline"
            className="self-start border-dashed"
            disabled={rows.length >= MAX_LINKS}
            // Label bawaan tersimpan apa adanya, jadi memakai bahasa merchant saat dibuat.
            onClick={() => setRows((r) => [...r, { id: crypto.randomUUID(), label: t("newLabel"), url: "https://", isVisible: true }])}
          >
            {t("add")}
          </Button>
          <span className="text-muted-foreground text-xs">
            {t("iconHint")}
          </span>
        </section>

        <section aria-labelledby="sos-h" className="flex flex-col gap-2.5 rounded-xl border p-4">
          <h2 id="sos-h" className="text-[15px] font-semibold">{t("socialTitle")}</h2>
          <label className="flex min-h-8 cursor-pointer items-center gap-2.5 text-sm">
            <input type="checkbox" className="size-[18px] accent-black dark:accent-white" checked={showSocial} onChange={(e) => setShowSocial(e.target.checked)} />
            {t("showSocial")}
          </label>
          <label className="flex min-h-8 cursor-pointer items-center gap-2.5 text-sm">
            <input type="checkbox" className="size-[18px] accent-black dark:accent-white" checked={publicWhatsapp} onChange={(ev) => setPublicWhatsapp(ev.target.checked)} />
            {t("showWhatsapp")}
          </label>
          <p className="text-muted-foreground text-sm">{t("whatsappNote")}</p>
          <p className="text-muted-foreground text-sm">
            {kontak.length > 0 ? t("contactFrom", { contacts: kontak.join(", ") }) : t("contactNone")}
            <Link href={ROUTES.settings} className="text-foreground font-semibold underline">{t("changeInSettings")}</Link>
          </p>
        </section>

        <section aria-labelledby="letak-h" className="flex flex-wrap items-center gap-3 rounded-xl border p-4">
          <h2 id="letak-h" className="text-[15px] font-semibold">{t("placementTitle")}</h2>
          <select
            aria-labelledby="letak-h"
            value={placement}
            onChange={(e) => setPlacement(e.target.value as LinkPlacement)}
            className="border-input bg-background h-9 rounded-lg border px-2.5 text-sm"
          >
            {PLACEMENTS.map((p) => (
              <option key={p} value={p}>{t(`placement.${p}`)}</option>
            ))}
          </select>
          <span className="text-muted-foreground text-sm">
            {t.rich("orderNote", { link: (chunks) => <Link href={ROUTES.appearance} className="underline">{chunks}</Link> })}
          </span>
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={save} disabled={pending}>{pending ? tc("saving") : tc("save")}</Button>
          {error ? <span role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</span> : null}
        </div>
      </div>

      <aside aria-label={t("previewAria")} className="max-w-[320px] min-w-[280px] flex-[1_1_280px]">
        <span className="text-muted-foreground mb-2 block text-xs">{t("preview")}</span>
        <div className="mx-auto w-full overflow-hidden rounded-[2rem] border-[6px] border-neutral-800" style={{ transform: "translateZ(0)" }}>
          <div className="max-h-[620px] overflow-y-auto">
            <BookingPageShell theme={theme} className="min-h-0" innerClassName="min-h-0" preview>
              <BookingProfileHeader
                name={name}
                bio={bio}
                avatarUrl={avatarUrl}
                theme={theme}
                socials={showSocial && contacts ? <SocialIcons name={name} {...contacts} /> : null}
              />
              {urutan.map((s) =>
                s === "LINKS" ? (
                  <LinksSection key={s} links={rows.filter((r) => r.isVisible)} />
                ) : (
                  <div key={s} aria-hidden className="text-muted-foreground flex h-10 items-center justify-center border border-dashed text-xs" style={{ borderRadius: "var(--radius)" }}>
                    {t("servicesPlaceholder")}
                  </div>
                ),
              )}
            </BookingPageShell>
          </div>
        </div>
      </aside>
    </div>
  );
}
