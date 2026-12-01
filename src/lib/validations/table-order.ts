import { z } from "zod";

import { CONTROL_CHAR_MESSAGE, isMultiLineText, isSingleLineText } from "./text";

/** Cermin CHECK di 20261130000100 dan aturan BK092 create_table_order. */

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} maksimal ${max} karakter`)
    .refine(isMultiLineText, CONTROL_CHAR_MESSAGE)
    .nullish()
    .transform((v) => v || null);

export const placeOrderSchema = z.object({
  key: z.guid(),
  items: z
    .array(
      z.object({
        id: z.guid(),
        qty: z.number().int().min(1).max(50),
        note: z
          .string()
          .trim()
          .max(120, "Catatan item maksimal 120 karakter")
          .refine(isMultiLineText, CONTROL_CHAR_MESSAGE)
          .optional(),
      }),
    )
    .min(1, "Keranjang masih kosong")
    .max(30, "Maksimal 30 baris pesanan"),
  customerName: z
    .string()
    .trim()
    .min(1, "Nama wajib diisi")
    .max(60, "Nama maksimal 60 karakter")
    .refine(isSingleLineText, CONTROL_CHAR_MESSAGE),
  note: optionalText(300, "Catatan"),
  method: z.enum(["CASHIER", "ONLINE"]),
  expectedTotal: z.number().int().positive(),
});

export const orderActionSchema = z.object({ action: z.enum(["cancel", "cashier", "pay"]) });

export const orderingSettingsSchema = z
  .object({
    enabled: z.boolean(),
    payCashier: z.boolean(),
    payOnline: z.boolean(),
    taxEnabled: z.boolean(),
    taxName: z.string().trim().min(1, "Nama pajak wajib diisi").max(20, "Nama pajak maksimal 20 karakter"),
    taxRate: z.preprocess(
      (v) => (v === "" || v === undefined ? null : typeof v === "string" ? v.replace(",", ".") : v),
      z.coerce
        .number("Tarif pajak harus berupa angka")
        .gt(0, "Tarif pajak harus di atas 0")
        .max(100, "Tarif pajak maksimal 100")
        .multipleOf(0.01, "Tarif pajak maksimal dua angka desimal")
        .nullable(),
    ),
    taxInclusive: z.boolean(),
  })
  .refine((v) => !v.enabled || v.payCashier || v.payOnline, {
    path: ["payCashier"],
    message: "Pilih minimal satu cara bayar",
  })
  .refine((v) => !v.taxEnabled || v.taxRate !== null, { path: ["taxRate"], message: "Isi tarif pajak" });

export type OrderingSettingsInput = z.input<typeof orderingSettingsSchema>;

export const menuCategorySchema = z.object({
  id: z.guid().optional(),
  name: z.string().trim().min(1, "Nama kategori wajib diisi").max(40, "Nama kategori maksimal 40 karakter"),
});

export const menuItemSchema = z.object({
  id: z.guid().optional(),
  categoryId: z.guid("Pilih kategori"),
  name: z.string().trim().min(1, "Nama menu wajib diisi").max(60, "Nama menu maksimal 60 karakter"),
  description: optionalText(200, "Deskripsi"),
  price: z.coerce
    .number("Harga harus berupa angka")
    .int("Harga harus bilangan bulat")
    .min(1, "Harga minimal Rp1")
    .max(100_000_000, "Harga maksimal Rp100.000.000"),
  photoPath: z.string().max(300).nullish(),
  isAvailable: z.boolean(),
});

export const invoiceSettingsSchema = z.object({
  businessName: optionalText(80, "Nama usaha"),
  address: optionalText(200, "Alamat"),
  contact: optionalText(80, "Kontak"),
  taxId: optionalText(30, "NPWP"),
  footerNote: optionalText(300, "Catatan kaki"),
  numberPrefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,8}$/, "Awalan 2 sampai 8 huruf atau angka"),
  showLogo: z.boolean(),
});

export type InvoiceSettingsInput = z.input<typeof invoiceSettingsSchema>;
