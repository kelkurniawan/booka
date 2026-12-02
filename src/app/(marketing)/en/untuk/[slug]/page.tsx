// /untuk/<slug> dalam English: modul yang sama, bahasa dari awalan path `/en`.
export { default, generateMetadata, generateStaticParams } from "../../../untuk/[slug]/page";

// Konfigurasi segmen harus ditulis langsung di berkas rute, tidak bisa diekspor ulang.
export const dynamicParams = false;
