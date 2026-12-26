export function formatPKR(paisa: number | bigint): string {
  if (
    (typeof paisa !== "bigint" && !Number.isSafeInteger(paisa)) ||
    paisa < 0
  ) {
    throw new RangeError("Expected a non-negative safe integer in paisa");
  }
  const value = BigInt(paisa);
  const whole = (value / 100n).toLocaleString("en-PK");
  const fraction = String(value % 100n).padStart(2, "0");
  return `PKR ${whole}.${fraction}`;
}
