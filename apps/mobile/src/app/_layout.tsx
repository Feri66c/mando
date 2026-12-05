import { useEffect } from "react";
import { Stack, router } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import * as Notifications from "expo-notifications";
import { useFonts, SpaceGrotesk_600SemiBold, SpaceGrotesk_700Bold } from "@expo-google-fonts/space-grotesk";
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from "@expo-google-fonts/inter";
import { IBMPlexMono_500Medium } from "@expo-google-fonts/ibm-plex-mono";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { dark } from "@mando/core/theme";
import { SessionProvider, useSession } from "@/lib/session";
import { startQueue } from "@/lib/queue";
import { registerPush } from "@/lib/push";

void SplashScreen.preventAutoHideAsync();

function Navigator() {
  const { session, ready } = useSession();
  const [fontsLoaded] = useFonts({
    SpaceGrotesk_600SemiBold,
    SpaceGrotesk_700Bold,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    IBMPlexMono_500Medium,
  });

  useEffect(() => {
    if (ready && fontsLoaded) void SplashScreen.hideAsync();
  }, [ready, fontsLoaded]);

  useEffect(() => {
    startQueue();
  }, []);

  // Con sesión: registra el teléfono para avisos (solo pregunta la primera vez).
  useEffect(() => {
    if (session) void registerPush(true);
  }, [session]);

  // Tocar un aviso abre las alertas de ese evento.
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const eventId = response.notification.request.content.data?.event_id;
      if (typeof eventId === "string") router.push({ pathname: "/evento/[id]/alertas", params: { id: eventId } });
    });
    return () => sub.remove();
  }, []);

  if (!ready || !fontsLoaded) return null;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: dark.background } }}>
      <Stack.Protected guard={!!session}>
        <Stack.Screen name="index" />
        <Stack.Screen name="evento/[id]" />
        <Stack.Screen name="cuenta" options={{ presentation: "modal" }} />
      </Stack.Protected>
      <Stack.Protected guard={!session}>
        <Stack.Screen name="ingresar" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: dark.background }}>
      <SafeAreaProvider>
        <SessionProvider>
          <StatusBar style="light" />
          <Navigator />
        </SessionProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
