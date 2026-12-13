import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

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

test("CI guard: 0 cyclic imports inside lib/credit-engine/**", () => {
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

test("CI guard: 0 forbidden leaks from lib/credit-engine/** into prescore, workspace, app, credit-lab, or contracts upward", () => {
  const files = collectFiles(CREDIT_ENGINE_DIR, /\.(?:ts|tsx|mts)$/);
  const violations = [];
  for (const file of files) {
    const rel = path.relative(ROOT, file);
    for (const spec of relativeImports(fs.readFileSync(file, "utf8"))) {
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
    }
  }
  assert.deepEqual(violations, []);
});

test("CI guard: 0 broken relative imports across app/, lib/, and tests/", () => {
  const broken = [];
  for (const dir of ["app", "lib", "tests"]) {
    for (const file of collectFiles(path.join(ROOT, dir))) {
      const rel = path.relative(ROOT, file);
      for (const spec of relativeImports(fs.readFileSync(file, "utf8"))) {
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

test("CI guard: removed legacy files stay deleted", () => {
  for (const removed of [
    "lib/workspace/dossier-decisions.ts",
    "app/components/workspace/approved/live-shell.tsx",
    "lib/credit-policy.ts",
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT, removed)), false, `Legacy file returned: ${removed}`);
  }
});

test("CI guard: protected parsers and OCR modules from AGENTS.md remain intact", () => {
  const protectedFiles = [
    "lib/credit-engine/server/document-extraction.ts",
    "lib/credit-engine/bank-intake.ts",
    "lib/document-poc/financial.ts",
    "lib/document-poc/financial-layout.ts",
    "lib/workspace/bank-xlsx-intake.ts",
    "lib/workspace/account51-card.ts",
    "lib/workspace/one-c-ledger.ts",
    "lib/workspace/ledger-import.ts",
    "lib/workspace/reviewed-financial.ts",
    "lib/workspace/bureau-review.ts",
    "lib/credit-history.ts",
    "lib/credit-history-okb.ts",
  ];
  for (const file of protectedFiles) {
    assert.equal(fs.existsSync(path.join(ROOT, file)), true, `Protected parser missing: ${file}`);
  }
});

test("CI guard: GET /api/workspace-model has zero DB INSERT/UPDATE/DELETE mutations", () => {
  const route = fs.readFileSync(path.join(ROOT, "app", "api", "workspace-model", "route.ts"), "utf8");
  assert.doesNotMatch(route, /\b(?:INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b/i);
});

test("CI guard: GET /api/dossier-pack has zero DB INSERT/UPDATE/DELETE mutations", () => {
  const route = fs.readFileSync(path.join(ROOT, "app", "api", "dossier-pack", "route.ts"), "utf8");
  assert.doesNotMatch(route, /\b(?:INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b/i);
});

test("CI guard: 0 runtime CREATE TABLE / ALTER TABLE DDL statements in app/api/**", () => {
  const apiFiles = collectFiles(path.join(ROOT, "app", "api"), /\.(?:ts|tsx|mts|mjs|js)$/);
  const offenders = [];
  for (const file of apiFiles) {
    const src = fs.readFileSync(file, "utf8");
    if (/\b(?:CREATE\s+TABLE|ALTER\s+TABLE)\b/i.test(src)) {
      offenders.push(path.relative(ROOT, file));
    }
  }
  assert.deepEqual(offenders, []);
});

