/**
 * Microsoft Storage Spaces Direct (S2D) volumetry strategy.
 *
 * Supports: Simple, Mirror (2-way/3-way), Parity, Dual Parity, MAP, plus the 2-server-only
 * Nested Mirror (25%) and Nested MAP, per Microsoft Learn "Nested resiliency for Azure Local"
 * (rev. 2025-08-22).
 * The rebuild reserve is handled by the main volumetry engine (raw, before efficiency).
 */

import type { S2DOptions } from '@/types/topology'
import type { VolumetryStrategy } from './VolumetryStrategy'

/** Options passed to the S2D data-fraction calculation. */
export interface S2DDataFractionOptions extends S2DOptions {
  /** All-flash (SSD/NVMe) vs hybrid (contains HDD) — selects the dual-parity table. */
  isAllFlash?: boolean
}

/**
 * Dual-parity (erasure coding) storage efficiency by fault-domain count.
 *
 * Microsoft publishes two stepped tables — the parity layout (and thus efficiency) differs
 * between all-flash and hybrid clusters. Verified against Microsoft Learn "Fault tolerance and
 * storage efficiency on Azure Local and Windows Server clusters" (rev. 2025-08-22):
 *
 * All-flash: 4–6 RS 2+2 50% · 7–8 RS 4+2 66.7% · 9–15 RS 6+2 75% · 16 LRC(12,2,1) 80%
 * Hybrid:    4–6 RS 2+2 50% · 7–11 RS 4+2 66.7% · 12–16 LRC(8,2,1) 72.7%
 *
 * Dual parity requires ≥4 fault domains; N is clamped to [4, 16].
 *
 * @param faultDomains - Number of fault domains (nodes)
 * @param isAllFlash - Whether the cluster is all-flash (true) or hybrid (false)
 * @returns Storage efficiency fraction (0-1)
 */
export function getS2DDualParityEfficiency(faultDomains: number, isAllFlash: boolean): number {
  const n = Math.max(4, Math.min(16, Math.floor(faultDomains)))

  if (n <= 6) return 0.5 // RS 2+2

  if (isAllFlash) {
    if (n <= 8) return 2 / 3 // RS 4+2 → 66.7%
    if (n <= 15) return 0.75 // RS 6+2 → 75%
    return 0.8 // LRC (12,2,1) → 80%
  }

  // Hybrid
  if (n <= 11) return 2 / 3 // RS 4+2 → 66.7%
  return 8 / 11 // LRC (8,2,1) → 72.7%
}

/**
 * Nested mirror-accelerated parity efficiency (2 servers).
 * Microsoft table: 4 drives/server 35.7/34.1/32.6% ... 7+ drives 40.0/37.5/35.3% for 10/20/30%
 * mirror. Per-server drives are clamped to [4, 7]; the table stops at 7+.
 * Mirror tier = four copies (25%); parity tier = (d-1)/d on each server, mirrored across both.
 *
 * @param drivesPerServer - Capacity drives per server
 * @param mirrorShare - Mirror share of the volume (0.1, 0.2 or 0.3)
 * @returns Storage efficiency fraction (0-1)
 */
export function getNestedMapEfficiency(drivesPerServer: number, mirrorShare: number): number {
  const d = Math.max(4, Math.min(7, Math.floor(drivesPerServer)))
  return 1 / (2 * (mirrorShare / 0.5 + (1 - mirrorShare) / ((d - 1) / d)))
}

export const s2dStrategy: VolumetryStrategy = {
  calculateDataFraction(level: string, driveCount: number, options?: unknown): number {
    const s2dOptions = options as S2DDataFractionOptions | undefined
    const isAllFlash = s2dOptions?.isAllFlash ?? true

    switch (level) {
      case 'simple':
        // No redundancy - 100% efficiency
        return 1.0

      case 'mirror':
        // Mirror: efficiency = 1 / copies (2-way or 3-way)
        return 1 / (s2dOptions?.mirrorCopies ?? 2)

      case 'parity':
        // Single parity across fault domains
        // Handle division by zero
        if (!s2dOptions || s2dOptions.faultDomains === 0) return 0
        return (s2dOptions.faultDomains - 1) / s2dOptions.faultDomains

      case 'dual_parity':
        // Dual parity: Microsoft's stepped Reed-Solomon/LRC efficiency (all-flash vs hybrid)
        if (!s2dOptions || s2dOptions.faultDomains === 0) return 0
        return getS2DDualParityEfficiency(s2dOptions.faultDomains, isAllFlash)

      case 'map': {
        // MAP (Mirror-Accelerated Parity): hybrid layout, mirror share (default 20%) / rest parity.
        // The parity portion uses the same stepped dual-parity efficiency.
        const mirrorShare = (s2dOptions?.mapMirrorPercent ?? 20) / 100
        const mirrorPortion = mirrorShare / (s2dOptions?.mirrorCopies ?? 2)
        if (!s2dOptions || s2dOptions.faultDomains === 0) return mirrorPortion
        const parityPortion =
          (1 - mirrorShare) * getS2DDualParityEfficiency(s2dOptions.faultDomains, isAllFlash)
        return mirrorPortion + parityPortion
      }

      case 'nested_mirror':
        // Nested two-way mirror: four data copies across two servers
        return 0.25

      case 'nested_map':
        if (!s2dOptions || s2dOptions.faultDomains === 0) return 0
        return getNestedMapEfficiency(
          Math.floor(driveCount / s2dOptions.faultDomains),
          (s2dOptions.mapMirrorPercent ?? 20) / 100,
        )

      default:
        // Unknown S2D level - return 100%
        return 1.0
    }
  },

  // S2D rebuild reserve is calculated in the main volumetry engine (raw, before efficiency).
  // calculateOverhead not applicable here.
}
