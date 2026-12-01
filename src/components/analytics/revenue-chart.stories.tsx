import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { dark, frame, buckets, bucketsEmpty, bucketsFew, bucketsOrders, bucketsYear } from "./fixtures";
import { RevenueChart } from "./revenue-chart";

const meta = {
  title: "Analitik/Uang masuk",
  component: RevenueChart,
  decorators: [frame],
} satisfies Meta<typeof RevenueChart>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Penuh: Story = { args: { buckets, bucket: "day", compare: true } };
export const TanpaBanding: Story = { args: { buckets, bucket: "day", compare: false } };
export const DenganPesanMeja: Story = { args: { buckets: bucketsOrders, bucket: "day", compare: true } };
export const SetahunPerBulan: Story = { args: { buckets: bucketsYear, bucket: "month", compare: true } };
export const Sedikit: Story = {
  args: {
    buckets: bucketsFew,
    bucket: "day",
    compare: true,
    note: "Baru 3 booking di rentang ini. Persentase dan perbandingan muncul setelah 10 booking supaya tidak menyesatkan.",
  },
};
export const Kosong: Story = { args: { buckets: bucketsEmpty, bucket: "day", compare: true } };
export const Gelap: Story = { args: Penuh.args, decorators: [dark] };
