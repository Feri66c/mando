"use client";

import { useActionState, useState, useTransition } from "react";
import { disconnectWhatsapp, saveWhatsappConfig, type WhatsappConfigState } from "@/app/actions/whatsapp";
import { buttonGhost, buttonPrimary, inputClass } from "@/components/operacion/ui";

const INITIAL: WhatsappConfigState = { ok: false, error: null };

function Note({ state }: { state: WhatsappConfigState }) {
  if (state.error)
    return (
      <p role="alert" className="border border-critical/40 bg-critical/10 px-3 py-2 text-sm">
        {state.error}
      </p>
    );
  if (state.ok && state.message)
    return (
      <p role="status" className="text-sm text-ok">
        {state.message}
      </p>
    );
  return null;
}

/** Pegar el identificador del número y la clave de Meta. La clave es un campo de contraseña y nunca se rellena. */
export function WhatsappConfigForm({ connected, templateCodigo, templateInvitacion }: { connected: boolean; templateCodigo: string; templateInvitacion: string }) {
  const [state, action, pending] = useActionState(saveWhatsappConfig, INITIAL);
  return (
    <form action={action} className="space-y-4" autoComplete="off">
      <div className="space-y-1.5">
        <label htmlFor="phone_id" className="block text-sm font-medium">
          Identificador del número de teléfono (Phone number ID)
        </label>
        <input id="phone_id" name="phone_id" inputMode="numeric" required className={`${inputClass} font-mono`} />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="token" className="block text-sm font-medium">
          Clave de acceso (token permanente)
        </label>
        <input id="token" name="token" type="password" autoComplete="new-password" className={`${inputClass} font-mono`} />
        <p className="text-xs text-ink-muted">
          {connected ? "Déjala vacía para conservar la clave que ya está guardada." : "Se guarda en la base de MANDO y no se vuelve a mostrar."}
        </p>
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-ink-muted">Nombres de las plantillas aprobadas en Meta</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1.5">
            <span className="block font-medium">Código de ingreso</span>
            <input name="template_codigo" defaultValue={templateCodigo} className={`${inputClass} font-mono`} />
          </label>
          <label className="block space-y-1.5">
            <span className="block font-medium">Invitación</span>
            <input name="template_invitacion" defaultValue={templateInvitacion} className={`${inputClass} font-mono`} />
          </label>
        </div>
      </details>
      <Note state={state} />
      <button type="submit" disabled={pending} className={buttonPrimary}>
        {pending ? "Guardando…" : connected ? "Guardar cambios" : "Conectar WhatsApp"}
      </button>
    </form>
  );
}

export function WhatsappDisconnect() {
  const [state, setState] = useState<WhatsappConfigState>(INITIAL);
  const [sure, setSure] = useState(false);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2">
      {sure ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">¿Desconectar WhatsApp? Los códigos llegarán solo por correo.</span>
          <button type="button" disabled={pending} className={buttonGhost} onClick={() => start(async () => setState(await disconnectWhatsapp()))}>
            Sí, desconectar
          </button>
          <button type="button" className={buttonGhost} onClick={() => setSure(false)}>
            No
          </button>
        </div>
      ) : (
        <button type="button" className={buttonGhost} onClick={() => setSure(true)}>
          Desconectar WhatsApp
        </button>
      )}
      <Note state={state} />
    </div>
  );
}
