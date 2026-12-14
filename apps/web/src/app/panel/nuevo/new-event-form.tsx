"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createEvent, type PanelState } from "@/app/actions/panel";
import { PieceChain, TierMeter } from "@/components/panel/kit";
import { buttonPrimary, inputClass } from "@/components/operacion/ui";
import type { EventTemplate, TierKey } from "@mando/core/event-types";
import { DEFAULT_TIMEZONE, ZONE_OPTIONS, zoneLabel, zonedDateTimeToIso } from "@mando/core/time";
import {
  CUSTOM_INFO,
  CUSTOM_KIND,
  CUSTOM_NAME_MAX,
  composeCustomTemplate,
  pickModules,
} from "@mando/core/custom-event";
import { referencesSection, type GeoPoint, type SocialNetwork } from "@mando/core/event-sheet";
import { ClientTimeField, MapPicker, ServiceCodeBox, SocialFields } from "@/components/panel/ficha";
import type { ZoneSheet } from "@mando/core/zone-sheet";
import { ReferencePicker, uploadReferences, type PendingRef } from "@/components/panel/referencias";
import { CustomBuilder, CustomSummary } from "./custom-builder";
import { briefReadyToLaunch } from "@mando/core/brief-approval";
import { nextAction, type CampaignActionInput } from "@mando/core/campaign";
import { CampaignActions } from "./campaign-actions";
import type { SavedCustomType } from "@/lib/data";

const initial: PanelState = { ok: false, error: null };

// Borrador del evento personalizado en este navegador: el brief puede ir y venir con el equipo
// durante horas, así que nombre, brief y componentes se guardan solos hasta crear el evento.
// «typeName» guarda el nombre del evento (decisión 121: un solo nombre); se llama así por los borradores viejos.
const DRAFT_KEY = "mando:borrador-personalizado";
type Draft = { typeName: string; brief: string; selected: string[]; approved?: string | null };
function readDraft(): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null") as Draft | null;
    if (!d || typeof d.brief !== "string" || !Array.isArray(d.selected)) return null;
    return d;
  } catch {
    return null;
  }
}
const label = "block text-sm font-medium";

export function NewEventForm({
  organizationId,
  templates,
  tiers,
  savedTypes = [],
}: {
  organizationId: string;
  templates: EventTemplate[];
  tiers: Record<TierKey, { nombre: string; descripcion: string }>;
  savedTypes?: SavedCustomType[];
}) {
  const [state, action, pending] = useActionState(createEvent, initial);
  const [kind, setKind] = useState(templates[0].clave);
  const [zone, setZone] = useState(DEFAULT_TIMEZONE);
  // Un solo nombre (decisión 121): el nombre del evento es también el de su armado guardado.
  const [typeName, setTypeName] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("10:00");
  // Decisión 131: un evento único o una campaña con varias fechas bajo la misma marca.
  const [mode, setMode] = useState<"unico" | "campana">("unico");
  const [actions, setActions] = useState<CampaignActionInput[]>(() => [nextAction()]);
  const campaign = mode === "campana";
  const [address, setAddress] = useState("");
  const [point, setPoint] = useState<GeoPoint | null>(null);
  const [venue, setVenue] = useState("");
  const [zoneSheet, setZoneSheet] = useState<ZoneSheet | null>(null);
  const [clientZone, setClientZone] = useState("");
  const [social, setSocial] = useState<Partial<Record<SocialNetwork, string>>>({});
  const [refs, setRefs] = useState<PendingRef[]>([]);
  const [uploading, setUploading] = useState<string | null>(null);
  const router = useRouter();
  const keyIso = date && time ? zonedDateTimeToIso(date, time, zone) : null;
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  /** Decisión 128: los componentes que otros pueden imprimir. Todo nace «Privado». */
  const [printable, setPrintable] = useState<Set<string>>(() => new Set());
  const togglePrint = (key: string) =>
    setPrintable((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const custom = kind === CUSTOM_KIND;
  const modules = useMemo(() => pickModules([...selected]), [selected]);
  const customTemplate = useMemo(
    () =>
      composeCustomTemplate(typeName.trim() || CUSTOM_INFO.nombre, [
        ...selected,
      ]),
    [typeName, selected],
  );
  const template: EventTemplate = custom
    ? customTemplate
    : (templates.find((t) => t.clave === kind) ?? templates[0]);
  const [brief, setBrief] = useState("");
  // El brief aprobado en la vista previa (decisión 130): si el brief cambia después, hay que aprobarlo de nuevo.
  const [approvedBrief, setApprovedBrief] = useState<string | null>(null);
  const briefOk = !custom || briefReadyToLaunch(brief, approvedBrief);
  const addMany = (keys: string[]) =>
    setSelected((prev) => new Set([...prev, ...keys]));
  const removeMany = (keys: string[]) =>
    setSelected((prev) => new Set([...prev].filter((k) => !keys.includes(k))));
  const [restored, setRestored] = useState(false);
  /** Al elegir Personalizado se recupera el borrador que quedó en este navegador. */
  const chooseCustom = () => {
    setKind(CUSTOM_KIND);
    if (restored) return;
    setRestored(true);
    const d = readDraft();
    if (!d || typeName || brief || selected.size > 0) return;
    setTypeName(d.typeName ?? "");
    setBrief(d.brief);
    setSelected(new Set(d.selected));
    setApprovedBrief(typeof d.approved === "string" ? d.approved : null);
  };
  useEffect(() => {
    if (!custom || !restored) return;
    try {
      if (!typeName && !brief && selected.size === 0) localStorage.removeItem(DRAFT_KEY);
      else localStorage.setItem(DRAFT_KEY, JSON.stringify({ typeName, brief, selected: [...selected], approved: approvedBrief }));
    } catch {
      /* sin almacenamiento: el borrador vive solo en pantalla */
    }
  }, [custom, restored, typeName, brief, selected, approvedBrief]);
  // Con referencias, el servidor devuelve el evento recién creado: se suben aquí y luego se entra a su panel.
  const createdId = state.ok ? state.eventId : null;
  useEffect(() => {
    if (!createdId) return;
    let cancelled = false;
    (async () => {
      setUploading(`Subiendo referencias: 0 de ${refs.length}…`);
      const r = await uploadReferences(createdId, refs, 1, (done) => !cancelled && setUploading(`Subiendo referencias: ${done} de ${refs.length}…`));
      if (cancelled) return;
      const q = new URLSearchParams({ creado: "1" });
      if (r.errors.length) q.set("refs", "incompletas");
      if (state.sheetError) q.set("ficha", "pendiente");
      router.push(state.campaignId ? `/campanas/${state.campaignId}?${q.toString()}` : `/panel/${createdId}?${q.toString()}`);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createdId]);
  const busy = pending || !!uploading;
  const load = (name: string, keys: string[]) => {
    setTypeName(name);
    setSelected(new Set(keys));
  };
  const toggle = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <form
      action={action}
      onSubmit={() => {
        // Al crear, el borrador ya cumplió: el evento lleva su propia copia.
        if (custom) {
          try {
            localStorage.removeItem(DRAFT_KEY);
          } catch {
            /* nada */
          }
        }
      }}
      className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
    >
      <input type="hidden" name="organizacion" value={organizationId} />
      {custom && briefOk && <input type="hidden" name="brief_aprobado" value="1" />}
      {refs.length > 0 && (
        <>
          <input type="hidden" name="con_referencias" value="1" />
          <input
            type="hidden"
            name="referencias_texto"
            value={referencesSection(refs.map((r, i) => ({ n: i + 1, kind: r.kind, name: r.file.name, note: r.note })))}
          />
        </>
      )}

      <fieldset className="min-w-0">
        <legend className="font-display text-lg font-semibold">
          ¿Qué tipo de evento es?
        </legend>
        <div className="mt-3 grid gap-2">
          {templates.map((t) => (
            <label
              key={t.clave}
              className={`tipo-opcion flex cursor-pointer items-start gap-3 p-4 transition-colors ${
                t.clave === kind
                  ? "bg-surface-200 outline outline-2 outline-gold-300"
                  : "bg-surface-100 hover:bg-surface-200"
              }`}
            >
              <input
                type="radio"
                name="tipo"
                value={t.clave}
                checked={t.clave === kind}
                onChange={() => setKind(t.clave)}
                className="mt-1 h-4 w-4 accent-[var(--gold-300)]"
              />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-display text-base font-semibold">
                    {t.nombre}
                  </span>
                  <TierMeter tier={t.tamano} label={tiers[t.tamano].nombre} />
                </span>
                <span className="mt-1 block text-sm text-ink-muted">
                  {t.descripcion}
                </span>
              </span>
            </label>
          ))}
          <label
            className="personalizado-opcion"
            data-on={custom ? "" : undefined}
          >
            <input
              type="radio"
              name="tipo"
              value={CUSTOM_KIND}
              checked={custom}
              onChange={chooseCustom}
              className="mt-1 h-4 w-4 accent-[var(--gold-300)]"
            />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-display text-xl font-bold">
                  {CUSTOM_INFO.nombre}
                </span>
                <span className="personalizado-sello">Arma el tuyo</span>
              </span>
              <span className="mt-1 block text-sm text-ink-muted">
                {CUSTOM_INFO.descripcion}
              </span>
              {custom && (
                <span className="mt-2 block">
                  <TierMeter
                    tier={customTemplate.tamano}
                    label={tiers[customTemplate.tamano].nombre}
                  />
                </span>
              )}
            </span>
          </label>
        </div>
        {custom && (
          <CustomBuilder
            typeName={typeName}
            onTypeName={setTypeName}
            selected={selected}
            onToggle={toggle}
            onAdd={addMany}
            onRemove={removeMany}
            onLoad={load}
            brief={brief}
            onBrief={setBrief}
            savedTypes={savedTypes}
            printable={printable}
            onPrint={togglePrint}
            approved={!!brief.trim() && briefReadyToLaunch(brief, approvedBrief)}
            onApprove={setApprovedBrief}
          />
        )}
      </fieldset>

      <div className="min-w-0 space-y-5">
        {custom && (
          <CustomSummary modules={modules} template={customTemplate} />
        )}
        <section aria-live="polite" className="caja-suave bg-surface-100 p-4">
          <p className="font-mono text-xs uppercase tracking-[0.16em] text-ink-muted">
            {template.nombre} · {template.piezas.length} piezas
          </p>
          <div className="mt-3">
            <PieceChain pieces={template.piezas} />
          </div>
          <p className="mt-3 text-xs text-ink-muted">
            ◆ Pieza clave: si se atrasa, mueve la hora que el cliente espera.
          </p>
        </section>

        <fieldset className="space-y-2">
          <legend className={label}>¿Una fecha o varias?</legend>
          <input type="hidden" name="modo" value={mode} />
          <div className="modo-evento" role="radiogroup">
            {(
              [
                ["unico", "Evento único", "Un día y una hora clave. Varias acciones el mismo día van en su minuto a minuto."],
                ["campana", "Campaña con varias acciones", "Acciones con su rango de fechas y día central, en una o varias ciudades, bajo una misma marca."],
              ] as const
            ).map(([key, title, hint]) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={mode === key}
                data-on={mode === key ? "" : undefined}
                disabled={busy}
                onClick={() => setMode(key)}
                className="modo-opcion"
              >
                <span className="block font-display text-base font-semibold">{title}</span>
                <span className="mt-0.5 block text-sm text-ink-muted">{hint}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <div className="space-y-1.5">
          <label htmlFor="nombre" className={label}>
            {campaign ? "Nombre de la campaña" : "Nombre del evento"}
          </label>
          <input
            id="nombre"
            name="nombre"
            required
            maxLength={custom ? CUSTOM_NAME_MAX : 120}
            value={typeName}
            onChange={(e) => setTypeName(e.target.value)}
            placeholder="Récord Guinness de marinera · Evento de la sonrisa"
            className={`${inputClass} text-lg`}
          />
          <p className="text-xs text-ink-muted">
            {campaign
              ? "El nombre global (la marca o campaña del año). Cada acción y cada punto llevan su propio nombre y comparten tipo, brief y cliente."
              : `Un solo nombre: así lo verá todo el equipo${custom ? " y así quedará en «Tus eventos guardados»" : ""}.`}
          </p>
        </div>
        <ServiceCodeBox />
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="cliente" className={label}>
              Cliente
            </label>
            <input
              id="cliente"
              name="cliente"
              maxLength={120}
              className={inputClass}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="lugar" className={label}>
              {campaign ? "Lugar (si un punto no lo dice)" : "Lugar"}
            </label>
            <input
              id="lugar"
              name="lugar"
              maxLength={120}
              onChange={(e) => setVenue(e.target.value)}
              placeholder="Parque de la Exposición"
              className={inputClass}
            />
          </div>
        </div>
        <MapPicker
          address={address}
          onAddress={setAddress}
          point={point}
          onPoint={setPoint}
          named
          disabled={busy}
          near={venue}
          when={!campaign && date ? `${date} ${time}` : undefined}
          zone={zoneSheet}
          onZone={setZoneSheet}
        />
        <fieldset>
          <legend className={label}>
            {campaign ? "Acciones de la campaña" : `Hora clave: ${template.hora_clave.toLowerCase()}`}
          </legend>
          {campaign ? (
            <div className="mt-1.5">
              <CampaignActions actions={actions} onChange={setActions} disabled={busy} keyLabel={template.hora_clave.toLowerCase()} />
            </div>
          ) : (
          <div className="mt-1.5 grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="fecha" className="sr-only">
                Fecha
              </label>
              <input
                id="fecha"
                name="fecha"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="hora" className="sr-only">
                Hora
              </label>
              <input
                id="hora"
                name="hora"
                type="time"
                required
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>
          )}
          <div className="mt-4 space-y-1.5">
            <label htmlFor="zona" className={label}>
              Hora del evento
            </label>
            <select
              id="zona"
              name="zona"
              value={zone}
              onChange={(e) => setZone(e.target.value)}
              className={inputClass}
            >
              {ZONE_OPTIONS.map((z) => (
                <option key={z.zona} value={z.zona}>
                  Hora de {z.nombre}
                </option>
              ))}
            </select>
          </div>
          <p className="mt-1.5 text-xs text-ink-muted">
            La fecha y la hora de arriba están en hora de {zoneLabel(zone)}.
            Todo el equipo verá el reloj del evento en esa hora. Las demás
            piezas se acomodan solas antes y después.
          </p>
        </fieldset>
        <ClientTimeField value={clientZone} onChange={setClientZone} keyIso={keyIso} eventZone={zone} named disabled={busy} />
        <SocialFields values={social} onChange={(k, v) => setSocial((prev) => ({ ...prev, [k]: v }))} named disabled={busy} />
        {!custom && (
          <div className="space-y-1.5">
            <label htmlFor="brief" className={label}>
              Brief{" "}
              <span className="font-normal text-ink-muted">(opcional)</span>
            </label>
            <textarea
              id="brief"
              name="brief"
              rows={3}
              maxLength={4000}
              placeholder="Qué se quiere lograr, con qué producto y para quién."
              className={`${inputClass} py-2`}
            />
          </div>
        )}

        <section aria-label="Referencias para el brief" className="space-y-1.5">
          <p className={label}>Referencias para el brief</p>
          <ReferencePicker refs={refs} onChange={setRefs} disabled={busy} />
        </section>

        {state.error && (
          <p
            role="alert"
            className="border border-critical/40 bg-critical/10 px-3 py-2 text-sm"
          >
            {state.error}
          </p>
        )}
        {uploading && (
          <p role="status" className="text-sm text-ink-muted">
            Evento creado. {uploading}
          </p>
        )}
        {!briefOk && (
          <p role="status" className="brief-estado">
            Aprueba el brief antes de crear el evento: toca «Leer el brief con la IA de MANDO y revisar», corrige lo que haga falta y
            toca «Aprobar el brief».
          </p>
        )}
        <button
          type="submit"
          disabled={busy || !briefOk}
          className={`${buttonPrimary} boton-vivo w-full`}
        >
          {pending ? "Creando…" : uploading ? "Subiendo referencias…" : "Crear evento y armar el equipo"}
        </button>
      </div>
    </form>
  );
}
