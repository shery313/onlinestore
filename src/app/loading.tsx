import { en } from "@/lib/en";

export default function Loading() {
  return (
    <main className="frame route-placeholder" id="main">
      <span role="status" className="sr-only">
        {en.loading}
      </span>
      <div aria-hidden="true">
        <div className="placeholder-mark" />
        <div className="placeholder-title" />
        <div className="placeholder-grid">
          {[1, 2, 3, 4].map((n) => (
            <div key={n}>
              <div />
              <span />
              <span />
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
