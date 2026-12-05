// GRABA AQUÍ: la persona dice el cambio («dame una hora más en sonido», «pasa la apertura a las 19:30»).
// El iPhone pasa la voz a texto, MANDO arma la propuesta y muestra qué se arrastra; nada cambia sin confirmar.
// Si no entiende o no hay señal, queda como nota de voz (audio + texto) en la cola de evidencias.
// La voz se procesa con el reconocimiento del propio iPhone: no se envía a ningún servicio de IA de terceros.
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import { parseVoiceCommand, type VoiceProposal } from "@mando/core/voice";
import { formatTime, wallTimeToIso } from "@mando/core/time";
import { dark, fonts } from "@mando/core/theme";
import { Body, Button, Card, ErrorText, Kicker, Mono, Row, Screen, Title, c } from "@/components/ui";
import { useEvent, useRouteWithPending } from "@/lib/event";
import { nowAndNext } from "@mando/core/route";
import { queueFile, queueNote } from "@/lib/evidence";
import { useOnline } from "@/lib/queue";
import { friendly, supabase } from "@/lib/supabase";

type Affected = { item_id: string; title: string; is_target: boolean; old_start: string; new_start: string; new_end: string };
type Preview = { requestId: string; affected: Affected[] };

const LOCALES = ["es-PE", "es-419", "es-US", "es-MX", "es-ES"];

async function pickLocale(): Promise<string> {
  try {
    const { locales } = await ExpoSpeechRecognitionModule.getSupportedLocales({});
    return LOCALES.find((l) => locales.includes(l)) ?? locales.find((l) => l.startsWith("es")) ?? "es-MX";
  } catch {
    return "es-MX";
  }
}

export default function Graba() {
  const { id, event, zone, route } = useEvent();
  const items = useRouteWithPending();
  const online = useOnline();
  const [listening, setListening] = useState(false);
  const [text, setText] = useState("");
  const [audioUri, setAudioUri] = useState<string | null>(null);
  const [proposal, setProposal] = useState<VoiceProposal | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const finalText = useRef("");

  const canOperate = !!event && event.role !== "viewer" && !event.blockedAt;
  const current = nowAndNext(items, new Date()).current;

  useSpeechRecognitionEvent("result", (e) => {
    const t = e.results[0]?.transcript ?? "";
    setText(t);
    if (e.isFinal) finalText.current = t;
  });
  useSpeechRecognitionEvent("audioend", (e) => {
    if (e.uri) setAudioUri(e.uri);
  });
  useSpeechRecognitionEvent("end", () => setListening(false));
  useSpeechRecognitionEvent("error", (e) => {
    setListening(false);
    if (e.error !== "aborted" && e.error !== "no-speech") setError("No alcancé a escucharte. Intenta de nuevo.");
  });

  // Al terminar de grabar: ¿es un cambio de la hoja de ruta?
  useEffect(() => {
    if (listening || !text) return;
    const said = finalText.current || text;
    setProposal(parseVoiceCommand(said, items.map((i) => ({ id: i.id, title: i.title, areaName: i.areaName, status: i.status })), current?.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listening]);

  function reset() {
    setText("");
    finalText.current = "";
    setAudioUri(null);
    setProposal(null);
    setPreview(null);
    setError(null);
  }

  async function toggle() {
    if (listening) {
      ExpoSpeechRecognitionModule.stop();
      return;
    }
    reset();
    setDone(null);
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!perm.granted) return setError("Activa el micrófono y el reconocimiento de voz en Ajustes → MANDO.");
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    const lang = await pickLocale();
    ExpoSpeechRecognitionModule.start({
      lang,
      interimResults: true,
      continuous: true,
      addsPunctuation: false,
      recordingOptions: { persist: true },
    });
    setListening(true);
  }

  async function askPreview() {
    if (!proposal) return;
    setError(null);
    setBusy(true);
    const item = items.find((i) => i.id === proposal.itemId);
    const newStart = proposal.at && item ? wallTimeToIso(proposal.at, item.currentStart, zone) : null;
    const { data, error: e } = await supabase.rpc("request_change", {
      p_item: proposal.itemId,
      p_kind: proposal.kind,
      p_delta_minutes: newStart ? null : proposal.minutes,
      p_new_start: newStart,
      p_reason: null,
      p_raw_input: finalText.current || text,
      p_channel: "voice",
    });
    setBusy(false);
    if (e) return setError(friendly(e));
    const r = data as { request_id: string; affected: Affected[] };
    setPreview({ requestId: r.request_id, affected: r.affected ?? [] });
  }

  async function confirm() {
    if (!preview) return;
    setBusy(true);
    const { error: e } = await supabase.rpc("confirm_change", { p_request: preview.requestId });
    setBusy(false);
    if (e) return setError(friendly(e));
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setDone("Cambio aplicado. Ya lo ve todo el equipo.");
    reset();
    void route.refresh();
  }

  async function saveAsNote() {
    setBusy(true);
    const said = (finalText.current || text).trim();
    try {
      if (audioUri) {
        const ext = audioUri.split(".").pop()?.toLowerCase() ?? "wav";
        await queueFile(id, audioUri, ext === "caf" ? "audio/x-caf" : "audio/wav", `nota-de-voz.${ext}`, {
          note: said || null,
          routeItemId: current?.id ?? null,
        });
      } else if (said) {
        await queueNote(id, said, { routeItemId: current?.id ?? null });
      }
      setDone(online ? "Nota de voz guardada en la bitácora." : "Nota de voz guardada. Se envía cuando vuelva la señal.");
      reset();
    } catch (e) {
      setError(friendly(e));
    } finally {
      setBusy(false);
    }
  }

  if (!canOperate) {
    return (
      <Screen>
        <Title>GRABA AQUÍ</Title>
        <Body muted>Solo el equipo de producción graba cambios y notas de voz en este evento.</Body>
      </Screen>
    );
  }

  return (
    <Screen>
      <Kicker>{event?.name}</Kicker>
      <Title>GRABA AQUÍ</Title>
      <Body muted>Di el cambio con tu voz. Ejemplos: «dame media hora más en montaje», «pasa la apertura a las 19:30».</Body>

      <View style={{ alignItems: "center", paddingVertical: 18 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={listening ? "Detener grabación" : "Grabar"}
          onPress={toggle}
          style={({ pressed }) => ({
            width: 168,
            height: 168,
            borderRadius: 84,
            backgroundColor: dark.record,
            alignItems: "center",
            justifyContent: "center",
            borderWidth: listening ? 8 : 4,
            borderColor: listening ? "#ffb3b3" : "#7a1414",
            transform: [{ scale: pressed ? 0.96 : 1 }],
          })}
        >
          <Text style={{ color: "#fff", fontFamily: fonts.displayBold, fontSize: 22, textAlign: "center" }}>
            {listening ? "DETENER" : "GRABA\nAQUÍ"}
          </Text>
        </Pressable>
        <Body muted style={{ marginTop: 10 }}>{listening ? "Escuchando… toca para terminar" : "Toca para hablar"}</Body>
      </View>

      {done && (
        <Card accent={c.ok}>
          <Body>{done}</Body>
        </Card>
      )}
      <ErrorText>{error}</ErrorText>

      {!!text && (
        <Card>
          <Kicker>Lo que escuché</Kicker>
          <Body>«{text}»</Body>
        </Card>
      )}

      {!listening && !!text && proposal && !preview && (
        <Card accent={c.accent}>
          <Kicker>Propuesta</Kicker>
          <Title style={{ fontSize: 20 }}>{proposal.summary}</Title>
          {online ? (
            <Button label="Ver qué cambia" onPress={askPreview} busy={busy} />
          ) : (
            <Body muted>Los cambios de horario necesitan señal. Puedes guardarlo como nota de voz.</Body>
          )}
          <Button label="Guardar como nota de voz" kind="secondary" onPress={saveAsNote} disabled={busy} />
          <Button label="Descartar" kind="ghost" onPress={reset} />
        </Card>
      )}

      {!listening && !!text && !proposal && (
        <Card>
          <Body muted>No es un cambio de horario que reconozca. ¿Lo guardo como nota de voz en la bitácora?</Body>
          <Button label="Guardar como nota de voz" onPress={saveAsNote} busy={busy} />
          <Button label="Descartar" kind="ghost" onPress={reset} />
        </Card>
      )}

      {preview && (
        <Card accent={c.accent}>
          <Kicker>Qué cambia</Kicker>
          {preview.affected.length === 0 && <Body muted>No cambia ninguna hora.</Body>}
          {preview.affected.map((a) => (
            <Row key={a.item_id} style={{ justifyContent: "space-between" }}>
              <Body style={{ flex: 1, fontWeight: a.is_target ? "600" : "400" }}>{a.title}</Body>
              <Mono style={{ fontSize: 14 }}>
                {formatTime(a.old_start, zone)} → <Text style={{ color: c.accent }}>{formatTime(a.new_start, zone)}</Text>
              </Mono>
            </Row>
          ))}
          <Button label="Confirmar cambio" onPress={confirm} busy={busy} />
          <Button label="Cancelar" kind="ghost" onPress={reset} />
        </Card>
      )}
    </Screen>
  );
}
