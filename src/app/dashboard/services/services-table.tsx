"use client";

import { useState, useTransition } from "react";
import { MoreHorizontal } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatRupiah } from "@/lib/format";
import { removeMedia } from "@/lib/media/upload";
import type { Service, ServiceMedia, SubscriptionTier, TableMode } from "@/types/database";

import { deleteService, toggleServiceActive } from "./actions";
import { paymentLabel } from "@/lib/booking/payment-mode";
import type { ServicePaymentSettings } from "./payment-mode-field";
import type { CourtFormData } from "./court-data";
import { formatDurationT } from "./duration";
import { ServiceFormDialog } from "./service-form-dialog";

export function ServicesTable({
  services,
  merchantId,
  tier,
  mediaByService,
  settings,
  tableMode,
  courtData,
}: {
  services: Service[];
  merchantId: string;
  tier: SubscriptionTier;
  mediaByService: Record<string, ServiceMedia[]>;
  settings: ServicePaymentSettings;
  tableMode: TableMode;
  courtData: CourtFormData;
}) {
  const t = useTranslations("services");
  return (
    <div className="overflow-hidden rounded-xl border" data-tour="service-list">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("title")}</TableHead>
            <TableHead>{t("table.price")}</TableHead>
            <TableHead>{t("table.duration")}</TableHead>
            <TableHead>{t("table.active")}</TableHead>
            <TableHead className="w-10" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {services.map((service) => (
            <ServiceRow
              key={service.id}
              service={service}
              merchantId={merchantId}
              tier={tier}
              media={mediaByService[service.id] ?? []}
              settings={settings}
              tableMode={tableMode}
              courtData={courtData}
            />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function ServiceRow({
  service,
  merchantId,
  tier,
  media,
  settings,
  tableMode,
  courtData,
}: {
  service: Service;
  merchantId: string;
  tier: SubscriptionTier;
  media: ServiceMedia[];
  settings: ServicePaymentSettings;
  tableMode: TableMode;
  courtData: CourtFormData;
}) {
  const t = useTranslations("services");
  const common = useTranslations("common");
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [togglePending, startToggle] = useTransition();
  const [deletePending, startDelete] = useTransition();

  function handleToggle(checked: boolean) {
    startToggle(async () => {
      const result = await toggleServiceActive(service.id, checked);
      if (!result.ok) {
        toast.error(result.message ?? t("table.toggleFailed"));
      }
    });
  }

  function handleDelete() {
    startDelete(async () => {
      const result = await deleteService(service.id);
      if (result.ok) {
        // Baris service_media ikut terhapus lewat cascade, tapi berkasnya di
        // Storage tidak. Dibersihkan di sini supaya bucket tidak terisi berkas
        // yang tidak dirujuk apa pun.
        if (result.paths && result.paths.length > 0) {
          await removeMedia(result.paths);
        }
        toast.success(t("table.deleted"));
        setDeleteOpen(false);
      } else {
        toast.error(result.message ?? t("table.deleteFailed"));
      }
    });
  }

  return (
    <>
      <TableRow>
        <TableCell className="max-w-64 whitespace-normal">
          <div className="font-medium">{service.name}</div>
          {service.description ? (
            <p className="text-muted-foreground line-clamp-2 text-xs">
              {service.description}
            </p>
          ) : null}
          {service.party_min != null && service.party_max != null ? (
            <p className="text-muted-foreground text-xs">
              {t("table.partySize", { min: service.party_min, max: service.party_max })}
            </p>
          ) : null}
        </TableCell>
        <TableCell className="whitespace-nowrap">
          {formatRupiah(service.price)}
          {service.court_unit_minutes != null ? t("table.perHour") : ""}
          <div className="text-muted-foreground text-xs">{paymentLabel(service, settings)}</div>
        </TableCell>
        <TableCell className="whitespace-nowrap">
          {formatDurationT(t, service.duration_minutes)}
        </TableCell>
        <TableCell>
          <div className="flex items-center gap-2">
            <Switch
              checked={service.is_active}
              disabled={togglePending}
              onCheckedChange={handleToggle}
              aria-label={service.is_active ? t("table.deactivate") : t("table.activate")}
            />
            {!service.is_active ? <Badge variant="secondary">{t("table.inactive")}</Badge> : null}
          </div>
        </TableCell>
        <TableCell>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm">
                <MoreHorizontal />
                <span className="sr-only">{t("table.menu")}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {/* preventDefault: dropdown radix mengembalikan fokus ke trigger
                  saat menutup, yang bisa bentrok dengan dialog yang baru
                  dibuka. Menahan default itu membuat dialog terbuka mulus. */}
              <DropdownMenuItem
                onSelect={(event) => {
                  event.preventDefault();
                  setEditOpen(true);
                }}
              >
                {common("actions.edit")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onSelect={(event) => {
                  event.preventDefault();
                  setDeleteOpen(true);
                }}
              >
                {common("actions.delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </TableCell>
      </TableRow>

      <ServiceFormDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        service={service}
        merchantId={merchantId}
        tier={tier}
        media={media}
        settings={settings}
        tableMode={tableMode}
        courtData={courtData}
      />

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("table.deleteTitle", { name: service.name })}</DialogTitle>
            <DialogDescription>{t("table.deleteDescription")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleteOpen(false)}
              disabled={deletePending}
            >
              {common("actions.cancel")}
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deletePending}>
              {deletePending ? <Spinner /> : null}
              {t("table.deleteConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
