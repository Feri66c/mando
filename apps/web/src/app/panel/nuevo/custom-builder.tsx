"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import { deleteCustomType, type PanelState } from "@/app/actions/panel";
import { organizeBrief } from "@/app/actions/ia";
import { BriefApprove, type OrganizedBrief } from "./brief-approve";
import { VoiceBrief } from "./voice-brief";
import { BriefReview } from "./brief-review";
import type { SavedCustomType } from "@/lib/data";
import { playTap } from "@/components/operacion/pieza";
import { inputClass } from "@/components/operacion/ui";
import { PrintSwitch } from "@/components/panel/imprimir";
import {
  CUSTOM_AREAS,
  CUSTOM_BLOCKS,
  areaLoad,
  customSummary,
  type CustomModule,
  type composeCustomTemplate,
} from "@mando/core/custom-event";

const AREA_NAME = Object.fromEntries(
  CUSTOM_AREAS.map((a) => [a.clave, a.nombre]),
);

/** Un componente del evento personalizado: se marca como un botón del tablero, con su sonido. */
function Componente({
  module,
  on,
  onToggle,
  printable,
  onPrint,
}: {
  module: CustomModule;
  on: boolean;
  onToggle: () => void;
  printable: boolean;
  onPrint: () => void;
}) {
  const down = useRef(false);
  return (
    <div className="componente-caja">
    <label
      className="componente"
      data-on={on ? "" : undefined}
      onPointerDown={() => {
        down.current = true;
        playTap("up");
      }}
      onPointerUp={() => {
        if (!down.current) return;
        down.current = false;
        playTap("down");
      }}
      onPointerLeave={() => {
        down.current = false;
      }}
    >
      <input
        type="checkbox"
        name="componente"
        value={module.clave}
        checked={on}
        onChange={onToggle}
        className="sr-only"
      />
      <span aria-hidden className="componente-check" />
      <span className="min-w-0 flex-1">
        <span className="block font-display text-lg font-semibold leading-snug">
          {module.nombre}
        </span>
        <span className="mt-1 block text-sm text-ink-muted">
          {module.descripcion}
        </span>
        <span className="componente-deriva">
          {module.deriva.map((a) => (
            <span key={a}>{AREA_NAME[a] ?? a}</span>
          ))}
        </span>
      </span>
    </label>
      <PrintSwitch
        name={module.nombre}
        on={on && printable}
        onToggle={onPrint}
        disabled={!on}
        hint={on ? undefined : "Marca el componente para decidir si se imprime"}
      />
      {on && printable && <input type="hidden" name="imprimible" value={module.clave} />}
    </div>
  );
}

const idle: PanelState = { ok: false, error: null };

/** Tus eventos guardados: un toque los carga (nombre y componentes); borrar pide un segundo toque. */
function SavedTypes({
  types,
  onPick,
}: {
  types: SavedCustomType[];
  onPick: (t: SavedCustomType) => void;
}) {
  const [state, deleteAction, deleting] = useActionState(
    deleteCustomType,
    idle,
  );
  const [armed, setArmed] = useState<string | null>(null);
  if (types.length === 0) return null;
  return (
    <section aria-label="Tus eventos guardados">
      <p className="bloque-titulo">Tus eventos guardados</p>
      {/* qué evento guardado se borra: el botón de confirmar manda el formulario con este valor */}
      <input type="hidden" name="tipo_guardado" value={armed ?? ""} />
      <ul className="mt-2 grid gap-2">
        {types.map((t) => (
          <li key={t.id} className="guardado">
            <button
              type="button"
              className="guardado-usar"
              onClick={() => {
                playTap("up");
                setArmed(null);
                onPick(t);
              }}
            >
              <span className="block font-display text-lg font-semibold leading-snug">
                {t.name}
              </span>
              <span className="mt-0.5 block text-sm text-ink-muted">
                {t.modules.length} componentes · tócalo para cargarlo
              </span>
            </button>
            {armed === t.id ? (
              <button
                key="confirmar"
                type="submit"
                formAction={deleteAction}
                formNoValidate
                disabled={deleting}
                className="guardado-borrar"
                data-armado=""
              >
                {deleting ? "Borrando…" : "¿Borrar?"}
              </button>
            ) : (
              <button
                key="armar"
                type="button"
                className="guardado-borrar"
                onClick={() => setArmed(t.id)}
              >
                Borrar
              </button>
            )}
          </li>
        ))}
      </ul>
      {state.error && (
        <p role="alert" className="mt-2 text-sm text-[#ff6f86]">
          {state.error}
        </p>
      )}
    </section>
  );
}

/**
 * El brief se escribe aquí. «Leer el brief con IA» lo ordena en una vista previa editable (decisión 130):
 * el productor la corrige y la aprueba, y recién con el brief aprobado se crea el evento.
 */
function BriefReader({
  brief,
  onBrief,
  onSuggest,
  typeName,
  onTypeName,
  selected,
  onToggle,
  approved,
  onApprove,
}: {
  brief: string;
  onBrief: (v: string) => void;
  onSuggest: (keys: string[]) => void;
  typeName: string;
  onTypeName: (v: string) => void;
  selected: ReadonlySet<string>;
  onToggle: (key: string) => void;
  approved: boolean;
  onApprove: (brief: string) => void;
}) {
  const [preview, setPreview] = useState<OrganizedBrief | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reading, startReading] = useTransition();
  const read = (text: string) => {
    setError(null);
    startReading(async () => {
      const r = await organizeBrief(text);
      if (!r.ok) {
        setPreview(null);
        setError(r.error);
        return;
      }
      setPreview(r);
      onSuggest(r.hits.map((h) => h.clave));
    });
  };
  return (
    <div className="space-y-2">
      <VoiceBrief
        onResult={(r) => {
          setError(null);
          onBrief(r.brief);
          if (r.name && !typeName.trim()) onTypeName(r.name);
          onSuggest(r.hits.map((h) => h.clave));
          // Lo dictado o adjuntado también pasa por la vista previa para aprobarlo.
          read(r.brief);
        }}
      />
      <label htmlFor="brief" className="block text-base font-semibold">
        Brief <span className="font-normal text-ink-muted">(opcional, por voz o escrito)</span>
      </label>
      <textarea
        id="brief"
        name="brief"
        rows={5}
        maxLength={10000}
        value={brief}
        onChange={(e) => onBrief(e.target.value)}
        placeholder="Qué se quiere lograr, dónde, con quién y qué llega de fuera."
        className={`${inputClass} py-2 text-base`}
      />
      {brief.trim() && !preview && (
        <p className="brief-estado" data-ok={approved ? "" : undefined} role="status">
          {approved ? "✓ Brief aprobado. Ya puedes crear el evento." : "Falta aprobar el brief: léelo con la IA de MANDO, revísalo y apruébalo."}
        </p>
      )}
      <button
        type="button"
        className="leer-brief"
        disabled={brief.trim().length === 0 || reading}
        onClick={() => {
          playTap("up");
          read(brief);
        }}
      >
        {reading ? "La IA de MANDO está ordenando el brief…" : approved ? "Volver a revisar el brief" : "Leer el brief con la IA de MANDO y revisar"}
      </button>
      {error && (
        <p role="alert" className="text-sm text-[#ff6f86]">
          {error}
        </p>
      )}
      {preview && !reading && (
        <BriefApprove
          key={JSON.stringify(preview.sections)}
          result={preview}
          typeName={typeName}
          onTypeName={onTypeName}
          selected={selected}
          onToggle={onToggle}
          onApprove={(text) => {
            onBrief(text);
            onApprove(text);
            setPreview(null);
          }}
          onDiscard={() => setPreview(null)}
        />
      )}
    </div>
  );
}

/** Armado del evento personalizado: eventos guardados, brief y componentes por bloque. El nombre es el del evento. */
export function CustomBuilder({
  typeName,
  onTypeName,
  selected,
  onToggle,
  onAdd,
  onRemove,
  onLoad,
  brief,
  onBrief,
  savedTypes,
  printable,
  onPrint,
  approved,
  onApprove,
}: {
  approved: boolean;
  onApprove: (brief: string) => void;
  printable: ReadonlySet<string>;
  onPrint: (key: string) => void;
  typeName: string;
  onTypeName: (v: string) => void;
  selected: ReadonlySet<string>;
  onToggle: (key: string) => void;
  onAdd: (keys: string[]) => void;
  onRemove: (keys: string[]) => void;
  onLoad: (name: string, keys: string[]) => void;
  brief: string;
  onBrief: (v: string) => void;
  savedTypes: SavedCustomType[];
}) {
  return (
    <div className="mt-5 space-y-6">
      <SavedTypes
        types={savedTypes}
        onPick={(t) => onLoad(t.name, t.modules)}
      />
      <label className="guardar-tipo">
        <input
          type="checkbox"
          name="guardar_tipo"
          value="1"
          defaultChecked
          className="h-5 w-5 accent-[var(--gold-300)]"
        />
        <span>
          Guardar este evento para reusarlo
          <span className="block text-sm font-normal text-ink-muted">
            Queda en «Tus eventos guardados» con su nombre y sus componentes.
          </span>
        </span>
      </label>
      <BriefReader
        brief={brief}
        onBrief={onBrief}
        onSuggest={onAdd}
        typeName={typeName}
        onTypeName={onTypeName}
        selected={selected}
        onToggle={onToggle}
        approved={approved}
        onApprove={onApprove}
      />
      <BriefReview typeName={typeName} brief={brief} selected={selected} onBrief={onBrief} onAdd={onAdd} onRemove={onRemove} />
      <p className="imprimir-nota">
        <strong>Imprimir</strong>, a la derecha de cada componente: tú decides antes de dar el mando quién se lleva qué. «Privado» (así
        nace): solo tú lo imprimes o exportas. «Imprime»: quien lo vea en su pantalla tiene el botón de imprimir.
      </p>
      {CUSTOM_BLOCKS.map((block) => {
        const count = block.modulos.filter((m) => selected.has(m.clave)).length;
        return (
          <fieldset key={block.clave} className="min-w-0">
            <legend className="bloque-titulo">
              {block.nombre}
              {count > 0 && <span className="bloque-cuenta">{count}</span>}
            </legend>
            <div className="mt-2 grid gap-2">
              {block.modulos.map((m) => (
                <Componente
                  key={m.clave}
                  module={m}
                  on={selected.has(m.clave)}
                  onToggle={() => onToggle(m.clave)}
                  printable={printable.has(m.clave)}
                  onPrint={() => onPrint(m.clave)}
                />
              ))}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}

/** Lo que el armado deriva a cada área, en LEDs que se encienden al marcar. */
export function CustomSummary({
  modules,
  template,
}: {
  modules: CustomModule[];
  template: ReturnType<typeof composeCustomTemplate>;
}) {
  const load = areaLoad(modules);
  const s = customSummary(template);
  const max = 10;
  const numbers: [number, string][] = [
    [s.documentos, "documentos al Legal"],
    [s.noNegociables, "no negociables (red flags)"],
    [s.cargos, "cargos para invitar"],
    [s.tecnica, "ítems técnicos"],
    [s.aprobaciones, "aprobaciones del cliente"],
    [s.partidas, "partidas de presupuesto"],
  ];
  return (
    <section aria-live="polite" className="deriva">
      <p className="deriva-titulo">Así se deriva</p>
      <ul className="mt-3 space-y-2.5">
        {load.map(({ area, count }) => (
          <li
            key={area.clave}
            className="deriva-fila"
            data-on={count > 0 ? "" : undefined}
          >
            <span className="deriva-area">{area.nombre}</span>
            <span className="deriva-leds" aria-hidden>
              {Array.from({ length: max }, (_, i) => (
                <span key={i} data-on={i < count ? "" : undefined} />
              ))}
            </span>
            <span className="deriva-num">{count}</span>
          </li>
        ))}
      </ul>
      <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2">
        {numbers.map(([n, label]) => (
          <div key={label} className="deriva-dato">
            <dt className="sr-only">{label}</dt>
            <dd>
              <span className="deriva-dato-num">{n}</span> {label}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
