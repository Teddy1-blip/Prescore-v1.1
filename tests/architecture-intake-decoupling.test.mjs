import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { normalizeTier } from "../lib/entitlements.ts";

const ROOT = process.cwd();
const CREDIT_ENGINE_DIR = path.join(ROOT, "lib", "credit-engine");

function collectFiles(dir, exts = /\.(?:ts|tsx|mts|mjs|js)$/) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectFiles(full, exts));
    else if (exts.test(entry.name)) out.push(full);
  }
  return out;
}

function resolveRelative(fromFile, spec) {
  const base = path.resolve(path.dirname(fromFile), spec);
  const candidates = [
    base,
    base + ".ts",
    base + ".tsx",
    base + ".mts",
    base + ".mjs",
    base + ".js",
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
    path.join(base, "index.js"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function relativeImports(source) {
  const specs = [];
  for (const match of source.matchAll(/(?:import|export)\s+(?:type\s+)?[\s\S]*?\bfrom\s+["']([^"']+)["']/g)) {
    if (match[1].startsWith(".")) specs.push(match[1]);
  }
  for (const match of source.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)) {
    if (match[1].startsWith(".")) specs.push(match[1]);
  }
  return specs;
}

test("lib/credit-engine/** has zero imports from lib/prescore, lib/workspace, app, or credit-lab (from prod blocks)", () => {
  const files = collectFiles(CREDIT_ENGINE_DIR, /\.(?:ts|tsx|mts)$/);
  const violations = [];
  for (const file of files) {
    const rel = path.relative(ROOT, file);
    const text = fs.readFileSync(file, "utf8");
    for (const spec of relativeImports(text)) {
      const target = resolveRelative(file, spec);
      if (!target) {
        violations.push(`BROKEN: ${rel} -> ${spec}`);
        continue;
      }
      const trel = path.relative(ROOT, target);
      if (trel === "lib/prescore.ts" || trel.startsWith("lib/workspace/") || trel.startsWith("app/")) {
        violations.push(`EXTERNAL_LEAK: ${rel} -> ${trel}`);
      }
      if (!rel.startsWith("lib/credit-engine/credit-lab/") && trel.startsWith("lib/credit-engine/credit-lab/")) {
        violations.push(`CREDIT_LAB_LEAK: ${rel} -> ${trel}`);
      }
      if (rel.startsWith("lib/credit-engine/contracts/") && trel.startsWith("lib/credit-engine/") && !trel.startsWith("lib/credit-engine/contracts/")) {
        violations.push(`CONTRACTS_UPWARD: ${rel} -> ${trel}`);
      }
      if (trel.startsWith("lib/credit-engine/experimental/")) {
        violations.push(`EXPERIMENTAL_LEAK: ${rel} -> ${trel}`);
      }
    }
  }
  assert.deepEqual(violations, []);
});

test("lib/credit-engine/** has zero cyclic imports", () => {
  const files = collectFiles(CREDIT_ENGINE_DIR, /\.(?:ts|tsx|mts)$/);
  const graph = new Map();
  for (const file of files) {
    const rel = path.relative(ROOT, file);
    const deps = [];
    for (const spec of relativeImports(fs.readFileSync(file, "utf8"))) {
      const target = resolveRelative(file, spec);
      if (!target) continue;
      const trel = path.relative(ROOT, target);
      if (trel.startsWith("lib/credit-engine/")) deps.push(trel);
    }
    graph.set(rel, deps);
  }
  const visited = new Set();
  const stack = new Set();
  const cycles = [];
  function dfs(node, trail) {
    visited.add(node);
    stack.add(node);
    for (const next of graph.get(node) ?? []) {
      if (stack.has(next)) cycles.push([...trail.slice(trail.indexOf(next)), next].join(" -> "));
      else if (!visited.has(next)) dfs(next, [...trail, next]);
    }
    stack.delete(node);
  }
  for (const node of graph.keys()) if (!visited.has(node)) dfs(node, [node]);
  assert.deepEqual(cycles, []);
});

test("zero broken relative imports across app/, lib/, and tests/", () => {
  const broken = [];
  for (const dir of ["app", "lib", "tests"]) {
    for (const file of collectFiles(path.join(ROOT, dir))) {
      const rel = path.relative(ROOT, file);
      const text = fs.readFileSync(file, "utf8");
      for (const spec of relativeImports(text)) {
        if (spec.endsWith(".css") || spec.endsWith(".json")) {
          if (!fs.existsSync(path.resolve(path.dirname(file), spec))) broken.push(`${rel} -> ${spec}`);
          continue;
        }
        if (!resolveRelative(file, spec)) broken.push(`${rel} -> ${spec}`);
      }
    }
  }
  assert.deepEqual(broken, []);
});

test("lib/prescore.ts is a thin compatibility adapter over bank-intake.ts without legacy B-Score", () => {
  const prescorePath = path.join(ROOT, "lib", "prescore.ts");
  const text = fs.readFileSync(prescorePath, "utf8");
  assert.match(text, /from\s+["']\.\/credit-engine\/bank-intake\.ts["']/);
  assert.doesNotMatch(text, /stabilityPoints|annuityPrincipal|scoreLabel/);
});

test("deleted shadow dossier, V1 live-shell, and legacy credit-policy files do not exist", () => {
  assert.equal(fs.existsSync(path.join(ROOT, "lib", "workspace", "dossier-decisions.ts")), false);
  assert.equal(fs.existsSync(path.join(ROOT, "app", "components", "workspace", "approved", "live-shell.tsx")), false);
  assert.equal(fs.existsSync(path.join(ROOT, "lib", "credit-policy.ts")), false);
});

test("normalizeTier unifies tariffs to FREE | FULL and maps legacy BASIC to FREE", () => {
  assert.equal(normalizeTier("FULL"), "FULL");
  assert.equal(normalizeTier("full"), "FULL");
  assert.equal(normalizeTier("FREE"), "FREE");
  assert.equal(normalizeTier("BASIC"), "FREE");
  assert.equal(normalizeTier(""), "FREE");
  assert.equal(normalizeTier(null), "FREE");
  assert.equal(normalizeTier(undefined), "FREE");
});

test("save-review-fields enforces FULL tier, agent does not bypass paywall, and admin/clients queries real user table", () => {
  const dossierRoute = fs.readFileSync(path.join(ROOT, "app", "api", "dossier", "route.ts"), "utf8");
  const saveBlock = dossierRoute.slice(dossierRoute.indexOf("action==='save-review-fields'"), dossierRoute.indexOf("action==='manual-debt'"));
  assert.match(saveBlock, /dossierTier\(pool,user,company\)!=='FULL'/);

  const wsModelRoute = fs.readFileSync(path.join(ROOT, "app", "api", "workspace-model", "route.ts"), "utf8");
  assert.doesNotMatch(wsModelRoute, /privileged:\s*user\.isAdmin\s*\|\|\s*access\.access\s*===\s*["']agent["']/);

  const aiRoute = fs.readFileSync(path.join(ROOT, "app", "api", "ai-analyst", "route.ts"), "utf8");
  assert.doesNotMatch(aiRoute, /privileged:\s*user\.isAdmin\s*\|\|\s*access\.access\s*===\s*["']agent["']/);

  const adminClients = fs.readFileSync(path.join(ROOT, "app", "api", "admin", "clients", "route.ts"), "utf8");
  assert.match(adminClients, /FROM\s+"user"\s+u/);
  assert.match(adminClients, /LEFT JOIN\s+platform_roles/);
  assert.doesNotMatch(adminClients, /FROM\s+users\b/);
});
