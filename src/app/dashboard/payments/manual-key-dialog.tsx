"use client";

import { useActionState, useEffect } from "react";
import { useFormStatus } from "react-dom";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import type { PaymentProvider } from "@/types/database";

import { saveManualKey } from "./actions";
import { INITIAL_MANUAL_KEY_FORM_STATE, PROVIDER_META } from "./payment-state";

export function ManualKeyDialog({
  open,
  onOpenChange,
  provider,
  liveOnly,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  provider: PaymentProvider;
  liveOnly: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <ManualKeyForm provider={provider} liveOnly={liveOnly} onSuccess={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function ManualKeyForm({
  provider,
  liveOnly,
  onSuccess,
}: {
  provider: PaymentProvider;
  liveOnly: boolean;
  onSuccess: () => void;
}) {
  const t = useTranslations("payments.manualKey");
  const [state, formAction] = useActionState(saveManualKey, INITIAL_MANUAL_KEY_FORM_STATE);
  const providerName = PROVIDER_META[provider].name;

  useEffect(() => {
    if (state.status === "success") {
      toast.success(t("connected", { name: providerName }));
      onSuccess();
    }
    // onSuccess sengaja tidak masuk dependency -- identitasnya berubah
    // setiap render karena dibuat inline di pemanggil.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, providerName, t]);

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <DialogHeader>
        <DialogTitle>{t("title", { name: providerName })}</DialogTitle>
        <DialogDescription>{t("description", { name: providerName })}</DialogDescription>
      </DialogHeader>

      <input type="hidden" name="provider" value={provider} />

      <Field data-invalid={Boolean(state.fieldErrors?.environment)}>
        <FieldLabel htmlFor="environment">{t("envLabel")}</FieldLabel>
        <Select name="environment" defaultValue={liveOnly ? "PRODUCTION" : "SANDBOX"}>
          <SelectTrigger id="environment" className="w-full" aria-invalid={Boolean(state.fieldErrors?.environment)}>
            <SelectValue placeholder={t("envPlaceholder")} />
          </SelectTrigger>
          <SelectContent>
            {liveOnly ? null : <SelectItem value="SANDBOX">{t("envSandbox")}</SelectItem>}
            <SelectItem value="PRODUCTION">{t("envProduction")}</SelectItem>
          </SelectContent>
        </Select>
        {state.fieldErrors?.environment ? (
          <FieldError>{state.fieldErrors.environment}</FieldError>
        ) : (
          <FieldDescription>
            {liveOnly ? t("envHintLive") : t("envHintTest")}
          </FieldDescription>
        )}
      </Field>

      <Field data-invalid={Boolean(state.fieldErrors?.serverKey)}>
        <FieldLabel htmlFor="serverKey">{t("keyLabel")}</FieldLabel>
        <Input
          id="serverKey"
          name="serverKey"
          type="password"
          autoComplete="off"
          placeholder={t("keyPlaceholder")}
          required
          aria-invalid={Boolean(state.fieldErrors?.serverKey)}
        />
        {state.fieldErrors?.serverKey ? (
          <FieldError>{state.fieldErrors.serverKey}</FieldError>
        ) : (
          <FieldDescription>{t("keyHint")}</FieldDescription>
        )}
      </Field>

      {provider === "XENDIT" ? (
        <Field data-invalid={Boolean(state.fieldErrors?.webhookToken)}>
          <FieldLabel htmlFor="webhookToken">{t("tokenLabel")}</FieldLabel>
          <Input
            id="webhookToken"
            name="webhookToken"
            type="password"
            autoComplete="off"
            placeholder={t("tokenPlaceholder")}
            aria-invalid={Boolean(state.fieldErrors?.webhookToken)}
          />
          {state.fieldErrors?.webhookToken ? (
            <FieldError>{state.fieldErrors.webhookToken}</FieldError>
          ) : (
            <FieldDescription>{t("tokenHint")}</FieldDescription>
          )}
        </Field>
      ) : null}

      {state.status === "error" && !state.fieldErrors ? (
        <Alert variant="destructive">
          <AlertTitle>{t("failedTitle")}</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      ) : null}

      <DialogFooter>
        <SubmitButton />
      </DialogFooter>
    </form>
  );
}

function SubmitButton() {
  const t = useTranslations("payments.manualKey");
  const { pending } = useFormStatus();

  return (
    <Button type="submit" disabled={pending}>
      {pending ? <Spinner /> : null}
      {t("submit")}
    </Button>
  );
}
