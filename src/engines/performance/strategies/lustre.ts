import type { LustreOptions } from '@/types/topology'
import type { PerformanceStrategy } from './PerformanceStrategy'

/**
 * Lustre performance strategy.
 *
 * Each OST is a local RAID volume, so the write penalty is the local RAID's penalty
 * (RAID6/RAIDz2 = 6x, RAID10 = 2x, single disk = 1x) multiplied by `flrMirrors` — FLR
 * writes every file to each mirror. Wire amplification for FLR is modelled separately in
 * `NETWORK_MODEL_BY_TOPOLOGY` (bottleneck-chain.ts). Stripe count/size are per-file
 * tunables and are not consulted: figures here are cluster aggregates.
 */
export const lustrePerformanceStrategy: PerformanceStrategy = {
  getWritePenalty(level: string, options?: unknown): number {
    const opts = options as Pick<LustreOptions, 'flrMirrors'> | undefined

    let base: number
    switch (level) {
      case 'lustre_raid6':
      case 'lustre_raidz2':
        base = 6
        break
      case 'lustre_raid10':
        base = 2
        break
      case 'lustre_single':
        base = 1
        break
      default:
        base = 6
    }

    return base * (opts?.flrMirrors ?? 1)
  },

  calculateIOPS(
    level: string,
    driveCount: number,
    driveIOPS: number,
    readPercent: number,
    options?: unknown,
  ): number {
    const writePenalty = this.getWritePenalty(level, options)
    const readFraction = readPercent / 100
    const writeFraction = 1 - readFraction
    const readIOPS = driveCount * driveIOPS * readFraction
    const writeIOPS = (driveCount * driveIOPS * writeFraction) / writePenalty
    return readIOPS + writeIOPS
  },
}
