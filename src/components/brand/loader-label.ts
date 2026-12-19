/** Label loader: tanpa label, "Memuat" hanya untuk pembaca layar. */
export function loaderLabel(label: string | undefined): { text: string; visible: boolean } {
  return label ? { text: label, visible: true } : { text: "Memuat", visible: false };
}
