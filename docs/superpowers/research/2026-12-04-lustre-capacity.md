# Lustre capacity model: research notes (2026-12-04)

**Status: verified against primary sources on 2026-12-04; still a research input, not a spec.**
Figures were first gathered with Perplexity deep research, then re-read in the live Lustre Operations
Manual, the Lustre wiki and OpenZFS sources (see "Validation").

Confidence tags: **M** = matched against a primary page fetched 2026-12-04 (quote and URL in
"Primary quotes" below), **D** = derived arithmetic or modelling decision, **U** = not verified or
version-dependent (reason given where it matters). **Source keys**: `[MAN]` =
https://doc.lustre.org/lustre_manual.xhtml (Lustre Software Release 2.x Operations Manual, covers
2.18 tags; HTTP Last-Modified 2026-11-29), `[HSG]` = https://wiki.lustre.org/Lustre_Hardware_Sizing_Guide
(modified 2026-05-11), `[ZFSW]` = https://wiki.lustre.org/ZFS (modified 2026-06-05), `[SPA]` =
https://github.com/openzfs/zfs/blob/master/module/zfs/spa_misc.c (fetched 2026-12-04),
`[ZFS4]` = https://openzfs.github.io/openzfs-docs/man/master/4/zfs.4.html (built 2026-12-04),
`[DRAID]` = https://openzfs.github.io/openzfs-docs/Basic%20Concepts/Pool%20Structure/dRAID%20Howto.html,
`[REL]` = https://wiki.lustre.org/Release_2.18.0 and https://www.lustre.org/,
`[EC]` = https://wiki.lustre.org/images/6/62/LUG2026-Lustre_File_Data_Resilience-Erasure_Coding-Farrell.pdf
(modified 2026-04-28).

## Shape of the platform (relevant to modelling)

Lustre is a parallel filesystem: **MDS/MDT** hold namespace and layout metadata, **OSS/OST** hold
file data as objects, clients talk to both. Capacity domains are separate: the **MDT is sized from
object count, not from data capacity**. This is the same structural pattern as BeeGFS in Raidy
(storage targets on local RAID or ZFS, plus a metadata advisory), so the BeeGFS strategy and panel
are the template.

## MDT sizing (the non-obvious part)

| Backend | Rule | Conf. |
| --- | --- | --- |
| ldiskfs | at least **2 KiB usable per inode**, and plan **twice the expected inode count** for growth, so about **4 KiB per expected object** as a floor. Manual: MDTs typically use RAID-1+0, "the total storage needed will be double this" | M [MAN 5.2.2] |
| ldiskfs default format | one inode per **2,560 bytes**, inode size 1,024 B; ratio must exceed inode size by at least 1,536 B (recommended, "strictly larger" is the hard rule) | M [MAN 5.3.1] |
| ZFS | inodes are dynamic; at least **4 KiB per inode before mirroring**, so about 8 KiB per expected object with 2x growth (the 2x growth sentence in the manual is written for inode counts generally and its worked example is ldiskfs; applying it to ZFS is a modelling choice) | M for 4 KiB [MAN 5.2]; D for 8 KiB. Open: [MAN 5.4] says "approximately 4KiB of mirrored space per inode", ambiguous against 5.2 "before mirroring" |
| Heuristic "MDT = 1 to 2% of OST capacity" | the manual states it as "typically 1-2 percent of the total file system capacity depending upon file size", and **5 percent or more** with DoM; a sanity note, not a formula (the plan keeps it as a displayed note) | M [MAN 5.2.2] |

`N_planned = g x (files + directories + symlinks)` with `g >= 2`, then
`MDT usable floor ~ N_planned x 2 KiB` (ldiskfs). Worked example: 100 M objects, 2x growth, 2 KiB gives
about 410 GB (381 GiB) usable, before RAID1/10 doubling and before extra allowances. (D) The manual's own
example prints "2 KiB/inode x 100 million inodes x 2 = 400 GiB"; that is a rounding, the exact figure is
409.6 GB = 381.5 GiB. Its DoM example uses 6 KiB/inode, 1200 GiB. Vectors must use the exact arithmetic.

Extra allowances the floor does not include: directories and index blocks, ACLs and xattrs, large
PFL/FLR layout EAs, changelogs, quota indices, linkEA (M, manual: actual use "depends on the number of
files per directory, the number of stripes per file, whether files have ACLs or user xattrs, and the
number of hard links per file"), **Data-on-MDT** (default max 1 MiB per component, M
[MAN 20.2.3.2 `lod.$fsname-MDTxxxx.dom_stripesize` "1MB by default"]; e.g. 100 M x 64 KiB DoM is about
6 TiB of payload on the MDT, D), operating headroom.

Size **every MDT separately** (DNE): MDT0000 also hosts the quota master (M, manual: the QMT "only runs
on the same node as MDT0000"). Capacity per MDT matters as much as the total. The manual's table gives a
maximum of 256 MDTs (M [MAN 5.4]).

Practical consequence for Raidy: the MDT advisory must take an **expected file count** (or average
file size, deriving `files ~ capacity / avg size`), not a percentage of OST capacity. 1 PiB at 1 GiB
average is about 1 M files; at 64 KiB it is about 17 billion. (D)

## OST usable capacity

### ldiskfs

`usable ~ LUN - 5% reserved blocks - inode tables / bitmaps / journal - Lustre allocator reserve - headroom`.

| Item | Value | Conf. |
| --- | --- | --- |
| Reserved blocks | **5%** default; manual says not to go below 5% | M [MAN 5.2, 13.15] |
| OST journal and accounting | **up to 400 MB** per OST (corrected: the earlier "400 MiB to 1 GiB" upper bound is not in the manual) | M, corrected [MAN 5.2, 5.3] |
| MDT journal and accounting | up to 4 GB (5.3 writes "4GiB") | M [MAN 5.2, 5.3] |
| Lustre low-space reserve | "The MDT reserves 0.1 percent of total OST space and 32 inodes for each OST"; allocation stops below that and resumes at twice the reserve and above 64 free inodes. Adjustable. | M [MAN 19.8] |
| OST inode count | fixed at format time: "the total number of inodes on a formatted ldiskfs MDT or OST cannot be easily changed" | M [MAN 5.2] |

### ZFS (RAIDZ2 and dRAID)

| Item | Value | Conf. |
| --- | --- | --- |
| RAIDZ first order | `(N - P) x X`; 8+2 RAIDZ2 is 80% parity efficiency, **not** 80% usable | D (arithmetic, not a quoted figure) |
| dRAID | `(N - S) x D / (D + P) x X`, `S` distributed spares are real reserved capacity; fixed stripe width pads short writes. Doc: "uses a fixed stripe width (padding as necessary with zeros) ... significantly effects both usable capacity and IOPS", with D=8 and 4k sectors "the minimum allocation size is 32k" | formula D; padding M [DRAID] |
| Slop space | `spa_slop_shift = 5` gives 1/32 (the docs print **3.2%**), **bounded 128 MiB to 128 GiB**: `slop = MIN(space >> spa_slop_shift, spa_max_slop)`, minus embedded-log space, then `MAX(slop, MIN(space >> 1, spa_min_slop))`. The bounds are in the source, **not** in the `zfs.4` man page. For very large pools it is far less than 3.125%. | M [SPA, ZFS4]; version caveat: master branch, not pinned to a release |
| Lustre's own ZFS metadata note | "ZFS also reserves approximately 3% of the total storage space for internal and redundant metadata, which is not usable by Lustre"; the manual does not say it is the slop, so **do not add it to the slop figure blindly** (modelling decision D) | M quote [MAN 5.2]; D decision |
| `recordsize` | 1 MiB recommended and "the default for ZFS OSTs with Lustre 2.11 and later" | M [ZFSW 3.1]; the operations manual only says brw_size is at least the dataset recordsize [MAN 34.9.1] |
| Compression | upside only, never a promised capacity | D (wiki: "can be enabled/disabled without affecting existing data") |

Procurement should distinguish four figures: raw TB, post-parity TB, empty-pool reported TB,
supported usable TB at the site's fullness threshold.

### Limits (implementation ceilings, not targets)

| Limit | ldiskfs | ZFS |
| --- | ---: | ---: |
| Max OST size | 1,024 TiB | 1,024 TiB |
| Max object size | 16 TiB | 256 TiB |
| Max stripe count | 2,000 | 2,000 |

All three limits M [MAN 5.4 Table 5.2: "1024TiB (ldiskfs), 1024TiB (ZFS)", "16TiB (ldiskfs), 256TiB (ZFS)", "2000"]. The
claimed "256 PiB" typo is **not present** in the current manual (corrected; removed). The manual also
says an OSS "typically serves between 2 and 8 targets, with each target between 24-48TB, but may be up to
256 terabytes" [MAN 5.1.2], and the OST ceiling is "not a hard limit". Max OSTs 8150, max file size
31.25 PiB on ldiskfs.

## Redundancy at file level

| Feature | Capacity effect | Status | Conf. |
| --- | --- | --- | --- |
| FLR mirroring (since 2.11) | `M` synchronised mirrors cost **M x file length** on OSTs (2x for 2 mirrors). Manual: "any Lustre file can store the same data on multiple OSTs"; writes update one mirror and mark the others stale until resync. The multiplier itself is D, no per-mirror byte rule is printed. | released | M for feature and 2.11 [MAN 22.1]; D for the multiplier |
| PFL (progressive layout) | **no redundancy, no extra data copy**; more layout EA on the MDT. Manual: a PFL file is "an array of sub-layout components ... covering different and non-overlapped extents of the file" (since 2.10) | released | M [MAN 19.5] |
| FLR erasure coding | would cost `(K+M)/K` (8+2 gives 1.25x; slides: "8+2 EC ... 25% bandwidth/space overhead"). Read-only, delayed parity only; single-stripe data components "are still mirrored (at start of file, usually 5-10% of total capacity)" | **not released** in 2.16 or 2.17. Current stable major: **2.17.0** (lustre.org: "Lustre 2.17.0 released December 29, 2025"; 2.15.8 is the maintenance release; the Whamcloud download tree lists 2.17.0 as newest). Erasure Coding is "Confirmed in 2.18" on the 2.18.0 schedule page (target 2026-11-30); 2.18.0 is listed "under development" on lustre.org and absent from the download tree at fetch time, so **2.18 may release EC soon** | M [REL, EC]; re-check the release before any EC modelling |

FLR and backend RAID **multiply**: 2 mirrors on 8+2 RAIDZ2 gives 0.8 / 2 = 0.40 raw efficiency, so
100 TiB protected logical needs about 250 TiB raw before ZFS overhead. (D)

Mirrors must be placed on different OSTs / OSSs / enclosures via OST pools; without placement
options they can land on the same OSTs. FLR does not protect the MDT. (U: not checked in the manual
chapter this pass; keep out of any vector.)

For capacity guarantees today, **assume file-level EC does not exist.**

## Quotas and changelogs

- Quota master on MDT0000 and "a minimal value of 1MB for blocks and 1,024 for inodes" for the qunit; "quota
  exceeded can be returned while many slaves still have 1MB or 1,024 inodes of spare quota space"; "the
  block quota is consumed per OST and the inode quota per MDS". (M [MAN Lustre Quotas chapter]) That a
  quota "does not reserve physical space" is not quoted in the manual: U, and out of scope (no quota model).
- Changelogs are "saved persistently on the MDT" and "only purged beyond all registered user's minimum set
  point ... may cause the Changelog to consume a large amount of space, eventually filling the MDT, if a
  changelog user is registered but never consumes those records" (M [MAN lctl changelog_register]). No
  bytes-per-file rule exists: `event rate x record size x retention` is D. Measure on the actual release.

## Typical configurations

- Community Lustre: several OSTs per OSS, active/active failover pairs; size CPU, RAM and network
  for **takeover** (one OSS may carry its peer's OSTs). (U for failover-pair wording; M only for "an OSS
  typically serves between 2 and 8 targets" [MAN 5.1.2])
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

- **Primary sources fetched 2026-12-04.** The full single-page Lustre Operations Manual
  (doc.lustre.org, Last-Modified 2026-11-29, includes "Introduced in Lustre 2.18" markers), the Lustre
  wiki pages above, `spa_misc.c` and the `zfs.4` man page from OpenZFS master, and the OpenZFS dRAID
  page were read directly; figures tagged M carry the bracketed source key.
- **Pinned constants of the plan: all consistent, none contradicted.** 5% ldiskfs reserve, 2 KiB per
  inode (ldiskfs), 4 KiB per inode (ZFS, "before mirroring" [MAN 5.2]), growth factor 2 (manual:
  "at least twice the minimum number of inodes"; sizing guide: "safety factor of 2x"), slop shift 5 with
  128 MiB to 128 GiB bounds, 1 MiB recordsize (wiki), FLR mirrors cost M x the data, no file-level EC in
  2.16/2.17 (current stable 2.17.0).
- **Corrections made**: OST journal is "up to 400 MB" (not 400 MiB to 1 GiB); the "256 PiB" manual typo no
  longer exists; the 1-2% heuristic is quoted by the manual itself (5%+ with DoM); the 3.125% slop is 3.2% in
  the OpenZFS docs and the bounds live in source, not the man page.
- **Nuances for vectors**: the manual's "400 GiB" worked example is a rounding of 381.5 GiB; the slop floor is
  `min(pool/2, 128 MiB)` and the code subtracts embedded-log space, so pools under 256 MiB differ from a
  plain clamp (irrelevant at OST scale); [MAN 5.4] says "4KiB of mirrored space per inode" against 5.2
  "before mirroring", the plan follows 5.2.
- **Still open (U)**: FLR mirror placement without OST pools; "FLR does not protect the MDT"; quota "does
  not reserve space"; OSS failover-pair sizing; vendor OST counts per enclosure (DDN EXAScaler, HPE Cray
  ClusterStor E1000); the 2.18.0 GA date and whether EC ships in it (re-check at implementation time);
  the exact Lustre release that made 1 MiB the mkfs recordsize default beyond the wiki's "2.11 and later".
- **Arithmetic**: MDT worked example (100 M x 2 x 2 KiB = 409.6 GB, 381 GiB), FLR x RAIDZ2 (0.8 / 2 =
  0.40; 100 TiB x 2 / 0.8 = 250 TiB), the 1 PiB file-count comparison and the DoM payload figure
  were recomputed.
- **Code**: no existing Lustre code. The BeeGFS strategy (`src/engines/volumetry/strategies/beegfs.ts`)
  is the structural template.

## Sources (primary, fetched 2026-12-04)

- Lustre Operations Manual, https://doc.lustre.org/lustre_manual.xhtml : 5.1.2, 5.2, 5.2.2, 5.3.1, 5.4,
  13.15, 19.5, 19.8, 20.2.3.2, 22.1, quota chapter, lctl changelog_register, 34.9.1
- https://wiki.lustre.org/Lustre_Hardware_Sizing_Guide (2 KiB per file, 2x safety factor, ZFS about 4 KiB)
- https://wiki.lustre.org/ZFS (recordsize 1 MiB default since 2.11)
- https://wiki.lustre.org/Release_2.18.0, https://www.lustre.org/, https://downloads.whamcloud.com/public/lustre/
- LUG 2026 erasure coding talk (Farrell), URL under `[EC]` above
- OpenZFS: `module/zfs/spa_misc.c`, `zfs.4` man page (`spa_slop_shift`), dRAID Howto
