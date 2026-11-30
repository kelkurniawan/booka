import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { dark, frame, notifications, notificationsFew } from "./fixtures";
import { NotifCard } from "./notif-card";

const meta = {
  title: "Analitik/Pesan otomatis",
  component: NotifCard,
  decorators: [frame],
} satisfies Meta<typeof NotifCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Penuh: Story = { args: { notifications, failedHref: "/dashboard/settings" } };
export const Sedikit: Story = { args: { notifications: notificationsFew } };
export const Kosong: Story = { args: { notifications: [] } };
export const Gelap: Story = { args: Penuh.args, decorators: [dark] };
