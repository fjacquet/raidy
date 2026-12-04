# GlusterFS platform (design)

Status: **dropped by the owner on 2026-12-04** (Red Hat Gluster Storage reached end of life on
2024-12-31 and the community project is best-effort; Ceph, already modelled in Raidy, is the usual
successor). Kept as decision evidence; not to be built unless the owner reopens it. Evidence:
[`../research/2026-12-04-glusterfs-capacity.md`](../research/2026-12-04-glusterfs-capacity.md) (secondary
sources only: re-read docs.gluster.org and the RHGS 3.5 pages before writing vectors). Size of work: a
project (new platform).

## Intent and why

Interest-driven, aimed at people running existing or lab Gluster clusters. Red Hat Gluster Storage ended
on 2024-12-31 and the community project is best-effort, so the panel shows a project-status note and the
platform is not presented as a greenfield recommendation.

## Approaches

- **A (proposed): `gluster` platform with volume types and a local-RAID layer.** Volume type is the level
  (`gluster_distributed`, `gluster_replica2`, `gluster_replica3`, `gluster_arbiter`, `gluster_dispersed`);
  brick layout (JBOD / RAID6 / RAID10) is an option, as for BeeGFS targets.
- B: reuse the Ceph replica and erasure-coding strategies only, no local RAID layer. Faster, wrong as soon
  as bricks sit on RAID (capacity is multiplicative across layers).
- C: skip the platform (end-of-life vendor). Valid, but the owner asked for it.

## Design (A)

- `GlusterTopology`, `GlusterOptions { brickLayout: 'jbod' | 'raid6' | 'raid10', drivesPerBrick,
  dispersed: { data: number, redundancy: number } (limited to 4+2, 8+2, 8+3, 8+4, 16+4), expectedFiles,
  targetOccupancy (default 0.9 ceiling, 0.7 to 0.8 steady) }` (names indicative); strategy
  `strategies/gluster.ts`; panel `GlusterOptionsPanel.tsx`; slice, schema, validators, i18n x4, docs.
- Capacity: brick effective `E = local layout usable x targetOccupancy`; replica 2 gives `1/2`, replica 3
  `1/3`, arbiter 2 data + 1 metadata brick gives `1/2` of data bricks, dispersed `(N-R)/N`, distributed
  `1`. Unequal bricks: `min()` per set. Never apply the Gluster ratio to raw drive capacity.
- Arbiter brick advisory: about 4 KiB x (files + directories), with the XFS inode (`maxpct`) caveat.
- Warnings: replica 2 split-brain, two bricks of a set on one server, RAID rebuild vs heal contention,
  project end-of-life note.
- Performance, resilience, sustainability: reuse the Ceph and BeeGFS strategies, no Gluster-specific model.

## Goals, non-goals, anti-goals

- Goal: correct usable capacity per volume type on top of the local layout, plus the arbiter advisory.
- Non-goal: a Gluster performance model, geo-replication, tiering, snapshots.
- Anti-goal: adding `storage.reserve` and `cluster.min-free-disk` together (research: use one planning
  ceiling, not their sum).

## Left to the builder

Follow the Ceph strategy for replica and erasure-coding shapes and the BeeGFS panel for the local-RAID
layer. Re-verify the dispersed valid configurations and arbiter rule on primary pages before vectors.
Write a plan with superpowers:writing-plans after approval.
