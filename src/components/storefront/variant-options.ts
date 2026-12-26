export const sizeOrder = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL"];

// A separate color or size switch must always resolve to exactly one SKU.
export function hasSizePalette(
  variants: { options: Record<string, unknown> }[],
) {
  const colors = new Set<string>();
  const sizes = new Set<string>();
  const combinations = new Set<string>();
  for (const { options } of variants) {
    const { Color, Size } = options;
    if (
      Object.keys(options).length !== 2 ||
      typeof Color !== "string" ||
      !Color.trim() ||
      typeof Size !== "string" ||
      !sizeOrder.includes(Size)
    )
      return false;
    colors.add(Color);
    sizes.add(Size);
    combinations.add(JSON.stringify([Color, Size]));
  }
  return (
    variants.length > 0 &&
    variants.length === colors.size * sizes.size &&
    variants.length === combinations.size
  );
}
