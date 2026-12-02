import ads from "./ads.json";
import analytics from "./analytics.json";
import availability from "./availability.json";
import billing from "./billing.json";
import bookings from "./bookings.json";
import common from "./common.json";
import courts from "./courts.json";
import demo from "./demo.json";
import domain from "./domain.json";
import errors from "./errors.json";
import floorPlan from "./floorPlan.json";
import guide from "./guide.json";
import links from "./links.json";
import notify from "./notify.json";
import onboarding from "./onboarding.json";
import page from "./page.json";
import payments from "./payments.json";
import promo from "./promo.json";
import schedule from "./schedule.json";
import services from "./services.json";
import settings from "./settings.json";
import shell from "./shell.json";
import staff from "./staff.json";
import tableOrders from "./tableOrders.json";
import today from "./today.json";
import validation from "./validation.json";

/**
 * Satu-satunya daftar namespace wilayah merchant. Kuncinya menjadi MERCHANT_NAMESPACES
 * (src/i18n/messages.ts) dan tipenya memeriksa kunci t() lewat AppConfig (src/i18n/locales.ts).
 * Namespace baru: satu import dan satu properti di sini, plus berkas JSON yang sama di en, zh, ja.
 */
export const idMessages = { ads, analytics, availability, billing, bookings, common, courts, demo, domain, errors, floorPlan, guide, links, notify, onboarding, page, payments, promo, schedule, services, settings, shell, staff, tableOrders, today, validation };
