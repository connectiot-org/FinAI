import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkVercelConfigConsistency } from "./vercel-config-consistency.mjs";

const contract = {
  framework: "vite",
  installCommand: "npm ci --no-audit --no-fund",
  buildCommand: "npm run build:vercel",
  outputDirectory: "dist",
  routes: [{ src: "/api/(.*)", dest: "/api/proxy?route=api/$1" }],
  functions: {
    "api/proxy.ts": { maxDuration: 60, includeFiles: ".finai-server/**" },
  },
  headers: [
    {
      source: "/(.*)",
      headers: [{ key: "X-Content-Type-Options", value: "nosniff" }],
    },
  ],
};

function repository(t, rootConfig, frontendConfig) {
  const root = mkdtempSync(join(tmpdir(), "finai-vercel-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "frontend"), { recursive: true });
  writeFileSync(join(root, "vercel.json"), JSON.stringify(rootConfig));
  writeFileSync(
    join(root, "frontend", "vercel.json"),
    JSON.stringify(frontendConfig),
  );
  return root;
}

test("matching configs pass with the root-relative paths normalized", (t) => {
  const root = repository(
    t,
    {
      ...contract,
      installCommand: "cd frontend && npm ci --no-audit --no-fund",
      buildCommand: "cd frontend && npm run build:vercel",
      outputDirectory: "frontend/dist",
      functions: {
        "api/proxy.ts": {
          maxDuration: 60,
          includeFiles: "frontend/.finai-server/**",
        },
      },
    },
    contract,
  );
  const result = checkVercelConfigConsistency(root);
  assert.deepEqual(result.errors, []);
  assert.equal(result.compared, 7);
});

test("a drifted routes section is reported, not silently accepted", (t) => {
  const root = repository(
    t,
    { ...contract, routes: [{ src: "/api/(.*)", dest: "/api/other" }] },
    contract,
  );
  const result = checkVercelConfigConsistency(root);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /"routes" differs/);
});

test("a missing private backend include in one config is reported", (t) => {
  const root = repository(
    t,
    {
      ...contract,
      functions: { "api/proxy.ts": { maxDuration: 60 } },
    },
    contract,
  );
  const result = checkVercelConfigConsistency(root);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /"functions" differs/);
});

test("a missing or invalid file produces a clear error", (t) => {
  const root = repository(t, contract, contract);
  rmSync(join(root, "frontend", "vercel.json"));
  const result = checkVercelConfigConsistency(root);
  assert.match(result.errors[0], /frontend\/vercel\.json is missing/);
});
