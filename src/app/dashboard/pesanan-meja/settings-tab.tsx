"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { formatRupiah } from "@/lib/format";
import { orderTotals } from "@/lib/orders/totals";
import { ROUTES } from "@/lib/routes";
import type { MerchantInvoiceSettings, MerchantSettings } from "@/types/database";

import { saveInvoiceSettings, saveOrderingSettings } from "./actions";
import { useAction } from "./use-action";

export type OrderingSettings = Pick<
  MerchantSettings,
  | "ordering_enabled"
  | "order_pay_cashier"
  | "order_pay_online"
  | "order_tax_enabled"
  | "order_tax_name"
  | "order_tax_rate"
  | "order_tax_inclusive"
>;

function Check({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex min-h-11 items-center gap-2 text-sm">
      <input
        type="checkbox"
        className="size-4"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}

function OrderingForm({ settings, hasGateway }: { settings: OrderingSettings; hasGateway: boolean }) {
  const [enabled, setEnabled] = useState(settings.ordering_enabled);
  const [payCashier, setPayCashier] = useState(settings.order_pay_cashier);
  const [payOnline, setPayOnline] = useState(settings.order_pay_online);
  const [taxEnabled, setTaxEnabled] = useState(settings.order_tax_enabled);
  const [taxName, setTaxName] = useState(settings.order_tax_name);
  const [taxRate, setTaxRate] = useState(settings.order_tax_rate?.toString() ?? "");
  const [taxInclusive, setTaxInclusive] = useState(settings.order_tax_inclusive);
  const { pending, run } = useAction();

  const rate = Number(taxRate.replace(",", "."));
  const example =
    taxEnabled && rate > 0 && rate <= 100
      ? orderTotals(85000, { name: taxName, rate, inclusive: taxInclusive })
      : null;

  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Pesanan dan pembayaran</CardTitle>
        <CardDescription>Matikan penerimaan pesanan saat restoran tutup.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () =>
                saveOrderingSettings({ enabled, payCashier, payOnline, taxEnabled, taxName, taxRate, taxInclusive }),
              "Perubahan tersimpan",
            );
          }}
        >
          <Check label="Terima pesanan dari QR meja" checked={enabled} onChange={setEnabled} />

          <fieldset>
            <legend className="mb-1 text-sm font-medium">Cara bayar</legend>
            <Check label="Bayar di kasir" checked={payCashier} onChange={setPayCashier} />
            <Check
              label="Bayar online lewat payment gateway Anda (transfer, QRIS, virtual account, e-wallet)"
              checked={payOnline}
              disabled={!hasGateway && !payOnline}
              onChange={setPayOnline}
            />
            {!hasGateway ? (
              <p className="text-muted-foreground text-sm">
                Hubungkan gateway dulu.{" "}
                <Link href={ROUTES.payments} className="text-foreground underline underline-offset-4">
                  Buka Pembayaran
                </Link>
              </p>
            ) : null}
          </fieldset>

          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-sm font-medium">Pajak</legend>
            <Check label="Usaha saya memungut pajak" checked={taxEnabled} onChange={setTaxEnabled} />
            {taxEnabled ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="tax_name">Nama pajak</FieldLabel>
                    <Input id="tax_name" maxLength={20} value={taxName} onChange={(e) => setTaxName(e.target.value)} />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="tax_rate">Tarif (%)</FieldLabel>
                    <Input
                      id="tax_rate"
                      inputMode="decimal"
                      value={taxRate}
                      onChange={(e) => setTaxRate(e.target.value)}
                    />
                  </Field>
                </div>
                <FieldDescription>
                  Isi tarif yang berlaku untuk usaha Anda. Marky tidak menentukan tarifnya.
                </FieldDescription>
                <div>
                  {[false, true].map((inclusive) => (
                    <label key={String(inclusive)} className="flex min-h-11 items-center gap-2 text-sm">
                      <input
                        type="radio"
                        name="tax_mode"
                        className="size-4"
                        checked={taxInclusive === inclusive}
                        onChange={() => setTaxInclusive(inclusive)}
                      />
                      {inclusive ? "Harga menu sudah termasuk pajak" : "Ditambahkan di atas harga menu"}
                    </label>
                  ))}
                </div>
                {example ? (
                  <p className="text-muted-foreground text-sm" aria-live="polite">
                    Contoh menu {formatRupiah(85000)}: pajak {formatRupiah(example.tax)}, tamu membayar{" "}
                    {formatRupiah(example.total)}.
                  </p>
                ) : null}
              </>
            ) : null}
          </fieldset>

          <div>
            <Button type="submit" disabled={pending}>
              {pending ? <Spinner /> : null}
              Simpan
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

const INVOICE_FIELDS = [
  { key: "businessName", label: "Nama usaha di invoice", max: 80 },
  { key: "address", label: "Alamat", max: 200 },
  { key: "contact", label: "Telepon atau email", max: 80 },
  { key: "taxId", label: "NPWP (opsional)", max: 30 },
] as const;

function InvoiceForm({ settings }: { settings: MerchantInvoiceSettings | null }) {
  const [values, setValues] = useState({
    businessName: settings?.business_name ?? "",
    address: settings?.address ?? "",
    contact: settings?.contact ?? "",
    taxId: settings?.tax_id ?? "",
    footerNote: settings?.footer_note ?? "",
    numberPrefix: settings?.number_prefix ?? "INV",
  });
  const [showLogo, setShowLogo] = useState(settings?.show_logo ?? true);
  const { pending, run } = useAction();
  const set = (key: keyof typeof values, value: string) => setValues((v) => ({ ...v, [key]: value }));

  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Invoice</CardTitle>
        <CardDescription>Berlaku untuk invoice berikutnya. Invoice yang sudah terbit tidak berubah.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => saveInvoiceSettings({ ...values, showLogo }), "Perubahan tersimpan");
          }}
        >
          {INVOICE_FIELDS.map((f) => (
            <Field key={f.key}>
              <FieldLabel htmlFor={f.key}>{f.label}</FieldLabel>
              <Input id={f.key} maxLength={f.max} value={values[f.key]} onChange={(e) => set(f.key, e.target.value)} />
            </Field>
          ))}
          <Field>
            <FieldLabel htmlFor="footerNote">Catatan kaki</FieldLabel>
            <Textarea
              id="footerNote"
              maxLength={300}
              value={values.footerNote}
              onChange={(e) => set("footerNote", e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="numberPrefix">Awalan nomor</FieldLabel>
            <Input
              id="numberPrefix"
              className="w-32"
              maxLength={8}
              value={values.numberPrefix}
              onChange={(e) => set("numberPrefix", e.target.value.toUpperCase())}
            />
            <FieldDescription>Contoh nomor: {values.numberPrefix || "INV"}-202612-0001</FieldDescription>
          </Field>
          <Check label="Tampilkan logo halaman booking" checked={showLogo} onChange={setShowLogo} />
          <div>
            <Button type="submit" disabled={pending}>
              {pending ? <Spinner /> : null}
              Simpan invoice
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export function SettingsTab(props: {
  settings: OrderingSettings;
  hasGateway: boolean;
  invoice: MerchantInvoiceSettings | null;
}) {
  return (
    <div className="flex flex-col gap-4">
      <OrderingForm settings={props.settings} hasGateway={props.hasGateway} />
      <InvoiceForm settings={props.invoice} />
    </div>
  );
}
