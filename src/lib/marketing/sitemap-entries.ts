import type { MetadataRoute } from "next";

import { ROUTES } from "@/lib/routes";

import { INDUSTRIES } from "./industries";
import { landingAlternates } from "./landing-text";

/**
 * Halaman statis sitemap: beranda dan /untuk/<slug> dalam id dan en, masing-masing dengan hreflang
 * yang sama dengan metadata halamannya, plus dokumen hukum (Indonesia saja).
 */
export function staticSitemapEntries(base: URL): MetadataRoute.Sitemap {
  const url = (path: string) => new URL(path, base).toString();
  const both = (idPath: string, entry: Omit<MetadataRoute.Sitemap[number], "url">) => {
    const { languages } = landingAlternates("id", idPath);
    const alternates = { languages: Object.fromEntries(Object.entries(languages).map(([k, v]) => [k, url(v)])) };
    return [
      { ...entry, url: url(idPath), alternates },
      { ...entry, url: url(languages.en), alternates },
    ];
  };
  return [
    ...both(ROUTES.home, { changeFrequency: "weekly", priority: 1 }),
    { url: url(ROUTES.terms), changeFrequency: "yearly", priority: 0.2 },
    { url: url(ROUTES.privacy), changeFrequency: "yearly", priority: 0.2 },
    ...INDUSTRIES.flatMap((i) => both(ROUTES.industry(i.slug), { changeFrequency: "monthly", priority: 0.7 })),
  ];
}
