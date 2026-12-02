"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
  type TransitionStartFunction,
} from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { validationText } from "@/lib/i18n-errors";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { mediaFileName, removeMedia, uploadMedia } from "@/lib/media/upload";
import { ROUTES } from "@/lib/routes";
import type { Service, ServiceMedia, SubscriptionTier, TableMode } from "@/types/database";

import { attachServiceMedia, createService, updateService } from "./actions";
import { PaymentModeField, type ServicePaymentSettings } from "./payment-mode-field";
import { CourtFields } from "./court-fields";
import { EMPTY_COURT_DATA, type CourtFormData } from "./court-data";
import { ReservationFields } from "./reservation-fields";
import { ServiceMediaField, type DraftMedia } from "./service-media-field";
import { INITIAL_SERVICE_FORM_STATE, type ServiceFormState } from "./service-state";

/**
 * Dialog tambah/ubah layanan. Mode ditentukan oleh ada tidaknya `service`.
 *
 * `DialogContent` dari Radix baru merender anaknya ke DOM saat dialog
 * terbuka, dan melepasnya lagi setelah animasi tutup selesai — jadi
 * `ServiceForm` di dalamnya otomatis mendapat state form yang bersih setiap
 * kali dialog dibuka ulang, tanpa perlu reset manual.
 */
export function ServiceFormDialog({
  open,
  onOpenChange,
  service,
  merchantId,
  tier,
  media = [],
  settings,
  tableMode,
  courtData = EMPTY_COURT_DATA,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  service?: Service;
  merchantId: string;
  tier: SubscriptionTier;
  media?: ServiceMedia[];
  settings: ServicePaymentSettings;
  tableMode: TableMode;
  courtData?: CourtFormData;
}) {
  // Dipegang di sini, bukan di ServiceForm, supaya dialog sendiri bisa
  // menolak ditutup selagi submit atau unggahan draft masih berjalan --
  // tombol X, Escape, dan klik di luar semuanya lewat onOpenChange yang
  // dipasang di komponen ini.
  const [pending, startTransition] = useTransition();
  // Diangkat dari ServiceForm supaya penjaga penutupan di bawah juga tahu
  // kompresi gambar/video masih berjalan -- tanpa ini, Escape/tombol X/klik
  // di luar tetap menutup dialog di tengah kompresi. ServiceForm lantas
  // dilepas oleh Radix, cleanup unmount-nya mencabut previewUrl yang ada di
  // draftRef saat itu, tapi siapkanGambar/siapkanVideo yang masih jalan
  // kemudian membuat object URL BARU yang tak pernah dicabut lalu memanggil
  // onDraftChange/toast.error pada pohon yang sudah mati.
  const [mediaSibuk, setMediaSibuk] = useState(false);
  const tutupDitahan = pending || mediaSibuk;

  return (
    <Dialog
      open={open}
      onOpenChange={(nilai) => {
        // Menutup selagi sibuk memutus await unggahan/kompresi yang sedang
        // jalan di tengah, meninggalkan berkas yatim di bucket dan merchant
        // yang tidak tahu prosesnya belum selesai.
        if (!nilai && tutupDitahan) return;
        onOpenChange(nilai);
      }}
    >
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
        showCloseButton={!tutupDitahan}
        onEscapeKeyDown={(e) => {
          if (tutupDitahan) e.preventDefault();
        }}
        onInteractOutside={(e) => {
          if (tutupDitahan) e.preventDefault();
        }}
      >
        <ServiceForm
          service={service}
          merchantId={merchantId}
          tier={tier}
          media={media}
          settings={settings}
          tableMode={tableMode}
          courtData={courtData}
          pending={pending}
          startTransition={startTransition}
          mediaSibuk={mediaSibuk}
          onMediaBusyChange={setMediaSibuk}
          onSuccess={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Hasil unggahDraft: jumlah berkas yang gagal dan pesan galat pertama yang muncul. */
type HasilUnggahDraft = {
  gagal: number;
  pesanPertama?: string;
};

/**
 * Mengunggah tiap draft dan melampirkannya ke layanan yang baru saja
 * tersimpan. Urutan wajib: layanan dulu, berkas kemudian -- foreign key
 * service_media menolak baris yang menunjuk layanan yang belum ada, dan
 * menahan berkas sampai titik ini berarti kegagalan pembuatan layanan tidak
 * meninggalkan sampah di bucket. Mengembalikan jumlah berkas yang gagal
 * beserta pesan galat pertama (mis. dari trigger P0001 di actions.ts, seperti
 * "Video layanan hanya tersedia untuk paket Pro.") supaya merchant tahu
 * sebabnya, bukan cuma angkanya -- mode terlampir sudah menampilkan pesan
 * ini, jadi tanpanya mode draft asimetris.
 */
async function unggahDraft(
  merchantId: string,
  serviceId: string,
  draft: DraftMedia[],
): Promise<HasilUnggahDraft> {
  const dasar = `${merchantId}/svc/${serviceId}`;
  let gagal = 0;
  let pesanPertama: string | undefined;

  for (const [index, item] of draft.entries()) {
    const berkas: string[] = [];
    try {
      const nama = mediaFileName(item.kind === "VIDEO" ? "vid" : "img", item.ext);
      const path = `${dasar}/${nama}`;

      let posterPath = "";
      if (item.kind === "VIDEO" && item.posterBlob) {
        posterPath = `${dasar}/${nama.replace(/\.\w+$/, "")}-poster.webp`;
        await uploadMedia(posterPath, item.posterBlob, "image/webp");
        berkas.push(posterPath);
      }

      await uploadMedia(path, item.blob, item.contentType);
      berkas.push(path);

      const data = new FormData();
      data.set("service_id", serviceId);
      data.set("kind", item.kind);
      data.set("path", path);
      data.set("poster_path", posterPath);
      data.set("width", String(item.width));
      data.set("height", String(item.height));
      data.set("sort_order", String(index));

      const hasil = await attachServiceMedia(data);
      if (hasil.status === "error") {
        await removeMedia(hasil.paths);
        gagal += 1;
        pesanPertama ??= hasil.message;
      }
    } catch (error) {
      // Berkas terlanjur mendarat tapi rangkaiannya putus -- bersihkan,
      // jangan tinggalkan berkas yatim di bucket.
      if (berkas.length > 0) await removeMedia(berkas);
      gagal += 1;
      pesanPertama ??= error instanceof Error ? error.message : undefined;
    } finally {
      URL.revokeObjectURL(item.previewUrl);
    }
  }

  return { gagal, pesanPertama };
}

function ServiceForm({
  service,
  merchantId,
  tier,
  media,
  settings,
  tableMode,
  courtData,
  pending,
  startTransition,
  mediaSibuk,
  onMediaBusyChange,
  onSuccess,
}: {
  service?: Service;
  merchantId: string;
  tier: SubscriptionTier;
  media: ServiceMedia[];
  settings: ServicePaymentSettings;
  tableMode: TableMode;
  courtData: CourtFormData;
  /** Dipegang oleh ServiceFormDialog supaya dialog bisa menolak ditutup selagi ini true. */
  pending: boolean;
  startTransition: TransitionStartFunction;
  /**
   * Diangkat ke ServiceFormDialog supaya penjaga penutupan dialog (Escape,
   * tombol X, klik di luar) ikut menahan selagi kompresi gambar/video
   * berjalan, bukan cuma menahan tombol submit di sini.
   */
  mediaSibuk: boolean;
  onMediaBusyChange: (busy: boolean) => void;
  onSuccess: () => void;
}) {
  const t = useTranslations("services");
  const tv = useTranslations("validation");
  const isEdit = Boolean(service);
  const action = isEdit ? updateService : createService;
  const formId = useId();

  const [state, setState] = useState<ServiceFormState>(INITIAL_SERVICE_FORM_STATE);
  const [draft, setDraft] = useState<DraftMedia[]>([]);
  // Terkontrol hanya untuk pratinjau nominal DP di PaymentModeField.
  const [price, setPrice] = useState(service?.price?.toString() ?? "");
  // Sewa lapangan mematikan durasi dan bidang restoran; sebaliknya reservasi meja mematikan sewa.
  const [rental, setRental] = useState(service?.court_unit_minutes != null);

  // Ref pelacak draft terbaru untuk cleanup unmount di bawah. Ditulis di
  // dalam efek (bukan saat render) supaya lolos aturan lint "Cannot access
  // refs during render".
  const draftRef = useRef<DraftMedia[]>(draft);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  useEffect(() => {
    // Dialog Radix melepas komponen ini begitu tertutup. Bila merchant
    // menutup dialog tanpa menyimpan, pratinjau blob yang masih tersisa di
    // draft harus dilepas di sini -- kalau tidak, blob-nya menggantung di
    // memori.
    return () => {
      for (const item of draftRef.current) {
        URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  /**
   * Dipanggil lewat `action` form, bukan `useActionState` + efek terpisah:
   * penutupan dialog harus menunggu unggahan draft rampung, dan `useEffect`
   * yang menutup dialog begitu status berubah "success" akan melepas
   * komponen ini SEBELUM unggahan sempat berjalan -- `await` yang sedang
   * berlangsung terputus dan draftnya hilang tanpa jejak.
   */
  function kirimForm(formData: FormData) {
    startTransition(async () => {
      const hasil = await action(INITIAL_SERVICE_FORM_STATE, formData);
      setState(hasil);

      if (hasil.status !== "success") return;

      if (isEdit) {
        toast.success(t("form.updated"));
        onSuccess();
        return;
      }

      toast.success(t("form.added"));

      if (hasil.serviceId && draft.length > 0) {
        const { gagal, pesanPertama } = await unggahDraft(merchantId, hasil.serviceId, draft);
        if (gagal > 0) {
          const sebab = pesanPertama ? t("form.uploadReason", { reason: validationText(tv, pesanPertama) }) : "";
          toast.error(t("form.uploadFailed", { failed: gagal, total: draft.length, reason: sebab }));
        }
      }

      onSuccess();
    });
  }

  return (
    <>
      <form id={formId} action={kirimForm} className="flex flex-col gap-4" noValidate>
        <DialogHeader>
          <DialogTitle>{isEdit ? t("form.editTitle") : t("add")}</DialogTitle>
          <DialogDescription>{t("form.dialogDescription")}</DialogDescription>
        </DialogHeader>

        {service ? <input type="hidden" name="id" value={service.id} /> : null}

        <Field data-invalid={Boolean(state.fieldErrors?.name)}>
          <FieldLabel htmlFor="name">{t("form.name")}</FieldLabel>
          <Input
            id="name"
            name="name"
            defaultValue={service?.name ?? ""}
            placeholder={t("form.namePlaceholder")}
            maxLength={80}
            required
            aria-invalid={Boolean(state.fieldErrors?.name)}
          />
          {state.fieldErrors?.name ? <FieldError>{state.fieldErrors.name}</FieldError> : null}
        </Field>

        <Field data-invalid={Boolean(state.fieldErrors?.description)}>
          <FieldLabel htmlFor="description">{t("form.descriptionLabel")}</FieldLabel>
          <Textarea
            id="description"
            name="description"
            defaultValue={service?.description ?? ""}
            placeholder={t("form.descriptionPlaceholder")}
            maxLength={500}
            aria-invalid={Boolean(state.fieldErrors?.description)}
          />
          {state.fieldErrors?.description ? (
            <FieldError>{state.fieldErrors.description}</FieldError>
          ) : null}
        </Field>

        <CourtFields
          service={service}
          rental={rental}
          onRentalChange={setRental}
          price={price}
          onPriceChange={setPrice}
          data={courtData}
          error={state.courtError}
          priceError={state.fieldErrors?.price}
        />

        {rental ? null : (
        <div className="grid grid-cols-2 gap-4">
          <Field data-invalid={Boolean(state.fieldErrors?.price)}>
            <FieldLabel htmlFor="price">{t("form.price")}</FieldLabel>
            <Input
              id="price"
              name="price"
              type="number"
              inputMode="numeric"
              min={0}
              step={1000}
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="350000"
              required
              aria-invalid={Boolean(state.fieldErrors?.price)}
            />
            {state.fieldErrors?.price ? (
              <FieldError>{state.fieldErrors.price}</FieldError>
            ) : (
              <FieldDescription>{t("form.priceHint")}</FieldDescription>
            )}
          </Field>

          <Field data-invalid={Boolean(state.fieldErrors?.duration_minutes)}>
            <FieldLabel htmlFor="duration_minutes">{t("form.duration")}</FieldLabel>
            <Input
              id="duration_minutes"
              name="duration_minutes"
              type="number"
              inputMode="numeric"
              min={5}
              max={480}
              step={5}
              defaultValue={service?.duration_minutes ?? ""}
              placeholder="90"
              required
              aria-invalid={Boolean(state.fieldErrors?.duration_minutes)}
            />
            {state.fieldErrors?.duration_minutes ? (
              <FieldError>{state.fieldErrors.duration_minutes}</FieldError>
            ) : (
              <FieldDescription>{t("form.durationHint")}</FieldDescription>
            )}
          </Field>
        </div>
        )}

        <PaymentModeField
          price={Number(price) || 0}
          service={service}
          settings={settings}
          depositError={state.fieldErrors?.deposit_value ?? state.fieldErrors?.deposit_type}
        />

        {rental ? null : (
          <ReservationFields
            service={service}
            tableMode={tableMode}
            errors={state.fieldErrors}
            onReserveChange={(on) => on && setRental(false)}
          />
        )}

        {state.status === "error" && !state.fieldErrors ? (
          <Alert variant="destructive">
            <AlertTitle>{state.limitReached ? t("form.limitTitle") : t("form.failedTitle")}</AlertTitle>
            <AlertDescription>
              {state.message}
              {state.limitReached ? (
                <>
                  {" "}
                  <a href={ROUTES.billing}>{t("form.upgrade")}</a>.
                </>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}
      </form>

      {/* Sengaja DI LUAR <form> supaya berkas media tidak ikut terkirim
          bersama isian layanan saat form ini disubmit. Dirender di sini --
          setelah </form> tapi sebelum DialogFooter -- supaya bagian "Foto
          dan video" tampil di atas tombol submit alih-alih di bawahnya;
          tombol submit sendiri tetap tersambung ke form lewat atribut
          `form={formId}` karena secara DOM ia sudah berada di luar form itu. */}
      <div className="border-border mt-2 border-t pt-4">
        {service ? (
          <ServiceMediaField
            serviceId={service.id}
            merchantId={merchantId}
            tier={tier}
            media={media}
          />
        ) : (
          <ServiceMediaField
            merchantId={merchantId}
            tier={tier}
            draft={draft}
            onDraftChange={setDraft}
            disabled={pending}
            onBusyChange={onMediaBusyChange}
          />
        )}
      </div>

      <DialogFooter>
        <Button type="submit" form={formId} disabled={pending || mediaSibuk}>
          {pending || mediaSibuk ? <Spinner /> : null}
          {isEdit ? t("form.saveChanges") : t("add")}
        </Button>
        {/* Tombol mati tanpa penjelasan sama membingungkannya dengan
            kegagalan senyap -- merchant perlu tahu kenapa harus menunggu. */}
        {mediaSibuk && !pending ? (
          <span className="text-muted-foreground self-center text-xs">
            {t("form.waitingMedia")}
          </span>
        ) : null}
      </DialogFooter>
    </>
  );
}
