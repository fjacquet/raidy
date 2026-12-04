# New enterprise drive sizes not yet in drives.json (research, 2026-12-04)

Scope: capacity points announced or shipping that are absent from `src/data/drives.json` (72 drives). Vendor names appear here for traceability only; the database stays anonymized.

Tag legend: **[M]** = quoted from a vendor page or vendor PDF that I fetched in this session (URL given). **[U]** = secondary source (press, review, search snippet) or not found.

## Method

1. Read `src/data/drives.json` and `src/types/drive.ts` (HDD max 32 TB HAMR 3.5" SATA; SSD_SAS max 30.72 TB; NVMe max 122.88 TB PCIe4 in E3.S / E1.L; highest PCIe5 is 61.44 TB E3.S / E3.L; no 36/40/44 TB HDD; no 245.76 TB).
2. Web search per vendor (Seagate, WD/Sandisk, Toshiba, Micron, Kioxia, Solidigm, SK hynix, Samsung), then fetched vendor press releases and PDFs. PDFs were converted with `pdftotext`.
3. Any figure not on a page I read is tagged [U] or left "not published".
4. Drive capacity is decimal TB (vendor definition).

## Already in the database (not candidates)

HDD up to 32 TB HAMR SATA 3.5"; 26 TB SMR; NVMe 61.44 TB PCIe5 E3.S and E3.L; 122.88 TB only as PCIe4 (E3.S, E1.L); SAS SSD 30.72 TB. Nothing at 245.76 TB, nothing at 122.88 TB PCIe5, no 34/36/40/44 TB HDD, no 61.44 TB SAS.

## Candidate table

| # | Vendor / line | Capacity | Type / interface | Form factor | Status | Key specs |
|---|---|---|---|---|---|---|
| 1 | Micron 6600 ION | 245.76 TB | NVMe PCIe5 x4, G9 QLC [M] | E3.L 1T [M] | Shipping, press release 2026-05-05 [M] | Seq R 13,700 / W 3,000 MB/s [M]; 4K rand R 1,780 KIOPS / W 42 KIOPS [M]; max 30 W, idle <5 W [M]; DWPD 1.0 (128K seq) / 0.3 (16K rand) / 0.075 (4K rand) [M]; MTTF 2.5M h [M]; UBER <1 in 10^17 [M] |
| 2 | Micron 6600 ION | 245.76 TB | same as #1 | U.2 15 mm [M] | Shipping, same release [M] | Same column as #1 in the brief (one 245.76 TB column covers both form factors) [M] |
| 3 | Micron 6600 ION | 122.88 TB | NVMe PCIe5 x4, QLC [M] | E3.S 1T, U.2 [M] | Listed in production datasheet Rev. A 09/2026; ship date not stated [U] | Seq R 14,000 / W 3,000 MB/s [M]; 4K rand R 2,000 KIOPS / W 42 KIOPS [M]; max 25 W [M]; same DWPD table as #1 [M] |
| 4 | Kioxia LC9 | 245.76 TB | NVMe PCIe5, BiCS8 QLC [M] | E3.L [M] | Sampling to select customers, 2025-07-22 [M]; later shipping not verified | Seq R up to 12,000 / W 3,500 MB/s [M]; rand R up to 1,000 KIOPS (16 KiB) / W 45 KIOPS (16 KiB) [M]; 30 W max (comparison table) [M]; 0.3 DWPD [M]; MTTF 2.5M h [M] |
| 5 | Kioxia LC9 | 122.88 TB | NVMe PCIe5, BiCS8 QLC [M] | E3.S and 2.5" [M] | Overview lists capacity; ship status not verified [U] | Same performance block as #4 [M]; 30 W max is for the series comparison, not per capacity [U] |
| 6 | Sandisk SN670 | 122.88 TB | NVMe PCIe5 x4, BiCS8 QLC [M] | U.2 15 mm (E1.L / E3 "available soon") [M] | Datasheet values labelled "projected" [M]; ship status not verified [U] | Seq R 13,700 / W 3,600 MB/s [M]; rand R 2,300 KIOPS (4K) / W 55 KIOPS (16K) [M]; 25 W avg max, idle <5 W [M]; 0.35 DWPD [M]; MTTF 2.5M h, AFR 0.35% (projected) [M] |
| 7 | Sandisk UltraQLC | 256 TB | NVMe PCIe5 [U] | U.2 first, others later [U] | Announced 2025-08, target H1 2026 [U] | No datasheet found; the SN670 datasheet stops at 122.88 TB [M] |
| 8 | Seagate Mozaic 4+ (Exos class) | up to 44 TB | HDD HAMR [M] | not stated on page | In volume to two hyperscalers, 2026-03-03 [M]; broader availability pending [M] | Interface, throughput, power, MTBF: not published on the page [M]. Press says 10 platters, 4.4 TB/platter [U] |
| 9 | Seagate Exos M (Mozaic 3+) | 36 TB (ST36000NM003K) | HDD HAMR, 10 platters, 3.6 TB/platter [M press] | 3.5" [U] | Samples to select customers, 2025-01-21 [M]; no datasheet found | Throughput, power, MTBF: not published. Support page lists the model number only [M] |
| 10 | Western Digital 40 TB ePMR / UltraSMR | 40 TB | HDD SMR (not HAMR) [U] | 3.5" [U] | Shipping since quarter ending 2026-07-03, two customers [U] | No WD datasheet or press release found; all specs not published |
| 11 | Toshiba M12 SMR | 30-34 TB (variable capacity) | HDD host-managed SMR, FC-MAMR, 11 disks, helium [M] | 3.5" (standard nearline form factor) [M] | Sampling since 2026-03-31 [M]; CMR up to 28 TB sampling Q3 2026 [M] | Max transfer 282 MiB/s [M]; MTTF 2.5M h, AFR 0.35%, 550 TB/yr [M]; power per TB 18% lower, no wattage [M]; interface not stated [M] |
| 12 | Solidigm (245 TB class), SK hynix PS1101 (245 TB E3.L) | ~245 TB | NVMe PCIe5 [U] | E3.L [U] | Roadmap / disclosed only [U] | Not published |
| 13 | Toshiba 40 TB class (12-disk, MAMR) | 40 TB | HDD [U] | 3.5" | 2027 target [U] | Not published |

## URLs

- #1, #2, #3: product brief `https://www.micron.com/content/dam/micron/global/public/products/storage/ssds/data-center/6600/6600-ion-nvme-ssd-product-brief.pdf` (Rev. C 09/2026); technical spec `https://www.micron.com/content/dam/micron/global/public/products/storage/ssds/data-center/6600/6600-ion-ssd-technical-product-specification.pdf` (Rev. A 09/2026; lists peaks of 14,000 MB/s and 2,000 KIOPS across the family, 134,000 TBW at 16K random); press release `https://investors.micron.com/news/press-release/2026/Industry-Leading-245TB-Micron-6600-ION-Data-Center-SSD-Now-Shipping/default.aspx`
- #4, #5: `https://americas.kioxia.com/content/dam/kioxia/en-us/business/ssd/enterprise-ssd/asset/KIOXIA_LC9_Product_Overview.pdf`; `https://www.kioxia.com/en-jp/business/news/2025/20250722-1.html`
- #6: `https://documents.sandisk.com/content/dam/asset-library/en_us/assets/public/sandisk/product/internal-drives/sn670-nvme-ssd/data-sheet-sandisk-sn670-ssd.pdf`
- #7: press release page not fetched (HTTP 403 on BusinessWire); search snippet only: `https://www.sandisk.com/company/newsroom/press-releases/2025/2025-08-05-sandisk-showcases-ultraqlc-technology-platform-with-milestone-enterprise-ssd-capacity-at-fms-2025`
- #8: `https://www.seagate.com/stories/articles/seagate-delivers-industrys-highest-capacity-hard-drives-with-next-generation-mozaic-4/`
- #9: `https://www.seagate.com/news/news-archive/seagate-introduces-hard-drive-capacities-of-up-to-36tb-extending-its-hamr-based-mozaic-3-technology-platform-pr/`; model number from `https://www.seagate.com/gb/en/support/internal-hard-drives/enterprise-hard-drives/exos-m/`
- #10: `https://www.storagereview.com/news/wd-bets-8x-bandwidth-beats-more-terabytes-as-40tb-ultrasmr-starts-shipping` (secondary)
- #11: `https://toshiba.semicon-storage.com/eu/company/news/2026/03/storage-20260331-1.html`
- Existing 32 TB Exos datasheet (confirms DB baseline: 285 MB/s, 6.9 W idle, 9.5 W max, 0.35% AFR): `https://www.seagate.com/content/dam/seagate/en/content-fragments/products/datasheets/exos-portfolio-refresh/exos-ds2046.1-2512-en_us_V2_en_IN.pdf`

## Recommended shortlist (capacity, interface, form factor and at least one performance figure, all [M])

1. 245.76 TB, NVMe PCIe5 QLC, E3.L (Micron 6600 ION). Shipping. Strongest entry: full datasheet.
2. 245.76 TB, NVMe PCIe5 QLC, U.2 (Micron 6600 ION). Shipping.
3. 122.88 TB, NVMe PCIe5 QLC, E3.S (Micron 6600 ION; U.2 variant shares the numbers). Ship status not confirmed.
4. 245.76 TB, NVMe PCIe5 QLC, E3.L (Kioxia LC9). Sampling; lower priority since Micron already covers the point.
5. 122.88 TB, NVMe PCIe5 QLC, U.2 (Sandisk SN670). Datasheet figures are "projected".

Notes for implementation: the 122.88 TB PCIe5 point is the real gap (database only has PCIe4 at that size). Micron and Sandisk quote different random-read figures at the same capacity (1,780-2,000 vs 2,300 KIOPS), so pick one vendor per entry rather than averaging. Kioxia and Micron both rate 245.76 TB at 30 W max.

No HDD qualifies: Seagate 36/44 TB, WD 40 TB and Toshiba 34 TB all lack a published interface plus performance figure on a page I could read. Toshiba M12 is the nearest miss (282 MiB/s [M], interface unstated).

## Could not be verified

- Seagate 36 TB (ST36000NM003K) and 44 TB Mozaic 4+: no datasheet found; sustained rate, IOPS, power, MTBF, interface not published. The Exos M v2 datasheet on seagate.com covers only 28 and 30 TB; the portfolio datasheet covers 32/30/28/24 TB.
- WD 40 TB ePMR/UltraSMR: no WD primary source found (WD HC690 product page fetched but showed only 30 TB and no specs). Shipping claim is from a StorageReview report of the earnings call.
- Toshiba 40 TB (2027) and its interface for M12.
- Sandisk 256 TB: no datasheet, no confirmed shipment; press release fetch blocked (403).
- Solidigm 245 TB class and SK hynix PS1101: only secondary reports; no vendor page read.
- Kioxia LC9: whether 245.76 TB ships in volume (page says sampling, July 2025). The 2025 release lists 2.5" at 245.76 TB, the later overview lists 2.5" up to 122.88 TB; I used the overview.
- Micron 6600 ION 122.88 TB ship date.
- 61.44 TB SAS SSD and any 2.5" SAS above 30.72 TB: none found. Kioxia PM7 tops out at 30.72 TB [U].
- Samsung PM1763 / BM1743 and Pure Storage DFM: not researched in depth; one search snippet put BM1743 at 61.44 TB [U].
- PCIe6 SSDs: a PCIe6 Micron product was seen only in search snippets (28,000 MB/s claim), not read; `DriveInterface` in `src/types/drive.ts` has no PCIe6 value.
- Vendor claims of power and endurance for HDDs: none read for 36/40/44 TB.
