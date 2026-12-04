/**
 * Topology configuration slice for Zustand store.
 */

import type { StateCreator } from 'zustand'
import type {
  BeeGfsOptions,
  CephOptions,
  LonghornOptions,
  LustreOptions,
  NetAppOptions,
  NutanixOptions,
  ObjectScaleOptions,
  PowerFlexOptions,
  PowerScaleTier,
  PowerStoreOptions,
  RaidControllerOptions,
  S2DOptions,
  SynologyOptions,
  Topology,
  TopologyState,
  VsanOptions,
  ZfsOptions,
} from '@/types'
import {
  DEFAULT_BEEGFS_OPTIONS,
  DEFAULT_CEPH_OPTIONS,
  DEFAULT_CONTROLLER_BY_TOPOLOGY,
  DEFAULT_CONTROLLER_OPTIONS,
  DEFAULT_LONGHORN_OPTIONS,
  DEFAULT_LUSTRE_OPTIONS,
  DEFAULT_NETAPP_OPTIONS,
  DEFAULT_NUTANIX_OPTIONS,
  DEFAULT_OBJECTSCALE_OPTIONS,
  DEFAULT_POWERFLEX_OPTIONS,
  DEFAULT_POWERSCALE_OPTIONS,
  DEFAULT_POWERSCALE_TIER,
  DEFAULT_POWERSTORE_OPTIONS,
  DEFAULT_S2D_OPTIONS,
  DEFAULT_SYNOLOGY_OPTIONS,
  DEFAULT_VSAN_OPTIONS,
  DEFAULT_ZFS_OPTIONS,
  getControllerOptions,
  POWERSCALE_MAX_TIERS,
  usesDistributedSpares,
} from '@/types'

export interface TopologySlice extends TopologyState {
  setTopology: (topology: Topology) => void
  setHotSpares: (count: number) => void
  setZfsOptions: (options: Partial<ZfsOptions>) => void
  setS2DOptions: (options: Partial<S2DOptions>) => void
  setVsanOptions: (options: Partial<VsanOptions>) => void
  setObjectScaleOptions: (options: Partial<ObjectScaleOptions>) => void
  setPowerStoreOptions: (options: Partial<PowerStoreOptions>) => void
  addPowerScaleTier: () => void
  removePowerScaleTier: (index: number) => void
  updatePowerScaleTier: (index: number, patch: Partial<PowerScaleTier>) => void
  setCephOptions: (options: Partial<CephOptions>) => void
  setLonghornOptions: (options: Partial<LonghornOptions>) => void
  setBeeGfsOptions: (options: Partial<BeeGfsOptions>) => void
  setLustreOptions: (options: Partial<LustreOptions>) => void
  setPowerFlexOptions: (options: Partial<PowerFlexOptions>) => void
  setNetAppOptions: (options: Partial<NetAppOptions>) => void
  setSynologyOptions: (options: Partial<SynologyOptions>) => void
  setNutanixOptions: (options: Partial<NutanixOptions>) => void
  setControllerOptions: (options: Partial<RaidControllerOptions>) => void
}

export const createTopologySlice: StateCreator<TopologySlice> = (set) => ({
  // Default state - RAID 6 is the most common enterprise configuration
  topology: { type: 'standard', level: 'RAID6' },
  // A hot spare is a deliberate design choice, not an assumption a sizing tool should make on
  // the user's behalf. Defaulting to 1 quietly reduced usable capacity on first load for every
  // platform that honours spares. Pinned in tests/engines/volumetry/hotSpareDefault.spec.ts.
  hotSpares: 0,
  zfsOptions: { ...DEFAULT_ZFS_OPTIONS },
  s2dOptions: { ...DEFAULT_S2D_OPTIONS },
  vsanOptions: { ...DEFAULT_VSAN_OPTIONS },
  objectscaleOptions: { ...DEFAULT_OBJECTSCALE_OPTIONS },
  powerstoreOptions: { ...DEFAULT_POWERSTORE_OPTIONS },
  powerscaleOptions: { ...DEFAULT_POWERSCALE_OPTIONS },
  cephOptions: { ...DEFAULT_CEPH_OPTIONS },
  longhornOptions: { ...DEFAULT_LONGHORN_OPTIONS },
  beeGfsOptions: { ...DEFAULT_BEEGFS_OPTIONS },
  lustreOptions: { ...DEFAULT_LUSTRE_OPTIONS },
  powerFlexOptions: { ...DEFAULT_POWERFLEX_OPTIONS },
  netAppOptions: { ...DEFAULT_NETAPP_OPTIONS },
  synologyOptions: { ...DEFAULT_SYNOLOGY_OPTIONS },
  nutanixOptions: { ...DEFAULT_NUTANIX_OPTIONS },
  controllerOptions: { ...DEFAULT_CONTROLLER_OPTIONS },

  // Actions
  setTopology: (topology) =>
    set((state) => {
      // Get valid controllers for the new topology
      // BeeGFS resolves its controller class from the level (RAID6/RAID10 target -> RAID
      // controller, RAIDz2 -> IT-mode HBA), so the level must be passed: changing level
      // alone can invalidate the current controller.
      const validControllers = getControllerOptions(topology.type, topology.level)
      const currentController = state.controllerOptions.controller

      // Some topologies mandate a specific controller (e.g. vSAN ESA → NVMe HBA). When one
      // is declared we snap to it; otherwise we keep the user's choice unless it's invalid.
      const declaredDefault = DEFAULT_CONTROLLER_BY_TOPOLOGY[topology.type]
      const preferredController =
        declaredDefault && validControllers.includes(declaredDefault)
          ? declaredDefault
          : validControllers[0]

      const updates: Partial<TopologyState> = { topology }

      // vSAN rebuilds from distributed slack space, not dedicated hot-spare drives.
      if (usesDistributedSpares(topology.type)) {
        updates.hotSpares = 0
      }

      const needsControllerSwitch = declaredDefault
        ? preferredController !== currentController
        : !validControllers.includes(currentController)

      if (preferredController && needsControllerSwitch) {
        updates.controllerOptions = {
          ...state.controllerOptions,
          controller: preferredController,
        }
      }

      return updates
    }),
  setHotSpares: (hotSpares) => set({ hotSpares: Math.max(0, hotSpares) }),
  setZfsOptions: (options) => set((state) => ({ zfsOptions: { ...state.zfsOptions, ...options } })),
  setS2DOptions: (options) => set((state) => ({ s2dOptions: { ...state.s2dOptions, ...options } })),
  setVsanOptions: (options) =>
    set((state) => ({ vsanOptions: { ...state.vsanOptions, ...options } })),
  setObjectScaleOptions: (options) =>
    set((state) => ({ objectscaleOptions: { ...state.objectscaleOptions, ...options } })),
  setPowerStoreOptions: (options) =>
    set((state) => ({ powerstoreOptions: { ...state.powerstoreOptions, ...options } })),
  addPowerScaleTier: () =>
    set((state) => {
      if (state.powerscaleOptions.tiers.length >= POWERSCALE_MAX_TIERS) return state
      return {
        powerscaleOptions: {
          tiers: [...state.powerscaleOptions.tiers, { ...DEFAULT_POWERSCALE_TIER }],
        },
      }
    }),
  removePowerScaleTier: (index) =>
    set((state) => {
      // A cluster always has at least one node pool.
      if (state.powerscaleOptions.tiers.length <= 1) return state
      return {
        powerscaleOptions: {
          tiers: state.powerscaleOptions.tiers.filter((_, i) => i !== index),
        },
      }
    }),
  updatePowerScaleTier: (index, patch) =>
    set((state) => ({
      powerscaleOptions: {
        tiers: state.powerscaleOptions.tiers.map((tier, i) =>
          i === index ? { ...tier, ...patch } : tier,
        ),
      },
    })),
  setCephOptions: (options) =>
    set((state) => ({ cephOptions: { ...state.cephOptions, ...options } })),
  setLonghornOptions: (options) =>
    set((state) => ({ longhornOptions: { ...state.longhornOptions, ...options } })),
  setBeeGfsOptions: (options) =>
    set((state) => ({ beeGfsOptions: { ...state.beeGfsOptions, ...options } })),
  setLustreOptions: (options) =>
    set((state) => ({ lustreOptions: { ...state.lustreOptions, ...options } })),
  setPowerFlexOptions: (options) =>
    set((state) => ({ powerFlexOptions: { ...state.powerFlexOptions, ...options } })),
  setNetAppOptions: (options) =>
    set((state) => ({ netAppOptions: { ...state.netAppOptions, ...options } })),
  setSynologyOptions: (options) =>
    set((state) => ({ synologyOptions: { ...state.synologyOptions, ...options } })),
  setNutanixOptions: (options) =>
    set((state) => ({ nutanixOptions: { ...state.nutanixOptions, ...options } })),
  setControllerOptions: (options) =>
    set((state) => ({ controllerOptions: { ...state.controllerOptions, ...options } })),
})
