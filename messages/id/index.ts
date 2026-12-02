import billing from "./billing.json";
import common from "./common.json";
import demo from "./demo.json";
import settings from "./settings.json";
import shell from "./shell.json";
import today from "./today.json";

/**
 * Satu-satunya daftar namespace wilayah merchant. Kuncinya menjadi MERCHANT_NAMESPACES
 * (src/i18n/messages.ts) dan tipenya memeriksa kunci t() lewat AppConfig (src/i18n/locales.ts).
 * Namespace baru: satu import dan satu properti di sini, plus berkas JSON yang sama di en, zh, ja.
 */
export const idMessages = { billing, common, demo, settings, shell, today };
