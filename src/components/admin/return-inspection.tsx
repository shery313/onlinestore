import { readInspection } from "@/modules/orders/returns";
import { submitInspection } from "@/app/admin/orders/actions";
import { Submit } from "@/components/ui/submit";
import { en } from "@/lib/en";

export async function ReturnInspection({
  reference,
  items,
}: {
  reference: string;
  items: { sku: string; title: string; quantity: number }[];
}) {
  const result = await readInspection(reference);
  if (
    result === "failed" ||
    (typeof result === "object" &&
      items.some(
        (i) =>
          !Object.hasOwn(result.accepted, i.sku) ||
          result.accepted[i.sku] > i.quantity,
      ))
  )
    return (
      <p role="alert">
        Could not verify the stock receipt. Reload the order before trying
        again.
      </p>
    );
  return (
    <section className="identity w-full rounded-xl bg-[var(--wash)]">
      <h2>Return inspection</h2>
      {typeof result === "object" ? (
        <>
          <p role="status" className="mt-3 font-semibold">
            Inspection recorded
          </p>
          <time dateTime={result.at}>
            {new Date(result.at).toLocaleString("en-PK", {
              timeZone: "Asia/Karachi",
            })}{" "}
            PKT
          </time>
          <ul className="my-4 divide-y">
            {items.map((item) => (
              <li key={item.sku} className="py-2 wrap-anywhere">
                <b>{item.sku}</b>
                <br />
                {result.accepted[item.sku]} restored &middot;{" "}
                {item.quantity - result.accepted[item.sku]} excluded
              </li>
            ))}
          </ul>
          <p className="whitespace-pre-line wrap-anywhere">{result.note}</p>
        </>
      ) : result === "restricted" ? (
        <p>Awaiting inspection by staff with stock restoration permission.</p>
      ) : (
        <>
          <p>
            {en.returnWarning} Enter zero for any SKU with no saleable units.
            This decision is final.
          </p>
          <form action={submitInspection}>
            <input type="hidden" name="ref" value={reference} />
            {items.map((item) => (
              <label key={item.sku} className="wrap-anywhere">
                <b>
                  {item.title} &middot; {item.sku}
                </b>
                <br />
                Units to restore (0 to {item.quantity})
                <input
                  required
                  name={"accept:" + item.sku}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={item.quantity}
                  step={1}
                />
              </label>
            ))}
            <label>
              Inspection notes
              <textarea
                name="note"
                required
                maxLength={260}
                placeholder="Record condition and any excluded units"
              />
            </label>
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                style={{ width: "1.25rem", height: "1.25rem", flexShrink: 0 }}
                name="received"
                value="yes"
                required
              />
              I received and inspected this shipment. Only the units entered
              above are fit for sale.
            </label>
            <Submit label="Complete return and restore accepted units" />
          </form>
        </>
      )}
    </section>
  );
}
