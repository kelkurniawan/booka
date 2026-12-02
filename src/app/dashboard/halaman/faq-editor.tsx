"use client";

import { GripVertical, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { MEDIA_LIMITS } from "@/lib/media/limits";

export type FaqDraft = { id: string; question: string; answer: string };

export type FaqErrors = Record<string, { question?: string; answer?: string }>;

type FaqT = ReturnType<typeof useTranslations<"page.faq">>;

/**
 * Validasi per baris, dengan aturan yang sama seperti faqSchema.
 *
 * Ada di sini supaya kesalahan menempel pada baris yang bersangkutan. Kalau
 * hanya divalidasi di server, merchant dengan sepuluh pertanyaan cuma menerima
 * satu kalimat "Pertanyaan minimal 3 karakter" tanpa tahu baris mana yang
 * dimaksud.
 */
export function validasiFaqs(faqs: FaqDraft[], t: FaqT): FaqErrors {
  const errors: FaqErrors = {};
  for (const faq of faqs) {
    const baris: { question?: string; answer?: string } = {};
    const q = faq.question.trim();
    const a = faq.answer.trim();

    if (q.length === 0) baris.question = t("questionEmpty");
    else if (q.length < 3) baris.question = t("questionShort");

    if (a.length === 0) baris.answer = t("answerEmpty");

    if (baris.question || baris.answer) errors[faq.id] = baris;
  }
  return errors;
}

/**
 * Daftar FAQ yang bisa disusun merchant.
 *
 * Keadaan kosong sengaja menyebut akibatnya secara gamblang: inilah satu-satunya
 * tempat merchant bisa tahu bahwa bagian FAQ memang tidak akan muncul sama
 * sekali di halamannya selama ini kosong.
 */
export function FaqEditor({
  faqs,
  errors,
  onChange,
}: {
  faqs: FaqDraft[];
  errors: FaqErrors;
  onChange: (faqs: FaqDraft[]) => void;
}) {
  const t = useTranslations("page.faq");
  const penuh = faqs.length >= MEDIA_LIMITS.maxFaqs;

  const ubah = (id: string, bagian: Partial<FaqDraft>) =>
    onChange(faqs.map((faq) => (faq.id === id ? { ...faq, ...bagian } : faq)));

  const hapus = (id: string) => onChange(faqs.filter((faq) => faq.id !== id));

  const geser = (index: number, arah: -1 | 1) => {
    const tujuan = index + arah;
    if (tujuan < 0 || tujuan >= faqs.length) return;
    const salinan = [...faqs];
    [salinan[index], salinan[tujuan]] = [salinan[tujuan], salinan[index]];
    onChange(salinan);
  };

  return (
    <div className="flex flex-col gap-3">
      {faqs.length === 0 ? (
        <p className="text-muted-foreground border-border border border-dashed p-4 text-sm text-pretty">
          {t("empty")}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {faqs.map((faq, index) => {
            const galat = errors[faq.id];
            return (
            <li
              key={faq.id}
              data-invalid={Boolean(galat)}
              className="border-border data-[invalid=true]:border-destructive flex flex-col gap-2 border p-3"
            >
              <div className="flex items-center gap-2">
                <GripVertical
                  className="text-muted-foreground size-4 shrink-0"
                  aria-hidden
                />
                <Input
                  value={faq.question}
                  onChange={(e) => ubah(faq.id, { question: e.target.value })}
                  placeholder={t("questionPlaceholder")}
                  maxLength={200}
                  aria-label={t("questionLabel", { n: index + 1 })}
                  aria-invalid={Boolean(galat?.question)}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => hapus(faq.id)}
                  aria-label={t("deleteLabel", { n: index + 1 })}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
              {galat?.question ? (
                <p className="text-destructive text-xs">{galat.question}</p>
              ) : null}
              <Textarea
                value={faq.answer}
                onChange={(e) => ubah(faq.id, { answer: e.target.value })}
                placeholder={t("answerPlaceholder")}
                maxLength={1000}
                rows={3}
                aria-label={t("answerLabel", { n: index + 1 })}
                aria-invalid={Boolean(galat?.answer)}
              />
              {galat?.answer ? (
                <p className="text-destructive text-xs">{galat.answer}</p>
              ) : null}
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => geser(index, -1)}
                  disabled={index === 0}
                >
                  {t("up")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => geser(index, 1)}
                  disabled={index === faqs.length - 1}
                >
                  {t("down")}
                </Button>
              </div>
            </li>
            );
          })}
        </ul>
      )}

      <div className="flex items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={penuh}
          onClick={() =>
            onChange([
              ...faqs,
              { id: crypto.randomUUID(), question: "", answer: "" },
            ])
          }
        >
          <Plus className="size-4" />
          {t("add")}
        </Button>
        {penuh ? (
          <span className="text-muted-foreground text-xs">
            {t("max", { max: MEDIA_LIMITS.maxFaqs })}
          </span>
        ) : null}
      </div>
    </div>
  );
}
