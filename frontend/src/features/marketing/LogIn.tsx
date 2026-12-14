import { BrandMark } from "../../components/shared/BrandMark";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  BookOpen,
  Check,
  Eye,
  EyeOff,
  ShieldCheck,
  Timer,
} from "lucide-react";
import { command, useAppDispatch } from "../../store";
import {
  clearLegacyAccountRecord,
  normalizeEmail,
  readAccessSnapshot,
  verifyWorkspaceAccess,
} from "../../lib/workspace-access";
import { openWorkspaceSession } from "../../lib/workspace-session";
import {
  DEMO_ACCOUNT_EMAIL,
  DEMO_ACCOUNT_PASSWORD,
} from "../../lib/provisioned-credentials";
import { DEMO_FORM_URL } from "./demo";
import {
  CONTACT_DESCRIPTION,
  OFFICIAL_EMAIL_LABEL,
  officialContactHref,
} from "./contact";
import "../../styles/log-in.css";

// Derive a workspace persona from the entered email so the dashboard greets a
// person, not an address ("jordan.lee@acme.com" -> "Jordan Lee").
function personaFromEmail(email: string) {
  const words = email
    .split("@")[0]
    .replace(/[._+-]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1));
  return words.join(" ").slice(0, 40);
}

// Public log-in entry for the standalone SYNTHETIC demonstration workspace.
// Production hardening (December 2026): real customer sign-ins are handled
// by the backend identity architecture on session-mode deployments (the
// /workspace organisation sign-in at /workspace/overview) — this page only
// opens the clearly labelled synthetic demo workspace (local Northstar
// fixtures; no real company data) with a public demo credential shown on the
// card. The entered password is still verified in this browser against a
// salted PBKDF2 hash (never stored or sent in clear text), and repeated wrong
// passwords lock the entry temporarily. A successful verification opens the
// browser-local workspace session (19 November 2026) that the dashboard
// routes require — deep links to /overview and /demo/payables/* redirect here
// first — and returns the visitor to the page they asked for. (Provisioned
// customers in session mode still reach their own gated workspace directly
// at /workspace/overview.)
export function LogInPage() {
  const dispatch = useAppDispatch(),
    navigate = useNavigate(),
    location = useLocation();
  // Where a guarded deep link wanted to send the visitor before sign-in.
  const from = (
    location.state as { from?: { pathname?: string; search?: string } } | null
  )?.from;
  const returnTo =
    from?.pathname && from.pathname.startsWith("/")
      ? from.pathname + (from.search || "")
      : "/overview";
  const [lockedUntil, setLockedUntil] = useState(
    () => readAccessSnapshot().lockedUntil,
  );
  const [password, setPassword] = useState("");
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    document.title = "Log in · FinAI";
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute(
        "content",
        "Log in to FinAI and use the connected workspace dashboard: ledger, receivables, payables, banking, close, reports and the FinAI Assistant.",
      );
    // Drop the superseded browser-local account record from earlier builds.
    clearLegacyAccountRecord();
  }, []);
  // Live countdown for the wrong-password lockout; disarms itself on expiry.
  useEffect(() => {
    if (!lockedUntil) return;
    const tick = () => {
      if (lockedUntil <= Date.now()) {
        setLockedUntil(null);
        return;
      }
      setNow(Date.now());
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [lockedUntil]);
  const locked = lockedUntil !== null && lockedUntil > now,
    secondsLeft = lockedUntil
      ? Math.max(0, Math.ceil((lockedUntil - now) / 1000))
      : 0;
  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || locked) return;
    const form = new FormData(e.currentTarget);
    const email = normalizeEmail(String(form.get("email") || "")),
      submitted = String(form.get("password") || "");
    setError(null);
    setBusy(true);
    const result = await verifyWorkspaceAccess(email, submitted);
    setBusy(false);
    setPassword("");
    if (result.ok) {
      // Open the browser-local workspace session BEFORE navigating so the
      // guarded dashboard routes accept the visitor on arrival.
      openWorkspaceSession(email);
      dispatch(
        command({
          kind: "enter",
          profile: personaFromEmail(email) || "Alex Morgan",
        }),
      );
      navigate(returnTo);
      return;
    }
    if (result.reason === "incorrect") {
      // Same reply for an unprovisioned email and a wrong password, so the
      // entry cannot be used to probe which email is registered.
      setError("Incorrect email or password.");
      if (result.lockedUntil) {
        setLockedUntil(result.lockedUntil);
        setError(null);
      }
      return;
    }
    if (result.reason === "locked") {
      setLockedUntil(result.lockedUntil);
      setError(null);
      return;
    }
    if (result.reason === "storage")
      setError("Browser storage is unavailable. Try again in a moment.");
    else
      setError(
        "This browser context is not secure, so passwords cannot be verified here. Open the site over HTTPS or on localhost.",
      );
  }
  return (
    <div className="welcome log-in">
      <div className="welcome-story">
        <Link to="/" className="brand">
          <BrandMark />
          FinAI
        </Link>
        <div>
          <span className="eyebrow">THE BIG PICTURE. THE SMALL DETAILS.</span>
          <h1>
            Your books.
            <br />A clearer perspective.
          </h1>
          <p>
            A connected accounting workspace for the people moving business
            forward.
          </p>
          <div className="welcome-art">
            <div>
              <BookOpen size={24} />
              <span>One source of truth</span>
              <strong>Balanced by design</strong>
            </div>
            <div>
              <Check size={18} />
              Revenue recognized
            </div>
            <div>
              <Check size={18} />
              Close with confidence
            </div>
          </div>
        </div>
        <p>Synthetic Northstar Analytics data</p>
      </div>
      <div className="welcome-entry">
        <h2>Open the demo workspace.</h2>
        <p>
          Explore the synthetic demonstration workspace — the ledger,
          receivables, payables, banking, close, reports and assistant, all
          connected — with the public demo sign-in below. It shows synthetic
          sample data only.
        </p>
        <p className="login-demo-credential" data-testid="demo-credential">
          Demo access: <strong>{DEMO_ACCOUNT_EMAIL}</strong> ·{" "}
          <strong>{DEMO_ACCOUNT_PASSWORD}</strong>
        </p>
        <form onSubmit={handleSubmit}>
          <label className="field">
            <span>Email</span>
            <input
              name="email"
              type="email"
              autoComplete="email"
              spellCheck={false}
              required
              maxLength={100}
              placeholder="you@company.com"
              disabled={busy || locked}
            />
          </label>
          <label className="field">
            <span>Password</span>
            <span className="login-password">
              <input
                name="password"
                type={reveal ? "text" : "password"}
                autoComplete="current-password"
                required
                maxLength={128}
                placeholder="Your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={busy || locked}
              />
              <button
                type="button"
                className="login-reveal"
                aria-label={reveal ? "Hide password" : "Show password"}
                aria-pressed={reveal}
                onClick={() => setReveal((v) => !v)}
                disabled={busy}
              >
                {reveal ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </span>
          </label>
          {error && !locked && (
            <p className="login-alert" role="alert">
              {error}
            </p>
          )}
          {locked && (
            <p className="login-lockout" role="status">
              <Timer size={15} />
              Too many attempts. Try again in {secondsLeft}s.
            </p>
          )}
          <button className="primary" type="submit" disabled={busy || locked}>
            {busy ? "Verifying…" : "Log in"}
            {!busy && <ArrowRight size={16} />}
          </button>
        </form>
        <p className="login-account-footer">
          Paying customer? Sign in with your organisation ID on the{" "}
          <Link to="/workspace/overview">workspace entry</Link>.
        </p>
        <p className="login-account-footer">
          Need an account?{" "}
          <a href={DEMO_FORM_URL} target="_blank" rel="noreferrer">
            Book a demo
          </a>
        </p>
        <p className="login-account-footer">
          {CONTACT_DESCRIPTION}{" "}
          <a href={officialContactHref("FinAI inquiry from the log-in page")}>
            {OFFICIAL_EMAIL_LABEL}
          </a>
          .
        </p>
        <div className="welcome-note">
          <ShieldCheck size={20} />
          <p>
            Your password is checked in this browser against a salted PBKDF2
            hash.
            <br />
            Nothing is sent to a server; everything stays local.
          </p>
        </div>
      </div>
    </div>
  );
}
