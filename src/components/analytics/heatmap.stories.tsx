import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { dark, frame, timing, timingEmpty, timingFew } from "./fixtures";
import { Heatmap } from "./heatmap";

const meta = {
  title: "Analitik/Jam ramai",
  component: Heatmap,
  decorators: [frame],
} satisfies Meta<typeof Heatmap>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Penuh: Story = { args: { heat: timing.heat, hours: timing.hours, period: 30 } };
export const Hp: Story = { args: Penuh.args, globals: { viewport: { value: "hp", isRotated: false } } };
export const Sedikit: Story = { args: { heat: timingFew.heat, hours: timingFew.hours, period: 7 } };
export const Kosong: Story = { args: { heat: timingEmpty.heat, hours: timingEmpty.hours, period: 30 } };
export const Gelap: Story = { args: Penuh.args, decorators: [dark] };
