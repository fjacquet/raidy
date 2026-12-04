# Azure Local capacity model: research notes (2026-12-04)

**Status: research input, validated against primary sources; not yet a spec.** Scope is
hyperconverged Azure Local on Storage Spaces Direct (S2D) only. **SAN-backed Azure Local
(disaggregated) is out of scope** by decision of the owner.

Method: first pass with Perplexity deep research (its inline citation numbers did not map to its
source list, so nothing from it was trusted as-is), then the figures below were **re-fetched from the
Microsoft Learn pages on 2026-12-04** and compared with the existing engine code. Confidence tags:
**M** = quoted from the fetched Microsoft Learn page, **C** = already implemented and tested in
Raidy, **D** = derived arithmetic, **U** = not confirmed on a primary page.

Pages fetched (the three are the shared Storage Spaces Direct text, canonical on windows-server):

| Page | Microsoft `updated_at` |
| --- | --- |
| `azure/azure-local/concepts/fault-tolerance` | 2025-08-22 |
| `azure/azure-local/concepts/plan-volumes` | 2026-04-15 |
| `azure/azure-local/concepts/nested-resiliency` | 2025-08-22 |

## What Raidy already does (read from the code, not assumed)

`src/engines/volumetry/strategies/s2d.ts`, `src/engines/volumetry/index.ts`, `tests/fixtures/s2d-vectors.ts`:

| Topic | Today | Conf. |
| --- | --- | --- |
| Levels | `simple`, `mirror`, `parity`, `dual_parity`, `map` | C |
| Dual-parity efficiency | stepped, hybrid vs all-flash, exactly the Microsoft tables (see below); node count clamped to 4..16 | C, M (matches page rev. 2025-08-22) |
| Reserve | `min(faultDomains, 4)` capacity drives, removed from raw before efficiency (`reserveStrategy: 'drive_failure'`); alternative `node_failure` strategy exists | C, M |
| Infrastructure reserve | fixed 277 GB (ARC Resource Bridge, AKS images, performance history, system), plus 2% ReFS overhead | C |
| Mirror copies | `mirrorCopies: 2 or 3`, chosen by the user, default 2 | C |
| MAP | fixed 20% mirror / 80% parity, mirror tier uses `mirrorCopies`, parity tier uses the stepped table | C |
| Fault domains | `faultDomains` option, default 4 | C |

So the earlier "gaps" list was mostly wrong: the stepped parity table, the reserve rule and the
infrastructure reserve exist. **The real gaps are narrow:**

1. **Nested resiliency (exactly 2 nodes) is absent**: neither nested two-way mirror nor nested MAP.
2. **MAP mirror share is not an input** (fixed 20%). Microsoft's own sizing advice is relative to the
   write burst ("ingest 100 GB daily: mirror 150 to 200 GB, parity for the rest").
3. **MAP with `mirrorCopies = 2`** is allowed by the engine; Microsoft's mixed resiliency is
   described as three-way mirror plus dual parity (needs at least four fault domains). Worth a
   validator or default check, not a formula change.
4. **Naming**: Azure Stack HCI is now Azure Local (docs and labels).
5. The 277 GB infrastructure reserve vs Microsoft's `Infrastructure_1` (250 GB logical, footprint
   multiplied by its resiliency): the engine figure is a documented composite; leave as is unless a
   vector disproves it.

## Resiliency types (M, fault-tolerance page)

| Type | Min fault domains | Failure tolerance | Efficiency |
| --- | ---: | ---: | --- |
| Two-way mirror | 2 | 1 | 50.0% |
| Nested two-way mirror | exactly 2 | 2 (two drives, or a server plus a drive on the remaining server) | 25% |
| Nested mirror-accelerated parity | exactly 2 | 2 | about 35 to 40%, table below |
| Three-way mirror | 3 | 2 | 33.3% |
| Dual parity | 4 | 2 | 50.0% to 80.0% |
| Mixed (mirror-accelerated parity) | 4 | 2 | 33.3% to 80.0%, depends on proportions |
| Single parity | 3 | 1 | discouraged by Microsoft |

Quotes: "With two servers in the cluster, you can use two-way mirroring or you can use nested resiliency";
"With three servers, you should use three-way mirroring"; nested resiliency: "only use nested
resiliency if your cluster has exactly two servers."

## Nested resiliency numbers (M, nested-resiliency page)

Nested two-way mirror "writes four copies of everything" and its 25% "is the lowest of any
resiliency option". Nested mirror-accelerated parity:

| Capacity drives per server | 10% mirror | 20% mirror | 30% mirror |
| ---: | ---: | ---: | ---: |
| 4 | 35.7% | 34.1% | 32.6% |
| 5 | 37.7% | 35.7% | 33.9% |
| 6 | 39.1% | 36.8% | 34.7% |
| 7+ | 40.0% | 37.5% | 35.3% |

Microsoft's worked example: `[(10 GB / 50.0%) + (90 GB / 83.3%)] x 2 = 256 GB`, 39.1% overall.

### Derivation, and the cap that must not be missed (D)

`footprint per usable unit = 2 x ( m / 0.5 + (1 - m) / ((d - 1) / d) )`, efficiency is its inverse,
where `m` is the mirror share and `d` the number of capacity drives per server, **with `d` capped at
7** (the "7+" row). The local parity width stops growing at 7 drives, so the parity-tier efficiency
tops out at `6/7` and the table is flat beyond 7. An uncapped `(d - 1) / d` gives 40.7% at 8 drives
(10% mirror) and fails the published "7+ = 40.0%" row.

Checks: `d = 6, m = 10%`: `2 x (0.2 + 1.08) = 2.56`, 39.06% (matches 39.1%).
`d = 7+ (capped 7), m = 20%`: `2 x (0.4 + 0.8 / (6/7)) = 2 x 1.3333 = 2.6667`, 37.5% (matches).
`d = 4, m = 30%`: `2 x (0.6 + 0.7 / 0.75) = 3.0667`, 32.6% (matches).

General blend for non-nested mixed volumes (D): `eff = 1 / (m / eff_mirror + (1 - m) / eff_parity)`,
weighted by logical share, never an average of percentages.

Drive minimum for nested resiliency (M): "four capacity drives per server node, plus two cache drives
per server node (if any)"; with NVMe cache + SSD mirror + HDD parity, "you need at least 4" HDDs per
server. "The recommendation for reserve capacity is unchanged."

## Dual parity by node count (M, matches engine C)

Hybrid (HDD capacity): 4 to 6 RS 2+2 50.0%; 7 to 11 RS 4+2 66.7%; 12 to 16 LRC (8,2,1) 72.7%.
All-flash: 4 to 6 RS 2+2 50.0%; 7 to 8 RS 4+2 66.7%; 9 to 15 RS 6+2 75.0%; 16 LRC (12,2,1) 80.0%.
Microsoft: "With hard disk drives the group size is four symbols; with solid-state drives, six."
Efficiency steps with node count; it does not improve continuously. The headline "up to 80%" needs 16
all-flash nodes; 16 hybrid nodes is 72.7%.

## Reserve (M, plan-volumes page)

"We recommend reserving the equivalent of one capacity drive per server, up to 4 drives." Examples on
the page: 2 servers x 1 TB = 2 TB; 3 servers = 3 TB; 4 or more = 4 TB. Three-media clusters (NVMe +
SSD + HDD): "one SSD plus one HDD per server, up to 4 drives of each". It is unallocated pool space
for immediate in-place parallel repair, not a dedicated spare.

## Mirror-accelerated parity (M)

"Writes land first in the mirrored portion and are gradually moved into the parity portion later."
Needs at least four fault domains. Efficiency "depends on proportion of mirror and parity". No fixed
recommended percentage exists for the non-nested case; the sizing rule is the write burst: "if you
ingest 100 GB once daily, consider using mirroring for 150 GB to 200 GB, and dual parity for the
rest." Performance: "much slower than mirror, but up to twice as fast as dual parity; best for large
sequential writes and reads".

## Not confirmed on a primary page (U)

- Scale limits (16 machines, 400 TB per machine, 4 PB per cluster, 64 volumes, 64 TB per volume):
  quoted by the first pass, **not fetched**. Fetch the Azure Local scalability page before any
  validator uses them.
- Cache-to-capacity "at least 15% for hybrid" and the 4 GB RAM per TB of cache rule: not fetched.
- Generations: the first pass says 23H2 support ended April 2026 and no "25H2" generation exists.
  Interesting for labels, not for capacity; verify before writing it anywhere user-visible.
- Thin provisioning and the 70% pool alert: not fetched; not a capacity formula anyway.
- Quorum caveat (three nodes lose quorum at two failures even though three-way mirror data
  survives): reasonable, not fetched.

## Implications for Raidy (inputs to the design, not decisions)

- Add two 2-node-only levels, `nested_two_way_mirror` (25%) and `nested_map` (table or derivation
  above, with the 7-drive cap), as an S2D extension, not a new platform.
- Nested MAP needs one new input, the mirror share (10 / 20 / 30%), and uses capacity drives per
  server, which Raidy already knows from the hardware panel.
- Make the MAP mirror share an input for the non-nested case too, default 20% as today.
- Validators: nested levels only when `faultDomains === 2`, at least 4 capacity drives per server;
  MAP/dual parity only at 4+ fault domains (check what the validators already enforce).
- Rename user-facing "Azure Stack HCI" to "Azure Local" where it appears.

## Validation

- **Arithmetic**: all four nested MAP table cells spot-checked, and the 7-drive cap found by an
  independent review (uncapped formula diverges at 8 drives). Dual-parity and nested numbers were
  re-read from the primary pages, not just recomputed.
- **Primary sources**: fetched 2026-12-04 (table above); dual-parity tables, nested table, nested
  efficiencies, reserve rule, minimum node counts all match.
- **Code**: engine, options and vectors read; the gap list above comes from that reading.
- **Open**: scale limits and cache ratio (U); no test vector exists yet for nested levels, and
  Microsoft publishes the nested MAP table, so the vectors can cite it directly.
