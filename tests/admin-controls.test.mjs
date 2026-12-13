import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  bankControlKey,
  controlDefinitions,
  isKnownControlKey,
  productControlKey,
} from "../lib/admin-controls.ts";

test("exposes live broker bank and product controls without legacy credit-policy rules", () => {
  const categories = new Set(controlDefinitions.map((item) => item.category));
  assert.deepEqual(categories, new Set(["bank", "product"]));
  assert.ok(controlDefinitions.filter((item) => item.category === "bank").length >= 20);
  assert.ok(controlDefinitions.filter((item) => item.category === "product").length >= 5);
  assert.equal(isKnownControlKey(productControlKey("Овердрафт")), true);
  assert.equal(bankControlKey("Тест Банк"), "bank:тест-банк");
});

test("every header-authenticated page is forced dynamic", async () => {
  for (const file of ["app/login/page.tsx", "app/dashboard/layout.tsx", "app/agent/layout.tsx", "app/admin/page.tsx", "app/prescore-control/page.tsx", "app/report/[id]/page.tsx"]) {
    const source = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
    assert.match(source, /export const dynamic = ["']force-dynamic["']/);
  }
});

test("login hub exposes client and agent but keeps internal administration private", async () => {
  const login = await readFile(new URL("../app/login/page.tsx", import.meta.url), "utf8");
  const landing = await readFile(new URL("../app/components/landing-v3/landing.tsx", import.meta.url), "utf8");
  assert.match(login, /href="\/dashboard"/);
  assert.match(login, /href="\/agent"/);
  assert.doesNotMatch(login, /href="\/(?:admin|prescore-control)"/);
  assert.doesNotMatch(login, /ЛК администратора/);
  assert.match(landing, /href=\{configuredAppLink\('\/agent'\)\}/);
  assert.doesNotMatch(landing, /href="\/(?:admin|prescore-control)"/);
});
