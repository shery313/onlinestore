import Link from "next/link";
import { en } from "@/lib/en";

export default function Missing() {
  return (
    <main className="frame" id="main">
      <h1>{en.missing}</h1>
      <Link href="/">{en.home}</Link>
    </main>
  );
}
