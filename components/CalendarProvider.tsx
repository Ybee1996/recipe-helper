"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { readLocal, writeLocal } from "@/lib/local-db";
import { OpQueue } from "@/lib/op-queue";
import { syncStatus } from "@/lib/sync-status";
import {
  CALENDAR_QUEUE_KEY,
  applyCalendarOpLocally,
  calendarEntriesEqual,
  fetchCalendar,
  newCalendarEntry,
  parseCalendar,
  postCalendarOp,
  soonestUpcomingDate,
  todayDate,
  type CalendarEntry,
  type CalendarOp,
  type CalendarRecipeOption,
} from "@/lib/calendar";
import type { ImageFocus } from "@/lib/types";

interface CalendarContextValue {
  entries: CalendarEntry[];
  recipes: CalendarRecipeOption[];
  calendarOpen: boolean;
  openCalendar: () => void;
  closeCalendar: () => void;
  toggleCalendar: () => void;
  addToCalendar: (input: {
    recipeId: string;
    cookDate: string;
    title: string;
    imageUrl?: string | null;
    imageFocus?: ImageFocus | null;
    serves?: number;
    leftovers?: boolean;
  }) => void;
  removeEntry: (id: string) => void;
  removeUpcomingByRecipe: (recipeId: string) => void;
  isUpcoming: (recipeId: string) => boolean;
  soonestDate: (recipeId: string) => string | null;
  datesForRecipe: (recipeId: string) => string[];
}

const CalendarContext = createContext<CalendarContextValue | null>(null);

export function CalendarProvider({ children }: { children: React.ReactNode }) {
  const [entries, setEntries] = useState<CalendarEntry[]>([]);
  const [recipes, setRecipes] = useState<CalendarRecipeOption[]>([]);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const entriesRef = useRef(entries);

  /** False until the saved copy or the server has been read. */
  const loadedRef = useRef(false);

  const persist = useCallback((next: CalendarEntry[]) => {
    if (calendarEntriesEqual(entriesRef.current, next)) return;
    entriesRef.current = next;
    setEntries(next);
  }, []);

  const [queue] = useState(
    () =>
      new OpQueue<CalendarOp, Awaited<ReturnType<typeof postCalendarOp>>>({
        storageKey: CALENDAR_QUEUE_KEY,
        onSize: (size) => syncStatus.setQueueSize(CALENDAR_QUEUE_KEY, size),
        onRefused: () =>
          syncStatus.update({ refused: syncStatus.getState().refused + 1 }),
        send: postCalendarOp,
        onDrained: (next) => {
          loadedRef.current = true;
          persist(next.entries);
          setRecipes(next.recipes);
        },
      }),
  );

  const sendOp = useCallback((op: CalendarOp) => queue.enqueue(op), [queue]);

  const pull = useCallback(async () => {
    await queue.flush();
    const { version } = queue;
    try {
      const remote = await fetchCalendar();
      // Changed here meanwhile: this answer may predate that change.
      if (queue.version !== version) return;
      loadedRef.current = true;
      persist(queue.pending().reduce(applyCalendarOpLocally, remote.entries));
      setRecipes(remote.recipes);
    } catch {
      // Keep the saved calendar when offline.
    }
  }, [persist, queue]);

  useEffect(() => {
    let cancelled = false;
    void readLocal("calendar").then((saved) => {
      if (cancelled || loadedRef.current) return;
      loadedRef.current = true;
      if (!saved) return;
      const { entries: savedEntries, recipes: savedRecipes } = parseCalendar(saved);
      persist(queue.pending().reduce(applyCalendarOpLocally, savedEntries));
      setRecipes(savedRecipes);
    });
    void pull();
    return () => {
      cancelled = true;
    };
  }, [persist, pull, queue]);

  useEffect(() => {
    // The first render is empty; don't save that over a good copy.
    if (loadedRef.current) void writeLocal("calendar", { entries, recipes });
  }, [entries, recipes]);

  useEffect(() => {
    function onVisibility() {
      if (document.visibilityState === "visible") void pull();
    }
    window.addEventListener("focus", pull);
    window.addEventListener("online", pull);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", pull);
      window.removeEventListener("online", pull);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [pull]);

  useEffect(() => {
    if (!calendarOpen) return;
    void pull();
  }, [calendarOpen, pull]);

  const addToCalendar = useCallback(
    (input: {
      recipeId: string;
      cookDate: string;
      title: string;
      imageUrl?: string | null;
      imageFocus?: ImageFocus | null;
      serves?: number;
      leftovers?: boolean;
    }) => {
      const exists = entriesRef.current.some(
        (entry) =>
          entry.recipeId === input.recipeId && entry.cookDate === input.cookDate,
      );
      if (exists) return;
      const entry = newCalendarEntry(input);
      persist([...entriesRef.current, entry]);
      sendOp({ op: "add", entry });
    },
    [persist, sendOp],
  );

  const removeEntry = useCallback(
    (id: string) => {
      persist(entriesRef.current.filter((entry) => entry.id !== id));
      sendOp({ op: "remove", ids: [id] });
    },
    [persist, sendOp],
  );

  const removeUpcomingByRecipe = useCallback(
    (recipeId: string) => {
      const today = todayDate();
      persist(
        entriesRef.current.filter(
          (entry) =>
            !(entry.recipeId === recipeId && entry.cookDate >= today),
        ),
      );
      sendOp({ op: "removeUpcomingByRecipe", recipeId, today });
    },
    [persist, sendOp],
  );

  const today = todayDate();

  const isUpcoming = useCallback(
    (recipeId: string) =>
      soonestUpcomingDate(entries, recipeId, today) != null,
    [entries, today],
  );

  const soonestDate = useCallback(
    (recipeId: string) => soonestUpcomingDate(entries, recipeId, today),
    [entries, today],
  );

  const datesForRecipe = useCallback(
    (recipeId: string) =>
      entries
        .filter((entry) => entry.recipeId === recipeId)
        .map((entry) => entry.cookDate)
        .sort(),
    [entries],
  );

  const openCalendar = useCallback(() => setCalendarOpen(true), []);
  const closeCalendar = useCallback(() => setCalendarOpen(false), []);
  const toggleCalendar = useCallback(
    () => setCalendarOpen((open) => !open),
    [],
  );

  const value = useMemo(
    () => ({
      entries,
      recipes,
      calendarOpen,
      openCalendar,
      closeCalendar,
      toggleCalendar,
      addToCalendar,
      removeEntry,
      removeUpcomingByRecipe,
      isUpcoming,
      soonestDate,
      datesForRecipe,
    }),
    [
      entries,
      recipes,
      calendarOpen,
      openCalendar,
      closeCalendar,
      toggleCalendar,
      addToCalendar,
      removeEntry,
      removeUpcomingByRecipe,
      isUpcoming,
      soonestDate,
      datesForRecipe,
    ],
  );

  return (
    <CalendarContext.Provider value={value}>{children}</CalendarContext.Provider>
  );
}

export function useCalendar() {
  const ctx = useContext(CalendarContext);
  if (!ctx) {
    throw new Error("useCalendar must be used within CalendarProvider");
  }
  return ctx;
}
