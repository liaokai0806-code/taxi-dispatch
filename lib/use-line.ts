"use client";

import { useEffect, useState } from "react";

export interface LineUser {
  userId: string;
  displayName: string;
}

export interface LineSession {
  ready: boolean;
  enabled: boolean;
  inClient: boolean;
  profile: LineUser | null;
  error: string | null;
}

const idle: LineSession = { ready: true, enabled: false, inClient: false, profile: null, error: null };

export function useLineUser(): LineSession {
  const liffId = process.env.NEXT_PUBLIC_LIFF_ID?.trim() ?? "";
  const [session, setSession] = useState<LineSession>(liffId ? { ...idle, ready: false, enabled: true } : idle);

  useEffect(() => {
    if (!liffId) return;
    let cancelled = false;

    async function start() {
      try {
        const { default: liff } = await import("@line/liff");
        await liff.init({ liffId });
        const inClient = liff.isInClient();
        if (!liff.isLoggedIn()) {
          if (inClient) liff.login({ redirectUri: window.location.href });
          if (!cancelled) setSession({ ready: !inClient, enabled: true, inClient, profile: null, error: null });
          return;
        }
        const profile = await liff.getProfile();
        if (!cancelled) {
          setSession({
            ready: true,
            enabled: true,
            inClient,
            profile: { userId: profile.userId, displayName: profile.displayName },
            error: null,
          });
        }
      } catch (err) {
        if (!cancelled) {
          setSession({
            ready: true,
            enabled: true,
            inClient: false,
            profile: null,
            error: err instanceof Error ? err.message : "LINE 連線失敗，仍可用一般方式叫車",
          });
        }
      }
    }

    void start();
    return () => {
      cancelled = true;
    };
  }, [liffId]);

  return session;
}
