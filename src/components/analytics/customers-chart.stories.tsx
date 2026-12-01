import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { dark, frame, timing, timingEmpty, timingFew } from "./fixtures";
import { CustomersChart } from "./customers-chart";

const meta = {
  title: "Analitik/Pelanggan",
  component: CustomersChart,
  decorators: [frame],
} satisfies Meta<typeof CustomersChart>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Penuh: Story = { args: { customers: timing.customers, period: 30 } };
export const Sedikit: Story = { args: { customers: timingFew.customers, period: 30 } };
export const Kosong: Story = { args: { customers: timingEmpty.customers, period: 30 } };
export const Gelap: Story = { args: Penuh.args, decorators: [dark] };
