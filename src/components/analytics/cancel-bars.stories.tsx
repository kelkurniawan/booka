import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { dark, frame, loss, lossEmpty, lossFew } from "./fixtures";
import { CancelBars } from "./cancel-bars";

const meta = {
  title: "Analitik/Batal",
  component: CancelBars,
  decorators: [frame],
} satisfies Meta<typeof CancelBars>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Penuh: Story = { args: { loss } };
export const Sedikit: Story = { args: { loss: lossFew } };
export const Kosong: Story = { args: { loss: lossEmpty } };
export const Gelap: Story = { args: Penuh.args, decorators: [dark] };
