import type React from 'react'

export type MetricTint =
  | 'primary'
  | 'capacity'
  | 'limit'
  | 'safe'
  | 'overhead'
  | 'parity'
  | 'neutral'

const TINT_VAR: Record<MetricTint, string> = {
  primary: 'var(--color-primary-500)',
  capacity: 'var(--color-capacity)',
  limit: 'var(--color-limit)',
  safe: 'var(--color-safe)',
  overhead: 'var(--color-overhead)',
  parity: 'var(--color-parity)',
  neutral: 'var(--color-slate-400)',
}

/**
 * Metric card: the colour lives in the top stripe and background tint, not the number.
 */
export function MetricCard({
  label,
  children,
  subvalue,
  tint = 'neutral',
}: {
  label: string
  children: React.ReactNode
  subvalue?: string
  tint?: MetricTint
}) {
  return (
    <div className="metric-card" style={{ '--tint': TINT_VAR[tint] } as React.CSSProperties}>
      <div className="text-2xl font-bold text-slate-900 dark:text-white">{children}</div>
      <p className="text-xs text-slate-500 dark:text-slate-400">{label}</p>
      {subvalue && <p className="text-xs text-slate-500 dark:text-slate-500 mt-1">{subvalue}</p>}
    </div>
  )
}
