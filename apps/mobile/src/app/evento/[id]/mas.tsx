// Más: bitácora, momentos críticos, evidencias y la cuenta.
import { router } from "expo-router";
import { ROLE_LABEL } from "@mando/core/labels";
import { Body, Button, Card, Kicker, Screen, Title } from "@/components/ui";
import { useEvent } from "@/lib/event";

export default function Mas() {
  const { id, event } = useEvent();
  const go = (pathname: "/evento/[id]/bitacora" | "/evento/[id]/momentos" | "/evento/[id]/evidencias") =>
    router.push({ pathname, params: { id } });
  return (
    <Screen>
      <Kicker>{event?.name ?? "Evento"}</Kicker>
      <Title>Más</Title>
      {event && <Body muted>Tu cargo: {event.title ?? ROLE_LABEL[event.role]}</Body>}
      <Card>
        <Button label="Bitácora" kind="secondary" onPress={() => go("/evento/[id]/bitacora")} />
        <Button label="Momentos críticos" kind="secondary" onPress={() => go("/evento/[id]/momentos")} />
        <Button label="Evidencias" kind="secondary" onPress={() => go("/evento/[id]/evidencias")} />
      </Card>
      <Card>
        <Button label="Mi cuenta" kind="secondary" onPress={() => router.push("/cuenta")} />
        <Button label="Volver a Mis eventos" kind="ghost" onPress={() => router.navigate("/")} />
      </Card>
      <Body muted>La planificación, el presupuesto y los documentos del evento se trabajan en la web de MANDO.</Body>
    </Screen>
  );
}
