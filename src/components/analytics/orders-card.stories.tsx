import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { dark, frame, orders } from "./fixtures";
import { OrdersCard } from "./orders-card";

const meta = {
  title: "Analitik/Pesan dari meja",
  component: OrdersCard,
  decorators: [frame],
} satisfies Meta<typeof OrdersCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Penuh: Story = { args: { orders } };
export const Sedikit: Story = { args: { orders: { revenue: 68_000, count: 2, tax: 6_200, top_items: [{ name: "Teh tarik", qty: 2 }] }, filterOn: true } };
export const Kosong: Story = { args: { orders: { revenue: 0, count: 0, tax: 0, top_items: [] } } };
export const Gelap: Story = { args: Penuh.args, decorators: [dark] };
