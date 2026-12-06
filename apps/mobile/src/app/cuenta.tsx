// Mi cuenta: avisos, envíos pendientes, cerrar sesión y eliminar la cuenta (exigido por Apple, guía 5.1.1(v)).
import { useState } from "react";
import { Alert, Linking, TextInput, View } from "react-native";
import { router } from "expo-router";
import Constants from "expo-constants";
import { describeOp } from "@mando/core/queue";
import { Body, Button, Card, ErrorText, Kicker, Mono, Row, Screen, Title, c, s } from "@/components/ui";
import { discard, sendNow, useQueue } from "@/lib/queue";
import { registerPush } from "@/lib/push";
import { signOutEverywhere, useSession } from "@/lib/session";
import { friendly, supabase } from "@/lib/supabase";

const WEB = "https://mando-sage.vercel.app";

export default function Cuenta() {
  const { session } = useSession();
  const queue = useQueue();
  const [push, setPush] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function activatePush() {
    const r = await registerPush(true);
    setPush(
      r === "ok"
        ? "Avisos activados en este teléfono."
        : r === "denied"
          ? "Los avisos están apagados. Actívalos en Ajustes → MANDO → Notificaciones."
          : "Los avisos se activan en la versión de la tienda.",
    );
  }

  function signOut() {
    const pending = queue.ops.length;
    Alert.alert(
      "Cerrar sesión",
      pending ? `Tienes ${pending} envío(s) sin enviar. Si cierras sesión se pierden.` : "¿Seguro que quieres salir?",
      [
        { text: "Cancelar", style: "cancel" },
        { text: "Cerrar sesión", style: "destructive", onPress: () => void signOutEverywhere() },
      ],
    );
  }

  async function deleteAccount() {
    setError(null);
    setBusy(true);
    const { error: e } = await supabase.rpc("delete_my_account");
    if (e) {
      setBusy(false);
      return setError(friendly(e));
    }
    await signOutEverywhere().catch(() => undefined);
    setBusy(false);
    Alert.alert("Cuenta eliminada", "Tu cuenta y tus datos personales se eliminaron. Gracias por usar MANDO.");
  }

  return (
    <Screen edges={["top", "bottom"]}>
      <Row style={{ justifyContent: "space-between" }}>
        <Title>Mi cuenta</Title>
        <Button label="Listo" kind="secondary" onPress={() => router.back()} />
      </Row>
      <Body muted>{session?.user.email}</Body>

      <Card>
        <Kicker>Avisos</Kicker>
        <Body>Recibe en tu teléfono las alertas de tus eventos según su nivel de criticidad.</Body>
        <Button label="Activar avisos" kind="secondary" onPress={activatePush} />
        {push && <Body muted>{push}</Body>}
      </Card>

      <Card>
        <Kicker>Envíos pendientes</Kicker>
        {queue.ops.length === 0 ? (
          <Body muted>Todo lo que hiciste ya llegó al servidor.</Body>
        ) : (
          <>
            {queue.ops.map((op) => (
              <View key={op.id} style={{ gap: 4, paddingVertical: 6, borderBottomColor: c.line, borderBottomWidth: 1 }}>
                <Body>{describeOp(op)}</Body>
                {op.status === "failed" ? (
                  <Row>
                    <ErrorText>{op.lastError}</ErrorText>
                    <Button label="Quitar" kind="ghost" onPress={() => void discard(op.id)} />
                  </Row>
                ) : (
                  <Body muted>Por enviar{op.attempts ? ` · ${op.attempts} intento(s)` : ""}</Body>
                )}
              </View>
            ))}
            <Button label="Enviar ahora" kind="secondary" onPress={() => void sendNow()} />
          </>
        )}
      </Card>

      <Card>
        <Kicker>Ayuda y privacidad</Kicker>
        <Button label="Política de privacidad" kind="ghost" onPress={() => void Linking.openURL(`${WEB}/privacidad`)} />
        <Button label="Soporte" kind="ghost" onPress={() => void Linking.openURL(`${WEB}/soporte`)} />
      </Card>

      <Button label="Cerrar sesión" kind="secondary" onPress={signOut} />

      <Card style={{ borderColor: c.critical }}>
        <Kicker>Eliminar mi cuenta</Kicker>
        <Body>
          Se borran tus datos personales (nombre, foto, teléfono, correo de ingreso) y sales de todos tus equipos. Lo que
          registraste en la bitácora de un evento queda a nombre de «Cuenta eliminada», porque la bitácora no se borra.
          No se puede deshacer.
        </Body>
        {!deleting ? (
          <Button label="Eliminar mi cuenta" kind="danger" onPress={() => setDeleting(true)} />
        ) : (
          <View style={{ gap: 10 }}>
            <Body>Para confirmar, escribe ELIMINAR.</Body>
            <TextInput
              style={s.input}
              value={confirmText}
              onChangeText={setConfirmText}
              autoCapitalize="characters"
              placeholder="ELIMINAR"
              placeholderTextColor={c.line}
            />
            <ErrorText>{error}</ErrorText>
            <Button
              label="Eliminar para siempre"
              kind="danger"
              busy={busy}
              disabled={confirmText.trim().toUpperCase() !== "ELIMINAR"}
              onPress={deleteAccount}
            />
            <Button label="Cancelar" kind="ghost" onPress={() => { setDeleting(false); setConfirmText(""); }} />
          </View>
        )}
      </Card>

      <Mono style={{ color: c.line, fontSize: 12, textAlign: "center" }}>MANDO {Constants.expoConfig?.version ?? ""}</Mono>
    </Screen>
  );
}
