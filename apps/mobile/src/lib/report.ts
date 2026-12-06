// Reportar contenido (guía 1.2 de Apple): una foto, nota o entrada de bitácora va a la producción como alerta.
import { Alert } from "react-native";
import { friendly, supabase } from "./supabase";

export function reportContent(eventId: string, kind: "evidence" | "log", ref: string) {
  const send = async (reason: string) => {
    const { error } = await supabase.rpc("report_content", { p_event: eventId, p_kind: kind, p_ref: ref, p_reason: reason });
    Alert.alert(error ? "No se pudo reportar" : "Reporte enviado", error ? friendly(error) : "La producción del evento lo revisará.");
  };
  Alert.alert("Reportar contenido", "¿Por qué lo reportas? La producción del evento lo revisará.", [
    { text: "Es inapropiado u ofensivo", onPress: () => void send("Inapropiado u ofensivo") },
    { text: "Muestra datos personales", onPress: () => void send("Muestra datos personales") },
    { text: "Es falso o no corresponde", onPress: () => void send("Falso o no corresponde") },
    { text: "Cancelar", style: "cancel" },
  ]);
}
