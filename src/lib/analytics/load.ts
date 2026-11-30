import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import type { AnalyticsParams } from "./params";
import { summarizeFunnel, type FunnelRow } from "./funnel";
import type { Channels, Loss, Notifications, Orders, Overview, Resources, Revenue, Section, Timing } from "./types";

type Sb = Pick<SupabaseClient<Database>, "rpc">;

const MESSAGE = {
  ANALYTICS_RANGE_INVALID: "Rentang analitik tidak valid.",
  ANALYTICS_LOAD_FAILED: "Bagian ini gagal dimuat.",
} as const;

// Satu pintu: tidak pernah melempar, teks Postgres tidak pernah masuk message.
async function call<T>(
  name: string,
  run: () => PromiseLike<{ data: unknown; error: { code?: string } | null }>,
  map: (d: unknown) => T = (d) => d as T,
): Promise<Section<T>> {
  try {
    const { data, error } = await run();
    if (!error) return { ok: true, data: map(data) };
    if (error.code === "BK105") return { ok: false, code: "ANALYTICS_RANGE_INVALID", message: MESSAGE.ANALYTICS_RANGE_INVALID };
    console.error(`[analitik] ${name} gagal`, error);
  } catch (e) {
    console.error(`[analitik] ${name} melempar`, e);
  }
  return { ok: false, code: "ANALYTICS_LOAD_FAILED", message: MESSAGE.ANALYTICS_LOAD_FAILED };
}

const range = (p: AnalyticsParams) => ({ p_from: p.from, p_to: p.to });
const withService = (p: AnalyticsParams) => ({ ...range(p), p_service_id: p.serviceId });

export const loadOverview = (sb: Sb, p: AnalyticsParams) =>
  call<Overview>("overview", () => sb.rpc("analytics_overview", withService(p)));
export const loadRevenue = (sb: Sb, p: AnalyticsParams) =>
  call<Revenue>("revenue", () => sb.rpc("analytics_revenue", { ...withService(p), p_bucket: p.bucket }));
export const loadLoss = (sb: Sb, p: AnalyticsParams) =>
  call<Loss>("loss", () => sb.rpc("analytics_loss", withService(p)));
export const loadTiming = (sb: Sb, p: AnalyticsParams) =>
  call<Timing>("timing", () => sb.rpc("analytics_timing", withService(p)));
export const loadResources = (sb: Sb, p: AnalyticsParams) =>
  call<Resources>("resources", () => sb.rpc("analytics_resources", withService(p)));
export const loadChannels = (sb: Sb, p: AnalyticsParams) =>
  call<Channels>("channels", () => sb.rpc("analytics_channels", range(p)));
export const loadOrders = (sb: Sb, p: AnalyticsParams) =>
  call<Orders>("orders", () => sb.rpc("analytics_orders", range(p)));
export const loadNotifications = (sb: Sb, p: AnalyticsParams) =>
  call<Notifications>("notifications", () => sb.rpc("analytics_notifications", range(p)));
export const loadFunnel = (sb: Sb, p: AnalyticsParams) =>
  call("funnel", () => sb.rpc("funnel_summary", range(p)), (d) => summarizeFunnel((d ?? []) as FunnelRow[], "ALL"));
