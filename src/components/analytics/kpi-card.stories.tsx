import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { kpiRows } from "@/lib/analytics/view";

import { dark, frame, overview, overviewFew } from "./fixtures";
import { KpiCard } from "./kpi-card";

const meta = {
  title: "Analitik/Kartu ringkasan",
  decorators: [frame],
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function Grid({ o, compare = true }: { o: typeof overview; compare?: boolean }) {
  return (
    <section aria-label="Ringkasan" className="grid grid-cols-2 gap-2 md:grid-cols-3">
      {kpiRows(o, compare).map((k) => (
        <KpiCard key={k.label} {...k} />
      ))}
    </section>
  );
}

export const Penuh: Story = { render: () => <Grid o={overview} /> };
export const TanpaBanding: Story = { render: () => <Grid o={overview} compare={false} /> };
export const Sedikit: Story = { render: () => <Grid o={overviewFew} /> };
export const Hp: Story = { render: () => <Grid o={overview} />, globals: { viewport: { value: "hp", isRotated: false } } };
export const Gelap: Story = { render: () => <Grid o={overview} />, decorators: [dark] };
