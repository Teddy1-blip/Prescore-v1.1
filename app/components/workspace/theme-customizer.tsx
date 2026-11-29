'use client';

import { useEffect, useRef, useState } from 'react';
import { Palette, RotateCcw } from 'lucide-react';
import './theme-customizer.css';

export type ThemeTone = 'corporate' | 'light' | 'warm' | 'dark';
export type ThemeRadius = 'sharp' | 'soft';

export type PrescoreUiTheme = {
  tone: ThemeTone;
  accent: string;
  radius: ThemeRadius;
};

const STORAGE_KEY = 'prescore_ui_theme_v1';
const THEME_EVENT = 'prescore-ui-theme-change';

const DEFAULT_THEME: PrescoreUiTheme = {
  tone: 'corporate',
  accent: '#0F62FE',
  radius: 'sharp',
};

const TONES: ReadonlyArray<{ id: ThemeTone; label: string; preview: string }> = [
  { id: 'corporate', label: 'Корпоративный', preview: 'linear-gradient(90deg, #161616 40%, #F4F4F4 40%)' },
  { id: 'light', label: 'Светлый', preview: 'linear-gradient(90deg, #FFFFFF 45%, #F7F8FA 45%)' },
  { id: 'warm', label: 'Тёплый', preview: 'linear-gradient(90deg, #23201C 40%, #F6F4EF 40%)' },
  { id: 'dark', label: 'Тёмный', preview: 'linear-gradient(90deg, #0B0D11 40%, #171A21 40%)' },
];

const ACCENTS: ReadonlyArray<{ label: string; hex: string }> = [
  { label: 'Синий', hex: '#0F62FE' },
  { label: 'Изумрудный', hex: '#0E9F6E' },
  { label: 'Индиго', hex: '#4F46E5' },
  { label: 'Янтарный', hex: '#D97706' },
  { label: 'Бордовый', hex: '#BE123C' },
  { label: 'Графит', hex: '#262626' },
];

const RADII: ReadonlyArray<{ id: ThemeRadius; label: string }> = [
  { id: 'sharp', label: 'Строгая (2px)' },
  { id: 'soft', label: 'Мягкая (10px)' },
];

function isHexColor(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value);
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function contrastForeground(hex: string): '#111111' | '#FFFFFF' {
  const [r, g, b] = hexToRgb(hex);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? '#111111' : '#FFFFFF';
}

function darkenHex(hex: string, factor = 0.86): string {
  const [r, g, b] = hexToRgb(hex);
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n * factor)));
  const toHex = (n: number) => clamp(n).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function normalizeTheme(raw: unknown): PrescoreUiTheme {
  if (!raw || typeof raw !== 'object') return DEFAULT_THEME;
  const candidate = raw as Partial<PrescoreUiTheme>;
  const tone: ThemeTone =
    candidate.tone === 'corporate' ||
    candidate.tone === 'light' ||
    candidate.tone === 'warm' ||
    candidate.tone === 'dark'
      ? candidate.tone
      : DEFAULT_THEME.tone;
  const accent =
    typeof candidate.accent === 'string' && isHexColor(candidate.accent)
      ? candidate.accent.toUpperCase()
      : DEFAULT_THEME.accent;
  const radius: ThemeRadius =
    candidate.radius === 'sharp' || candidate.radius === 'soft'
      ? candidate.radius
      : DEFAULT_THEME.radius;
  return { tone, accent, radius };
}

function applyThemeToDocument(theme: PrescoreUiTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-tone', theme.tone);
  root.setAttribute('data-radius', theme.radius);
  const [r, g, b] = hexToRgb(theme.accent);
  const softAlpha = theme.tone === 'dark' ? 0.2 : 0.1;
  const borderAlpha = theme.tone === 'dark' ? 0.45 : 0.35;
  root.style.setProperty('--accent', theme.accent);
  root.style.setProperty('--accent-hover', darkenHex(theme.accent));
  root.style.setProperty('--accent-fg', contrastForeground(theme.accent));
  root.style.setProperty('--accent-soft', `rgba(${r}, ${g}, ${b}, ${softAlpha})`);
  root.style.setProperty('--accent-border', `rgba(${r}, ${g}, ${b}, ${borderAlpha})`);
}

function readStoredTheme(): PrescoreUiTheme {
  if (typeof window === 'undefined') return DEFAULT_THEME;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_THEME;
    return normalizeTheme(JSON.parse(raw));
  } catch {
    return DEFAULT_THEME;
  }
}

export function ThemeCustomizer({ variant = 'surface' }: { variant?: 'surface' | 'dark-bar' }) {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<PrescoreUiTheme>(DEFAULT_THEME);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stored = readStoredTheme();
    setTheme(stored);
    applyThemeToDocument(stored);

    const onSync = () => {
      const next = readStoredTheme();
      setTheme(next);
      applyThemeToDocument(next);
    };
    window.addEventListener(THEME_EVENT, onSync);
    window.addEventListener('storage', onSync);
    return () => {
      window.removeEventListener(THEME_EVENT, onSync);
      window.removeEventListener('storage', onSync);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  function update(patch: Partial<PrescoreUiTheme>) {
    const next = normalizeTheme({ ...theme, ...patch });
    setTheme(next);
    applyThemeToDocument(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event(THEME_EVENT));
    } catch {
      /* ignore storage errors */
    }
  }

  function reset() {
    setTheme(DEFAULT_THEME);
    applyThemeToDocument(DEFAULT_THEME);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      window.dispatchEvent(new Event(THEME_EVENT));
    } catch {
      /* ignore storage errors */
    }
  }

  return (
    <div className="ptc-wrap" ref={wrapRef}>
      <button
        type="button"
        className={variant === 'dark-bar' ? 'ptc-trigger ptc-trigger-dark' : 'ptc-trigger'}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Цвет и тон"
        onClick={() => setOpen((v) => !v)}
      >
        <Palette size={15} aria-hidden="true" />
        <span className="ptc-trigger-label">Цвет и тон</span>
        <span className="ptc-swatch-dot" aria-hidden="true" />
      </button>

      {open && (
        <div className="ptc-popover" role="dialog" aria-label="Настройка цвета и тона">
          <div className="ptc-head">
            <strong>Цвет и тон</strong>
            <button type="button" className="ptc-reset" onClick={reset}>
              <RotateCcw size={12} aria-hidden="true" />
              Сбросить
            </button>
          </div>

          <div className="ptc-group">
            <span className="ptc-label">Тон интерфейса</span>
            <div className="ptc-tones">
              {TONES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="ptc-choice"
                  aria-pressed={theme.tone === item.id}
                  onClick={() => update({ tone: item.id })}
                >
                  <span className="ptc-tone-preview" style={{ background: item.preview }} aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="ptc-group">
            <span className="ptc-label">Акцентный цвет</span>
            <div className="ptc-accents">
              {ACCENTS.map((item) => (
                <button
                  key={item.hex}
                  type="button"
                  className="ptc-accent-btn"
                  title={item.label}
                  aria-label={item.label}
                  aria-pressed={theme.accent === item.hex}
                  style={{ background: item.hex }}
                  onClick={() => update({ accent: item.hex })}
                />
              ))}
              <label className="ptc-custom-color" title="Свой цвет">
                <input
                  type="color"
                  aria-label="Свой акцентный цвет"
                  value={theme.accent}
                  onChange={(e) => update({ accent: e.target.value })}
                />
                <span>Свой</span>
              </label>
            </div>
          </div>

          <div className="ptc-group">
            <span className="ptc-label">Геометрия</span>
            <div className="ptc-radii">
              {RADII.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="ptc-choice"
                  aria-pressed={theme.radius === item.id}
                  onClick={() => update({ radius: item.id })}
                >
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
