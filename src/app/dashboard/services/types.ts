import type { useTranslations } from "next-intl";

/** Penerjemah namespace `services`: dari getTranslations (server), useTranslations (klien), atau createTranslator (tes). */
export type ServicesT = ReturnType<typeof useTranslations<"services">>;
