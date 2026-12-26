"use client";

import { en } from "@/lib/en";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="frame" id="main">
      <h1>{en.failed}</h1>
      <button onClick={reset}>{en.retry}</button>
    </main>
  );
}
