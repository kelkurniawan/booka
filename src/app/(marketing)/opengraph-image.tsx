// `openGraph` di page.tsx mengganti milik segmen induk, termasuk gambar src/app/opengraph-image.tsx.
// Jadi beranda butuh berkas gambar di segmennya sendiri; tanpa ini pratinjau `/` tampil tanpa gambar.
export { alt, contentType, default, size } from "../opengraph-image";
