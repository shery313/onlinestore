"use client";

import { useActionState, useId, useState } from "react";
import { saveDetails } from "@/app/account/actions";
import { Submit } from "@/components/ui/submit";
import { en } from "@/lib/en";
import type { Details } from "@/modules/customers/details";

const fields = {
  display_name: ["nickname", 120],
  recipient_name: ["name", 120],
  phone: ["tel", 32],
  address_line: ["street-address", 500],
  city: ["address-level2", 120],
  region: ["address-level1", 120],
} as const;

export function DetailsForm({ initial }: { initial: Details }) {
  const [error, action] = useActionState(saveDetails, null);
  const [values, setValues] = useState<Record<string, string | null>>({
    ...initial,
  });
  const prefix = useId();
  const profile = initial.kind === "profile";
  return (
    <form action={action}>
      <input type="hidden" name="kind" value={initial.kind} />
      <input type="hidden" name="version" value={initial.version} />
      {!profile && <input type="hidden" name="id" value={initial.id} />}
      {error && (
        <p role="alert">
          {en[error.message]}{" "}
          {error.message === "stale" && (
            <a href={profile ? "/account" : "/account/addresses"}>
              {en.reload}
            </a>
          )}
        </p>
      )}
      {(Object.keys(fields) as Array<keyof typeof fields>)
        .filter((key) => key in initial)
        .map((key) => {
          const [autoComplete, maxLength] = fields[key];
          const id = prefix + key;
          const optional = profile && key === "phone";
          const invalid = error?.field === key;
          const props = {
            name: key,
            id,
            autoComplete,
            maxLength,
            required: !optional,
            value: values[key] ?? "",
            "aria-invalid": invalid,
            "aria-describedby":
              key === "phone" || invalid ? id + "-hint" : undefined,
            onChange: (
              event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
            ) => setValues({ ...values, [key]: event.target.value }),
          };
          return (
            <div key={key}>
              <label htmlFor={id}>
                {optional ? en.optionalPhone : en[key]}
              </label>
              {key === "address_line" ? (
                <textarea {...props} rows={3} />
              ) : (
                <input {...props} type={key === "phone" ? "tel" : "text"} />
              )}
              {(key === "phone" || invalid) && (
                <small id={id + "-hint"}>
                  {key === "phone" ? en.phoneHint : en.invalidField}
                </small>
              )}
            </div>
          );
        })}
      <Submit label={profile ? en.saveProfile : en.saveAddress} />
    </form>
  );
}
