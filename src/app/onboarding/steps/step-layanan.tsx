"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { OptionCard, OptionCardGroup } from "@/components/ui/option-card";
import { findBusinessType, type ServiceTemplate } from "@/lib/business/catalog";
import { validationText } from "@/lib/i18n-errors";
import { wizardServiceSchema } from "@/lib/validations/onboarding";

import { priceHintText, templateName } from "../catalog-text";
import type { WizardAnswers, WizardServiceAnswer } from "../wizard-state";

/** Template katalog dengan `name` sesuai bahasa merchant dan `value` = nama katalog sebagai kunci. */
type TemplateOption = ServiceTemplate & { value: string };

/** Nilai OptionCard untuk kartu "Tulis sendiri" -- bukan nama template mana pun. */
const SENDIRI = "sendiri";

/**
 * Langkah 2: layanan pertama.
 *
 * TIDAK PERNAH maju otomatis. Setiap kolom di sini diketik, dan layar yang
 * berpindah sendiri sedetik setelah merchant selesai mengetik harga adalah
 * cara tercepat membuat pekerjaannya hilang.
 */
export function StepLayanan({
  answers,
  onBack,
  onDone,
}: {
  answers: WizardAnswers;
  onBack: () => void;
  onDone: (service: WizardServiceAnswer) => void;
}) {
  const t = useTranslations("onboarding");
  const tv = useTranslations("validation");
  const typeSlug = answers.typeSlug;
  // Nama layanan template mengikuti bahasa merchant: itu data layanannya sendiri.
  // `value` tetap nama katalog (kunci stabil), `name` yang tampil dan tersimpan.
  const templates: TemplateOption[] = typeSlug
    ? (findBusinessType(typeSlug)?.templates ?? []).map((template, index) => ({
        ...template,
        value: template.name,
        name: templateName(t, typeSlug, index, template),
      }))
    : [];

  const [pilihan, setPilihan] = useState<string | null>(() =>
    tebakPilihan(templates, answers.service),
  );
  const [name, setName] = useState(answers.service?.name ?? "");
  const [duration, setDuration] = useState(
    answers.service ? String(answers.service.durationMinutes) : "",
  );
  // Harga TIDAK PERNAH diisi template. Berapa merchant memasang harga adalah
  // keputusannya, bukan tebakan kami -- template hanya memberi rentang wajar.
  const [price, setPrice] = useState(answers.service?.price ?? "");

  const templateTerpilih =
    pilihan && pilihan !== SENDIRI
      ? (templates.find((template) => template.value === pilihan) ?? null)
      : null;
  // Template sewa: durasi = lama main minimum, ditetapkan template, bukan isian.
  const court = templateTerpilih?.court ?? null;

  const hasil = wizardServiceSchema.safeParse({
    name,
    duration_minutes: duration,
    price,
  });

  const errors = hasil.success ? {} : ambilErrors(hasil.error.issues, (message) => validationText(tv, message));

  function pilihTemplate(value: string) {
    setPilihan(value);
    if (value === SENDIRI) {
      setName("");
      setDuration("");
      return;
    }
    const template = templates.find((item) => item.value === value);
    if (!template) return;
    setName(template.name);
    setDuration(String(template.durationMinutes));
  }

  function lanjut() {
    if (!hasil.success) return;
    onDone({
      name: hasil.data.name,
      durationMinutes: hasil.data.duration_minutes,
      // Harga dikirim sebagai STRING mentah. Nilai hasil coercion sengaja
      // dibuang di sini supaya schema di server tetap yang memutuskan, dan
      // string kosong tidak pernah berubah menjadi 0 dalam perjalanan.
      price,
      court,
    });
  }

  return (
    <div className="flex flex-col gap-8">
      {templates.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-medium">{t("layanan.pickHeading")}</h2>
          <OptionCardGroup aria-label={t("layanan.templatesAria")}>
            {templates.map((template) => (
              <OptionCard
                key={template.value}
                name="service_template"
                value={template.value}
                checked={pilihan === template.value}
                onSelect={pilihTemplate}
                label={template.name}
                description={
                  template.court
                    ? t("layanan.courtDescription")
                    : t("layanan.minutes", { count: template.durationMinutes })
                }
              />
            ))}
            <OptionCard
              name="service_template"
              value={SENDIRI}
              checked={pilihan === SENDIRI}
              onSelect={pilihTemplate}
              label={t("layanan.customLabel")}
              description={t("layanan.customDescription")}
            />
          </OptionCardGroup>
        </section>
      ) : null}

      <div className="flex flex-col gap-6">
        <Field data-invalid={Boolean(errors.name && name.length > 0)}>
          <FieldLabel htmlFor="wizard_service_name">{t("layanan.nameLabel")}</FieldLabel>
          <Input
            id="wizard_service_name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t("layanan.namePlaceholder")}
            maxLength={80}
            aria-invalid={Boolean(errors.name && name.length > 0)}
          />
          {errors.name && name.length > 0 ? (
            <FieldError>{errors.name}</FieldError>
          ) : (
            <FieldDescription>{t("layanan.nameHint")}</FieldDescription>
          )}
        </Field>

        <Field data-invalid={Boolean(errors.duration_minutes && duration.length > 0)}>
          <FieldLabel htmlFor="wizard_service_duration">{t("layanan.durationLabel")}</FieldLabel>
          <Input
            id="wizard_service_duration"
            type="number"
            inputMode="numeric"
            min={5}
            max={480}
            readOnly={court !== null}
            value={duration}
            onChange={(event) => setDuration(event.target.value)}
            placeholder="45"
            aria-invalid={Boolean(errors.duration_minutes && duration.length > 0)}
          />
          {errors.duration_minutes && duration.length > 0 ? (
            <FieldError>{errors.duration_minutes}</FieldError>
          ) : court ? (
            <FieldDescription>{t("layanan.courtDurationHint", { max: court.maxMinutes })}</FieldDescription>
          ) : (
            <FieldDescription>{t("layanan.durationHint")}</FieldDescription>
          )}
        </Field>

        <Field data-invalid={Boolean(errors.price && price.length > 0)}>
          <FieldLabel htmlFor="wizard_service_price">
            {court ? t("layanan.priceLabelCourt") : t("layanan.priceLabel")}
          </FieldLabel>
          <Input
            id="wizard_service_price"
            type="number"
            inputMode="numeric"
            min={0}
            value={price}
            onChange={(event) => setPrice(event.target.value)}
            placeholder="50000"
            aria-invalid={Boolean(errors.price && price.length > 0)}
          />
          {errors.price && price.length > 0 ? (
            <FieldError>{errors.price}</FieldError>
          ) : (
            <FieldDescription>
              {templateTerpilih
                ? priceHintText(t, templateTerpilih.priceHint)
                : t("layanan.priceDefaultHint")}
            </FieldDescription>
          )}
        </Field>
      </div>

      <div className="flex items-center justify-between gap-3">
        <Button type="button" variant="ghost" onClick={onBack} className="min-h-11">
          {t("back")}
        </Button>
        <Button
          type="button"
          onClick={lanjut}
          disabled={!hasil.success}
          className="min-h-11"
        >
          {t("next")}
        </Button>
      </div>
    </div>
  );
}

/**
 * Saat merchant kembali dari langkah berikutnya, kartu yang dulu dipilih harus
 * tetap tersorot. Template dikenali dari nama + durasi; kalau nilainya sudah
 * disunting sampai tidak cocok lagi, itu memang layanan tulisan sendiri.
 */
function tebakPilihan(
  templates: readonly TemplateOption[],
  service: WizardServiceAnswer | null,
): string | null {
  if (!service) return null;
  // Nama tersimpan bisa nama terjemahan (bahasa merchant) atau nama katalog Indonesia (cadangan lama).
  const cocok = templates.find(
    (template) =>
      (template.name === service.name || template.value === service.name) &&
      template.durationMinutes === service.durationMinutes,
  );
  return cocok?.value ?? SENDIRI;
}

function ambilErrors(
  issues: readonly { path: PropertyKey[]; message: string }[],
  translate: (message: string) => string,
): Partial<Record<"name" | "duration_minutes" | "price", string>> {
  const errors: Partial<Record<"name" | "duration_minutes" | "price", string>> = {};
  for (const issue of issues) {
    const key = issue.path[0];
    if (key === "name" || key === "duration_minutes" || key === "price") {
      errors[key] ??= translate(issue.message);
    }
  }
  return errors;
}
