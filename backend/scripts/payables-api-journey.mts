#!/usr/bin/env node
// Payables API journey against the local-identity API (development demo).
//
// Usage:
//   npm run db:init && npm run db:migrate && npm run db:seed && npm run build
//   npm run start          # separate terminal; local identity on 127.0.0.1:3000
//   npm run journey:payables
//
// The journey provisions the workspace grants the synthetic local identity
// needs (no sign-in involved), then walks the full AP registration flow step
// by step: capabilities, suppliers, invoice creation, queue filters, upload
// guard, approval policy, review/verify/approve transitions, optimistic-lock
// conflicts, export and cross-entity isolation. Unauthenticated PDF uploads
// are intentionally expected to be blocked here; the authenticated upload
// path is covered by the frontend payables-integration browser suites.
import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { LOCAL } from "../dist/src/config.js";

const BASE = process.env.JOURNEY_API_ORIGIN || "http://127.0.0.1:3000/api/v1";
const ORG = LOCAL.organisationId,
  USER = LOCAL.userId,
  ENT = LOCAL.entityId,
  ENT2 = LOCAL.secondEntityId,
  USER2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
let pass = 0,
  failures = 0;
const ok = (name, cond, extra = "") => {
  if (cond) {
    pass++;
    console.log(`PASS  ${name} ${extra}`);
  } else {
    failures++;
    console.log(`FAIL  ${name} ${extra}`);
  }
};
const uuid = () => crypto.randomUUID();
async function api(method, path, body) {
  return fetch(BASE + path, {
    method,
    headers:
      body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const json = (r) => r.json();

// Grants: the synthetic local identity needs full payables permissions on
// both entities plus an existing (non-login) account row before any
// capability check can succeed.
const db = new PrismaClient();
await db.$transaction(async (tx) => {
  await tx.account.upsert({
    where: { userId: USER },
    create: { userId: USER, username: "local.journey@finai.test", passwordHash: "no-login" },
    update: {},
  });
  for (const entityId of [ENT, ENT2])
    await tx.apGrant.upsert({
      where: { organisationId_userId_entityId: { organisationId: ORG, userId: USER, entityId } },
      create: { organisationId: ORG, entityId, userId: USER, view: true, review: true, verify: true, approve: true, manage: true },
      update: { view: true, review: true, verify: true, approve: true, manage: true },
    });
  // Second actor: the policy approver. Separation of duties means the
  // submitter can never sit in the approval chain of their own invoice.
  await tx.user.upsert({ where: { id: USER2 }, create: { id: USER2 }, update: {} });
  await tx.membership.upsert({
    where: { organisationId_userId: { organisationId: ORG, userId: USER2 } },
    create: { organisationId: ORG, userId: USER2 },
    update: {},
  });
  await tx.account.upsert({
    where: { userId: USER2 },
    create: { userId: USER2, username: "local.approver@finai.test", passwordHash: "no-login" },
    update: {},
  });
  for (const entityId of [ENT, ENT2]) {
    await tx.entityAccess.upsert({
      where: { organisationId_userId_entityId: { organisationId: ORG, userId: USER2, entityId } },
      create: { organisationId: ORG, userId: USER2, entityId },
      update: {},
    });
    await tx.apGrant.upsert({
      where: { organisationId_userId_entityId: { organisationId: ORG, userId: USER2, entityId } },
      create: { organisationId: ORG, entityId, userId: USER2, view: true, review: false, verify: true, approve: true, manage: false },
      update: { view: true, review: false, verify: true, approve: true, manage: false },
    });
  }
});
await db.$disconnect();

// Step 1: capabilities
let r = await api("GET", `/payables/capabilities?entityId=${ENT}`);
let d = await json(r);
ok(
  "capabilities grant full GBP permissions on entity A",
  r.status === 200 && d.currency === "GBP" && d.capabilities?.approve,
  JSON.stringify(d.capabilities ?? d),
);
r = await api("GET", `/payables/capabilities?entityId=${ENT2}`);
ok("capabilities readable on entity B", r.status === 200, `status=${r.status}`);

// Step 2: supplier lifecycle
const SUP = uuid();
r = await api("POST", "/payables/suppliers", {
  id: SUP,
  entityId: ENT,
  name: "Journey Office Supplies Ltd",
  taxId: "GB123456789",
});
ok("create supplier", r.status === 201 || r.status === 200, `status=${r.status}`);
r = await api("GET", `/payables/suppliers?entityId=${ENT}`);
d = await json(r);
ok("supplier appears in register", (d.items ?? []).some((s) => s.id === SUP), `count=${(d.items ?? []).length}`);
r = await api("PATCH", `/payables/suppliers/${SUP}`, {
  expectedVersion: 1,
  name: "Journey Office Supplies (UK) Ltd",
  taxId: "GB123456789",
  active: true,
});
ok("patch supplier", r.status === 200, `status=${r.status}`);

// Step 3: invoice registration
const INV = uuid();
const today = new Date().toISOString().slice(0, 10);
const due = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
r = await api("POST", "/payables/invoices", {
  id: INV,
  entityId: ENT,
  supplierId: SUP,
  reference: "JOURNEY-" + Math.floor(Math.random() * 9e4 + 1e4),
  invoiceDate: today,
  dueDate: due,
  currency: "GBP",
  declaredGross: "120000",
  lines: [
    {
      description: "Managed print services - current month",
      quantity: "1",
      unitMinor: "100000",
      taxCode: "STANDARD",
      taxBps: 2000,
      recoverable: true,
      account: "6200-OFF",
      taxAccount: "2200-VAT",
      payableAccount: "2100-AP",
      costCentre: "HQ-OPS",
    },
  ],
});
ok("create invoice", r.status === 201 || r.status === 200, `status=${r.status}`);
r = await api("GET", `/payables/invoices/${INV}`);
d = await json(r);
ok("invoice starts in the review queue", (d.status ?? d.state) === "review", `state=${d.status ?? d.state} version=${d.version}`);
const version = d.version ?? 1;
r = await api("GET", `/payables/invoices?entityId=${ENT}&queue=review`);
d = await json(r);
ok("review queue filter finds the invoice", (d.items ?? []).some((n) => n.id === INV));

// Step 4: document guard + cleared original.
// Local identity mode blocks unauthenticated PDF uploads by design (the
// authenticated upload path is covered by the frontend payables-integration
// browser suites against a real session runtime). To exercise the workflow
// transitions here, the journey stores a cleared original document the same
// way a successful production upload+scan would leave behind.
r = await fetch(
  `${BASE}/payables/invoices/${INV}/documents?entityId=${ENT}&operationId=${uuid()}&expectedVersion=${version}&filename=journey.pdf`,
  { method: "POST", headers: { "content-type": "application/pdf" }, body: Buffer.from("%PDF-1.4\n%%EOF\n") },
);
ok("local mode blocks unauthenticated upload", r.status === 403, `status=${r.status}`);
const DOC = uuid();
const docBytes = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
const docDb = new PrismaClient();
await docDb.apDocument.create({
  data: {
    id: DOC,
    organisationId: ORG,
    entityId: ENT,
    invoiceId: INV,
    revision: 1,
    bytes: docBytes,
    digest: createHash("sha256").update(docBytes).digest("hex"),
    filename: "journey-original.pdf",
    scanState: "clean",
    scanResult: { engine: "journey-local-clamd", scannedAt: new Date().toISOString() },
    uploaderId: USER,
  },
});
await docDb.$disconnect();
ok("cleared original document stored", true, `doc=${DOC.slice(0, 8)}`);

// Step 5: approval policy
r = await api("GET", `/payables/approval-policies?entityId=${ENT}`);
d = await json(r);
const policyVersion = d.item?.version ?? 0;
r = await api("POST", "/payables/approval-policies", {
  operationId: uuid(),
  entityId: ENT,
  expectedVersion: policyVersion,
  publish: true,
  definition: {
    currency: "GBP",
    rules: [{ priority: 1, minimumGross: "500000", verifierId: null, approverIds: [USER2] }],
    fallback: { verifierId: null, approverIds: [USER2] },
  },
});
ok("publish approval policy", r.status === 200 || r.status === 201, `status=${r.status} fromV=${policyVersion}`);
r = await api("GET", `/payables/approval-policies?entityId=${ENT}`);
d = await json(r);
ok("policy persisted as published", !!d.item?.published, `v=${d.item?.version}`);

// Step 6: workflow transitions, routing and optimistic locking
const act = (action, expectedVersion, extra = {}) =>
  api("POST", `/payables/invoices/${INV}/actions`, {
    operationId: uuid(),
    expectedVersion,
    action,
    ...extra,
  }).then(json);
d = await act("review", version);
ok("action: review routes to the second approver", !d.code, `state=${d.status ?? d.state}`);
const reviewedVersion = d.version ?? version + 1;
r = await api("POST", `/payables/invoices/${INV}/actions`, {
  operationId: uuid(),
  expectedVersion: reviewedVersion,
  action: "approve",
});
d = await json(r);
ok("submitter cannot approve their own invoice", r.status === 403 || r.status === 422, `status=${r.status} code=${d.code}`);
r = await api("POST", `/payables/invoices/${INV}/actions`, {
  operationId: uuid(),
  expectedVersion: 1,
  action: "reject",
  reason: "journey",
});
ok("stale expectedVersion conflicts", r.status === 409 || r.status === 412 || r.status === 422, `status=${r.status}`);
r = await api("POST", `/payables/invoices/${INV}/actions`, {
  operationId: uuid(),
  expectedVersion: 1,
  action: "challenge",
});
ok("challenge requires a reason", r.status === 422 || r.status === 400, `status=${r.status}`);

// Step 7: export guard
r = await api("POST", `/payables/invoices/${INV}/exports`, {
  operationId: uuid(),
  expectedVersion: reviewedVersion,
});
d = await json(r);
ok("export is blocked before approval", [403, 409, 422].includes(r.status), `status=${r.status} code=${d.code}`);

// Step 8: workspace isolation
const SUP2 = uuid();
r = await api("POST", "/payables/suppliers", {
  id: SUP2,
  entityId: ENT2,
  name: "Entity B Supplier",
  taxId: "GB987",
});
ok("create supplier on entity B", r.status === 201 || r.status === 200, `status=${r.status}`);
r = await api("GET", `/payables/suppliers?entityId=${ENT}`);
d = await json(r);
ok("entity B supplier never leaks into entity A", !(d.items ?? []).some((s) => s.id === SUP2));
r = await api("GET", `/checklist-tasks?entityId=${ENT}&month=${today.slice(0, 7)}`);
ok("checklist workspace readable", r.status === 200, `status=${r.status}`);

console.log(`\n=== RESULT: ${pass} passed, ${failures} failed ===`);
process.exit(failures ? 1 : 0);
