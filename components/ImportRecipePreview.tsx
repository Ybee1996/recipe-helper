"use client";

import { useEffect, useRef, useState } from "react";
import {
  EditableIngredients,
  splitPantry,
  type ListedIngredient,
} from "@/components/EditableIngredients";
import { EditableSteps } from "@/components/EditableSteps";
import {
  RecipeImage,
  type LocalPhoto,
  type RecipeImageValue,
} from "@/components/RecipeImage";
import { SourceRecipeLink } from "@/components/SourceRecipeLink";
import { preparePhoto } from "@/lib/compress-image";
import { formatCookTime } from "@/lib/format-time";
import { CENTRE_FOCUS } from "@/lib/image-focus";
import { EXTRACT_TITLE_MAX } from "@/lib/recipe-input";
import {
  ALLERGEN_LABELS,
  proteinLabel,
  type ImageFocus,
  type Recipe,
  type Step,
} from "@/lib/types";

const fieldClass =
  "w-full rounded-2xl border border-[var(--line)] bg-[var(--card)] px-4 py-3.5 text-base outline-none ring-[var(--accent)] placeholder:text-[var(--muted)] focus:ring-2";

function listedFrom(recipe: Recipe): ListedIngredient[] {
  return [
    ...recipe.ingredients.map((i) => ({ ...i, pantry: false as const })),
    ...recipe.pantry.map((i) => ({ ...i, pantry: true as const })),
  ];
}

/** Download a page's image through our origin and prepare it like a picked photo. */
async function loadSuggestedPhoto(url: string, signal: AbortSignal) {
  const res = await fetch("/api/recipes/from-url/image", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
    signal,
  });
  if (!res.ok) throw new Error("Could not fetch image");
  const blob = await res.blob();
  return preparePhoto(new File([blob], "imported", { type: blob.type }));
}

export function ImportRecipePreview({
  recipe,
  suggestedImageUrls = [],
  saving,
  error,
  onCancel,
  onSave,
  onError,
}: {
  recipe: Recipe;
  /** Photos found on the imported page, best first; the first that loads is used. */
  suggestedImageUrls?: string[];
  saving: boolean;
  error: string | null;
  onCancel: () => void;
  onSave: (payload: {
    title: string;
    items: ListedIngredient[];
    steps: Step[];
    servings: number;
    photo?: (LocalPhoto & { focus: ImageFocus | null }) | null;
  }) => void;
  onError: (message: string | null) => void;
}) {
  const baseServings = recipe.servings || 2;
  const [title, setTitle] = useState(recipe.title);
  const [servings, setServings] = useState(baseServings);
  const [items, setItems] = useState<ListedIngredient[]>(() => listedFrom(recipe));
  const [steps, setSteps] = useState<Step[]>(recipe.steps);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [originalImageUrl, setOriginalImageUrl] = useState<string | null>(null);
  const [imageFocus, setImageFocus] = useState<ImageFocus | null>(null);
  const [photo, setPhoto] = useState<LocalPhoto | null>(null);
  const [loadingSuggested, setLoadingSuggested] = useState(suggestedImageUrls.length > 0);
  /** Set once the person picks or removes a photo, so a late download never overrides them. */
  const photoTouchedRef = useRef(false);
  const suggestedKey = suggestedImageUrls.join("\n");

  useEffect(() => {
    const urls = suggestedKey ? suggestedKey.split("\n") : [];
    if (urls.length === 0) {
      setLoadingSuggested(false);
      return;
    }
    const controller = new AbortController();
    setLoadingSuggested(true);
    void (async () => {
      for (const url of urls) {
        try {
          const prepared = await loadSuggestedPhoto(url, controller.signal);
          if (controller.signal.aborted || photoTouchedRef.current) return;
          setImageUrl(URL.createObjectURL(prepared.display));
          setOriginalImageUrl(URL.createObjectURL(prepared.master));
          setImageFocus(CENTRE_FOCUS);
          setPhoto({ display: prepared.display, master: prepared.master });
          return;
        } catch {
          if (controller.signal.aborted) return;
          // Try the next candidate.
        }
      }
    })().finally(() => {
      if (!controller.signal.aborted) setLoadingSuggested(false);
    });
    return () => controller.abort();
  }, [suggestedKey]);

  useEffect(() => {
    return () => {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
      if (originalImageUrl && originalImageUrl !== imageUrl) {
        URL.revokeObjectURL(originalImageUrl);
      }
    };
  }, [imageUrl, originalImageUrl]);

  function handleImageChange(next: RecipeImageValue) {
    photoTouchedRef.current = true;
    setLoadingSuggested(false);
    setImageUrl(next.imageUrl);
    setOriginalImageUrl(next.originalImageUrl);
    setImageFocus(next.imageFocus);
  }

  return (
    <div className="px-4 pt-5 pb-8 lg:mx-auto lg:max-w-3xl lg:px-10 lg:pt-10">
      <header className="mb-4">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
          Review import
        </p>
        <h1
          className="mt-1 text-3xl font-medium tracking-tight lg:text-4xl"
          style={{ fontFamily: "var(--font-display), Georgia, serif" }}
        >
          Check before saving
        </h1>
        <p className="mt-2 text-sm text-[var(--muted)]">
          Edit anything you like, then save or cancel.
        </p>
      </header>

      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold">Title</span>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value.slice(0, EXTRACT_TITLE_MAX))}
            maxLength={EXTRACT_TITLE_MAX}
            required
            className={`${fieldClass} min-w-0 flex-1`}
          />
          {recipe.sourceUrl ? <SourceRecipeLink url={recipe.sourceUrl} /> : null}
        </div>
      </label>

      <div className="mt-3 flex flex-wrap gap-2">
        <span className="rounded-full bg-[var(--chip)] px-3 py-1 text-xs font-semibold uppercase tracking-wide">
          {proteinLabel(recipe.protein)}
        </span>
        {formatCookTime(recipe.cookTimeMin) && (
          <span className="rounded-full bg-[var(--chip)] px-3 py-1 text-xs font-semibold">
            {formatCookTime(recipe.cookTimeMin)}
          </span>
        )}
        {recipe.nutrition && (
          <span className="rounded-full bg-[var(--chip)] px-3 py-1 text-xs font-semibold">
            {recipe.nutrition.kcal} kcal · {recipe.nutrition.protein_g}g protein
          </span>
        )}
      </div>

      {recipe.allergens.length > 0 && (
        <p className="mt-3 text-sm text-[var(--muted)]">
          Contains {recipe.allergens.map((a) => ALLERGEN_LABELS[a]).join(", ")}
        </p>
      )}

      <RecipeImage
        imageUrl={imageUrl}
        originalImageUrl={originalImageUrl}
        imageFocus={imageFocus}
        editing
        disabled={saving}
        onChange={handleImageChange}
        onLocalPhoto={setPhoto}
        onError={onError}
      />
      {loadingSuggested && !imageUrl ? (
        <p className="mt-2 text-sm text-[var(--muted)]" role="status">
          Getting the photo from the page…
        </p>
      ) : null}

      <EditableIngredients
        items={items}
        servings={servings}
        baseServings={baseServings}
        editing
        onServings={setServings}
        onChange={setItems}
      />

      {recipe.tools.length > 0 && (
        <p className="mt-2 text-sm text-[var(--muted)]">
          Tools: {recipe.tools.join(", ")}
        </p>
      )}

      <EditableSteps
        steps={steps}
        editing
        onChange={setSteps}
      />

      {error && <p className="mt-4 text-sm text-[var(--accent)]">{error}</p>}

      <div className="mt-6 flex gap-3 lg:justify-end">
        <button
          type="button"
          disabled={saving}
          onClick={onCancel}
          className="flex-1 rounded-2xl border border-[var(--line)] bg-[var(--card)] px-4 py-3.5 text-base font-semibold disabled:opacity-60 lg:flex-none lg:px-8 lg:transition-colors lg:hover:border-[var(--accent)]"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={saving || !title.trim()}
          onClick={() => {
            const { ingredients, pantry } = splitPantry(items);
            onSave({
              title: title.trim(),
              items: [
                ...ingredients.map((i) => ({ ...i, pantry: false as const })),
                ...pantry.map((i) => ({ ...i, pantry: true as const })),
              ],
              steps,
              servings,
              photo: photo ? { ...photo, focus: imageFocus } : null,
            });
          }}
          className="flex-1 rounded-2xl bg-[var(--accent)] px-4 py-3.5 text-base font-semibold text-white disabled:opacity-60 lg:flex-none lg:px-8 lg:transition-colors lg:hover:bg-[var(--accent-dark)]"
        >
          {saving ? "Saving…" : "Save recipe"}
        </button>
      </div>
    </div>
  );
}
