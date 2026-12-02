import type { OrderPaymentMethod } from "@/types/database";

/** Isi POST /api/meja/[qr]/pesan dari halaman tamu; `locale` adalah bahasa halaman (id|en). */
export type TableOrderPayload = {
  items: { id: string; qty: number; note: string }[];
  customerName: string;
  note: string;
  method: OrderPaymentMethod;
  expectedTotal: number;
  locale: "id" | "en";
};

export function tableOrderBody(payload: TableOrderPayload, key: string): string {
  return JSON.stringify({ ...payload, key });
}
