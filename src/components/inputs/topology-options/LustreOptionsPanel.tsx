/**
 * Lustre topology options panel.
 *
 * Controls: OST width (drives per OST, with derived OST count / stranded drives), FLR mirror
 * copies (1 or 2), the MDT sizing inputs (expected files, MDT count, Data-on-MDT payload), an
 * extra filesystem reserve, and an explicit `metadataTargets` opt-in gating MDT drive sizing
 * via TieringPanel — the same switch BeeGFS uses, so filling in the MDT pickers can never
 * silently replace the OST drive selection from the Hardware panel (see resolveTiering in
 * src/engines/shared/tiering.ts).
 *
 * The assumptions block at the bottom states what the capacity figure leaves out; the sources
 * and formulas are in docs/ENGINES.md.
 */

import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { InfoTooltip } from '@/components/common'
import {
  Label,
  NumberInput,
  SegmentedControl,
  Slider,
  Toggle,
} from '@/components/common/FormControls'
import { TieringPanel } from '@/components/inputs/TieringPanel'
import { deriveLustreOsts } from '@/components/inputs/topology-options/lustrePanelHelpers'
import { useConfigStore } from '@/store'
import { DEFAULT_TIERING_CONFIG } from '@/types'

export function LustreOptionsPanel() {
  const { t } = useTranslation('topology')
  const { lustreOptions, driveCount, serverCount, hotSpares, setLustreOptions } = useConfigStore()

  // Same engine formula and hotSpares*serverCount / tiering branching useVolumetryCalc applies;
  // tests/components/lustrePanelHelpers.spec.ts pins it to lustreDetails.
  const { ostCount, strandedDrives } = useMemo(
    () => deriveLustreOsts(driveCount, serverCount, hotSpares, lustreOptions),
    [driveCount, serverCount, hotSpares, lustreOptions],
  )

  return (
    <div className="space-y-4 pt-3 border-t border-slate-200 dark:border-surface-700">
      <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
        {t('lustre.title')}
      </h4>

      <div className="space-y-2">
        <Label htmlFor="lustre-drives-per-ost" tooltip={t('lustre.drivesPerOstHint')}>
          {t('lustre.drivesPerOst')}
        </Label>
        <Slider
          id="lustre-drives-per-ost"
          value={lustreOptions.drivesPerOst}
          min={1}
          max={24}
          onChange={(v) => setLustreOptions({ drivesPerOst: v })}
        />
        <p className="text-xs text-slate-500">
          {t('lustre.drivesPerOstDerived', { osts: ostCount, stranded: strandedDrives })}
        </p>
      </div>

      <div className="space-y-2">
        <Label tooltip={t('lustre.flrMirrorsHint')}>{t('lustre.flrMirrors')}</Label>
        <SegmentedControl
          value={String(lustreOptions.flrMirrors)}
          options={[
            { value: '1', label: t('lustre.flrNone') },
            { value: '2', label: t('lustre.flrTwo') },
          ]}
          onChange={(v) => setLustreOptions({ flrMirrors: v === '2' ? 2 : 1 })}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="lustre-expected-files" tooltip={t('lustre.expectedFilesHint')}>
          {t('lustre.expectedFiles')}
        </Label>
        <NumberInput
          id="lustre-expected-files"
          value={lustreOptions.expectedFiles}
          min={0}
          step={1000000}
          onChange={(v) => setLustreOptions({ expectedFiles: Math.max(0, Math.floor(v)) })}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="lustre-mdt-count" tooltip={t('lustre.mdtCountHint')}>
          {t('lustre.mdtCount')}
        </Label>
        <Slider
          id="lustre-mdt-count"
          value={lustreOptions.mdtCount}
          min={1}
          max={16}
          onChange={(v) => setLustreOptions({ mdtCount: v })}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="lustre-dom-kib" tooltip={t('lustre.domKiBHint')}>
          {t('lustre.domKiB')}
        </Label>
        <Slider
          id="lustre-dom-kib"
          value={lustreOptions.domKiB}
          min={0}
          max={1024}
          step={16}
          onChange={(v) => setLustreOptions({ domKiB: v })}
          formatValue={(v) => `${v} KiB`}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="lustre-fs-overhead" tooltip={t('lustre.fsOverheadHint')}>
          {t('lustre.fsOverhead')}
        </Label>
        <Slider
          id="lustre-fs-overhead"
          value={lustreOptions.fsOverheadPercent}
          min={0}
          max={10}
          step={0.5}
          onChange={(v) => setLustreOptions({ fsOverheadPercent: v })}
          formatValue={(v) => `${v.toFixed(1)}%`}
        />
      </div>

      <Toggle
        id="lustre-metadata-targets"
        label={t('lustre.metadataTargetsToggle')}
        checked={lustreOptions.metadataTargets}
        onChange={(v) => setLustreOptions({ metadataTargets: v })}
        tooltip={t('lustre.metadataTargetsToggleHint')}
      />

      {lustreOptions.metadataTargets && (
        <div className="space-y-2 pt-2">
          <h5 className="flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-200">
            {t('lustre.metadataTargets')}
            <InfoTooltip content={t('lustre.metadataTargetsHint')} />
          </h5>
          <TieringPanel
            config={lustreOptions.tiering ?? DEFAULT_TIERING_CONFIG}
            onChange={(next) =>
              setLustreOptions({
                tiering: { ...DEFAULT_TIERING_CONFIG, ...lustreOptions.tiering, ...next },
              })
            }
            serverCount={serverCount}
            platform="lustre"
            showWorkingSet={false}
          />
        </div>
      )}

      <div className="space-y-1 pt-3 border-t border-slate-200 dark:border-surface-700">
        <h5 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
          {t('lustre.assumptionsTitle')}
        </h5>
        <ul className="list-disc pl-4 space-y-1 text-xs text-slate-500 dark:text-slate-400">
          <li>{t('lustre.assumptions.ldiskfs')}</li>
          <li>{t('lustre.assumptions.zfsSlop')}</li>
          <li>{t('lustre.assumptions.noErasureCoding')}</li>
          <li>{t('lustre.assumptions.flrResilience')}</li>
          <li>{t('lustre.assumptions.mdtBackend')}</li>
        </ul>
      </div>
    </div>
  )
}
