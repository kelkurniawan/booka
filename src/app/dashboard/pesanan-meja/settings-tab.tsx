"use client";

import { useTranslations } from "next-intl";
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
  const t = useTranslations("tableOrders.settings");
  const ta = useTranslations("tableOrders.actions");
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
        <CardTitle>{t("orderingTitle")}</CardTitle>
        <CardDescription>{t("orderingDescription")}</CardDescription>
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
              ta("saved"),
            );
          }}
        >
          <Check label={t("acceptOrders")} checked={enabled} onChange={setEnabled} />

          <fieldset>
            <legend className="mb-1 text-sm font-medium">{t("payMethod")}</legend>
            <Check label={t("payCashier")} checked={payCashier} onChange={setPayCashier} />
            <Check
              label={t("payOnline")}
              checked={payOnline}
              disabled={!hasGateway && !payOnline}
              onChange={setPayOnline}
            />
            {!hasGateway ? (
              <p className="text-muted-foreground text-sm">
                {t.rich("connectGateway", {
                  link: (chunks) => (
                    <Link href={ROUTES.payments} className="text-foreground underline underline-offset-4">
                      {chunks}
                    </Link>
                  ),
                })}
              </p>
            ) : null}
          </fieldset>

          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-sm font-medium">{t("tax")}</legend>
            <Check label={t("collectsTax")} checked={taxEnabled} onChange={setTaxEnabled} />
            {taxEnabled ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="tax_name">{t("taxName")}</FieldLabel>
                    <Input id="tax_name" maxLength={20} value={taxName} onChange={(e) => setTaxName(e.target.value)} />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="tax_rate">{t("taxRate")}</FieldLabel>
                    <Input
                      id="tax_rate"
                      inputMode="decimal"
                      value={taxRate}
                      onChange={(e) => setTaxRate(e.target.value)}
                    />
                  </Field>
                </div>
                <FieldDescription>
                  {t("taxHint")}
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
                      {inclusive ? t("taxInclusive") : t("taxExclusive")}
                    </label>
                  ))}
                </div>
                {example ? (
                  <p className="text-muted-foreground text-sm" aria-live="polite">
                    {t("taxExample", {
                      price: formatRupiah(85000),
                      tax: formatRupiah(example.tax),
                      total: formatRupiah(example.total),
                    })}
                  </p>
                ) : null}
              </>
            ) : null}
          </fieldset>

          <div>
            <Button type="submit" disabled={pending}>
              {pending ? <Spinner /> : null}
              {t("save")}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

const INVOICE_FIELDS = [
  { key: "businessName", max: 80 },
  { key: "address", max: 200 },
  { key: "contact", max: 80 },
  { key: "taxId", max: 30 },
] as const;

function InvoiceForm({ settings }: { settings: MerchantInvoiceSettings | null }) {
  const t = useTranslations("tableOrders.settings");
  const ta = useTranslations("tableOrders.actions");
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
        <CardTitle>{t("invoiceTitle")}</CardTitle>
        <CardDescription>{t("invoiceDescription")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => saveInvoiceSettings({ ...values, showLogo }), ta("saved"));
          }}
        >
          {INVOICE_FIELDS.map((f) => (
            <Field key={f.key}>
              <FieldLabel htmlFor={f.key}>{t(f.key)}</FieldLabel>
              <Input id={f.key} maxLength={f.max} value={values[f.key]} onChange={(e) => set(f.key, e.target.value)} />
            </Field>
          ))}
          <Field>
            <FieldLabel htmlFor="footerNote">{t("footerNote")}</FieldLabel>
            <Textarea
              id="footerNote"
              maxLength={300}
              value={values.footerNote}
              onChange={(e) => set("footerNote", e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="numberPrefix">{t("numberPrefix")}</FieldLabel>
            <Input
              id="numberPrefix"
              className="w-32"
              maxLength={8}
              value={values.numberPrefix}
              onChange={(e) => set("numberPrefix", e.target.value.toUpperCase())}
            />
            <FieldDescription>{t("numberExample", { example: `${values.numberPrefix || "INV"}-202612-0001` })}</FieldDescription>
          </Field>
          <Check label={t("showLogo")} checked={showLogo} onChange={setShowLogo} />
          <div>
            <Button type="submit" disabled={pending}>
              {pending ? <Spinner /> : null}
              {t("saveInvoice")}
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
