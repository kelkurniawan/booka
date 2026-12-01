import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { dark, frame, channels, channelsEmpty, funnel, funnelEmpty, funnelFew } from "./fixtures";
import { ChannelTable } from "./channel-table";

const meta = {
  title: "Analitik/Kanal",
  component: ChannelTable,
  decorators: [frame],
} satisfies Meta<typeof ChannelTable>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Penuh: Story = { args: { channels: funnel.channels, revenueByChannel: channels.revenue_by_channel } };
export const Sedikit: Story = { args: { channels: funnelFew.channels, revenueByChannel: [{ channel: "ig_bio", revenue: 450_000 }], filterOn: true } };
export const Kosong: Story = { args: { channels: funnelEmpty.channels, revenueByChannel: channelsEmpty.revenue_by_channel } };
export const Gelap: Story = { args: Penuh.args, decorators: [dark] };
