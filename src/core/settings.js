import { ENDLESS, LIMITS, MODES, PRESETS, SET_SIZES } from './config.js';

export const DEFAULT_SETTINGS = Object.freeze({
  mode: 'add',
  preset: 'hajimete',
  digits: PRESETS.hajimete.digits,
  terms: PRESETS.hajimete.terms,
  seconds: PRESETS.hajimete.seconds,
  setSize: 5,
  allowNegative: false,
});

function clampNumber(value, [min, max], fallback, round) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, round(value)));
}

const round2 = (v) => Math.round(v * 100) / 100;

/** どんな入力でも、必ず出題可能な設定を返す */
export function normalizeSettings(input) {
  const src = input !== null && typeof input === 'object' ? input : {};
  const d = DEFAULT_SETTINGS;
  const isPreset = typeof src.preset === 'string' && Object.hasOwn(PRESETS, src.preset);
  const presetId = isPreset ? src.preset : src.preset === 'custom' ? 'custom' : d.preset;
  const values = presetId === 'custom' ? src : PRESETS[presetId];
  return Object.freeze({
    mode: MODES.includes(src.mode) ? src.mode : d.mode,
    preset: presetId,
    digits: clampNumber(values.digits, LIMITS.digits, d.digits, Math.round),
    terms: clampNumber(values.terms, LIMITS.terms, d.terms, Math.round),
    seconds: clampNumber(values.seconds, LIMITS.seconds, d.seconds, round2),
    setSize: SET_SIZES.includes(src.setSize) ? src.setSize : d.setSize,
    allowNegative: src.allowNegative === true,
  });
}

export const isEndless = (settings) => settings.setSize === ENDLESS;
