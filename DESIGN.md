# MapleStory Gear Progression & Combat Power Calculator (Quanah v.273 & GMS Heroic)

**Status:** Streamlined Redesign Implemented  
**Target Game Version:** GMS v.273 (*Maplayer One Part 2* — Event World: Quanah No-SSF & GMS Heroic)

---

## 1. Architecture Overview

This app is a **100% client-side, autosaved** TypeScript + React progression calculator focused on two goals:
1. **Exact Combat Power & Stat Window Verification (Heroic & Quanah):** Computes MapleStory Combat Power **to the ones place** (plus Max Damage Range) directly from the in-game Stat Window and hover-breakdown exclusions, without requiring manual entry of Hyper Stats, Legion grids, Link Skills, Symbols, Inner Ability, or HEXA nodes.
2. **Track-by-Track Upgrade Optimization (Quanah Focus + Heroic Support):** Anchors marginal Final Damage (`ΔFD%`) directly to the verified Stat Window, computes exact Star Force (Markov/DP/Monte Carlo), Potential (exact 3-line combinatorics), and Bonus Stat (exact flame line subset DP) expected costs, and crowns the **single best progression track** (`FD% per 1,000 QC` in Quanah or `FD% per 1B Meso` in Heroic).

### Monorepo Packages
* `packages/rate-data` — Class profiles, v.271/v.269 30★ Star Force & Enhancement Mode tables, KMS/GMS Potential pools, StrategyWiki Flame tables, and Combat Power Bow-conversion weapon tables (`weapons.ts`).
* `packages/prob-core` — Exact absorbing Markov Star Force solver, DP Enhancement Mode optimizer, vectorized Monte Carlo (`P50`/`P90`), exact 3-line Potential combinatorics, and exact Flame subset DP.
* `packages/damage-core` — Exact Combat Power & Max Damage Range calculator (`combat-power.ts`), Stat Window snapshot anchoring (`buildSnapshotFromStatWindow`), true Bossing FD% engine, and dynamic Stat Equivalences.
* `packages/quanah-rules` — Post-v.273 Quanah ruleset (**Sunny Sunday / SSF 30% boom reduction removed**), QC costs (`20 QC` Potential, `10 QC` Flames), Mapae Fragment badge track, and Hologram / World Leap policies.
* `packages/heroic-rules` — GMS Heroic (Reboot) ruleset with Meso costs, Glowing/Bright Cubes, Eternal/Powerful Flames, Heroic Passive FD, and Sunny Sunday / Shining SF event toggles.
* `packages/optimizer` — Stat Window reconciliation, candidate generation, **Track Comparison Summaries** (`Star Force` vs. `Potential` vs. `Flames` vs. `Mapae`), and sequential Budget Roadmaps.
* `apps/web` — Streamlined 3-tab React + Vite UI (`1. Stat Window & CP` → `2. Equipment Grid` → `3. Upgrade Advisor`) with dual `localStorage` + IndexedDB autosave.

---

## 2. Exact Combat Power Formula (`@maple-opt/damage-core`)

$$\text{CP} = \left\lfloor 0.01 \times R_{\text{wep}} \times C_{\text{special}} \times \text{Stat}_{\text{CP}} \times \left\lfloor (\text{ATT}_{\text{raw,CP}} + \Delta\text{ATT}_{\text{bow}}) \cdot \left(1 + \frac{\%\text{ATT}_{\text{CP}}}{100}\right) \right\rfloor \times \left(1 + \frac{\text{Dmg}\%_{\text{CP}} + \text{Boss}\%_{\text{CP}}}{100}\right) \times \text{FD}_{\text{CP}} \times \left(1.35 + \frac{\text{CritDmg}\%_{\text{CP}}}{100}\right) \right\rfloor$$

* **Bow Conversion (`computeWeaponBowConversion`):** Replaces equipped weapon Base, Star Force, and Flame ATT with the equivalent Bow of the same set/tier (e.g., Arcane/Libae `276`, Genesis `318`, Destiny `349`).
* **Skill/Consumable Exclusions:** Mirrors the hover breakdown inside MapleStory's Stat Window, plus a live **CP Diff Diagnostic** showing exact single-term deltas to dial into `Diff: 0`.
* **Stat Window Anchoring:** All upgrade `ΔFD%` evaluations apply `item_after − item_before` directly onto the anchored Stat Window snapshot—accurately capturing Quanah's skewed `%All Stat` vs. flat stat equivalences.

---

## 3. Post-v.273 Quanah Rules

* **No Sunny Sunday / SSF in Quanah:** Both `quanahRuleset` and `mapaeBadgeRuleset` strictly ignore `shiningStarForce`, `sunnySunday30PctLessBoom`, `thirtyPctOffCost`, and `fiveTenFifteen` flags (running base v.271 permanently baked-in `1.05×` Star Catching + Enhancement Modes Lv. 1–4 at `15–21★`).
* **Focused Progression Tracks:** Compares **Star Force (QC)**, **Potential (20 QC/roll)**, **Flames (10 QC/roll)**, and **Inspector's Mapae (Mapae Fragments)**—excluding Jewels and 18/18 Equipment Skills.
