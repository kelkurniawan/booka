import auth from "./auth.json";
import booking from "./booking.json";
import customerNotify from "./customerNotify.json";
import industries from "./industries.json";
import invoiceDoc from "./invoiceDoc.json";
import landing from "./landing.json";
import order from "./order.json";
import table from "./table.json";
import visitorCommon from "./visitorCommon.json";
import visitorErrors from "./visitorErrors.json";

/**
 * Satu-satunya daftar namespace wilayah pengunjung (halaman tanpa login). Kuncinya menjadi
 * VISITOR_NAMESPACES (src/i18n/messages.ts) dan tipenya ikut memeriksa kunci t() lewat AppConfig
 * (src/i18n/locales.ts). Namespace baru: satu import dan satu properti di sini, plus berkas JSON yang
 * sama di en. Tidak pernah ada versi zh atau ja (messages.test.ts).
 */
export const idVisitorMessages = { auth, booking, customerNotify, industries, invoiceDoc, landing, order, table, visitorCommon, visitorErrors };
