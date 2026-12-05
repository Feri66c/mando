import "./equipo.css";
import type { CSSProperties } from "react";
import { Cara } from "@/components/perfil/cara";
import type { ChainNode } from "@mando/core/command";
import { cargoOf } from "@mando/core/credits";

// Colores de área (decisión 144): los mismos canales neón pastel de las categorías, lejos del semáforo.
// Algunas áreas tienen su canal por nombre; las demás reciben siempre el mismo por su nombre.
const TONOS = ["#c48aff", "#ff8fe0", "#5fd8ff", "#6a90ff", "#c4cddc"] as const;
const POR_NOMBRE: [RegExp, string][] = [
  [/producci|direcci|coordinaci|contenido|creativ/i, TONOS[0]],
  [/talent|casting|anfitri|host|personal|staff|promotor|modelo/i, TONOS[1]],
  [/t[eé]cnic|sonido|audio|luces|ilumin|video|montaje|escenograf|pantalla/i, TONOS[2]],
  [/log[ií]stic|transporte|viaje|carga|almac/i, TONOS[3]],
  [/seguridad|resguardo|legal|finanz|admin|fondos|salud|epp/i, TONOS[4]],
];

export function tonoDeArea(area: string | null | undefined): string | undefined {
  const name = area?.trim();
  if (!name) return undefined;
  for (const [re, tono] of POR_NOMBRE) if (re.test(name)) return tono;
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TONOS[h % TONOS.length];
}

export const estiloArea = (area: string | null | undefined, i?: number): CSSProperties =>
  ({ ...(tonoDeArea(area) ? { "--tono-area": tonoDeArea(area) } : {}), ...(i !== undefined ? { "--i": i % 6 } : {}) }) as CSSProperties;

/** Una persona en el organigrama: su cara, nombre grande, cargo, área y cuánta gente cuelga de ella. */
export function NodoEquipo({ node, face, me, root, index }: { node: ChainNode; face?: string; me: boolean; root?: boolean; index: number }) {
  return (
    <div className="org-nodo" data-raiz={root ? "" : undefined} data-yo={me ? "" : undefined} style={estiloArea(node.areaName, index)}>
      <span
        className="org-estado"
        data-fuera={node.active ? undefined : ""}
        role="img"
        aria-label={node.active ? "Activo en el evento" : "Aún no entra al evento"}
        title={node.active ? "Activo" : "Aún no entra"}
      />
      <Cara url={face} name={node.fullName} size={root ? 64 : 54} className={root ? "cara-grande" : ""} />
      <div className="min-w-0 flex-1">
        <p className="org-nombre">
          {node.fullName}
          {me && <span className="ml-2 font-mono text-[11px] uppercase tracking-wider text-gold-300">Tú</span>}
        </p>
        <p className="org-cargo">{cargoOf(node)}</p>
        {node.areaName && (
          <p className="org-area">
            <i aria-hidden />
            {node.areaName}
          </p>
        )}
      </div>
      {node.team > 0 && (
        <p className="org-mando">
          <b>{node.team}</b>
          <span>a su mando</span>
        </p>
      )}
    </div>
  );
}

type Rama = { node: ChainNode; hijos: Rama[] };

/** Rearma el árbol desde la lista ordenada de `commandTree` (cada mando seguido de los suyos, con su profundidad). */
export function ramas(tree: ChainNode[]): Rama[] {
  const out: Rama[] = [];
  const pila: Rama[] = [];
  for (const node of tree) {
    const rama: Rama = { node, hijos: [] };
    while (pila.length > node.depth) pila.pop();
    if (pila.length === 0) out.push(rama);
    else pila[pila.length - 1].hijos.push(rama);
    pila.push(rama);
  }
  return out;
}

/** El organigrama completo: árbol vertical con las líneas de mando, de arriba hacia abajo. */
export function Organigrama({ tree, faces, userId }: { tree: ChainNode[]; faces: Record<string, string>; userId: string }) {
  let i = 0;
  const pinta = (lista: Rama[], top: boolean): React.ReactNode => (
    <ul className={top ? "org-arbol" : "org-hijos"} aria-label={top ? "Organigrama del evento" : undefined}>
      {lista.map((r) => (
        <li key={r.node.profileId}>
          <NodoEquipo node={r.node} face={faces[r.node.profileId]} me={r.node.profileId === userId} root={top && r.node.depth === 0 && r.hijos.length > 0} index={i++} />
          {r.hijos.length > 0 && pinta(r.hijos, false)}
        </li>
      ))}
    </ul>
  );
  return <>{pinta(ramas(tree), true)}</>;
}
