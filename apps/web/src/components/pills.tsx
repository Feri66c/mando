import { EVENT_PHASE_LABEL, ITEM_STATUS_LABEL, ROLE_LABEL, type EventPhase, type EventRole, type ItemStatus } from "@mando/core/labels";

// Regla 8: todo estado lleva su palabra; el color solo acompaña.

/** Cuadro de señal del rol: grande y con filo de luz, para saber de un vistazo con qué mando entras. */
export function RolePill({ role }: { role: EventRole }) {
  const tone = role === "backend" ? "var(--gold-300)" : role === "producer" ? "var(--ice-300)" : "var(--ink-muted)";
  return (
    <span className="senal senal-rol" style={{ "--tono": tone } as React.CSSProperties}>
      {ROLE_LABEL[role]}
    </span>
  );
}

// Fase del evento (decisión 101). En vivo rojo, listo verde, en planificación ámbar, cerrado gris.
const EVENT_PHASE_TONE: Record<EventPhase, string> = {
  planificacion: "var(--gold-500)",
  listo: "var(--ok)",
  en_vivo: "var(--critical)",
  cerrado: "var(--ink-muted)",
  bloqueado: "var(--critical)",
  papelera: "var(--ink-muted)",
};

/** Cuadro de señal de la fase: un pulsador que late mientras el evento siga abierto. */
export function EventStatusText({ phase }: { phase: EventPhase }) {
  const still = phase === "cerrado" || phase === "papelera";
  return (
    <span className="senal" data-vivo={still ? undefined : ""} style={{ "--tono": EVENT_PHASE_TONE[phase] } as React.CSSProperties}>
      <span aria-hidden className="senal-punto" />
      {EVENT_PHASE_LABEL[phase]}
    </span>
  );
}

const ITEM_STATUS_DOT: Record<ItemStatus, string> = {
  pending: "bg-ice-300",
  in_progress: "bg-navy-600",
  done: "bg-ok",
  at_risk: "bg-critical",
  moved: "bg-ice-500",
  cancelled: "bg-ink-muted",
};

export function ItemStatusText({ status }: { status: ItemStatus }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted">
      <span aria-hidden className={`size-2 rounded-full ${ITEM_STATUS_DOT[status]}`} />
      {ITEM_STATUS_LABEL[status]}
    </span>
  );
}
