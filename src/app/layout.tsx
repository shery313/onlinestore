import { en } from "@/lib/en";
import { Connection } from "@/components/ui/connection";
import "./globals.css";
import "./editorial.css";
import "./purchase.css";
import "./shopping.css";
import "./discovery.css";
import "./events.css";

export const metadata = {
  title: en.store,
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>
        <a className="skip" href="#main">
          {en.skip}
        </a>
        <Connection />
        {children}
      </body>
    </html>
  );
}
