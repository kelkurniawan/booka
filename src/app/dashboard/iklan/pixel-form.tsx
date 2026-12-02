"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

import { saveTracking, type TrackingErrors } from "./actions";

export type TrackingValues = {
  metaPixelId: string;
  tiktokPixelId: string;
  ga4MeasurementId: string;
  metaEnabled: boolean;
  tiktokEnabled: boolean;
  ga4Enabled: boolean;
};

type Key = "meta" | "tiktok" | "ga4";
const CARDS: { key: Key; id: "metaPixelId" | "tiktokPixelId" | "ga4MeasurementId"; on: "metaEnabled" | "tiktokEnabled" | "ga4Enabled"; idLabel: "pixelId" | "measurementId" }[] = [
  { key: "meta", id: "metaPixelId", on: "metaEnabled", idLabel: "pixelId" },
  { key: "tiktok", id: "tiktokPixelId", on: "tiktokEnabled", idLabel: "pixelId" },
  { key: "ga4", id: "ga4MeasurementId", on: "ga4Enabled", idLabel: "measurementId" },
];

const EVENTS = [
  { key: "view", meta: "PageView", tt: "Pageview", ga: "page_view" },
  { key: "service", meta: "ViewContent", tt: "ViewContent", ga: "view_item" },
  { key: "checkout", meta: "InitiateCheckout", tt: "InitiateCheckout", ga: "begin_checkout" },
  { key: "booked", meta: "Lead", tt: "SubmitForm", ga: "generate_lead" },
  { key: "paid", meta: "Purchase", tt: "CompletePayment", ga: "purchase" },
] as const;

export function PixelForm({ initial, pageUrl }: { initial: TrackingValues; pageUrl: string | null }) {
  const t = useTranslations("ads.pixel");
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<TrackingErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const save = () => {
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      const res = await saveTracking(v);
      if (res.ok) toast.success(t("saved"));
      else {
        setErrors(res.fieldErrors ?? {});
        setFormError(res.fieldErrors ? null : res.message);
      }
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-end gap-3">
        {formError ? <p role="alert" className="text-destructive text-sm">{formError}</p> : null}
        <Button type="button" onClick={save} disabled={pending}>{pending ? t("saving") : t("save")}</Button>
      </div>
      <div className="flex flex-wrap gap-3">
        {CARDS.map((c) => {
          const error = errors[c.id];
          const title = t(`cards.${c.key}.title`);
          return (
            <section key={c.key} aria-label={title} className="flex flex-[1_1_260px] flex-col gap-2.5 rounded-xl border p-4">
              <div className="flex items-center gap-2.5">
                <h2 className="flex-1 text-[15px] font-semibold">{title}</h2>
                <Switch checked={v[c.on]} aria-label={t("enable", { title })} onCheckedChange={(on) => setV({ ...v, [c.on]: on })} />
              </div>
              <label htmlFor={`px-${c.key}`} className="font-medium text-sm">{t(c.idLabel)}</label>
              <Input
                id={`px-${c.key}`}
                className="font-mono"
                value={v[c.id]}
                placeholder={t(`cards.${c.key}.placeholder`)}
                aria-invalid={error ? true : undefined}
                onChange={(e) => setV({ ...v, [c.id]: e.target.value })}
              />
              {error ? <span role="alert" className="text-destructive text-[13px]">{error}</span> : null}
              <span className="text-muted-foreground text-xs">{t(`cards.${c.key}.where`)}</span>
            </section>
          );
        })}
      </div>
      <section aria-labelledby="ev-h" className="overflow-hidden rounded-xl border">
        <div className="flex flex-col gap-0.5 border-b p-3.5">
          <h2 id="ev-h" className="text-[15px] font-semibold">{t("eventsTitle")}</h2>
          <p className="text-muted-foreground text-[13px]">{t("eventsNote")}</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] border-collapse text-sm">
            <thead>
              <tr className="text-muted-foreground text-left [&>th]:border-b [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-medium">
                <th scope="col">{t("colPage")}</th>
                <th scope="col">{/* i18n-ignore */}Meta</th>
                <th scope="col">{/* i18n-ignore */}TikTok</th>
                <th scope="col">{t("colGa")}</th>
              </tr>
            </thead>
            <tbody className="[&_td]:border-b [&_td]:px-3 [&_td]:py-2.5 [&_td]:align-top [&_tr:last-child_td]:border-b-0">
              {EVENTS.map((e) => (
                <tr key={e.key}>
                  <td>
                    <span className="font-medium">{t(`events.${e.key}.what`)}</span>
                    <br />
                    <span className="text-muted-foreground text-xs">{t(`events.${e.key}.note`)}</span>
                  </td>
                  <td><code className="font-mono text-[13px]">{e.meta}</code></td>
                  <td><code className="font-mono text-[13px]">{e.tt}</code></td>
                  <td><code className="font-mono text-[13px]">{e.ga}</code></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <div className="flex flex-wrap gap-3">
        <section aria-labelledby="priv-h" className="bg-muted/40 flex flex-[1_1_320px] flex-col gap-1.5 rounded-xl px-4 py-3.5">
          <h2 id="priv-h" className="text-sm font-semibold">{t("privacyTitle")}</h2>
          <p className="text-foreground/80 text-sm leading-normal">
            {t("privacyBody")}
          </p>
        </section>
        <section aria-labelledby="tes-h" className="flex flex-[1_1_320px] flex-col gap-1.5 rounded-xl border px-4 py-3.5">
          <h2 id="tes-h" className="text-sm font-semibold">{t("testTitle")}</h2>
          <p className="text-foreground/80 text-sm leading-normal">
            {t("testBody")}
          </p>
          {pageUrl ? (
            <a href={pageUrl} target="_blank" rel="noopener noreferrer" className="flex min-h-8 items-center self-start text-sm font-semibold underline-offset-4 hover:underline">
              {t("openPage")}
            </a>
          ) : null}
        </section>
      </div>
      <p className="text-muted-foreground flex items-center gap-2 text-sm">
        <span className="rounded-full border px-2 py-0.5 text-xs font-semibold">{t("soon")}</span>
        {t("soonBody")}
      </p>
    </div>
  );
}
