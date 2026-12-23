"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FocusPicker } from "@/components/FocusPicker";
import { preparePhoto, type PreparedPhoto } from "@/lib/compress-image";
import { recipePhoto } from "@/lib/recipe-photo";
import { onlineFetch } from "@/lib/online-fetch";
import type { ImageFocus } from "@/lib/types";

function CameraIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M6.2 4.25L6.85 3h4.3l.65 1.25H14.5A1.5 1.5 0 0 1 16 5.75v8A1.5 1.5 0 0 1 14.5 15.25h-11A1.5 1.5 0 0 1 2 13.75v-8a1.5 1.5 0 0 1 1.5-1.5h2.7Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle
        cx="9"
        cy="9.75"
        r="2.35"
        stroke="currentColor"
        strokeWidth="1.5"
      />
    </svg>
  );
}

function EditIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M11.6 3.35a1.4 1.4 0 0 1 2 0l.95.95a1.4 1.4 0 0 1 0 2L7.1 13.75 3.5 14.5l.75-3.6 7.35-7.55Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M10.4 4.55 13.45 7.6"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export type RecipeImageValue = {
  imageUrl: string | null;
  originalImageUrl: string | null;
  imageFocus: ImageFocus | null;
};

/** A photo picked before the recipe exists (import preview). */
export type LocalPhoto = { display: Blob; master: Blob };

export function RecipeImage({
  recipeId,
  imageUrl,
  originalImageUrl = null,
  imageFocus = null,
  editing = false,
  disabled = false,
  onChange,
  onLocalPhoto,
  onError,
}: {
  recipeId?: string;
  imageUrl: string | null;
  originalImageUrl?: string | null;
  imageFocus?: ImageFocus | null;
  editing?: boolean;
  disabled?: boolean;
  onChange: (next: RecipeImageValue) => void;
  onLocalPhoto?: (photo: LocalPhoto | null) => void;
  onError: (message: string | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [portraitPhoto, setPortraitPhoto] = useState(false);
  const [menuMounted, setMenuMounted] = useState(false);
  // `prepared` is set for a newly picked photo; null when re-focusing the
  // current one. `ownsUrl` means `src` is an object URL we must revoke.
  const [picker, setPicker] = useState<{
    src: string;
    ownsUrl: boolean;
    prepared: PreparedPhoto | null;
  } | null>(null);

  useEffect(() => {
    setMenuMounted(true);
  }, []);

  useEffect(() => {
    if (editing) return;
    setMenuOpen(false);
    setConfirmDelete(false);
  }, [editing]);

  useEffect(() => {
    setPortraitPhoto(false);
  }, [imageUrl]);

  const pickerRef = useRef(picker);
  pickerRef.current = picker;
  useEffect(() => {
    return () => {
      const current = pickerRef.current;
      if (current?.ownsUrl) URL.revokeObjectURL(current.src);
    };
  }, []);

  const blocked = busy || disabled;
  const photo = recipePhoto({ imageUrl, originalImageUrl, imageFocus }, "hero");

  function closePicker(revoke: boolean) {
    setPicker((prev) => {
      if (revoke && prev?.ownsUrl) URL.revokeObjectURL(prev.src);
      return null;
    });
  }

  function openPicker() {
    if (blocked) return;
    setMenuOpen(false);
    setConfirmDelete(false);
    inputRef.current?.click();
  }

  function toggleMenu(e: React.MouseEvent) {
    e.stopPropagation();
    if (blocked) return;
    setConfirmDelete(false);
    setMenuOpen((open) => !open);
  }

  async function onPick(file: File | undefined) {
    if (!file || blocked) return;
    setConfirmDelete(false);
    setMenuOpen(false);
    setBusy(true);
    onError(null);
    try {
      const prepared = await preparePhoto(file);
      closePicker(true);
      setPicker({
        src: URL.createObjectURL(prepared.master),
        ownsUrl: true,
        prepared,
      });
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not open photo");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function adjustFocus() {
    const src = originalImageUrl || imageUrl;
    if (!src || blocked) return;
    setConfirmDelete(false);
    setMenuOpen(false);
    onError(null);
    setPicker({ src, ownsUrl: false, prepared: null });
  }

  async function readPhotoResponse(res: Response): Promise<RecipeImageValue> {
    const data = (await res.json().catch(() => null)) as
      | (Partial<RecipeImageValue> & { error?: string })
      | null;
    if (!res.ok || !data?.imageUrl) {
      throw new Error(data?.error || "Could not save photo");
    }
    return {
      imageUrl: data.imageUrl,
      originalImageUrl: data.originalImageUrl ?? data.imageUrl,
      imageFocus: data.imageFocus ?? null,
    };
  }

  async function saveFocus(focus: ImageFocus) {
    const current = pickerRef.current;
    if (!current) return;
    setBusy(true);
    onError(null);
    try {
      const { prepared } = current;

      if (!recipeId) {
        // Import preview: keep everything local until the recipe is saved.
        if (prepared) {
          onChange({
            imageUrl: URL.createObjectURL(prepared.display),
            originalImageUrl: current.src,
            imageFocus: focus,
          });
          onLocalPhoto?.({ display: prepared.display, master: prepared.master });
          closePicker(false); // the parent now owns current.src
        } else {
          onChange({ imageUrl, originalImageUrl, imageFocus: focus });
          closePicker(false);
        }
        return;
      }

      let next: RecipeImageValue;
      if (prepared) {
        const form = new FormData();
        form.append("file", new File([prepared.display], "photo.jpg", { type: "image/jpeg" }));
        form.append(
          "original",
          new File([prepared.master], "original.jpg", { type: "image/jpeg" }),
        );
        form.append("focusX", String(focus.x));
        form.append("focusY", String(focus.y));
        next = await readPhotoResponse(
          await onlineFetch(`/api/recipes/${recipeId}/image`, { method: "POST", body: form }),
        );
      } else {
        next = await readPhotoResponse(
          await onlineFetch(`/api/recipes/${recipeId}/image`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ focus }),
          }),
        );
      }
      closePicker(true);
      onChange(next);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not save photo");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (blocked) return;
    setBusy(true);
    onError(null);
    try {
      if (!recipeId) {
        onChange({ imageUrl: null, originalImageUrl: null, imageFocus: null });
        onLocalPhoto?.(null);
        setConfirmDelete(false);
        setMenuOpen(false);
        return;
      }
      const res = await onlineFetch(`/api/recipes/${recipeId}/image`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        throw new Error(data?.error || "Could not remove photo");
      }
      onChange({ imageUrl: null, originalImageUrl: null, imageFocus: null });
      setConfirmDelete(false);
      setMenuOpen(false);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not remove photo");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="sr-only"
        onChange={(e) => void onPick(e.target.files?.[0])}
      />

      {photo ? (
        <section className="mt-4">
          <div className="relative rounded-2xl border border-[var(--line)] bg-[var(--card)]">
            <div className="aspect-[16/9] overflow-hidden rounded-2xl bg-[var(--chip)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={photo.src}
                alt=""
                className={`h-full w-full [image-orientation:none] ${
                  // Older baked crops of portrait photos were letterboxed;
                  // focused photos always fill around their focus.
                  !photo.focused && portraitPhoto ? "object-contain" : "object-cover"
                }`}
                style={{ objectPosition: photo.objectPosition }}
                onLoad={(e) => {
                  const { naturalWidth, naturalHeight } = e.currentTarget;
                  setPortraitPhoto(naturalHeight > naturalWidth);
                }}
              />
            </div>
            {editing ? (
              <div className="absolute right-2.5 top-2.5 z-10">
                <button
                  type="button"
                  disabled={blocked}
                  onClick={toggleMenu}
                  aria-label="Edit photo"
                  title="Edit photo"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--paper)]/90 text-[var(--ink)] shadow-sm disabled:opacity-50"
                >
                  <EditIcon />
                </button>
              </div>
            ) : null}
          </div>
        </section>
      ) : editing ? (
        <button
          type="button"
          disabled={blocked}
          onClick={openPicker}
          className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--line)] bg-[var(--card)] px-4 py-6 text-sm font-semibold text-[var(--muted)] disabled:opacity-50"
        >
          <CameraIcon />
          {busy ? "Opening…" : "Add photo"}
        </button>
      ) : null}

      {menuMounted && menuOpen
        ? createPortal(
            <>
              <button
                type="button"
                className="fixed inset-0 z-[80] bg-[var(--ink)]/40"
                aria-label="Close photo menu"
                onClick={() => {
                  setMenuOpen(false);
                  setConfirmDelete(false);
                }}
              />
              <div
                role="menu"
                className="fixed inset-x-0 bottom-0 z-[90] rounded-t-3xl border-t border-[var(--line)] bg-[var(--card)] p-3 pb-[max(1rem,env(safe-area-inset-bottom))] text-sm font-semibold shadow-lg"
              >
                <p className="px-3 pb-2 pt-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                  Photo
                </p>
                <button
                  type="button"
                  role="menuitem"
                  disabled={blocked}
                  onClick={adjustFocus}
                  className="block min-h-12 w-full rounded-xl px-3 py-3 text-left text-[var(--ink)] disabled:opacity-50"
                >
                  Adjust focus
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={blocked}
                  onClick={openPicker}
                  className="block min-h-12 w-full rounded-xl px-3 py-3 text-left text-[var(--ink)] disabled:opacity-50"
                >
                  Change
                </button>
                {confirmDelete ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={blocked}
                      onClick={() => void remove()}
                      className="block min-h-12 w-full rounded-xl px-3 py-3 text-left text-[var(--accent)] disabled:opacity-50"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => setConfirmDelete(false)}
                      className="block min-h-12 w-full rounded-xl px-3 py-3 text-left text-[var(--muted)]"
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={blocked}
                    onClick={() => setConfirmDelete(true)}
                    className="block min-h-12 w-full rounded-xl px-3 py-3 text-left text-[var(--muted)] disabled:opacity-50"
                  >
                    Remove
                  </button>
                )}
              </div>
            </>,
            document.body,
          )
        : null}

      {picker ? (
        <FocusPicker
          key={picker.src}
          src={picker.src}
          initial={picker.prepared ? null : imageFocus}
          busy={busy}
          onCancel={() => {
            if (!busy) closePicker(true);
          }}
          onSave={saveFocus}
        />
      ) : null}
    </>
  );
}
