"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Download, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

import { deleteAccount, type DeleteAccountState } from "./account-actions";

const INITIAL_STATE: DeleteAccountState = { status: "idle" };

function DeleteSubmit({ disabled }: { disabled: boolean }) {
  const t = useTranslations("settings.account");
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="destructive" disabled={disabled || pending}>
      {pending ? <Spinner /> : <Trash2 />} {t("deletePermanent")}
    </Button>
  );
}

/** Ekspor data dan hapus akun -- hak merchant atas datanya sendiri (UU PDP). */
export function AccountSection({ username }: { username: string }) {
  const t = useTranslations("settings.account");
  const [state, formAction] = useActionState(deleteAccount, INITIAL_STATE);
  const [confirmation, setConfirmation] = useState("");
  const matches = confirmation.trim().toLowerCase() === username;

  return (
    <div className="flex max-w-lg flex-col gap-4" data-tour="settings-account">
      <Card>
        <CardHeader>
          <CardTitle>{t("downloadTitle")}</CardTitle>
          <CardDescription>{t("downloadDescription")}</CardDescription>
        </CardHeader>
        <CardFooter>
          <Button variant="outline" asChild>
            <a href="/dashboard/settings/ekspor" download>
              <Download /> {t("downloadButton")}
            </a>
          </Button>
        </CardFooter>
      </Card>

      <Card className="border-destructive/50">
        <CardHeader>
          <CardTitle>{t("deleteTitle")}</CardTitle>
          <CardDescription>{t("deleteDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="destructive">
                <Trash2 /> {t("deleteButton")}
              </Button>
            </DialogTrigger>
            <DialogContent>
              <form action={formAction} className="flex flex-col gap-4">
                <DialogHeader>
                  <DialogTitle>{t("dialogTitle")}</DialogTitle>
                  <DialogDescription>{t("dialogDescription")}</DialogDescription>
                </DialogHeader>
                <Field>
                  <FieldLabel htmlFor="confirmation">
                    {t.rich("confirmLabel", {
                      username,
                      mono: (chunks) => <span className="font-mono">{chunks}</span>,
                    })}
                  </FieldLabel>
                  <Input
                    id="confirmation"
                    name="confirmation"
                    autoComplete="off"
                    value={confirmation}
                    onChange={(event) => setConfirmation(event.target.value)}
                  />
                </Field>
                {state.status === "error" ? (
                  <Alert variant="destructive">
                    <AlertDescription>{state.message}</AlertDescription>
                  </Alert>
                ) : null}
                <DialogFooter>
                  <DeleteSubmit disabled={!matches} />
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </CardContent>
      </Card>
    </div>
  );
}
