// Vercel configuration drift guard (DDR F-14).
//
// The repository carries two Vercel project definitions: the root
// `vercel.json` for a project whose Root Directory is the repository root
// (the canonical production configuration) and `frontend/vercel.json` for a
// project rooted at `frontend/`. Both must express the SAME deployment
// contract so switching the Vercel Root Directory never silently changes
// routing, headers or the private backend include. This module normalizes
// the root-relative paths and fails loudly when the two files drift apart.
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Strip a leading `frontend/` segment so root paths compare with frontend paths. */
const normalizePath = (value) =>
  typeof value === "string" && value.startsWith("frontend/")
    ? value.slice("frontend/".length)
    : value;

const normalizeCommand = (value) =>
  typeof value === "string" ? value.replace(/^cd frontend && /, "") : value;

function normalizeFunctions(functions) {
  const result = {};
  for (const [key, value] of Object.entries(functions || {}))
    result[normalizePath(key)] =
      value && typeof value === "object"
        ? {
            ...value,
            ...(value.includeFiles
              ? { includeFiles: normalizePath(value.includeFiles) }
              : {}),
          }
        : value;
  return result;
}

const describeConfig = (config) => ({
  framework: config.framework,
  routes: config.routes,
  headers: config.headers,
  functions: normalizeFunctions(config.functions),
  outputDirectory: normalizePath(config.outputDirectory),
  buildCommand: normalizeCommand(config.buildCommand),
  installCommand: normalizeCommand(config.installCommand),
});

/**
 * Compares the root and frontend Vercel configurations.
 * Returns { errors, compared } — errors is empty when the contract matches.
 */
export function checkVercelConfigConsistency(root) {
  const errors = [];
  const read = (relative) =>
    JSON.parse(readFileSync(join(root, relative), "utf8"));
  let rootConfig, frontendConfig;
  try {
    rootConfig = read("vercel.json");
  } catch {
    return { errors: ["Root vercel.json is missing or invalid JSON."], compared: 0 };
  }
  try {
    frontendConfig = read(join("frontend", "vercel.json"));
  } catch {
    return {
      errors: ["frontend/vercel.json is missing or invalid JSON."],
      compared: 0,
    };
  }
  const normalizedRoot = describeConfig(rootConfig),
    normalizedFrontend = describeConfig(frontendConfig);
  for (const section of [
    "framework",
    "routes",
    "headers",
    "functions",
    "outputDirectory",
    "buildCommand",
    "installCommand",
  ]) {
    if (
      JSON.stringify(normalizedRoot[section]) !==
      JSON.stringify(normalizedFrontend[section])
    )
      errors.push(
        `Vercel configuration section "${section}" differs between vercel.json and frontend/vercel.json after path normalization; both files must express the same deployment contract.`,
      );
  }
  return { errors, compared: 7 };
}

/** Throws on drift; used by CI-style callers. */
export function assertVercelConfigConsistency(root) {
  const { errors } = checkVercelConfigConsistency(root);
  if (errors.length) throw new Error(errors.join("\n"));
}
