"use client";
export function PhotoInput() {
  return (
    <input
      type="file"
      name="photo"
      required
      accept="image/jpeg,image/png,image/webp"
      onChange={({ currentTarget: input }) => {
        const file = input.files?.[0];
        input.setCustomValidity(
          file && file.size > 850 * 1024
            ? "Choose a file no larger than 850 KiB."
            : "",
        );
        input.reportValidity();
      }}
    />
  );
}
