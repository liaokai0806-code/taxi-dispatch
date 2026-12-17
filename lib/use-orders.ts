"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Fleet } from "@/lib/fleets";
import {
  fetchOrder,
  fetchOrders,
  loadSchema,
  subscribeOrders,
  type FetchOrdersOptions,
  type Order,
  type OrdersSchema,
} from "@/lib/orders";

const POLL_MS = 15000;

export function useSchema() {
  const [schema, setSchema] = useState<OrdersSchema | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    loadSchema()
      .then((value) => active && setSchema(value))
      .catch((err: Error) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, []);

  return { schema, error };
}

export type RealtimeState = "connecting" | "live" | "polling";

export function useLiveOrders(fleet: Fleet, options: FetchOrdersOptions = {}) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [schema, setSchema] = useState<OrdersSchema | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [realtime, setRealtime] = useState<RealtimeState>("connecting");
  const [freshIds, setFreshIds] = useState<Set<string>>(new Set());
  const knownIds = useRef<Set<string> | null>(null);
  const { from, to, limit } = options;

  const load = useCallback(async () => {
    try {
      const nextSchema = await loadSchema();
      const next = await fetchOrders(fleet, nextSchema, { from, to, limit });
      const ids = new Set(next.map((order) => String(order.id)));
      if (knownIds.current) {
        const added = [...ids].filter((id) => !knownIds.current!.has(id));
        if (added.length > 0) {
          setFreshIds((prev) => new Set([...prev, ...added]));
          setTimeout(() => {
            setFreshIds((prev) => new Set([...prev].filter((id) => !added.includes(id))));
          }, 8000);
        }
      }
      knownIds.current = ids;
      setSchema(nextSchema);
      setOrders(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [fleet, from, to, limit]);

  useEffect(() => {
    knownIds.current = null;
    const initial = setTimeout(() => void load(), 0);
    const timer = setInterval(() => void load(), POLL_MS);

    let unsubscribe = () => {};
    loadSchema()
      .then((s) => {
        const filter = s.has.tenant_id ? `tenant_id=eq.${fleet.code}` : undefined;
        unsubscribe = subscribeOrders(`orders-${fleet.code}-${from ?? "all"}`, filter, () => void load(), (status) =>
          setRealtime(status === "SUBSCRIBED" ? "live" : status === "CLOSED" ? "connecting" : "polling"),
        );
      })
      .catch(() => setRealtime("polling"));

    return () => {
      clearTimeout(initial);
      clearInterval(timer);
      unsubscribe();
    };
  }, [load, fleet.code, from]);

  return { orders, setOrders, schema, loading, error, realtime, freshIds, reload: load };
}

export function useTrackedOrder(id: string | number | null) {
  const [tracked, setTracked] = useState<{ id: string | number; order: Order | null } | null>(null);

  useEffect(() => {
    if (id == null) return;
    let active = true;
    const load = async () => {
      try {
        const schema = await loadSchema();
        const next = await fetchOrder(id, schema);
        if (active) setTracked({ id, order: next });
      } catch {
        // keep the last known state while offline
        if (active) setTracked((prev) => (prev?.id === id ? prev : { id, order: null }));
      }
    };
    const initial = setTimeout(() => void load(), 0);
    const timer = setInterval(() => void load(), 8000);
    const unsubscribe = subscribeOrders(`order-${id}`, `id=eq.${id}`, () => void load(), () => {});
    return () => {
      active = false;
      clearTimeout(initial);
      clearInterval(timer);
      unsubscribe();
    };
  }, [id]);

  const loaded = id != null && tracked?.id === id;
  return { order: loaded ? (tracked?.order ?? null) : null, loading: id != null && !loaded };
}

export function useNow(intervalMs = 30000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}
