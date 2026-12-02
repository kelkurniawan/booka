import type { AdChannel } from "@/types/database";

export const CHANNEL_ORDER = ["IG_BIO", "META_ADS", "TIKTOK_ADS", "WA_STATUS", "OTHER"] as const satisfies readonly AdChannel[];
