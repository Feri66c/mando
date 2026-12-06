// Un momento crítico: preguntas para responder (se guardan sin señal) y compromisos del proveedor.
import { useState } from "react";
import { TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { fetchMomentDetail } from "@mando/core/data";
import { COMMITMENT_OUTCOME_LABEL, MOMENT_STATUS_LABEL } from "@mando/core/labels";
import { Body, Button, Card, Empty, ErrorText, Kicker, Loading, Screen, Stale, Title, c, s } from "@/components/ui";
import { useCached } from "@/lib/cached";
import { useEvent } from "@/lib/event";
import { addToQueue, useQueue } from "@/lib/queue";
import { captureWithCamera } from "@/lib/evidence";
import { supabase } from "@/lib/supabase";

export default function Momento() {
  const { id, event, zone } = useEvent();
  const { m } = useLocalSearchParams<{ m: string }>();
  const detail = useCached(m ? `momento:${m}` : null, () => fetchMomentDetail(supabase, id, m!));
  const queue = useQueue();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const canOperate = !!event && event.role !== "viewer" && !event.blockedAt;
  const queued = new Map(
    queue.ops.flatMap((o) => (o.payload.kind === "answer" ? [[o.payload.checkId, o.payload.answer] as const] : [])),
  );

  return (
    <Screen onRefresh={detail.refresh}>
      <Button label="‹ Momentos" kind="ghost" onPress={() => router.navigate({ pathname: "/evento/[id]/momentos", params: { id } })} style={{ alignSelf: "flex-start", paddingHorizontal: 0 }} />
      <Stale since={detail.staleSince} zone={zone} />
      <ErrorText>{detail.error}</ErrorText>
      {detail.loading && !detail.data ? (
        <Loading />
      ) : !detail.data ? (
        <Empty>No encontramos este momento.</Empty>
      ) : (
        <>
          <Kicker>{MOMENT_STATUS_LABEL[detail.data.moment.status]}</Kicker>
          <Title>{detail.data.moment.title}</Title>
          {detail.data.checks.map((q) => {
            const answer = queued.get(q.id) ?? q.answer;
            return (
              <Card key={q.id}>
                <Body>{q.question}</Body>
                {answer ? (
                  <Body style={{ color: c.accent }}>{answer}{queued.has(q.id) ? " (por enviar)" : ""}</Body>
                ) : canOperate ? (
                  <View style={{ gap: 8 }}>
                    <TextInput
                      style={s.input}
                      value={drafts[q.id] ?? ""}
                      onChangeText={(t) => setDrafts((d) => ({ ...d, [q.id]: t }))}
                      placeholder="Tu respuesta"
                      placeholderTextColor={c.inkMuted}
                      multiline
                    />
                    <Button
                      label="Guardar respuesta"
                      kind="secondary"
                      disabled={!drafts[q.id]?.trim()}
                      onPress={() => void addToQueue(id, { kind: "answer", checkId: q.id, question: q.question, answer: drafts[q.id].trim() })}
                    />
                  </View>
                ) : (
                  <Body muted>Sin respuesta.</Body>
                )}
              </Card>
            );
          })}
          {detail.data.commitments.length > 0 && <Kicker>Compromisos del proveedor</Kicker>}
          {detail.data.commitments.map((k) => (
            <Card key={k.id}>
              <Body>{k.label}: {k.promised}</Body>
              {k.outcome ? <Body muted>{COMMITMENT_OUTCOME_LABEL[k.outcome]}{k.found ? ` · ${k.found}` : ""}</Body> : <Body muted>Por verificar</Body>}
            </Card>
          ))}
          {canOperate && (
            <Button label="Tomar foto de evidencia" kind="secondary" onPress={() => void captureWithCamera(id, { momentId: m, routeItemId: detail.data?.moment.routeItemId })} />
          )}
        </>
      )}
    </Screen>
  );
}
