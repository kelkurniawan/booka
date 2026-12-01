import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { dark, frame, revenue, revenueEmpty } from "./fixtures";
import { PaymentDonut } from "./payment-donut";

const meta = {
  title: "Analitik/Cara bayar",
  component: PaymentDonut,
  decorators: [frame],
} satisfies Meta<typeof PaymentDonut>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Penuh: Story = { args: { revenue, period: 30, owed: { href: "/dashboard/bookings?bayar=SISA", label: "Lihat 2 booking sisa belum ditagih" } } };
export const Sedikit: Story = {
  args: { revenue: { ...revenue, methods: { gateway: 300_000, cash: 150_000, qris_cashier: 0, transfer: 0, other: 0 }, owed: 0, owed_count: 0, dp_held: 0 }, period: 7 },
};
export const Kosong: Story = { args: { revenue: revenueEmpty, period: 30 } };
export const Gelap: Story = { args: Penuh.args, decorators: [dark] };
