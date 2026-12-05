// Lectura con copia en el teléfono: primero muestra lo último guardado, después lo trae fresco del servidor.
// Sin señal se queda con la copia y avisa desde qué hora es.
import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { readCache, writeCache } from "./store";
import { friendly } from "./supabase";

export type CachedState<T> = {
  data: T | null;
  loading: boolean;
  error: string | null;
  /** Hora de la copia que se está mostrando, si no se pudo traer fresca. */
  staleSince: string | null;
  refresh: () => Promise<void>;
};

export function useCached<T>(key: string | null, fetcher: () => Promise<T>, pollMs = 30_000): CachedState<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [staleSince, setStaleSince] = useState<string | null>(null);
  const fetcherRef = useRef(fetcher);
  useEffect(() => {
    fetcherRef.current = fetcher;
  });

  const refresh = useCallback(async () => {
    if (!key) return;
    try {
      const fresh = await fetcherRef.current();
      setData(fresh);
      setError(null);
      setStaleSince(null);
      await writeCache(key, fresh);
    } catch (e) {
      const cached = await readCache<T>(key);
      if (cached) {
        setData((d) => d ?? cached.value);
        setStaleSince(cached.savedAt);
      } else {
        setError(friendly(e));
      }
    } finally {
      setLoading(false);
    }
  }, [key]);

  useEffect(() => {
    if (!key) return;
    let alive = true;
    readCache<T>(key).then((c) => {
      if (alive && c) {
        setData((d) => d ?? c.value);
        setLoading(false);
      }
    });
    return () => {
      alive = false;
    };
  }, [key]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
      const timer = setInterval(() => void refresh(), pollMs);
      return () => clearInterval(timer);
    }, [refresh, pollMs]),
  );

  return { data, loading, error, staleSince, refresh };
}
