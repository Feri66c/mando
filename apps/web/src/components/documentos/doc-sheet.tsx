// La hoja de un documento máster (decisión 144): la misma en pantalla, en el PDF, en el JPG y en el papel.

import type { MasterItem, MasterSigner } from "@mando/core/master-docs";

export type SheetSignature = { name: string; image: string; signedAt: string | null };

export function DocSheet({
  orgName,
  orgLogoUrl,
  title,
  number,
  eventName,
  serviceCode,
  dateLabel,
  body,
  items,
  showItems,
  signers,
  signatures,
  signerNames,
  footer,
  annulled,
}: {
  orgName: string;
  orgLogoUrl: string | null;
  title: string;
  number: string;
  eventName: string;
  serviceCode: string | null;
  dateLabel: string;
  body: string;
  items: MasterItem[];
  showItems: boolean;
  signers: MasterSigner[];
  signatures: Record<string, SheetSignature>;
  /** Nombre escrito para cada rol cuando aún no firmó (sale bajo la línea). */
  signerNames: Record<string, string>;
  footer: string;
  annulled?: { reason: string; at: string } | null;
}) {
  const rows = showItems ? (items.length ? items : Array.from({ length: 8 }, () => ({ cantidad: "", descripcion: "", serie: "", estado: "" }))) : [];
  return (
    <article className="hoja doc-hoja relative">
      {annulled && (
        <div className="doc-anulado" aria-label="Documento anulado">
          ANULADO
        </div>
      )}
      <header className="hoja-cabecera">
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {orgLogoUrl ? <img src={orgLogoUrl} alt={orgName} className="h-12 w-auto max-w-[9rem] object-contain" /> : null}
          <div>
            <p className="font-display text-lg font-bold leading-tight">{orgName}</p>
            <p className="text-xs text-slate-500">{eventName}</p>
          </div>
        </div>
        <div className="hoja-codigo">
          <strong>{number}</strong>
          {serviceCode && <span>{serviceCode}</span>}
          <span>{dateLabel}</span>
        </div>
      </header>
      <h1 className="hoja-titulo">{title}</h1>
      <div className="doc-cuerpo">
        {body.split(/\n{2,}/).map((p, i) => (
          <p key={i}>
            {p.split("\n").map((line, j) => (
              <span key={j} className="block">
                {line}
              </span>
            ))}
          </p>
        ))}
      </div>
      {showItems && (
        <table className="doc-tabla">
          <thead>
            <tr>
              <th className="w-10">#</th>
              <th className="w-16">Cant.</th>
              <th>Descripción</th>
              <th className="w-32">Serie o código</th>
              <th className="w-24">Estado</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((it, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>{it.cantidad}</td>
                <td>{it.descripcion}</td>
                <td>{it.serie}</td>
                <td>{it.estado}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {annulled && (
        <p className="doc-nota-anulado">
          Anulado el {annulled.at}. Motivo: {annulled.reason}
        </p>
      )}
      <section className="doc-firmas">
        {signers.map((s) => {
          const sig = signatures[s.role];
          return (
            <div key={s.role} className="doc-firma">
              <div className="doc-firma-espacio">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {sig ? <img src={sig.image} alt={`Firma de ${sig.name}`} /> : null}
              </div>
              <div className="doc-firma-linea">
                <strong>{sig?.name || signerNames[s.role] || "Nombre:"}</strong>
                <span>{s.label}</span>
                {sig?.signedAt && <span className="doc-firma-hora">Firmó el {sig.signedAt}</span>}
              </div>
            </div>
          );
        })}
      </section>
      <footer className="doc-pie">{footer}</footer>
    </article>
  );
}
