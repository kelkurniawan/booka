import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { dark, frame, hrefFor, resources, selectedService } from "./fixtures";
import { TopServices } from "./top-services";

const meta = {
  title: "Analitik/Layanan teratas",
  component: TopServices,
  decorators: [frame],
} satisfies Meta<typeof TopServices>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Penuh: Story = { args: { services: resources.services, selectedId: null, hrefFor } };
export const Disaring: Story = { args: { services: resources.services, selectedId: selectedService, hrefFor } };
export const Sedikit: Story = { args: { services: resources.services.slice(0, 1), selectedId: null, hrefFor } };
export const Kosong: Story = { args: { services: [], selectedId: null, hrefFor: {} } };
export const Gelap: Story = { args: Disaring.args, decorators: [dark] };
