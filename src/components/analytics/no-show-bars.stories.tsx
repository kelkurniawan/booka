import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { dark, frame, loss, lossEmpty, lossFew } from "./fixtures";
import { NoShowBars } from "./no-show-bars";

const meta = {
  title: "Analitik/Tidak datang",
  component: NoShowBars,
  decorators: [frame],
} satisfies Meta<typeof NoShowBars>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Penuh: Story = { args: { loss } };
export const Sedikit: Story = { args: { loss: lossFew } };
export const Kosong: Story = { args: { loss: lossEmpty } };
export const Gelap: Story = { args: Penuh.args, decorators: [dark] };
