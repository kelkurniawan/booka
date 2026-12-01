import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { dark, frame, funnel, funnelEmpty, funnelFew } from "./fixtures";
import { FunnelBars } from "./funnel-bars";

const meta = {
  title: "Analitik/Funnel",
  component: FunnelBars,
  decorators: [frame],
} satisfies Meta<typeof FunnelBars>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Penuh: Story = { args: { funnel } };
export const DisaringLayanan: Story = { args: { funnel, filterOn: true } };
export const Sedikit: Story = { args: { funnel: funnelFew } };
export const Kosong: Story = { args: { funnel: funnelEmpty } };
export const Gelap: Story = { args: Penuh.args, decorators: [dark] };
