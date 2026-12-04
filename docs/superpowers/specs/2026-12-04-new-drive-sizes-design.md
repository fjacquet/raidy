# New drive sizes (design)

Status: **approved by the owner on 2026-12-04**. Evidence:
[`../research/2026-12-04-new-drive-sizes.md`](../research/2026-12-04-new-drive-sizes.md) (vendor pages
fetched 2026-12-04; every figure below tagged [M] there). Size of work: small change.

## Intent and why

The owner wants the drive list to stay current. Research found that the real gaps are NVMe PCIe5 QLC
points: 245.76 TB (E3.L and U.2) and 122.88 TB on PCIe5 (the database only has 122.88 TB on PCIe4).
No HDD above 32 TB has a published interface plus performance figure on a readable page, so none is
added: the repo rule against unsourced vendor values (CLAUDE.md gotcha on fabricated vendor values)
applies.

## Approaches

- **A (chosen proposal): three Micron-sourced entries**, anonymized, in `src/data/drives.json`,
  following the 2026-06-26 gap-fill precedent. Smallest change, all figures [M] from one vendor.
- B: also add Kioxia LC9 (sampling only) and Sandisk SN670 (datasheet "projected"): rejected, weaker
  figures and no new capacity point.
- C: wait for HDD datasheets: nothing to build today. HDDs stay listed as an open item.

## Design

Add these entries (decimal bytes; `sector_size` 4096; `tier` datacenter; `nandType` QLC; Read-Intensive
naming `...-ri`, id scheme `dc-nvme-pcie5-<capacity>gb-qlc-<formfactor>-ri`):

| id suffix | capacity | form factor | seq R / W MB/s | 4K rand R / W IOPS | idle / max W | DWPD | MTTF |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| `245760gb-qlc-e3l-ri` | 245.76 TB | E3.L | 13,700 / 3,000 | 1,780,000 / 42,000 | 5 / 30 | 0.3 | 2.5 M h |
| `245760gb-qlc-u2-ri` | 245.76 TB | U.2 | 13,700 / 3,000 | 1,780,000 / 42,000 | 5 / 30 | 0.3 | 2.5 M h |
| `122880gb-qlc-e3s-ri` | 122.88 TB | E3.S | 14,000 / 3,000 | 2,000,000 / 42,000 | 5 / 25 | 0.3 | 2.5 M h |

Choices: `dwpd` uses Micron's 16K random rating (0.3), the figure closest to a mixed workload; `afr` =
8760 / 2,500,000 = 0.35%; `ure_rate` follows Micron's UBER (1 in 10^17, as the existing 122.88 TB
entries use 17). "idle <5 W" is stored as 5.

## Goals, non-goals, anti-goals

- Goal: three verified entries selectable in the drive picker and usable by every engine.
- Non-goal: any HDD above 32 TB, PCIe6 (no `DriveInterface` value exists), Kioxia, Sandisk, SAS above
  30.72 TB.
- Anti-goal: an entry whose figures were not read on a vendor page.

## Left to the builder

- `cost_usd` is not published: derive it with the same per-TB convention the existing NVMe entries use
  (read neighbours in `drives.json`) and say so in the commit message.
- Tests: whatever drive-database invariants exist (`tests/data/`), a count assertion if one pins 72
  drives, and the picker filters (form factor E3.L must already be selectable). Update README or docs
  that state the drive count (CLAUDE.md mentions 72 drives).
- CHANGELOG line under the next release.
