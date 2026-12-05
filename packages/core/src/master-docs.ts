// Documentos máster de producción (decisión 144).
//
// Tres cajones dentro de cada evento:
// 1. Moldes de rigor: formatos listos para llenar (cargo, actas, derechos de imagen). MANDO trae ocho; el productor
//    general (backend) ajusta sus cláusulas o suma moldes propios para toda su organización.
// 2. Generados: cada documento llenado recibe un número correlativo (CARGO-0007), la hora del servidor, una huella
//    sha256 y las firmas hechas con el dedo. No se edita ni se borra: solo se anula, con motivo.
// 3. Archivo del evento: lo que se sube del día a día, ordenado por tipo.
//
// Aquí vive lo que comparten la pantalla, el Word y la base: los moldes, cómo se llenan y cuándo vence un derecho.

export type FieldType = "text" | "textarea" | "date" | "doc" | "select" | "items";

export type MasterField = {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  placeholder?: string;
  options?: string[];
  /** Ancho en el formulario: media fila o fila completa. */
  half?: boolean;
};

export type MasterSigner = { role: string; label: string };

export type MasterCategory = "entregas" | "conformidad" | "derechos" | "otros";

export type MasterTemplate = {
  key: string;
  prefix: string;
  title: string;
  category: MasterCategory;
  /** Para qué sirve, en una línea. */
  summary: string;
  fields: MasterField[];
  /** Texto del documento. {{campo}} se reemplaza por lo llenado; {{evento}}, {{numero}}, {{fecha}}, {{lugar_evento}} los pone MANDO. */
  clauses: string;
  signers: MasterSigner[];
  /** Lleva lista de ítems (cantidad, descripción, serie, estado). */
  items: boolean;
  /** Es un derecho con vencimiento: pide «para qué se usa» y «vigente hasta». */
  expires: boolean;
  /** Molde propio de la organización (no viene con MANDO). */
  custom?: boolean;
  /** Archivo propio subido por el backend (Word o PDF) para bajarlo tal cual. */
  filePath?: string | null;
  fileName?: string | null;
};

export type MasterItem = { cantidad: string; descripcion: string; serie: string; estado: string };

export const CATEGORY_LABEL: Record<MasterCategory, string> = {
  entregas: "Entregas y cargos",
  conformidad: "Supervisión y conformidad",
  derechos: "Derechos de uso de imagen",
  otros: "Moldes propios",
};

export const CATEGORY_ORDER: MasterCategory[] = ["entregas", "conformidad", "derechos", "otros"];

/** Tipos del archivo del evento (cajón 3). */
export const FILE_CATEGORIES = [
  { key: "contratos", label: "Contratos y acuerdos" },
  { key: "permisos", label: "Permisos y licencias" },
  { key: "cotizaciones", label: "Cotizaciones y facturas" },
  { key: "seguros", label: "Seguros y EPP" },
  { key: "planos", label: "Planos, diseños y artes" },
  { key: "actas", label: "Actas y cargos firmados en papel" },
  { key: "fotos", label: "Fotos y referencias" },
  { key: "otros", label: "Otros" },
] as const;

export type FileCategory = (typeof FILE_CATEGORIES)[number]["key"];

export function fileCategoryLabel(key: string): string {
  return FILE_CATEGORIES.find((c) => c.key === key)?.label ?? "Otros";
}

/** Estado de un ítem al entregarlo o devolverlo. */
export const ITEM_STATES = ["Nuevo", "Bueno", "Regular", "Con daño", "Incompleto"];

const PERSON = (who: string, label: string): MasterField[] => [
  { key: `${who}_nombre`, label: `${label}: nombre completo`, type: "text", required: true, half: true },
  { key: `${who}_doc`, label: "DNI, CE o pasaporte", type: "doc", half: true },
  { key: `${who}_empresa`, label: "Empresa o área", type: "text", half: true },
  { key: `${who}_cargo`, label: "Cargo", type: "text", half: true },
];

const USE_FIELDS: MasterField[] = [
  {
    key: "proposito",
    label: "Para qué se usa la imagen",
    type: "textarea",
    required: true,
    placeholder: "Ej.: fotos y video del evento para redes sociales de la marca y un video resumen.",
  },
  {
    key: "medios",
    label: "Medios",
    type: "text",
    required: true,
    placeholder: "Redes sociales, web, pantallas, prensa, TV, vía pública…",
  },
  { key: "territorio", label: "Territorio", type: "text", placeholder: "Perú", half: true },
  { key: "contraprestacion", label: "Contraprestación", type: "text", placeholder: "Gratuita o S/ …", half: true },
  { key: "vigente_hasta", label: "Vigente hasta", type: "date", required: true, half: true },
];

/** Los ocho moldes que trae MANDO. El texto es un modelo de referencia: cada productora lo ajusta con su asesor legal. */
export const BUILTIN_TEMPLATES: MasterTemplate[] = [
  {
    key: "cargo-recepcion",
    prefix: "CARGO",
    title: "Cargo de recepción",
    category: "entregas",
    summary: "Recibí de tal equipo, con tal fecha: equipos, materiales o documentos que te dejan.",
    fields: [...PERSON("entrega", "Entrega"), ...PERSON("recibe", "Recibe"), { key: "observaciones", label: "Observaciones", type: "textarea" }],
    clauses:
      "Por medio del presente, {{recibe_nombre}} ({{recibe_empresa}}) declara haber recibido de {{entrega_nombre}} ({{entrega_empresa}}), el {{fecha}}, en el marco del evento «{{evento}}», lo detallado a continuación, en el estado indicado en cada línea.\n\nQuien recibe se hace responsable de su custodia desde este momento y hasta su devolución o entrega a quien corresponda.\n\nObservaciones: {{observaciones}}",
    signers: [
      { role: "entrega", label: "Entrega" },
      { role: "recibe", label: "Recibe" },
    ],
    items: true,
    expires: false,
  },
  {
    key: "acta-entrega",
    prefix: "ENT",
    title: "Acta de entrega",
    category: "entregas",
    summary: "Entregas equipos, material o un espacio a un proveedor, al cliente o a otra área.",
    fields: [
      ...PERSON("entrega", "Entrega"),
      ...PERSON("recibe", "Recibe"),
      { key: "devolucion", label: "Fecha de devolución acordada", type: "date", half: true },
      { key: "observaciones", label: "Observaciones", type: "textarea" },
    ],
    clauses:
      "En el marco del evento «{{evento}}», el {{fecha}}, {{entrega_nombre}} ({{entrega_empresa}}) hace entrega a {{recibe_nombre}} ({{recibe_empresa}}) de lo detallado a continuación, revisado en presencia de ambas partes.\n\nQuien recibe se compromete a usarlo solo para el evento, cuidarlo y devolverlo en el mismo estado el {{devolucion}}. Cualquier pérdida o daño se comunica de inmediato y queda en la bitácora del evento.\n\nObservaciones: {{observaciones}}",
    signers: [
      { role: "entrega", label: "Entrega" },
      { role: "recibe", label: "Recibe" },
    ],
    items: true,
    expires: false,
  },
  {
    key: "acta-devolucion",
    prefix: "DEV",
    title: "Acta de devolución",
    category: "entregas",
    summary: "Devuelves lo recibido y queda escrito en qué estado volvió y qué faltó.",
    fields: [
      ...PERSON("entrega", "Devuelve"),
      ...PERSON("recibe", "Recibe la devolución"),
      { key: "referencia", label: "Cargo o acta de entrega de origen", type: "text", placeholder: "Ej.: ENT-0003", half: true },
      { key: "faltantes", label: "Faltantes o daños", type: "textarea", placeholder: "Si no hay, escribe «Ninguno»." },
    ],
    clauses:
      "En el marco del evento «{{evento}}», el {{fecha}}, {{entrega_nombre}} ({{entrega_empresa}}) devuelve a {{recibe_nombre}} ({{recibe_empresa}}) lo detallado a continuación, recibido según {{referencia}}.\n\nAmbas partes revisaron cada ítem y dejan constancia de su estado.\n\nFaltantes o daños: {{faltantes}}",
    signers: [
      { role: "entrega", label: "Devuelve" },
      { role: "recibe", label: "Recibe" },
    ],
    items: true,
    expires: false,
  },
  {
    key: "acta-reconocimiento",
    prefix: "REC",
    title: "Acta de reconocimiento",
    category: "conformidad",
    summary: "Recorres la locación con su responsable antes del montaje y anotan cómo está el espacio.",
    fields: [
      ...PERSON("recibe", "Responsable de la locación"),
      ...PERSON("entrega", "Por la producción"),
      { key: "espacio", label: "Espacio recorrido", type: "text", required: true, placeholder: "Salón principal, patio, zona de carga…" },
      { key: "estado", label: "Estado encontrado", type: "textarea", required: true, placeholder: "Pisos, paredes, puntos eléctricos, baños, accesos…" },
      { key: "observaciones", label: "Acuerdos y observaciones", type: "textarea" },
    ],
    clauses:
      "El {{fecha}}, {{recibe_nombre}}, responsable de la locación ({{recibe_empresa}}), y {{entrega_nombre}}, por la producción del evento «{{evento}}», recorrieron juntos el siguiente espacio: {{espacio}}.\n\nEstado encontrado: {{estado}}\n\nAcuerdos y observaciones: {{observaciones}}\n\nEste estado es la referencia para la devolución del espacio al terminar el evento.",
    signers: [
      { role: "recibe", label: "Por la locación" },
      { role: "entrega", label: "Por la producción" },
    ],
    items: false,
    expires: false,
  },
  {
    key: "acta-supervision",
    prefix: "SUP",
    title: "Acta de supervisión del cliente",
    category: "conformidad",
    summary: "Alguien del cliente vino, vio el evento y deja constancia de que está ok (o de lo que observó).",
    fields: [
      ...PERSON("recibe", "Supervisor del cliente"),
      ...PERSON("entrega", "Por la producción"),
      { key: "hora_visita", label: "Hora de la visita", type: "text", placeholder: "Ej.: 10:30 a 11:15", half: true },
      { key: "resultado", label: "Resultado", type: "select", required: true, options: ["Conforme", "Conforme con observaciones", "No conforme"], half: true },
      { key: "revisado", label: "Qué revisó", type: "textarea", placeholder: "Montaje, branding, personal, horarios, seguridad…" },
      { key: "observaciones", label: "Observaciones del cliente", type: "textarea" },
    ],
    clauses:
      "El {{fecha}}, de {{hora_visita}}, {{recibe_nombre}} ({{recibe_cargo}}, {{recibe_empresa}}) supervisó el evento «{{evento}}» acompañado por {{entrega_nombre}}, de la producción.\n\nRevisó: {{revisado}}\n\nResultado de la supervisión: {{resultado}}.\n\nObservaciones del cliente: {{observaciones}}",
    signers: [
      { role: "recibe", label: "Supervisor del cliente" },
      { role: "entrega", label: "Por la producción" },
    ],
    items: false,
    expires: false,
  },
  {
    key: "acta-conformidad",
    prefix: "CONF",
    title: "Acta de conformidad del servicio",
    category: "conformidad",
    summary: "Al cierre: el cliente firma que el servicio se prestó como se acordó.",
    fields: [
      ...PERSON("recibe", "Por el cliente"),
      ...PERSON("entrega", "Por la producción"),
      { key: "servicio", label: "Servicio prestado", type: "textarea", required: true, placeholder: "Producción integral del evento, montaje, personal, técnica…" },
      { key: "resultado", label: "Conformidad", type: "select", required: true, options: ["Conforme", "Conforme con observaciones"], half: true },
      { key: "observaciones", label: "Observaciones", type: "textarea" },
    ],
    clauses:
      "El {{fecha}}, {{recibe_nombre}} ({{recibe_cargo}}, {{recibe_empresa}}) declara que el servicio del evento «{{evento}}» se prestó de la siguiente forma:\n\n{{servicio}}\n\nConformidad: {{resultado}}.\n\nObservaciones: {{observaciones}}",
    signers: [
      { role: "recibe", label: "Por el cliente" },
      { role: "entrega", label: "Por la producción" },
    ],
    items: false,
    expires: false,
  },
  {
    key: "derecho-imagen",
    prefix: "DUI",
    title: "Derecho de uso de imagen",
    category: "derechos",
    summary: "Una persona mayor de edad autoriza el uso de su imagen y voz: para qué, dónde y hasta cuándo.",
    fields: [
      { key: "titular_nombre", label: "Titular: nombre completo", type: "text", required: true, half: true },
      { key: "titular_doc", label: "DNI, CE o pasaporte", type: "doc", required: true, half: true },
      { key: "titular_contacto", label: "Celular o correo", type: "text", half: true },
      ...USE_FIELDS,
      ...PERSON("entrega", "Por la productora").slice(0, 3),
    ],
    clauses:
      "Yo, {{titular_nombre}}, identificado(a) con documento {{titular_doc}}, autorizo a {{entrega_empresa}} y a las marcas del evento «{{evento}}» a captar, usar y difundir mi imagen y mi voz registradas el {{fecha}}, de acuerdo con el artículo 15 del Código Civil peruano, solo para lo siguiente:\n\nUso: {{proposito}}\nMedios: {{medios}}\nTerritorio: {{territorio}}\nContraprestación: {{contraprestacion}}\nVigencia: hasta el {{vigente_hasta}}. Después de esa fecha no se publicará material nuevo con mi imagen.\n\nMis datos personales se tratan según la Ley 29733 de Protección de Datos Personales, solo para gestionar esta autorización. Puedo revocarla por escrito; la revocación no afecta lo publicado antes de comunicarla.",
    signers: [
      { role: "titular", label: "Titular" },
      { role: "entrega", label: "Por la productora" },
    ],
    items: false,
    expires: true,
  },
  {
    key: "derecho-imagen-menor",
    prefix: "DUIM",
    title: "Derecho de uso de imagen de menor de edad",
    category: "derechos",
    summary: "Madre, padre o tutor autoriza el uso de la imagen de un menor, con vencimiento y aviso.",
    fields: [
      { key: "menor_nombre", label: "Menor: nombre completo", type: "text", required: true, half: true },
      { key: "menor_doc", label: "DNI del menor", type: "doc", half: true },
      { key: "menor_edad", label: "Edad", type: "text", required: true, half: true },
      { key: "tutor_nombre", label: "Madre, padre o tutor: nombre completo", type: "text", required: true, half: true },
      { key: "tutor_doc", label: "DNI, CE o pasaporte del tutor", type: "doc", required: true, half: true },
      { key: "parentesco", label: "Parentesco", type: "select", required: true, options: ["Madre", "Padre", "Tutor(a) legal"], half: true },
      { key: "tutor_contacto", label: "Celular o correo del tutor", type: "text", half: true },
      ...USE_FIELDS,
      ...PERSON("entrega", "Por la productora").slice(0, 3),
    ],
    clauses:
      "Yo, {{tutor_nombre}}, identificado(a) con documento {{tutor_doc}}, en mi calidad de {{parentesco}} y representante legal de {{menor_nombre}}, de {{menor_edad}} años, con DNI {{menor_doc}}, autorizo a {{entrega_empresa}} y a las marcas del evento «{{evento}}» a captar, usar y difundir la imagen y la voz del menor registradas el {{fecha}}, de acuerdo con el artículo 15 del Código Civil peruano y el Código de los Niños y Adolescentes, solo para lo siguiente:\n\nUso: {{proposito}}\nMedios: {{medios}}\nTerritorio: {{territorio}}\nContraprestación: {{contraprestacion}}\nVigencia: hasta el {{vigente_hasta}}. Después de esa fecha no se publicará material nuevo con su imagen.\n\nLa imagen del menor no se usará de forma que afecte su dignidad, honor o intimidad. Sus datos se tratan según la Ley 29733 de Protección de Datos Personales, solo para gestionar esta autorización. Puedo revocarla por escrito; la revocación no afecta lo publicado antes de comunicarla. Durante la captación el menor estuvo acompañado por mí o por quien designé.",
    signers: [
      { role: "tutor", label: "Madre, padre o tutor" },
      { role: "entrega", label: "Por la productora" },
    ],
    items: false,
    expires: true,
  },
];

/** Un molde guardado por la organización (tabla doc_templates). */
export type OrgTemplateRow = {
  key: string;
  title: string;
  prefix: string;
  summary: string | null;
  clauses: string;
  active: boolean;
  file_path: string | null;
  file_name: string | null;
};

const CUSTOM_FIELDS: MasterField[] = [
  ...PERSON("entrega", "Parte 1"),
  ...PERSON("recibe", "Parte 2"),
  { key: "detalle", label: "Detalle", type: "textarea" },
  { key: "observaciones", label: "Observaciones", type: "textarea" },
];

/**
 * Los moldes de la organización: los de MANDO (con las cláusulas que el backend haya ajustado) y los propios.
 * Un molde de MANDO desactivado por el backend no aparece.
 */
export function mergeTemplates(rows: OrgTemplateRow[]): MasterTemplate[] {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const out: MasterTemplate[] = [];
  for (const t of BUILTIN_TEMPLATES) {
    const r = byKey.get(t.key);
    if (r && !r.active) continue;
    out.push(
      r
        ? { ...t, title: r.title || t.title, clauses: r.clauses || t.clauses, summary: r.summary || t.summary, filePath: r.file_path, fileName: r.file_name }
        : t,
    );
  }
  for (const r of rows) {
    if (!r.key.startsWith("propio-") || !r.active) continue;
    out.push({
      key: r.key,
      prefix: r.prefix || "DOC",
      title: r.title,
      category: "otros",
      summary: r.summary || "Molde propio de tu productora.",
      fields: CUSTOM_FIELDS,
      clauses: r.clauses,
      signers: [
        { role: "entrega", label: "Parte 1" },
        { role: "recibe", label: "Parte 2" },
      ],
      items: false,
      expires: false,
      custom: true,
      filePath: r.file_path,
      fileName: r.file_name,
    });
  }
  return out;
}

export function builtinByKey(key: string): MasterTemplate | undefined {
  return BUILTIN_TEMPLATES.find((t) => t.key === key);
}

/** Prefijo válido de un molde propio: 2 a 6 letras mayúsculas. */
export function cleanPrefix(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, 6);
}

export function formatNumber(prefix: string, seq: number): string {
  return `${prefix}-${String(seq).padStart(4, "0")}`;
}

/** Fecha corta en español, a partir de AAAA-MM-DD. */
export function formatDateEs(iso: string | null | undefined): string {
  if (!iso) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const months = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  return `${Number(m[3])} de ${months[Number(m[2]) - 1]} de ${m[1]}`;
}

export type RenderContext = { evento: string; numero: string; fecha: string; lugar_evento?: string };

const BLANK = "________________";

/**
 * Llena las cláusulas. Un campo vacío queda como línea para llenar a mano (así el molde vacío sirve para imprimir).
 * Las fechas (AAAA-MM-DD) salen escritas en español.
 */
export function renderClauses(clauses: string, values: Record<string, string>, ctx: RenderContext): string {
  const all: Record<string, string> = { ...values, evento: ctx.evento, numero: ctx.numero, fecha: ctx.fecha, lugar_evento: ctx.lugar_evento ?? "" };
  return clauses.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/g, (_m, key: string) => {
    const v = (all[key] ?? "").trim();
    if (!v) return BLANK;
    return /^\d{4}-\d{2}-\d{2}$/.test(v) ? formatDateEs(v) : v;
  });
}

/** Lo que falta llenar antes de generar el documento. */
export function missingFields(t: MasterTemplate, values: Record<string, string>): string[] {
  const out = t.fields.filter((f) => f.required && !(values[f.key] ?? "").trim()).map((f) => f.label);
  if (t.expires && values.vigente_hasta && !/^\d{4}-\d{2}-\d{2}$/.test(values.vigente_hasta)) out.push("Vigente hasta (fecha)");
  return out;
}

/** Ítems con algo escrito; los vacíos se descartan. */
export function cleanItems(items: MasterItem[]): MasterItem[] {
  return items
    .map((i) => ({
      cantidad: (i.cantidad ?? "").trim().slice(0, 12),
      descripcion: (i.descripcion ?? "").trim().slice(0, 300),
      serie: (i.serie ?? "").trim().slice(0, 80),
      estado: (i.estado ?? "").trim().slice(0, 40),
    }))
    .filter((i) => i.descripcion || i.serie)
    .slice(0, 80);
}

export type RightsStatus = { key: "vigente" | "por_vencer" | "vencido" | "anulado"; label: string; days: number | null };

/** Días que avisa antes de que venza un derecho de imagen. */
export const RIGHTS_WARN_DAYS = 30;

/** Estado de un derecho de imagen según su «vigente hasta» (fecha en la zona del evento). */
export function rightsStatus(validUntil: string | null, today: string, annulled = false): RightsStatus {
  if (annulled) return { key: "anulado", label: "Anulado", days: null };
  if (!validUntil) return { key: "vigente", label: "Sin vencimiento", days: null };
  const days = Math.round((Date.parse(`${validUntil}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (days < 0) return { key: "vencido", label: `Venció hace ${-days} ${-days === 1 ? "día" : "días"}`, days };
  if (days === 0) return { key: "por_vencer", label: "Vence hoy", days };
  if (days <= RIGHTS_WARN_DAYS) return { key: "por_vencer", label: `Vence en ${days} ${days === 1 ? "día" : "días"}`, days };
  return { key: "vigente", label: `Vigente hasta el ${formatDateEs(validUntil)}`, days };
}

/** Nombre de archivo seguro para guardar en el almacenamiento. */
export function safeFileName(name: string): string {
  const clean = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return (clean || "archivo").slice(-120);
}

export const MAX_ARCHIVE_BYTES = 25 * 1024 * 1024;
/** Una firma en PNG pesa poco; más de esto no es una firma. */
export const MAX_SIGNATURE_CHARS = 300_000;
