import { describe, expect, it } from 'vitest';
import { ART_PIECES } from '../src/data/art';
import { CRITTERS_BY_ID } from '../src/data/critters';
import { FLOWER_SPECIES_BY_ID } from '../src/data/flowers';
import { resolveIslandSpec } from '../src/data/islands';
import { GameEngine } from '../src/game/engine';
import { crossGenotypes, resolveFlowerPhenotype, stepDailyFlowerBreeding } from '../src/game/flowers';
import { generateExplorationIsland } from '../src/game/islandGen';
import { ISLAND_GRID } from '../src/game/worldMap';

describe('Phase 3 — Museum Art Wing, Mystery Recruitment, Fishing/Bug Skill, Mendelian Flowers & Island Rating', () => {
  it('tracks Discovered vs Donated across all 4 wings and accepts genuine art while rejecting fakes playfully', () => {
    const fixedNow = new Date(2026, 5, 15, 11, 0, 0).getTime();
    const engine = new GameEngine(undefined, fixedNow);
    const firstArt = ART_PIECES[0];

    // Fake art is rejected gently (zero loss!)
    engine.state.inventory[`${firstArt.id}_fake`] = 1;
    const fakeRes = engine.donateArt(`${firstArt.id}_fake`);
    expect(fakeRes.ok).toBe(false);
    expect(engine.state.collection.artDonations).not.toContain(firstArt.id);

    // Genuine art hangs in Museum 4th Art Wing!
    engine.state.inventory[firstArt.id] = 1;
    const realRes = engine.donateArt(firstArt.id);
    expect(realRes.ok).toBe(true);
    expect(engine.state.collection.artDonations).toContain(firstArt.id);
    const sum = engine.getCollectionSummary();
    expect(sum.art.donated).toBe(1);
    expect(sum.totalDonated).toBeGreaterThanOrEqual(1);
  });

  it('generates weighted Mystery Expedition templates and allows recruiting an unrecruited breed onto an open Home housing plot', () => {
    const templates = new Set<string>();
    for (let i = 0; i < 8; i++) {
      const spec = resolveIslandSpec(`MY${String(i).padStart(2, '0')}A`);
      const gen = generateExplorationIsland(spec, { isMysteryExpedition: true, hasOpenHousingPlot: true });
      templates.add(gen.templateKind);
    }
    expect(templates.size).toBeGreaterThanOrEqual(2);

    const fixedNow = new Date(2026, 5, 15, 11, 0, 0).getTime();
    const engine = new GameEngine(undefined, fixedNow);
    expect(engine.hasOpenHousingPlot()).toBe(true);
    const baseVillagers = engine.state.villagers.length;

    engine.flyToMysteryIsland(fixedNow);
    const world = engine.getWorldView();
    const camper = Array.from(world.npcDefs.values()).find((n) => n.recruitable);
    expect(camper).toBeDefined();

    const inv = engine.inviteMysteryVillager(camper!.id);
    expect(inv.ok).toBe(true);
    expect(engine.state.recruitedVillagers.length).toBe(1);
    expect(engine.state.villagers.length).toBe(baseVillagers + 1);
  }, 20000);

  it('runs authentic Mendelian diploid flower genetics producing rare Blue Roses (2220) and Green Mums (120/220)', () => {
    // Check legendary Blue Rose & Green Mum phenotypes
    expect(FLOWER_SPECIES_BY_ID.rose.resolvePhenotype('2220').colorName).toBe('Blue');
    expect(FLOWER_SPECIES_BY_ID.rose.resolvePhenotype('2220').rarity).toBe('rare');
    expect(FLOWER_SPECIES_BY_ID.mum.resolvePhenotype('120').colorName).toBe('Green');
    expect(FLOWER_SPECIES_BY_ID.mum.resolvePhenotype('220').colorName).toBe('Green');

    // Deterministic Punnett crossover between two heterozygous hybrid parents produces Blue Rose ('2220')!
    // Parent A: 2210 x Parent B: 2210 -> locus 2 is 1 x 1 -> 25% chance of '2', so deterministic rnd=0.9 yields '2220'!
    const offspring = crossGenotypes('2210', '2210', () => 0.9);
    expect(offspring).toBe('2220');
    expect(resolveFlowerPhenotype({ speciesId: 'rose', genotype: offspring }).colorName).toBe('Blue');

    // Watered adjacent roses spawn offspring onto an empty adjacent tile during 5 AM reset!
    const flowers = [
      { uid: 'f1', speciesId: 'rose' as const, x: 14, z: 18, genotype: '2210', watered: true, growthStage: 2 as const },
      { uid: 'f2', speciesId: 'rose' as const, x: 15, z: 18, genotype: '2210', watered: true, growthStage: 2 as const }
    ];
    let uid = 10;
    const res = stepDailyFlowerBreeding(flowers, ISLAND_GRID, [], [], [], '2026-06-16', () => `f_${uid++}`, false, 1.0);
    expect(res.spawned.length).toBeGreaterThanOrEqual(1);
    expect(flowers.length).toBeGreaterThan(2);

    // Engine Watering Can waters flowers and dev genotype inspector returns readable Mendelian genotype!
    const fixedNow = new Date(2026, 5, 15, 11, 0, 0).getTime();
    const engine = new GameEngine(undefined, fixedNow);
    const starterFlower = engine.state.flowers[0];
    engine.state.player.x = starterFlower.x + 0.5;
    engine.state.player.z = starterFlower.z + 1.4;
    engine.state.player.yaw = Math.PI; // Facing north straight at starterFlower
    expect(engine.waterFrontFlower()).toBeGreaterThanOrEqual(1);
    const inspected = engine.inspectFrontFlower();
    expect(inspected).not.toBeNull();
    expect(inspected!.watered).toBe(true);
    expect(inspected!.genotypeReadable.length).toBeGreaterThan(0);
  });

  it('implements skill-based rare bug skittishness and 1-5 star Island Rating unlocking K.K. Snort concerts & Felt Vinyl Records', () => {
    const fixedNow = new Date(2026, 5, 20, 19, 30, 0).getTime(); // Saturday evening 7:30 PM!
    const engine = new GameEngine(undefined, fixedNow);

    // Rare nocturnal moth has high skittishness, and fish define explicit shadow size tiers
    expect(CRITTERS_BY_ID.bat_eared_frenchie_moth.skittishness).toBeGreaterThan(0.6);
    expect(['small', 'medium', 'large', 'fin']).toContain(CRITTERS_BY_ID.pug_fish.shadowSize);

    // Boost outdoor decor, paths, flowers, and recruits -> reaches 3+ Stars & unlocks K.K. Snort Saturday evening concert!
    const decorIds = ['picnic_blanket', 'bone_bench', 'campfire_pit', 'fire_hydrant_lamp', 'treat_table', 'cozy_stereo_radio', 'diy_workbench', 'pattern_easel'];
    decorIds.forEach((fid, idx) => {
      engine.state.placedFurniture.push({
        uid: `star_f_${idx}`,
        furnitureId: fid,
        scene: 'island',
        x: 10 + idx,
        z: 19,
        rotation: 0
      });
    });
    for (let i = 0; i < 12; i++) {
      engine.state.flowers.push({
        uid: `star_flw_${i}`,
        speciesId: i % 2 === 0 ? 'rose' : 'mum',
        x: 10 + (i % 6),
        z: 20 + Math.floor(i / 6),
        genotype: i % 2 === 0 ? '2220' : '220',
        watered: false,
        growthStage: 2
      });
    }
    for (let i = 0; i < 8; i++) {
      engine.state.terraforming.overrides[`${12 + i},17`] = { pathOverlay: 'stone' };
    }

    const report = engine.getIslandRating();
    expect(report.stars).toBeGreaterThanOrEqual(3);
    expect(report.concertUnlocked).toBe(true);

    // Saturday 7:30 PM at 3+ stars -> K.K. Snort appears & awards a playable Felt Vinyl Record!
    expect(engine.getActiveVisitor(fixedNow)?.id).toBe('visitor_kk_snort');
    const recRes = engine.claimConcertRecord(fixedNow);
    expect(recRes.ok).toBe(true);
    expect(engine.state.ownedRecords).toContain(recRes.recordId);
    expect(engine.state.activeRecordId).toBe(recRes.recordId);
  });
});
