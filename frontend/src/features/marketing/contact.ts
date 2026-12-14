// Central official-contact configuration (December 2026 hardening).
//
// THE single source of truth for the official business email. Previously no
// contact address was wired into the product at all; now every surface
// (homepage CTA, footer, mobile navigation, About, Request a demo, the
// log-in help area and the static 404 page) links the same verified address
// through this module instead of duplicated string literals.
//
// The mailbox's actual receiving ability requires owner verification — no
// unsolicited test message was sent. Only the verified facts are wired: the
// address, and honest copy that does not promise response times, phone
// numbers or office addresses.
export const OFFICIAL_EMAIL = "info@finai8.com";
export const OFFICIAL_EMAIL_LABEL = "info@finai8.com";
/** Mailto link carrying a short, honest subject line. */
export const officialContactHref = (subject = "FinAI inquiry") =>
  `mailto:${OFFICIAL_EMAIL}?subject=${encodeURIComponent(subject)}`;
export const CONTACT_PROMPT = "Let's talk about your finance workflows.";
export const CONTACT_DESCRIPTION =
  "For product inquiries, demonstrations and partnership opportunities, contact our team at";
