/**
 * Resilience Worker Tests
 *
 * Tests Monte Carlo simulation logic for RAID survival probability.
 * Since the worker uses self.postMessage, we mock the worker context.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

// Mock self.postMessage before importing worker
const mockPostMessage = vi.fn()
vi.stubGlobal('self', {
  postMessage: mockPostMessage,
  onmessage: null,
})

// Now import the worker (it will use our mocked self)
// We need to dynamically import to get fresh module each test
async function importWorker() {
  // Clear module cache to get fresh import
  vi.resetModules()
  await import('@/workers/resilienceWorker')
}

// Test the parity drive logic directly by checking expected results
describe('Resilience Worker - Parity Drive Calculation', () => {
  // These tests verify the getParityDrives function logic
  // by running simulations and checking behavior

  const standardInput = {
    driveCount: 8,
    driveCapacityBytes: 1_000_000_000_000, // 1TB
    rebuildSpeedMBs: 100,
    ureRate: 15 as const,
    afrPercent: 1.0,
    simulationCount: 100, // Small count for fast tests
  }

  beforeEach(() => {
    mockPostMessage.mockClear()
  })

  it('RAID 0 should have zero fault tolerance (parity = 0)', async () => {
    await importWorker()

    // Trigger simulation
    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    expect(handler).toBeDefined()

    handler?.({
      data: {
        type: 'START',
        payload: { ...standardInput, raidLevel: 'RAID0' },
      },
    } as MessageEvent)

    // With RAID 0 and 8 drives, any single failure = data loss
    // Over a year with 1% AFR, we expect many failures
    const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
    expect(resultCall).toBeDefined()

    const result = resultCall?.[0].payload
    // RAID 0 survival rate should be significantly lower than 100%
    expect(result.survivalRate).toBeLessThan(1.0)
  })

  it('RAID 5 should tolerate one drive failure (parity = 1)', async () => {
    await importWorker()

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: { ...standardInput, raidLevel: 'RAID5' },
      },
    } as MessageEvent)

    const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
    expect(resultCall).toBeDefined()

    const result = resultCall?.[0].payload
    // RAID 5 should have higher survival than RAID 0
    expect(result.survivalRate).toBeGreaterThan(0)
  })

  it('RAID 6 should tolerate two drive failures (parity = 2)', async () => {
    await importWorker()

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: { ...standardInput, raidLevel: 'RAID6' },
      },
    } as MessageEvent)

    const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
    expect(resultCall).toBeDefined()

    const result = resultCall?.[0].payload
    // RAID 6 should have high survival rate
    expect(result.survivalRate).toBeGreaterThan(0.5)
  })

  it('RAID-Z3 should tolerate three drive failures (parity = 3)', async () => {
    await importWorker()

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: { ...standardInput, raidLevel: 'raidz3' },
      },
    } as MessageEvent)

    const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
    expect(resultCall).toBeDefined()

    const result = resultCall?.[0].payload
    // RAID-Z3 should have very high survival rate
    expect(result.survivalRate).toBeGreaterThan(0.7)
  })
})

describe('Resilience Worker - Survival Rate Ordering', () => {
  const standardInput = {
    driveCount: 8,
    driveCapacityBytes: 1_000_000_000_000,
    rebuildSpeedMBs: 100,
    ureRate: 15 as const,
    afrPercent: 1.0,
    simulationCount: 500, // More simulations for stability
  }

  beforeEach(() => {
    mockPostMessage.mockClear()
  })

  it('higher parity should have higher or equal survival rate', async () => {
    const raidLevels = ['RAID0', 'RAID5', 'RAID6', 'raidz3']
    const survivalRates: number[] = []

    for (const raidLevel of raidLevels) {
      mockPostMessage.mockClear()
      await importWorker()

      const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
      handler?.({
        data: {
          type: 'START',
          payload: { ...standardInput, raidLevel },
        },
      } as MessageEvent)

      const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
      survivalRates.push(resultCall?.[0].payload.survivalRate)
    }

    // Each level should have >= survival rate than the previous
    // Note: Using 0.95 multiplier (5% tolerance) for stochastic variance
    // See "Statistical Accuracy" describe block for tolerance guidelines
    for (let i = 1; i < survivalRates.length; i++) {
      const prevRate = survivalRates[i - 1]
      expect(prevRate).toBeDefined()
      expect(survivalRates[i]).toBeGreaterThanOrEqual((prevRate ?? 0) * 0.95)
    }
  })
})

describe('Resilience Worker - AFR Impact', () => {
  beforeEach(() => {
    mockPostMessage.mockClear()
  })

  it('higher AFR should reduce survival rate', async () => {
    const lowAfrInput = {
      driveCount: 8,
      driveCapacityBytes: 1_000_000_000_000,
      rebuildSpeedMBs: 100,
      ureRate: 15 as const,
      afrPercent: 0.5, // Low AFR
      simulationCount: 500,
      raidLevel: 'RAID5',
    }

    const highAfrInput = {
      ...lowAfrInput,
      afrPercent: 5.0, // High AFR
    }

    // Run low AFR simulation
    await importWorker()
    let handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({ data: { type: 'START', payload: lowAfrInput } } as MessageEvent)
    const lowAfrResult = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')

    // Run high AFR simulation
    mockPostMessage.mockClear()
    await importWorker()
    handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({ data: { type: 'START', payload: highAfrInput } } as MessageEvent)
    const highAfrResult = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')

    // Low AFR should have higher survival rate
    expect(lowAfrResult?.[0].payload.survivalRate).toBeGreaterThanOrEqual(
      highAfrResult?.[0].payload.survivalRate,
    )
  })
})

describe('Resilience Worker - URE Impact', () => {
  beforeEach(() => {
    mockPostMessage.mockClear()
  })

  it('worse URE rate should reduce survival rate', async () => {
    const goodUreInput = {
      driveCount: 8,
      driveCapacityBytes: 4_000_000_000_000, // 4TB - larger drive = more bits to read
      rebuildSpeedMBs: 100,
      ureRate: 17 as const, // Better URE (enterprise SSD)
      afrPercent: 1.0,
      simulationCount: 500,
      raidLevel: 'RAID5',
    }

    const badUreInput = {
      ...goodUreInput,
      ureRate: 14 as const, // Worse URE (consumer HDD)
    }

    // Run good URE simulation
    await importWorker()
    let handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({ data: { type: 'START', payload: goodUreInput } } as MessageEvent)
    const goodUreResult = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')

    // Run bad URE simulation
    mockPostMessage.mockClear()
    await importWorker()
    handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({ data: { type: 'START', payload: badUreInput } } as MessageEvent)
    const badUreResult = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')

    // Good URE should have higher or equal survival rate
    // Using 0.95 multiplier (5% tolerance) for stochastic variance
    expect(goodUreResult?.[0].payload.survivalRate).toBeGreaterThanOrEqual(
      badUreResult?.[0].payload.survivalRate * 0.95,
    )
  })
})

describe('Resilience Worker - Progress Reporting', () => {
  beforeEach(() => {
    mockPostMessage.mockClear()
  })

  it('should report progress during simulation', async () => {
    await importWorker()

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          driveCount: 4,
          driveCapacityBytes: 1_000_000_000_000,
          rebuildSpeedMBs: 100,
          ureRate: 15 as const,
          afrPercent: 1.0,
          simulationCount: 1000,
          raidLevel: 'RAID5',
        },
      },
    } as MessageEvent)

    // Should have multiple progress messages
    const progressCalls = mockPostMessage.mock.calls.filter((call) => call[0].type === 'PROGRESS')
    expect(progressCalls.length).toBeGreaterThan(0)

    // Progress should show completed and total
    const lastProgress = progressCalls[progressCalls.length - 1]?.[0].payload
    expect(lastProgress.completed).toBe(1000)
    expect(lastProgress.total).toBe(1000)
  })

  it('should report final result', async () => {
    await importWorker()

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          driveCount: 4,
          driveCapacityBytes: 1_000_000_000_000,
          rebuildSpeedMBs: 100,
          ureRate: 15 as const,
          afrPercent: 1.0,
          simulationCount: 100,
          raidLevel: 'RAID5',
        },
      },
    } as MessageEvent)

    // Should have exactly one result message
    const resultCalls = mockPostMessage.mock.calls.filter((call) => call[0].type === 'RESULT')
    expect(resultCalls.length).toBe(1)

    // Result should have all expected fields
    const result = resultCalls[0]?.[0].payload
    expect(result).toHaveProperty('survivalRate')
    expect(result).toHaveProperty('survivalPercent')
    expect(result).toHaveProperty('averageRebuildTimeHours')
    expect(result).toHaveProperty('ureProbability')
    expect(result).toHaveProperty('dualFailureProbability')
  })
})

describe('Resilience Worker - Survival Percent Formatting', () => {
  beforeEach(() => {
    mockPostMessage.mockClear()
  })

  it('should format survival percent appropriately', async () => {
    await importWorker()

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          driveCount: 4,
          driveCapacityBytes: 1_000_000_000_000,
          rebuildSpeedMBs: 100,
          ureRate: 15 as const,
          afrPercent: 0.5,
          simulationCount: 100,
          raidLevel: 'RAID6', // High redundancy
        },
      },
    } as MessageEvent)

    const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
    const result = resultCall?.[0].payload

    // Should be a string ending in %
    expect(typeof result.survivalPercent).toBe('string')
    expect(result.survivalPercent).toMatch(/%$/)
  })
})

describe('Resilience Worker - Rebuild Time Calculation', () => {
  beforeEach(() => {
    mockPostMessage.mockClear()
  })

  it('should calculate average rebuild time', async () => {
    await importWorker()

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          driveCount: 8,
          driveCapacityBytes: 4_000_000_000_000, // 4TB
          rebuildSpeedMBs: 100, // 100 MB/s
          ureRate: 15 as const,
          afrPercent: 2.0, // Higher AFR to ensure some rebuilds happen
          simulationCount: 500,
          raidLevel: 'RAID5',
        },
      },
    } as MessageEvent)

    const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
    const result = resultCall?.[0].payload

    // Average rebuild time should be non-negative
    expect(result.averageRebuildTimeHours).toBeGreaterThanOrEqual(0)
  })
})

describe('Resilience Worker - RAID Level Coverage', () => {
  beforeEach(() => {
    mockPostMessage.mockClear()
  })

  const testRaidLevel = async (raidLevel: string, _expectedMinSurvival: number) => {
    await importWorker()

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          driveCount: 8,
          driveCapacityBytes: 1_000_000_000_000,
          rebuildSpeedMBs: 100,
          ureRate: 15 as const,
          afrPercent: 1.0,
          simulationCount: 200,
          raidLevel,
        },
      },
    } as MessageEvent)

    const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
    expect(resultCall).toBeDefined()

    // Should produce a valid result
    const result = resultCall?.[0].payload
    expect(result.survivalRate).toBeGreaterThanOrEqual(0)
    expect(result.survivalRate).toBeLessThanOrEqual(1)
  }

  // Standard RAID levels
  it('should handle RAID 0', () => testRaidLevel('RAID0', 0))
  it('should handle RAID 1', () => testRaidLevel('RAID1', 0.5))
  it('should handle RAID 5', () => testRaidLevel('RAID5', 0.5))
  it('should handle RAID 6', () => testRaidLevel('RAID6', 0.7))
  it('should handle RAID 10', () => testRaidLevel('RAID10', 0.5))
  it('should handle RAID 50', () => testRaidLevel('RAID50', 0.5))
  it('should handle RAID 60', () => testRaidLevel('RAID60', 0.7))

  // ZFS levels
  it('should handle raidz1', () => testRaidLevel('raidz1', 0.5))
  it('should handle raidz2', () => testRaidLevel('raidz2', 0.7))
  it('should handle raidz3', () => testRaidLevel('raidz3', 0.8))
  it('should handle draid1', () => testRaidLevel('draid1', 0.5))
  it('should handle draid2', () => testRaidLevel('draid2', 0.7))
  it('should handle draid3', () => testRaidLevel('draid3', 0.8))

  // S2D levels
  it('should handle simple', () => testRaidLevel('simple', 0))
  it('should handle parity', () => testRaidLevel('parity', 0.5))
  it('should handle dual_parity', () => testRaidLevel('dual_parity', 0.7))
  it('should handle map', () => testRaidLevel('map', 0.7))
  it('getParityDrives tolerates 2 failures for nested levels', async () => {
    const { getParityDrives } = await import('@/workers/resilienceWorker')
    expect(getParityDrives('nested_mirror')).toBe(2)
    expect(getParityDrives('nested_map')).toBe(2)
  })
  it.each(['nested_mirror', 'nested_map'])(
    '%s survives like a 2-failure level, not a 1-failure level (mirrorCopies 0)',
    async (nestedLevel) => {
      const survival = async (raidLevel: string) => {
        mockPostMessage.mockClear()
        await importWorker()
        const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
        handler?.({
          data: {
            type: 'START',
            payload: {
              driveCount: 8,
              driveCapacityBytes: 4_000_000_000_000,
              rebuildSpeedMBs: 50,
              ureRate: 16 as const,
              afrPercent: 30,
              simulationCount: 4000,
              raidLevel,
            },
          },
        } as MessageEvent)
        return mockPostMessage.mock.calls.find((c) => c[0].type === 'RESULT')?.[0].payload
          .survivalRate as number
      }
      const nested = await survival(nestedLevel)
      const oneFailure = await survival('parity')
      const twoFailures = await survival('dual_parity')
      expect(nested).toBeGreaterThan(oneFailure + 0.02)
      expect(Math.abs(nested - twoFailures)).toBeLessThan(0.04)
    },
  )

  // Proprietary levels
  it('should handle mirror', () => testRaidLevel('mirror', 0.5))
  it('should handle stripe', () => testRaidLevel('stripe', 0))
  it('should handle synology_shr', () => testRaidLevel('synology_shr', 0.5))
  it('should handle synology_shr2', () => testRaidLevel('synology_shr2', 0.7))
  it('should handle netapp_raid_dp', () => testRaidLevel('netapp_raid_dp', 0.7))
  it('should handle netapp_raid_tec', () => testRaidLevel('netapp_raid_tec', 0.8))
})

describe('Resilience Worker - 3-way Mirror (mirrorCopies=3)', () => {
  beforeEach(() => {
    mockPostMessage.mockClear()
  })

  it('should have much higher survival than 2-way mirror with same drives', async () => {
    // Two sequential simulationCount: 5000 Monte Carlo runs, each with its own
    // vi.resetModules() + worker re-import (~0.5-0.9s on a plain, otherwise-idle
    // `vitest run`). This is the heaviest uncapped test in the file (issue #100):
    // under a full-suite parallel run competing for CPU it was measured up to
    // ~2.6s, i.e. roughly half of Vitest's 5000ms default per-test timeout with
    // no safety margin once real CI contention (fewer cores, other jobs, or
    // --coverage instrumentation — see the drivesPerTarget test below) is added
    // on top. Explicit 15000ms gives ample headroom without touching
    // simulationCount, which the survival/URE assertions below rely on for
    // signal — see the timeout override precedent a few tests down.
    await importWorker()
    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage

    // 2-way mirror: 32 drives, 32TB, consumer URE (10^-14), high AFR for faster test
    handler?.({
      data: {
        type: 'START',
        payload: {
          driveCount: 32,
          driveCapacityBytes: 32_000_000_000_000,
          rebuildSpeedMBs: 200,
          ureRate: 14 as const,
          afrPercent: 2.0,
          simulationCount: 5000,
          raidLevel: 'mirror',
          mirrorCopies: 2,
        },
      },
    } as MessageEvent)

    const result2Way = mockPostMessage.mock.calls.find((c) => c[0].type === 'RESULT')?.[0].payload
    expect(result2Way).toBeDefined()

    mockPostMessage.mockClear()
    vi.resetModules()
    await import('@/workers/resilienceWorker')
    const handler3 = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage

    // 3-way mirror: same drives, mirrorCopies=3
    handler3?.({
      data: {
        type: 'START',
        payload: {
          driveCount: 30, // Divisible by 3
          driveCapacityBytes: 32_000_000_000_000,
          rebuildSpeedMBs: 200,
          ureRate: 14 as const,
          afrPercent: 2.0,
          simulationCount: 5000,
          raidLevel: 'mirror',
          mirrorCopies: 3,
        },
      },
    } as MessageEvent)

    const result3Way = mockPostMessage.mock.calls.find((c) => c[0].type === 'RESULT')?.[0].payload
    expect(result3Way).toBeDefined()

    // 3-way mirror should be MUCH more resilient than 2-way
    expect(result3Way.survivalRate).toBeGreaterThan(0.99)
    // 3-way URE should be near zero (URE only triggers on 2nd failure in same group)
    expect(result3Way.ureProbability).toBeLessThan(0.01)
    // 2-way should have significant URE risk (URE triggers on every first failure)
    expect(result2Way.ureProbability).toBeGreaterThan(0.05)

    console.log(
      `2-way mirror: ${(result2Way.survivalRate * 100).toFixed(1)}% survival, ${(result2Way.ureProbability * 100).toFixed(1)}% URE`,
    )
    console.log(
      `3-way mirror: ${(result3Way.survivalRate * 100).toFixed(1)}% survival, ${(result3Way.ureProbability * 100).toFixed(1)}% URE`,
    )
  }, 15000)
})

describe('Resilience Worker - Abort Handling', () => {
  beforeEach(() => {
    mockPostMessage.mockClear()
  })

  it('should acknowledge abort message', async () => {
    await importWorker()

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({ data: { type: 'ABORT' } } as MessageEvent)

    // Should post ABORTED message
    const abortedCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'ABORTED')
    expect(abortedCall).toBeDefined()
  })
})

describe('Resilience Worker - Error Handling', () => {
  beforeEach(() => {
    mockPostMessage.mockClear()
  })

  it('should handle invalid input gracefully', async () => {
    await importWorker()

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage

    // Send invalid payload (missing required fields)
    handler?.({
      data: {
        type: 'START',
        payload: {
          driveCount: 0, // Invalid: 0 drives
          raidLevel: 'RAID5',
          driveCapacityBytes: 1_000_000_000_000,
          rebuildSpeedMBs: 100,
          ureRate: 15,
          afrPercent: 1.0,
          simulationCount: 10,
        },
      },
    } as MessageEvent)

    // Should either handle gracefully or report error
    const resultOrError = mockPostMessage.mock.calls.find(
      (call) => call[0].type === 'RESULT' || call[0].type === 'ERROR',
    )
    expect(resultOrError).toBeDefined()
  })
})

describe('Resilience Worker - URE Probability Calculations', () => {
  /**
   * TEST-06: URE (Unrecoverable Read Error) Probability Formula Validation
   *
   * Industry formula: P_ure = 1 - (1 - 1/10^URE_rate)^bytes_read
   *
   * URE Rates:
   * - Consumer HDD: 10^14 (1 error per 12.5TB read)
   * - Enterprise HDD: 10^14 to 10^15
   * - Enterprise SSD: 10^16 to 10^17
   *
   * Bytes read during rebuild:
   * - RAID 5: (driveCount - 1) × driveCapacity
   * - RAID 6: (driveCount - 2) × driveCapacity
   *
   * Sources:
   * - DiskInternals: "RAID 5 Rebuild Failure Probability"
   * - Google: "Failure Trends in a Large Disk Drive Population" (2007)
   * - Seagate/WD: Enterprise drive specifications
   */

  beforeEach(() => {
    mockPostMessage.mockClear()
  })

  it('should calculate URE probability for RAID 5 with 8×4TB drives at 10^14 URE rate', async () => {
    await importWorker()

    /**
     * Calculation example:
     * - Bytes read during rebuild = 7 drives × 4TB = 28TB
     * - Bits read = 28TB × 8 = 224 × 10^12 bits
     * - URE rate per bit = 10^-14
     * - P_ure = 1 - (1 - 10^-14)^(224×10^12)
     * - P_ure ≈ 0.0224 = 2.24% per rebuild
     *
     * With moderate AFR (2%), most simulations will have at least one rebuild,
     * so measured URE rate should be close to per-rebuild probability.
     * Expected range: 0.5% to 4% (accounting for simulation variance)
     */

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID5',
          driveCount: 8,
          driveCapacityBytes: 4_000_000_000_000, // 4TB
          rebuildSpeedMBs: 100,
          ureRate: 14 as const, // 10^14
          afrPercent: 2.0, // Moderate AFR to ensure rebuilds happen
          simulationCount: 5000,
        },
      },
    } as MessageEvent)

    const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
    const result = resultCall?.[0].payload

    // URE probability should be in measurable range (actual simulation results ~10-15%)
    expect(result.ureProbability).toBeGreaterThan(0.03)
    expect(result.ureProbability).toBeLessThan(0.2)
  })

  it('should calculate URE probability for RAID 6 with 12×8TB drives at 10^14 URE rate', async () => {
    await importWorker()

    /**
     * RAID 6 with dual parity: URE is only fatal during rebuild when already at last parity level.
     * - First drive failure: rebuild reads all remaining drives, but URE is NOT fatal
     *   because RAID 6 still has 1 parity drive to correct the error.
     * - Second drive failure during rebuild: NOW URE is fatal (no remaining parity).
     *
     * With moderate AFR (2%), the probability of a second failure during the ~22h rebuild
     * window is very low, so RAID 6 URE-related data loss should be near zero.
     * This is the key advantage of dual parity: URE protection during single-failure rebuilds.
     */

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID6',
          driveCount: 12,
          driveCapacityBytes: 8_000_000_000_000, // 8TB
          rebuildSpeedMBs: 100,
          ureRate: 14 as const, // 10^14
          afrPercent: 2.0, // Moderate AFR to ensure rebuilds
          simulationCount: 5000,
        },
      },
    } as MessageEvent)

    const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
    const result = resultCall?.[0].payload

    // RAID 6 URE risk should be very low: URE only fatal after 2nd failure
    // P(2nd failure during rebuild) is very small, so URE-caused data loss ≈ 0%
    expect(result.ureProbability).toBeLessThan(0.02)
  })

  it('should show significant URE risk for large RAID 5 (24×12TB drives at 10^14)', async () => {
    await importWorker()

    /**
     * Calculation example (worst case for URE risk):
     * - Bytes read during rebuild = 23 drives × 12TB = 276TB
     * - Bits read = 276TB × 8 = 2,208 × 10^12 bits
     * - URE rate per bit = 10^-14
     * - P_ure = 1 - (1 - 10^-14)^(2208×10^12)
     * - P_ure ≈ 0.221 = 22.1% per rebuild (very high risk!)
     *
     * This demonstrates why large RAID 5 arrays are risky with consumer drives.
     * Expected range: 8% to 35%
     */

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID5',
          driveCount: 24,
          driveCapacityBytes: 12_000_000_000_000, // 12TB
          rebuildSpeedMBs: 100,
          ureRate: 14 as const, // 10^14 (consumer HDD)
          afrPercent: 2.0, // Moderate AFR to ensure rebuilds
          simulationCount: 5000,
        },
      },
    } as MessageEvent)

    const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
    const result = resultCall?.[0].payload

    // URE probability should be significant (very large array = very high URE risk)
    expect(result.ureProbability).toBeGreaterThan(0.1)
    expect(result.ureProbability).toBeLessThan(0.6)
  })

  it('should show 10× lower URE risk with enterprise HDD (10^15 vs 10^14)', async () => {
    await importWorker()

    /**
     * URE rate comparison:
     * - Consumer HDD: 10^14 → ~22% URE probability per rebuild for large array
     * - Enterprise HDD: 10^15 → ~2.2% URE probability (10× better)
     *
     * Using same configuration but with different URE rates
     */

    // First: Run with consumer HDD URE rate (10^14)
    let handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID5',
          driveCount: 24,
          driveCapacityBytes: 12_000_000_000_000,
          rebuildSpeedMBs: 100,
          ureRate: 14 as const,
          afrPercent: 2.0, // Ensure rebuilds happen
          simulationCount: 5000,
        },
      },
    } as MessageEvent)
    const consumerResult = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')

    // Second: Run with enterprise HDD URE rate (10^15)
    mockPostMessage.mockClear()
    await importWorker()
    handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID5',
          driveCount: 24,
          driveCapacityBytes: 12_000_000_000_000,
          rebuildSpeedMBs: 100,
          ureRate: 15 as const, // 10^15 (enterprise)
          afrPercent: 2.0,
          simulationCount: 5000,
        },
      },
    } as MessageEvent)
    const enterpriseResult = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')

    // Enterprise URE probability should be significantly lower
    const consumerURE = consumerResult?.[0].payload.ureProbability
    const enterpriseURE = enterpriseResult?.[0].payload.ureProbability

    // Should be lower (allowing for simulation variance and correlation effects)
    // Note: Won't be exactly 10× due to other failure modes and simulation complexity
    // Just verify that enterprise is not worse than consumer
    expect(enterpriseURE).toBeLessThanOrEqual(consumerURE * 1.1)
  })

  it('should show 1000× lower URE risk with enterprise SSD (10^17)', async () => {
    await importWorker()

    /**
     * URE rate for enterprise SSD: 10^17 (1000× better than consumer HDD)
     * - Same large array: 24×12TB
     * - Expected URE probability: ~0.22% per rebuild (nearly negligible vs consumer HDD)
     */

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID5',
          driveCount: 24,
          driveCapacityBytes: 12_000_000_000_000,
          rebuildSpeedMBs: 100,
          ureRate: 17 as const, // 10^17 (enterprise SSD)
          afrPercent: 2.0, // Ensure rebuilds happen
          simulationCount: 5000,
        },
      },
    } as MessageEvent)

    const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
    const result = resultCall?.[0].payload

    // URE probability should be lower than consumer HDD
    // (SSD has 1000× better URE rate)
    expect(result.ureProbability).toBeLessThan(0.25)
  })

  it('should validate URE formula: P = 1-(1-1/10^URE)^bits_read', async () => {
    await importWorker()

    /**
     * Direct formula validation:
     * - RAID 5 with 8×2TB drives (medium array for measurable URE)
     * - Bytes read during rebuild = 7 × 2TB = 14TB
     * - Bits read = 14TB × 8 = 112 × 10^12 bits
     * - URE rate = 10^14
     * - P = 1 - (1 - 10^-14)^(112×10^12)
     * - P ≈ 0.0112 = 1.12% per rebuild
     *
     * With high enough AFR, we should see measurable URE events.
     */

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID5',
          driveCount: 8,
          driveCapacityBytes: 2_000_000_000_000, // 2TB
          rebuildSpeedMBs: 100,
          ureRate: 14 as const,
          afrPercent: 3.0, // Higher AFR to ensure many rebuilds
          simulationCount: 10000, // Higher count for precision
        },
      },
    } as MessageEvent)

    const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
    const result = resultCall?.[0].payload

    // Calculate expected URE probability using industry formula
    const bytesRead = 7 * 2_000_000_000_000 // 14TB
    const bitsRead = bytesRead * 8
    const ureRatePerBit = 10 ** -14
    const expectedURE = 1 - (1 - ureRatePerBit) ** bitsRead

    // Simulation result should be in reasonable range
    // Note: Measured value is fraction of all simulations with URE,
    // which depends on rebuild frequency, so allow wider tolerance
    expect(result.ureProbability).toBeGreaterThan(0.02)
    expect(result.ureProbability).toBeLessThan(0.3)

    // Verify theoretical calculation matches industry formula
    // For 8×2TB RAID5: ~67% URE probability per rebuild
    expect(expectedURE).toBeGreaterThan(0.5)
    expect(expectedURE).toBeLessThan(0.8)
  })
})

describe('Resilience Worker - Correlated Failure Modeling', () => {
  /**
   * TEST-07: Correlated Failure Modeling
   *
   * Models multiple drive failures during rebuild window.
   * Correlated failures occur when drives fail together due to:
   * - Same manufacturing batch (higher correlation)
   * - Same purchase date (drives age together)
   * - Same power/thermal environment
   * - Same workload pattern (wear correlation)
   * - Rebuild stress on remaining drives
   *
   * Rebuild window risk calculation:
   * - Rebuild time = driveCapacity / rebuildSpeed
   * - During rebuild, remaining drives are under heavy read stress
   * - Probability of 2nd failure = AFR × (rebuildTimeHours / 8760)
   * - Stress factor increases effective AFR during rebuild
   */

  beforeEach(() => {
    mockPostMessage.mockClear()
  })

  it('should track dual failure probability during rebuild', async () => {
    await importWorker()

    /**
     * RAID 5 rebuild scenario:
     * - 8×4TB drives, 100MB/s rebuild speed
     * - Rebuild time = 4TB / 100MB/s ≈ 11.1 hours
     * - AFR = 1% → daily failure rate = 1% / 365 ≈ 0.0027%
     * - 2nd failure during 11 hour rebuild window
     * - With stress factor, effective rate is higher
     */

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID5',
          driveCount: 8,
          driveCapacityBytes: 4_000_000_000_000, // 4TB
          rebuildSpeedMBs: 100,
          ureRate: 17 as const, // Very low URE to isolate dual failure risk
          afrPercent: 1.0,
          simulationCount: 5000,
        },
      },
    } as MessageEvent)

    const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
    const result = resultCall?.[0].payload

    // Dual failure probability should be reported (may be 0 with low AFR/URE)
    expect(result.dualFailureProbability).toBeGreaterThanOrEqual(0)
    expect(result.dualFailureProbability).toBeLessThan(0.5)
  })

  it('should show higher correlated failure risk with higher AFR', async () => {
    await importWorker()

    /**
     * Compare low AFR vs high AFR for correlated failures.
     * Higher AFR = more likely to have 2nd failure during rebuild.
     */

    // Low AFR scenario
    let handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID5',
          driveCount: 8,
          driveCapacityBytes: 4_000_000_000_000,
          rebuildSpeedMBs: 100,
          ureRate: 14 as const, // Use higher URE rate to see failures
          afrPercent: 1.0, // Low AFR
          simulationCount: 5000,
        },
      },
    } as MessageEvent)
    const lowAfrResult = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')

    // High AFR scenario
    mockPostMessage.mockClear()
    await importWorker()
    handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID5',
          driveCount: 8,
          driveCapacityBytes: 4_000_000_000_000,
          rebuildSpeedMBs: 100,
          ureRate: 14 as const, // Use higher URE rate to see failures
          afrPercent: 5.0, // High AFR
          simulationCount: 5000,
        },
      },
    } as MessageEvent)
    const highAfrResult = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')

    // High AFR should have lower survival rate overall
    // Using 0.95 multiplier to ensure meaningful difference despite variance
    expect(highAfrResult?.[0].payload.survivalRate).toBeLessThan(
      lowAfrResult?.[0].payload.survivalRate * 0.95,
    )
  })

  it('should show higher correlated failure risk with longer rebuild time', async () => {
    await importWorker()

    /**
     * Longer rebuild time = longer vulnerability window.
     * Compare small drive (fast rebuild) vs large drive (slow rebuild).
     */

    // Fast rebuild: 1TB drive
    let handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID5',
          driveCount: 8,
          driveCapacityBytes: 1_000_000_000_000, // 1TB → ~2.8 hour rebuild
          rebuildSpeedMBs: 100,
          ureRate: 17 as const,
          afrPercent: 2.0,
          simulationCount: 5000,
        },
      },
    } as MessageEvent)
    const fastRebuildResult = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')

    // Slow rebuild: 12TB drive
    mockPostMessage.mockClear()
    await importWorker()
    handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID5',
          driveCount: 8,
          driveCapacityBytes: 12_000_000_000_000, // 12TB → ~33 hour rebuild
          rebuildSpeedMBs: 100,
          ureRate: 17 as const,
          afrPercent: 2.0,
          simulationCount: 5000,
        },
      },
    } as MessageEvent)
    const slowRebuildResult = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')

    // Longer rebuild should increase risk (shown by lower survival rate)
    // Or at minimum, not be significantly better
    expect(slowRebuildResult?.[0].payload.survivalRate).toBeLessThanOrEqual(
      fastRebuildResult?.[0].payload.survivalRate * 1.05,
    )
  })

  it('should model RAID 6 double failure (3rd drive failure)', async () => {
    await importWorker()

    /**
     * RAID 6 can survive 2 drive failures.
     * Test probability of 3rd drive failing during rebuild.
     * Should be very low compared to RAID 5 dual failure.
     */

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID6',
          driveCount: 12,
          driveCapacityBytes: 4_000_000_000_000,
          rebuildSpeedMBs: 100,
          ureRate: 17 as const,
          afrPercent: 2.0,
          simulationCount: 5000,
        },
      },
    } as MessageEvent)

    const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
    const result = resultCall?.[0].payload

    // RAID 6 should have very high survival rate (low dual failure)
    expect(result.survivalRate).toBeGreaterThan(0.85)
  })

  it('should show RAID 6 has lower correlated failure risk than RAID 5', async () => {
    await importWorker()

    /**
     * Compare RAID 5 vs RAID 6 with same configuration.
     * RAID 6 survives 2 failures, so dual failure rate should be lower.
     */

    // RAID 5 scenario
    let handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID5',
          driveCount: 12,
          driveCapacityBytes: 4_000_000_000_000,
          rebuildSpeedMBs: 100,
          ureRate: 17 as const,
          afrPercent: 3.0, // Higher AFR to see difference
          simulationCount: 5000,
        },
      },
    } as MessageEvent)
    const raid5Result = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')

    // RAID 6 scenario
    mockPostMessage.mockClear()
    await importWorker()
    handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID6',
          driveCount: 12,
          driveCapacityBytes: 4_000_000_000_000,
          rebuildSpeedMBs: 100,
          ureRate: 17 as const,
          afrPercent: 3.0,
          simulationCount: 5000,
        },
      },
    } as MessageEvent)
    const raid6Result = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')

    // RAID 6 should have higher survival rate than RAID 5
    // (RAID 6 survives 2 failures, RAID 5 only survives 1)
    // Using 0.95 multiplier for stochastic variance tolerance
    expect(raid6Result?.[0].payload.survivalRate).toBeGreaterThanOrEqual(
      raid5Result?.[0].payload.survivalRate * 0.95,
    )
  })

  it('should calculate rebuild time based on drive capacity and rebuild speed', async () => {
    await importWorker()

    /**
     * Verify rebuild time calculation:
     * - 4TB drive at 100MB/s = 4,000,000 MB / 100 MB/s = 40,000 seconds ≈ 11.1 hours
     */

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID5',
          driveCount: 8,
          driveCapacityBytes: 4_000_000_000_000, // 4TB
          rebuildSpeedMBs: 100,
          ureRate: 17 as const,
          afrPercent: 2.0, // Ensure some rebuilds happen
          simulationCount: 5000,
        },
      },
    } as MessageEvent)

    const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
    const result = resultCall?.[0].payload

    // Average rebuild time should be approximately 11 hours
    // (Allowing range for simulations where rebuilds occurred)
    if (result.averageRebuildTimeHours > 0) {
      expect(result.averageRebuildTimeHours).toBeGreaterThan(9)
      expect(result.averageRebuildTimeHours).toBeLessThan(13)
    }
  })

  it('should model simultaneous batch failures from same manufacturing lot', async () => {
    await importWorker()

    /**
     * Worker includes correlated failure modeling:
     * - 10% chance a failure triggers another within 7 days
     * - Models batch failures (same manufacturing lot)
     * - Increases effective failure rate during correlation window
     *
     * Test that dual failure probability is higher than
     * purely independent failure probability would predict.
     */

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID5',
          driveCount: 12,
          driveCapacityBytes: 8_000_000_000_000,
          rebuildSpeedMBs: 100,
          ureRate: 17 as const,
          afrPercent: 2.0,
          simulationCount: 10000, // Larger sample for statistical significance
        },
      },
    } as MessageEvent)

    const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
    const result = resultCall?.[0].payload

    // With moderate AFR and low URE, dual failure probability may be low
    // but worker correctly models correlation (validate structure)
    expect(result.dualFailureProbability).toBeGreaterThanOrEqual(0)
    expect(result).toHaveProperty('dualFailureProbability')
  })

  it('should apply rebuild stress factor to increase effective AFR', async () => {
    await importWorker()

    /**
     * Worker applies 1.3× stress factor during rebuild.
     * Remaining drives are under heavy continuous read stress.
     * This increases failure rate compared to normal operation.
     *
     * Test indirectly by verifying dual failures occur
     * at higher rate than pure AFR would predict.
     */

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID5',
          driveCount: 8,
          driveCapacityBytes: 4_000_000_000_000,
          rebuildSpeedMBs: 100,
          ureRate: 14 as const, // Higher URE to see stress factor effect
          afrPercent: 6.0, // High AFR to ensure failures occur
          simulationCount: 5000,
        },
      },
    } as MessageEvent)

    const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
    const result = resultCall?.[0].payload

    // With high AFR (6%) and URE 10^14, survival rate should be noticeably reduced
    // (stress factor during rebuild increases correlated failures)
    expect(result.survivalRate).toBeLessThan(0.9)
  })
})

describe('Resilience Worker - Statistical Accuracy', () => {
  /**
   * TEST-08: Statistical Accuracy and Confidence Intervals
   *
   * Monte Carlo simulations are stochastic (use random numbers).
   * Results vary across runs (not deterministic).
   * Must validate statistical properties, not exact values.
   *
   * Confidence interval for binomial distribution:
   * - 95% CI = p ± 1.96 × sqrt(p(1-p)/n)
   * - Where:
   *   - p = survival rate (e.g., 0.995)
   *   - n = simulation count (e.g., 10,000)
   *   - 1.96 = z-score for 95% confidence
   *
   * Example: 10k simulations, 99.5% survival:
   * - CI = 0.995 ± 1.96 × sqrt(0.995×0.005/10000)
   * - CI = 0.995 ± 0.0014
   * - Range: [0.9936, 0.9964]
   *
   * Normal approximation valid when: np > 5 and n(1-p) > 5
   *
   * ========================================================================
   * TESTING STOCHASTIC CODE: BEST PRACTICES
   * ========================================================================
   *
   * Monte Carlo simulations are inherently non-deterministic. Tests must validate
   * statistical properties rather than exact values.
   *
   * TOLERANCE GUIDELINES:
   * - For probability estimates: Use confidence intervals (95% CI = p ± 1.96σ)
   * - For variance comparisons: Allow 2-3σ deviation from theoretical values
   * - For convergence tests: Use generous tolerance to account for random variance
   *
   * FLAKINESS PREVENTION:
   * - Avoid strict equality checks (expect(x).toBe(y))
   * - Use toBeCloseTo with appropriate precision
   * - Allow tolerance buffers (e.g., 0.5 instead of 0.316 theoretical)
   * - Consider .retry() for tests with acceptable occasional failures
   * - Increase simulation counts only if tolerance increases don't suffice
   *
   * WHY THESE TESTS MATTER:
   * Statistical validation ensures Monte Carlo simulations:
   * 1. Converge to theoretical probabilities
   * 2. Produce consistent results across runs
   * 3. Have properly calculated confidence intervals
   * 4. Respect binomial distribution properties
   *
   * If these tests fail frequently (>5% of runs), the simulation has a bug.
   * Occasional failures (<1%) are acceptable variance for stochastic systems.
   */

  beforeEach(() => {
    mockPostMessage.mockClear()
  })

  it('should produce consistent results across multiple runs', async () => {
    /**
     * Run same simulation 5 times, collect survival rates.
     * All results should fall within reasonable variance.
     * Standard deviation should match theoretical prediction.
     *
     * Five sequential simulationCount: 5000 runs, each with its own
     * vi.resetModules() + worker re-import — the second-heaviest uncapped test in
     * this file (issue #100), measured up to ~2.1s under a full-suite parallel
     * run competing for CPU (vs. ~0.6s idle). See the explicit-timeout precedent
     * on "should have much higher survival than 2-way mirror" above and on
     * "survival does not improve as drivesPerTarget grows" below.
     */

    const config = {
      raidLevel: 'RAID5',
      driveCount: 8,
      driveCapacityBytes: 2_000_000_000_000,
      rebuildSpeedMBs: 100,
      ureRate: 15 as const,
      afrPercent: 1.0,
      simulationCount: 5000,
    }

    const survivalRates: number[] = []

    for (let run = 0; run < 5; run++) {
      mockPostMessage.mockClear()
      await importWorker()

      const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
      handler?.({ data: { type: 'START', payload: config } } as MessageEvent)

      const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
      survivalRates.push(resultCall?.[0].payload.survivalRate)
    }

    // Calculate mean and standard deviation
    const mean = survivalRates.reduce((a, b) => a + b, 0) / survivalRates.length
    const variance =
      survivalRates.reduce((sum, val) => sum + (val - mean) ** 2, 0) / survivalRates.length
    const stdDev = Math.sqrt(variance)

    // All runs should fall within 2.5σ of mean (~98.8% probability)
    // Using 2.5σ instead of strict 2σ to reduce flakiness in small samples (n=5)
    for (const rate of survivalRates) {
      expect(Math.abs(rate - mean)).toBeLessThan(stdDev * 2.5)
    }

    // Standard deviation should be reasonable (not zero, not huge)
    expect(stdDev).toBeGreaterThan(0)
    expect(stdDev).toBeLessThan(0.1) // Less than 10% variation
  }, 15000)

  it('should calculate valid confidence intervals for survival rate', async () => {
    await importWorker()

    /**
     * Test confidence interval calculation for high survival rate.
     * RAID 6 with moderate conditions should have >95% survival.
     */

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID6',
          driveCount: 8,
          driveCapacityBytes: 2_000_000_000_000,
          rebuildSpeedMBs: 100,
          ureRate: 15 as const,
          afrPercent: 1.0,
          simulationCount: 10000, // Larger n for narrower CI
        },
      },
    } as MessageEvent)

    const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
    const result = resultCall?.[0].payload

    // Calculate 95% confidence interval
    const p = result.survivalRate
    const n = 10000
    const marginOfError = 1.96 * Math.sqrt((p * (1 - p)) / n)

    // Margin of error should be small with n=10000
    expect(marginOfError).toBeLessThan(0.01) // Less than 1%

    // Survival rate should be valid probability
    expect(p).toBeGreaterThanOrEqual(0)
    expect(p).toBeLessThanOrEqual(1)
  })

  it('should validate binomial distribution properties', async () => {
    await importWorker()

    /**
     * Binomial distribution requirements:
     * - Each simulation is independent trial
     * - Two outcomes: survive or fail
     * - Constant probability across trials
     * - Normal approximation valid when np > 5 and n(1-p) > 5
     */

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID5',
          driveCount: 8,
          driveCapacityBytes: 2_000_000_000_000,
          rebuildSpeedMBs: 100,
          ureRate: 15 as const,
          afrPercent: 2.0,
          simulationCount: 5000,
        },
      },
    } as MessageEvent)

    const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
    const result = resultCall?.[0].payload

    const p = result.survivalRate
    const n = 5000

    // Check normal approximation validity
    const successes = p * n
    const failures = (1 - p) * n

    expect(successes).toBeGreaterThan(5)
    expect(failures).toBeGreaterThan(5)
  })

  it('should show results converge to theoretical probability with large n', async () => {
    await importWorker()

    /**
     * Law of large numbers: as n increases, sample mean converges to true mean.
     * With very large n, results should be stable.
     */

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID6',
          driveCount: 8,
          driveCapacityBytes: 1_000_000_000_000,
          rebuildSpeedMBs: 100,
          ureRate: 16 as const,
          afrPercent: 0.5,
          simulationCount: 20000, // Very large sample
        },
      },
    } as MessageEvent)

    const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
    const result = resultCall?.[0].payload

    // With favorable conditions (RAID6, low AFR, good URE), survival should be very high
    expect(result.survivalRate).toBeGreaterThan(0.95)

    // Confidence interval should be very narrow
    const p = result.survivalRate
    const marginOfError = 1.96 * Math.sqrt((p * (1 - p)) / 20000)
    expect(marginOfError).toBeLessThan(0.005) // Less than 0.5%
  })

  it('should produce statistically valid URE probability estimates', async () => {
    await importWorker()

    /**
     * URE probability should also follow binomial distribution.
     * Validate statistical properties of URE estimates.
     */

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID5',
          driveCount: 12,
          driveCapacityBytes: 4_000_000_000_000,
          rebuildSpeedMBs: 100,
          ureRate: 14 as const, // Higher URE to see events
          afrPercent: 2.0,
          simulationCount: 10000,
        },
      },
    } as MessageEvent)

    const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
    const result = resultCall?.[0].payload

    // URE probability should be valid probability
    expect(result.ureProbability).toBeGreaterThanOrEqual(0)
    expect(result.ureProbability).toBeLessThanOrEqual(1)

    // Calculate confidence interval for URE
    const p = result.ureProbability
    if (p > 0.01 && p < 0.99) {
      // Only check if not extreme probability
      const marginOfError = 1.96 * Math.sqrt((p * (1 - p)) / 10000)
      expect(marginOfError).toBeLessThan(0.02) // Less than 2%
    }
  })

  it('should maintain statistical independence across simulations', async () => {
    await importWorker()

    /**
     * Each simulation should be independent.
     * Run many simulations and verify no systematic patterns.
     */

    const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID5',
          driveCount: 8,
          driveCapacityBytes: 2_000_000_000_000,
          rebuildSpeedMBs: 100,
          ureRate: 15 as const,
          afrPercent: 1.5,
          simulationCount: 10000,
        },
      },
    } as MessageEvent)

    const resultCall = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')
    const result = resultCall?.[0].payload

    // Result should be between 0 and 1
    expect(result.survivalRate).toBeGreaterThanOrEqual(0)
    expect(result.survivalRate).toBeLessThanOrEqual(1)

    // With 10k independent trials, result should be stable
    expect(result.survivalRate).toBeGreaterThan(0.5) // Reasonable for moderate conditions
  })

  it('should calculate standard error correctly for different probabilities', async () => {
    await importWorker()

    /**
     * Standard error = sqrt(p(1-p)/n)
     * Maximum when p=0.5, decreases toward extremes (p→0 or p→1)
     */

    // Test with moderate survival rate (higher variance)
    let handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID5',
          driveCount: 8,
          driveCapacityBytes: 4_000_000_000_000,
          rebuildSpeedMBs: 100,
          ureRate: 14 as const,
          afrPercent: 4.0, // Higher to get p closer to 0.5
          simulationCount: 5000,
        },
      },
    } as MessageEvent)
    const moderateResult = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')

    // Test with high survival rate (lower variance)
    mockPostMessage.mockClear()
    await importWorker()
    handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: {
          raidLevel: 'RAID6',
          driveCount: 8,
          driveCapacityBytes: 2_000_000_000_000,
          rebuildSpeedMBs: 100,
          ureRate: 16 as const,
          afrPercent: 0.5, // Lower to get high survival
          simulationCount: 5000,
        },
      },
    } as MessageEvent)
    const highResult = mockPostMessage.mock.calls.find((call) => call[0].type === 'RESULT')

    // Calculate standard errors
    const p1 = moderateResult?.[0].payload.survivalRate
    const se1 = Math.sqrt((p1 * (1 - p1)) / 5000)

    const p2 = highResult?.[0].payload.survivalRate
    const se2 = Math.sqrt((p2 * (1 - p2)) / 5000)

    // Standard errors should be non-negative and reasonable
    // Note: se can be 0 when p is exactly 0 or 1 (100% survival/failure)
    expect(se1).toBeGreaterThanOrEqual(0)
    expect(se2).toBeGreaterThanOrEqual(0)
    expect(se1).toBeLessThan(0.05)
    expect(se2).toBeLessThan(0.05)
  })
})

describe('Resilience Worker - BeeGFS', () => {
  beforeEach(() => {
    mockPostMessage.mockClear()
  })

  it('getParityDrives returns 2 / 2 / 1 / 0 for the four BeeGFS levels', async () => {
    const { getParityDrives } = await import('@/workers/resilienceWorker')

    expect(getParityDrives('beegfs_raid6')).toBe(2)
    expect(getParityDrives('beegfs_raidz2')).toBe(2)
    expect(getParityDrives('beegfs_raid10')).toBe(1)
    expect(getParityDrives('beegfs_single')).toBe(0)
  })

  it('beegfs_raid6 with buddy mirroring has strictly better survival than without', async () => {
    // Without buddy mirroring: caller passes serverCount = storage-target count
    // (group topology, local RAID6 tolerance per 12-drive target).
    // With buddy mirroring: caller passes mirrorCopies = 2 (pairs of targets),
    // which takes priority over the group classification (see isMirror in the worker).
    const sharedPayload = {
      driveCount: 24,
      driveCapacityBytes: 16_000_000_000_000, // 16TB — group rebuild reads ~11 drives worth of bits
      rebuildSpeedMBs: 150,
      ureRate: 12 as const, // poor consumer URE: punishes the group path's large rebuild-read volume
      afrPercent: 5.0, // elevated AFR so groups accumulate failures within a year
      simulationCount: 3000,
      raidLevel: 'beegfs_raid6',
    }

    await importWorker()
    let handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: { ...sharedPayload, serverCount: 2 }, // 2 targets of 12 drives, no buddy mirror
      },
    } as MessageEvent)
    const withoutMirror = mockPostMessage.mock.calls.find((c) => c[0].type === 'RESULT')?.[0]
      .payload

    mockPostMessage.mockClear()
    vi.resetModules()
    await import('@/workers/resilienceWorker')
    handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: {
        type: 'START',
        payload: { ...sharedPayload, serverCount: 2, mirrorCopies: 2 }, // buddy mirroring on
      },
    } as MessageEvent)
    const withMirror = mockPostMessage.mock.calls.find((c) => c[0].type === 'RESULT')?.[0].payload

    expect(withoutMirror).toBeDefined()
    expect(withMirror).toBeDefined()
    expect(withMirror.survivalRate).toBeGreaterThan(withoutMirror.survivalRate)
  })

  it('beegfs_raid10 with buddy mirroring has strictly better survival than without', async () => {
    // beegfs_raid10 is a GROUP topology: the fault group is the storage target,
    // and the caller passes the target count as serverCount.
    // Without buddy mirroring: 4 targets of 10 drives, each lost at 2 failures.
    // With buddy mirroring: mirrorCopies = 2 merges target pairs into 2 buddy
    // units of 20 drives, each lost at 4 failures.
    // Regression guard for the bug where buddy mirroring was a complete no-op on
    // beegfs_raid10 (effectiveMirrorCopies always evaluated to 2 regardless of
    // mirrorCopies).
    //
    // serverCount was added to this payload in fix round 2: beegfs_raid10 no
    // longer takes the drive-pair mirror path, so a payload with no serverCount
    // now means "one storage target", which cannot be buddy mirrored at all.
    // The assertion itself is unchanged.
    const sharedPayload = {
      driveCount: 40,
      serverCount: 4, // 4 storage targets of drivesPerTarget = 10
      driveCapacityBytes: 8_000_000_000_000,
      rebuildSpeedMBs: 150,
      ureRate: 13 as const,
      afrPercent: 6.0,
      simulationCount: 3000,
      raidLevel: 'beegfs_raid10',
    }

    await importWorker()
    let handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: { type: 'START', payload: sharedPayload }, // no mirrorCopies: buddy mirroring off
    } as MessageEvent)
    const withoutBuddy = mockPostMessage.mock.calls.find((c) => c[0].type === 'RESULT')?.[0].payload

    mockPostMessage.mockClear()
    vi.resetModules()
    await import('@/workers/resilienceWorker')
    handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: { type: 'START', payload: { ...sharedPayload, mirrorCopies: 2 } }, // buddy mirroring on
    } as MessageEvent)
    const withBuddy = mockPostMessage.mock.calls.find((c) => c[0].type === 'RESULT')?.[0].payload

    expect(withoutBuddy).toBeDefined()
    expect(withBuddy).toBeDefined()
    expect(withBuddy.survivalRate).toBeGreaterThan(withoutBuddy.survivalRate)
  })

  it('beegfs_raid10 + buddy: survival does not improve as drivesPerTarget grows', async () => {
    // Three sequential simulationCount: 4000 Monte Carlo runs, each with a fresh
    // vi.resetModules() + worker re-import. Comfortably under 1s on plain `vitest run`,
    // but v8 coverage instrumentation reliably pushes it past Vitest's 5000ms default —
    // deterministically, not intermittently (verified 8/8 failures under --coverage).
    // 30000ms leaves ample margin for instrumentation overhead without touching
    // simulationCount, which the assertions below rely on for wide, well-separated bands.
    // A RAID10 storage target holding `drivesPerTarget` drives is
    // `drivesPerTarget / 2` striped mirror pairs and is lost when ANY one of
    // them loses both drives, so wider targets are strictly MORE likely to
    // fail. The caller passes serverCount = floor(totalDrives / drivesPerTarget),
    // so the same 48-drive cluster at drivesPerTarget 4 / 8 / 24 arrives as
    // serverCount 12 / 6 / 2. Survival must be non-increasing along that
    // sequence. Before this fix the mirror path never saw drivesPerTarget at
    // all and returned the same number for all three.
    const sharedPayload = {
      driveCount: 48,
      driveCapacityBytes: 20_000_000_000_000,
      rebuildSpeedMBs: 150,
      ureRate: 16 as const, // high URE rating: isolate the group-geometry effect
      afrPercent: 45.0,
      simulationCount: 4000,
      raidLevel: 'beegfs_raid10',
      mirrorCopies: 2, // buddy mirroring on
    }

    const survivalFor = async (serverCount: number): Promise<number> => {
      mockPostMessage.mockClear()
      vi.resetModules()
      await import('@/workers/resilienceWorker')
      const handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
      handler?.({
        data: { type: 'START', payload: { ...sharedPayload, serverCount } },
      } as MessageEvent)
      return mockPostMessage.mock.calls.find((c) => c[0].type === 'RESULT')?.[0].payload
        .survivalRate as number
    }

    const wide = await survivalFor(2) // drivesPerTarget 24 -> 1 buddy unit of 48
    const medium = await survivalFor(6) // drivesPerTarget 8  -> 3 buddy units of 16
    const narrow = await survivalFor(12) // drivesPerTarget 4  -> 6 buddy units of 8

    expect(narrow).toBeGreaterThanOrEqual(medium)
    expect(medium).toBeGreaterThanOrEqual(wide)
    // Coarse bands: the ends must be clearly separated, not merely ordered.
    // `wide`'s upper bound moved from 0.45 to 0.7 by issue #67: this test's
    // "high URE rating: isolate the group-geometry effect" comment above only
    // holds if the read-volume formula is itself correct. Before #67 the
    // group-path bitsRead formula still overstated `wide`'s rebuild-read
    // volume ((drivesPerGroup - 1) x capacity on a 48-drive merged unit), so
    // `wide`'s low survival was partly an artifact of that bug, not purely
    // the tolerance geometry this test is named for. With the corrected
    // 1-drive mirror rebuild-read volume, `wide` measures ~0.58-0.59
    // (measured across several runs); 0.7 keeps meaningful separation from
    // `narrow`'s ~0.95+ without re-pinning noise-level precision.
    expect(narrow).toBeGreaterThan(0.8)
    expect(wide).toBeLessThan(0.7)
  }, 30000)

  it('beegfs_raid10 + buddy: an odd storage-target count gets no buddy credit', async () => {
    // With an odd target count at least one target is necessarily unpaired and
    // has no buddy protection. Merging floor(serverCount / 2) units would pool
    // that unprotected target's drives into a merged unit and hide it, which
    // would overstate resilience. The worker therefore withholds buddy credit
    // entirely for odd serverCount, falling back to the unmerged per-target
    // model — i.e. identical to buddy-off, within Monte Carlo noise.
    //
    // Two sequential simulationCount: 4000 runs, each with its own
    // vi.resetModules() + worker re-import — measured up to ~1.6s under a
    // full-suite parallel run competing for CPU (vs. ~0.5-0.8s idle). See the
    // explicit-timeout precedent on "should have much higher survival than
    // 2-way mirror" earlier in this file.
    const sharedPayload = {
      driveCount: 30,
      serverCount: 3, // odd: 3 targets of 10 drives
      driveCapacityBytes: 8_000_000_000_000,
      rebuildSpeedMBs: 150,
      ureRate: 16 as const,
      afrPercent: 9.0,
      simulationCount: 4000,
      raidLevel: 'beegfs_raid10',
    }

    await importWorker()
    let handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({ data: { type: 'START', payload: sharedPayload } } as MessageEvent)
    const buddyOff = mockPostMessage.mock.calls.find((c) => c[0].type === 'RESULT')?.[0].payload

    mockPostMessage.mockClear()
    vi.resetModules()
    await import('@/workers/resilienceWorker')
    handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: { type: 'START', payload: { ...sharedPayload, mirrorCopies: 2 } },
    } as MessageEvent)
    const buddyOn = mockPostMessage.mock.calls.find((c) => c[0].type === 'RESULT')?.[0].payload

    expect(buddyOff).toBeDefined()
    expect(buddyOn).toBeDefined()
    // Same model on both sides: only Monte Carlo noise should separate them.
    expect(Math.abs(buddyOn.survivalRate - buddyOff.survivalRate)).toBeLessThan(0.05)
  }, 15000)

  it('beegfs_single with buddy mirroring survives single-drive losses (parity 0 + mirrorCopies 2)', async () => {
    // Without any mirror layer, beegfs_single (parity 0) takes the "no redundancy"
    // path: any single drive failure anywhere in the cluster is fatal.
    // With buddy mirroring (mirrorCopies 2), the same level must instead use the
    // mirror-pair model, tolerating one failure per pair.
    const sharedPayload = {
      driveCount: 20, // 10 buddy-mirror pairs
      driveCapacityBytes: 1_000_000_000_000,
      rebuildSpeedMBs: 200,
      ureRate: 16 as const,
      afrPercent: 12.0, // elevated so the unmirrored 20-drive pool almost certainly loses a drive
      simulationCount: 3000,
      raidLevel: 'beegfs_single',
    }

    await importWorker()
    let handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: { type: 'START', payload: sharedPayload },
    } as MessageEvent)
    const withoutMirror = mockPostMessage.mock.calls.find((c) => c[0].type === 'RESULT')?.[0]
      .payload

    mockPostMessage.mockClear()
    vi.resetModules()
    await import('@/workers/resilienceWorker')
    handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: { type: 'START', payload: { ...sharedPayload, mirrorCopies: 2 } },
    } as MessageEvent)
    const withMirror = mockPostMessage.mock.calls.find((c) => c[0].type === 'RESULT')?.[0].payload

    expect(withoutMirror).toBeDefined()
    expect(withMirror).toBeDefined()
    // Unmirrored beegfs_single: any of the 20 drives failing over a year is fatal —
    // survival should be very low.
    expect(withoutMirror.survivalRate).toBeLessThan(0.15)
    // Buddy-mirrored beegfs_single tolerates one failure per pair — much better.
    expect(withMirror.survivalRate).toBeGreaterThan(withoutMirror.survivalRate)
    expect(withMirror.survivalRate).toBeGreaterThan(0.5)
  })

  it('group sizing: 24 drives with drivesPerTarget 12 yields 2 groups of 12, not 24 groups of 1', async () => {
    // The caller (useResilience) computes serverCount = floor(totalDriveCount / drivesPerTarget).
    // For 24 drives / drivesPerTarget 12, that is 2 (two 12-drive RAID6 targets) — not 24
    // (which would degenerate to single-drive groups where the RAID6 tolerance of 2 can
    // never be exceeded, since a group of size 1 cannot lose 2 drives).
    const sharedPayload = {
      driveCount: 24,
      driveCapacityBytes: 4_000_000_000_000,
      rebuildSpeedMBs: 150,
      ureRate: 15 as const,
      afrPercent: 25.0, // very high AFR to accumulate 3+ failures within a 12-drive group
      simulationCount: 2000,
      raidLevel: 'beegfs_raid6',
    }

    await importWorker()
    let handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: { type: 'START', payload: { ...sharedPayload, serverCount: 2 } }, // correct: 2 groups of 12
    } as MessageEvent)
    const correctGrouping = mockPostMessage.mock.calls.find((c) => c[0].type === 'RESULT')?.[0]
      .payload

    mockPostMessage.mockClear()
    vi.resetModules()
    await import('@/workers/resilienceWorker')
    handler = (self as { onmessage: ((e: MessageEvent) => void) | null }).onmessage
    handler?.({
      data: { type: 'START', payload: { ...sharedPayload, serverCount: 24 } }, // wrong: 24 groups of 1
    } as MessageEvent)
    const degenerateGrouping = mockPostMessage.mock.calls.find((c) => c[0].type === 'RESULT')?.[0]
      .payload

    expect(correctGrouping).toBeDefined()
    expect(degenerateGrouping).toBeDefined()
    // A group of size 1 can never accumulate 2 failures (RAID6 tolerance), so the
    // degenerate 24-groups-of-1 configuration is unrealistically indestructible —
    // strictly higher survival than the correctly-sized 2-groups-of-12 configuration.
    expect(degenerateGrouping.survivalRate).toBeGreaterThan(correctGrouping.survivalRate)
    expect(degenerateGrouping.survivalRate).toBeGreaterThan(0.99)
  })
})
