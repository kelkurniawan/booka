// Uji kirim satu email (Resend) dan/atau satu WhatsApp memakai adapter asli,
// untuk memastikan konfigurasi penyedia benar sebelum dipakai pelanggan.
// Jalankan: npm run notify:smoke -- --email <alamat> --wa <+62...>
// Kunci dibaca dari env (.env.local bila ada) dan tidak pernah dicetak.
import { parseArgs } from "node:util";

import { sendEmail } from "../src/lib/notify/email";
import { sendWhatsapp, type SendResult, type WhatsappConfig } from "../src/lib/notify/whatsapp";

const PROVIDERS = ["waha", "evolution", "fonnte"] as const;
const SUBJECT = "Uji notifikasi Marky";

const { values } = parseArgs({
  options: { email: { type: "string" }, wa: { type: "string" } },
});

if (!values.email && !values.wa) {
  console.error("Pakai: npm run notify:smoke -- --email <alamat> --wa <+62...>");
  process.exit(2);
}

const env = process.env;
let failed = false;

function report(channel: string, result: SendResult | string) {
  if (typeof result === "string") {
    failed = true;
    console.log(`${channel}: ${result}`);
  } else if (result.ok) {
    console.log(`${channel}: OK`);
  } else {
    failed = true;
    console.log(`${channel}: GAGAL ${result.reason}`);
  }
}

if (values.email) {
  const apiKey = env.RESEND_API_KEY;
  const from = env.EMAIL_FROM;
  if (!apiKey || !from) {
    report("email", "env belum diisi (RESEND_API_KEY, EMAIL_FROM)");
  } else {
    report(
      "email",
      await sendEmail({ apiKey, from }, values.email, {
        subject: SUBJECT,
        text: SUBJECT,
        html: `<p>${SUBJECT}</p>`,
      }),
    );
  }
}

if (values.wa) {
  const provider = env.WHATSAPP_PROVIDER;
  const apiKey = env.WHATSAPP_API_KEY;
  if (!provider || !apiKey) {
    report("whatsapp", "env belum diisi (WHATSAPP_PROVIDER, WHATSAPP_API_KEY)");
  } else if (!(PROVIDERS as readonly string[]).includes(provider)) {
    report("whatsapp", `GAGAL WHATSAPP_PROVIDER tidak dikenal (${PROVIDERS.join(" | ")})`);
  } else {
    const config: WhatsappConfig = {
      provider: provider as WhatsappConfig["provider"],
      apiUrl: env.WHATSAPP_API_URL || undefined,
      apiKey,
      session: env.WHATSAPP_SESSION || "default",
    };
    report("whatsapp", await sendWhatsapp(config, values.wa, SUBJECT));
  }
}

process.exit(failed ? 1 : 0);
