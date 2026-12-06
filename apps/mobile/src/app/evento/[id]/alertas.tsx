// Alertas del evento: abiertas primero, por nivel. Los avisos push llegan según la escala de criticidad.
import { fetchAlerts } from "@mando/core/data";
import { ALERT_STATUS_LABEL } from "@mando/core/labels";
import { formatTime } from "@mando/core/time";
import { Body, Card, Chip, Empty, ErrorText, Kicker, Loading, Row, Screen, Stale, Title, levelColor } from "@/components/ui";
import { useCached } from "@/lib/cached";
import { useEvent } from "@/lib/event";
import { supabase } from "@/lib/supabase";

const LEVEL_NAME: Record<number, string> = { 1: "Informativo", 2: "Atención", 3: "Crítico", 4: "Red Flag" };

export default function Alertas() {
  const { id, event, zone } = useEvent();
  const alerts = useCached(`alertas:${id}`, () => fetchAlerts(supabase, id), 20_000);
  const open = (alerts.data ?? []).filter((a) => a.status !== "resolved");
  const closed = (alerts.data ?? []).filter((a) => a.status === "resolved").slice(0, 20);
  return (
    <Screen onRefresh={alerts.refresh}>
      <Kicker>{event?.name ?? "Evento"}</Kicker>
      <Title>Alertas</Title>
      <Stale since={alerts.staleSince} zone={zone} />
      <ErrorText>{alerts.error}</ErrorText>
      {alerts.loading && !alerts.data ? (
        <Loading />
      ) : open.length === 0 ? (
        <Empty>Sin alertas abiertas. Todo en orden.</Empty>
      ) : (
        open.map((a) => (
          <Card key={a.id} accent={levelColor(a.level)}>
            <Row style={{ justifyContent: "space-between" }}>
              <Chip label={LEVEL_NAME[a.level] ?? `Nivel ${a.level}`} color={levelColor(a.level)} />
              <Body muted>{formatTime(a.raisedAt, zone)}</Body>
            </Row>
            <Title style={{ fontSize: 18, lineHeight: 24 }}>{a.title}</Title>
            {a.detail ? <Body muted>{a.detail}</Body> : null}
            <Body muted>{ALERT_STATUS_LABEL[a.status]}</Body>
          </Card>
        ))
      )}
      {closed.length > 0 && <Kicker>Resueltas</Kicker>}
      {closed.map((a) => (
        <Card key={a.id}>
          <Body>{a.title}</Body>
          <Body muted>Resuelta {a.resolvedAt ? formatTime(a.resolvedAt, zone) : ""}</Body>
        </Card>
      ))}
    </Screen>
  );
}
