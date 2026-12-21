# Privacy, Terms and Retention — Publication Outline (F-12)

Status: **outline for counsel review.** This document lists what must exist
before FinAI can pass a customer procurement/security review. It is a
checklist, not a published policy; every item below needs legal review before
it appears on the website or in a contract.

## What must be published on the site

| Document | Required content | Status |
| --- | --- | --- |
| Privacy notice | Controller identity, lawful basis per processing purpose, data categories, retention per category, user rights and how to exercise them, international transfers, contact route | To be drafted with counsel |
| Terms of service / terms of use | Service scope, availability disclaimers, customer responsibilities, liability limits, termination and data return/deletion on exit | To be drafted with counsel |
| DPA (data processing agreement) | Article-28-style terms where customers are controllers: subject matter, duration, processing instructions, confidentiality, security measures, sub-processor rules, audit and breach-notification clauses | To be drafted with counsel |
| Sub-processor list | Every third party that processes customer data, with purpose and region (model providers, hosting, database, email, form handling, scanning) | To be compiled from deployment reality |
| Retention & deletion schedule | Per data category: retention period, deletion mechanism (including backups), request route and response window | To be drafted from the table below |

## Data inventory to complete first

- **Account data** (email, Argon2id password hash, MFA secret and recovery
  hashes, sessions): lifetime of the account; deletion on offboarding.
- **Organisation and membership records**: lifetime of the subscription.
- **Supplier invoice documents and derived records** (PDFs, hashes, quarantine
  verdicts, events, exports): business retention agreed per pilot contract.
- **Receivable snapshot imports** and import stage rows.
- **Assistant preferences/budgets/audit rows**.
- **Rate-limit rows and audit events** (security telemetry): short retention.
- **Support/demo-request form submissions** (currently an external Google
  Form): confirm the form's own retention and access controls, or replace it
  with a store covered by the product's policies.

## Verification steps before launch of any pilot

1. Publish each document at a stable URL linked from the site footer.
2. Confirm the support mailbox (`info@finai8.com`) receives a test email and
   routes internally to a named owner.
3. Record a real deletion request end-to-end (request → deletion → evidence).
4. Confirm the model provider's data-processing terms match the DPA claims
   (no training on customer data, retention windows).
5. Keep subprocessor updates notifiable per the DPA (e.g. changelog page).
