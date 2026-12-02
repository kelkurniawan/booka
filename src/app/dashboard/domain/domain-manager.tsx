"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { DomainStatus } from "@/types/database";

import { checkDomain, registerDomain, removeDomain, type DomainActionResult } from "./actions";

type DnsRecord = { type: string; name: string; value: string };

function report(result: DomainActionResult) {
  if (result.ok) {
    if (result.message) toast.success(result.message);
  } else {
    toast.error(result.message);
  }
}

export function DomainManager({
  domain,
  status,
  records,
  username,
}: {
  domain: string | null;
  status: DomainStatus | null;
  records: DnsRecord[];
  username: string;
}) {
  const t = useTranslations("domain.manager");
  const [input, setInput] = useState("");
  const [pending, startTransition] = useTransition();

  if (!domain) {
    return (
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>{t("installTitle")}</CardTitle>
          <CardDescription>{t("installDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            data-tour="domain-form"
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              startTransition(async () => report(await registerDomain(input)));
            }}
          >
            <Input
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder={t("placeholder")}
              aria-label={t("inputAria")}
              autoCapitalize="none"
              spellCheck={false}
            />
            <Button type="submit" disabled={pending || input.trim().length === 0}>
              {pending ? <Spinner /> : null} {t("install")}
            </Button>
          </form>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {domain}
          {status === "ACTIVE" ? <Badge>{t("active")}</Badge> : <Badge variant="outline">{t("pendingDns")}</Badge>}
        </CardTitle>
        <CardDescription>
          {status === "ACTIVE"
            ? t("activeBody", { username, domain })
            : t("dnsInstruction")}
        </CardDescription>
      </CardHeader>
      {status === "ACTIVE" ? null : (
        <CardContent>
          <table className="w-full text-left text-sm">
            <thead className="text-muted-foreground text-xs">
              <tr>
                <th className="pb-2 font-normal">{t("colType")}</th>
                <th className="pb-2 font-normal">{t("colName")}</th>
                <th className="pb-2 font-normal">{t("colValue")}</th>
              </tr>
            </thead>
            <tbody className="font-mono text-xs">
              {records.map((record) => (
                <tr key={record.type} className="border-t align-top">
                  <td className="py-2 pr-3">{record.type}</td>
                  <td className="py-2 pr-3 break-all">{record.name}</td>
                  <td className="py-2 break-all select-all">{record.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-muted-foreground mt-3 text-xs">{t("txtNote")}</p>
        </CardContent>
      )}
      <CardFooter className="flex gap-2">
        {status === "ACTIVE" ? null : (
          <Button
            disabled={pending}
            onClick={() => startTransition(async () => report(await checkDomain()))}
          >
            {pending ? <Spinner /> : null} {t("check")}
          </Button>
        )}
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => startTransition(async () => report(await removeDomain()))}
        >
          {t("release")}
        </Button>
      </CardFooter>
    </Card>
  );
}
