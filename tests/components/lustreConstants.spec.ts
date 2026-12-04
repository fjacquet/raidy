import { describe, expect, it } from 'vitest'
import {
  TOPOLOGY_LEVELS,
  TOPOLOGY_TYPES,
} from '@/components/inputs/topology-options/topologyConstants'

describe('Lustre topology constants', () => {
  it('exposes Lustre in the type selector', () => {
    expect(TOPOLOGY_TYPES.some((t) => t.value === 'lustre')).toBe(true)
  })

  it('defines exactly the four levels, RAID6 first (the sane default)', () => {
    const values = TOPOLOGY_LEVELS.lustre.map((l) => l.value)
    expect(values).toEqual(['lustre_raid6', 'lustre_raid10', 'lustre_raidz2', 'lustre_single'])
  })
})
