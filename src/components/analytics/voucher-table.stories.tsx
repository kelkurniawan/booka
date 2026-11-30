import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { dark, frame, channels, channelsEmpty } from "./fixtures";
import { VoucherTable } from "./voucher-table";

const meta = {
  title: "Analitik/Voucher",
  component: VoucherTable,
  decorators: [frame],
} satisfies Meta<typeof VoucherTable>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Penuh: Story = { args: { vouchers: channels.vouchers } };
export const Sedikit: Story = { args: { vouchers: channels.vouchers.slice(2), filterOn: true } };
export const Kosong: Story = { args: { vouchers: channelsEmpty.vouchers } };
export const Gelap: Story = { args: Penuh.args, decorators: [dark] };
