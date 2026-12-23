import { createSeededPrng } from '@lofi-citadel/math-physics';
import {
  MYSTIC_SAMPLE_PRESETS,
  MYSTIC_YETI_TIER_WEIGHTS,
  MYSTIC_YETI_TIERS,
  YETI_ARCHETYPES,
  type LeaderboardEntry,
  type MysticYetiItem,
  type MysticYetiTierEnum,
  type QuestDefinition,
  type YetiArchetypeId,
  type YetiAuraTrait,
  type YetiBackTrait,
  type YetiEyeTrait,
  type YetiFacePadId,
  type YetiHeadGearTrait,
  type YetiLoadoutState,
  type YetiMouthTrait,
  type YetiTrait,
} from '@lofi-citadel/shared-types';

/**
 * Mystic Yetis 5,555 Explorer aligned with verified TradePort attribute taxonomy:
 *   - Real Rarity Tiers: Tier 1 (38.29%), Tier 2 (33.75%), Tier 3 (18.00%),
 *     Tier 4 (6.23%), Mystic Yeti 1/1s (~3.73% total / 0.02% each).
 *   - All 10 TradePort trait categories (`Accessories`, `Background`,
 *     `Background Accessory`, `Eyes`, `Face Pads`, `Fur`, `Head Gear`, `Mouth`,
 *     `Mystic Yeti`, `Rarity Tier`).
 *   - Deterministic trait-to-3D loadout mapper for real on-chain NFTs & Thaw Reveals.
 */

export const TRADEPORT_TRAIT_CATALOG: Readonly<
  Record<
    Exclude<YetiTrait['category'], 'Mystic Yeti' | 'Rarity Tier'>,
    readonly { value: string; pct: number }[]
  >
> = {
  'Face Pads': [
    { value: 'Blue', pct: 31.34 },
    { value: 'Pink', pct: 31.86 },
    { value: 'Purple', pct: 32.1 },
    { value: 'Cryo Cyan', pct: 1.8 },
    { value: 'Magma Red', pct: 1.2 },
    { value: 'Solar Gold', pct: 0.8 },
    { value: 'Void Slate', pct: 0.9 },
  ],
  Fur: [
    { value: 'White', pct: 28.4 },
    { value: 'Ice', pct: 14.2 },
    { value: 'Water', pct: 4.1 },
    { value: 'RGB', pct: 1.9 },
    { value: 'Circuit Board', pct: 2.3 },
    { value: 'Emerald', pct: 5.5 },
    { value: 'Gold', pct: 1.6 },
    { value: 'Cave Painting', pct: 2.8 },
    { value: 'Tie Dye', pct: 3.7 },
    { value: 'Cosmic Outline', pct: 0.8 },
  ],
  Eyes: [
    { value: 'Chill Oval', pct: 24.5 },
    { value: 'Snow Goggles', pct: 12.1 },
    { value: 'Matrix Shades', pct: 7.4 },
    { value: 'Third Eye', pct: 4.9 },
    { value: 'Energy Scouter', pct: 3.1 },
    { value: 'Cosmic Glow', pct: 2.6 },
  ],
  Mouth: [
    { value: 'Chill Smirk', pct: 32.0 },
    { value: 'Diamond Grillz', pct: 6.4 },
    { value: 'Ice Breath', pct: 8.2 },
    { value: 'Zipper', pct: 4.7 },
    { value: 'Bone Mouth', pct: 3.5 },
  ],
  'Head Gear': [
    { value: 'Curved Horns', pct: 29.0 },
    { value: 'Crown of Frost', pct: 5.2 },
    { value: 'Headphones', pct: 9.8 },
    { value: 'Faceted Mask', pct: 2.1 },
    { value: 'Diving Helm', pct: 1.8 },
    { value: 'Paladin Helm', pct: 1.4 },
    { value: 'Storm Cloud', pct: 3.9 },
    { value: 'Cowboy Hat', pct: 6.5 },
  ],
  Accessories: [
    { value: 'None', pct: 22.0 },
    { value: 'Lofi Snowboard', pct: 4.2 },
    { value: 'Walrus Protocol Tee', pct: 6.8 },
    { value: 'Iced Sui Chain', pct: 5.1 },
    { value: 'Royal Ermine Cape', pct: 2.4 },
    { value: 'Solar PV Vest', pct: 3.3 },
    { value: 'SUI TEA Mug', pct: 2.9 },
    { value: 'Aurora Wings', pct: 1.7 },
  ],
  Background: [
    { value: 'Classic Blue', pct: 18.2 },
    { value: 'Arctic Night', pct: 14.4 },
    { value: 'Glacier Ridge', pct: 12.8 },
    { value: 'Sui Cobalt', pct: 9.6 },
    { value: 'Volcanic Ash', pct: 4.5 },
    { value: 'Golden Dawn', pct: 3.9 },
  ],
  'Background Accessory': [
    { value: 'None', pct: 38.0 },
    { value: 'Aurora Borealis', pct: 9.4 },
    { value: 'Frozen Mandala', pct: 5.6 },
    { value: 'Blue Flames', pct: 4.2 },
    { value: 'Green Candles', pct: 6.1 },
    { value: 'Crescent Moon', pct: 3.7 },
    { value: 'Sunburst Gold', pct: 2.5 },
  ],
};

export function computeLegendsXp(input: {
  lofiBalance: number;
  mysticTiers: readonly MysticYetiTierEnum[];
  donatedSui: number;
  auditsPinned: number;
  walrusPins: number;
  trialsWon: number;
}): number {
  const lofiScore = Math.min(4_000, Math.floor(Math.sqrt(Math.max(0, input.lofiBalance)) * 1.9));
  const nftScore = input.mysticTiers.reduce(
    (sum, t) => sum + Math.round(950 * (MYSTIC_YETI_TIER_WEIGHTS[t]?.xpMultiplier ?? 1)),
    0,
  );
  const waterScore = Math.round(input.donatedSui * 24);
  const auditScore = input.auditsPinned * 320;
  const walrusScore = input.walrusPins * 180;
  const trialScore = input.trialsWon * 260;
  return lofiScore + nftScore + waterScore + auditScore + walrusScore + trialScore;
}

function pickFromCatalog(
  cat: keyof typeof TRADEPORT_TRAIT_CATALOG,
  rngVal: number,
): { value: string; pct: number } {
  const list = TRADEPORT_TRAIT_CATALOG[cat];
  return list[Math.floor(rngVal * list.length) % list.length]!;
}

export function inferTierFromRoll(roll: number): MysticYetiTierEnum {
  if (roll > 0.9627) return 'Mystic Yeti';
  if (roll > 0.9004) return 'Tier 4';
  if (roll > 0.7204) return 'Tier 3';
  if (roll > 0.3829) return 'Tier 2';
  return 'Tier 1';
}

export function rollLoadoutFromSeed(seed: string): {
  archetypeId: YetiArchetypeId;
  tier: MysticYetiTierEnum;
  traits: YetiTrait[];
  loadout: YetiLoadoutState;
} {
  const rng = createSeededPrng(`thaw-reveal:${seed}`);
  const tier = inferTierFromRoll(rng.next());
  const archetype =
    tier === 'Mystic Yeti'
      ? YETI_ARCHETYPES[Math.floor(rng.next() * YETI_ARCHETYPES.length)]!
      : tier === 'Tier 4'
        ? YETI_ARCHETYPES.filter((a) => ['glitch_snowboard', 'cryo_crystal', 'nightcrawler', 'obsidian_magma'].includes(a.id))[
            Math.floor(rng.next() * 4)
          ]!
        : YETI_ARCHETYPES[Math.floor(rng.next() * 3) === 0 ? 0 : Math.floor(rng.next() * YETI_ARCHETYPES.length)]!;

  const pads: YetiFacePadId[] = ['blue', 'pink', 'purple', 'cyan'];
  const facePad: YetiFacePadId =
    tier === 'Mystic Yeti' ? archetype.defaultFacePad : pads[Math.floor(rng.next() * 3)]!;

  const mouths: YetiMouthTrait[] = ['diamond_grillz', 'smirk_chill', 'ice_breath', 'zipper', 'bone_mouth'];
  const eyesList: YetiEyeTrait[] = ['chill_oval', 'snow_goggles', 'third_eye', 'matrix_shades', 'energy_scouter', 'cosmic_glow'];
  const heads: YetiHeadGearTrait[] = ['horns_only', 'crown_frost', 'diving_helm', 'faceted_mask', 'headphones_vibe', 'paladin_helm'];
  const backs: YetiBackTrait[] = ['none', 'lofi_snowboard', 'royal_cape', 'walrus_tee', 'aurora_wings', 'solar_vest', 'iced_sui_chain', 'sui_tea_mug', 'cryo_staff'];
  const auras: YetiAuraTrait[] = ['none', 'aurora_borealis', 'frozen_mandala', 'blue_flames', 'green_candles', 'crescent_moon', 'sunburst_gold'];

  const mouth = rng.next() > 0.45 ? archetype.defaultMouth : mouths[Math.floor(rng.next() * mouths.length)]!;
  const eyes = rng.next() > 0.5 ? archetype.defaultEyes : eyesList[Math.floor(rng.next() * eyesList.length)]!;
  const headGear = rng.next() > 0.45 ? archetype.defaultHeadGear : heads[Math.floor(rng.next() * heads.length)]!;
  const backGear = rng.next() > 0.55 ? archetype.defaultBackGear : backs[Math.floor(rng.next() * backs.length)]!;
  const aura = tier === 'Tier 1' ? 'none' : rng.next() > 0.45 ? archetype.defaultAura : auras[Math.floor(rng.next() * auras.length)]!;

  const traits: YetiTrait[] = [
    { category: 'Rarity Tier', value: tier, rarityPercent: MYSTIC_YETI_TIER_WEIGHTS[tier].sharePct },
    { category: 'Face Pads', value: facePad.toUpperCase(), rarityPercent: facePad === 'blue' ? 31.34 : facePad === 'pink' ? 31.86 : facePad === 'purple' ? 32.1 : 1.8 },
    { category: 'Fur', value: archetype.name, rarityPercent: tier === 'Mystic Yeti' ? 0.02 : Number((2 + rng.next() * 24).toFixed(2)) },
    { category: 'Eyes', value: eyes.replace('_', ' '), rarityPercent: Number((2.5 + rng.next() * 18).toFixed(2)) },
    { category: 'Mouth', value: mouth.replace('_', ' '), rarityPercent: Number((3.5 + rng.next() * 20).toFixed(2)) },
    { category: 'Head Gear', value: headGear.replace('_', ' '), rarityPercent: Number((1.4 + rng.next() * 16).toFixed(2)) },
    { category: 'Accessories', value: backGear.replace('_', ' '), rarityPercent: Number((1.7 + rng.next() * 18).toFixed(2)) },
    { category: 'Background Accessory', value: aura.replace('_', ' '), rarityPercent: Number((2.5 + rng.next() * 20).toFixed(2)) },
  ];
  if (tier === 'Mystic Yeti') {
    traits.push({ category: 'Mystic Yeti', value: archetype.inspirationTag, rarityPercent: 0.02 });
  }

  return {
    archetypeId: archetype.id,
    tier,
    traits,
    loadout: {
      archetypeId: archetype.id,
      facePad,
      mouth,
      eyes,
      headGear,
      backGear,
      aura,
      renderStyle: 'comic_cel',
      action: archetype.defaultAction,
      editionLabel: `${tier.toUpperCase()} · ${archetype.name.toUpperCase()}`,
    },
  };
}

/** Map raw on-chain MysticYeti attribute key/value pairs from Sui GraphQL into a 3D loadout. */
export function mapOnChainAttributesToLoadout(
  attrs: Record<string, string>,
  fallbackLabel?: string,
): YetiLoadoutState {
  const get = (...keys: string[]) => {
    for (const k of keys) {
      const hit = Object.entries(attrs).find(([ak]) => ak.toLowerCase().trim() === k.toLowerCase());
      if (hit && hit[1]) return hit[1].toLowerCase();
    }
    return '';
  };

  const fur = get('fur', 'body', 'mystic yeti');
  const pad = get('face pads', 'face pad', 'skin');
  const eyes = get('eyes');
  const mouth = get('mouth');
  const head = get('head gear', 'headgear', 'hat');
  const acc = get('accessories', 'accessory', 'outfit');
  const bgAcc = get('background accessory', 'aura');

  let archetypeId: YetiArchetypeId = 'classic_dp';
  if (fur.includes('water') || fur.includes('liquid')) archetypeId = 'liquid_water';
  else if (fur.includes('fire') || fur.includes('flame') || fur.includes('inferno')) archetypeId = 'volcanic_inferno';
  else if (fur.includes('magma') || fur.includes('lava') || fur.includes('obsidian')) archetypeId = 'obsidian_magma';
  else if (fur.includes('glitch') || fur.includes('rgb')) archetypeId = 'glitch_snowboard';
  else if (fur.includes('crystal') || fur.includes('ice')) archetypeId = 'cryo_crystal';
  else if (fur.includes('outline') || fur.includes('gold')) archetypeId = 'gold_outline';
  else if (fur.includes('x ray') || fur.includes('xray') || fur.includes('bone')) archetypeId = 'xray_spectral';
  else if (fur.includes('royal') || fur.includes('king')) archetypeId = 'royal_sovereign';
  else if (fur.includes('mariner') || fur.includes('diver')) archetypeId = 'mariner_deep';
  else if (fur.includes('night')) archetypeId = 'nightcrawler';
  else if (fur.includes('paladin')) archetypeId = 'paladin_gold';

  const facePad: YetiFacePadId = pad.includes('pink')
    ? 'pink'
    : pad.includes('purple')
      ? 'purple'
      : pad.includes('cyan') || pad.includes('teal')
        ? 'cyan'
        : pad.includes('red') || pad.includes('crimson')
          ? 'crimson'
          : pad.includes('gold')
            ? 'gold'
            : pad.includes('black') || pad.includes('void')
              ? 'obsidian'
              : 'blue';

  const mouthTrait: YetiMouthTrait = mouth.includes('grill')
    ? 'diamond_grillz'
    : mouth.includes('ice') || mouth.includes('breath')
      ? 'ice_breath'
      : mouth.includes('zip')
        ? 'zipper'
        : mouth.includes('bone') || mouth.includes('skull')
          ? 'bone_mouth'
          : 'smirk_chill';

  const eyeTrait: YetiEyeTrait = eyes.includes('goggle')
    ? 'snow_goggles'
    : eyes.includes('matrix') || eyes.includes('shades')
      ? 'matrix_shades'
      : eyes.includes('third')
        ? 'third_eye'
        : eyes.includes('scouter') || eyes.includes('laser')
          ? 'energy_scouter'
          : eyes.includes('cosmic') || eyes.includes('glow')
            ? 'cosmic_glow'
            : 'chill_oval';

  const headGear: YetiHeadGearTrait = head.includes('crown')
    ? 'crown_frost'
    : head.includes('div') || head.includes('helm')
      ? 'diving_helm'
      : head.includes('mask') || head.includes('doom')
        ? 'faceted_mask'
        : head.includes('headphone')
          ? 'headphones_vibe'
          : head.includes('paladin')
            ? 'paladin_helm'
            : 'horns_only';

  const backGear: YetiBackTrait = acc.includes('snowboard')
    ? 'lofi_snowboard'
    : acc.includes('walrus')
      ? 'walrus_tee'
      : acc.includes('cape')
        ? 'royal_cape'
        : acc.includes('chain') || acc.includes('pendant')
          ? 'iced_sui_chain'
          : acc.includes('mug') || acc.includes('tea')
            ? 'sui_tea_mug'
            : acc.includes('wing')
              ? 'aurora_wings'
              : acc.includes('solar') || acc.includes('vest')
                ? 'solar_vest'
                : 'none';

  const aura: YetiAuraTrait = bgAcc.includes('aurora')
    ? 'aurora_borealis'
    : bgAcc.includes('mandala')
      ? 'frozen_mandala'
      : bgAcc.includes('flame') || bgAcc.includes('fire')
        ? 'blue_flames'
        : bgAcc.includes('candle')
          ? 'green_candles'
          : bgAcc.includes('moon')
            ? 'crescent_moon'
            : bgAcc.includes('sun')
              ? 'sunburst_gold'
              : 'none';

  return {
    archetypeId,
    facePad,
    mouth: mouthTrait,
    eyes: eyeTrait,
    headGear,
    backGear,
    aura,
    renderStyle: 'comic_cel',
    action: mouthTrait === 'diamond_grillz' ? 'grillz_flex' : 'idle_breathe',
    editionLabel: fallbackLabel ?? 'ON-CHAIN YETI',
  };
}

export function generateMysticCatalogSample(count = 24, filterTier?: MysticYetiTierEnum): MysticYetiItem[] {
  const items: MysticYetiItem[] = [];
  const seededPresets = MYSTIC_SAMPLE_PRESETS.filter((p) => !filterTier || p.tier === filterTier);

  for (let i = 0; i < count; i += 1) {
    const preset = seededPresets[i];
    const edition = preset ? preset.edition : ((i * 227) % 5555) + 1;
    const rng = createSeededPrng(`mystic-yeti-#${edition}`);
    const tier: MysticYetiTierEnum = preset
      ? preset.tier
      : filterTier ?? inferTierFromRoll(rng.next());

    const inKiosk = rng.next() > 0.55;
    const weight = MYSTIC_YETI_TIER_WEIGHTS[tier];
    const pad = pickFromCatalog('Face Pads', rng.next());
    const fur = pickFromCatalog('Fur', rng.next());
    const eye = pickFromCatalog('Eyes', rng.next());
    const mouth = pickFromCatalog('Mouth', rng.next());
    const head = pickFromCatalog('Head Gear', rng.next());
    const acc = pickFromCatalog('Accessories', rng.next());
    const bg = pickFromCatalog('Background', rng.next());
    const bgAcc = pickFromCatalog('Background Accessory', rng.next());

    const traits: YetiTrait[] = [
      { category: 'Rarity Tier', value: tier, rarityPercent: weight.sharePct },
      { category: 'Face Pads', value: pad.value, rarityPercent: pad.pct },
      { category: 'Fur', value: preset ? preset.label.split('—')[1]?.trim() ?? fur.value : fur.value, rarityPercent: preset ? 0.02 : fur.pct },
      { category: 'Eyes', value: eye.value, rarityPercent: eye.pct },
      { category: 'Mouth', value: mouth.value, rarityPercent: mouth.pct },
      { category: 'Head Gear', value: head.value, rarityPercent: head.pct },
      { category: 'Accessories', value: acc.value, rarityPercent: acc.pct },
      { category: 'Background', value: bg.value, rarityPercent: bg.pct },
      { category: 'Background Accessory', value: bgAcc.value, rarityPercent: bgAcc.pct },
    ];
    if (tier === 'Mystic Yeti') {
      traits.push({ category: 'Mystic Yeti', value: preset ? preset.label : `1/1 #${edition}`, rarityPercent: 0.02 });
    }

    items.push({
      objectId: `0x${edition.toString(16).padStart(64, '0')}`,
      edition,
      name: preset ? preset.label : `Mystic Yeti #${edition}`,
      tier,
      ownerAddress: `0x${(edition * 1337).toString(16).padStart(64, '0')}`,
      inKiosk,
      kioskId: inKiosk ? `0x${(edition * 4099).toString(16).padStart(64, '0')}` : undefined,
      listedPriceSui:
        inKiosk && rng.next() > 0.25
          ? Number(
              (tier === 'Mystic Yeti'
                ? 777 + rng.next() * 2000
                : tier === 'Tier 4'
                  ? 145 + rng.next() * 110
                  : tier === 'Tier 3'
                    ? 68 + rng.next() * 40
                    : 37.4 + rng.next() * 24).toFixed(1),
            )
          : undefined,
      imageUrl: '',
      rarityScore: Number((weight.xpMultiplier * 100 + rng.next() * 48).toFixed(1)),
      rarityRank: preset && preset.tier === 'Mystic Yeti' ? i + 1 : Math.max(1, Math.round((1 - Math.min(0.99, weight.xpMultiplier / 5.4)) * 5555)),
      traits,
      xpMultiplier: weight.xpMultiplier,
      archetypeId: preset?.archetypeId ?? (tier === 'Mystic Yeti' ? 'liquid_water' : 'classic_dp'),
    });
  }
  return items;
}

export function getDefaultQuests(): QuestDefinition[] {
  return [
    {
      id: 'q-walrus-crash',
      title: 'Survive a Red Stuff Outage',
      description: 'Take 3 storage nodes offline in the 3D Walrus Archive and reconstruct your blob.',
      category: 'walrus',
      xpReward: 400,
      progress: 0,
      target: 1,
      completed: false,
      claimed: false,
      districtId: 'walrus',
    },
    {
      id: 'q-shield-scan',
      title: 'X-Ray a Move Package',
      description: 'Scan $LOFI or any Sui package in Yeti Shield to inspect capabilities & PQ exposure.',
      category: 'shield',
      xpReward: 350,
      progress: 0,
      target: 1,
      completed: false,
      claimed: false,
      districtId: 'shield',
    },
    {
      id: 'q-water-impact',
      title: 'Clean-Water Steward',
      description: 'Inspect the Pakistan Solar Well cutaway and calculate water funding impact.',
      category: 'wellspring',
      xpReward: 500,
      progress: 0,
      target: 1,
      completed: false,
      claimed: false,
      districtId: 'wellspring',
    },
    {
      id: 'q-trial-duel',
      title: 'Climb the Archetype Boss Ladder',
      description: 'Defeat Classic DP or a Mystic Boss inside Glacial Trials 3D Arena.',
      category: 'trials',
      xpReward: 450,
      progress: 0,
      target: 1,
      completed: false,
      claimed: false,
      districtId: 'trials',
    },
    {
      id: 'q-thaw-reveal',
      title: 'Thaw a Frozen Yeti',
      description: 'Trigger the 3D Frozen Reveal chamber inside Holo-Vault and pin the receipt.',
      category: 'flurry',
      xpReward: 300,
      progress: 0,
      target: 1,
      completed: false,
      claimed: false,
      districtId: 'vault',
    },
  ];
}

export function getTierDistribution() {
  return MYSTIC_YETI_TIERS.map((tier) => ({ tier, ...MYSTIC_YETI_TIER_WEIGHTS[tier] }));
}

export function getDefaultLeaderboard(): LeaderboardEntry[] {
  return [
    { rank: 1, address: '0x0000000000000000000000000000000000000000000000000000000000009a17', suins: 'deep-frost.sui', tier: 'Mythic', totalXp: 34_820, mysticCount: 9, waterLitersFunded: 1_054_000, trialsWon: 42 },
    { rank: 2, address: '0x000000000000000000000000000000000000000000000000000000000000b402', suins: 'thar-solar.sui', tier: 'Mythic', totalXp: 29_410, mysticCount: 6, waterLitersFunded: 892_500, trialsWon: 29 },
    { rank: 3, address: '0x000000000000000000000000000000000000000000000000000000000000c011', suins: 'glacier-sage.sui', tier: 'Legend', totalXp: 18_750, mysticCount: 4, waterLitersFunded: 157_250, trialsWon: 18 },
    { rank: 4, address: '0x000000000000000000000000000000000000000000000000000000000000e8f1', suins: 'walrus-scribe.sui', tier: 'Legend', totalXp: 14_190, mysticCount: 2, waterLitersFunded: 94_350, trialsWon: 15 },
    { rank: 5, address: '0x000000000000000000000000000000000000000000000000000000000000a19c', suins: 'puerto-rico-edu.sui', tier: 'Guardian', totalXp: 9_620, mysticCount: 1, waterLitersFunded: 68_000, trialsWon: 11 },
  ];
}
