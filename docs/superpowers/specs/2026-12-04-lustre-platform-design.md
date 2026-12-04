# Lustre platform (design)

Status: **implemented on branch `feat/lustre` (2026-12-04), not yet merged**; approved by the owner on 2026-12-04. Evidence:
[`../research/2026-12-04-lustre-capacity.md`](../research/2026-12-04-lustre-capacity.md) (secondary
sources only: re-read the Lustre manual and OpenZFS pages named there before writing any test vector).
Size of work: a project (new platform).

## Intent and why

Interest-driven: model a Lustre file system the way Raidy already models BeeGFS. Lustre separates
metadata (MDT, sized from object count) from data (OST), and each OST sits on a local RAID or ZFS volume.

## Approaches

- **A (proposed): BeeGFS-shaped platform.** Level = local layout of each OST (`lustre_raid6`,
  `lustre_raid10`, `lustre_raidz2`, `lustre_single`); extra inputs for file count, MDT count, FLR mirrors,
  DoM. Reuses the BeeGFS panel, strategy and tiering primitive. Cost: a new platform in all engines.
- B: one `lustre` entry without levels, local RAID as an option. Lighter, but diverges from how BeeGFS
  and ZFS are modelled.
- C: fold Lustre into BeeGFS as a variant. Rejected: different metadata sizing and redundancy rules.

## Design (A)

- `LustreTopology` in `src/types/topology.ts`; `LustreOptions { backend: 'ldiskfs' | 'zfs',
  drivesPerOst: number (default 10), expectedFiles: number, mdtCount: number, flrMirrors: 1 | 2 | 3,
  domKiB: number }` (names indicative); strategy `src/engines/volumetry/strategies/lustre.ts` registered in
  the strategy index; options panel `LustreOptionsPanel.tsx`; slice, schema (`src/utils/schemas.ts`),
  validators, i18n (en, fr, de, it), docs.
- Usable capacity: OST local efficiency (RAID6 `(p-2)/p`, RAID10 `1/2`, RAIDZ2 `(p-2)/p` minus slop
  bounded 128 MiB to 128 GiB, single 1.0) x ldiskfs reserved 5% (ldiskfs only) divided by `flrMirrors`
  (FLR multiplies with backend RAID: 2 mirrors on 8+2 RAIDZ2 gives 0.40).
- MDT advisory (not part of usable): floor = `expectedFiles x 2 (growth) x 2 KiB` on ldiskfs, 4 KiB per
  inode on ZFS (before mirroring); plus DoM payload `expectedFiles x domKiB`; shown per MDT.
- Performance, resilience, sustainability: follow the BeeGFS strategies, no Lustre-specific model.
- Not modelled: file-level erasure coding (not released in 2.16/2.17), PFL (no capacity effect), quotas.

## Goals, non-goals, anti-goals

- Goal: credible usable capacity and an MDT sizing floor with visible assumptions.
- Non-goal: PowerScale (not Lustre), HSM, LNet performance modelling, vendor distributions' specifics.
- Anti-goal: presenting the MDT rule "1 to 2% of OST" as a formula (the research calls it a sanity check).

## Revisions made while planning

- No `backend` option: the level encodes it (`lustre_raidz2` is ZFS, the others ldiskfs).
- `flrMirrors` is 1 or 2 (the resilience worker pairs copies; three-way pairing is unsupported).

## Left to the builder

Follow the BeeGFS design (`docs/superpowers/specs/2026-08-03-beegfs-sizing-design.md`) for the
controller class per level, tiering reuse and the panel layout. Verify every figure against the Lustre
manual before it enters a vector; tag unverified assumptions in the panel. Write a plan with
superpowers:writing-plans after approval.
