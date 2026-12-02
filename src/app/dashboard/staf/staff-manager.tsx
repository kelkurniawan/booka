"use client";

import { useState, useTransition } from "react";
import { Clock, Plus, Trash2, UserRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import type { DayOfWeek } from "@/types/database";

import {
  createStaff,
  deleteStaff,
  removeStaffClip,
  updateStaffProfile,
  saveStaffHours,
  updateStaff,
  type StaffActionResult,
} from "./actions";
import { StaffProfileDialog, type StaffProfileRow } from "./staff-profile-dialog";

type Hours = { day_of_week: DayOfWeek; start_time: string; end_time: string };
type StaffRow = StaffProfileRow & { is_active: boolean; hours: Hours[] };

type DayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
const DAYS: { day: DayOfWeek; key: DayKey }[] = [
  { day: 1, key: "mon" },
  { day: 2, key: "tue" },
  { day: 3, key: "wed" },
  { day: 4, key: "thu" },
  { day: 5, key: "fri" },
  { day: 6, key: "sat" },
  { day: 7, key: "sun" },
];

type StaffT = ReturnType<typeof useTranslations<"staff">>;

function report(result: StaffActionResult, success?: string) {
  if (result.ok) {
    if (success) toast.success(success);
  } else {
    toast.error(result.message);
  }
}

/** Ringkasan jam kerja untuk baris daftar, mis. "Sen 09:00–17:00, Sel …". */
function hoursSummary(hours: Hours[], t: StaffT): string {
  if (hours.length === 0) return t("manager.followsBusinessHours");
  return [...hours]
    .sort((a, b) => a.day_of_week - b.day_of_week)
    .map((h) =>
      t("manager.hoursItem", {
        day: t(`daysShort.${DAYS[h.day_of_week - 1].key}`),
        start: h.start_time,
        end: h.end_time,
      }),
    )
    .join(", ");
}

export function StaffManager({
  staff,
  merchantId,
  themeStyle,
}: {
  staff: StaffRow[];
  merchantId: string;
  themeStyle: React.CSSProperties;
}) {
  const t = useTranslations("staff");
  const [name, setName] = useState("");
  const [pending, startTransition] = useTransition();
  const [editingHours, setEditingHours] = useState<StaffRow | null>(null);
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  // Dicari dari daftar terbaru supaya dialog ikut data hasil revalidate.
  const editingProfile = staff.find((member) => member.id === editingProfileId) ?? null;

  function handleAdd(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      const result = await createStaff(name);
      report(result, t("manager.added"));
      if (result.ok) setName("");
    });
  }

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <form onSubmit={handleAdd} className="flex gap-2">
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={t("manager.namePlaceholder")}
          maxLength={60}
          aria-label={t("manager.newNameAria")}
        />
        <Button type="submit" disabled={pending || name.trim().length === 0}>
          {pending ? <Spinner /> : <Plus />} {t("manager.add")}
        </Button>
      </form>

      {staff.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {t("manager.empty")}
        </p>
      ) : (
        <div className="flex flex-col gap-3" data-tour="staff-list">
          {staff.map((member) => (
            <StaffCard
              key={member.id}
              member={member}
              onEditHours={() => setEditingHours(member)}
              onEditProfile={() => setEditingProfileId(member.id)}
            />
          ))}
        </div>
      )}

      {editingProfile ? (
        <StaffProfileDialog
          merchantId={merchantId}
          member={editingProfile}
          themeStyle={themeStyle}
          saveProfile={updateStaffProfile}
          removeClip={removeStaffClip}
          onClose={() => setEditingProfileId(null)}
        />
      ) : null}

      {editingHours ? (
        <HoursDialog member={editingHours} onClose={() => setEditingHours(null)} />
      ) : null}
    </div>
  );
}

function StaffCard({
  member,
  onEditHours,
  onEditProfile,
}: {
  member: StaffRow;
  onEditHours: () => void;
  onEditProfile: () => void;
}) {
  const t = useTranslations("staff");
  const common = useTranslations("common");
  const [name, setName] = useState(member.name);
  const [pending, startTransition] = useTransition();
  const dirty = name.trim() !== member.name;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="flex items-center gap-2">
          {member.name}
          {member.is_active ? null : <Badge variant="outline">{t("manager.inactive")}</Badge>}
        </CardTitle>
        <label className="text-muted-foreground flex items-center gap-2 text-sm">
          {t("manager.acceptsBookings")}
          <Switch
            aria-label={t("manager.acceptsAria", { name: member.name })}
            checked={member.is_active}
            disabled={pending}
            onCheckedChange={(checked) =>
              startTransition(async () => report(await updateStaff(member.id, { is_active: checked })))
            }
          />
        </label>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex gap-2">
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={60}
            aria-label={t("manager.nameAria", { name: member.name })}
          />
          <Button
            variant="outline"
            disabled={!dirty || pending}
            onClick={() =>
              startTransition(async () => report(await updateStaff(member.id, { name }), t("manager.nameSaved")))
            }
          >
            {common("actions.save")}
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-muted-foreground text-sm">{hoursSummary(member.hours, t)}</p>
          <div className="flex gap-2">
            <Button variant="outline" className="min-h-11" onClick={onEditProfile}>
              <UserRound /> {t("manager.profile")}
            </Button>
            <Button variant="outline" className="min-h-11" onClick={onEditHours}>
              <Clock /> {t("manager.setHours")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() =>
                startTransition(async () => report(await deleteStaff(member.id), t("manager.deleted")))
              }
            >
              <Trash2 /> {common("actions.delete")}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function HoursDialog({ member, onClose }: { member: StaffRow; onClose: () => void }) {
  const t = useTranslations("staff");
  const common = useTranslations("common");
  const initial = new Map(member.hours.map((h) => [h.day_of_week, h]));
  const [custom, setCustom] = useState(member.hours.length > 0);
  const [rows, setRows] = useState(
    DAYS.map(({ day }) => ({
      day,
      enabled: initial.has(day),
      start: initial.get(day)?.start_time ?? "09:00",
      end: initial.get(day)?.end_time ?? "17:00",
    })),
  );
  const [pending, startTransition] = useTransition();

  function patch(day: DayOfWeek, change: Partial<(typeof rows)[number]>) {
    setRows((current) => current.map((row) => (row.day === day ? { ...row, ...change } : row)));
  }

  function handleSave() {
    const payload = custom
      ? rows
          .filter((row) => row.enabled)
          .map((row) => ({ day_of_week: row.day, start_time: row.start, end_time: row.end }))
      : [];
    if (custom && payload.length === 0) {
      toast.error(t("hours.pickOne"));
      return;
    }
    startTransition(async () => {
      const result = await saveStaffHours(member.id, payload);
      report(result, t("hours.saved"));
      if (result.ok) onClose();
    });
  }

  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("hours.title", { name: member.name })}</DialogTitle>
          <DialogDescription>{t("hours.description", { name: member.name })}</DialogDescription>
        </DialogHeader>

        <label className="flex items-center justify-between gap-2 text-sm">
          {t("hours.custom")}
          <Switch
            aria-label={t("hours.customAria")}
            checked={custom}
            onCheckedChange={setCustom}
          />
        </label>

        {custom ? (
          <ul className="flex flex-col gap-2">
            {rows.map((row) => (
              <li
                key={row.day}
                className="grid grid-cols-[6rem_minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-sm"
              >
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={row.enabled}
                    onChange={(event) => patch(row.day, { enabled: event.target.checked })}
                  />
                  {t(`days.${DAYS[row.day - 1].key}`)}
                </label>
                <Input
                  type="time"
                  value={row.start}
                  disabled={!row.enabled}
                  className="min-w-0"
                  onChange={(event) => patch(row.day, { start: event.target.value })}
                  aria-label={t("hours.startAria", { day: t(`days.${DAYS[row.day - 1].key}`) })}
                />
                <span aria-hidden>{t("hours.to")}</span>
                <Input
                  type="time"
                  value={row.end}
                  disabled={!row.enabled}
                  className="min-w-0"
                  onChange={(event) => patch(row.day, { end: event.target.value })}
                  aria-label={t("hours.endAria", { day: t(`days.${DAYS[row.day - 1].key}`) })}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground text-sm">
            {t("hours.followsAll", { name: member.name })}
          </p>
        )}

        <DialogFooter>
          <Button onClick={handleSave} disabled={pending}>
            {pending ? <Spinner /> : null} {common("actions.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
