import { headers } from "next/headers";

/** JSON-LD; `<` di-escape supaya isi tidak bisa menutup tag script. Nonce dari proxy (CSP). */
export async function JsonLd({ data }: { data: object | object[] }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <script
      type="application/ld+json"
      nonce={nonce}
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}
