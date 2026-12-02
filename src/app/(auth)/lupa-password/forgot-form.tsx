"use client";

import { useActionState } from "react";
import { CheckCircle2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

import { INITIAL_AUTH_STATE } from "../auth-state";
import { requestPasswordReset } from "../actions";
import { EmailField, FormError, SubmitButton } from "../auth-ui";

export function ForgotPasswordForm() {
  const t = useTranslations("auth.forgot");
  const [state, formAction] = useActionState(requestPasswordReset, INITIAL_AUTH_STATE);

  if (state.status === "sent") {
    return (
      <Alert>
        <CheckCircle2 />
        <AlertTitle>{t("sentTitle")}</AlertTitle>
        <AlertDescription>{t("sentBody")}</AlertDescription>
      </Alert>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <EmailField error={state.fieldErrors?.email} />
      <FormError message={state.message} />
      <SubmitButton>{t("submit")}</SubmitButton>
    </form>
  );
}
