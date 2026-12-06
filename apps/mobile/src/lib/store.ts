// Memoria del teléfono: lo último que se leyó de cada pantalla (para verlo sin señal) y la cola de envíos.
import Storage from "expo-sqlite/kv-store";

export type Cached<T> = { value: T; savedAt: string };

export async function readCache<T>(key: string): Promise<Cached<T> | null> {
  try {
    const raw = await Storage.getItem(`cache:${key}`);
    return raw ? (JSON.parse(raw) as Cached<T>) : null;
  } catch {
    return null;
  }
}

export async function writeCache<T>(key: string, value: T): Promise<void> {
  try {
    await Storage.setItem(`cache:${key}`, JSON.stringify({ value, savedAt: new Date().toISOString() }));
  } catch {
    // Sin espacio: la pantalla sigue funcionando, solo no queda copia.
  }
}

export async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await Storage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function writeJson(key: string, value: unknown): Promise<void> {
  await Storage.setItem(key, JSON.stringify(value));
}

/** Al cerrar sesión o eliminar la cuenta: no queda nada de la persona en el teléfono. */
export async function clearAll(): Promise<void> {
  await Storage.clear();
}
