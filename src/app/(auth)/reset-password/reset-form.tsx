"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";

import { INITIAL_AUTH_STATE } from "../auth-state";
import { updatePassword } from "../actions";
import { FormError, PasswordField, SubmitButton } from "../auth-ui";

export function ResetPasswordForm() {
  const t = useTranslations("auth.reset");
  const tc = useTranslations("auth.common");
  const [state, formAction] = useActionState(updatePassword, INITIAL_AUTH_STATE);

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <PasswordField
        label={t("newLabel")}
        autoComplete="new-password"
        description={tc("passwordHint")}
        error={state.fieldErrors?.password}
      />

      <PasswordField
        id="confirmPassword"
        name="confirmPassword"
        label={t("confirmLabel")}
        autoComplete="new-password"
        error={state.fieldErrors?.confirmPassword}
      />

      <FormError message={state.message} />

      <SubmitButton>{t("submit")}</SubmitButton>
    </form>
  );
}
