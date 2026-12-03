import type { Metadata } from "next";
import { Logo } from "@/components/brand";
import { Tramitador } from "./tramitador";

export const metadata: Metadata = { title: "Encargo", robots: { index: false, follow: false } };

/** Lo que abre el tramitador desde WhatsApp, sin cuenta (decisión 119). Solo ve las tareas de su enlace. */
export default async function DelegatedPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <div className="tema-operacion flex min-h-dvh flex-col">
      <header className="mx-auto w-full max-w-md px-5 pt-[max(1.25rem,env(safe-area-inset-top))]">
        <Logo className="h-9 w-auto" />
      </header>
      <main className="mx-auto w-full max-w-md flex-1 px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6">
        <Tramitador token={token} />
      </main>
    </div>
  );
}
