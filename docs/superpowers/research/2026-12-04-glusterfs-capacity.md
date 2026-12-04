# GlusterFS capacity model: research notes (2026-12-04)

**Status: research input, not yet a spec.** Gathered with Perplexity deep research from the Gluster
docs and Red Hat Gluster Storage (RHGS) 3.5 documentation, then to be checked by an independent
review pass (see "Validation" at the end).

The research tool's inline citation numbers did not map to its source list, so figures carry a tag:
**G** = from the Gluster admin guide as quoted, **R** = from RHGS 3.5 docs, **D** = derived
arithmetic, **U** = unverified. Re-verify against the live pages before any figure becomes a vector.

## Project status (decision input, not a capacity matter)

| Item | State | Conf. |
| --- | --- | --- |
| Red Hat Gluster Storage | end of life 2024-12-31; RHGS 3.5 was the last series | R |
| Upstream | community maintained, best effort; latest release **11.2 (2025-07-02)**; Gluster 12 has no date | U on the exact release facts, check GitHub releases |
| Packaging | uneven across distributions | U |

Consequence for Raidy: model it for people who run existing Gluster clusters or lab clusters. Do not
present it as a recommended greenfield platform. A short "project status" note in the panel is
appropriate.

## Layered capacity model

Capacity is multiplicative: drives, then local RAID, then LVM/XFS, then the Gluster layout, then
free-space policy. Never apply the Gluster ratio to raw drive capacity.

`brick effective E = min(XFS capacity after metadata, physically backed thin-pool) x target occupancy`

## Usable capacity by volume type (equal bricks of effective size E, m bricks)

| Volume type | Constraint | Usable | Efficiency | Conf. |
| --- | --- | --- | --- | --- |
| Distributed | m bricks | m x E | 100%, no Gluster redundancy | G |
| Replica 2 | set of 2 | E | 50% | G |
| Replica 3 | set of 3 | E | 33.3% | G |
| Arbiter (2 data + 1 arbiter) | set of 3, third brick metadata only | E | 50% of data bricks | G |
| Dispersed N total, R redundancy | K = N - R | (N - R) x E | (N - R) / N | G |
| Distributed-replicated | q sets of r | q x E | 1/r | G |
| Distributed-dispersed | q sets of N | q x (N - R) x E | (N - R) / N | G |

Unequal bricks: a replica or disperse set is limited by its **smallest** member (Gluster docs warn
that once the smallest brick fills, no more data can be added). Model with `min()` per set.

### Dispersed set validity

- Community rule: `R > 0` and `2R < N`; optimal when `K = N - R` is a power of two.
- Total bricks of a distributed-dispersed volume must be a multiple of N.
- RHGS 3.5 supported: 4+2, 8+2, 8+3, 8+4, 16+4 (R). Older lists show only 4+2, 8+3, 8+4 and are
  incomplete.

| Config | N | Usable | Tolerates |
| --- | ---: | ---: | ---: |
| 4+2 | 6 | 66.7% | 2 bricks per set |
| 8+2 | 10 | 80.0% | 2 |
| 8+3 | 11 | 72.7% | 3 |
| 8+4 | 12 | 66.7% | 4 |
| 16+4 | 20 | 80.0% | 4 |

### Arbiter brick sizing

Rule of thumb from the Gluster docs: **arbiter capacity ~ 4 KiB x (files + directories in the set)**
(G). It holds names, inodes and xattrs, no payload. The real limit is often **XFS inodes** (512-byte
inodes, `maxpct` may need raising from the 5% default), so a tiny arbiter can run out of inodes with
bytes to spare. Raidy needs an expected file count input for this, or a default with a visible
assumption.

### Syntax note

`replica 2 arbiter 1` (current) and `replica 3 arbiter 1` (legacy) both mean two data bricks plus one
arbiter, not three data copies.

## Local layer

| Local layout | Usable per brick | Conf. |
| --- | --- | --- |
| JBOD, one disk per brick | D | D |
| RAID6, p drives | (p - 2) x D | D |
| RAID10, p drives | (p / 2) x D | D |
| Thin LVM | physical pool data, not the virtual size | G |

RHGS guidance: RAID6 stripe 1 to 2 MiB full stripe; RAID10 256 KiB stripe unit; prefer RAID10 for
small-file or random-write loads. XFS: 512-byte inodes, `inode64,noatime`. These are RHGS-era flags
(R): check them against the XFS version in use before copying.

XFS inode and metadata overhead has **no universal percentage**. It depends on file count, xattr size
and `.glusterfs` entries. Plan by a populated pilot, not by a flat deduction.

## Free-space controls

| Option | Default | Effect |
| --- | --- | --- |
| `storage.reserve` | 1% | brick returns `ENOSPC` at or below the reserve |
| `cluster.min-free-disk` | 10% | DHT avoids placing new files on a brick under this free share |
| `cluster.min-free-inodes` | 10% | warning only |

Do **not** simply add them. With defaults a planning ceiling of about 0.90 x brick capacity is
reasonable; production steady-state of 70 to 80% occupancy is safer (healing, rebalance, snapshots,
EC reconstruction need room). (D, judgement)

## Failure semantics worth surfacing as warnings (not capacity)

- Replica 2 cannot be both highly available and split-brain-safe in a partition (G).
- Arbiter gives replica-3 style voting without a third payload copy; it is not a backup.
- Two bricks of one set on the same server consume redundancy on a server loss; Gluster warns and
  requires `force`.
- RAID rebuild and Gluster heal can compete for the same disks.
- Dispersed degraded reads and healing cost CPU and network; poor fit for tiny-file or random
  overwrite workloads.

## Implications for Raidy (inputs to the design, not decisions)

- Strategy shape is close to Ceph: replica N, EC k+m, plus a local-RAID layer like BeeGFS targets.
- Inputs: volume type, replica count or `(K, R)`, bricks per server, brick local layout
  (JBOD / RAID6 / RAID10), expected file count for the arbiter, target occupancy.
- Output extras: arbiter size, effective brick capacity, and the failure-domain warning.
- Keep it deliberately simple: it is a legacy-leaning platform, so no Gluster-specific performance
  model beyond what Ceph/BeeGFS already provide.

## Validation

- **Arithmetic**: the per-type formulas are direct from the layout definitions and were re-derived
  (replica 1/r, disperse (N - R)/N, min() for unequal bricks, the 4+2 / 8+2 / 8+3 / 8+4 / 16+4
  fractions). The end-to-end example (RAID6 12 x 10 TB, 0.90 ceiling, 4+2 giving 352.8 TB) was checked.
- **Primary sources: not fetched.** One research pass quoting docs.gluster.org and RHGS 3.5. Per the
  owner this platform is "par intérêt", so that level is accepted for now. **Before any vector**,
  fetch the arbiter sizing page (4 KiB per file rule, XFS `maxpct`), the dispersed volume rules, and
  the RHGS 3.5 supported dispersed configurations, and upgrade each **G** / **R** tag to a checked quote.
- **Project status** (RHGS EOL 2024-12-31, upstream 11.2 on 2025-07-02, Gluster 12 undated) is the
  claim most likely to move; re-check on the GitHub releases page when the work starts.
- **Code**: no existing Gluster code. The Ceph strategy (replica and EC) and the BeeGFS panel (local
  RAID underneath) are the structural templates.

## Sources (primary, to re-read before writing vectors)

- docs.gluster.org: Setting Up Volumes, Arbiter volumes and quorum, Managing Volumes, Architecture
- Red Hat Gluster Storage 3.5 documentation: brick configuration, supported dispersed configurations
- Red Hat product lifecycle page for RHGS
- GitHub gluster/glusterfs releases
