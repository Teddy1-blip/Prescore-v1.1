export type OcrSourceLike = {
  id?: string;
  status?: string | null;
};

export type OcrReviewLike = {
  id?: string;
  ocr?: { through: number; total: number } | null;
};

export const OCR_TERMINAL_STATUSES = new Set([
  "READY",
  "REVIEW",
  "ERROR",
  "FAILED",
  "EMPTY",
  "STALE",
  "NOT_REQUESTED",
]);

export const OCR_PENDING_STATUSES = new Set([
  "PROCESSING",
  "PENDING",
  "QUEUED",
]);

export const OCR_POLL_TIMEOUT_MS = 180_000;

export function hasPendingOcrDocuments(
  sources: ReadonlyArray<OcrSourceLike> | null | undefined,
  reviews: ReadonlyArray<OcrReviewLike> | null | undefined = [],
): boolean {
  if (Array.isArray(sources)) {
    for (const s of sources) {
      const st = String(s?.status ?? "").trim().toUpperCase();
      if (OCR_PENDING_STATUSES.has(st)) return true;
    }
  }
  if (Array.isArray(reviews)) {
    for (const r of reviews) {
      if (r?.ocr && Number.isFinite(r.ocr.total) && r.ocr.total > 0 && r.ocr.through < r.ocr.total) {
        return true;
      }
    }
  }
  return false;
}

export function nextOcrPollDelayMs(attempt: number): number {
  const schedule = [4000, 5000, 7000, 10000, 15000];
  const idx = Math.max(0, Math.min(schedule.length - 1, Math.floor(attempt)));
  return schedule[idx];
}

export function ocrDocumentStatusLabelRu(status: string | null | undefined, needsReview = false): string {
  const st = String(status ?? "").trim().toUpperCase();
  if (st === "PROCESSING" || st === "PENDING" || st === "QUEUED") return "Идёт распознавание…";
  if (st === "READY") return needsReview ? "Нужна проверка цифр" : "Распознано и учтено в расчёте";
  if (st === "REVIEW") return "Нужна проверка цифр";
  if (st === "FAILED" || st === "ERROR") return "Ошибка обработки";
  if (st === "EMPTY") return "Без извлечённых данных";
  if (st === "STALE") return "Требует обновления";
  return "Ожидает обработки";
}
