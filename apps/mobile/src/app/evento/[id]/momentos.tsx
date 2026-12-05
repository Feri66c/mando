// Momentos críticos: abiertos primero. Toca uno para responder sus preguntas.
import { Pressable } from "react-native";
import { router } from "expo-router";
import { fetchMoments } from "@mando/core/data";
import { MOMENT_STATUS_LABEL } from "@mando/core/labels";
import { Body, Card, Chip, Empty, ErrorText, Kicker, Loading, Row, Screen, Stale, Title, levelColor } from "@/components/ui";
import { useCached } from "@/lib/cached";
import { useEvent } from "@/lib/event";
import { supabase } from "@/lib/supabase";

export default function Momentos() {
  const { id, event, zone } = useEvent();
  const moments = useCached(`momentos:${id}`, () => fetchMoments(supabase, id));
  return (
    <Screen onRefresh={moments.refresh}>
      <Kicker>{event?.name ?? "Evento"}</Kicker>
      <Title>Momentos críticos</Title>
      <Stale since={moments.staleSince} zone={zone} />
      <ErrorText>{moments.error}</ErrorText>
      {moments.loading && !moments.data ? (
        <Loading />
      ) : (moments.data ?? []).length === 0 ? (
        <Empty>Este evento no tiene momentos críticos.</Empty>
      ) : (
        (moments.data ?? []).map((m) => (
          <Pressable key={m.id} onPress={() => router.push({ pathname: "/evento/[id]/momento", params: { id, m: m.id } })}>
            <Card accent={levelColor(m.level)}>
              <Row>
                <Chip label={MOMENT_STATUS_LABEL[m.status]} color={m.status === "open" ? levelColor(3) : undefined} />
              </Row>
              <Title style={{ fontSize: 18, lineHeight: 24 }}>{m.title}</Title>
              {m.routeItemTitle ? <Body muted>{m.routeItemTitle}</Body> : null}
            </Card>
          </Pressable>
        ))
      )}
    </Screen>
  );
}
