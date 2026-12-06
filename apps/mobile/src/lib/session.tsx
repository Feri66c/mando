// Sesión de la persona: quién es y si ya entró. La comparten todas las pantallas.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { clearAll } from "./store";
import { unregisterPush } from "./push";

type SessionState = { session: Session | null; ready: boolean };
const Ctx = createContext<SessionState>({ session: null, ready: false });

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ session: null, ready: false });
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setState({ session: data.session, ready: true }));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setState({ session, ready: true }));
    return () => data.subscription.unsubscribe();
  }, []);
  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}

export function useSession() {
  return useContext(Ctx);
}

/** Al entrar: la persona se une a los eventos a los que la invitaron (igual que en la web). */
export async function afterSignIn() {
  try {
    await supabase.rpc("claim_invitations");
    await supabase.rpc("claim_org_invitations");
  } catch {
    // «Mis eventos» lo vuelve a intentar.
  }
}

/** Cierra sesión y borra del teléfono lo guardado de la persona. */
export async function signOutEverywhere() {
  await unregisterPush();
  await supabase.auth.signOut();
  await clearAll();
}
