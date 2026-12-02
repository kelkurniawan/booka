"use client";

import { useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LOCALES, LOCALE_LABEL, type Locale } from "@/i18n/locales";

import { saveLocale } from "./actions";

/** Pemilih bahasa dashboard; label tiap bahasa ditulis dalam aksaranya sendiri. */
export function LanguageForm() {
  const t = useTranslations("settings.language");
  const current = useLocale();
  const [value, setValue] = useState<Locale>(current);
  const [pending, startTransition] = useTransition();

  function onChange(next: Locale) {
    setValue(next);
    startTransition(async () => {
      const res = await saveLocale(next);
      // Tanpa toast sukses: seluruh UI berganti bahasa, dan t di sini masih bahasa lama.
      if (!res.ok) {
        setValue(current);
        toast.error(t("failed"));
      }
    });
  }

  return (
    <Card className="max-w-lg" data-tour="settings-language">
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{t("description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <label htmlFor="locale" className="sr-only">
          {t("label")}
        </label>
        <select
          id="locale"
          value={value}
          disabled={pending}
          onChange={(e) => onChange(e.target.value as Locale)}
          className="border-input bg-background h-11 w-full rounded-md border px-3 text-sm"
        >
          {LOCALES.map((l) => (
            <option key={l} value={l}>
              {LOCALE_LABEL[l]}
            </option>
          ))}
        </select>
      </CardContent>
    </Card>
  );
}
