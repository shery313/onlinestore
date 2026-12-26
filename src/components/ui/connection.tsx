"use client";

import { useSyncExternalStore } from "react";
import { en } from "@/lib/en";

function subscribe(update: () => void) {
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  return () => {
    window.removeEventListener("online", update);
    window.removeEventListener("offline", update);
  };
}

export function Connection() {
  const online = useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
  if (online) return null;
  return (
    <aside role="status">
      {en.offline}
      <button onClick={() => location.reload()}>{en.reload}</button>
    </aside>
  );
}
