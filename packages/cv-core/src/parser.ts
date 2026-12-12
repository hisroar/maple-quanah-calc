import {
  CLASS_REGISTRY,
  QUANAH_EQUIP_SKILLS,
  QUANAH_LIBAE_SKILL_SLOTS,
  type EquipSlot,
  type PotentialStatKind,
  type PotentialTier,
  type QuanahEquipSkillId,
} from '@maple-opt/rate-data';
import type { StatMap } from '@maple-opt/damage-core';
import type { ObservedStatWindow, PotentialLineEntry } from '@maple-opt/optimizer';
import type {
  ConfidenceField,
  ConfidenceLevel,
  JewelSocketRead,
  ParsedStatWindow,
  ParsedTooltipItem,
} from './types.ts';

export function toConfidenceLevel(score: number): ConfidenceLevel {
  if (score >= 0.95) return 'green';
  if (score >= 0.75) return 'amber';
  return 'red';
}

export function makeConfidenceField<T>(
  value: T,
  confidence: number,
  notes?: string,
): ConfidenceField<T> {
  return {
    value,
    confidence,
    level: toConfidenceLevel(confidence),
    notes,
  };
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp = new Int32Array((m + 1) * (n + 1));
  for (let i = 0; i <= m; i++) dp[i * (n + 1)] = i;
  for (let j = 0; j <= n; j++) dp[j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i * (n + 1) + j] = Math.min(
        dp[(i - 1) * (n + 1) + j]! + 1,
        dp[i * (n + 1) + (j - 1)]! + 1,
        dp[(i - 1) * (n + 1) + (j - 1)]! + cost,
      );
    }
  }
  return dp[m * (n + 1) + n]!;
}

const SKILL_ALIASES: ReadonlyArray<{
  readonly id: QuanahEquipSkillId;
  readonly aliases: readonly string[];
}> = [
  { id: 'white_hole', aliases: ['white hole'] },
  { id: 'dimensional_leap', aliases: ['dimensional leap'] },
  {
    id: 'hologram_registry',
    aliases: ['[hologram] registry', 'hologram registry', 'registry'],
  },
  {
    id: 'hologram_att_matt',
    aliases: [
      '[hologram] attack power & magic att enhancement',
      'attack power & magic att enhancement',
      '[hologram] att enhancement',
      '[hologram] attack power',
    ],
  },
  {
    id: 'hologram_crit_dmg',
    aliases: [
      '[hologram] critical damage enhancement',
      'critical damage enhancement',
      '[hologram] crit damage enhancement',
      'crit damage enhancement',
    ],
  },
  {
    id: 'hologram_dmg',
    aliases: ['[hologram] damage enhancement', 'damage enhancement'],
  },
  {
    id: 'hologram_boss_dmg',
    aliases: [
      '[hologram] boss damage increase enhancement',
      'boss damage increase enhancement',
      '[hologram] boss damage enhancement',
    ],
  },
  {
    id: 'hologram_ied',
    aliases: [
      '[hologram] ignore defense enhancement',
      'ignore defense enhancement',
      '[hologram] ied enhancement',
    ],
  },
  {
    id: 'hologram_warrior',
    aliases: [
      QUANAH_EQUIP_SKILLS.hologram_warrior.name.toLowerCase(),
      '[hologram] warrior attack skill',
      'raging blow/worldreaver',
    ],
  },
  {
    id: 'hologram_magician',
    aliases: [
      QUANAH_EQUIP_SKILLS.hologram_magician.name.toLowerCase(),
      '[hologram] magician attack skill',
      'chain lightning/bolt barrage',
    ],
  },
  {
    id: 'hologram_bowman',
    aliases: [
      QUANAH_EQUIP_SKILLS.hologram_bowman.name.toLowerCase(),
      '[hologram] bowman attack skill',
      'snipe/ultimate snipe',
    ],
  },
  {
    id: 'hologram_thief',
    aliases: [
      QUANAH_EQUIP_SKILLS.hologram_thief.name.toLowerCase(),
      '[hologram] thief attack skill',
      'showdown/shurrikane',
    ],
  },
  {
    id: 'hologram_pirate',
    aliases: [
      QUANAH_EQUIP_SKILLS.hologram_pirate.name.toLowerCase(),
      '[hologram] pirate attack skill',
      'cannon barrage/max cannon rainbow',
    ],
  },
];

export function matchQuanahSkillName(
  rawText: string,
): { readonly skillId: QuanahEquipSkillId; readonly confidence: number } | null {
  const norm = rawText
    .toLowerCase()
    .replace(/(?:skill\s*)?lv\.?\s*[+\-«*~]*\d*/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (norm.length < 4) return null;

  if (
    /\b(?:scroll\s*enhancement|bonus\s*stats?|can'?t\s*enhance|enhancement\s*details|check\s+the\s+enhancement|star\s*force|set\s*effect|required\s*(?:job|level)|potential|soul\s*:|grants\s+\[|attack\s*speed|untradable|tradable|duration\s*:|interact\/harvest)\b/i.test(
      norm,
    )
  ) {
    return null;
  }

  let bestId: QuanahEquipSkillId | null = null;
  let bestScore = 0;

  for (const entry of SKILL_ALIASES) {
    for (const alias of entry.aliases) {
      if (norm === alias) {
        return { skillId: entry.id, confidence: 1.0 };
      }
      const dist = levenshtein(norm, alias);
      const maxLen = Math.max(norm.length, alias.length);
      const sim = 1 - dist / Math.max(1, maxLen);
      if (sim > bestScore) {
        bestScore = sim;
        bestId = entry.id;
      }
    }
  }

  // Slightly looser match only when string carries explicit skill prefix/keywords
  const looksLikeSkillLine =
    /h[o0]l[o0]gram|dim[ce]nsi[o0]nal|whit[ce]\s*h[o0]le|^\s*\[/i.test(norm);
  const threshold = looksLikeSkillLine ? 0.58 : 0.78;
  if (bestId && bestScore >= threshold) {
    return { skillId: bestId, confidence: bestScore };
  }
  return null;
}

export interface StatLineChecksumResult {
  readonly statKey: 'STR' | 'DEX' | 'INT' | 'LUK' | 'HP' | 'ATT' | 'MATT' | 'ALL_STAT_PCT';
  readonly total: number;
  readonly base: number;
  readonly sf: number;
  readonly flame: number;
  readonly confidence: number;
  readonly repaired: boolean;
  readonly checksumFailed: boolean;
}

const OCR_DIGIT_FIXES: Readonly<Record<string, string>> = {
  O: '0',
  o: '0',
  D: '0',
  I: '1',
  l: '1',
  '|': '1',
  Z: '2',
  S: '5',
  s: '5',
  B: '8',
};

function sanitizeIntToken(tok: string): number {
  const cleaned = tok
    .split('')
    .map((c) => OCR_DIGIT_FIXES[c] ?? c)
    .join('')
    .replace(/[^0-9-]/g, '');
  const val = Number.parseInt(cleaned, 10);
  return Number.isFinite(val) ? val : 0;
}

function generateSingleHomoglyphVariants(raw: string): string[] {
  const out = new Set<string>([raw]);
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    const fix = OCR_DIGIT_FIXES[ch];
    if (fix) {
      out.add(raw.slice(0, i) + fix + raw.slice(i + 1));
    }
    if (ch === '8') out.add(`${raw.slice(0, i)}0${raw.slice(i + 1)}`);
    if (ch === '0') out.add(`${raw.slice(0, i)}8${raw.slice(i + 1)}`);
    if (ch === '5') out.add(`${raw.slice(0, i)}6${raw.slice(i + 1)}`);
    if (ch === '6') out.add(`${raw.slice(0, i)}5${raw.slice(i + 1)}`);
  }
  return [...out];
}

export function parseStatLineWithChecksum(
  rawLine: string,
): StatLineChecksumResult | null {
  const norm = rawLine.replace(/,/g, '').trim();
  const match = norm.match(
    /^(STR|DEX|INT|LUK|Max\s*HP|HP|Attack Power|Magic ATT|ATT|MATT|A[lI1]{2}\s*Stats)\s*:?\s*\+?([0-9OolISZB]+)(%?)(?:\s*\(\s*\+?([0-9OolISZB]+%?)(?:\s*\+?([0-9OolISZB]+%?))?(?:\s*\+?([0-9OolISZB]+))?\s*\))?/i,
  );
  if (!match) return null;

  const rawLabel = match[1]!.toUpperCase();
  const isAllStats = /^A[LI1]{2}\s*STATS$/.test(rawLabel);
  const isPct = match[3] === '%' || isAllStats;
  let statKey: StatLineChecksumResult['statKey'] = 'STR';
  if (rawLabel === 'DEX') statKey = 'DEX';
  else if (rawLabel === 'INT') statKey = 'INT';
  else if (rawLabel === 'LUK') statKey = 'LUK';
  else if (rawLabel === 'HP' || /^MAX\s*HP$/.test(rawLabel)) statKey = 'HP';
  else if (rawLabel === 'ATTACK POWER' || rawLabel === 'ATT') statKey = 'ATT';
  else if (rawLabel === 'MAGIC ATT' || rawLabel === 'MATT') statKey = 'MATT';
  else if (isAllStats) statKey = 'ALL_STAT_PCT';

  const rawTotal = match[2]!;
  const p1 = match[4];
  const p2 = match[5];
  const p3 = match[6];

  if (isPct || !p1) {
    const val = sanitizeIntToken(rawTotal);
    const flameVal = p2
      ? sanitizeIntToken(p2)
      : p1
        ? sanitizeIntToken(p1)
        : 0;
    return {
      statKey,
      total: val,
      base: p1 ? 0 : val,
      sf: 0,
      flame: flameVal,
      confidence: 0.96,
      repaired: false,
      checksumFailed: false,
    };
  }

  const rawTotalClean = sanitizeIntToken(rawTotal);
  const v1 = sanitizeIntToken(p1);
  const v2 = p2 ? sanitizeIntToken(p2) : 0;
  const v3 = p3 ? sanitizeIntToken(p3) : 0;
  const hadPreCleanFix = /[OolISZB|]/.test(`${rawTotal}${p1}${p2 ?? ''}${p3 ?? ''}`);

  // Format A: (base +sf +flame) => 3 numbers
  if (p3) {
    if (rawTotalClean === v1 + v2 + v3) {
      return {
        statKey,
        total: rawTotalClean,
        base: v1,
        sf: v2,
        flame: v3,
        confidence: hadPreCleanFix ? 0.9 : 0.99,
        repaired: hadPreCleanFix,
        checksumFailed: false,
      };
    }

    for (const tv of generateSingleHomoglyphVariants(rawTotal)) {
      const tNum = Number.parseInt(tv, 10);
      if (!Number.isFinite(tNum)) continue;
      if (tNum === v1 + v2 + v3) {
        return {
          statKey,
          total: tNum,
          base: v1,
          sf: v2,
          flame: v3,
          confidence: 0.9,
          repaired: true,
          checksumFailed: false,
        };
      }
    }
    for (const p1v of generateSingleHomoglyphVariants(p1)) {
      const n1 = Number.parseInt(p1v, 10);
      if (Number.isFinite(n1) && rawTotalClean === n1 + v2 + v3) {
        return {
          statKey,
          total: rawTotalClean,
          base: n1,
          sf: v2,
          flame: v3,
          confidence: 0.9,
          repaired: true,
          checksumFailed: false,
        };
      }
    }
    for (const p2v of generateSingleHomoglyphVariants(p2!)) {
      const n2 = Number.parseInt(p2v, 10);
      if (Number.isFinite(n2) && rawTotalClean === v1 + n2 + v3) {
        return {
          statKey,
          total: rawTotalClean,
          base: v1,
          sf: n2,
          flame: v3,
          confidence: 0.9,
          repaired: true,
          checksumFailed: false,
        };
      }
    }
    for (const p3v of generateSingleHomoglyphVariants(p3)) {
      const n3 = Number.parseInt(p3v, 10);
      if (Number.isFinite(n3) && rawTotalClean === v1 + v2 + n3) {
        return {
          statKey,
          total: rawTotalClean,
          base: v1,
          sf: v2,
          flame: n3,
          confidence: 0.9,
          repaired: true,
          checksumFailed: false,
        };
      }
    }

    return {
      statKey,
      total: rawTotalClean,
      base: v1,
      sf: v2,
      flame: v3,
      confidence: 0.5,
      repaired: false,
      checksumFailed: true,
    };
  }

  // Format B: 2-part parenthetical.
  // Case B1: Real GMS (base +sf), e.g., Attack Power +85 (10 +75) or INT +65 (0 +65)
  if (rawTotalClean === v1 + v2) {
    if (v1 === 0) {
      return {
        statKey,
        total: rawTotalClean,
        base: 0,
        sf: 0,
        flame: v2,
        confidence: hadPreCleanFix ? 0.9 : 0.97,
        repaired: hadPreCleanFix,
        checksumFailed: false,
      };
    }
    return {
      statKey,
      total: rawTotalClean,
      base: v1,
      sf: v2,
      flame: 0,
      confidence: hadPreCleanFix ? 0.9 : 0.97,
      repaired: hadPreCleanFix,
      checksumFailed: false,
    };
  }

  // Case B2: Implicit base, total = base + p1(sf) + p2(flame)
  const baseDerived = Math.max(0, rawTotalClean - (v1 + v2));
  return {
    statKey,
    total: rawTotalClean,
    base: baseDerived,
    sf: v1,
    flame: v2,
    confidence: 0.95,
    repaired: false,
    checksumFailed: false,
  };
}

export interface ParsePotentialOptions {
  readonly potentialTier?: PotentialTier | 'none';
  readonly itemLevelReliable?: boolean;
  readonly lineTiers?: readonly PotentialTier[];
}

function getAllowedTiersForPotTier(
  tier: PotentialTier | 'none' | undefined,
): readonly PotentialTier[] {
  if (tier === 'legendary') return ['legendary', 'unique'];
  if (tier === 'unique') return ['unique', 'epic'];
  if (tier === 'epic') return ['epic', 'rare'];
  if (tier === 'rare') return ['rare'];
  return [];
}

function getAllowedValuesForTier(
  statKind: PotentialStatKind,
  tier: PotentialTier,
  highLv: boolean,
): readonly number[] {
  switch (statKind) {
    case 'strPct':
    case 'dexPct':
    case 'intPct':
    case 'lukPct':
    case 'hpPct':
    case 'attPct':
    case 'mattPct':
    case 'dmgPct':
      if (tier === 'legendary') return [highLv ? 13 : 12];
      if (tier === 'unique') return [highLv ? 10 : 9];
      if (tier === 'epic') return [highLv ? 7 : 6];
      return [highLv ? 4 : 3];
    case 'allStatPct':
      if (tier === 'legendary') return [highLv ? 10 : 9];
      if (tier === 'unique') return [highLv ? 7 : 6];
      if (tier === 'epic') return [highLv ? 4 : 3];
      return [highLv ? 2 : 1];
    case 'bossDmgPct':
      if (tier === 'legendary') return [40, 35, 30];
      if (tier === 'unique') return [30, 20];
      return [];
    case 'iedPct':
      if (tier === 'legendary') return [40, 35];
      if (tier === 'unique') return [30];
      return [15];
    case 'critDmgPct':
      return tier === 'legendary' ? [8] : [];
    case 'mesoPct':
    case 'dropPct':
      return tier === 'legendary' ? [20] : [];
    case 'critRatePct':
      if (tier === 'legendary') return [12];
      if (tier === 'unique') return [9];
      if (tier === 'epic') return [8];
      return [4];
    case 'cdrSec':
      return tier === 'legendary' ? [2, 1] : [];
    default:
      return [];
  }
}

const DIGIT_CONFUSION_COSTS: Readonly<Record<string, number>> = {
  '3:9': 0.15,
  '8:9': 0.2,
  '3:8': 0.2,
  '0:8': 0.2,
  '6:8': 0.2,
  '1:7': 0.2,
  '0:6': 0.25,
  '3:5': 0.25,
  '5:6': 0.25,
  '0:9': 0.3,
  '5:8': 0.3,
  '2:7': 0.35,
  '2:3': 0.35,
  '5:9': 0.35,
  '6:9': 0.35,
  '1:4': 0.35,
};

function digitConfusionCost(a: string, b: string): number {
  if (a === b) return 0;
  const key = a < b ? `${a}:${b}` : `${b}:${a}`;
  return DIGIT_CONFUSION_COSTS[key] ?? 0.9;
}

function ocrNumberDistance(observed: number, candidate: number): number {
  if (observed === candidate) return 0;
  const obsStr = String(observed);
  const candStr = String(candidate);
  if (obsStr.length === candStr.length) {
    let cost = 0;
    for (let i = 0; i < obsStr.length; i++) {
      cost += digitConfusionCost(obsStr[i]!, candStr[i]!);
    }
    return cost;
  }
  if (obsStr.length === 1 && candStr.length === 2 && candStr[0] === '1') {
    return 0.45 + digitConfusionCost(obsStr[0]!, candStr[1]!);
  }
  return 1.2 + Math.abs(observed - candidate) * 0.05;
}

export function formatCanonicalPotentialLabel(
  statKind: PotentialStatKind,
  value: number,
): string {
  switch (statKind) {
    case 'attPct':
      return `Attack Power +${value}%`;
    case 'mattPct':
      return `Magic ATT +${value}%`;
    case 'bossDmgPct':
      return `Boss Damage +${value}%`;
    case 'dmgPct':
      return `Damage +${value}%`;
    case 'iedPct':
      return `Ignore Enemy Defense +${value}%`;
    case 'critDmgPct':
      return `Critical Damage +${value}%`;
    case 'critRatePct':
      return `Critical Rate +${value}%`;
    case 'allStatPct':
      return `All Stats +${value}%`;
    case 'strPct':
      return `STR +${value}%`;
    case 'dexPct':
      return `DEX +${value}%`;
    case 'intPct':
      return `INT +${value}%`;
    case 'lukPct':
      return `LUK +${value}%`;
    case 'hpPct':
      return `Max HP +${value}%`;
    case 'mpPct':
      return `Max MP +${value}%`;
    case 'mesoPct':
      return `Mesos Obtained +${value}%`;
    case 'dropPct':
      return `Item Drop Rate +${value}%`;
    case 'cdrSec':
      return `Skill Cooldown -${value}s`;
    default:
      return `${statKind} +${value}`;
  }
}

const PCT_STAT_KINDS: ReadonlySet<PotentialStatKind> = new Set([
  'strPct',
  'dexPct',
  'intPct',
  'lukPct',
  'hpPct',
  'attPct',
  'mattPct',
  'dmgPct',
]);

export function parsePotentialLines(
  rawLines: readonly string[],
  itemLevel: number,
  options: ParsePotentialOptions = {},
): readonly ConfidenceField<PotentialLineEntry>[] {
  const rawParsed: Array<{ rawLineIdx: number; entry: PotentialLineEntry }> = [];
  const highLvDefault = itemLevel >= 160;
  const maxMainPct = highLvDefault ? 13 : 12;
  let rawPotLineIdx = 0;

  for (const raw of rawLines) {
    const trimmed = raw.trim();
    // Strip yellow/green bullet prefix OCR artifacts (=, @, ®, •, *, «, », etc.) first
    const line = trimmed.replace(/^[*•·▪\-=o©®@+~"'`«»]+\s*/i, '').trim();
    if (
      /\bBonus\s*Pot|\bBon\.?s\s*Pot|\bSoul\b|\bMagnificent\b|\bMurgoth\b|\bGrants\s+\[/i.test(
        line,
      ) ||
      /\bBonus\s*Pot|\bBon\.?s\s*Pot|\bSoul\b|\bMagnificent\b|\bMurgoth\b|\bGrants\s+\[/i.test(
        trimmed,
      )
    ) {
      break;
    }
    if (
      !line ||
      /^\[(?:Hologram|Murgoth|Magnificent)\b/i.test(line) ||
      /^Potential\b/i.test(line) ||
      (/(?:Legendary|Lependary|Lepzndary|Lagen|Unique|Epic|Rare|Foetal|Faental|Poten|Fokental|ng=nd)/i.test(
        line,
      ) &&
        !/\d+\s*%/.test(line))
    ) {
      continue;
    }

    const hasBullet = /^[*•·▪\-=o©®@+~"'`«»]/.test(trimmed);
    const isContinuation = !hasBullet && /^[a-z]/.test(trimmed);
    if (isContinuation) {
      continue;
    }
    if (rawPotLineIdx >= 3) {
      break;
    }

    let entry: PotentialLineEntry | null = null;
    const critDmg = line.match(/Critical Damage\s*:?\s*\+?(\d+)%/i);
    const cdr = line.match(/Cooldown.*?-\s*(\d+)\s*s/i);
    const boss = line.match(/Boss.*?Damage\s*:?\s*\+?(\d+)%/i);
    const ied = line.match(/(?:Ignore.*?Defense|IED)\s*:?\s*\+?(\d+)%/i);
    const matt = line.match(/Magic ATT\s*:?\s*\+?(\d+)%/i);
    const att = !matt ? line.match(/(?:Attack\s*P[ao]wer|ATT)\s*:?\s*\+?(\d+)%/i) : null;
    const dmg = !boss ? line.match(/Damage\s*:?\s*\+?(\d+)%/i) : null;
    const all = line.match(/All Stats?\s*:?\s*\+?(\d+)%/i);
    const meso = line.match(/(?:Mesos?|Mes[oa]s?)\s*(?:Obtained|Qbtained|0btained)\s*:?\s*\+?(\d+)%/i);
    const drop = line.match(/(?:[Il1\[\|]?tem\s*)?Drop(?:\s*Rate)?\s*:?\s*\+?(\d+)%/i);
    const critRate = line.match(/Critical Rate\s*:?\s*\+?(\d+)%/i);
    const mainStat = line.match(/(STR|DEX|INT|LUK|Max\s*HP|HP|Max\s*MP|MP)\s*:?\s*\+?(\d+)%/i);

    const makeEntry = (statKind: PotentialStatKind, value: number): PotentialLineEntry => ({
      statKind,
      value,
      label: formatCanonicalPotentialLabel(statKind, value),
    });

    if (critDmg) {
      entry = makeEntry('critDmgPct', Number(critDmg[1]));
    } else if (cdr) {
      entry = makeEntry('cdrSec', Number(cdr[1]));
    } else if (boss) {
      entry = makeEntry('bossDmgPct', Number(boss[1]));
    } else if (ied) {
      entry = makeEntry('iedPct', Number(ied[1]));
    } else if (matt) {
      entry = makeEntry('mattPct', Number(matt[1]));
    } else if (att) {
      entry = makeEntry('attPct', Number(att[1]));
    } else if (dmg) {
      entry = makeEntry('dmgPct', Number(dmg[1]));
    } else if (all) {
      entry = makeEntry('allStatPct', Number(all[1]));
    } else if (meso) {
      entry = makeEntry('mesoPct', Number(meso[1]));
    } else if (drop) {
      entry = makeEntry('dropPct', Number(drop[1]));
    } else if (critRate) {
      entry = makeEntry('critRatePct', Number(critRate[1]));
    } else if (mainStat) {
      const k = mainStat[1]!.toUpperCase();
      const v = Number(mainStat[2]);
      const statKind: PotentialStatKind =
        k === 'DEX'
          ? 'dexPct'
          : k === 'INT'
            ? 'intPct'
            : k === 'LUK'
              ? 'lukPct'
              : k.includes('MP')
                ? 'mpPct'
                : k.includes('HP')
                  ? 'hpPct'
                  : 'strPct';
      entry = makeEntry(statKind, v);
    }

    if (entry) {
      rawParsed.push({ rawLineIdx: rawPotLineIdx++, entry });
      if (rawParsed.length >= 3) {
        break;
      }
    } else if (rawParsed.length > 0 || /\d|%/.test(line)) {
      rawPotLineIdx++;
    }
  }

  const allowedTiers = getAllowedTiersForPotTier(options.potentialTier);
  const enableTierValidation =
    allowedTiers.length > 0 && (itemLevel >= 71 || options.itemLevelReliable === false);

  let activeBrackets: readonly boolean[] = [highLvDefault];
  if (enableTierValidation && options.itemLevelReliable === false) {
    let hasLowEvidence = false;
    let hasHighEvidence = false;
    for (const item of rawParsed) {
      if (!PCT_STAT_KINDS.has(item.entry.statKind)) continue;
      const v = item.entry.value;
      const inLow = allowedTiers.some((t) =>
        getAllowedValuesForTier(item.entry.statKind, t, false).includes(v),
      );
      const inHigh = allowedTiers.some((t) =>
        getAllowedValuesForTier(item.entry.statKind, t, true).includes(v),
      );
      if (inLow && !inHigh) hasLowEvidence = true;
      if (inHigh && !inLow) hasHighEvidence = true;
    }
    if (hasLowEvidence && !hasHighEvidence) activeBrackets = [false];
    else if (hasHighEvidence && !hasLowEvidence) activeBrackets = [true];
    else activeBrackets = [false, true];
  }

  const hasExactLineTiers = options.lineTiers && options.lineTiers.length === 3;
  const results: ConfidenceField<PotentialLineEntry>[] = [];

  for (const { rawLineIdx, entry } of rawParsed) {
    if (!enableTierValidation) {
      const plausible =
        entry.statKind === 'critDmgPct'
          ? entry.value === 8
          : entry.statKind === 'bossDmgPct' || entry.statKind === 'iedPct'
            ? [15, 20, 30, 35, 40].includes(entry.value)
            : entry.statKind === 'strPct' ||
                entry.statKind === 'dexPct' ||
                entry.statKind === 'intPct' ||
                entry.statKind === 'lukPct' ||
                entry.statKind === 'attPct' ||
                entry.statKind === 'mattPct'
              ? entry.value <= maxMainPct
              : true;

      results.push(makeConfidenceField(entry, plausible ? 0.97 : 0.72));
      continue;
    }

    const itemAllowedSet = new Set<number>();
    for (const tier of allowedTiers) {
      for (const highLv of activeBrackets) {
        for (const v of getAllowedValuesForTier(entry.statKind, tier, highLv)) {
          itemAllowedSet.add(v);
        }
      }
    }
    const itemAllowed = [...itemAllowedSet];

    const bulletTier = hasExactLineTiers ? options.lineTiers![rawLineIdx] : undefined;
    const lineAllowedSet = new Set<number>();
    if (bulletTier && allowedTiers.includes(bulletTier)) {
      for (const highLv of activeBrackets) {
        for (const v of getAllowedValuesForTier(entry.statKind, bulletTier, highLv)) {
          lineAllowedSet.add(v);
        }
      }
    }
    const lineAllowed = [...lineAllowedSet];

    if (itemAllowed.length === 0) {
      results.push(makeConfidenceField(entry, 0.97));
      continue;
    }

    if (itemAllowed.includes(entry.value)) {
      const lineMismatch =
        hasExactLineTiers &&
        lineAllowed.length > 0 &&
        !lineAllowed.includes(entry.value);
      results.push(makeConfidenceField(entry, lineMismatch ? 0.85 : 0.97));
      continue;
    }

    // Observed value is impossible for this tier/level -> auto-repair when unambiguous
    const candidates = lineAllowed.length > 0 ? lineAllowed : itemAllowed;
    const scored = candidates
      .map((val) => ({ val, cost: ocrNumberDistance(entry.value, val) }))
      .sort((a, b) => a.cost - b.cost);
    const best = scored[0]!;
    const second = scored[1];

    if (candidates.length === 1) {
      const repairedEntry: PotentialLineEntry = {
        ...entry,
        value: best.val,
        label: formatCanonicalPotentialLabel(entry.statKind, best.val),
      };
      results.push(
        makeConfidenceField(
          repairedEntry,
          0.88,
          `OCR read +${entry.value}; repaired to +${best.val} from tier rules`,
        ),
      );
    } else if (best.cost <= 0.5 && (!second || second.cost - best.cost >= 0.25)) {
      const repairedEntry: PotentialLineEntry = {
        ...entry,
        value: best.val,
        label: formatCanonicalPotentialLabel(entry.statKind, best.val),
      };
      results.push(
        makeConfidenceField(
          repairedEntry,
          0.86,
          `OCR read +${entry.value}; repaired to +${best.val} by visual similarity`,
        ),
      );
    } else {
      results.push(
        makeConfidenceField(
          entry,
          0.55,
          `Impossible value +${entry.value} for ${options.potentialTier} tier`,
        ),
      );
    }
  }

  return results;
}

function matchSlotText(hay: string): EquipSlot | 'unknown' {
  // Check specific accessories, armor, hearts, pocket & secondary before generic weapon tokens
  if (
    /\b(total\s*control|complete\s*undercontrol|black\s*heart|fairy\s*heart|plasma\s*heart|wondroid\s*heart|outlaw|mechanical\s*heart|heart)\b/.test(
      hay,
    ) ||
    /\brank\s*:\s*\d+\b/.test(hay)
  ) {
    return 'heart';
  }
  if (/\b(princess\s*no(?:'?s)?|k[es][il1]r|soul\s*ring|force\s*shield|medallion|charm|katara|scabbard|sub[-\s]?weapon|secondary(?:\s*weapon)?)\b/.test(hay)) {
    return 'secondary';
  }
  if (/\b(mitra|emblem)\b/.test(hay)) return 'emblem';
  if (/\b(mapae|genesis\s*badge|crystal\s*ventus|badge)\b/.test(hay)) return 'badge';
  if (/\b(berserked|twilight\s*mark|condensed\s*power|face\s*accessory|face|tattoo|condensation)\b/.test(hay)) {
    return 'face';
  }
  if (/\b(eyepatch|black\s*bean\s*mark|papulatus\s*mark|eye\s*accessory|eye|monocle|mark)\b/.test(hay)) {
    return 'eye';
  }
  if (/\b(earring|earrings|estella|commanding\s*force)\b/.test(hay)) return 'earring';
  if (/\b(ring|rings|endless\s*terror|guardian\s*angel|meister\s*ring|kanna's\s*treasure)\b/.test(hay)) {
    return 'ring';
  }
  if (/\b(pendant|source\s*of\s*suffering|daybreak|dominator|necklace)\b/.test(hay)) {
    return 'pendant';
  }
  if (/\b(belt|dreamy\s*belt)\b/.test(hay)) return 'belt';
  if (/\b(pocket\s*item|pocket|cup|holy\s*cup|spellbook|cursed\s*(?:red|yellow|blue|green))\b/.test(hay)) {
    return 'pocket';
  }
  if (/\b(hat|helm|cap|crown)\b/.test(hay)) return 'hat';
  if (/\b(top|shirt|mail|jacket)\b/.test(hay)) return 'top';
  if (/\b(bottom|pants|trouser)\b/.test(hay)) return 'bottom';
  if (/\b(overall)\b/.test(hay)) return 'overall';
  if (/\b(shoe|shoes|boot|greave)\b/.test(hay)) return 'shoes';
  if (/\b(glove|gloves|gauntlet)\b/.test(hay)) return 'gloves';
  if (/\b(cape|cloak|wing)\b/.test(hay)) return 'cape';
  if (/\b(shoulder|epaulet)\b/.test(hay)) return 'shoulder';
  if (
    /\b(gram|sabre|soul\s*shooter|two[-\s]?handed|one[-\s]?handed|sword|staff|wand|claw|dagger|bow|crossbow|cane|katana|fan|cannon|knuckle|gun|spear|polearm|axe|blunt|shining\s*rod|whip\s*blade|desperado|chain|bladecaster|tuner|breath\s*shooter|chakram|weapon)\b/.test(
      hay,
    )
  ) {
    return 'weapon';
  }
  return 'unknown';
}

export function inferEquipSlot(
  name: string,
  lines: readonly string[],
  slotHintLines: readonly string[] = [],
): EquipSlot | 'unknown' {
  if (slotHintLines.length > 0) {
    const fromHint = matchSlotText(slotHintLines.join(' ').toLowerCase());
    if (fromHint !== 'unknown') return fromHint;
  }
  const fromName = matchSlotText(name.toLowerCase());
  if (fromName !== 'unknown') return fromName;
  return matchSlotText(lines.join(' ').toLowerCase());
}

function isGarbageTitleLine(clean: string): boolean {
  if (!clean) return true;
  if (
    /^(?:Heroic(?:\s*[:;.]|\s+(?:Untrad|Trad|Inter))|Interactive(?:\s*[:;.]|\s+(?:Untrad|Trad|Inter))|Duration\b|Combat Power\b|Currently Equipped\b|Untradable\b|Can't Extend\b)/i.test(
      clean,
    ) ||
    /combat\s*power|amhat\s*p\w*w\w*r|power\s*increas|incraac|^the\s+same\s+world\b/i.test(clean) ||
    /^\(?\s*Equipment\s*[|\s]\s*Pet\b|^EQUIPMENT\s*INVENTORY\b/i.test(clean)
  ) {
    return true;
  }
  // Reject star-row OCR noise such as "t 222 2 2" or "i222 228 24"
  if (!/[A-Za-z]{3,}/.test(clean)) return true;
  const nonSpace = clean.replace(/\s+/g, '');
  const alphaCount = (clean.match(/[A-Za-z]/g) ?? []).length;
  return nonSpace.length === 0 || alphaCount / nonSpace.length < 0.45;
}

export function normalizeEquipmentName(raw: string): string {
  return raw
    .replace(/[’‘`]/g, "'")
    .replace(/\bPrincess No(?:[™”']?s|s)\b/gi, "Princess No's")
    .replace(/\bHerol[ec]\b/gi, 'Heroic')
    .replace(/\bL[Il1]ba[esg]'s\b/gi, "Libae's")
    .replace(/\b(?:Warrtor|Warnor|Warrlor)\b/gi, 'Warrior')
    .replace(/(\bPrincess No's\s+)K[es][il1]r\b/gi, '$1Keir')
    .replace(/\bEmhlem\b/gi, 'Emblem')
    .replace(/\bPenda(?:nt|nl|m|ni)\b/gi, 'Pendant')
    .replace(/\[\s*Ho[l1]ogra[mn]\s*\]/gi, '[Hologram]')
    .replace(/(\bRing\s*\(\s*Lv\.\s*)d(\s*\))/gi, '$14$2')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function pickTooltipTitle(titleLines: readonly string[]): string {
  const valid: string[] = [];
  for (const raw of titleLines) {
    const clean = raw.trim();
    if (isGarbageTitleLine(clean)) continue;
    valid.push(clean);
  }
  if (valid.length >= 2 && valid[1]!.length <= 24) {
    return normalizeEquipmentName(`${valid[0]} ${valid[1]}`);
  }
  if (valid.length >= 1) {
    return normalizeEquipmentName(valid[0]!);
  }
  return 'Unknown Equipment';
}

function stitchWrappedSkillLines(lines: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of lines) {
    const t = raw.trim();
    if (!t) continue;
    if (
      out.length > 0 &&
      /^(?:skill\s*)?lv\.?\s*[+\-«*~]?\d+/i.test(t) &&
      !/hologram|dimensional|white\s*hole/i.test(t)
    ) {
      out[out.length - 1] = `${out[out.length - 1]} ${t}`;
    } else {
      out.push(t);
    }
  }
  return out;
}

const EXPIRY_59_MISREAD_MINUTES = new Set([50, 53, 55, 56, 58]);

export function parseUtcExpiryIso(rawText: string): string | undefined {
  const clean = rawText.trim();
  if (!clean) return undefined;

  const usMatch = clean.match(
    /\b(\d{1,2})[\/\-](\d{1,2})[\/\-](20\d{2})\s+(\d{1,2}):(\d{2})(?:\s*UTC)?\b/i,
  );
  if (usMatch) {
    const month = Number.parseInt(usMatch[1]!, 10);
    const day = Number.parseInt(usMatch[2]!, 10);
    const year = Number.parseInt(usMatch[3]!, 10);
    const hour = Number.parseInt(usMatch[4]!, 10);
    let minute = Number.parseInt(usMatch[5]!, 10);
    if (hour === 23 && EXPIRY_59_MISREAD_MINUTES.has(minute)) {
      minute = 59;
    }
    if (
      year >= 2020 &&
      year <= 2099 &&
      month >= 1 &&
      month <= 12 &&
      day >= 1 &&
      day <= 31 &&
      hour >= 0 &&
      hour <= 23 &&
      minute >= 0 &&
      minute <= 59
    ) {
      const d = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
      if (
        d.getUTCFullYear() === year &&
        d.getUTCMonth() === month - 1 &&
        d.getUTCDate() === day
      ) {
        const pad2 = (n: number) => String(n).padStart(2, '0');
        return `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:00Z`;
      }
    }
    return undefined;
  }

  const isoMatch = clean.match(
    /\b(20\d{2})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?\s*Z?(?:\s*UTC)?)?\b/i,
  );
  if (isoMatch) {
    const year = Number.parseInt(isoMatch[1]!, 10);
    const month = Number.parseInt(isoMatch[2]!, 10);
    const day = Number.parseInt(isoMatch[3]!, 10);
    const hour = isoMatch[4] !== undefined ? Number.parseInt(isoMatch[4], 10) : 23;
    let minute = isoMatch[5] !== undefined ? Number.parseInt(isoMatch[5], 10) : 59;
    const sec = isoMatch[6] !== undefined ? Number.parseInt(isoMatch[6], 10) : 0;
    if (hour === 23 && EXPIRY_59_MISREAD_MINUTES.has(minute)) {
      minute = 59;
    }
    if (
      year >= 2020 &&
      year <= 2099 &&
      month >= 1 &&
      month <= 12 &&
      day >= 1 &&
      day <= 31 &&
      hour >= 0 &&
      hour <= 23 &&
      minute >= 0 &&
      minute <= 59 &&
      sec >= 0 &&
      sec <= 59
    ) {
      const d = new Date(Date.UTC(year, month - 1, day, hour, minute, sec));
      if (
        d.getUTCFullYear() === year &&
        d.getUTCMonth() === month - 1 &&
        d.getUTCDate() === day
      ) {
        const pad2 = (n: number) => String(n).padStart(2, '0');
        return `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:00Z`;
      }
    }
  }

  return undefined;
}

export function parseTooltipFromLines(params: {
  readonly titleLines: readonly string[];
  readonly bodyLines: readonly string[];
  readonly potentialLinesRaw: readonly string[];
  readonly purpleSkillLines: readonly string[];
  readonly slotHintLines?: readonly string[];
  readonly stars: number;
  readonly starsConfidence: number;
  readonly potentialTier: PotentialTier | 'none';
  readonly potentialTierConfidence: number;
  readonly potentialLineTiers?: readonly PotentialTier[];
  readonly jewelSockets: readonly JewelSocketRead[];
  readonly hasExpiryBanner: boolean;
  readonly expiryLines?: readonly string[];
}): ParsedTooltipItem {
  const title = pickTooltipTitle(params.titleLines);
  let itemLevel = 200;
  let lvConf = 0.8;

  for (const l of [...params.titleLines, ...params.bodyLines]) {
    const m = l.match(
      /(?:Required\s*Level\s*|Req\s*Lev\s*)?(?:Lv\.?)\s*:?\s*(\d+)(?:\s*\(\s*(\d+)\s*[-–]\s*\d+\s*\))?/i,
    );
    if (m) {
      const shownLv = Number.parseInt(m[1]!, 10);
      const baseLv = m[2] !== undefined ? Number.parseInt(m[2], 10) : shownLv;
      const lv = baseLv >= 10 && baseLv <= 300 ? baseLv : shownLv;
      if (lv >= 10 && lv <= 300) {
        itemLevel = lv;
        lvConf = 0.98;
        break;
      }
    }
  }

  const slot = inferEquipSlot(title, params.bodyLines, params.slotHintLines);
  const baseStat: Record<string, number> = {};
  const sfStat: Record<string, number> = {};
  const flameStat: Record<string, number> = {};
  let flameAllStatPct = 0;
  let flameBossDmgPct = 0;
  let baseAttack = 0;
  let sfAttack = 0;
  let flameAttack = 0;
  let checksumFailures = 0;
  let checksumRepairs = 0;

  for (const line of params.bodyLines) {
    const bossM = line.match(/Boss\s*Damage\s*:?\s*\+?(\d+)%/i);
    if (bossM) {
      flameBossDmgPct = Math.max(flameBossDmgPct, Number(bossM[1]));
      continue;
    }

    const res = parseStatLineWithChecksum(line);
    if (!res) continue;
    if (res.repaired) checksumRepairs++;
    if (res.checksumFailed) checksumFailures++;

    if (res.statKey === 'ATT' || res.statKey === 'MATT') {
      baseAttack += res.base;
      sfAttack += res.sf;
      flameAttack += res.flame;
    } else if (res.statKey === 'ALL_STAT_PCT') {
      flameAllStatPct += res.total;
    } else {
      const k = res.statKey;
      baseStat[k] = (baseStat[k] ?? 0) + res.base;
      sfStat[k] = (sfStat[k] ?? 0) + res.sf;
      flameStat[k] = (flameStat[k] ?? 0) + res.flame;
    }
  }

  // Extract explicit Potential tier from text header if present
  let resolvedPotTier = params.potentialTier;
  let resolvedPotTierConf = params.potentialTierConfidence;
  for (const line of params.potentialLinesRaw) {
    const pm = line.match(/Potential\s*:?\s*(Legendary|Unique|Epic|Rare)/i);
    if (pm) {
      resolvedPotTier = pm[1]!.toLowerCase() as PotentialTier;
      resolvedPotTierConf = 0.98;
      break;
    }
  }

  const potentialLines = parsePotentialLines(params.potentialLinesRaw, itemLevel, {
    potentialTier: resolvedPotTier,
    itemLevelReliable: lvConf >= 0.95,
    lineTiers: params.potentialLineTiers,
  });

  const starCantEnhance = params.bodyLines.some((l) =>
    /Star\s*Force.*Can'?t\s*Enhance/i.test(l),
  );
  const flameCantEnhance = params.bodyLines.some((l) =>
    /(?:Bonus\s*Stats|Flame).*Can'?t\s*Enhance/i.test(l),
  );
  const potCantEnhance = params.bodyLines.some((l) =>
    /Potential.*Can'?t\s*Enhance/i.test(l),
  );
  const resolvedStars = starCantEnhance ? 0 : params.stars;
  const resolvedStarsConf = starCantEnhance ? 0.99 : params.starsConfidence;

  // Match Quanah equip skills & jewel sockets ONLY on the 6 eligible Libae armor slots
  const isLibaeArmorSlot = (QUANAH_LIBAE_SKILL_SLOTS as readonly string[]).includes(
    slot,
  );
  const equipSkills: ConfidenceField<QuanahEquipSkillId>[] = [];
  if (isLibaeArmorSlot) {
    const seenSkills = new Set<QuanahEquipSkillId>();
    const skillCandidates = [
      ...stitchWrappedSkillLines(params.purpleSkillLines),
      ...stitchWrappedSkillLines(params.bodyLines),
    ];
    for (const rawSk of skillCandidates) {
      const m = matchQuanahSkillName(rawSk);
      if (m && !seenSkills.has(m.skillId)) {
        seenSkills.add(m.skillId);
        equipSkills.push(makeConfidenceField(m.skillId, m.confidence));
      }
    }
  }

  // Only keep jewel sockets if slot is one of the 6 Libae armor slots AND shows chromatic gems or "Jewel Stats" text
  const hasJewelText = params.bodyLines.some((l) => /jewel/i.test(l));
  const hasChromaticSocket = params.jewelSockets.some(
    (s) => s.color !== 'locked' && s.color !== 'gray',
  );
  const resolvedJewelSockets =
    isLibaeArmorSlot && (hasJewelText || hasChromaticSocket)
      ? params.jewelSockets
      : [];

  // Permanent Quanah Libae items show an event Duration date; only [Hologram] titles
  // or non-Libae red expiry banners mark temporary Hologram gear.
  const isTemp =
    /^\s*\[Hologram\]/i.test(title) ||
    (params.hasExpiryBanner && !/\blibae\b/i.test(title));
  const expirySearchLines = [
    ...(params.expiryLines ?? []),
    ...params.titleLines,
    ...params.bodyLines,
  ];
  const durationLine = expirySearchLines.find((l) =>
    /^(?:Duration|Available\s+until)\b/i.test(l.trim()),
  );
  const rawExpiryText =
    params.expiryLines && params.expiryLines.length > 0
      ? params.expiryLines.join(' ')
      : isTemp
        ? durationLine?.trim() ??
          (params.hasExpiryBanner ? 'Temporary Expiry Detected' : undefined)
        : undefined;
  let expiresAtIso: string | undefined;
  if (isTemp) {
    for (const candidateLine of expirySearchLines) {
      const parsedIso = parseUtcExpiryIso(candidateLine);
      if (parsedIso) {
        expiresAtIso = parsedIso;
        break;
      }
    }
  }
  const expiryText =
    rawExpiryText && expiresAtIso?.endsWith('T23:59:00Z')
      ? rawExpiryText.replace(/\b23:5[03568](\s*UTC)?\b/gi, '23:59$1')
      : rawExpiryText;

  const minPotConf =
    potentialLines.length > 0
      ? Math.min(...potentialLines.map((p) => p.confidence))
      : 0.97;
  const scores = [
    resolvedStarsConf,
    lvConf,
    resolvedPotTierConf,
    minPotConf,
    checksumFailures > 0 ? 0.55 : checksumRepairs > 0 ? 0.9 : 0.98,
    slot === 'unknown' ? 0.65 : 0.97,
  ];
  const avgConfidence = scores.reduce((a, b) => a + b, 0) / scores.length;
  const overallConfidence =
    minPotConf <= 0.6
      ? Math.min(avgConfidence, 0.68)
      : minPotConf < 0.95
        ? Math.min(avgConfidence, 0.92)
        : avgConfidence;

  return {
    name: makeConfidenceField(title, title === 'Unknown Equipment' ? 0.45 : 0.96),
    slot: makeConfidenceField(slot, slot === 'unknown' ? 0.6 : 0.96),
    stars: makeConfidenceField(resolvedStars, resolvedStarsConf),
    itemLevel: makeConfidenceField(itemLevel, lvConf),
    baseStat: baseStat as StatMap,
    sfStat: sfStat as StatMap,
    flameStat: flameStat as StatMap,
    flameAllStatPct: flameAllStatPct > 0 ? flameAllStatPct : undefined,
    flameBossDmgPct: flameBossDmgPct > 0 ? flameBossDmgPct : undefined,
    baseAttack,
    sfAttack,
    flameAttack,
    canStarForce: starCantEnhance ? false : undefined,
    canFlame: flameCantEnhance ? false : undefined,
    canPotential: potCantEnhance ? false : undefined,
    potentialTier: makeConfidenceField(resolvedPotTier, resolvedPotTierConf),
    potentialLines,
    equipSkills,
    jewelSockets: resolvedJewelSockets,
    isTemporary: makeConfidenceField(isTemp, isTemp ? 0.98 : 0.96),
    expiryText,
    expiresAtIso,
    checksumFailures,
    checksumRepairs,
    overallConfidence,
    rawLines: [
      ...params.titleLines,
      ...(params.slotHintLines ?? []),
      ...params.bodyLines,
      ...params.potentialLinesRaw,
      ...params.purpleSkillLines,
    ],
  };
}

function matchClassNameFromText(lines: readonly string[]): string | undefined {
  for (const raw of lines) {
    const clsM = raw.match(/Class\s*:?\s*([A-Za-z ]+?)(?=\s+Lv|\s+Level|\s*$)/i);
    if (clsM) return clsM[1]!.trim();
  }
  const joined = lines.join(' ').toLowerCase();
  for (const profile of Object.values(CLASS_REGISTRY)) {
    const nameLower = profile.name.toLowerCase();
    if (joined.includes(nameLower)) {
      return profile.name;
    }
    const firstWord = nameLower.split(' ')[0]!;
    if (firstWord.length >= 4 && joined.includes(firstWord)) {
      return profile.name;
    }
  }
  if (/(?:frail|erei|ere1|erel)\s*ligh?t/i.test(joined)) {
    return 'Erel Light';
  }
  return undefined;
}

export function parseStatWindowFromLines(
  lines: readonly string[],
): ParsedStatWindow {
  const className = matchClassNameFromText(lines);
  let level: number | undefined;
  let combatPower: number | undefined;
  let str: number | undefined;
  let dex: number | undefined;
  let intStat: number | undefined;
  let luk: number | undefined;
  let attack: number | undefined;
  let damagePct: number | undefined;
  let bossDamagePct: number | undefined;
  let iedPct: number | undefined;
  let critRatePct: number | undefined;
  let critDamagePct: number | undefined;

  for (const raw of lines) {
    const l = raw.replace(/,/g, '').replace(/\s*\.\s*/g, '.').trim();

    const lvM = l.match(/(?:Level|Lv\.?)\s*:?\s*(\d+)/i);
    if (lvM) {
      const lv = Number.parseInt(lvM[1]!, 10);
      if (lv >= 100 && lv <= 300) level = lv;
    }

    const cpM = l.match(
      /(?:Comb?[aeo]?[tl]\s*Pow\w*|Com[ae]?[l1]\s*Pow\w*|Power)\s*:?\s*[*^+~©»\s]*([0-9][0-9\s]{4,})/i,
    );
    if (cpM) {
      const n = Number.parseInt(cpM[1]!.replace(/\s+/g, ''), 10);
      if (Number.isFinite(n)) combatPower = n;
    }

    const strM = l.match(/\bSTR\s*:?\s*[*^+~©»£\s]*(\d+)/i);
    if (strM) str = Number.parseInt(strM[1]!, 10);

    const dexM = l.match(/\bDEX\s*:?\s*[*^+~©»\s]*(\d+)/i);
    if (dexM) dex = Number.parseInt(dexM[1]!, 10);

    const intM = l.match(/\bINT\s*:?\s*[*^+~©»\s]*(\d+)/i);
    if (intM) intStat = Number.parseInt(intM[1]!, 10);

    const lukM = l.match(/\bLUK\s*:?\s*[*^+~©»\s]*(\d+)/i);
    if (lukM) luk = Number.parseInt(lukM[1]!, 10);

    const attM = !/MAGIC/i.test(l)
      ? l.match(/\b(?:ATTACK\s*POWER|ATT)\s*:?\s*[*^+~©»«\s]*(\d+)/i)
      : null;
    if (attM) attack = Number.parseInt(attM[1]!, 10);

    const bossM = l.match(/Boss\s*Damage\s*:?\s*[*^+~©»\s]*([0-9.]+)%?/i);
    if (bossM) bossDamagePct = Number.parseFloat(bossM[1]!);

    const dmgM =
      !bossM && !/Critical|Final|Normal|Range|Status/i.test(l)
        ? l.match(/\bDamage\s*:?\s*[*^+~©»\s]*([0-9.]+)%?/i)
        : null;
    if (dmgM) damagePct = Number.parseFloat(dmgM[1]!);

    const iedM = l.match(/Ignore\s*(?:Defense|DEF)\s*:?\s*[*^+~©»\s]*([0-9.]+)%?/i);
    if (iedM) iedPct = Number.parseFloat(iedM[1]!);

    const crM = l.match(/Critical\s*Rate\s*:?\s*[*^+~©»\s]*([0-9.]+)%?/i);
    if (crM) critRatePct = Number.parseFloat(crM[1]!);

    const cdM = l.match(/Critical\s*Damage\s*:?\s*[*^+~©»\s]*([0-9.]+)%?/i);
    if (cdM) critDamagePct = Number.parseFloat(cdM[1]!);
  }

  const foundCount = [
    combatPower,
    str,
    dex,
    attack,
    bossDamagePct,
    iedPct,
    critDamagePct,
  ].filter((x) => x !== undefined).length;
  const overallConfidence = Math.min(0.99, 0.45 + foundCount * 0.08);

  return {
    className: className ? makeConfidenceField(className, 0.96) : undefined,
    level: level !== undefined ? makeConfidenceField(level, 0.98) : undefined,
    observed: {
      combatPower,
      str,
      dex,
      int: intStat,
      luk,
      attack,
      damagePct,
      bossDamagePct,
      iedPct,
      critRatePct,
      critDamagePct,
    },
    overallConfidence,
    rawLines: lines,
  };
}
