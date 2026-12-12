import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = process.cwd();
const CREDIT_ENGINE_DIR = path.join(ROOT, "lib", "credit-engine");

function collectFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectFiles(full));
    else if (/\.(?:ts|tsx|mjs|js)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test("lib/credit-engine/** has zero imports from lib/prescore", () => {
  const files = collectFiles(CREDIT_ENGINE_DIR);
  const violations = [];
  const pattern = /\b(?:from|import)\s*\(?["']([^"']*prescore(?:\.ts|\.js)?)["']/g;
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    for (const match of text.matchAll(pattern)) {
      violations.push(`${path.relative(ROOT, file)} -> ${match[1]}`);
    }
  }
  assert.deepEqual(violations, []);
});

test("lib/credit-engine/bank-intake.ts does not import lib/workspace or app", () => {
  const intakePath = path.join(CREDIT_ENGINE_DIR, "bank-intake.ts");
  const text = fs.readFileSync(intakePath, "utf8");
  assert.doesNotMatch(text, /["'][^"']*(?:workspace\/|\/app\/|\.\.\/\.\.\/app\/)/);
});

test("lib/prescore.ts is a thin compatibility adapter over bank-intake.ts without legacy B-Score", () => {
  const prescorePath = path.join(ROOT, "lib", "prescore.ts");
  const text = fs.readFileSync(prescorePath, "utf8");
  assert.match(text, /from\s+["']\.\/credit-engine\/bank-intake\.ts["']/);
  assert.doesNotMatch(text, /stabilityPoints|annuityPrincipal|scoreLabel/);
});
