// Una actividad de la hoja de ruta con sus botones «Empezó» y «Terminó». La marca entra a la cola:
// se ve al instante y se envía en cuanto hay señal, con la hora real del teléfono.
import { View } from "react-native";
import * as Haptics from "expo-haptics";
import type { RouteItem } from "@mando/core/data";
import { ITEM_STATUS_LABEL } from "@mando/core/labels";
import { formatLateness, minutesLate } from "@mando/core/route";
import { formatTime } from "@mando/core/time";
import { Body, Button, Card, Chip, Mono, Row, Title, c } from "./ui";
import { addToQueue } from "@/lib/queue";

const STATUS_COLOR: Record<string, string> = {
  pending: c.inkMuted,
  in_progress: c.accent,
  done: c.ok,
  at_risk: c.critical,
  moved: c.inkMuted,
  cancelled: c.inkMuted,
};

export function RouteItemCard({
  item,
  eventId,
  zone,
  canOperate,
  big,
}: {
  item: RouteItem;
  eventId: string;
  zone: string | null;
  canOperate: boolean;
  big?: boolean;
}) {
  const now = new Date();
  const late = item.actualStart ? minutesLate(item.currentStart, item.actualStart, now) : item.status === "pending" ? minutesLate(item.currentStart, null, now) : 0;
  const lateText = late > 0 ? formatLateness(late) : null;
  const closed = item.status === "done" || item.status === "cancelled";

  function mark(action: "start" | "finish") {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    void addToQueue(eventId, { kind: "mark", itemId: item.id, itemTitle: item.title, action, occurredAt: new Date().toISOString() });
  }

  return (
    <Card accent={STATUS_COLOR[item.status]}>
      <Row style={{ justifyContent: "space-between" }}>
        <Mono style={{ fontSize: big ? 22 : 16, color: c.accent }}>
          {formatTime(item.currentStart, zone)}–{formatTime(item.currentEnd, zone)}
        </Mono>
        <Chip label={ITEM_STATUS_LABEL[item.status]} color={STATUS_COLOR[item.status]} />
      </Row>
      <Title style={{ fontSize: big ? 24 : 18, lineHeight: big ? 30 : 24 }}>
        {item.isMilestone ? "◆ " : ""}
        {item.title}
      </Title>
      <View style={{ gap: 2 }}>
        {item.areaName ? <Body muted>{item.areaName}{item.ownerName ? ` · ${item.ownerName}` : ""}</Body> : null}
        {item.providerName ? <Body muted>Proveedor: {item.providerName}</Body> : null}
        {lateText && !closed ? <Body style={{ color: c.critical }}>{lateText}</Body> : null}
        {item.actualStart ? <Body muted>Empezó {formatTime(item.actualStart, zone)}{item.actualEnd ? ` · terminó ${formatTime(item.actualEnd, zone)}` : ""}</Body> : null}
      </View>
      {canOperate && !closed && (
        <Row>
          {!item.actualStart && <Button label="Empezó" onPress={() => mark("start")} style={{ flex: 1 }} />}
          <Button label="Terminó" kind={item.actualStart ? "primary" : "secondary"} onPress={() => mark("finish")} style={{ flex: 1 }} />
        </Row>
      )}
    </Card>
  );
}
