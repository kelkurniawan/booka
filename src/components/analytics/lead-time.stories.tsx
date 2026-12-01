import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { dark, frame, timing, timingEmpty, timingFew } from "./fixtures";
import { LeadTime } from "./lead-time";

const meta = {
  title: "Analitik/Jarak memesan",
  component: LeadTime,
  decorators: [frame],
} satisfies Meta<typeof LeadTime>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Penuh: Story = { args: { lead: timing.lead } };
export const Sedikit: Story = { args: { lead: timingFew.lead } };
export const Kosong: Story = { args: { lead: timingEmpty.lead } };
export const Gelap: Story = { args: Penuh.args, decorators: [dark] };
