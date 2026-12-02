import { landingOgCard } from "@/lib/marketing/og";
import { OG_IMAGE_SIZE } from "@/lib/site";

// Sama dengan landing.meta.title (id); `alt` harus konstanta, jadi tidak bisa dibaca dari katalog.
export const alt = "Marky: booking, DP, dan pengingat lewat satu tautan";
export const size = OG_IMAGE_SIZE;
export const contentType = "image/png";

/** Gambar pratinjau saat tautan Marky dibagikan di WhatsApp/Instagram. */
export default function Image() {
  return landingOgCard("id");
}
