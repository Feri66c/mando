// Datos del evento abierto que comparten sus pestañas: el evento (zona horaria, rol) y su hoja de ruta.
import { createContext, useContext, type ReactNode } from "react";
import { fetchMyEvents, fetchRouteItems, type MyEvent, type RouteItem } from "@mando/core/data";
import { pendingMarks } from "@mando/core/queue";
import { useCached, type CachedState } from "./cached";
import { supabase } from "./supabase";
import { useSession } from "./session";
import { useQueue } from "./queue";

type EventCtx = { id: string; event: MyEvent | null; route: CachedState<RouteItem[]>; zone: string | null };
const Ctx = createContext<EventCtx | null>(null);

export function EventProvider({ id, children }: { id: string; children: ReactNode }) {
  const { session } = useSession();
  const userId = session?.user.id ?? "";
  const events = useCached(`mis-eventos:${userId}`, () => fetchMyEvents(supabase, userId), 120_000);
  const route = useCached(`ruta:${id}`, () => fetchRouteItems(supabase, id), 20_000);
  const event = events.data?.find((e) => e.id === id) ?? null;
  return <Ctx.Provider value={{ id, event, route, zone: event?.timezone ?? null }}>{children}</Ctx.Provider>;
}

export function useEvent(): EventCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useEvent fuera de un evento");
  return ctx;
}

/** Hoja de ruta con las marcas que aún esperan señal ya aplicadas (la marca se ve al instante). */
export function useRouteWithPending(): RouteItem[] {
  const { id, route } = useEvent();
  const queue = useQueue();
  const marks = pendingMarks(queue, id);
  return (route.data ?? []).map((item) => {
    const mine = marks.get(item.id);
    if (!mine) return item;
    let next = { ...item };
    for (const m of mine) {
      if (m.action === "start") next = { ...next, actualStart: next.actualStart ?? m.occurredAt, status: "in_progress" };
      if (m.action === "finish") next = { ...next, actualStart: next.actualStart ?? m.occurredAt, actualEnd: m.occurredAt, status: "done" };
    }
    return next;
  });
}
