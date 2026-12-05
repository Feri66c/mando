// Hoy (Modo En Vivo): reloj grande, lo que pasa ahora y lo que sigue. Un toque para marcar.
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { router } from "expo-router";
import { nowAndNext } from "@mando/core/route";
import { EVENT_PHASE_LABEL } from "@mando/core/labels";
import { formatDate, formatTime, zoneLabel } from "@mando/core/time";
import { fonts } from "@mando/core/theme";
import { Body, Button, Card, Empty, ErrorText, Kicker, Loading, Row, Screen, Stale, Title, c } from "@/components/ui";
import { RouteItemCard } from "@/components/route-item";
import { useEvent, useRouteWithPending } from "@/lib/event";
import { captureWithCamera } from "@/lib/evidence";

export default function Hoy() {
  const { id, event, route, zone } = useEvent();
  const items = useRouteWithPending();
  const [now, setNow] = useState(new Date());
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const { current, next } = nowAndNext(items, now);
  const canOperate = !!event && event.role !== "viewer" && !event.blockedAt;
  const done = items.filter((i) => i.status === "done").length;

  async function photo() {
    const r = await captureWithCamera(id, { routeItemId: current?.id ?? null });
    setMsg(r === "ok" ? "Foto guardada. Se envía con su hora y su huella." : r === "denied" ? "Activa la cámara en Ajustes → MANDO." : null);
  }

  return (
    <Screen onRefresh={route.refresh}>
      <Row style={{ justifyContent: "space-between" }}>
        <Button label="‹ Mis eventos" kind="ghost" onPress={() => router.navigate("/")} style={{ paddingHorizontal: 0 }} />
        {event ? <Kicker>{EVENT_PHASE_LABEL[event.phase]}</Kicker> : null}
      </Row>
      <Title>{event?.name ?? "Evento"}</Title>
      <View style={{ alignItems: "center", paddingVertical: 8 }}>
        <Text style={{ color: c.accent, fontFamily: fonts.mono, fontSize: 64, letterSpacing: 2 }}>
          {formatTime(now.toISOString(), zone)}
        </Text>
        <Body muted>
          {formatDate(now.toISOString(), zone)} · {zoneLabel(zone)}
        </Body>
        {items.length > 0 && <Body muted>{done} de {items.length} actividades listas</Body>}
      </View>
      <Stale since={route.staleSince} zone={zone} />
      <ErrorText>{route.error}</ErrorText>

      {route.loading && !route.data ? (
        <Loading />
      ) : items.length === 0 ? (
        <Empty>Este evento todavía no tiene hoja de ruta.</Empty>
      ) : (
        <>
          <Kicker>Ahora</Kicker>
          {current ? (
            <RouteItemCard item={current} eventId={id} zone={zone} canOperate={canOperate} big />
          ) : (
            <Card>
              <Body muted>Nada en curso en este momento.</Body>
            </Card>
          )}
          <Kicker>Sigue</Kicker>
          {next ? (
            <RouteItemCard item={next} eventId={id} zone={zone} canOperate={canOperate} />
          ) : (
            <Card>
              <Body muted>No hay más actividades pendientes.</Body>
            </Card>
          )}
        </>
      )}

      {canOperate && (
        <Card>
          <Kicker>Evidencia rápida</Kicker>
          <Body muted>Toma una foto o video: queda con hora del servidor y huella, aunque no haya señal.</Body>
          <Button label="Tomar foto o video" kind="secondary" onPress={photo} />
          {msg && <Body muted>{msg}</Body>}
        </Card>
      )}
    </Screen>
  );
}
