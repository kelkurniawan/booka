"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { ExternalLink, ImageUp, Loader2, Lock, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { validationText } from "@/lib/i18n-errors";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { PaymentSettings } from "@/lib/booking/payment-mode";
import { compressImage } from "@/lib/media/compress";
import { MEDIA_LIMITS, validateImageFile } from "@/lib/media/limits";
import { mediaFileName, mediaPathFromUrl, removeMedia, uploadMedia } from "@/lib/media/upload";
import { publicMediaUrl } from "@/lib/media/url";
import { ROUTES } from "@/lib/routes";
import { FONT_PAIR_LABELS } from "@/lib/theme/font-pairs";
import { isFreePreset, THEME_PRESETS } from "@/lib/theme/presets";
import { resolveTheme } from "@/lib/theme/resolve";
import { normalizeSectionOrder, PAGE_SECTIONS, type PageSection } from "@/lib/theme/sections";
import { cn } from "@/lib/utils";
import type {
  BackgroundStyle,
  CornerStyle,
  FontPair,
  MerchantFaq,
  MerchantLink,
  MerchantTheme,
  PublicBanner,
  Service,
  ServiceMedia,
  SubscriptionTier,
  TextScale,
  ThemePreset,
} from "@/types/database";

import { saveFaqs, updateProfileMedia, updateTheme } from "./actions";
import { INITIAL_APPEARANCE_STATE } from "./appearance-state";
import { BrandFields } from "./brand-fields";
import { ButtonStyleField } from "./button-style-field";
import { MotionFields } from "./motion-fields";
import { SectionOrderField } from "./section-order-field";
import { discardableDraftPath, type ThemeMediaKey } from "./theme-media";
import { FaqEditor, validasiFaqs, type FaqDraft } from "./faq-editor";
import { AppearancePreview } from "./preview-frame";

/** Bagian tema yang bisa disunting; cerminan kolom merchant_themes. */
type DraftTema = Omit<MerchantTheme, "merchant_id" | "created_at" | "updated_at" | "show_social_icons" | "public_whatsapp">;

const TEMA_KOSONG: DraftTema = {
  preset: "BERSIH",
  accent: null,
  background_style: "SOLID",
  background_color: null,
  background_image_path: null,
  background_overlay: 45,
  font_pair: null,
  text_scale: "SEDANG",
  corner_style: null,
  logo_path: null,
  cover_path: null,
  button_style: "FILLED",
  section_order: ["LINKS", "PROMO", "SERVICES", "FAQ"],
  hidden_sections: [],
  background_motion: "BENTUK",
  background_motion_speed: "SLOW",
};

const SKALA: TextScale[] = ["KECIL", "SEDANG", "BESAR"];

const SUDUT: CornerStyle[] = ["TAJAM", "LEMBUT", "BULAT"];

const GAYA_LATAR: BackgroundStyle[] = ["SOLID", "GRADIENT", "IMAGE", "MOTION"];

/** Kunci kecil bertanda Pro untuk kontrol yang belum terbuka di paket Starter. */
function GemboksPro({ aktif }: { aktif: boolean }) {
  const t = useTranslations("page");
  if (!aktif) return null;
  return (
    <Link href={ROUTES.billing} className="inline-flex items-center gap-1">
      <Badge variant="secondary" className="gap-1">
        <Lock className="size-3" />
        {t("pro")}
      </Badge>
    </Link>
  );
}

export function AppearanceEditor({
  tier,
  merchantId,
  username,
  name,
  bio,
  avatarUrl: avatarAwal,
  theme: temaAwal,
  services,
  mediaByService,
  faqs: faqsAwal,
  paymentSettings,
  banners,
  links,
  contacts,
}: {
  tier: SubscriptionTier;
  merchantId: string;
  username: string;
  name: string;
  bio: string | null;
  avatarUrl: string | null;
  theme: MerchantTheme | null;
  services: Service[];
  mediaByService: Record<string, ServiceMedia[]>;
  faqs: MerchantFaq[];
  paymentSettings: PaymentSettings;
  banners: PublicBanner[];
  links: Pick<MerchantLink, "id" | "label" | "url">[];
  contacts: { instagram: string | null; tiktok: string | null; whatsapp: string | null } | null;
}) {
  const t = useTranslations("page");
  const tf = useTranslations("page.faq");
  const tv = useTranslations("validation");
  const starter = tier === "STARTER";

  const [tema, setTema] = useState<DraftTema>(() =>
    temaAwal
      ? {
          preset: temaAwal.preset,
          accent: temaAwal.accent,
          background_style: temaAwal.background_style,
          background_color: temaAwal.background_color,
          background_image_path: temaAwal.background_image_path,
          background_overlay: temaAwal.background_overlay,
          font_pair: temaAwal.font_pair,
          text_scale: temaAwal.text_scale,
          corner_style: temaAwal.corner_style,
          logo_path: temaAwal.logo_path,
          cover_path: temaAwal.cover_path,
          button_style: temaAwal.button_style,
          section_order: temaAwal.section_order,
          hidden_sections: temaAwal.hidden_sections,
          background_motion: temaAwal.background_motion,
          background_motion_speed: temaAwal.background_motion_speed,
        }
      : TEMA_KOSONG,
  );
  // Salinan nilai yang benar-benar sudah tersimpan, untuk membedakan "sedang
  // dicoba-coba" dari "sudah dipakai pelanggan".
  const [temaTersimpan, setTemaTersimpan] = useState<DraftTema>(() => tema);
  const [avatarUrl, setAvatarUrl] = useState(avatarAwal);
  const [menghapusAvatar, setMenghapusAvatar] = useState(false);
  const [faqs, setFaqs] = useState<FaqDraft[]>(() =>
    faqsAwal.map((faq) => ({ id: faq.id, question: faq.question, answer: faq.answer })),
  );
  const [faqsTersimpan, setFaqsTersimpan] = useState<FaqDraft[]>(() =>
    faqsAwal.map((faq) => ({ id: faq.id, question: faq.question, answer: faq.answer })),
  );
  const [mengunggah, setMengunggah] = useState<"avatar" | "background" | "logo" | "cover" | null>(null);
  const [tampilan, setTampilan] = useState<"atur" | "preview">("atur");
  const [, mulaiTransisi] = useTransition();

  const [temaPending, mulaiSimpanTema] = useTransition();
  const [faqPending, mulaiSimpanFaqs] = useTransition();

  /**
   * Penyimpanan dijalankan lewat callback async, bukan useActionState +
   * useEffect. Snapshot "tersimpan" harus diperbarui tepat saat sebuah
   * penyimpanan berhasil, dan melakukannya di dalam efek berarti setState
   * sinkron di dalam efek -- render berantai, dan toast yang bisa muncul dua
   * kali kalau efeknya berjalan ulang. Di sini nilainya ditangkap sebelum
   * request berangkat, jadi perubahan yang dibuat merchant selagi request
   * berjalan tidak ikut terhitung sudah tersimpan.
   */
  function kirimTema(data: FormData) {
    const snapshot = tema;
    mulaiSimpanTema(async () => {
      const hasil = await updateTheme(INITIAL_APPEARANCE_STATE, data);
      if (hasil.status === "success") {
        setTemaTersimpan(snapshot);
        toast.success(hasil.message);
      } else {
        toast.error(hasil.message);
      }
    });
  }

  function kirimFaqs(data: FormData) {
    const snapshot = faqs;
    mulaiSimpanFaqs(async () => {
      const hasil = await saveFaqs(INITIAL_APPEARANCE_STATE, data);
      if (hasil.status === "success") {
        setFaqsTersimpan(snapshot);
        toast.success(hasil.message);
      } else {
        toast.error(hasil.message);
      }
    });
  }

  const temaBerubah = JSON.stringify(tema) !== JSON.stringify(temaTersimpan);
  const faqBerubah = JSON.stringify(faqs) !== JSON.stringify(faqsTersimpan);
  const adaPerubahan = temaBerubah || faqBerubah;

  // Halaman ini sengaja memakai tombol Simpan, bukan simpan otomatis -- etalase
  // merchant tidak boleh berubah sambil dicoba-coba. Konsekuensinya, menutup
  // tab tanpa menyimpan berarti pekerjaan hilang tanpa peringatan apa pun.
  useEffect(() => {
    if (!adaPerubahan) return;
    const cegah = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", cegah);
    return () => window.removeEventListener("beforeunload", cegah);
  }, [adaPerubahan]);

  const faqErrors = validasiFaqs(faqs, tf);
  const faqTidakValid = Object.keys(faqErrors).length > 0;

  // Preview memakai resolver yang sama dengan halaman publik, termasuk
  // pemangkasan paket -- jadi merchant STARTER melihat persis apa yang benar
  // benar akan tampil, bukan versi yang lebih bagus dari kenyataan.
  const temaJadi = useMemo(
    () => resolveTheme(tier, { ...tema, merchant_id: merchantId, created_at: "", updated_at: "", show_social_icons: true, public_whatsapp: false }),
    [tier, tema, merchantId],
  );

  const faqPreview: MerchantFaq[] = faqs
    .filter((faq) => faq.question.trim() !== "" && faq.answer.trim() !== "")
    .map((faq, index) => ({
      id: faq.id,
      merchant_id: merchantId,
      question: faq.question,
      answer: faq.answer,
      sort_order: index,
      created_at: "",
      updated_at: "",
    }));

  const kunciMedia: Record<"background" | "logo" | "cover", ThemeMediaKey> = {
    background: "background_image_path",
    logo: "logo_path",
    cover: "cover_path",
  };

  /** Buang unggahan draf yang belum pernah disimpan; berkas tersimpan dihapus server saat simpan. */
  async function buangDraf(kunci: ThemeMediaKey) {
    const draf = discardableDraftPath(temaTersimpan, tema, kunci);
    if (draf) await removeMedia([draf]);
  }

  async function unggahGambar(
    file: File,
    jenis: "avatar" | "background" | "logo" | "cover",
  ): Promise<void> {
    const galat = validateImageFile(file);
    if (galat) {
      toast.error(validationText(tv, galat));
      return;
    }

    setMengunggah(jenis);
    const avatarLama = jenis === "avatar" ? mediaPathFromUrl(avatarUrl) : null;
    let pathBaru: string | null = null;

    try {
      const { blob } = await compressImage(file, {
        maxSide:
          jenis === "avatar" || jenis === "logo"
            ? MEDIA_LIMITS.avatarMaxSide
            : MEDIA_LIMITS.backgroundMaxSide,
        square: jenis === "avatar" || jenis === "logo",
        ...(jenis === "cover" ? { aspect: 3 } : {}),
      });

      const awalan = jenis === "background" ? "bg" : jenis;
      pathBaru = `${merchantId}/${mediaFileName(awalan, "webp")}`;
      await uploadMedia(pathBaru, blob, "image/webp");

      if (jenis === "avatar") {
        const url = publicMediaUrl(pathBaru);
        setAvatarUrl(url);
        const data = new FormData();
        data.set("avatar_url", url);
        const hasil = await updateProfileMedia(INITIAL_APPEARANCE_STATE, data);
        if (hasil.status === "error") {
          // Kembalikan tampilan ke foto lama: barisnya tidak tersimpan, jadi
          // menampilkan foto baru akan berbohong soal apa yang dilihat
          // pelanggan.
          setAvatarUrl(avatarUrl);
          throw new Error(hasil.message ?? t("editor.photoSaveFailed"));
        }
        toast.success(t("editor.photoSaved"));
        // Berkas lama baru dihapus setelah penggantinya benar-benar mendarat.
        if (avatarLama) await removeMedia([avatarLama]);
      } else {
        const kunci = kunciMedia[jenis];
        await buangDraf(kunci);
        const baru = pathBaru;
        setTema((lama) => ({
          ...lama,
          ...(jenis === "background" ? { background_style: "IMAGE" as const } : {}),
          [kunci]: baru,
        }));
      }
    } catch (error) {
      // Berkas sudah terlanjur mendarat tapi rangkaiannya gagal -- bersihkan,
      // jangan tinggalkan berkas yatim di bucket.
      if (pathBaru) await removeMedia([pathBaru]);
      toast.error(error instanceof Error ? validationText(tv, error.message, t("editor.uploadFailed")) : t("editor.uploadFailed"));
    } finally {
      setMengunggah(null);
    }
  }

  function hapusMerek(jenis: "logo" | "cover") {
    const kunci = kunciMedia[jenis];
    void buangDraf(kunci);
    setTema((lama) => ({ ...lama, [kunci]: null }));
  }

  const hintBagian: Record<PageSection, string> = {
    LINKS: t("sectionHints.LINKS"),
    PROMO: starter
      ? t("sectionHints.promoStarter")
      : banners.length > 0
        ? t("sectionHints.promoLive", { count: banners.length })
        : t("sectionHints.promoNone"),
    SERVICES: t("sectionHints.SERVICES"),
    FAQ:
      faqPreview.length > 0
        ? t("sectionHints.faqCount", { count: faqPreview.length })
        : t("sectionHints.faqEmpty"),
  };

  const panel = (
    <div className="flex max-w-lg flex-col gap-8">
      {/* 1. Foto profil */}
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">{t("editor.profilePhoto")}</h2>
        <div className="flex items-center gap-4">
          <div className="border-border size-16 shrink-0 overflow-hidden rounded-full border">
            {avatarUrl ? (
              /* eslint-disable-next-line @next/next/no-img-element -- sudah
                 dikompres ke WebP 512px di browser sebelum diunggah. */
              <img src={avatarUrl} alt="" className="size-full object-cover" />
            ) : (
              <div className="bg-muted text-muted-foreground flex size-full items-center justify-center text-lg">
                {(name || "?").charAt(0).toUpperCase()}
              </div>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <label className="inline-flex">
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                disabled={mengunggah !== null}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void unggahGambar(file, "avatar");
                }}
              />
              <span className="border-border hover:bg-muted inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-sm font-medium">
                {mengunggah === "avatar" ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <ImageUp className="size-4" />
                )}
                {t("editor.changePhoto")}
              </span>
            </label>
            {avatarUrl ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-fit"
                disabled={mengunggah !== null || menghapusAvatar}
                onClick={() => {
                  const lama = mediaPathFromUrl(avatarUrl);
                  setMenghapusAvatar(true);
                  setAvatarUrl(null);
                  const data = new FormData();
                  data.set("avatar_url", "");
                  mulaiTransisi(async () => {
                    const hasil = await updateProfileMedia(
                      INITIAL_APPEARANCE_STATE,
                      data,
                    );
                    if (hasil.status === "error") {
                      setAvatarUrl(avatarUrl);
                      toast.error(hasil.message);
                    } else {
                      // Hanya berkas milik kita yang dihapus. Foto lama dari
                      // Google OAuth bukan milik bucket ini, dan
                      // mediaPathFromUrl mengembalikan null untuknya.
                      if (lama) await removeMedia([lama]);
                      toast.success(t("editor.photoRemoved"));
                    }
                    setMenghapusAvatar(false);
                  });
                }}
              >
                <Trash2 className="size-4" />
                {t("editor.removePhoto")}
              </Button>
            ) : null}
            <p className="text-muted-foreground text-xs">
              {t("editor.photoHint")}
            </p>
          </div>
        </div>
      </section>

      <form action={kirimTema} className="flex flex-col gap-8">
        {/* Nilai yang tidak punya kontrol sendiri tetap harus ikut terkirim. */}
        <input type="hidden" name="preset" value={tema.preset} />
        <input type="hidden" name="accent" value={tema.accent ?? ""} />
        <input type="hidden" name="background_style" value={tema.background_style} />
        <input type="hidden" name="background_color" value={tema.background_color ?? ""} />
        <input
          type="hidden"
          name="background_image_path"
          value={tema.background_image_path ?? ""}
        />
        <input type="hidden" name="background_overlay" value={tema.background_overlay} />
        <input type="hidden" name="font_pair" value={tema.font_pair ?? ""} />
        <input type="hidden" name="text_scale" value={tema.text_scale} />
        <input type="hidden" name="corner_style" value={tema.corner_style ?? ""} />
        <input type="hidden" name="logo_path" value={tema.logo_path ?? ""} />
        <input type="hidden" name="cover_path" value={tema.cover_path ?? ""} />
        <input type="hidden" name="button_style" value={tema.button_style} />
        <input type="hidden" name="background_motion" value={tema.background_motion} />
        <input type="hidden" name="background_motion_speed" value={tema.background_motion_speed} />
        <input type="hidden" name="section_order" value={tema.section_order.join(",")} />
        <input type="hidden" name="hidden_sections" value={tema.hidden_sections.join(",")} />

        {/* Merek */}
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-medium">{t("editor.brand")}</h2>
          <BrandFields
            logoUrl={tema.logo_path ? publicMediaUrl(tema.logo_path) : null}
            coverUrl={tema.cover_path ? publicMediaUrl(tema.cover_path) : null}
            busy={mengunggah === "logo" || mengunggah === "cover" ? mengunggah : null}
            coverLocked={starter}
            onUpload={(jenis, file) => void unggahGambar(file, jenis)}
            onRemove={hapusMerek}
          />
        </section>

        {/* 2. Tema */}
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-medium">{t("editor.theme")}</h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {(Object.keys(THEME_PRESETS) as ThemePreset[]).map((key) => {
              const def = THEME_PRESETS[key];
              const terkunci = starter && !isFreePreset(key);
              return (
                <button
                  key={key}
                  type="button"
                  disabled={terkunci}
                  onClick={() => setTema((lama) => ({ ...lama, preset: key }))}
                  className={cn(
                    "border-border flex flex-col gap-2 border p-2 text-left transition-colors",
                    tema.preset === key && "ring-ring ring-2",
                    terkunci ? "cursor-not-allowed opacity-60" : "hover:bg-muted",
                  )}
                >
                  <span
                    aria-hidden
                    className="flex h-10 w-full items-end gap-1 p-1"
                    style={{ backgroundColor: def.background }}
                  >
                    <span className="h-2 flex-1" style={{ backgroundColor: def.accent }} />
                    <span
                      className="h-2 w-3"
                      style={{ backgroundColor: def.mutedForeground }}
                    />
                  </span>
                  <span className="flex items-center justify-between gap-1 text-xs font-medium">
                    {t(`presets.${key}.label`)}
                    <GemboksPro aktif={terkunci} />
                  </span>
                </button>
              );
            })}
          </div>
          <FieldDescription>{t(`presets.${tema.preset}.description`)}</FieldDescription>
        </section>

        {/* 3. Warna aksen */}
        <Field>
          <FieldLabel className="flex items-center gap-2">
            {t("editor.accent")} <GemboksPro aktif={starter} />
          </FieldLabel>
          <div className="flex items-center gap-2">
            <Input
              type="color"
              className="h-8 w-14 p-1"
              disabled={starter}
              value={tema.accent ?? THEME_PRESETS[tema.preset].accent}
              onChange={(e) =>
                setTema((lama) => ({ ...lama, accent: e.target.value.toLowerCase() }))
              }
              aria-label={t("editor.accent")}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={starter || tema.accent === null}
              onClick={() => setTema((lama) => ({ ...lama, accent: null }))}
            >
              {t("editor.followTheme")}
            </Button>
          </div>
          <FieldDescription>{t("editor.accentHint")}</FieldDescription>
        </Field>

        {/* 4. Background */}
        <section className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-sm font-medium">
            {t("editor.background")} <GemboksPro aktif={starter} />
          </h2>
          <div className="flex gap-2">
            {GAYA_LATAR.map((gaya) => (
              <Button
                key={gaya}
                type="button"
                size="sm"
                variant={tema.background_style === gaya ? "default" : "outline"}
                // "Foto" tidak bisa dipilih sebelum gambarnya ada. Sebelumnya
                // tombolnya bisa ditekan tapi tidak melakukan apa-apa, yang
                // terbaca seperti aplikasi rusak.
                disabled={
                  starter || (gaya === "IMAGE" && !tema.background_image_path)
                }
                onClick={() => setTema((lama) => ({ ...lama, background_style: gaya }))}
              >
                {t(`editor.bgStyle.${gaya}`)}
              </Button>
            ))}
          </div>

          {!starter && !tema.background_image_path ? (
            <FieldDescription>
              {t("editor.bgImageFirst")}
            </FieldDescription>
          ) : null}

          {!starter && tema.background_style === "MOTION" ? (
            <MotionFields
              motion={tema.background_motion}
              speed={tema.background_motion_speed}
              onMotionChange={(background_motion) => setTema((l) => ({ ...l, background_motion }))}
              onSpeedChange={(background_motion_speed) =>
                setTema((l) => ({ ...l, background_motion_speed }))
              }
            />
          ) : null}

          {!starter && tema.background_style !== "IMAGE" ? (
            <div className="flex items-center gap-2">
              <Input
                type="color"
                className="h-8 w-14 p-1"
                value={tema.background_color ?? THEME_PRESETS[tema.preset].background}
                onChange={(e) =>
                  setTema((lama) => ({
                    ...lama,
                    background_color: e.target.value.toLowerCase(),
                  }))
                }
                aria-label={t("editor.bgColor")}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={tema.background_color === null}
                onClick={() => setTema((lama) => ({ ...lama, background_color: null }))}
              >
                {t("editor.followTheme")}
              </Button>
            </div>
          ) : null}

          {!starter ? (
            <div className="flex flex-col gap-2">
              <label className="inline-flex w-fit">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  disabled={mengunggah !== null}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void unggahGambar(file, "background");
                  }}
                />
                <span className="border-border hover:bg-muted inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-sm font-medium">
                  {mengunggah === "background" ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <ImageUp className="size-4" />
                  )}
                  {t("editor.uploadBg")}
                </span>
              </label>

              {tema.background_image_path ? (
                <div className="flex flex-col gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="w-fit"
                    onClick={() => {
                      void buangDraf("background_image_path");
                      setTema((t) => ({
                        ...t,
                        background_style: "SOLID",
                        background_image_path: null,
                      }));
                    }}
                  >
                    <Trash2 className="size-4" />
                    {t("editor.removeBg")}
                  </Button>

                  {tema.background_style === "IMAGE" ? (
                    <Field>
                      <FieldLabel htmlFor="overlay">
                        {t("editor.overlay", { value: tema.background_overlay })}
                      </FieldLabel>
                      <input
                        id="overlay"
                        type="range"
                        min={40}
                        max={80}
                        step={5}
                        value={Math.max(40, tema.background_overlay)}
                        onChange={(e) =>
                          setTema((lama) => ({
                            ...lama,
                            background_overlay: Number(e.target.value),
                          }))
                        }
                      />
                      <FieldDescription>
                        {t("editor.overlayHint")}
                      </FieldDescription>
                    </Field>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </section>

        {/* 5. Font */}
        <Field>
          <FieldLabel className="flex items-center gap-2">
            {t("editor.font")} <GemboksPro aktif={starter} />
          </FieldLabel>
          <Select
            disabled={starter}
            value={tema.font_pair ?? "IKUT_TEMA"}
            onValueChange={(nilai) =>
              setTema((lama) => ({
                ...lama,
                font_pair: nilai === "IKUT_TEMA" ? null : (nilai as FontPair),
              }))
            }
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="IKUT_TEMA">{t("editor.followTheme")}</SelectItem>
              {(Object.keys(FONT_PAIR_LABELS) as FontPair[]).map((pair) => (
                <SelectItem key={pair} value={pair}>
                  {t(`fonts.${pair}.label`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription>
            {tema.font_pair
              ? t(`fonts.${tema.font_pair}.description`)
              : t("editor.fontDefaultHint")}
          </FieldDescription>
        </Field>

        {/* 6. Ukuran teks */}
        <section className="flex flex-col gap-2">
          <h2 className="flex items-center gap-2 text-sm font-medium">
            {t("editor.textSize")} <GemboksPro aktif={starter} />
          </h2>
          <div className="flex gap-2">
            {SKALA.map((skala) => (
              <Button
                key={skala}
                type="button"
                size="sm"
                variant={tema.text_scale === skala ? "default" : "outline"}
                disabled={starter}
                onClick={() => setTema((lama) => ({ ...lama, text_scale: skala }))}
              >
                {t(`editor.scale.${skala}`)}
              </Button>
            ))}
          </div>
        </section>

        {/* 7. Sudut */}
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-medium">{t("editor.corner")}</h2>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant={tema.corner_style === null ? "default" : "outline"}
              onClick={() => setTema((lama) => ({ ...lama, corner_style: null }))}
            >
              {t("editor.followTheme")}
            </Button>
            {SUDUT.map((sudut) => (
              <Button
                key={sudut}
                type="button"
                size="sm"
                variant={tema.corner_style === sudut ? "default" : "outline"}
                onClick={() => setTema((lama) => ({ ...lama, corner_style: sudut }))}
              >
                {t(`editor.corners.${sudut}`)}
              </Button>
            ))}
          </div>
        </section>

        <ButtonStyleField
          value={tema.button_style}
          locked={starter}
          theme={temaJadi}
          onChange={(button_style) => setTema((l) => ({ ...l, button_style }))}
        />

        {/* Susunan halaman */}
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-medium">{t("editor.order")}</h2>
          <FieldDescription>
            {t("editor.orderHint")}
          </FieldDescription>
          <SectionOrderField
            order={normalizeSectionOrder(tema.section_order)}
            hidden={PAGE_SECTIONS.filter((b) => tema.hidden_sections.includes(b))}
            hints={hintBagian}
            onChange={({ order, hidden }) =>
              setTema((l) => ({ ...l, section_order: order, hidden_sections: hidden }))
            }
          />
        </section>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={temaPending || !temaBerubah}>
            {temaPending ? <Loader2 className="size-4 animate-spin" /> : null}
            {t("editor.save")}
          </Button>
          {temaBerubah ? (
            <span className="text-muted-foreground text-xs">
              {t("editor.unsaved")}
            </span>
          ) : null}
          <Button asChild variant="outline">
            <a href={ROUTES.merchantPage(username)} target="_blank" rel="noreferrer">
              <ExternalLink className="size-4" />
              {t("editor.viewPage")}
            </a>
          </Button>
        </div>
      </form>

      {/* 8. FAQ */}
      <form action={kirimFaqs} className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">{t("editor.faqTitle")}</h2>
        <input
          type="hidden"
          name="faqs"
          value={JSON.stringify(
            faqs.map(({ question, answer }) => ({ question, answer })),
          )}
        />
        <FaqEditor faqs={faqs} errors={faqErrors} onChange={setFaqs} />
        <div className="flex items-center gap-3">
          <Button
            type="submit"
            className="w-fit"
            disabled={faqPending || faqTidakValid}
          >
            {faqPending ? <Loader2 className="size-4 animate-spin" /> : null}
            {t("editor.saveFaq")}
          </Button>
          {faqTidakValid ? (
            <span className="text-muted-foreground text-xs">
              {t("editor.fixRed")}
            </span>
          ) : null}
        </div>
      </form>
    </div>
  );

  const preview = (
    <AppearancePreview
      theme={temaJadi}
      name={name}
      bio={bio}
      avatarUrl={avatarUrl}
      services={services}
      mediaByService={mediaByService}
      faqs={faqPreview}
      showWatermark={starter}
      paymentSettings={paymentSettings}
      banners={banners}
      links={links}
      contacts={contacts}
    />
  );

  return (
    <div className="flex flex-col gap-6">
      {/* Di layar sempit panel dan preview bergantian. Pemilihnya HANYA
          menyembunyikan lewat CSS -- keduanya tetap dirender sekali saja.
          Versi sebelumnya menaruh panel di dalam <Tabs> DAN di grid desktop,
          sehingga seluruh editor ada dua kali di DOM: empat <form>, dua input
          berkas, dan dua salinan tiap isian yang berbagi state. */}
      <div className="flex w-fit gap-1 lg:hidden">
        {(["atur", "preview"] as const).map((nilai) => (
          <Button
            key={nilai}
            type="button"
            size="sm"
            variant={tampilan === nilai ? "default" : "outline"}
            aria-pressed={tampilan === nilai}
            onClick={() => setTampilan(nilai)}
          >
            {nilai === "atur" ? t("editor.tabEdit") : t("editor.tabPreview")}
          </Button>
        ))}
      </div>

      <div className="gap-10 lg:grid lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className={cn(tampilan === "preview" && "max-lg:hidden")} data-tour="appearance-editor">{panel}</div>
        <div
          className={cn(
            "lg:sticky lg:top-6 lg:self-start",
            tampilan === "atur" && "max-lg:hidden",
          )}
        >
          {preview}
        </div>
      </div>
    </div>
  );
}
