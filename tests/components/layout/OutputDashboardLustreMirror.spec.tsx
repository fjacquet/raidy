/**
 * OutputDashboard's `mirrorCopies` block is a silent-failure site (an unlisted platform falls
 * through to 1): pin that Lustre FLR with 2 copies reaches the resilience hook as 2.
 */
import { render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OutputDashboard } from '@/components/layout/OutputDashboard'
import * as hooks from '@/hooks'
import { useConfigStore } from '@/store'

describe('OutputDashboard Lustre mirrorCopies', () => {
  beforeEach(() => {
    window.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as never
  })

  it.each([
    [1, 0],
    [2, 2],
  ] as const)('flrMirrors %i passes mirrorCopies %i', (flr, expected) => {
    const spy = vi.spyOn(hooks, 'useResilience')
    useConfigStore.setState({
      topology: { type: 'lustre', level: 'lustre_raid6' },
      lustreOptions: { ...useConfigStore.getState().lustreOptions, flrMirrors: flr },
    })
    render(<OutputDashboard />)
    expect(spy.mock.calls.at(-1)?.[0].mirrorCopies).toBe(expected)
    spy.mockRestore()
  })
})
