import type { DelegationMark } from "@/lib/data";
import { formatDay, formatTime, zonedDate } from "@mando/core/time";

/** «Delegado a Rosa, vence 18:00» (decisión 119). Con archivo enviado: «Rosa ya lo subió: por aprobar». */
export function DelegadoMarca({ mark, timeZone, className = "" }: { mark: DelegationMark | undefined; timeZone: string; className?: string }) {
  if (!mark) return null;
  const today = zonedDate(new Date().toISOString(), timeZone) === zonedDate(mark.expiresAt, timeZone);
  const until = `${today ? "" : `${formatDay(mark.expiresAt, timeZone)} `}${formatTime(mark.expiresAt, timeZone)}`;
  const text =
    mark.status === "submitted"
      ? `${mark.helper} ya lo subió: por aprobar`
      : mark.status === "rejected"
        ? `Delegado a ${mark.helper}: le pediste corregir, vence ${until}`
        : `Delegado a ${mark.helper}, vence ${until}`;
  return (
    <span className={`mt-1 inline-flex items-center gap-1.5 bg-surface-200 px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-ice-300 ${className}`}>
      <span aria-hidden>↗</span>
      {text}
    </span>
  );
}
