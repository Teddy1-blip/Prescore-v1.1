import { useRef, useState, type FormEvent } from 'react';
import { Drawer } from './primitives';

export const BROKER_PRODUCTS = [
  'Оборотный кредит',
  'Кредитная линия',
  'Банковская гарантия',
  'Лизинг',
  'Факторинг',
  'Инвестиционный кредит',
] as const;

export const WRITTEN_CHANNELS = ['Telegram', 'Email', 'Чат в кабинете'] as const;

export type RequestInput = {
  product: string;
  amount: number;
  termMonths: number;
  contactChannel: string;
  contactValue: string;
  comment: string;
  consentAt: string;
  attachedPackage: string;
  next: string;
};

export function ApplicationForm({
  company,
  companyInn,
  attachedSources = [],
  close,
  save,
  product,
}: {
  company: string;
  companyInn?: string;
  attachedSources?: string[];
  product?: string;
  close: () => void;
  save: (d: RequestInput) => Promise<void>;
}) {
  const choices: string[] = [...BROKER_PRODUCTS];
  if (product && !choices.includes(product)) choices.unshift(product);
  const [channel, setChannel] = useState<string>('Telegram');
  const [contactValue, setContactValue] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);

  const packageSummary = attachedSources.length
    ? attachedSources.join(', ')
    : 'Профиль компании и реквизиты досье';

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending.current) return;
    if (!consent) {
      setError('Подтвердите согласие на передачу данных в банки-партнёры.');
      return;
    }
    const form = new FormData(e.currentTarget);
    const amount = Number(form.get('amount'));
    const termMonths = Number(form.get('termMonths'));
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      setError('Укажите корректную сумму финансирования в рублях.');
      return;
    }
    if (!Number.isSafeInteger(termMonths) || termMonths < 1 || termMonths > 180) {
      setError('Укажите срок от 1 до 180 месяцев.');
      return;
    }
    const contact = contactValue.trim();
    if (channel !== 'Чат в кабинете' && !contact) {
      setError(`Укажите контакт для письменной связи (${channel}).`);
      return;
    }
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const comment = String(form.get('comment') ?? '').trim();
      const contactLabel = channel === 'Чат в кабинете' ? 'Чат в кабинете' : `${channel}: ${contact}`;
      await save({
        product: String(form.get('product')),
        amount,
        termMonths,
        contactChannel: channel,
        contactValue: contact,
        comment,
        consentAt: new Date().toISOString(),
        attachedPackage: packageSummary,
        next: `Письменная связь (${contactLabel}) · срок ${termMonths} мес.`,
      });
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Заявка не сохранена. Повторите попытку.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <Drawer title="Подать заявку без звонков" company={company} close={close}>
      <p className="note cv2-nocalls-banner">
        Без телефонных продаж и холодных звонков — вся работа только письменно через поддержку.
      </p>
      <div className="cv2-attached-box">
        <strong>Автоматически прикрепляется к заявке</strong>
        <p>
          {company}
          {companyInn ? ` · ИНН ${companyInn}` : ''}
        </p>
        <small>Пакет документов: {packageSummary}</small>
      </div>
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          <label className="formfield">
            Продукт / цель
            <select name="product" defaultValue={product || choices[0]} required>
              {choices.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className="formfield">
            Сумма финансирования, ₽
            <input
              name="amount"
              type="number"
              step="10000"
              min="1"
              max="1000000000000"
              placeholder="Например: 5000000"
              required
            />
          </label>
          <label className="formfield">
            Желаемый срок, мес.
            <input name="termMonths" type="number" step="1" min="1" max="180" defaultValue="12" required />
          </label>
          <label className="formfield">
            Канал для письменной связи с поддержкой
            <select name="contactChannel" value={channel} onChange={(e) => setChannel(e.target.value)}>
              {WRITTEN_CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="formfield">
            {channel === 'Telegram'
              ? 'Контакт в Telegram'
              : channel === 'Email'
                ? 'Email для переписки'
                : 'Уточнение по связи (опционально)'}
            <input
              name="contactValue"
              value={contactValue}
              onChange={(e) => setContactValue(e.target.value)}
              maxLength={120}
              required={channel !== 'Чат в кабинете'}
              placeholder={
                channel === 'Telegram'
                  ? '@username'
                  : channel === 'Email'
                    ? 'name@company.ru'
                    : 'Сообщения появятся в чате раздела «Заявки»'
              }
            />
          </label>
          <label className="formfield">
            Комментарий (опционально)
            <textarea
              name="comment"
              rows={2}
              maxLength={500}
              placeholder="Например: нужен лимит под контракт или рефинансирование действующего кредита"
            />
          </label>
          <label className="cv2-consent-check">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              required
            />
            <span>
              Согласен на передачу данных компании, отчётности и выписок в банки-партнёры и финансовые маркетплейсы для подбора предложений.
            </span>
          </label>
          <button type="submit" className="btn primary" disabled={busy || !consent}>
            {busy ? 'Отправляем заявку…' : 'Отправить заявку без звонков'}
          </button>
        </fieldset>
        {error && <p role="alert">{error}</p>}
      </form>
    </Drawer>
  );
}

