import availability from "./availability.json";
import billing from "./billing.json";
import bookings from "./bookings.json";
import common from "./common.json";
import demo from "./demo.json";
import schedule from "./schedule.json";
import services from "./services.json";
import settings from "./settings.json";
import shell from "./shell.json";
import staff from "./staff.json";
import today from "./today.json";

/**
 * Satu-satunya daftar namespace wilayah merchant. Kuncinya menjadi MERCHANT_NAMESPACES
 * (src/i18n/messages.ts) dan tipenya memeriksa kunci t() lewat AppConfig (src/i18n/locales.ts).
 * Namespace baru: satu import dan satu properti di sini, plus berkas JSON yang sama di en, zh, ja.
 */
export const idMessages = { availability, billing, bookings, common, demo, schedule, services, settings, shell, staff, today };
