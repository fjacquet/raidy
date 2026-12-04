# Lustre capacity model: research notes (2026-12-04)

**Status: research input, not yet a spec.** Gathered with Perplexity deep research from the Lustre
manual, the Lustre wiki and OpenZFS documentation, then to be checked by an independent review pass
(see "Validation" at the end).

The research tool's inline citation numbers did not map to its source list, so figures carry a tag:
**L** = Lustre manual or wiki as quoted, **Z** = OpenZFS documentation as quoted, **D** = derived
arithmetic, **U** = unverified or version-dependent. Re-verify against the live manual for the
Lustre release in scope before any figure becomes a vector.

## Shape of the platform (relevant to modelling)

Lustre is a parallel filesystem: **MDS/MDT** hold namespace and layout metadata, **OSS/OST** hold
file data as objects, clients talk to both. Capacity domains are separate: the **MDT is sized from
object count, not from data capacity**. This is the same structural pattern as BeeGFS in Raidy
(storage targets on local RAID or ZFS, plus a metadata advisory), so the BeeGFS strategy and panel
are the template.

## MDT sizing (the non-obvious part)

| Backend | Rule | Conf. |
| --- | --- | --- |
| ldiskfs | at least **2 KiB usable per inode**, and plan **twice the expected inode count** for growth, so about **4 KiB per expected object** as a floor | L |
| ldiskfs default format | one inode per **2,560 bytes**, inode size 1,024 B; ratio must exceed inode size by at least 1,536 B | L |
| ZFS | inodes are dynamic; at least **4 KiB per inode before mirroring**, so about 8 KiB per expected object with 2x growth | L |
| Heuristic "MDT = 1 to 2% of OST capacity" | only a sanity check; breaks for small files, DoM, big layouts, long changelogs | L |

`N_planned = g x (files + directories + symlinks)` with `g >= 2`, then
`MDT usable floor ~ N_planned x 2 KiB` (ldiskfs). Worked example: 100 M objects, 2x growth, 2 KiB gives
about 410 GB (381 GiB) usable, before RAID1/10 doubling and before extra allowances.

Extra allowances the floor does not include: directories and index blocks, ACLs and xattrs, large
PFL/FLR layout EAs, changelogs, quota indices, linkEA, **Data-on-MDT** (default max 1 MiB per file,
e.g. 100 M x 64 KiB DoM is about 6 TiB of payload on the MDT), operating headroom.

Size **every MDT separately** (DNE): MDT0000 also hosts the quota master. Capacity per MDT matters
as much as the total.

Practical consequence for Raidy: the MDT advisory must take an **expected file count** (or average
file size, deriving `files ~ capacity / avg size`), not a percentage of OST capacity. 1 PiB at 1 GiB
average is about 1 M files; at 64 KiB it is about 17 billion. (D)

## OST usable capacity

### ldiskfs

`usable ~ LUN - 5% reserved blocks - inode tables / bitmaps / journal - Lustre allocator reserve - headroom`.

| Item | Value | Conf. |
| --- | --- | --- |
| Reserved blocks | **5%** default; manual says not to go below 5% | L |
| OST journal and accounting | order of 400 MiB to 1 GiB | L |
| MDT journal and accounting | up to about 4 GiB | L |
| Lustre low-space reserve | MDT allocator reserves 0.1% of OST space and 32 inodes per OST | L |
| OST inode count | fixed at format time | L |

### ZFS (RAIDZ2 and dRAID)

| Item | Value | Conf. |
| --- | --- | --- |
| RAIDZ first order | `(N - P) x X`; 8+2 RAIDZ2 is 80% parity efficiency, **not** 80% usable | Z |
| dRAID | `(N - S) x D / (D + P) x X`, `S` distributed spares are real reserved capacity; fixed stripe width pads short writes | Z |
| Slop space | `spa_slop_shift = 5` gives 1/32 = **3.125%**, but **bounded 128 MiB to 128 GiB** on current OpenZFS, so for very large pools it is far less than 3.125% | Z, U by OpenZFS version |
| Lustre's own ZFS metadata note | "approximately 3%"; **do not add it to the slop figure blindly** | L |
| `recordsize` | 1 MiB recommended and default for ZFS OSTs since 2.11 | L |
| Compression | upside only, never a promised capacity | D |

Procurement should distinguish four figures: raw TB, post-parity TB, empty-pool reported TB,
supported usable TB at the site's fullness threshold.

### Limits (implementation ceilings, not targets)

| Limit | ldiskfs | ZFS |
| --- | ---: | ---: |
| Max OST size | 1,024 TiB | 1,024 TiB |
| Max object size | 16 TiB | 256 TiB |
| Max stripe count | 2,000 | 2,000 |

U: the manual contains an apparent "256 PiB" typo for the ZFS object limit; the table and wiki say
256 TiB.

## Redundancy at file level

| Feature | Capacity effect | Status | Conf. |
| --- | --- | --- | --- |
| FLR mirroring (since 2.11) | `M` synchronised mirrors cost **M x file length** on OSTs (2x for 2 mirrors) | released | L |
| PFL (progressive layout) | **no redundancy, no extra data copy**; more layout EA on the MDT | released | L |
| FLR erasure coding | would cost `(K+M)/K` (8+2 gives 1.25x) | **not released** in 2.16 or 2.17; read-only delayed EC targeted at 2.18 development | U, version-dependent |

FLR and backend RAID **multiply**: 2 mirrors on 8+2 RAIDZ2 gives 0.8 / 2 = 0.40 raw efficiency, so
100 TiB protected logical needs about 250 TiB raw before ZFS overhead. (D)

Mirrors must be placed on different OSTs / OSSs / enclosures via OST pools; without placement
options they can land on the same OSTs. FLR does not protect the MDT.

For capacity guarantees today, **assume file-level EC does not exist.**

## Quotas and changelogs

- Quota master on MDT0000; minimum grants 1 MiB blocks and 1,024 inodes; a quota is not a capacity
  guarantee and does not reserve physical space. Per-target imbalance can cause `EDQUOT` while global
  space remains. (L)
- Changelogs live on the MDT and are retained until **every** registered consumer clears them; one
  dead consumer causes unbounded retention. No bytes-per-file rule exists: `event rate x record size x
  retention`. Measure on the actual release. (L)

## Typical configurations

- Community Lustre: several OSTs per OSS, active/active failover pairs; size CPU, RAM and network
  for **takeover** (one OSS may carry its peer's OSTs). (L)
- DDN EXAScaler and HPE Cray ClusterStor E1000 are Lustre distributions and map to this model. (U on
  exact OST counts per enclosure, vendor specific.)
- Dell PowerScale is **not** Lustre (OneFS peer-to-peer), keep it out of this model. (known)

## Implications for Raidy (inputs to the design, not decisions)

- Reuse the BeeGFS shape: targets on local RAID6 / RAID10 / RAIDZ2, plus a metadata advisory.
- New inputs: backend (ldiskfs / ZFS), expected file count or average file size, MDT count (DNE),
  optional FLR mirror count (1 to 3), optional DoM size.
- New outputs: MDT sizing floor, effective OST capacity after the 5% (ldiskfs) or ZFS slop, FLR
  multiplier.
- Do not model file-level erasure coding yet; show it as "not released" if mentioned at all.
- Explicit assumptions must be visible in the panel (slop bounds, journal sizes), as with ZFS today.

## Validation

- **Arithmetic**: MDT worked example (100 M x 2 x 2 KiB = 409.6 GB, 381 GiB), FLR x RAIDZ2 (0.8 / 2 =
  0.40; 100 TiB x 2 / 0.8 = 250 TiB), the 1 PiB file-count comparison and the DoM payload figure
  were recomputed.
- **Primary sources: not fetched.** Everything above comes from one research pass quoting the Lustre
  manual and OpenZFS docs. Per the owner this platform is "par intérêt", so the secondary-source level
  is accepted for now. **Before any vector is written**, fetch the Lustre manual sections on MDT sizing,
  ldiskfs reservation, ZFS OSD and FLR, and the OpenZFS `spa_slop_shift` text, and replace each **L**
  / **Z** tag by a checked quote.
- **Version-dependent claims** (2.17 / 2.18 erasure coding status, release dates) are the most likely
  to be stale; re-check at implementation time.
- **Code**: no existing Lustre code. The BeeGFS strategy (`src/engines/volumetry/strategies/beegfs.ts`)
  is the structural template.

## Sources (primary, to re-read before writing vectors)

- Lustre Operations Manual (doc.lustre.org), sections on MDT sizing, ldiskfs, ZFS OSD, FLR, PFL, DoM,
  quotas, changelogs, limits
- wiki.lustre.org: ZFS OSD storage basics, ZFS recordsize, File Level Redundancy architecture,
  Erasure Coding read-only design, LUG presentations on 2.17 and beyond
- OpenZFS documentation: module parameters (`spa_slop_shift`), RAIDZ, dRAID
