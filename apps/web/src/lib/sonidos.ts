/**
 * Sonidos de los botones por jerarquía (decisión 144).
 * Cinco sonidos generados en el teléfono (Web Audio, sin archivos) y tres niveles de botón:
 * 1 · acciones principales, 2 · tablero y navegación, 3 · acciones genéricas (Guardar, Cancelar…).
 * Cada persona elige qué sonido lleva cada nivel en Mi perfil; se guarda en su teléfono.
 */

export type Nivel = 1 | 2 | 3;
export type SonidoId = "burbuja" | "tecla" | "campanita" | "consola" | "golpe";
export type Direccion = "up" | "down";

export const SONIDOS: { id: SonidoId; nombre: string; detalle: string }[] = [
  { id: "burbuja", nombre: "Burbuja", detalle: "El de ahora: sube al presionar y baja al soltar." },
  { id: "tecla", nombre: "Tecla Enter", detalle: "Clic seco de teclado, como presionar Enter." },
  { id: "campanita", nombre: "Campanita", detalle: "Brillante y limpio, como un aviso suave." },
  { id: "consola", nombre: "Consola", detalle: "Dos pitidos de control de videojuego." },
  { id: "golpe", nombre: "Golpe de mando", detalle: "Grave y con peso, para lo que importa." },
];

export const NIVELES: { nivel: Nivel; nombre: string; detalle: string; ejemplo: string }[] = [
  { nivel: 1, nombre: "Nivel 1 · Acciones principales", detalle: "Botones dorados, Último minuto, grabar y alertas.", ejemplo: "Aprobar y crear evento" },
  { nivel: 2, nombre: "Nivel 2 · Tablero y navegación", detalle: "Las piezas del tablero, la mesa y los botones para moverte.", ejemplo: "Abrir planificación" },
  { nivel: 3, nombre: "Nivel 3 · Acciones genéricas", detalle: "Guardar, Cancelar, Cerrar, casillas y botones pequeños.", ejemplo: "Guardar" },
];

export type Preferencias = { 1: SonidoId; 2: SonidoId; 3: SonidoId; silencio: boolean };
export const PREFERENCIAS_INICIALES: Preferencias = { 1: "golpe", 2: "burbuja", 3: "tecla", silencio: false };

const CLAVE = "mando:sonidos";
const EVENTO = "mando:sonidos";
const VALIDOS = new Set<string>(SONIDOS.map((s) => s.id));

export function leerPreferencias(): Preferencias {
  try {
    const raw = JSON.parse(localStorage.getItem(CLAVE) ?? "{}") as Partial<Record<string, unknown>>;
    const pick = (n: Nivel) => (typeof raw[n] === "string" && VALIDOS.has(raw[n] as string) ? (raw[n] as SonidoId) : PREFERENCIAS_INICIALES[n]);
    return { 1: pick(1), 2: pick(2), 3: pick(3), silencio: raw.silencio === true };
  } catch {
    return PREFERENCIAS_INICIALES;
  }
}

let cacheRaw: string | null | undefined;
let cache: Preferencias = PREFERENCIAS_INICIALES;
/** Foto estable de las preferencias (para useSyncExternalStore): cambia solo si cambió lo guardado. */
export function preferenciasActuales(): Preferencias {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(CLAVE);
  } catch {
    // sin almacenamiento
  }
  if (raw !== cacheRaw) {
    cacheRaw = raw;
    cache = leerPreferencias();
  }
  return cache;
}

export function guardarPreferencias(p: Preferencias) {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(p));
    window.dispatchEvent(new Event(EVENTO));
  } catch {
    // sin almacenamiento: se usa lo de siempre
  }
}

export function alCambiarPreferencias(fn: () => void): () => void {
  window.addEventListener(EVENTO, fn);
  window.addEventListener("storage", fn);
  return () => {
    window.removeEventListener(EVENTO, fn);
    window.removeEventListener("storage", fn);
  };
}

type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext };
let ctx: AudioContext | null = null;
let ruido: AudioBuffer | null = null;

function contexto(): AudioContext | null {
  const Ctor = window.AudioContext ?? (window as AudioWindow).webkitAudioContext;
  if (!Ctor) return null;
  ctx ??= new Ctor();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

/** Tono con subida rápida y caída suave. */
function tono(a: AudioContext, t: number, o: { type: OscillatorType; from: number; to?: number; glide?: number; vol: number; dur: number; delay?: number }) {
  const start = t + (o.delay ?? 0);
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = o.type;
  osc.frequency.setValueAtTime(o.from, start);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, start + (o.glide ?? o.dur * 0.7));
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(o.vol, start + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + o.dur);
  osc.connect(gain).connect(a.destination);
  osc.start(start);
  osc.stop(start + o.dur + 0.02);
}

/** Golpe de ruido filtrado: el "clic" de una tecla. */
function clic(a: AudioContext, t: number, o: { freq: number; vol: number; dur: number }) {
  if (!ruido) {
    ruido = a.createBuffer(1, Math.floor(a.sampleRate * 0.08), a.sampleRate);
    const data = ruido.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const src = a.createBufferSource();
  src.buffer = ruido;
  const filter = a.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = o.freq;
  filter.Q.value = 1.2;
  const gain = a.createGain();
  gain.gain.setValueAtTime(o.vol, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  src.connect(filter).connect(gain).connect(a.destination);
  src.start(t);
  src.stop(t + o.dur + 0.01);
}

const VOCES: Record<SonidoId, (a: AudioContext, t: number, d: Direccion) => void> = {
  burbuja: (a, t, d) => {
    const [from, to] = d === "up" ? [520, 880] : [760, 440];
    tono(a, t, { type: "sine", from, to, glide: 0.07, vol: 0.07, dur: 0.11 });
  },
  tecla: (a, t, d) => {
    if (d === "up") {
      clic(a, t, { freq: 2600, vol: 0.22, dur: 0.03 });
      tono(a, t, { type: "sine", from: 190, to: 90, vol: 0.12, dur: 0.05 });
    } else {
      clic(a, t, { freq: 3800, vol: 0.12, dur: 0.018 });
    }
  },
  campanita: (a, t, d) => {
    const base = d === "up" ? 1320 : 1760;
    tono(a, t, { type: "sine", from: base, vol: 0.06, dur: d === "up" ? 0.28 : 0.16 });
    tono(a, t, { type: "sine", from: base * 2.01, vol: 0.02, dur: d === "up" ? 0.16 : 0.1 });
  },
  consola: (a, t, d) => {
    if (d === "up") {
      tono(a, t, { type: "square", from: 660, vol: 0.03, dur: 0.045 });
      tono(a, t, { type: "square", from: 990, vol: 0.03, dur: 0.05, delay: 0.05 });
    } else {
      tono(a, t, { type: "square", from: 880, to: 600, vol: 0.025, dur: 0.06 });
    }
  },
  golpe: (a, t, d) => {
    if (d === "up") {
      tono(a, t, { type: "sine", from: 170, to: 58, glide: 0.12, vol: 0.28, dur: 0.18 });
      tono(a, t, { type: "triangle", from: 420, to: 260, vol: 0.05, dur: 0.06 });
    } else {
      tono(a, t, { type: "sine", from: 240, to: 360, glide: 0.06, vol: 0.06, dur: 0.09 });
    }
  },
};

/** Toca un sonido concreto (para probarlo en Mi perfil). Ignora el silencio. */
export function tocarSonido(id: SonidoId, d: Direccion) {
  try {
    const a = contexto();
    if (a) VOCES[id](a, a.currentTime, d);
  } catch {
    // sin sonido: la pantalla sigue igual
  }
}

/** Toca el sonido elegido para ese nivel, salvo que la persona haya silenciado los botones. */
export function tocarNivel(nivel: Nivel, d: Direccion) {
  const p = leerPreferencias();
  if (p.silencio) return;
  tocarSonido(p[nivel], d);
}

const GENERICOS = /^(guardar|cancelar|cerrar|listo|aceptar|volver|editar|copiar|ok)\b/i;

/** Decide el nivel de un botón: primero lo que diga data-sonido, luego su texto y su estilo. */
export function nivelDe(el: Element): Nivel | null {
  const marcado = el.closest("[data-sonido]")?.getAttribute("data-sonido");
  if (marcado === "no") return null;
  if (marcado === "1" || marcado === "2" || marcado === "3") return Number(marcado) as Nivel;
  const texto = (el.textContent ?? "").trim();
  if (GENERICOS.test(texto)) return 3;
  const cls = typeof el.className === "string" ? el.className : "";
  if (/\bbg-(gold|critical|record)/.test(cls) || el.matches(".ultimo-minuto, .cuentame-boton, .nota-voz")) return 1;
  if (el.matches(".pieza, .mesa-pieza, a, .bg-surface-200")) return 2;
  return 3;
}
