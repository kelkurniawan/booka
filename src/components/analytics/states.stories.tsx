import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { CardSkeleton } from "./card-skeleton";
import { dark, frame } from "./fixtures";
import { SectionError } from "./section-error";

const meta = {
  title: "Analitik/Keadaan",
  decorators: [frame],
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const Both = () => (
  <div className="grid gap-3 md:grid-cols-2">
    <CardSkeleton tall />
    <SectionError id="contoh-gagal" title="Pesan dari meja" retryHref="/dashboard/analitik?periode=30" />
  </div>
);

export const MemuatDanGagal: Story = { render: Both };
export const Gelap: Story = { render: Both, decorators: [dark] };
