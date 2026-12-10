"use server";

// Acciones del panel del productor general: crear un evento desde su tipo, invitar con cargo y tomar el mando.
// Los permisos los decide la base de datos (create_event_from_template, invite_to_event, mark_welcomed).

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isVisibility } from "@mando/core/command";
import { DEFAULT_CARGOS, getTemplate, invitationMessage, parseTemplate, validateTemplate } from "@mando/core/event-types";
import { headers } from "next/headers";
import { normalizePhone, prettyPhone } from "@mando/core/whatsapp";
import { withDocuments } from "@mando/core/requirements";
import { CUSTOM_KIND, checkCustom, composeCustomTemplate } from "@mando/core/custom-event";
import { formatDate, pickZone, zonedDateTimeToIso } from "@mando/core/time";
import { MAX_COPIES, copyMailto, copyNotice, parseCopyList } from "@mando/core/invite-copy";
import { canSendMail, mandoMailbox, sendMail } from "@/lib/mail";
import { DEFAULT_CRITICALITY } from "@mando/core/default-config";
import { checkEventSheet, saveEventSheet, type SheetInput } from "./ficha";
import { saveZoneSheet } from "./ubicacion";
import { normalizeZoneSheet, type ZoneSheet } from "@mando/core/zone-sheet";
import { SOCIAL_NETWORKS } from "@mando/core/event-sheet";
import { checkCampaignActions, type CampaignActionInput } from "@mando/core/campaign";

/** La ficha que viene en el formulario de crear evento: dirección, mapa, hora del cliente y cuentas. */
function sheetFrom(fd: FormData): SheetInput | null {
  const lat = Number(text(fd, "lat"));
  const lng = Number(text(fd, "lng"));
  const social = Object.fromEntries(SOCIAL_NETWORKS.map((n) => [n.clave, text(fd, `red_${n.clave}`)]));
  const sheet: SheetInput = {
    address: text(fd, "direccion"),
    point: text(fd, "lat") && text(fd, "lng") && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null,
    clientTimezone: text(fd, "zona_cliente"),
    social,
  };
  const empty = !sheet.address && !sheet.point && !sheet.clientTimezone && Object.values(social).every((v) => !v);
  return empty ? null : sheet;
}

/** Decisión 133: la ficha de zona que se armó antes de crear el evento. */
function zoneFrom(fd: FormData): ZoneSheet | null {
  const raw = text(fd, "zona");
  if (!raw) return null;
  try {
    return normalizeZoneSheet(JSON.parse(raw));
  } catch {
    return null;
  }
}

export type PanelState = {
  ok: boolean;
  error: string | null;
  message?: string | null;
  copyMailto?: string | null;
  /** Al crear un evento con referencias: la pantalla las sube a este evento y luego entra a su panel. */
  eventId?: string | null;
  /** Si la ficha no se pudo guardar al crear (por ejemplo, falta la pieza 35), el aviso para el panel. */
  sheetError?: string | null;
  /** Decisión 131: al crear una campaña, la pantalla entra a la campaña en vez de a un evento. */
  campaignId?: string | null;
};

const text = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function friendly(error: unknown): string {
  const message = error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error);
  if (/row-level security|permission denied/i.test(message)) return "No tienes permiso para hacer eso.";
  if (/fetch failed|network/i.test(message)) return "Sin conexión con el servidor. Revisa la señal e intenta de nuevo.";
  return message || "Algo falló. Intenta de nuevo.";
}

async function db() {
  const supabase = await createClient();
  if (!supabase) throw new Error("La app aún no está conectada a Supabase.");
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Tu sesión terminó. Vuelve a ingresar.");
  return supabase;
}

/** Crea el evento con las piezas de su tipo y lleva al productor general a armar el equipo. */
export async function createEvent(_prev: PanelState, formData: FormData): Promise<PanelState> {
  const kind = text(formData, "tipo");
  let full;
  let saveAs: { name: string; modules: string[] } | null = null;
  if (kind === CUSTOM_KIND) {
    // Evento personalizado: un solo nombre (decisión 121). El nombre del evento es también el de su armado guardado.
    const typeName = text(formData, "nombre");
    const keys = formData.getAll("componente").map(String);
    const problem = checkCustom(typeName, keys);
    if (problem) return { ok: false, error: problem };
    // Con brief, el evento se crea solo después de aprobarlo en la vista previa (decisión 130).
    if (text(formData, "brief") && formData.get("brief_aprobado") !== "1") {
      return { ok: false, error: "Aprueba el brief antes de crear el evento." };
    }
    full = composeCustomTemplate(typeName, keys, formData.getAll("imprimible").map(String));
    if (formData.get("guardar_tipo") === "1") saveAs = { name: typeName, modules: full.modulos };
  } else {
    const found = getTemplate(kind);
    if (!found) return { ok: false, error: "Elige el tipo de evento." };
    full = withDocuments(found); // la plantilla viaja con su lista de documentos del expediente
  }
  const template = full;
  const problems = validateTemplate(template);
  if (problems.length > 0) return { ok: false, error: `La plantilla de ${template.nombre} tiene un problema: ${problems[0]}` };

  const name = text(formData, "nombre");
  if (!name) return { ok: false, error: "Escribe el nombre del evento." };
  const org = text(formData, "organizacion");
  if (!UUID.test(org)) return { ok: false, error: "No encontramos tu organización. Vuelve a entrar." };
  const zone = pickZone(text(formData, "zona")); // solo las zonas de config/zonas-horarias.json
  const sheet = sheetFrom(formData);
  if (sheet) {
    const check = await checkEventSheet(sheet);
    if (!check.ok) return { ok: false, error: check.error };
  }
  // Las referencias (imágenes y audios) se suman al brief con su número, para que el brief pueda decir «según Ref. 2».
  const briefText =
    [text(formData, "brief"), text(formData, "referencias_texto").slice(0, 4000)].filter(Boolean).join("\n\n").slice(0, 10000) || null;
  if (text(formData, "modo") === "campana") {
    return createCampaignFrom(formData, { org, name, zone, template, briefText, sheet, saveAs });
  }
  const keyTime = zonedDateTimeToIso(text(formData, "fecha"), text(formData, "hora"), zone);
  if (!keyTime) return { ok: false, error: `Elige la fecha y la hora de: ${template.hora_clave.toLowerCase()}.` };

  let eventId: string;
  try {
    const supabase = await db();
    const { data, error } = await supabase.rpc("create_event_from_template", {
      p_org: org,
      p_name: name,
      p_client: text(formData, "cliente"),
      p_venue: text(formData, "lugar"),
      p_timezone: zone,
      p_key_time: keyTime,
      p_template: template,
      p_criticality: DEFAULT_CRITICALITY,
      p_brief: briefText,
    });
    if (error) throw error;
    eventId = data as string;
    if (saveAs) {
      // Guardar el tipo no detiene el evento: si falla, el evento ya existe igual.
      await supabase.rpc("save_custom_event_type", { p_org: org, p_name: saveAs.name, p_modules: saveAs.modules });
    }
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
  // La ficha tampoco detiene el evento: si no se guarda, el panel lo avisa y se completa ahí.
  const saved = sheet ? await saveEventSheet(eventId, sheet) : null;
  const zoneSheet = zoneFrom(formData);
  const zoneSaved = zoneSheet ? await saveZoneSheet(eventId, zoneSheet) : null;
  const sheetError = saved && !saved.ok ? saved.error : zoneSaved && !zoneSaved.ok ? zoneSaved.error : null;
  if (formData.get("con_referencias") === "1") return { ok: true, error: null, eventId, sheetError };
  redirect(`/panel/${eventId}?creado=1${sheetError ? "&ficha=pendiente" : ""}`);
}

/**
 * Decisión 132: una campaña con acciones (nombre, desde / hasta y día central) y puntos de activación (ciudad, locación
 * y responsable). Cada punto nace como un evento completo con el mismo tipo, brief y cliente; la base crea todo o nada.
 * Las referencias se suben al primer punto.
 */
async function createCampaignFrom(
  formData: FormData,
  c: {
    org: string;
    name: string;
    zone: string;
    template: unknown;
    briefText: string | null;
    sheet: SheetInput | null;
    saveAs: { name: string; modules: string[] } | null;
  },
): Promise<PanelState> {
  let rows: CampaignActionInput[];
  const str = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
  try {
    const raw = JSON.parse(text(formData, "acciones") || "[]") as unknown;
    rows = (Array.isArray(raw) ? raw : []).map((r: Record<string, unknown>) => ({
      nombre: str(r?.nombre, 120),
      desde: str(r?.desde, 10),
      hasta: str(r?.hasta, 10),
      central: str(r?.central, 10),
      hora: str(r?.hora, 5),
      puntos: (Array.isArray(r?.puntos) ? (r.puntos as Record<string, unknown>[]) : []).map((p) => ({
        ciudad: str(p?.ciudad, 80),
        lugar: str(p?.lugar, 120),
        responsable: str(p?.responsable, 80),
      })),
    }));
  } catch {
    return { ok: false, error: "No pude leer las acciones de la campaña. Vuelve a armarlas." };
  }
  const problem = checkCampaignActions(rows);
  if (problem) return { ok: false, error: problem };
  const actions = [];
  for (const [i, r] of rows.entries()) {
    const central = zonedDateTimeToIso(r.central, r.hora, c.zone);
    if (!central) return { ok: false, error: `A la acción ${i + 1} le falta el día central o su hora.` };
    actions.push({ nombre: r.nombre, desde: r.desde, hasta: r.hasta, central, puntos: r.puntos });
  }

  let campaignId: string;
  let eventIds: string[];
  try {
    const supabase = await db();
    const { data, error } = await supabase.rpc("create_campaign_actions", {
      p_org: c.org,
      p_name: c.name,
      p_client: text(formData, "cliente"),
      p_venue: text(formData, "lugar"),
      p_timezone: c.zone,
      p_template: c.template,
      p_criticality: DEFAULT_CRITICALITY,
      p_brief: c.briefText,
      p_actions: actions,
    });
    if (error) {
      if (/create_campaign_actions/.test(error.message) && /function|schema cache/i.test(error.message)) {
        throw new Error("Falta instalar la pieza 39 de la base (Acciones y puntos de campaña). Avísale a tu equipo técnico.");
      }
      throw error;
    }
    const out = data as { campaign: string; events: string[] };
    campaignId = out.campaign;
    eventIds = out.events ?? [];
    if (c.saveAs) await supabase.rpc("save_custom_event_type", { p_org: c.org, p_name: c.saveAs.name, p_modules: c.saveAs.modules });
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
  // La ficha va a cada punto; la dirección y el mapa solo a los puntos sin locación propia (los demás están en
  // otra ciudad o lugar y se ubican en su panel). Si falla, la campaña ya existe igual.
  const ownPlace = rows.flatMap((r) => (r.puntos.length ? r.puntos : [{ lugar: "" }]).map((p) => Boolean(p.lugar)));
  let sheetError: string | null = null;
  if (c.sheet) {
    for (const [i, id] of eventIds.entries()) {
      const sheet = ownPlace[i] ? { ...c.sheet, address: "", point: null } : c.sheet;
      const saved = await saveEventSheet(id, sheet);
      if (!saved.ok) sheetError = saved.error;
    }
  }
  // La ficha de zona va con la dirección: solo a los puntos sin locación propia.
  const zoneSheet = zoneFrom(formData);
  if (zoneSheet) {
    for (const [i, id] of eventIds.entries()) {
      if (ownPlace[i]) continue;
      const saved = await saveZoneSheet(id, zoneSheet);
      if (!saved.ok) sheetError ??= saved.error;
    }
  }
  if (formData.get("con_referencias") === "1" && eventIds[0]) {
    return { ok: true, error: null, eventId: eventIds[0], campaignId, sheetError };
  }
  redirect(`/campanas/${campaignId}?creado=1${sheetError ? "&ficha=pendiente" : ""}`);
}

/** Borra un evento guardado (su armado). Los eventos ya creados con él no cambian. */
export async function deleteCustomType(_prev: PanelState, formData: FormData): Promise<PanelState> {
  const id = text(formData, "tipo_guardado");
  if (!UUID.test(id)) return { ok: false, error: "Evento guardado desconocido." };
  try {
    const supabase = await db();
    const { error } = await supabase.rpc("delete_custom_event_type", { p_id: id });
    if (error) throw error;
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
  refresh();
  return { ok: true, error: null, message: "Evento guardado borrado." };
}

/** Invita a una persona con su cargo. El cargo elegido define su rol y su nivel en la jerarquía. */
/** Nombre de quien está usando MANDO, para firmar los avisos. */
async function myName(supabase: Awaited<ReturnType<typeof db>>): Promise<string | undefined> {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return undefined;
  const { data } = await supabase.from("profiles").select("full_name").eq("id", auth.user.id).maybeSingle();
  return data?.full_name ? String(data.full_name) : undefined;
}

/** La invitación sale directo del buzón de MANDO; el buzón recibe copia oculta como acuse. */
async function mailInvitation(opts: { email: string; name: string; title: string; eventName: string; inviter?: string }): Promise<boolean> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? "https";
  const message = invitationMessage({
    name: opts.name,
    inviter: opts.inviter ?? "El equipo de producción",
    eventName: opts.eventName,
    cargo: opts.title,
    link: `${proto}://${host}/ingresar?correo=${encodeURIComponent(opts.email)}`,
  });
  return sendMail({
    to: [opts.email],
    bcc: [mandoMailbox()],
    subject: `Te invitaron a ${opts.eventName} en MANDO`,
    text: `${message}\n\nMANDO · control de eventos en vivo`,
  });
}

/** Botón «Enviar por correo» de una invitación pendiente: manda sin abrir Mail ni Outlook. */
export async function sendInvitationEmail(invitationId: string): Promise<PanelState> {
  if (!UUID.test(invitationId)) return { ok: false, error: "Invitación desconocida." };
  if (!canSendMail()) return { ok: false, error: "Falta conectar el correo de MANDO en Vercel." };
  try {
    const supabase = await db();
    // RLS: solo quien puede ver la invitación (backend del evento) la encuentra.
    const { data: inv } = await supabase
      .from("invitations")
      .select("email, full_name, title, event_id, accepted_at, revoked_at")
      .eq("id", invitationId)
      .maybeSingle();
    if (!inv || inv.accepted_at || inv.revoked_at) return { ok: false, error: "Esa invitación ya no está pendiente." };
    const { data: ev } = await supabase.from("events").select("name").eq("id", inv.event_id).maybeSingle();
    const sent = await mailInvitation({
      email: String(inv.email),
      name: String(inv.full_name),
      title: String(inv.title),
      eventName: String(ev?.name ?? "el evento"),
      inviter: await myName(supabase),
    });
    return sent
      ? { ok: true, error: null, message: `Enviado a ${inv.email}.` }
      : { ok: false, error: "No se pudo enviar. Prueba otra vez en un minuto o mándalo por WhatsApp." };
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
}

export async function inviteMember(_prev: PanelState, formData: FormData): Promise<PanelState> {
  const eventId = text(formData, "evento");
  if (!UUID.test(eventId)) return { ok: false, error: "Evento desconocido." };
  const name = text(formData, "nombre");
  const email = text(formData, "correo").toLowerCase();
  if (!name) return { ok: false, error: "Escribe el nombre de la persona." };
  if (/[,;\s]/.test(email))
    return { ok: false, error: "En «Correo» va solo la persona que recibe el mando. A los demás ponlos en «Con copia»." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "Escribe un correo válido." };
  const whatsappRaw = text(formData, "whatsapp");
  const whatsapp = whatsappRaw ? normalizePhone(whatsappRaw) : null;
  if (whatsappRaw && !whatsapp) return { ok: false, error: "Escribe un WhatsApp válido, por ejemplo 987 654 321." };
  const copies = parseCopyList(text(formData, "con_copia"), email);
  if (copies.invalid.length)
    return { ok: false, error: `En «Con copia» esto no es un correo: ${copies.invalid.slice(0, 3).join(", ")}. Sepáralos con coma.` };
  if (copies.emails.length > MAX_COPIES) return { ok: false, error: `Puedes copiar hasta a ${MAX_COPIES} personas.` };

  try {
    const supabase = await db();
    // Los cargos salen de la plantilla guardada en el evento, no del formulario: nadie se inventa un nivel.
    const { data: event } = await supabase.from("events").select("template, name, starts_at, timezone").eq("id", eventId).maybeSingle();
    const cargos = parseTemplate(event?.template)?.cargos ?? DEFAULT_CARGOS;
    const chosen = cargos[Number(text(formData, "cargo"))];
    if (!chosen) return { ok: false, error: "Elige el cargo de la persona." };
    const title = text(formData, "cargo_propio") || chosen.cargo;

    const { data, error } = await supabase.rpc("invite_to_event", {
      p_event: eventId,
      p_email: email,
      p_full_name: name,
      p_title: title,
      p_role: chosen.rol,
      p_level: chosen.nivel,
      // Cadena de mando (decisión 59): área, a quién reporta y qué ve. El cliente no lleva nada de esto.
      p_area: chosen.rol === "viewer" ? null : text(formData, "area") || null,
      p_reports_to: chosen.rol !== "viewer" && UUID.test(text(formData, "reporta_a")) ? text(formData, "reporta_a") : null,
      p_visibility: chosen.rol !== "viewer" && isVisibility(text(formData, "visibilidad")) ? text(formData, "visibilidad") : null,
    });
    if (error) throw error;
    const joined = (data as { joined?: boolean } | null)?.joined === true;
    refresh();
    let message = joined
      ? `${name} ya tenía cuenta en MANDO y quedó en el equipo como ${title}.`
      : `Invitación lista para ${name}. Mándale el mensaje de arriba para que active su mando.`;
    let mailto: string | null = null;
    const eventName = String(event?.name ?? "el evento");
    const by = await myName(supabase);
    // Si MANDO tiene su buzón conectado, la invitación sale sola en este momento.
    if (!joined && canSendMail()) {
      const sent = await mailInvitation({ email, name, title, eventName, inviter: by });
      if (sent) message = `Listo: le mandamos la invitación por correo a ${name} (${email}).`;
    }
    // WhatsApp (decisión 158): si escribiste su número y MANDO tiene WhatsApp conectado, también sale por ahí.
    const invitationId = (data as { invitation_id?: string } | null)?.invitation_id;
    if (!joined && whatsapp && invitationId) {
      const h = await headers();
      const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
      const { data: wa } = await supabase.rpc("send_whatsapp_invitation", {
        p_invitation: invitationId,
        p_phone: whatsapp,
        p_inviter: by ?? "El equipo de producción",
        p_link: `https://${host}/ingresar?correo=${encodeURIComponent(email)}`,
      });
      if (wa === true) message += ` También salió por WhatsApp al ${prettyPhone(whatsapp)}.`;
    }
    if (copies.emails.length) {
      // Los «con copia» solo reciben un aviso: no entran a MANDO ni ven nada del evento.
      const notice = {
        name,
        title,
        eventName,
        eventDate: event?.starts_at ? formatDate(String(event.starts_at), String(event.timezone ?? "America/Lima")) : undefined,
        by,
      };
      const n = copies.emails.length;
      const { subject, body } = copyNotice(notice);
      const sent = canSendMail() && (await sendMail({ to: [mandoMailbox()], bcc: copies.emails, subject, text: body }));
      if (sent) message += ` Avisamos a ${n === 1 ? "1 persona" : `${n} personas`} con copia.`;
      else mailto = copyMailto(copies.emails, notice);
    }
    return { ok: true, error: null, message, copyMailto: mailto };
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
}

export async function revokeInvitation(formData: FormData): Promise<void> {
  const id = text(formData, "invitacion");
  if (!UUID.test(id)) return;
  const supabase = await db();
  await supabase.rpc("revoke_invitation", { p_invitation: id });
  refresh();
}

/** La persona vio la bienvenida y tomó el mando. */
export async function takeControl(eventId: string): Promise<PanelState> {
  if (!UUID.test(eventId)) return { ok: false, error: "Evento desconocido." };
  try {
    const supabase = await db();
    const { error } = await supabase.rpc("mark_welcomed", { p_event: eventId });
    if (error) throw error;
    return { ok: true, error: null };
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
}
