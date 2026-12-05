// Piezas de pantalla de MANDO para el teléfono: tema oscuro navy, un solo acento dorado, números en IBM Plex Mono.
import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { dark, fonts, radius, tapMin } from "@mando/core/theme";
import { formatTime } from "@mando/core/time";
import { useOnline, useQueue } from "@/lib/queue";

export const c = dark;

export function Screen({
  children,
  onRefresh,
  refreshing = false,
  scroll = true,
  edges = ["top"],
}: {
  children: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  scroll?: boolean;
  edges?: ("top" | "bottom")[];
}) {
  return (
    <SafeAreaView style={s.screen} edges={edges}>
      <SignalBar />
      {scroll ? (
        <ScrollView
          contentContainerStyle={s.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.accent} /> : undefined}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[s.content, { flex: 1 }]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

/** Franja superior: sin señal o con envíos pendientes. Si todo está al día, no aparece. */
export function SignalBar() {
  const online = useOnline();
  const queue = useQueue();
  const pending = queue.ops.filter((o) => o.status === "pending").length;
  const failed = queue.ops.filter((o) => o.status === "failed").length;
  if (online && pending === 0 && failed === 0) return null;
  const text = !online
    ? `Sin señal · ${pending ? `${pending} por enviar` : "lo que hagas se guarda y se envía al volver"}`
    : failed
      ? `${failed} no se pudo enviar · revisa en Más`
      : `Enviando ${pending}…`;
  return (
    <View style={[s.signal, !online ? s.signalOff : failed ? s.signalFail : null]}>
      <Text style={s.signalText}>{text}</Text>
    </View>
  );
}

export function Stale({ since, zone }: { since: string | null; zone?: string | null }) {
  if (!since) return null;
  return <Text style={s.stale}>Datos guardados a las {formatTime(since, zone)} · se actualizan al volver la señal</Text>;
}

export function Kicker({ children }: { children: ReactNode }) {
  return <Text style={s.kicker}>{children}</Text>;
}

export function Title({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[s.title, style]}>{children}</Text>;
}

export function Body({ children, muted, style }: { children: ReactNode; muted?: boolean; style?: StyleProp<TextStyle> }) {
  return <Text style={[s.body, muted && { color: c.inkMuted }, style]}>{children}</Text>;
}

export function Mono({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[s.mono, style]}>{children}</Text>;
}

export function Card({ children, style, accent }: { children: ReactNode; style?: StyleProp<ViewStyle>; accent?: string }) {
  return <View style={[s.card, accent ? { borderLeftColor: accent, borderLeftWidth: 4 } : null, style]}>{children}</View>;
}

type ButtonKind = "primary" | "secondary" | "danger" | "ghost";

export function Button({
  label,
  onPress,
  kind = "primary",
  disabled,
  busy,
  style,
}: {
  label: string;
  onPress: () => void;
  kind?: ButtonKind;
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const palette = {
    primary: { bg: c.accent, fg: c.accentInk, border: c.accent },
    secondary: { bg: c.surfaceRaised, fg: c.ink, border: c.line },
    danger: { bg: "transparent", fg: c.critical, border: c.critical },
    ghost: { bg: "transparent", fg: c.inkMuted, border: "transparent" },
  }[kind];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy }}
      disabled={disabled || busy}
      onPress={() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress();
      }}
      style={({ pressed }) => [
        s.button,
        { backgroundColor: palette.bg, borderColor: palette.border, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={palette.fg} /> : <Text style={[s.buttonText, { color: palette.fg }]}>{label}</Text>}
    </Pressable>
  );
}

export function Row({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: "row", alignItems: "center", gap: 10 }, style]}>{children}</View>;
}

export function Chip({ label, color }: { label: string; color?: string }) {
  return (
    <View style={[s.chip, color ? { borderColor: color } : null]}>
      <Text style={[s.chipText, color ? { color } : null]}>{label}</Text>
    </View>
  );
}

export function Loading() {
  return (
    <View style={{ paddingVertical: 48, alignItems: "center" }}>
      <ActivityIndicator color={c.accent} />
    </View>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <Text style={s.error}>{children}</Text>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <Text style={s.empty}>{children}</Text>;
}

/** Color de cada nivel de criticidad (1 informativo … 4 red flag). */
export function levelColor(level: number | null | undefined): string {
  if (level === 4) return "#ff4d6d";
  if (level === 3) return c.critical;
  if (level === 2) return c.accent;
  return "#a9cce8";
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.background },
  content: { padding: 20, paddingBottom: 48, gap: 14 },
  signal: { backgroundColor: c.surfaceRaised, paddingVertical: 6, paddingHorizontal: 16 },
  signalOff: { backgroundColor: "#5a3d0c" },
  signalFail: { backgroundColor: "#5c1f17" },
  signalText: { color: c.ink, fontFamily: fonts.bodyMedium, fontSize: 13, textAlign: "center" },
  stale: { color: c.inkMuted, fontFamily: fonts.body, fontSize: 12 },
  kicker: { color: c.accent, fontFamily: fonts.mono, fontSize: 12, letterSpacing: 2, textTransform: "uppercase" },
  title: { color: c.ink, fontFamily: fonts.displayBold, fontSize: 26, lineHeight: 32 },
  body: { color: c.ink, fontFamily: fonts.body, fontSize: 16, lineHeight: 22 },
  mono: { color: c.ink, fontFamily: fonts.mono, fontSize: 16 },
  card: { backgroundColor: c.surface, borderRadius: radius.card, borderWidth: 1, borderColor: c.line, padding: 16, gap: 8 },
  button: {
    minHeight: tapMin + 6,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    paddingHorizontal: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: { fontFamily: fonts.bodySemi, fontSize: 16 },
  chip: { borderWidth: 1, borderColor: c.line, borderRadius: radius.chip, paddingHorizontal: 10, paddingVertical: 3 },
  chipText: { color: c.inkMuted, fontFamily: fonts.bodyMedium, fontSize: 12 },
  error: { color: c.critical, fontFamily: fonts.bodyMedium, fontSize: 14 },
  empty: { color: c.inkMuted, fontFamily: fonts.body, fontSize: 15, textAlign: "center", paddingVertical: 24 },
  input: {
    backgroundColor: c.surface,
    borderColor: c.line,
    borderWidth: 1,
    borderRadius: 14,
    color: c.ink,
    fontFamily: fonts.body,
    fontSize: 17,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
});
