import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { dark, frame, resources, resourcesMixed } from "./fixtures";
import { Utilization } from "./utilization";

const meta = {
  title: "Analitik/Terisi",
  component: Utilization,
  decorators: [frame],
} satisfies Meta<typeof Utilization>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Penuh: Story = { args: { resources } };
export const StafDanLapangan: Story = { args: { resources: resourcesMixed } };
export const TanpaJamBuka: Story = {
  args: { resources: { ...resources, staff: resources.staff!.map((s) => ({ ...s, available_min: 0 })) } },
};
export const Gelap: Story = { args: Penuh.args, decorators: [dark] };
