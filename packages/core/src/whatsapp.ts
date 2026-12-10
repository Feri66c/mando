// WhatsApp (decisión 158): números en formato internacional. Perú por defecto.
// Igual que public._whatsapp_phone en la base: «987 654 321» → «+51987654321».

export function normalizePhone(input: string): string | null {
  let digits = String(input ?? "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 9 && digits.startsWith("9")) digits = `51${digits}`;
  if (digits.length < 8 || digits.length > 15) return null;
  return `+${digits}`;
}

/** «+51987654321» → «+51 987 654 321» para mostrar. */
export function prettyPhone(phone: string | null | undefined): string {
  const p = String(phone ?? "").replace(/\D/g, "");
  if (!p) return "";
  if (p.startsWith("51") && p.length === 11) return `+51 ${p.slice(2, 5)} ${p.slice(5, 8)} ${p.slice(8)}`;
  return `+${p}`;
}
