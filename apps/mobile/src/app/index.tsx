// «Mis eventos»: los eventos donde la persona está en el equipo. Toca uno para entrar a operarlo.
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { fetchMyEvents, type MyEvent } from "@mando/core/data";
import { EVENT_PHASE_LABEL, ROLE_LABEL } from "@mando/core/labels";
import { formatEventRange } from "@mando/core/time";
import { Body, Button, Card, Chip, Empty, ErrorText, Kicker, Loading, Row, Screen, Stale, Title, c } from "@/components/ui";
import { useCached } from "@/lib/cached";
import { useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";

const PHASE_COLOR: Record<MyEvent["phase"], string> = {
  en_vivo: "#3fa37a",
  listo: c.accent,
  planificacion: c.inkMuted,
  cerrado: c.inkMuted,
  bloqueado: c.critical,
  papelera: c.inkMuted,
};

export default function MisEventos() {
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const events = useCached(userId ? `mis-eventos:${userId}` : null, async () => {
    await supabase.rpc("claim_invitations");
    return fetchMyEvents(supabase, userId!);
  });
  const visible = (events.data ?? []).filter((e) => !e.archivedAt && !e.hiddenAt);

  return (
    <Screen onRefresh={events.refresh}>
      <Row style={{ justifyContent: "space-between" }}>
        <View style={{ flex: 1, gap: 4 }}>
          <Kicker>MANDO</Kicker>
          <Title>Mis eventos</Title>
        </View>
        <Button label="Mi cuenta" kind="secondary" onPress={() => router.push("/cuenta")} />
      </Row>
      <Stale since={events.staleSince} />
      <ErrorText>{events.error}</ErrorText>
      {events.loading && !events.data ? (
        <Loading />
      ) : visible.length === 0 ? (
        <Empty>Todavía no tienes eventos. Cuando la productora te invite, aparecerán aquí.</Empty>
      ) : (
        visible.map((e) => (
          <Pressable
            key={e.id}
            accessibilityRole="button"
            onPress={() => router.push({ pathname: "/evento/[id]", params: { id: e.id } })}
            style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
          >
            <Card accent={PHASE_COLOR[e.phase]}>
              <Row style={{ flexWrap: "wrap" }}>
                <Chip label={EVENT_PHASE_LABEL[e.phase]} color={PHASE_COLOR[e.phase]} />
                <Chip label={e.title ?? ROLE_LABEL[e.role]} />
              </Row>
              <Title style={{ fontSize: 21, lineHeight: 26 }}>{e.name}</Title>
              <Body muted>{formatEventRange(e.startsAt, e.endsAt, e.timezone)}</Body>
              {e.venueName ? <Body muted>{e.venueName}</Body> : null}
              {e.blockedAt ? <ErrorText>Bloqueado por la producción{e.blockedNote ? `: ${e.blockedNote}` : ""}.</ErrorText> : null}
            </Card>
          </Pressable>
        ))
      )}
    </Screen>
  );
}
