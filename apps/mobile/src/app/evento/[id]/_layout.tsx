// Pestañas del evento: Hoy · Hoja de ruta · GRABA AQUÍ · Alertas · Más.
import { Text, View, type ColorValue } from "react-native";
import { Tabs } from "expo-router/js-tabs";
import { useLocalSearchParams } from "expo-router";
import { dark, fonts } from "@mando/core/theme";
import { EventProvider } from "@/lib/event";

function Icon({ glyph, color, big }: { glyph: string; color: ColorValue; big?: boolean }) {
  if (big) {
    return (
      <View
        style={{
          width: 58,
          height: 58,
          borderRadius: 29,
          backgroundColor: dark.record,
          alignItems: "center",
          justifyContent: "center",
          marginTop: -18,
          borderWidth: 3,
          borderColor: dark.background,
        }}
      >
        <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: "#fff" }} />
      </View>
    );
  }
  return <Text style={{ color, fontSize: 20, fontFamily: fonts.mono }}>{glyph}</Text>;
}

export default function EventLayout() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <EventProvider id={id}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarStyle: { backgroundColor: dark.surface, borderTopColor: dark.line, height: 88, paddingTop: 6 },
          tabBarActiveTintColor: dark.accent,
          tabBarInactiveTintColor: dark.inkMuted,
          tabBarLabelStyle: { fontFamily: fonts.bodyMedium, fontSize: 11 },
          sceneStyle: { backgroundColor: dark.background },
        }}
      >
        <Tabs.Screen name="index" options={{ title: "Hoy", tabBarIcon: ({ color }) => <Icon glyph="◉" color={color} /> }} />
        <Tabs.Screen name="ruta" options={{ title: "Hoja de ruta", tabBarIcon: ({ color }) => <Icon glyph="≡" color={color} /> }} />
        <Tabs.Screen
          name="graba"
          options={{ title: "GRABA AQUÍ", tabBarIcon: ({ color }) => <Icon glyph="●" color={color} big />, tabBarActiveTintColor: dark.record }}
        />
        <Tabs.Screen name="alertas" options={{ title: "Alertas", tabBarIcon: ({ color }) => <Icon glyph="▲" color={color} /> }} />
        <Tabs.Screen name="mas" options={{ title: "Más", tabBarIcon: ({ color }) => <Icon glyph="⋯" color={color} /> }} />
        <Tabs.Screen name="bitacora" options={{ href: null }} />
        <Tabs.Screen name="momentos" options={{ href: null }} />
        <Tabs.Screen name="momento" options={{ href: null }} />
        <Tabs.Screen name="evidencias" options={{ href: null }} />
      </Tabs>
    </EventProvider>
  );
}
