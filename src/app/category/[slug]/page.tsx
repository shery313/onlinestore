import { notFound } from "next/navigation";
import { Header } from "@/components/storefront/header";
import { Collection } from "@/components/storefront/collection";
import { categoryPage, categoryMetadata } from "@/modules/catalog/seo";
import { en } from "@/lib/en";

export const dynamic = "force-dynamic";
type Props = PageProps<"/category/[slug]">;
export async function generateMetadata({ params }: Props) {
  const data = await categoryPage((await params).slug);
  return data && data !== "failed" ? categoryMetadata(data) : {};
}
export default async function Category({ params }: Props) {
  const data = await categoryPage((await params).slug);
  if (!data) notFound();
  return (
    <div className="frame">
      <Header>
        <main id="main" tabIndex={-1}>
          <section id="collection">
            <h1>{data === "failed" ? en.collection : data.category.name}</h1>
            <Collection result={data === "failed" ? "failed" : data.result} />
          </section>
        </main>
      </Header>
      <footer>{en.currency}</footer>
    </div>
  );
}
