# Design Document: MapleStory Quanah World Stream-Based Progression Calculator

**Status:** Implemented — Phases 1–4 Complete  
**Target Game Version:** GMS v.272 (*Maplayer One* — Event World: Quanah, Nov 11, 2026 – Mar 9, 2027 UTC)  
**Primary Architectural Invariant:** **Zero Anti-Cheat / Account-Ban Risk (100% Passive Visual Ingestion)**  

---

## 1. Executive Summary & Goals

### Problem Statement
Unlike KMS, MSEA, and TMS, Global MapleStory (GMS) provides **no official public character API** for inspecting live character equipment, potentials, bonus stats, or inventory. Meanwhile, **Event World: Quanah** introduces a complex multi-currency progression ecosystem that diverges sharply from standard Heroic (Reboot) and Interactive worlds:
- **Libae's Supercharged Equipment** rolls up to three **Equipment Skill** lines per armor slot (18 lines across 6 armor slots), whose passive Final Damage (FD%) bonuses **do not appear in in-game Combat Power (CP)**.
- **Jewels & Sockets** introduce color-restricted stat pools (creating severe Blue-socket scarcity for INT classes) and **Prismatic Jewels** that amplify Equipment Skills past Lv. 3—*only* when the base skill is already 3/3 across equipped armor.
- **Quanah Crystals (QC)** replace mesos, cubes, and flames for Star Force (up to 30★ on Libae gear, 22★ on transferable gear), Potential resets, and Bonus Stats, while **Mapae Fragments** exclusively enhance the permanent **Inspector's Mapae** badge, **Orbs** transfer skill lines onto better socket bases, and **Hologram Accessories** expire after a few days.

Manually transcribing 20+ items, tracking spare inventory pieces for 18/18 skill matching, and calculating expected FD% gains per farming hour across QC, Mapae Fragments, Dust, and Orbs is tedious and error-prone.

### Solution Overview
Build a **100% client-side, browser-based progression calculator and optimizer** that:
1. **Passively reads** character stats, equipped items, jewel sockets, and inventory spares from a browser screen share (`getDisplayMedia`, matching the `meso.watch` model), offline video/screenshots, or an air-gapped capture card.
2. **Evaluates true Final Damage (FD%)** rather than naive Combat Power, incorporating hidden Quanah Equipment Skills, boss PDR, diminishing stat returns, and user-configured farming rates.
3. **Separates pure math from server rulesets** via a reusable TypeScript probability and damage library (`@maple-opt/prob-core`, `@maple-opt/damage-core`) backed by KMS official probability disclosures / `mesu.live` and `masonym.dev/quanah` tables, allowing seamless future extension to regular GMS Heroic (Reboot) servers.

### Core Design Principles
1. **Zero Anti-Cheat / Account-Ban Risk (Hard Non-Negotiable Invariant):** Never interact with the game process, memory, files, network packets, graphics pipeline, or input queue.
2. **True FD% Accuracy over Naive Combat Power:** Explicitly model Quanah hidden passive FD, IED diminishing returns, and transferability/expiry status.
3. **Exact Mathematics First:** Use analytical absorbing Markov chains, Dynamic Programming (DP), and exact joint combinatorics before falling back to Monte Carlo, keeping every probability table versioned with explicit provenance.
4. **Reusable Core Libraries:** Keep server rulesets pluggable (`quanah-rules` vs. `heroic-rules`) so the exact same probability and damage engine powers both Quanah and regular Reboot tooling.

---

## 2. Anti-Cheat Safety & Zero-Ban Architecture

> [!IMPORTANT]
> **Terms of Service & Co-Residency Transparency:** Passive browser screen sharing (`getDisplayMedia`) relies strictly on standard OS compositor APIs—identical to Discord Web, Google Meet, or OBS—and never touches the game client, memory, files, packets, or input. However, because Nexon Game Security (`BlackCipher64.aes`) runs with high privileges and Nexon's EULA permits monitoring running applications, any user who wants **absolute zero third-party co-residency** while MapleStory is open can use **Tier 2 (Offline Clip/Screenshot Import)** or **Tier 3 (Hardware HDMI Capture Card on a Second Device)**. All three capture tiers feed the exact same CV pipeline.

### Threat Model (`BlackCipher64.aes` / Nexon Game Security)
Anti-cheat systems in MapleStory actively detect and penalize:
- Process handle acquisition or memory inspection (`OpenProcess`, `ReadProcessMemory`, `VirtualQueryEx` targeting `MapleStory.exe`).
- DLL injection, API hooking, or DirectX/OpenGL swap-chain overlays drawn inside the game window.
- Unsigned kernel drivers or packet capture drivers (`Npcap`, `WinPcap`) sniffing game traffic.
- Synthetic input automation (`SendInput`, `PostMessage`, `keybd_event`, AutoHotkey, macro drivers) or automated UI navigation.
- Reading or modifying client `.wz` archives while the game is running.

### Hard Architectural Red Lines (Strictly Forbidden)
The system is designed by construction so the following **never exist anywhere in the codebase or runtime**:
- **NEVER** read or write `MapleStory.exe` process memory, or open any OS handle to the game process.
- **NEVER** inject DLLs, hook DirectX/graphics APIs, or render native Windows overlays atop the game window.
- **NEVER** sniff, proxy, decrypt, or inspect game network packets.
- **NEVER** read or modify `.wz` or client installation files while MapleStory is running.
- **NEVER** emit synthetic mouse movements, clicks, or keystrokes (all item hovering, tab switching, and scrolling in-game is 100% manual human interaction).
- **NEVER** ship a native `.exe`, background daemon, or kernel driver on the gaming PC.

### Three Strictly Passive Capture Tiers

| Tier | Mechanism | Software Running Alongside MapleStory | Best Use Case |
| :--- | :--- | :--- | :--- |
| **Tier 1 (Default)** | Browser `navigator.mediaDevices.getDisplayMedia()` window/screen share (`meso.watch` model) | Standard browser tab only (Chrome/Edge/Firefox sandbox) | Real-time interactive capture while hovering gear manually; zero frames leave localhost (processed locally in Web Workers / WASM). |
| **Tier 2 (Zero Co-Residency)** | Offline video (`.mp4`/`.mkv`/`.webm` via ShadowPlay / Game Bar / OBS) or PNG screenshots dropped into browser | **None** during analysis (record clip, optionally exit MapleStory, then analyze) | Maximum peace of mind if a user prefers zero extra tabs/processes open during gameplay. |
| **Tier 3 (Hardware Air-Gap)** | Secondary laptop/tablet running the browser app reading an HDMI capture card via `getUserMedia()` | **Literally zero** software on the gaming PC | Physical isolation between gaming rig and calculator UI. |

> [!TIP]
> **Recommended Production Strategy (Ship Tier 1 + Tier 2 Together):** We will ship **Tier 1 (`getDisplayMedia` live window share)** alongside **Tier 2 (offline video/screenshot drop)**. Tier 1 is the easiest day-to-day workflow (live audio/visual confirmation while hovering gear), while Tier 2 is the most robust for deterministic debugging and guarantees zero third-party co-residency whenever preferred—and both share 100% of the CV/OCR pipeline (~30 lines of input wrapper difference).

---

## 3. Quanah World Domain Model vs. Regular GMS Heroic (Reboot)

Because Quanah runs on GMS v.272 Heroic base mechanics with special event overrides, the calculator models Quanah explicitly alongside standard GMS Heroic and KMS Official specifications:

| Dimension | Event World: Quanah (v.272) | GMS Heroic (Reboot) | KMS Official |
| :--- | :--- | :--- | :--- |
| **Enhancement Currency** | **Quanah Crystals (QC)** for SF, Potential, and Flames; **Mapae Fragments** for Inspector's Mapae; **Dust** & **Bytes** for Jewels/Orbs. Traditional Cubes, Flames, and Scrolls are disabled. | **Mesos** + Glowing/Bright Cubes (Cash Shop via meso) + Rebirth Flames + Boss Spares. | **Mesos** directly in Enhance UI for SF, Potential Reset (with pity stack), and Bonus Stats. |
| **Star Force Cap & Trace** | **Libae Gear:** up to `30★`. **Transferable Gear** (Eternals, Pitched, Inspector's Mapae): capped at `22★` inside Quanah (`≥23★` unequipped). No star drop on fail; Enhancement Modes Lv. 1–4 (`15–21★`, Safeguard `15–17★`). | Up to `30★` (post-SF revamp). No star drop on fail; Enhancement Modes Lv. 1–4 (`15–21★`). | Up to `30★` (KMST 1.2.185 / KMS live). No star drop on fail; Enhancement Modes Lv. 1–4. |
| **Sunny Sunday Interaction** | **30% boom reduction** (`≤21★`) applies; **30% cost discount does NOT apply** to Quanah Crystals. | Both 30% boom reduction (`≤21★`) and 30% meso discount apply on respective events / SSF. | Both apply per event schedule. |
| **Equipment Skills** | **18 lines max** across 6 Libae armor slots (Hat, Top, Bottom, Cape, Gloves, Shoes; max 3 unique lines/piece). Weapon & Shoulder roll 0 lines. | None. | None. |
| **Jewels & Sockets** | 1–3 sockets/equip (max 1 Prismatic); 5 Colors + Prismatic; Lv. 1–5 scaling; Dust recycle/exchange. | None. | None. |
| **Temporary Gear** | **Hologram Accessories** (pre-enhanced Pitched Boss, expire after days). | Temporary rental gear (Arthur's Rental) excluded from permanent upgrades. | PC Bang / Rental gear excluded. |
| **World Leap Retention** | Characters leap to matching Heroic/Interactive world by **Mar 9, 2027**. **Libae gear stays behind**; Inspector's Mapae (1× account-tradable, no further SF/cubing), Eternals, and Pitched Boss transfer out. | Permanent. | Permanent. |

### Libae's Supercharged Equipment & 18-Line Equipment Skills
1. **Slot Rules:**
   - **6 Skill-Bearing Armor Slots:** Hat, Top, Bottom, Cape, Gloves, Shoes. Each dropped piece rolls 1–3 purple Equipment Skill lines (no duplicate skill line on the same piece).
   - **0-Skill Slots:** Weapon and Shoulder never roll Equipment Skills—making them safe targets for early Quanah Crystal Star Forcing and Potential cubing without risk of later replacement.
2. **Skill Categories & Effects (Lv. 1–8; base armor caps at Lv. 3, Prismatic Jewels push Lv. 4–8):**
   - **Core Pure-FD Passive Skills (`+5% FD` per level, up to `+40% FD` at Lv. 8):**
     - `White Hole`
     - `Dimensional Leap`
     - `[Hologram] Registry` (also inflicts `[Hologram] Format` / `Defrag` explosion when paired with Hologram attack skills)
   - **Stat Passive Skills (`+5%–40%` stat + `+1%–5%` passive FD across Lv. 1–8):**
     - `[Hologram] Attack Power & Magic ATT Enhancement`
     - `[Hologram] Critical Damage Enhancement`
     - `[Hologram] Damage Enhancement`
     - `[Hologram] Boss Damage Increase Enhancement`
     - `[Hologram] Ignore Defense Enhancement`
   - **Job-Branch Hologram Attack Procs (5 pairs, per-job damage table in `quanah-rules`):**
     - Warrior (`[Hologram] Raging Blow` / `Worldreaver`), Bowman (`Snipe` / `Ultimate Snipe`), Magician (`Chain Lightning` / `Bolt Barrage`), Thief (`Showdown` / `Shurrikane`), Pirate (`Cannon Barrage` / `Max Cannon Rainbow`).
3. **Standard 18/18 Build Targets (User-Selectable + Custom):**
   - **EU 18/18 (6 Prismatics — Endgame Boss Burst & Battlesim):** `White Hole ×3`, `Dimensional Leap ×3`, `[Hologram] Registry ×3`, `ATT/MATT ×3`, `Critical Damage ×3`, `Damage ×3`. (Uses plain `Damage` rather than `Boss Damage` so it scales both bosses and Proving Fields/Battlesim mobs.)
   - **China 18/18 (5 Prismatics — Hybrid Mobbing + Burst):** Shared 15 (`White Hole ×3`, `Dimensional Leap ×3`, `Registry ×3`, `ATT/MATT ×3`, `Crit Damage ×3`) + `[Hologram] Magician ×1`, `Thief ×1`, `Bowman ×1`.
   - **Early 5-Job 18/18 (4 Prismatics — Early Transition):** `White Hole ×3`, `Dimensional Leap ×3`, `Registry ×3`, `ATT/MATT ×3`, `Crit Damage ×1`, plus 1 line each of the 5 job Holograms.

> [!WARNING]
> **The In-Game Combat Power Trap:** Passive Final Damage from Quanah Equipment Skills is **omitted from the displayed Combat Power (CP) number**. Upgrading from a high-star placeholder to a lower-star 3L armor piece or equipping a Prismatic Jewel can drop displayed CP while dramatically increasing actual damage. The calculator therefore uses true computed FD%—never raw CP—as its optimization objective.

### Jewels, Sockets & Dust Economy
Every dropped Libae armor piece rolls **1 to 3 open sockets** (at most **1 Prismatic**; remaining sockets are locked with a padlock). Each Jewel rolls **2 stat/skill lines** from its color pool:

| Stat / Line | Red | Green | Blue | Purple | Gray | Prismatic | Values (Lv. 1 / 2 / 3 / 4 / 5) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **STR** | ✓ | ✓ | – | – | ✓ | ✓ | `+50 / +100 / +150 / +200 / +300` |
| **DEX** | ✓ | ✓ | – | ✓ | ✓ | ✓ | `+50 / +100 / +150 / +200 / +300` |
| **INT** | – | – | ✓ | – | – | ✓ | `+50 / +100 / +150 / +200 / +300` |
| **LUK** | – | – | ✓ | ✓ | – | ✓ | `+50 / +100 / +150 / +200 / +300` |
| **Max HP / Max MP** | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | `+1,000 / +2,000 / +3,000 / +4,000 / +6,000` |
| **Attack Power (ATT)** | ✓ | ✓ | – | ✓ | ✓ | ✓ | `+10 / +20 / +30 / +40 / +60` |
| **Magic ATT (MATT)** | – | – | ✓ | – | – | ✓ | `+10 / +20 / +30 / +40 / +60` |
| **Equip Skill Level (`+1..+5`)** | – | – | – | – | – | ✓ | `+1 / +2 / +3 / +4 / +5` *(Requires skill already 3/3 on equipped base armor)* |

- **Socket Asymmetry & `%Stat` Scaling:** Because **Blue** is the *only* colored jewel providing `INT` and `MATT`, mages require `Prismatic + Blue + Blue` sockets for optimal stat scaling, whereas our Quanah character **Erel Light** (`STR`/`DEX`) uses `Red/Green/Gray` sockets (**Angelic Buster** is modeled separately for GMS Heroic/Reboot rather than Quanah). Flat stats on Colored/Prismatic Jewels (`+50..+300`) are modeled as **`affectedByStatPct: true` by default** (confirmed consistent with Quanah player testing and CP inflation), with an override toggle in settings.
- **Jewel Upgrade Copy Costs & Dust Conversion:**

| Level / Action | Colored Jewel (Copies / Dust) | Prismatic Jewel (Copies / Dust) |
| :--- | :--- | :--- |
| **Lv. 1 → Lv. 2** | `5` copies (`5` total) | `2` copies (`2` total) |
| **Lv. 2 → Lv. 3** | `9` copies (`14` total) | `3` copies (`5` total) |
| **Lv. 3 → Lv. 4** | `18` copies (`32` total) | `4` copies (`9` total) |
| **Lv. 4 → Lv. 5** | `33` copies (`65` total) | `6` copies (`15` total) |
| **Dismantle (Loose Lv. 1)** | `125` Dust | `750` Dust |
| **Dismantle (Socketed)** | `125 × copies + 100` (`225 / 850 / 1,975 / 4,225 / 8,350`) | `750 × copies + 100` (`850 / 2,350 / 4,600 / 7,600 / 12,100`) |
| **Dust Exchange Shop** | `500` Dust *(Cap: `30,000` Dust held)* | `3,000` Dust *(Cap: `30,000` Dust held)* |

### Orbs, Inspector's Mapae, Holograms & World Modifiers
- **Orbs (`1,200` Bytes in Byte Shop, or Proving Fields / Battlesim drops):** Transfer all 3 Equipment Skills from a donor Libae piece onto a same-slot recipient Libae piece, **preserving the recipient's sockets, Star Force, Potential, and Bonus Stats**.
- **Inspector's Mapae & Mapae Fragments:** Permanent potential-able badge from Hard/Extreme Black Mage. Enhanced up to `22★` and cubed using **Mapae Fragments** (never QC). Transferable once within account after World Leap (no further Star Force or main Potential/cube upgrades afterward; booms restore via an NPC fodder quest).
- **Hologram Accessories:** Temporary pre-enhanced Pitched Boss items (`[Hologram] Berserked`, `Magic Eyepatch`, `Commanding Force Earring`, `Source of Suffering`, `Dreamy Belt`, `Genesis Badge`, `Endless Terror`, `Total Control`). Tagged `temporary: true` so the optimizer **never recommends investing QC** into them and flags upcoming expiry gaps.
- **Quanah World Buff, Mapae Modules & Dimensional Skills:**
  - **Quanah Special Buff (Always Active):** `+80 ATT/MATT`, `+150% Normal Monster Dmg`, `+70% Boss Dmg`, `+70% IED`, `+30% Crit Rate`, `+40% Crit Dmg`, `+100 All Stat`, `+5,000 Max HP/MP`, `-5% Cooldown`, `+20% Meso/Drop`.
  - **Mapae Modules (Permanent Across Deaths):** Power Module milestones (`Lv. 10: +18% ATT/MATT`, `Lv. 20: +12% Crit Dmg`, `Lv. 30: -2s Cooldown`), Survival Module, and Efficiency Module (`+30% EXP/Meso/Drop`).
  - **Dimensional Skills (Up to 5 Slots, Ranks 1–5, Lv. 1–10):** Active skills + `Inspector Acumen` passives (reset upon death unless locked via Skill Inheritance at Inspector Lv. 50/80/100).

### Dual Optimization Objectives
Users can toggle between three optimization lenses (**Mode A is the P0 default**):
1. **Mode A — In-Quanah Combat Efficiency (P0 Default):** Maximize FD% per farming hour inside Quanah to clear higher Battlesim floors, solo/party Quanah bosses, and one-shot Proving Fields `3-2 / 3-3`.
2. **Mode B — Post-World-Leap Transfer Value:** Prioritize QC and Mapae Fragments solely on permanent transferable assets (**Inspector's Mapae**, **Eternals**, **Pitched Boss**, **WSE**) ahead of the March 9, 2027 World Leap.
3. **Mode C — Weighted Hybrid:** Score each upgrade by $\text{Score} = \Delta \text{FD}_{\text{Quanah}} \cdot (1 + w_{\text{leap}} \cdot \mathbb{I}[\text{Transferable}])$, smoothly shifting priority as Leap approaches.

---

## 4. System Architecture & Monorepo Design

The application runs **100% locally inside the user's browser** with zero backend image processing. Even if hosted on static storage (e.g., GitHub Pages or local `vite preview`), captured frames never leave client memory.

```mermaid
flowchart TD
    subgraph Capture["Passive Capture Layer (Zero Anti-Cheat Risk)"]
        T1["Tier 1: Browser getDisplayMedia Window Share"]
        T2["Tier 2: Offline Video or Screenshot File Drop"]
        T3["Tier 3: Secondary Device HDMI Capture via getUserMedia"]
    end

    subgraph Worker["Web Worker CV & OCR Pipeline (Local WASM)"]
        SAM["Adaptive Sampler & Tooltip ROI Detector"]
        STB["Stability Gate (Frame Diff below Epsilon)"]
        SEG["Color-Channel Semantic Segmenter (Stars / Cyan / Lime / Purple / Jewels)"]
        REC["Hybrid Recognizer (Pixel-Font Templates + WASM OCR + Temporal Voting)"]
        VAL["Domain Lexicon & Checksum Validator"]
    end

    subgraph State["Local Character State Store"]
        IDB["IndexedDB + JSON Import/Export + Incremental Slot Diff"]
        CONF["Guided Checklist & Confidence Review UI"]
    end

    subgraph Engines["Pure TypeScript Calculation Core (Server-Agnostic)"]
        RDATA["rate-data: Versioned KMS / GMS / Quanah JSON Tables"]
        PROB["prob-core: Star Force Markov/DP + Cubing & Flame Combinatorics"]
        DMG["damage-core: True FD% Engine + Baseline Calibration"]
        QRULES["quanah-rules: 18/18 Skill & Orb Solver + Jewels/Dust + QC/Mapae Costs"]
        HRULES["heroic-rules: GMS Reboot Mesos + Glowing/Bright Cubes + Flames"]
        OPT["optimizer: Candidate Generator + Farming-Hour Ranker + Budget Roadmap"]
    end

    UI["apps/web: React + Vite Dashboard (Upgrade Queue, 18/18 Solver, Roadmap)"]

    T1 --> SAM
    T2 --> SAM
    T3 --> SAM
    SAM --> STB --> SEG --> REC --> VAL --> CONF --> IDB
    RDATA --> PROB
    RDATA --> QRULES
    RDATA --> HRULES
    PROB --> OPT
    DMG --> OPT
    QRULES --> OPT
    HRULES --> OPT
    IDB --> DMG
    IDB --> OPT
    OPT --> UI
```

### Proposed Monorepo Structure

```text
maple-quanah-calc/
├── package.json                    # pnpm workspaces + strict TypeScript config
├── DESIGN.md                       # Architecture & math specification
├── packages/
│   ├── rate-data/                  # Versioned JSON probability & Quanah reference datasets
│   │   ├── kms/                    # KMS official cube lines, flames, 30★ SF rates
│   │   ├── gms-heroic/             # GMS Glowing/Bright cube tier-up overrides, meso costs
│   │   └── quanah/                 # QC & Mapae SF tables, Jewels, Hologram skills, Mapae Modules
│   ├── prob-core/                  # Server-agnostic Markov SF, DP Mode policy, Monte Carlo, Cubing, Flames
│   ├── damage-core/                # MapleStory damage & FD% engine, job scaling, baseline calibration
│   ├── quanah-rules/               # Quanah ServerRuleset, 18/18 & Orb solver, Jewel/Dust optimizer
│   ├── heroic-rules/               # GMS Heroic ServerRuleset (proving multi-server reusability)
│   └── optimizer/                  # Candidate enumeration, multi-currency / hour efficiency, budget roadmap
├── apps/
│   └── web/                        # Static Vite + React + TypeScript UI
│       ├── src/capture/            # getDisplayMedia, video/image drop, Web Worker CV/OCR pipeline
│       ├── src/state/              # IndexedDB persistence, character JSON schema, manual editor
│       └── src/ui/                 # Guided scanner, gear inspector, upgrade ranker, 18/18 solver
└── tests/
    ├── cross-validation/           # Automated checks vs. masonym.dev/quanah & mesu.live numbers
    └── cv-golden/                  # Recorded tooltip/stat-window golden frames (1080p/1440p)
```

---

## 5. Stream-to-State Computer Vision & Parsing Pipeline

Instead of forcing users to enter 20 items manually, the user initiates a passive browser window share (or drops a recorded clip), opens MapleStory's Character Info (`Stat`), Equipment (`E`), and `Enhance → Jewels` tabs, and manually sweeps their mouse across their gear for ~20–30 seconds.

```mermaid
sequenceDiagram
    actor User
    participant MS as MapleStory Window (Untouched)
    participant Cap as Browser getDisplayMedia Capture
    participant CV as CV/OCR Web Worker (Local)
    participant UI as Guided Checklist & State Store

    User->>Cap: Share MapleStory window (read-only DWM stream)
    User->>MS: Open Stat Window (human input)
    Cap->>CV: Frame sampled at 2 FPS -> ROI matched
    CV->>UI: Parse Main/Sub Stat, ATT, Boss%, IED%, CritDmg%, Combat Power
    UI-->>User: Audio chime / status badge ("Stats Captured")

    loop Manual Hover Sweep across Gear & Inventory 3L Keepers
        User->>MS: Hover Equipment / Jewel Socket / Bag Keeper (~150ms dwell)
        Cap->>CV: Active motion detected -> sample at 8-10 FPS
        CV->>CV: Stability Gate (2 frames within diff threshold)
        CV->>CV: Color-Channel Segmentation + Template Match + WASM OCR
        CV->>CV: Checksum & Level-Bracket Validation
        CV-->>UI: Upsert slot/inventory item + confidence score
        UI-->>User: Chime + live checklist turns Green ("Hat 22★ 3L EU captured")
    end

    User->>Cap: Stop sharing (or close game)
    UI->>UI: Run Baseline Calibration & Optimizer
```

### Pipeline Stages & Engineering Details

1. **Adaptive Frame Capture & Stability Gate:**
   - Captures via `HTMLVideoElement` → `OffscreenCanvas` at **2 FPS** when idle and **8–10 FPS** when pixel motion is detected around the cursor/tooltip region.
   - **Stability Gate:** Computes a fast perceptual L1 pixel diff over the detected tooltip bounding box. Only when 2 consecutive frames satisfy $\Delta < \varepsilon$ (~150ms human hover dwell) is the frame promoted to segmentation and OCR, eliminating fade-in animations and mid-hover motion blur.

2. **Resolution & DPI Normalization:**
   - Supports `1366×768`, `1920×1080`, `2560×1440` (windowed or borderless) and Windows DPI scaling (`100%`, `125%`, `150%`).
   - Rather than hard-coding absolute pixel coordinates, the detector locates MapleStory's high-contrast dark-translucent tooltip frame (`alpha` border + rounded corner signature) and estimates the font scale factor $k \in \{1.0, 1.25, 1.5\}$ directly from the star header height.

3. **Color-Channel Semantic Segmentation (Primary Accuracy Multiplier):**
   MapleStory renders tooltip sections using deterministic RGB/HSV colors. Segmenting channels *before* recognition prevents numbers from bleeding together:
   - **Gold / Blue Stars (Header):** Connected-component star icon template matching counts `0–30★` accurately, including multi-row `25–30★` layouts.
   - **White / Cyan / Lime Stat Lines (`STR : +162 (+112 +50)`):** Separates **Base** (White), **Star Force / Scrolls** (Cyan), and **Bonus Stat / Flame** (Lime) by RGB channel mask so each component is parsed independently.
   - **Purple Lines (Quanah Equipment Skills):** Isolated via purple/magenta hue mask and fuzzy-matched (Levenshtein / Jaro-Winkler) against the closed 18-skill Quanah dictionary (`White Hole`, `Dimensional Leap`, `[Hologram] Registry`, etc.)—guaranteeing near-100% skill name accuracy even on compressed streams.
   - **Potential Tier Badge & 3 Lines:** Identifies the Potential header icon color (`Rare` Blue, `Epic` Purple, `Unique` Gold, `Legendary` Green) and crops the 3 lines beneath.
   - **Jewel Sockets (`Enhance → Jewels` or Item Tooltip):** HSV hue + saturation classifier distinguishes `Red`, `Green`, `Blue`, `Purple`, `Gray`, `Prismatic` (high multi-hue variance), and `Locked` (padlock icon template), followed by Lv. `1–5` badge OCR and the 2 jewel stat/skill lines.
   - **Red / Orange Expiry Timestamp:** Automatically detects `Available until ...` / duration text to flag temporary `[Hologram]` accessories.

4. **Hybrid Recognition Engine & Temporal Voting:**
   - **Bitmap / Pixel-Font Template Matcher (`<5 ms`):** Normalized cross-correlation against MapleStory's crisp UI bitmap numerals (`0–9`, `+`, `-`, `%`, `,`, `:`) and common stat tokens (`STR`, `DEX`, `INT`, `LUK`, `All Stats`, `Max HP`, `Attack Power`, `Magic ATT`).
   - **WASM OCR (`ONNX Runtime Web` PP-OCRv4 or `Tesseract.js`):** Runs strictly inside a Web Worker with character whitelists for item names, Potential descriptions, and Dimensional Skills.
   - **Multi-Frame Temporal Voting:** Averages/votes character predictions across 2–3 stable frames to defeat video compression noise in Tier 2 clips and Tier 3 HDMI captures.

5. **Domain Validation & Human-in-the-Loop UX:**
   - **Hard Invariant Checksums:** Enforces $\text{Displayed Total} = \text{Base} + \text{SF} + \text{Flame}$ on every stat line; validates Potential percentages against the item's level tier (e.g., Lv. 160+ `13%/10%` vs. Lv. 150 `12%/9%`); flags missing equipment slots or anomalous Stat Window deltas.
   - **Guided Capture Checklist & Confidence UI:** Displays a 20-slot equipment matrix + inventory 3L tray with optional Web Audio API confirmation chimes (`"Hat captured"`), color-coded confidence badges (**Green** $\ge 0.95$, **Amber** $0.75\text{–}0.95$, **Red** $< 0.75$) with 1-click inline overrides, and **Incremental Update Mode** (re-hover only modified slots in later sessions).

---

## 6. Reusable Probability & Enhancement Library (`@maple-opt/prob-core`)

To ensure this library directly powers both Quanah today and a future GMS Heroic (Reboot) optimizer, all probability math operates against a **pluggable `ServerRuleset` interface** paired with explicit **rate provenance metadata**.

### Pluggable `ServerRuleset` & Data Provenance Schema

```typescript
export type RateSource =
  | 'kms-official'        // maplestory.nexon.com/Guide/OtherProbability & Nexon Open API
  | 'gms-empirical'       // Community-aggregated GMS rates (e.g., Bright/Glowing tier-up)
  | 'quanah-community'    // Verified Quanah data (masonym.dev/quanah, quanah.wiki)
  | 'user-override';      // Custom user calibration / event override

export interface RateProvenance {
  source: RateSource;
  referenceUrl?: string;
  patchVersion: string;
  updatedAt: string;
  notes?: string;
}

export interface ServerRuleset {
  id: 'gms-quanah' | 'gms-heroic';
  currencyUnit: 'quanah_crystal' | 'meso';
  starForce: {
    maxStarsByCategory: (item: EquipItem) => number;
    baseAttemptCost: (itemLevel: number, star: number, item: EquipItem) => number;
    ratesAtStar: (star: number, mode: EnhancementMode, options: SfEventOptions) => StarStepRates;
    traceStarOnBoom: (star: number) => number;
    supportsSunnySundayDiscount: boolean;
  };
  potential: {
    resetCost: (tier: PotentialTier, cubeType: CubeType, item: EquipItem) => number;
    tierUpRate: (fromTier: PotentialTier, cubeType: CubeType, miracleTime: boolean) => number;
    primeRates: (cubeType: CubeType) => [number, number, number]; // [L1, L2, L3]
    linePool: (slot: EquipSlot, levelBracket: number, tier: PotentialTier) => PotentialOption[];
    provenance: RateProvenance;
  };
  bonusStats: {
    rerollCost: (item: EquipItem, flameType: FlameType) => number;
    tierWeights: (flameType: FlameType, isFlameAdvantaged: boolean) => number[]; // Tiers 1..7
    provenance: RateProvenance;
  };
}
```

### Authoritative Data Sources Cross-Referenced
- **KMS Official Probability Guides & `mesu.live`:** Potential line appearance weights, prime line rates, duplicate line restrictions (max 2 Boss/IED/Invincible lines, etc.), and Bonus Stat (`gameAddOption`) tier distributions from `maplestory.nexon.com/Guide/OtherProbability` and `mesu.live`.
- **`masonym.dev/quanah` & `masonym.dev/quanah/calculators`:** Exact Quanah Crystal & Mapae Fragment Star Force cost tables, Enhancement Mode multipliers, Jewel copy/Dust tables, Mapae Modules, and per-class Hologram skill damage tables.
- **GMS Community Empirical Tables:** Glowing/Bright Cube tier-up rates (explicitly marked `gms-empirical` and user-overridable in settings).

### 1. Star Force Engine (Exact Markov Chain + DP Mode Policy + Monte Carlo)
- **Exact Absorbing Markov Chain:** Let $s \in \{0, 1, \dots, T-1\}$ denote transient star states and $T$ the absorbing target star. Under GMS v.271+ (Sept 2026) post-revamp Star Force rules, Star Catching is permanently baked in (`1.05×` base success with proportional boom scaling: `15–16★`: `31.5% / 2.055%`, `17–18★`: `15.75% / 6.74%`, `19★`: `15.75% / 8.425%`, `20★`: `31.5% / 10.275%`, `21★`: `15.75% / 12.6375%`), failures keep the item at $s$ (`p_stay = 1 - p_succ - p_boom`), and destruction drops the item to trace state $b(s)$ (`12★` for `15–19★`, `15★` for `20★`, `17★` for `21★`, `19★` for `22★`, `20★` for `23–29★`). Solving the linear system:
  $$(I - Q)\,\mathbf{E}_{\text{cost}} = \mathbf{c}, \qquad (I - Q)\,\mathbf{E}_{\text{booms}} = \mathbf{d}$$
  yields exact analytical $\mathbb{E}[\text{Cost}]$ and $\mathbb{E}[\text{Booms}]$ in $O(T^3)$ time ($T \le 30$, `< 0.1 ms`).
- **v.269 Enhancement Mode DP Optimization (`15★–21★`):** For each star $s \in \{15, \dots, 21\}$, the player can pick Mode $m \in \{1, 2, 3, 4\}$ (`15–17★`: `1.5×/2.25×/3.0×` Safeguard; `18–21★`: `2.0×/3.5×/6.5×` No-Boom). Given a **spare replacement value** $V_{\text{spare}}$ (expressed in QC, mesos, or farming hours—low for abundant Libae drops/Mapae fodder, high for Eternals/Pitched Boss), Dynamic Programming selects the optimal per-star mode $m^*(s)$ minimizing generalized expected cost:
  $$J(s) = \min_{m \in \mathcal{M}(s)} \left[ c(s,m) + V_{\text{spare}} \cdot p_{\text{boom}}(s,m) + p_{\text{succ}}(s,m) J(s+1) + p_{\text{stay}}(s,m) J(s) + p_{\text{boom}}(s,m) J(b(s)) \right]$$
- **Vectorized Monte Carlo Risk Engine:** Runs 10,000 simulations in `< 20 ms` inside a Web Worker to output `P50` (median), `P75`, `P90`, `P99` cost bounds, and `P(0 booms)`.
- **Reference Benchmark Check:** For Lv. 200 gear `0★ → 22★` in Mode 1, the Quanah engine matches `masonym.dev/quanah/calculators` (`15,235` average QC, `7.38` average booms, `202` average attempts, `11.1%` 0-boom probability, plus all 5 protected preset policies).

### 2. Potential / Cubing Engine (Exact Joint 3-Line Combinatorics)
- **Two-Stage Decomposition:**
  1. *Rank-Up Cost:* Exact geometric/Markov expectation using tier-up probability $p_{\text{up}}$ (Quanah QC Potential Reset = flat **`20 QC / roll`** using GMS Bright Cube empirical tier-up rates `15% / 12% / 4.76%`, supporting Miracle Time 2× and KMS pity stack ruleset flags).
  2. *Line Rolling at Target Tier:* Line 1 is guaranteed prime; Lines 2 and 3 roll prime with probabilities `[1.0, 0.20, 0.05]` for Quanah / Bright / KMS Black (`[1.0, 0.10, 0.01]` for Glowing). KMS official line pools and duplicate line constraints (max 2 Boss Damage, 2 IED, or 2 Invincibility lines; 1 Decent Skill; conditional Drop/Meso exclusions) are enforced sequentially by renormalizing the remaining pool after each line.
- **Exact FD%-Threshold Probability (Beyond Static Presets):** Because each `(slot, tier)` pool contains $K \approx 15\text{–}25$ distinct options, we enumerate all valid ordered triples $(l_1, l_2, l_3)$ ($O(K^3) \le 15{,}625$ states, `< 3 ms`) to compute the exact probability of beating the item's current FD contribution by $\Delta$:
  $$P_{\text{roll}}(\Delta) = \sum_{(l_1,l_2,l_3) \in \mathcal{V}} \Pr(l_1,l_2,l_3) \cdot \mathbb{I}\!\left[\Delta\text{FD}(l_1,l_2,l_3) \ge \Delta\right], \qquad \mathbb{E}[\text{Cost}] = \frac{c_{\text{roll}}}{P_{\text{roll}}(\Delta)}$$
- Automatically constructs the **Pareto frontier** of $(\mathbb{E}[\text{Cost}], \Delta\text{FD}\%)$ across all achievable triples—surfacing non-obvious intermediate wins (e.g., `2L Stat + 1L AllStat` or `-2s CDR + 2L Stat` on Hat).

### 3. Bonus Stats (Flames) Engine (Exact Combinatorial Distribution)
- Models **Flame-Advantaged** gear (4 distinct stat lines sampled uniformly from $\binom{N}{4}$ options, Eternal Flame tier weights **`T4: 29% / T5: 45% / T6: 25% / T7: 1%`** for Quanah/Eternal/Black vs. `T3–T6` for Powerful) and **Non-Advantaged** gear (1–4 lines, tiers `T2–T5` for Eternal vs. `T1–T4` for Powerful).
- Computes exact $P(\text{FD}(\text{flame}) \ge \text{FD}_{\text{current}} + \Delta)$ via exact subset dynamic programming over `(lineCount, quantizedScore)` and expected cost (`10 QC / roll` in Quanah; Rebirth Flame cost in Heroic) in `< 5 ms`.

### 4. Quanah-Specific Engines (`@maple-opt/quanah-rules`)
- **18/18 Equipment Skill & Orb Transfer Solver:**
  - Given the user's equipped armor + scanned bag 3L pieces across the 6 armor slots and a build target (`EU 18/18`, `China 18/18`, `5-Job`, or custom FD weights), runs an exact branch-and-bound solver over candidate 6-piece combinations.
  - Jointly optimizes **base skill satisfaction**, **open Prismatic/class-compatible sockets**, **current Star Force/Potential sunk cost**, and **Orb transfer costs** (`1,200` Bytes per Orb)—flagging exact `"One Drop Finishes It"` gaps and telling the user when an Orb transfer onto a 3-socket base beats waiting for another raw drop.
- **Jewel & Dust Optimizer:**
  - Tracks owned loose/socketed Jewels and Dust (up to `30,000` cap). Computes exact copies/Dust needed per level (`5/9/18/33` color, `2/3/4/6` Prismatic) and evaluates marginal FD% per Dust / Farming Hour—strictly blocking Prismatic skill bonuses unless the target Equipment Skill is `3/3` on equipped base armor.

---

## 7. Damage Formula & Progression Optimizer (`@maple-opt/damage-core` & `@maple-opt/optimizer`)

### True Final Damage & Combat Context Model
The damage engine computes relative DPS across configurable combat contexts (**Bossing 300%/380% PDR**, **Battlesim**, and **Proving Fields Mobbing 0% PDR**):

$$\text{Stat}_{\text{eff}} = \left(4 \cdot S_{\text{primary}} + S_{\text{secondary}} + S_{\text{tertiary}}\right)$$

where each stat component cleanly separates `%Stat`-scaled values from flat unaffected sources (Symbols, Inner Ability, Hyper Stat, Legion Blocks):

$$S_{\text{total}} = \left\lfloor S_{\text{scaled}} \cdot \left(1 + \frac{\%\text{Stat}}{100}\right) \right\rfloor + S_{\text{unaffected}}$$

> [!NOTE]
> Multi-class backend support is built into `@maple-opt/rate-data` (`CLASS_REGISTRY`), covering our **Quanah World** profile **Erel Light** (`SHINE Warrior`, `STR`/`DEX`, `Gram 1.49×`, `Keir`, usable sockets `Red/Green/Gray`), our primary **GMS Heroic (Reboot)** profile **Angelic Buster** (`Nova Pirate`, `DEX`/`STR`, `Soul Shooter 1.70×`, `Soul Ring` with MP-excluded potential), all standard archetypes, and special scalers (**Demon Avenger**, **Xenon**, **Dual Blade / Shadower / Cadena**), alongside per-class **Cooldown Reduction (`-2s / -4s` Hat) FD equivalence** tables.

Total relative damage multiplier is evaluated as:

$$\text{DPS}_{\text{rel}} = \text{Stat}_{\text{eff}} \times \left\lfloor \text{ATT}_{\text{base}} \cdot \left(1 + \frac{\%\text{ATT}}{100}\right) \right\rfloor \times \left(1 + \frac{\text{Dmg}\% + \text{ContextDmg}\%}{100}\right) \times \left(1.35 + \frac{\text{CritDmg}\%}{100}\right) \times \text{IEDMult}(\text{PDR}) \times \prod_{i} \left(1 + \frac{\text{FD}_i}{100}\right)$$

where:
- $\text{ContextDmg}\% = \text{Boss}\%$ (Bossing) or $\text{NormalMonsterDmg}\%$ (Proving Fields).
- $\text{IEDMult}(\text{PDR}) = \max\left(0,\, 1 - \frac{\text{PDR}}{100} \cdot \prod_k (1 - \text{ied}_k)\right)$.
- $\prod_i (1 + \text{FD}_i / 100)$ explicitly incorporates **Quanah hidden passive FD** (`White Hole`, `Dimensional Leap`, `[Hologram] Registry`, and passive FD from stat enhancement skills).
- An optional **Hologram Proc DPS** sub-model adds expected proc damage from active job Hologram skills (`70%` proc / `35%` chain proc) using official per-class skill % tables.

### Baseline Calibration & Sanity Reconciliation
Because temporary buffs, Guild Noblesse skills, Familiar lines, or Legion/Link specifics may vary during capture, the damage engine compares its sum-of-parts stat totals against the user's scanned **Stat Window**:
1. Computes exact deltas (`ΔStat`, `Δ%Stat`, `ΔATT`, `ΔBoss%`, `ΔCritDmg%`, `ΔIED%`).
2. Stores any unexplained delta as an explicit **Calibration Baseline Offset** (`baselineOffset`) so marginal derivatives (`1% ATT ≈ ? Stat`, `1% Crit Dmg ≈ ? Stat`, `1% Boss ≈ ? Stat`, `1% IED ≈ ? Stat`) are calibrated to the player's true combat state.

### Candidate Upgrade Enumeration, Ranking & Budget Roadmap
For every equipped or staged item, `@maple-opt/optimizer` enumerates feasible next-step upgrades:
- **Star Force:** `+1★` and milestone steps (`17★`, `18★`, `20★`, `21★`, `22★`, and `23★–30★` for Libae), selecting optimal Enhancement Mode $m^*(s)$ given spares owned/farmed.
- **Potential:** Pareto-optimal FD thresholds at current/next tier (`Epic → Unique → Legendary`, plus `2L / Fake 3L / Real 3L / Double Prime`).
- **Bonus Stats (Flames):** Pareto-optimal FD score upgrades (`10 QC / roll` or Rebirth Flame).
- **Jewels & Orbs:** Socketing open slots, upgrading existing Color/Prismatic jewels, and Orb-transferring 3L sets onto better sockets.
- **Inspector's Mapae:** Star Force and Potential upgrades priced strictly in **Mapae Fragments**.

**Unified Efficiency Ranking:**

$$\text{Efficiency} = \frac{\Delta \text{FD}\%}{\mathbb{E}[\text{Cost}]}$$

Users can sort by:
- **`FD% per Farming Hour`** *(default unified metric — converts QC, Mapae Fragments, Dust, Orbs, and Boss Spares into hours using configurable farm rates, e.g., `7,500 QC/hr`, `60 Mapae Frags/hr`)*
- **`FD% per 1,000 QC`** *(pure Quanah Crystal ROI)*
- **`FD% per Mapae Fragment`** *(Inspector's Mapae track)*
- **`FD% per 1B Meso`** *(GMS Heroic / Reboot mode)*

Each ranked row surfaces: `Rank | Item & Upgrade | ΔFD% | E[Cost] | P50 / P90 Cost | E[Booms] | Spares (Owned/Needed) | Rec. Mode | Leap Retention`.

**Dynamic Multi-Step Budget Roadmap:** Given a currency budget or time horizon (e.g., *"Next 10 hours of 3-3 farming"* or *"50,000 QC"*), the planner performs greedy sequential selection—**recomputing the character's full stat vector and marginal FD% derivatives after every simulated upgrade** so diminishing returns (such as IED saturation or Boss% vs. ATT% balance) naturally steer the build path.

---

## 8. Verification & Validation Strategy

1. **Probability Cross-Validation Suite (`tests/cross-validation/`):**
   - **Star Force:** Assert analytical Markov outputs match `masonym.dev/quanah/calculators` benchmarks (e.g., Lv. 200 `0★ → 22★` Mode 1 = `15,235` QC, `7.38` booms, `202` attempts) and converge within `±1%` of 100,000-trial Monte Carlo simulations across all levels (`140–250`) and Modes (`1–4`).
   - **Potential & Flames:** Cross-check combinatorial expected rolls against `mesu.live` KMS reference calculators within `±0.1%`.
2. **Damage Formula Golden Fixtures:**
   - Unit tests verifying multiplicative IED stacking, `%Stat` vs. flat unaffected stat separation, special class formulas (DA, Xenon, DB), and Quanah hidden passive FD inclusion.
3. **CV / OCR Golden Dataset Tests (`tests/cv-golden/`):**
   - Curated test frames across `1920×1080` and `2560×1440` at `100%` / `125%` DPI targeting `>99%` numeric field accuracy and `100%` classification accuracy on Equipment Skills, Potential tier badges, and Jewel socket colors.
4. **Anti-Cheat / Security Audit Checklist:**
   - CI verification asserting zero native Node addons, zero OS process/input bindings, strict Content Security Policy (`connect-src 'self'` or `'none'` in offline build), and zero outbound transmission of captured media frames.

---

## 9. Phased Implementation Roadmap

| Phase | Scope | Key Deliverables |
| :--- | :--- | :--- |
| **Phase 1** | Core Math & Probability Libraries | `rate-data`, `prob-core`, `damage-core`, `quanah-rules`, `heroic-rules`, plus automated cross-validation tests against `masonym.dev` and `mesu.live`. |
| **Phase 2** | Optimizer Engine & Manual/JSON Web UI | `optimizer` package + React/Vite UI with manual/JSON character input, upgrade ROI table, 18/18 & Orb solver, Jewel/Dust planner, and budget roadmap. *(Immediately usable while CV is built.)* |
| **Phase 3** | Passive Browser Stream Capture & CV/OCR | `getDisplayMedia()` capture + Tier 2 offline video/image drop, Web Worker tooltip/Stat Window/Jewel parser, audio checklist, and inline confidence review UI. |
| **Phase 4** | Calibration, Multi-Res Hardening & Heroic Mode | Live-client rate/scaling adjustments, `1366×768`–`1440p` DPI edge cases, and full GMS Heroic (Reboot) calculator mode reusing `prob-core` and `damage-core`. |

---

## 10. Resolved Decisions & Calibrated Assumptions

All initial architectural and game-mechanic decisions have been confirmed for implementation:

1. **Capture Workflow (Tier 1 + Tier 2):** Ship both **Tier 1 (`getDisplayMedia` live window share)** for easiest daily usage and **Tier 2 (offline video/screenshot import)** for maximum robustness and zero co-residency, sharing 100% of the local Web Worker CV/OCR pipeline.
2. **Primary Optimization Lens:** Default P0 mode is **Mode A (In-Quanah Combat Efficiency)**, with 1-click UI toggles to **Mode B (Post-World-Leap Transfer Value)** and **Mode C (Weighted Hybrid)**.
3. **Target Characters, Display Setup & Multi-Class Backend:** Dedicated **Quanah World** profile is **Erel Light** (`STR`/`DEX`, `Gram 1.49×`, `Red/Green/Gray` jewel sockets) at **`1920×1080`**. Primary **GMS Heroic (Reboot)** profile is **Angelic Buster** (`DEX`/`STR`, `Soul Shooter 1.70×`, `Soul Ring`), backed by full multi-class `CLASS_REGISTRY` support for other Reboot mules.
4. **Quanah Potential & Bonus Stat Rules:** Potential resets cost a flat **`20 QC / roll`** using Bright Cube / KMS Black Cube line weights and prime chances (`100% / 20% / 5%`) with GMS empirical tier-up rates (`15% / 12% / 4.76%`). Bonus Stat resets cost **`10 QC / roll`** using Eternal Rebirth Flame tier weights (`T4: 29% / T5: 45% / T6: 25% / T7: 1%` on flame-advantaged items). Star Catching is modeled as permanently baked in (`1.05×` success, GMS v.271+).
5. **Quanah Jewel `%Stat` Scaling:** Colored and Prismatic Jewel flat stats (`+50..+300`) default to **`affectedByStatPct: true`** (multiplied by `%Stat`, consistent with observed Quanah CP/stat scaling), with an override toggle retained in settings.
