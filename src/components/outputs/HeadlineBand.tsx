import { useTranslation } from 'react-i18next'
import { type RelevanceContext, shouldShowKpi } from '@/engines/outputRelevance'
import { formatNumber } from '@/hooks'
import type {
  PerformanceResult,
  ResilienceResult,
  SustainabilityResult,
  VolumetryResult,
} from '@/types/results'
import type { Topology } from '@/types/topology'
import { AnimatedBytes, AnimatedPercent } from './AnimatedCounter'
import { MetricCard } from './MetricCard'

interface HeadlineBandProps {
  volumetry: VolumetryResult
  performance: PerformanceResult
  resilience: ResilienceResult | null
  sustainability: SustainabilityResult
  topology: Topology
  onRunSurvival: () => void
}

export function HeadlineBand({
  volumetry,
  performance,
  resilience,
  sustainability,
  topology,
  onRunSurvival,
}: HeadlineBandProps) {
  const { t } = useTranslation('output')
  const ctx: RelevanceContext = {
    topology,
    volumetry,
    sustainability,
    hasResilienceResult: resilience != null,
    hasBackup: false,
  }
  const peakIops = Math.max(performance.maxReadIOPS, performance.maxWriteIOPS)

  return (
    <div className="panel">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {shouldShowKpi('usable', ctx) && (
          <MetricCard label={t('headline.usable')} tint="capacity">
            <AnimatedBytes value={volumetry.usableCapacity} />
          </MetricCard>
        )}
        {shouldShowKpi('effective', ctx) && (
          <MetricCard label={t('headline.effective')} tint="safe">
            <AnimatedBytes value={volumetry.effectiveCapacity} />
          </MetricCard>
        )}
        {shouldShowKpi('efficiency', ctx) && (
          <MetricCard label={t('headline.efficiency')} tint="primary">
            <AnimatedPercent value={volumetry.efficiency} />
          </MetricCard>
        )}
        {shouldShowKpi('peakIops', ctx) && (
          <MetricCard label={t('headline.peakIops')} tint="primary">
            <span className="font-mono">{formatNumber(Math.round(peakIops))}</span>
          </MetricCard>
        )}
        {shouldShowKpi('survival', ctx) && resilience ? (
          <MetricCard label={t('headline.survival')} tint="safe">
            <span className="font-mono">{resilience.survivalPercent}</span>
          </MetricCard>
        ) : (
          <MetricCard label={t('headline.survival')} tint="safe">
            <button
              type="button"
              onClick={onRunSurvival}
              className="px-3 py-2 text-xs font-medium rounded bg-primary-600 hover:bg-primary-500 text-white transition-colors"
            >
              {t('headline.runSurvival')}
            </button>
          </MetricCard>
        )}
        {shouldShowKpi('annualEnergy', ctx) && (
          <MetricCard label={t('headline.annualEnergy')} tint="overhead">
            <span className="font-mono">
              {formatNumber(Math.round(sustainability.annualEnergyKwh))}
              <span className="text-sm text-slate-500 dark:text-slate-400 ml-1">kWh</span>
            </span>
          </MetricCard>
        )}
      </div>
    </div>
  )
}
