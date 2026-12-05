// Bitácora del evento: todo lo que pasó, con hora del servidor. No se edita ni se borra.
import { Pressable } from "react-native";
import { fetchLog } from "@mando/core/data";
import { formatTime } from "@mando/core/time";
import { Body, Card, Empty, ErrorText, Kicker, Loading, Mono, Row, Screen, Stale, Title, c, levelColor } from "@/components/ui";
import { useCached } from "@/lib/cached";
import { useEvent } from "@/lib/event";
import { reportContent } from "@/lib/report";
import { supabase } from "@/lib/supabase";

export default function Bitacora() {
  const { id, event, zone } = useEvent();
  const log = useCached(`bitacora:${id}`, () => fetchLog(supabase, id, 150), 20_000);
  return (
    <Screen onRefresh={log.refresh}>
      <Kicker>{event?.name ?? "Evento"}</Kicker>
      <Title>Bitácora</Title>
      <Body muted>Mantén presionada una entrada para reportarla.</Body>
      <Stale since={log.staleSince} zone={zone} />
      <ErrorText>{log.error}</ErrorText>
      {log.loading && !log.data ? (
        <Loading />
      ) : (log.data ?? []).length === 0 ? (
        <Empty>La bitácora está vacía.</Empty>
      ) : (
        (log.data ?? []).map((e) => (
          <Pressable key={e.id} onLongPress={() => reportContent(id, "log", String(e.id))} delayLongPress={450}>
            <Card accent={e.level ? levelColor(e.level) : undefined}>
              <Row style={{ justifyContent: "space-between" }}>
                <Mono style={{ color: c.accent, fontSize: 14 }}>{formatTime(e.at, zone)}</Mono>
                {e.actorName ? <Body muted style={{ fontSize: 13 }}>{e.actorName}</Body> : null}
              </Row>
              <Body>{e.summary}</Body>
            </Card>
          </Pressable>
        ))
      )}
    </Screen>
  );
}
