# MapleStory Quanah & Heroic Progression Optimizer

A 100% passive, browser-only MapleStory progression calculator and stream-to-state computer vision optimizer for **Event World: Quanah** (Erel Light) and **GMS Heroic / Reboot** (Angelic Buster), built atop official KMS / GMS Heroic Star Force, Potential, Bonus Stat, and Damage probability libraries.

- **Live Web App (GitHub Pages):** https://hisroar.github.io/maple-quanah-calc/
- **Design Specification:** [`DESIGN.md`](./DESIGN.md)

---

## Zero Anti-Cheat Risk Architecture

This tool is built specifically so it **never** triggers game anti-cheat:

- **100% Passive Browser Capture:** Screen capture uses standard browser WebRTC (`getDisplayMedia` for your `1920×1080` MapleStory window, `getUserMedia` for an HDMI capture card/OBS Virtual Camera, or local screenshot/video uploads).
- **Zero OS Hooks or Game Access:** There is no `.exe`, native DLL, process handle, memory reader, overlay injection, packet sniffer, or input synthesis (` anti-cheat-audit.test.ts` enforces this in CI).
- **100% Local Processing & Storage:** All image analysis (`@maple-opt/cv-core` inside an inlined Web Worker), math optimization, and character data stay strictly inside your local browser (`IndexedDB` / `localStorage`), enforced by a strict offline Content-Security-Policy (`apps/web/index.html`).

---

## How to Use (Windows / Chrome / Edge)

1. Open **https://hisroar.github.io/maple-quanah-calc/** in Chrome or Edge.
2. Select your world & preset in the top bar:
   - **Quanah · Erel Light** (`1920×1080`, Gram `1.49×`, 20 QC/roll bright-tier potential, 10 QC/roll Eternal bonus stats, `%Stat`-scaled Jewels, `18/18` Equipment Skills & strict `3/3` Prismatic Gate, `Mode A: In-Quanah` / `Mode B: Post-Leap` / `Mode C: Hybrid`).
   - **GMS Heroic · Angelic Buster** (Lv. 280 `+45%` Heroic Passive FD, Soul Ring MP-excluded potential lines, Mesos economy & Shining Star Force).
3. Go to **Stream Capture (CV)** → **Tier 1: Share Game Window**, select your MapleStory window, open your Stat Window (`S`), and hover each equipped item for ~0.5–1 second to upsert parsed gear into your character profile.
4. Review ranked upgrades (**FD% per Farming Hour**, CP trap detection, `[Hologram]` expiry guardrails, and **Dynamic Budget Roadmaps**) in **Upgrade Optimizer**.

---

## Workspace Packages

| Package | Purpose |
| --- | --- |
| `@maple-opt/rate-data` | Star Force tables, KMS post-DEF potential weights, Eternal flame tiers, class multipliers |
| `@maple-opt/prob-core` | Exact Star Force Markov chains, exact potential combinatorics, subset flame DP |
| `@maple-opt/damage-core` | Observed Stat Window calibration & True Bossing/Mobbing Final Damage calculator |
| `@maple-opt/quanah-rules` | Erel Light & Quanah mechanics (QC costs, Mode 1–4 SF, Jewels, 18/18 skills, Hologram guardrails) |
| `@maple-opt/heroic-rules` | GMS Heroic (Reboot) Mesos economy, Shining SF, Safeguard, and class FD rules |
| `@maple-opt/optimizer` | Multi-currency upgrade ranker, CP trap detector, dynamic budget roadmap builder |
| `@maple-opt/cv-core` | Client-side tooltip/Stat Window ROI detection, HSV jewel classification, checksum-repaired OCR |
| `@maple-opt/web` | Static React + Vite frontend |

---

## Local Development

Requires **Node.js 22+** and **pnpm**:

```bash
pnpm install
npm test
pnpm build:web
pnpm dev:web
```
