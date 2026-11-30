import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { dark, frame, channels, channelsEmpty } from "./fixtures";
import { LinkClicks } from "./link-clicks";

const meta = {
  title: "Analitik/Klik tautan",
  component: LinkClicks,
  decorators: [frame],
} satisfies Meta<typeof LinkClicks>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Penuh: Story = { args: { links: channels.links } };
export const Sedikit: Story = { args: { links: [{ link_id: "l1", label: "WhatsApp", clicks: 2 }], filterOn: true } };
export const Kosong: Story = { args: { links: channelsEmpty.links } };
export const Gelap: Story = { args: Penuh.args, decorators: [dark] };
