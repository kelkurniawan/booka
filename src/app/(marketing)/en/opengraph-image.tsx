import { landingOgCard } from "@/lib/marketing/og";
import { OG_IMAGE_SIZE } from "@/lib/site";

// Sama dengan landing.meta.title (en); `alt` harus konstanta, jadi tidak bisa dibaca dari katalog.
export const alt = "Marky: booking app for salons, makeup artists, and barbers";
export const size = OG_IMAGE_SIZE;
export const contentType = "image/png";

export default function Image() {
  return landingOgCard("en");
}
