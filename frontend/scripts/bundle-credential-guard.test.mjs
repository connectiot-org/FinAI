import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  verifyBundleCredentials,
  ALLOWED_FINAI8_ADDRESSES,
} from "./bundle-credential-guard.mjs";

function bundle(t, files) {
  const root = mkdtempSync(join(tmpdir(), "finai-guard-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(files)) {
    const path = join(root, file);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, text);
  }
  return root;
}

test("a clean bundle with only the synthetic demo sign-in passes", (t) => {
  const root = bundle(t, {
    "index.html": '<a href="mailto:info@finai8.com">info@finai8.com</a>',
    "assets/app.js": 'const s={email:"demo@finai8.com",salt:"x",hash:"y"};',
    "assets/style.css": "body{margin:0}",
    "assets/logo.svg": "<svg><text>FinAI</text></svg>",
    "assets/other.json": '{"no":"emails here"}',
  });
  const seen = verifyBundleCredentials(root);
  assert.ok(seen.has("demo@finai8.com"));
  assert.ok(seen.has("info@finai8.com"));
});

test("the previously exposed real account verifier fails the guard", (t) => {
  // The historical defect (F01): the founder's real address shipped in the
  // public bundle. Reintroducing it must fail the deployment build.
  const root = bundle(t, {
    "assets/app.js":
      'const a=[{email:"tariksahon@gmail.com",salt:"x",hash:"y"}];',
  });
  assert.throws(() => verifyBundleCredentials(root), /tariksahon@gmail\.com/);
});

test("an unexpected @finai8.com account address fails the guard", (t) => {
  const root = bundle(t, {
    "assets/app.js": 'const a={email:"founder.private@finai8.com"};',
    "index.html": "demo@finai8.com info@finai8.com",
  });
  assert.throws(
    () => verifyBundleCredentials(root),
    /founder\.private@finai8\.com/,
  );
});

test("a bundle without the synthetic demo sign-in fails the guard", (t) => {
  const root = bundle(t, {
    "index.html": "<p>no credentials at all</p>",
  });
  assert.throws(
    () => verifyBundleCredentials(root),
    /demo log-in would dead-end/,
  );
});

test("the guard reads nested directories and ignores binaries", (t) => {
  const root = bundle(t, {
    "deep/nested/assets/app.js": '"demo@finai8.com"',
    "assets/font.woff": "binary",
  });
  assert.doesNotThrow(() => verifyBundleCredentials(root));
});

test("fixture emails at other domains do not fail the guard", (t) => {
  const root = bundle(t, {
    "assets/app.js":
      '"demo@finai8.com" "e2e.checks@northstar.example" "ops@example.org"',
  });
  const seen = verifyBundleCredentials(root);
  assert.ok(seen.has("e2e.checks@northstar.example"));
  assert.equal(ALLOWED_FINAI8_ADDRESSES.has("ops@example.org"), false);
});
