"use client";

/* eslint-disable @next/next/no-img-element -- gambar sudah dikompres di browser, sama seperti halaman publik. */
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { validationText } from "@/lib/i18n-errors";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { formatRupiah } from "@/lib/format";
import { compressImage } from "@/lib/media/compress";
import { MEDIA_LIMITS, validateImageFile } from "@/lib/media/limits";
import { mediaFileName, removeMedia, uploadMedia } from "@/lib/media/upload";
import { publicMediaUrl } from "@/lib/media/url";
import type { MenuCategory, MenuItem } from "@/types/database";

import { deleteCategory, deleteMenuItem, saveCategory, saveMenuItem, setMenuItemAvailable } from "./actions";
import { useAction } from "./use-action";

type Draft = {
  id?: string;
  categoryId: string;
  name: string;
  description: string;
  price: string;
  photoPath: string | null;
  isAvailable: boolean;
};

function ItemDialog({
  merchantId,
  categories,
  initial,
  onClose,
}: {
  merchantId: string;
  categories: MenuCategory[];
  initial: Draft;
  onClose: () => void;
}) {
  const t = useTranslations("tableOrders.menu");
  const tv = useTranslations("validation");
  const [draft, setDraft] = useState(initial);
  const [file, setFile] = useState<File | null>(null);
  const { pending, run } = useAction();
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    run(
      async () => {
        let photoPath = draft.photoPath;
        let uploaded: string | null = null;
        if (file) {
          const invalid = validateImageFile(file);
          if (invalid) return { ok: false, error: validationText(tv, invalid) };
          const { blob } = await compressImage(file, { maxSide: MEDIA_LIMITS.serviceImageMaxSide, square: true });
          uploaded = `${merchantId}/menu/${mediaFileName("menu", "webp")}`;
          await uploadMedia(uploaded, blob, "image/webp");
          photoPath = uploaded;
        }
        const result = await saveMenuItem({ ...draft, photoPath });
        // Berkas yang tidak jadi dipakai, atau yang digantikan, dibuang.
        const unused = result.ok ? (initial.photoPath !== photoPath ? initial.photoPath : null) : uploaded;
        if (unused) await removeMedia([unused]).catch(() => toast.warning(t("staleFile")));
        return result;
      },
      t("itemSaved"),
      onClose,
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{initial.id ? t("editTitle") : t("addTitle")}</DialogTitle>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="item_name">{t("name")}</FieldLabel>
            <Input id="item_name" maxLength={60} value={draft.name} onChange={(e) => set("name", e.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="item_category">{t("category")}</FieldLabel>
            <select
              id="item_category"
              className="border-input bg-background h-11 rounded-md border px-3 text-sm"
              value={draft.categoryId}
              onChange={(e) => set("categoryId", e.target.value)}
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field>
            <FieldLabel htmlFor="item_price">{t("price")}</FieldLabel>
            <Input
              id="item_price"
              inputMode="numeric"
              value={draft.price}
              onChange={(e) => set("price", e.target.value.replace(/\D/g, ""))}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="item_description">{t("description")}</FieldLabel>
            <Input
              id="item_description"
              maxLength={200}
              value={draft.description}
              onChange={(e) => set("description", e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="item_photo">{t("photo")}</FieldLabel>
            <Input
              id="item_photo"
              type="file"
              accept={MEDIA_LIMITS.imageTypes.join(",")}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            {draft.photoPath && !file ? (
              <div className="flex items-center gap-3">
                <img src={publicMediaUrl(draft.photoPath)} alt="" className="size-16 rounded-md object-cover" />
                <Button type="button" variant="ghost" onClick={() => set("photoPath", null)}>
                  {t("removePhoto")}
                </Button>
              </div>
            ) : null}
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? <Spinner /> : null}
              {t("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function MenuTab({
  merchantId,
  categories,
  items,
}: {
  merchantId: string;
  categories: MenuCategory[];
  items: MenuItem[];
}) {
  const t = useTranslations("tableOrders.menu");
  const [newCategory, setNewCategory] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const { pending, run } = useAction();

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => saveCategory({ name: newCategory }), t("categoryAdded"), () => setNewCategory(""));
        }}
      >
        <Input
          aria-label={t("categoryAria")}
          placeholder={t("categoryPlaceholder")}
          maxLength={40}
          value={newCategory}
          onChange={(e) => setNewCategory(e.target.value)}
        />
        <Button type="submit" disabled={pending}>
          {t("addCategory")}
        </Button>
      </form>

      {categories.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t("noCategories")}</p>
      ) : null}

      {categories.map((category) => {
        const list = items.filter((i) => i.category_id === category.id);
        return (
          <Card key={category.id}>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle>{category.name}</CardTitle>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  onClick={() =>
                    setDraft({
                      categoryId: category.id,
                      name: "",
                      description: "",
                      price: "",
                      photoPath: null,
                      isAvailable: true,
                    })
                  }
                >
                  {t("addItem")}
                </Button>
                <Button
                  variant="ghost"
                  disabled={pending}
                  onClick={() => {
                    const name = window.prompt(t("categoryNamePrompt"), category.name);
                    if (name !== null) run(() => saveCategory({ id: category.id, name }), t("categoryRenamed"));
                  }}
                >
                  {t("renameCategory")}
                </Button>
                <Button
                  variant="ghost"
                  disabled={pending}
                  onClick={() => {
                    if (window.confirm(t("confirmDeleteCategory", { name: category.name, count: list.length }))) {
                      run(async () => {
                        const result = await deleteCategory(category.id);
                        const photos = list.flatMap((i) => (i.photo_path ? [i.photo_path] : []));
                        if (result.ok) await removeMedia(photos).catch(() => {});
                        return result;
                      }, t("categoryDeleted"));
                    }
                  }}
                >
                  {t("delete")}
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {list.length === 0 ? <p className="text-muted-foreground text-sm">{t("noItems")}</p> : null}
              <ul className="divide-y">
                {list.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-3 py-3">
                    {item.photo_path ? (
                      <img src={publicMediaUrl(item.photo_path)} alt="" className="size-12 rounded-md object-cover" />
                    ) : null}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{item.name}</p>
                      <p className="text-muted-foreground text-sm">
                        {formatRupiah(item.price)}
                        {item.is_available ? "" : t("soldOut")}
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      disabled={pending}
                      onClick={() => run(() => setMenuItemAvailable(item.id, !item.is_available))}
                    >
                      {item.is_available ? t("markSoldOut") : t("backAvailable")}
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() =>
                        setDraft({
                          id: item.id,
                          categoryId: item.category_id,
                          name: item.name,
                          description: item.description ?? "",
                          price: String(item.price),
                          photoPath: item.photo_path,
                          isAvailable: item.is_available,
                        })
                      }
                    >
                      {t("edit")}
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={pending}
                      onClick={() => {
                        if (!window.confirm(t("confirmDeleteItem", { name: item.name }))) return;
                        run(async () => {
                          const result = await deleteMenuItem(item.id);
                          if (result.ok && item.photo_path) await removeMedia([item.photo_path]).catch(() => {});
                          return result;
                        }, t("itemDeleted"));
                      }}
                    >
                      {t("delete")}
                    </Button>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        );
      })}

      {draft ? (
        <ItemDialog merchantId={merchantId} categories={categories} initial={draft} onClose={() => setDraft(null)} />
      ) : null}
    </div>
  );
}
