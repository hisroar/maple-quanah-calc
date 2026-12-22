import type { UpgradeCurrency } from '@maple-opt/optimizer';

export function formatCurrency(amount: number, currency: UpgradeCurrency): string {
  if (!Number.isFinite(amount)) return '—';
  switch (currency) {
    case 'quanah_crystal':
      return `${Math.round(amount).toLocaleString()} QC`;
    case 'mapae_fragment':
      return `${Math.round(amount).toLocaleString()} Frags`;
    case 'meso': {
      if (amount >= 1e9) return `${(amount / 1e9).toFixed(2)}B`;
      if (amount >= 1e6) return `${(amount / 1e6).toFixed(1)}M`;
      return `${Math.round(amount).toLocaleString()} Meso`;
    }
  }
}

export function formatSignedPct(val: number, decimals = 2): string {
  const sign = val >= 0 ? '+' : '';
  return `${sign}${val.toFixed(decimals)}%`;
}

export function formatSignedInt(val: number): string {
  const rounded = Math.round(val);
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded.toLocaleString()}`;
}

export function formatHours(hours: number): string {
  if (!Number.isFinite(hours)) return '—';
  if (hours < 0.01) return '< 0.01 hr';
  return `${hours.toFixed(2)} hr`;
}

export function formatCompactPower(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return `${Math.round(n)}`;
}
