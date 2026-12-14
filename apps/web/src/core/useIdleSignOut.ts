import { useEffect } from "react";
import { useAuth } from "./auth";

/** Signs the user out after `minutes` without keyboard, pointer or scroll activity (tenant setting). */
export function useIdleSignOut(minutes: number | undefined) {
  const { signOut, session } = useAuth();
  useEffect(() => {
    if (!session || !minutes || minutes < 5) return;
    let timer = window.setTimeout(expire, minutes * 60_000);
    function expire() {
      void signOut().then(() => window.location.assign("/login?reason=idle"));
    }
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(expire, minutes * 60_000);
    };
    const events = ["mousedown", "keydown", "touchstart", "scroll", "visibilitychange"] as const;
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [minutes, session, signOut]);
}
