"use client";

import { unstable_catchError, type ErrorInfo } from "next/error";

import { SectionError } from "@/components/analytics/section-error";

/** Batas error per bagian: render yang melempar (misalnya grafik) hanya mengganti bagian itu. */
function Fallback({ id, title, retryHref }: { id: string; title: string; retryHref: string }, { error }: ErrorInfo) {
  console.error(`[analitik] bagian ${title} gagal dirender`, error);
  return <SectionError id={id} title={title} retryHref={retryHref} />;
}

export const PartBoundary = unstable_catchError(Fallback);
