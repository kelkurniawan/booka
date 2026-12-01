import { z } from "zod";

import { PAYMENT_METHODS } from "@/lib/payments/methods";

/** BK114: pengaturan metode bayar tidak valid. */
export const PAYMENT_METHODS_ERROR =
  "Pilih paling sedikit satu metode, dan metode utama harus salah satu yang aktif.";

const method = z.enum(PAYMENT_METHODS, PAYMENT_METHODS_ERROR);

export const paymentMethodsSchema = z
  .object({
    methods: z
      .array(method, PAYMENT_METHODS_ERROR)
      .min(1, PAYMENT_METHODS_ERROR)
      .refine((list) => new Set(list).size === list.length, PAYMENT_METHODS_ERROR),
    defaultMethod: method.nullable(),
    // Metode bertanda "belum aktif di gateway" yang sengaja dinyalakan ulang pada sesi ini.
    reenabled: z.array(method, PAYMENT_METHODS_ERROR).default([]),
  })
  .refine((v) => v.reenabled.every((m) => v.methods.includes(m)), {
    message: PAYMENT_METHODS_ERROR,
    path: ["reenabled"],
  })
  .refine((v) => v.defaultMethod === null || v.methods.includes(v.defaultMethod), {
    message: PAYMENT_METHODS_ERROR,
    path: ["defaultMethod"],
  });
