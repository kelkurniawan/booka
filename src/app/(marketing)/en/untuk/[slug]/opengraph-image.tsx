import { notFound } from "next/navigation";

import { INDUSTRIES } from "@/lib/marketing/industries";
import { industryOgCard } from "@/lib/marketing/og";
import { OG_IMAGE_SIZE } from "@/lib/site";

export const alt = "Marky for your type of business";
export const size = OG_IMAGE_SIZE;
export const contentType = "image/png";

export function generateStaticParams() {
  return INDUSTRIES.map((i) => ({ slug: i.slug }));
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  return (await industryOgCard("en", (await params).slug)) ?? notFound();
}
