// Evidencias del evento: fotos, videos, notas y audios con su hora y huella. Mantén presionada una para reportarla.
import { useState } from "react";
import { Image, Pressable, TextInput, View } from "react-native";
import { fetchEvidences } from "@mando/core/data";
import { EVIDENCE_KIND_LABEL } from "@mando/core/labels";
import { formatTime } from "@mando/core/time";
import { Body, Button, Card, Empty, ErrorText, Kicker, Loading, Mono, Row, Screen, Stale, Title, c, s } from "@/components/ui";
import { useCached } from "@/lib/cached";
import { useEvent } from "@/lib/event";
import { captureWithCamera, pickFromLibrary, queueNote } from "@/lib/evidence";
import { reportContent } from "@/lib/report";
import { supabase } from "@/lib/supabase";

export default function Evidencias() {
  const { id, event, zone } = useEvent();
  const list = useCached(`evidencias:${id}`, () => fetchEvidences(supabase, id), 30_000);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const canOperate = !!event && event.role !== "viewer" && !event.blockedAt;

  const saved = (r: "ok" | "cancel" | "denied") =>
    setMsg(r === "ok" ? "Guardada. Se envía con su hora y huella." : r === "denied" ? "Activa el permiso en Ajustes → MANDO." : null);

  return (
    <Screen onRefresh={list.refresh}>
      <Kicker>{event?.name ?? "Evento"}</Kicker>
      <Title>Evidencias</Title>
      {canOperate && (
        <Card>
          <Row>
            <Button label="Cámara" onPress={async () => saved(await captureWithCamera(id, {}))} style={{ flex: 1 }} />
            <Button label="Galería" kind="secondary" onPress={async () => saved(await pickFromLibrary(id, {}))} style={{ flex: 1 }} />
          </Row>
          <TextInput style={s.input} value={note} onChangeText={setNote} placeholder="O escribe una nota" placeholderTextColor={c.inkMuted} multiline />
          <Button
            label="Guardar nota"
            kind="secondary"
            disabled={!note.trim()}
            onPress={async () => {
              await queueNote(id, note, {});
              setNote("");
              setMsg("Nota guardada.");
            }}
          />
          {msg && <Body muted>{msg}</Body>}
        </Card>
      )}
      <Body muted>Mantén presionada una evidencia para reportarla.</Body>
      <Stale since={list.staleSince} zone={zone} />
      <ErrorText>{list.error}</ErrorText>
      {list.loading && !list.data ? (
        <Loading />
      ) : (list.data ?? []).length === 0 ? (
        <Empty>Todavía no hay evidencias.</Empty>
      ) : (
        (list.data ?? []).map((e) => (
          <Pressable key={e.id} onLongPress={() => reportContent(id, "evidence", e.id)} delayLongPress={450}>
            <Card>
              <Row style={{ justifyContent: "space-between" }}>
                <Body muted>{EVIDENCE_KIND_LABEL[e.kind]}</Body>
                <Mono style={{ fontSize: 13, color: c.accent }}>{formatTime(e.capturedAt, zone)}</Mono>
              </Row>
              {e.kind === "photo" && e.url ? (
                <Image source={{ uri: e.url }} style={{ width: "100%", aspectRatio: 4 / 3, borderRadius: 14 }} resizeMode="cover" />
              ) : null}
              {e.note ? <Body>{e.note}</Body> : null}
              {e.sha256 ? (
                <View>
                  <Mono style={{ fontSize: 11, color: c.line }}>SHA-256 {e.sha256.slice(0, 16)}…</Mono>
                </View>
              ) : null}
            </Card>
          </Pressable>
        ))
      )}
    </Screen>
  );
}
