// Ingreso por invitación (decisión 7): correo → código de 6 dígitos. Sin contraseñas.
// «Tengo usuario y contraseña» queda para la cuenta demo (revisión de Apple) y las pruebas.
import { useState } from "react";
import { KeyboardAvoidingView, Platform, Text, TextInput, View } from "react-native";
import { Body, Button, ErrorText, Kicker, Screen, Title, c, s } from "@/components/ui";
import { supabase, supabaseReady } from "@/lib/supabase";
import { afterSignIn } from "@/lib/session";
import { fonts } from "@mando/core/theme";

type Step = "email" | "code" | "password";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Ingresar() {
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const clean = email.trim().toLowerCase();

  async function sendCode() {
    setError(null);
    if (!EMAIL.test(clean)) return setError("Escribe un correo válido.");
    setBusy(true);
    const { data: invited } = await supabase.rpc("invitation_pending", { p_email: clean });
    const { error: e } = await supabase.auth.signInWithOtp({ email: clean, options: { shouldCreateUser: invited === true } });
    setBusy(false);
    if (e) {
      const tooMany = e.status === 429 || /rate/i.test(e.message);
      return setError(
        tooMany
          ? "Pediste muchos códigos seguidos. Espera un minuto y vuelve a intentar."
          : /network|fetch/i.test(e.message)
            ? "Sin señal. Conéctate para pedir tu código."
            : "No encontramos una invitación para ese correo. Revisa que esté bien escrito.",
      );
    }
    setNotice(`Te mandamos un código de 6 dígitos a ${clean}.`);
    setStep("code");
  }

  async function verify() {
    setError(null);
    const token = code.replace(/\D/g, "");
    if (token.length !== 6) return setError("El código tiene 6 dígitos.");
    setBusy(true);
    const { error: e } = await supabase.auth.verifyOtp({ email: clean, token, type: "email" });
    if (!e) await afterSignIn();
    setBusy(false);
    if (e) setError("El código no es correcto o ya venció. Pide uno nuevo.");
  }

  async function withPassword() {
    setError(null);
    if (!EMAIL.test(clean) || !password) return setError("Escribe tu correo y tu contraseña.");
    setBusy(true);
    const { error: e } = await supabase.auth.signInWithPassword({ email: clean, password });
    if (!e) await afterSignIn();
    setBusy(false);
    if (e) setError("Correo o contraseña incorrectos.");
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.background }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen edges={["top", "bottom"]}>
        <View style={{ marginTop: 48, gap: 10 }}>
          <Text style={{ color: c.accent, fontFamily: fonts.displayBold, fontSize: 44, letterSpacing: 6 }}>MANDO</Text>
          <Kicker>Control de eventos en vivo</Kicker>
        </View>

        {!supabaseReady && <ErrorText>Esta versión de la app no tiene la conexión configurada.</ErrorText>}

        {step === "email" && (
          <View style={{ gap: 14, marginTop: 24 }}>
            <Title>Ingresa con tu correo</Title>
            <Body muted>Solo entran personas invitadas por la productora. Te mandamos un código de 6 dígitos.</Body>
            <TextInput
              style={s.input}
              value={email}
              onChangeText={setEmail}
              placeholder="tu@correo.com"
              placeholderTextColor={c.inkMuted}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              textContentType="emailAddress"
              returnKeyType="send"
              onSubmitEditing={sendCode}
            />
            <ErrorText>{error}</ErrorText>
            <Button label="Enviarme el código" onPress={sendCode} busy={busy} />
            <Button label="Tengo usuario y contraseña" kind="ghost" onPress={() => { setError(null); setStep("password"); }} />
          </View>
        )}

        {step === "code" && (
          <View style={{ gap: 14, marginTop: 24 }}>
            <Title>Escribe tu código</Title>
            {notice && <Body muted>{notice}</Body>}
            <TextInput
              style={[s.input, { fontFamily: fonts.mono, fontSize: 30, letterSpacing: 10, textAlign: "center" }]}
              value={code}
              onChangeText={(t) => setCode(t.replace(/\D/g, "").slice(0, 6))}
              placeholder="000000"
              placeholderTextColor={c.line}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
              maxLength={6}
              autoFocus
            />
            <ErrorText>{error}</ErrorText>
            <Button label="Entrar" onPress={verify} busy={busy} disabled={code.length !== 6} />
            <Button label="Pedir otro código" kind="secondary" onPress={sendCode} disabled={busy} />
            <Button label="Usar otro correo" kind="ghost" onPress={() => { setCode(""); setStep("email"); }} />
          </View>
        )}

        {step === "password" && (
          <View style={{ gap: 14, marginTop: 24 }}>
            <Title>Usuario y contraseña</Title>
            <TextInput
              style={s.input}
              value={email}
              onChangeText={setEmail}
              placeholder="Correo"
              placeholderTextColor={c.inkMuted}
              autoCapitalize="none"
              keyboardType="email-address"
              textContentType="username"
            />
            <TextInput
              style={s.input}
              value={password}
              onChangeText={setPassword}
              placeholder="Contraseña"
              placeholderTextColor={c.inkMuted}
              secureTextEntry
              textContentType="password"
              onSubmitEditing={withPassword}
            />
            <ErrorText>{error}</ErrorText>
            <Button label="Entrar" onPress={withPassword} busy={busy} />
            <Button label="Volver al ingreso con código" kind="ghost" onPress={() => setStep("email")} />
          </View>
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}
