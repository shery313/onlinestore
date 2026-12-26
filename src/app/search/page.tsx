import { Header } from "@/components/storefront/header";
import { Collection } from "@/components/storefront/collection";
import { searchResults } from "@/modules/catalog/read";
import { en } from "@/lib/en";
export const dynamic = "force-dynamic";
export const metadata = { title: en.searchProducts };
export default async function Search({ searchParams }: PageProps<"/search">) {
  const { result, suggested } = await searchResults(await searchParams);
  return (
    <div className="frame">
      <Header>
        <main id="main" tabIndex={-1}>
          <section id="collection">
            <h1>{en.searchProducts}</h1>
            {suggested && (
              <p role="status">
                No exact matches. Showing up to five suggestions for your
                search.
              </p>
            )}
            <Collection
              result={result === "unconfigured" ? "failed" : result}
            />
          </section>
        </main>
      </Header>
      <footer>{en.currency}</footer>
    </div>
  );
}
