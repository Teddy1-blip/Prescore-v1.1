import { financingOffers } from "./financing-offers.ts";
import { partnerCommissions } from "./partner-commissions.ts";
import { guaranteePolicies } from "./bank-guarantees.ts";

export type ControlCategory = "bank" | "product";
export type ControlDefinition = {
  controlKey: string;
  category: ControlCategory;
  label: string;
  groupName: string;
  description: string;
  enabledByDefault: boolean;
};
export type ControlSetting = ControlDefinition & { enabled: number; updatedAt?: string };
export type ControlState = { enabled: Record<string, boolean>; disabled: Set<string> };

type PreparedStatement = { bind: (...values: unknown[]) => PreparedStatement; run: () => Promise<unknown>; first: <T = unknown>() => Promise<T | null> };
type RuntimeDatabase = { prepare: (query: string) => PreparedStatement; batch: (statements: PreparedStatement[]) => Promise<Array<{ results: unknown[] }>> };

function slug(value: string) {
  return value.toLocaleLowerCase("ru-RU").replace(/ё/g, "е").replace(/[^a-zа-я0-9]+/g, "-").replace(/^-|-$/g, "");
}

export const bankControlKey = (provider: string) => `bank:${slug(provider)}`;
export const productControlKey = (product: string) => `product:${slug(product)}`;

const analysisProducts = [
  "Возобновляемая кредитная линия",
  "Овердрафт",
  "Факторинг",
  "Рефинансирование",
  "Банковская гарантия",
  "Банковская гарантия / контрактное финансирование",
  "Финансирование селлеров",
  "Лизинг",
  "МФО / краудлендинг",
];

function unique<T extends ControlDefinition>(items: T[]) {
  return [...new Map(items.map((item) => [item.controlKey, item])).values()];
}

export const controlDefinitions: ControlDefinition[] = unique([
  ...unique(financingOffers.map((offer) => ({ controlKey: bankControlKey(offer.provider), category: "bank" as const, label: offer.provider, groupName: offer.kind, description: "Управляет всеми маршрутами этой организации", enabledByDefault: true }))),
  ...unique(partnerCommissions.map((offer) => ({ controlKey: bankControlKey(offer.bank), category: "bank" as const, label: offer.bank, groupName: offer.kind, description: "Управляет маршрутами банка в агентской воронке", enabledByDefault: true }))),
  ...guaranteePolicies.filter((policy) => policy.providerConfirmed).map((policy) => ({ controlKey: bankControlKey(policy.provider), category: "bank" as const, label: policy.provider, groupName: "Банковские гарантии", description: "Управляет подтверждённым маршрутом банковской гарантии", enabledByDefault: true })),
  ...unique(financingOffers.flatMap((offer) => offer.products.map((product) => ({ controlKey: productControlKey(product), category: "product" as const, label: product, groupName: offer.kind, description: "Управляет показом продукта во всех подходящих маршрутах", enabledByDefault: true })))),
  ...analysisProducts.map((product) => ({ controlKey: productControlKey(product), category: "product" as const, label: product, groupName: "Аналитический вывод", description: "Управляет показом продукта в кредитном профиле и отчёте", enabledByDefault: true })),
  ...unique(partnerCommissions.map((offer) => ({ controlKey: productControlKey(offer.product), category: "product" as const, label: offer.product, groupName: offer.kind, description: "Управляет продуктом в агентской воронке", enabledByDefault: true }))),
]);

const definitionsByKey = new Map(controlDefinitions.map((item) => [item.controlKey, item]));
export const isKnownControlKey = (key: string) => definitionsByKey.has(key);

export async function ensureControlSettings(database: RuntimeDatabase) {
  await database.prepare(`CREATE TABLE IF NOT EXISTS control_settings (
    control_key TEXT PRIMARY KEY, category TEXT NOT NULL, label TEXT NOT NULL, group_name TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '', enabled INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
  const countResult = await database.batch([database.prepare("SELECT COUNT(*) AS count FROM control_settings")]);
  const existingCount = Number((countResult[0]?.results as Array<{ count?: number }> | undefined)?.[0]?.count ?? 0);
  if (existingCount >= controlDefinitions.length) return;
  const now = new Date().toISOString();
  for (let index = 0; index < controlDefinitions.length; index += 75) {
    await database.batch(controlDefinitions.slice(index, index + 75).map((item) => database.prepare(
      "INSERT OR IGNORE INTO control_settings (control_key, category, label, group_name, description, enabled, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).bind(item.controlKey, item.category, item.label, item.groupName, item.description, item.enabledByDefault ? 1 : 0, now)));
  }
}

export async function readControlSettings(database: RuntimeDatabase): Promise<ControlSetting[]> {
  await ensureControlSettings(database);
  const response = await database.batch([database.prepare("SELECT control_key AS controlKey, category, label, group_name AS groupName, description, enabled, updated_at AS updatedAt FROM control_settings")]);
  const rows = response[0]?.results as Array<{ controlKey: string; category: ControlCategory; label: string; groupName: string; description: string; enabled: number; updatedAt: string }>;
  const stored = new Map(rows.map((item) => [item.controlKey, item]));
  return controlDefinitions.map((definition) => ({ ...definition, ...(stored.get(definition.controlKey) ?? {}), enabled: stored.get(definition.controlKey)?.enabled ?? Number(definition.enabledByDefault) }));
}

export async function readControlState(database: RuntimeDatabase): Promise<ControlState> {
  const settings = await readControlSettings(database);
  const enabled = Object.fromEntries(settings.map((item) => [item.controlKey, Boolean(item.enabled)]));
  return { enabled, disabled: new Set(settings.filter((item) => !item.enabled).map((item) => item.controlKey)) };
}
