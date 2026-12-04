/**
 * Panel-side OST derivation for Lustre, built on the engine's own `resolveLustreUsableDrives`
 * (real tiering resolution and hot-spare scaling) and `getLustreOstLayout`, so
 * `LustreOptionsPanel` can show a live OST / stranded-drive count before a result exists
 * without ever disagreeing with `lustreDetails` once one does.
 */

import {
  getLustreOstLayout,
  resolveLustreUsableDrives,
} from '@/engines/volumetry/strategies/lustre'
import type { LustreOptions } from '@/types/topology'

export interface LustrePanelDerivedOsts {
  ostCount: number
  strandedDrives: number
}

/** Derive `{ ostCount, strandedDrives }` from the same inputs and formula the engine uses. */
export function deriveLustreOsts(
  driveCount: number,
  serverCount: number,
  hotSpares: number,
  lustreOptions: LustreOptions,
): LustrePanelDerivedOsts {
  const usableDrives = resolveLustreUsableDrives(driveCount, serverCount, hotSpares, lustreOptions)
  const { ostCount, strandedDrives } = getLustreOstLayout(usableDrives, lustreOptions.drivesPerOst)
  return { ostCount, strandedDrives }
}
