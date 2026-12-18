import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Eyebrow, PanelShell } from "@/components/panel/kit";
import { buttonGhost, buttonSecondary } from "@/components/operacion/ui";
import { getAdminOrgs, getCurrentUser, getMyEvents, getMyLook, getMyOrgBrand } from "@/lib/data";
import { getApSettings, isFiestaInstalled } from "@/lib/after-party";
import { SettingsForm } from "@/components/after-party/forms";

export const metadata: Metadata = { title: "After Party" };

const DEFAULT_CATEGORIES = [
  "Producción general", "Permisos y seguros", "Locación", "Personal del evento", "Seguridad y salud", "Limpieza y residuos",
  "Escenario y estructuras", "Audio", "Iluminación", "Pantallas y video", "Energía", "Tecnología y comunicaciones",
  "Ambientación y mobiliario", "Alimentos e hidratación", "Marca e impresos", "Registro y acreditación", "Talento y contenido",
  "Transporte y logística", "Foto, video y transmisión", "Contingencias",
];
const DEFAULT_METHODS = ["Transferencia", "Yape", "Plin", "Efectivo", "Tarjeta de la empresa"];

/** Configuración de After Party por empresa (decisión 151): sin tocar código. */
export default async function AfterPartySettingsPage() {
  const user = await getCurrentUser();
  const orgs = await getAdminOrgs(user.id);
  if (orgs.length === 0) redirect("/eventos");
  const org = orgs[0];
  const [settings, brand, look, fiestaReady, myEvents] = await Promise.all([getApSettings(org.id), getMyOrgBrand(user.id), getMyLook(user.id), isFiestaInstalled(), getMyEvents(user.id)]);
  // Aquí solo se configura. La fiesta se arma dentro de cada evento: esta lista lleva directo.
  const fiesta = fiestaReady && (settings?.enabled ?? false) && settings?.mode !== "cierre";
  const mine = myEvents.filter((e) => e.role === "backend" && !e.archivedAt && !e.hiddenAt).slice(0, 8);
  return (
    <PanelShell userName={user.fullName} brand={brand} face={look.faceUrl}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>{org.name} · PLUS</Eyebrow>
          <h1 className="mt-2 font-display text-3xl font-semibold leading-tight">MANDO After Party</h1>
          <p className="mt-2 max-w-xl text-ink-muted">
            La reunión privada del equipo después del evento, con las cuentas claras entre todos. Si lo prefieres, puede ser el cierre de cuentas del evento,
            con comprobantes e informe al cliente.
          </p>
        </div>
        <Link href="/panel" className={buttonGhost}>
          Volver al panel
        </Link>
      </div>
      {fiesta && (
        <div className="mt-6 max-w-2xl rounded-card border border-gold-500 bg-surface-100 p-4">
          <p className="font-display text-lg font-semibold">La fiesta se arma dentro de cada evento</p>
          <p className="mt-1 text-sm text-ink-muted">
            Esta página solo guarda la configuración. Para abrir la fiesta, definir qué se arma, invitar y ver qué lleva cada uno, entra al After Party del evento.
          </p>
          {mine.length === 0 ? (
            <p className="mt-3 text-sm">
              Todavía no tienes eventos a tu cargo. Crea uno en el <Link href="/panel" className="underline underline-offset-4">panel</Link> y vuelve.
            </p>
          ) : (
            <ul className="mt-3 grid gap-2">
              {mine.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-card bg-surface-200 p-3">
                  <span className="min-w-0 font-medium">{e.name}</span>
                  <Link href={`/eventos/${e.id}/after-party`} className={buttonSecondary}>
                    Ir a su After Party
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="mt-6 max-w-2xl">
        <SettingsForm
          orgId={org.id}
          enabled={settings?.enabled ?? false}
          mode={fiestaReady ? (settings?.mode === "cierre" ? "cierre" : "fiesta") : undefined}
          currency={settings?.currency ?? "PEN"}
          igvRate={Number(settings?.igv_rate ?? 0.18)}
          autoApprove={Number(settings?.auto_approve_below ?? 100)}
          noReceiptMax={Number(settings?.no_receipt_max ?? 50)}
          closeHours={settings?.close_hours ?? 72}
          categories={settings?.categories ?? DEFAULT_CATEGORIES}
          methods={settings?.payment_methods ?? DEFAULT_METHODS}
        />
      </div>
    </PanelShell>
  );
}
