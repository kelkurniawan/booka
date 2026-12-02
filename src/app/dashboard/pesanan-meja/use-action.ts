"use client";

import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { toast } from "sonner";

import type { ActionResult } from "./actions";

/** Jalankan server action, tampilkan pesan gagalnya, panggil onOk bila berhasil. */
export function useAction() {
  const t = useTranslations("tableOrders.actions");
  const [pending, startTransition] = useTransition();
  function run(action: () => Promise<ActionResult>, success?: string, onOk?: () => void) {
    startTransition(async () => {
      try {
        const result = await action();
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        if (success) toast.success(success);
        onOk?.();
      } catch {
        toast.error(t("connectionLost"));
      }
    });
  }
  return { pending, run };
}
