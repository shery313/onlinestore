import Image from "next/image";
import Link from "next/link";
import { en } from "@/lib/en";
export function Story() {
  return (
    <section className="wrap story" id="story">
      <Image
        src="/solen/linen.webp"
        width={1000}
        height={562}
        alt="A close-up of the weave in softly folded linen"
        unoptimized
      />
      <div>
        <h2>Designed to Last</h2>
        <p>
          Soft textures, clean lines and pieces that work together, season after
          season.
        </p>
        <details>
          <summary className="editorial-button">Our story</summary>
          <p>
            SOLEN begins with a simple idea: a wardrobe built around the clothes
            you reach for most. A coat over a knit, a pressed shirt with wide
            trousers. Each look starts with a few familiar pieces.
          </p>
        </details>
      </div>
    </section>
  );
}
export function Footer({ preview }: { preview: boolean }) {
  return (
    <footer className="dark-footer" id="payment">
      <div className="wrap">
        <div>
          <Link className="wordmark" href="/">
            {en.store}
          </Link>
          <p>{en.currency}</p>
        </div>
        <div>
          <h3>Collections</h3>
          <Link href={preview ? "/#categories" : "/search?sort=new"}>
            New In
          </Link>
          <a href="#categories">Categories</a>
          <a href="#lookbook">Lookbook</a>
        </div>
        <div>
          <h3>Customer Care</h3>
          <Link href="/account">My account</Link>
          <Link href="/account/orders">Orders</Link>
          <Link href="/cart">Shopping bag</Link>
        </div>
        <div>
          <h3>About</h3>
          <a href="#story">Our story</a>
          <details>
            <summary>Cash on delivery</summary>
            <p>{en.intro}</p>
          </details>
        </div>
        <div className="updates">
          <h3>Join the SOLEN community</h3>
          <p>Newsletter sign-ups are coming soon.</p>
          <input
            disabled
            type="email"
            aria-label="Newsletter sign-up coming soon"
            placeholder="Enter your email"
          />
        </div>
      </div>
    </footer>
  );
}
