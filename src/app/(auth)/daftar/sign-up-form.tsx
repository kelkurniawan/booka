"use client";

import { useActionState } from "react";
import { CheckCircle2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

import { INITIAL_AUTH_STATE } from "../auth-state";
import { signUpWithPassword } from "../actions";
import {
  EmailField,
  FormError,
  GoogleSignIn,
  OrDivider,
  PasswordField,
  SubmitButton,
} from "../auth-ui";

export function SignUpForm({ next }: { next: string }) {
  const t = useTranslations("auth.signUp");
  const tc = useTranslations("auth.common");
  const [state, formAction] = useActionState(signUpWithPassword, INITIAL_AUTH_STATE);

  if (state.status === "confirm") {
    return (
      <Alert>
        <CheckCircle2 />
        <AlertTitle>{t("confirmTitle")}</AlertTitle>
        <AlertDescription>{t("confirmBody")}</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <GoogleSignIn next={next} label={t("google")} />

      <OrDivider />

      <form action={formAction} className="flex flex-col gap-4" noValidate>
        <input type="hidden" name="next" value={next} />

        <EmailField error={state.fieldErrors?.email} />

        <PasswordField
          autoComplete="new-password"
          description={tc("passwordHint")}
          error={state.fieldErrors?.password}
        />

        <FormError message={state.message} />

        <SubmitButton>{t("submit")}</SubmitButton>
      </form>
    </div>
  );
}
