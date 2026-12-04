/**
 * Lustre capacity card: the MDT floor (advisory, never subtracted from usable), the OST layout
 * (whole OSTs, stranded drives) and the two modelled reductions — the local filesystem reserve
 * (ldiskfs 5% / ZFS slop) and the FLR mirror factor. Mirrors the BeeGFS card's layout.
 */

import { useTranslation } from 'react-i18next'
import type { LustreCapacityDetails as LustreCapacityDetailsType } from '@/types/results'
import type { LustreTopology } from '@/types/topology'
import { CapacityRow } from './CapacityRow'

interface LustreCapacityDetailsProps {
  details: LustreCapacityDetailsType
  level: LustreTopology
}

const STATUS_COLOR: Record<LustreCapacityDetailsType['status'], string> = {
  ok: 'text-green-400',
  under: 'text-orange-400',
  unconfigured: 'text-slate-500 dark:text-slate-400',
}

export function LustreCapacityDetails({ details, level }: LustreCapacityDetailsProps) {
  const { t } = useTranslation('output')
  const {
    mdtFloorBytes,
    mdtFloorPerMdtBytes,
    domPayloadBytes,
    mdtUsableBytes,
    status,
    ostCount,
    strandedDrives,
    mdtCount,
    flrMirrors,
    extraReservePercent,
  } = details

  const statusLabel =
    status === 'ok'
      ? t('capacity.lustre.statusOk')
      : status === 'under'
        ? t('capacity.lustre.statusUnder')
        : t('capacity.lustre.statusUnconfigured')

  return (
    <div className="space-y-1">
      <CapacityRow
        label={t('capacity.lustre.mdtFloor')}
        bytes={mdtFloorBytes}
        description={t('capacity.lustre.mdtFloorDesc')}
        highlight
        color="text-primary-400"
      />

      <CapacityRow
        label={t('capacity.lustre.mdtFloorPerMdt')}
        bytes={mdtFloorPerMdtBytes}
        description={t('capacity.lustre.mdtFloorPerMdtDesc')}
      />

      {domPayloadBytes > 0 && (
        <CapacityRow
          label={t('capacity.lustre.domPayload')}
          bytes={domPayloadBytes}
          description={t('capacity.lustre.domPayloadDesc')}
        />
      )}

      <CapacityRow
        label={t('capacity.lustre.mdtUsable')}
        bytes={mdtUsableBytes}
        description={t('capacity.lustre.mdtUsableDesc')}
      />

      <div className="mt-4 pt-4 border-t border-slate-200 dark:border-surface-700">
        <h4 className="text-sm font-semibold text-slate-900 dark:text-white mb-2">
          {t('capacity.lustre.configTitle')}
        </h4>
        <div className="grid grid-cols-2 gap-2 text-sm">
          <div>
            <span className="text-slate-500 dark:text-slate-500">
              {t('capacity.lustre.status')}:
            </span>
            <span className={`ml-2 font-medium ${STATUS_COLOR[status]}`}>{statusLabel}</span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-500">
              {t('capacity.lustre.mdtCount')}:
            </span>
            <span className="text-slate-800 dark:text-slate-200 ml-2">{mdtCount}</span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-500">
              {t('capacity.lustre.ostCount')}:
            </span>
            <span className="text-slate-800 dark:text-slate-200 ml-2">{ostCount}</span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-500">
              {t('capacity.lustre.strandedDrives')}:
            </span>
            <span className="text-slate-800 dark:text-slate-200 ml-2">{strandedDrives}</span>
          </div>
        </div>
        <ul className="mt-3 list-disc pl-4 space-y-1 text-xs text-slate-500 dark:text-slate-400">
          <li>
            {level === 'lustre_raidz2'
              ? t('capacity.lustre.reserveZfs')
              : t('capacity.lustre.reserveLdiskfs', { percent: 5 + extraReservePercent })}
          </li>
          {level === 'lustre_raidz2' && extraReservePercent > 0 && (
            <li>{t('capacity.lustre.reserveExtra', { percent: extraReservePercent })}</li>
          )}
          <li>{flrMirrors === 2 ? t('capacity.lustre.flrOn') : t('capacity.lustre.flrOff')}</li>
        </ul>
      </div>
    </div>
  )
}
