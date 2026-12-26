export function optionLabel(row: {
  options: Record<string, unknown>;
  sku: string;
}) {
  return (
    Object.entries(row.options)
      .filter(([, v]) => typeof v === "string" || typeof v === "number")
      .map(([k, v]) => k + " · " + v)
      .join(" / ") || row.sku
  );
}
