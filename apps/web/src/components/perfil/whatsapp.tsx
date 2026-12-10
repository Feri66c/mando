"use client";

// «Mi perfil» → WhatsApp (decisión 158): la persona activa su número una vez y desde ahí puede entrar con él.

import { useActionState } from "react";
import { whatsappAction, type WhatsappState } from "@/app/actions/perfil";
import { buttonPrimary, buttonSecondary, inputClass } from "@/components/operacion/ui";
import { prettyPhone } from "@mando/core/whatsapp";

export function WhatsappActivate({ current, suggested }: { current: string | null; suggested: string | null }) {
  const [state, action, pending] = useActionState<WhatsappState, FormData>(whatsappAction, {
    step: "phone",
    phone: "",
    error: null,
  });
  const active = state.step === "done" ? state.phone : current;

  return (
    <div className="space-y-3">
      {active && (
        <p className="border-l-2 border-ok bg-surface-000 px-4 py-3 text-base">
          Activado: <span className="font-mono font-semibold">{prettyPhone(active)}</span>. En «Ingresar» toca «Recibir el código por WhatsApp».
        </p>
      )}
      {state.message && state.step !== "phone" && (
        <p role="status" className="text-sm text-ok">
          {state.message}
        </p>
      )}
      {state.step !== "done" && (
        <form action={action} className="space-y-3" noValidate>
          {state.step === "phone" ? (
            <div className="space-y-1.5">
              <label htmlFor="wa-phone" className="block text-sm font-medium">
                {active ? "Cambiar a otro número" : "Tu número de WhatsApp"}
              </label>
              <input
                id="wa-phone"
                name="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="987 654 321"
                defaultValue={state.phone ? prettyPhone(state.phone) : active ? "" : prettyPhone(suggested)}
                className={inputClass}
              />
              <p className="text-xs text-ink-muted">Si tu número no es de Perú, escríbelo con + y el código del país.</p>
            </div>
          ) : (
            <div className="space-y-1.5">
              <label htmlFor="wa-code" className="block text-sm font-medium">
                Código que te llegó por WhatsApp
              </label>
              <input
                id="wa-code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                autoFocus
                className={`${inputClass} font-mono text-2xl tracking-[0.4em]`}
              />
            </div>
          )}
          {state.error && (
            <p role="alert" className="border border-critical/40 bg-critical/10 px-3 py-2 text-sm">
              {state.error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={pending} className={buttonPrimary}>
              {pending ? "Un momento…" : state.step === "code" ? "Activar" : "Mándame el código por WhatsApp"}
            </button>
            {state.step === "code" && (
              <button type="submit" name="intent" value="otro" formNoValidate className={buttonSecondary}>
                Cambiar el número
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
