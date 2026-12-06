// Hoja de ruta completa, en orden. Los cambios de horario se piden con GRABA AQUÍ (vista previa y confirmación).
import { Fragment } from "react";
import { Body, Empty, ErrorText, Kicker, Loading, Screen, Stale, Title } from "@/components/ui";
import { RouteItemCard } from "@/components/route-item";
import { useEvent, useRouteWithPending } from "@/lib/event";
import { formatDay } from "@mando/core/time";

export default function Ruta() {
  const { id, event, route, zone } = useEvent();
  const items = [...useRouteWithPending()].sort((a, b) => a.currentStart.localeCompare(b.currentStart));
  const canOperate = !!event && event.role !== "viewer" && !event.blockedAt;
  let lastDay = "";
  return (
    <Screen onRefresh={route.refresh}>
      <Kicker>{event?.name ?? "Evento"}</Kicker>
      <Title>Hoja de ruta</Title>
      <Body muted>Para mover o alargar una actividad, usa GRABA AQUÍ y dilo con tu voz.</Body>
      <Stale since={route.staleSince} zone={zone} />
      <ErrorText>{route.error}</ErrorText>
      {route.loading && !route.data ? (
        <Loading />
      ) : items.length === 0 ? (
        <Empty>Este evento todavía no tiene hoja de ruta.</Empty>
      ) : (
        items.map((item) => {
          const day = formatDay(item.currentStart, zone);
          const header = day !== lastDay ? day : null;
          lastDay = day;
          return (
            <Fragment key={item.id}>
              {header && <Kicker>{header}</Kicker>}
              <RouteItemCard item={item} eventId={id} zone={zone} canOperate={canOperate} />
            </Fragment>
          );
        })
      )}
    </Screen>
  );
}
