"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { countdown } from "@mando/core/client-view";
import { getBrowserClient } from "@/lib/supabase/browser";

/** La cuenta regresiva grande de la portada: se mueve cada minuto. */
export function Cuenta({ startsAt, status }: { startsAt: string | null; status: string }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const first = setTimeout(() => setNow(new Date()), 0); // después de hidratar: la hora del teléfono
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);
  if (status === "closed") return <p className="font-mono text-2xl font-semibold">Evento cumplido</p>;
  if (status === "live") return <p className="font-mono text-2xl font-semibold text-ok">En vivo ahora</p>;
  const c = now ? countdown(startsAt, now) : null;
  if (!c) return null;
  if (c.label === "Empezó") return <p className="font-mono text-2xl font-semibold">Ya empezó</p>;
  return (
    <p aria-label={c.label} className="font-mono">
      {c.days >= 1 ? (
        <>
          <span className="text-5xl font-semibold tabular-nums">{c.days}</span>
          <span className="ml-2 text-lg text-ink-muted">{c.days === 1 ? "día" : "días"}</span>
          <span className="ml-3 text-3xl font-medium tabular-nums">{c.hours}</span>
          <span className="ml-1 text-lg text-ink-muted">h</span>
        </>
      ) : (
        <>
          <span className="text-5xl font-semibold tabular-nums">{c.hours}</span>
          <span className="ml-1 text-lg text-ink-muted">h</span>
          <span className="ml-3 text-5xl font-semibold tabular-nums">{String(c.minutes).padStart(2, "0")}</span>
          <span className="ml-1 text-lg text-ink-muted">min</span>
        </>
      )}
    </p>
  );
}

/**
 * Se actualiza solo: escucha los avisos, los pedidos y las aprobaciones del cliente en tiempo real y, por si el
 * productor general marca algo nuevo «Para el cliente», vuelve a leer cada minuto mientras la pantalla está abierta.
 */
export function VitrinaViva({ eventId }: { eventId: string }) {
  const router = useRouter();
  useEffect(() => {
    const supabase = getBrowserClient();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => router.refresh(), 300);
    };
    const poll = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 60_000);
    const onVisible = () => document.visibilityState === "visible" && router.refresh();
    document.addEventListener("visibilitychange", onVisible);
    let channel: ReturnType<NonNullable<typeof supabase>["channel"]> | null = null;
    if (supabase) {
      let ch = supabase.channel(`vitrina-${eventId}`);
      for (const table of ["client_notices", "client_requests", "event_approvals", "route_items"]) {
        ch = ch.on("postgres_changes", { event: "*", schema: "public", table, filter: `event_id=eq.${eventId}` }, refresh);
      }
      channel = ch;
      void supabase.auth.getSession().then(async ({ data }) => {
        await supabase.realtime.setAuth(data.session?.access_token ?? null);
        ch.subscribe();
      });
    }
    return () => {
      clearInterval(poll);
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      if (supabase && channel) supabase.removeChannel(channel);
    };
  }, [eventId, router]);
  return null;
}
