import { useEffect, useState } from "react";
import { readSession } from "../../lib/session";

// Account security: TOTP multi-factor enrollment for the signed-in
// account (DDR F-10). The secret and the recovery codes are shown exactly
// once; the server stores only hashes and never returns them again.
type Status = { enabled: boolean; remainingRecoveryCodes: number };
type Enrollment = { secret: string; otpauth: string };

async function mfaCall(
  path: string,
  body: unknown,
  expect: (value: unknown) => boolean,
): Promise<{ ok: boolean; status: number; value: unknown; error: string }> {
  const session = await readSession();
  const r = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": session.csrfToken,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const value = await r.json().catch(() => null);
  return {
    ok: r.ok && expect(value),
    status: r.status,
    value,
    error:
      r.status === 401
        ? "Check your password and code, then try again."
        : r.status === 429
          ? "Too many attempts. Wait a moment and try again."
          : r.status === 409
            ? "Multi-factor authentication is already enabled."
            : "The request failed. Try again.",
  };
}

export function AccountSecurity() {
  const [status, setStatus] = useState<Status>(),
    [enrollment, setEnrollment] = useState<Enrollment>(),
    [recovery, setRecovery] = useState<string[]>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  useEffect(() => {
    const c = new AbortController();
    fetch("/auth/mfa/status", { credentials: "same-origin", signal: c.signal })
      .then(async (r) => (r.ok ? await r.json() : Promise.reject(r.status)))
      .then((value) =>
        setStatus({
          enabled: value.enabled === true,
          remainingRecoveryCodes: Number(value.remainingRecoveryCodes) || 0,
        }),
      )
      .catch(() => setStatus(undefined));
    return () => c.abort();
  }, []);
  const guard = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The request failed.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <h1>Account security</h1>
      <p>
        Protect sign-in with a time-based one-time password (TOTP) authenticator
        app. When enabled, your password alone can never open a session.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {status?.enabled ? (
        <>
          <p role="status">
            Multi-factor authentication is <strong>enabled</strong>.{" "}
            {status.remainingRecoveryCodes} recovery code
            {status.remainingRecoveryCodes === 1 ? "" : "s"} remaining.
          </p>
          <section className="panel">
            <h2>Disable multi-factor authentication</h2>
            <p>
              Requires your password and a current code. Pending sign-in
              challenges are cancelled immediately.
            </p>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const fields = new FormData(event.currentTarget);
                guard(async () => {
                  const r = await mfaCall(
                    "/auth/mfa/disable",
                    {
                      password: fields.get("password"),
                      code: fields.get("code"),
                    },
                    (value) =>
                      (value as { enabled?: boolean })?.enabled === false,
                  );
                  if (!r.ok) throw new Error(r.error);
                  setStatus({ enabled: false, remainingRecoveryCodes: 0 });
                  setEnrollment(undefined);
                  setRecovery(undefined);
                  setNotice("Multi-factor authentication is now disabled.");
                });
              }}
            >
              <label>
                Password
                <input
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  maxLength={1024}
                />
              </label>
              <label>
                Authenticator code
                <input
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  required
                  maxLength={6}
                />
              </label>
              <button disabled={busy}>Disable</button>
            </form>
          </section>
        </>
      ) : enrollment ? (
        <>
          <p role="status">
            Scan this secret into your authenticator app, then confirm with a
            code it generates. Nothing changes until the code is confirmed.
          </p>
          <section className="panel">
            <h2>Enrollment secret (shown once)</h2>
            <p>
              <code>{enrollment.secret}</code>
            </p>
            <p>
              Manual entry URI: <code>{enrollment.otpauth}</code>
            </p>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const fields = new FormData(event.currentTarget);
                guard(async () => {
                  const r = await mfaCall(
                    "/auth/mfa/enable",
                    { code: fields.get("code") },
                    (value) =>
                      (value as { enabled?: boolean })?.enabled === true,
                  );
                  if (!r.ok) throw new Error(r.error);
                  const codes = Array.isArray(
                    (r.value as { recoveryCodes?: unknown })?.recoveryCodes,
                  )
                    ? (r.value as { recoveryCodes: string[] }).recoveryCodes
                    : [];
                  setRecovery(codes);
                  setStatus({
                    enabled: true,
                    remainingRecoveryCodes: codes.length,
                  });
                  setEnrollment(undefined);
                });
              }}
            >
              <label>
                Authenticator code
                <input
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  required
                  maxLength={6}
                />
              </label>
              <button className="primary" disabled={busy}>
                Confirm and enable
              </button>
            </form>
          </section>
        </>
      ) : (
        <section className="panel">
          <h2>Enable multi-factor authentication</h2>
          <p>
            Confirm your password to generate an enrollment secret. A one-time
            recovery code set is issued when you enable.
          </p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const fields = new FormData(event.currentTarget);
              guard(async () => {
                const r = await mfaCall(
                  "/auth/mfa/enroll",
                  { password: fields.get("password") },
                  (value) =>
                    typeof (value as { secret?: unknown })?.secret === "string",
                );
                if (!r.ok) throw new Error(r.error);
                const enrolled = r.value as {
                  secret: string;
                  otpauth: string;
                };
                setEnrollment({
                  secret: enrolled.secret,
                  otpauth: String(enrolled.otpauth),
                });
              });
            }}
          >
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
                maxLength={1024}
              />
            </label>
            <button className="primary" disabled={busy}>
              Start enrollment
            </button>
          </form>
        </section>
      )}
      {recovery?.length ? (
        <section className="panel">
          <h2>Recovery codes (shown once)</h2>
          <p>
            Store these somewhere safe. Each code signs you in exactly once if
            you lose your authenticator; they are never shown again.
          </p>
          <ul>
            {recovery.map((code) => (
              <li key={code}>
                <code>{code}</code>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {status === undefined && (
        <p role="status">Loading account security status…</p>
      )}
    </>
  );
}
