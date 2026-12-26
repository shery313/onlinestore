"use client";
import { useActionState, useState } from "react";
import { submitEmail } from "@/app/login/email-actions";
import { Submit } from "@/components/ui/submit";
import { en } from "@/lib/en";
import type { Flow } from "@/modules/identity/email-flow";

export function EmailForm({ flow }: { flow: Flow }) {
  const [verify, setVerify] = useState(false);
  const submit = submitEmail.bind(null, flow);
  const [requested, requestAction, pending] = useActionState(submit, null);
  const [verified, verifyAction] = useActionState(submit, null);
  const checking = verify || requested === "sent";
  const result = checking ? verified : requested;
  if (result === "revocationFailed")
    return <p role="alert">{en.revocationFailed}</p>;
  if (result === "confirmed" || result === "changed")
    return <p role="status">{en[result]}</p>;
  const registering = flow === "register";
  const needsPassword = checking !== registering;
  const intro = checking
    ? requested === "sent"
      ? en.sent
      : en.codeIntro
    : registering
      ? en.registerIntro
      : en.recoverIntro;
  return (
    <>
      <p role="status">{intro}</p>
      <form
        action={checking ? verifyAction : requestAction}
        key={checking ? "verify" : "request"}
      >
        <input
          type="hidden"
          name="stage"
          value={checking ? "verify" : "request"}
        />
        {result && result !== "sent" && <p role="alert">{en[result]}</p>}
        <label>
          {en.email}
          <input
            type="email"
            name="email"
            maxLength={254}
            required
            autoComplete="email"
          />
        </label>
        {checking && (
          <label>
            {en.code}
            <input
              name="code"
              inputMode="numeric"
              pattern="[0-9]{6,10}"
              autoComplete="one-time-code"
              maxLength={10}
              required
            />
          </label>
        )}
        {needsPassword && (
          <label>
            {en.newPassword}
            <input
              type="password"
              name="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
              aria-describedby="password-hint"
            />
            <small id="password-hint">{en.badPassword}</small>
          </label>
        )}
        <Submit
          label={
            checking ? (registering ? en.confirm : en.change) : en.requestCode
          }
        />
      </form>
      {checking ? (
        <a href={registering ? "/register" : "/forgot-password"}>
          {en.restart}
        </a>
      ) : (
        <button
          type="button"
          className="mt-4"
          disabled={pending}
          onClick={() => setVerify(true)}
        >
          {en.existingCode}
        </button>
      )}
    </>
  );
}
