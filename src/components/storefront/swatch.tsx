export function swatch(options: Record<string, unknown>) {
  const entry = Object.entries(options).find(([key]) => /^colou?r$/i.test(key));
  if (typeof entry?.[1] !== "string") return null;
  const color = entry[1].trim().toLowerCase();
  const shades = new Map(
    Object.entries({
      ivory: "#fffaf0",
      sand: "#cdb392",
      camel: "#b5885c",
      taupe: "#967e6d",
      cream: "#ffefd5",
      oat: "#ded0b9",
      espresso: "#382821",
      beige: "#ddcbb0",
      black: "#171717",
      white: "#fff",
      blue: "#314d87",
      navy: "#18253c",
      red: "#b72432",
      green: "#407759",
      grey: "#999",
      gray: "#999",
      sky: "#9fb9d0",
      forest: "#344636",
      charcoal: "#464446",
      burgundy: "#6b2633",
      olive: "#606143",
      sage: "#9caa8b",
      ecru: "#eee4cd",
    }),
  );
  const tone =
    shades.get(color) ?? (/^#[0-9a-f]{6}$/.test(color) ? color : null);
  return tone ? (
    <span
      className="fabric-dot"
      aria-hidden="true"
      style={{ backgroundColor: tone }}
    />
  ) : null;
}
