import { useState } from "react";
import { Check, Copy } from "lucide-react";
import {
  OFFICIAL_EMAIL,
  OFFICIAL_EMAIL_LABEL,
  officialContactHref,
} from "../../features/marketing/contact";

// Accessible official-contact control (December 2026 hardening): a real
// mailto link plus an optional copy-to-clipboard action with visible
// feedback. Keyboard reachable, focusable, honest feedback — no fake success
// states. Reused by the homepage CTA, marketing footer, mobile navigation,
// About, Request-a-demo and the log-in help area so the address is never
// duplicated as string literals.
export function ContactLink({
  subject,
  showCopy = false,
  className,
}: {
  subject?: string;
  showCopy?: boolean;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <span className={`contact-link ${className || ""}`}>
      <a
        href={officialContactHref(subject)}
        aria-label={`Email our team at ${OFFICIAL_EMAIL_LABEL}`}
      >
        {OFFICIAL_EMAIL_LABEL}
      </a>
      {showCopy && (
        <button
          type="button"
          className="contact-copy"
          aria-label={
            copied
              ? `Copied ${OFFICIAL_EMAIL_LABEL}`
              : `Copy ${OFFICIAL_EMAIL_LABEL} to the clipboard`
          }
          aria-live="polite"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(OFFICIAL_EMAIL);
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2500);
            } catch {
              // Clipboard unavailable (permissions/insecure context): the
              // mailto link remains the working path — do not fake success.
            }
          }}
        >
          {copied ? (
            <>
              <Check size={13} /> Copied
            </>
          ) : (
            <>
              <Copy size={13} /> Copy
            </>
          )}
        </button>
      )}
    </span>
  );
}
