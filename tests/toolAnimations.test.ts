import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/game/engine';
import { HOME_ZEN_GARDEN } from '../src/game/zenGarden';
import type { LoadedAssetHandle, RigBoneRest } from '../src/render/AssetManager';
import { deduplicateClonedSkeletons, mergeCompatibleGlbPrimitives } from '../src/render/meshOptimizer';
import {
  computeNetVertexSkinWeights,
  NET_BONE_NAMES,
  NET_SPINE_LOCAL,
  NetRagdollSimulator,
  rigCritterNetTemplateForRagdoll
} from '../src/render/netPhysics';
import {
  applySpecializedToolAnimation,
  applyZenRakeDragAnimation,
  computeFishingBobberPosition,
  evaluateToolPose,
  evaluateZenRakePose,
  updateCurvedFishingLine,
  ZenTrailingRakeSolver
} from '../src/render/toolAnimations';

function makeMockDogHandle(): LoadedAssetHandle {
  const root = new THREE.Group();
  const makeBone = (name: string, pos: [number, number, number], quat: [number, number, number, number]) => {
    const o = new THREE.Object3D();
    o.name = name;
    o.position.set(...pos);
    o.quaternion.set(...quat).normalize();
    return o;
  };

  const hips = makeBone('Hips', [0, 0.194, 0], [0, 0, 0, 1]);
  const spine = makeBone('Spine', [0, 0.096, 0], [0, 0, 0, 1]);
  const chest = makeBone('Chest', [0, 0.132, 0], [0, 0, 0, 1]);
  const head = makeBone('Head', [0, 0.048, 0], [0, 0, 0, 1]);
  const earL = makeBone('Ear_L', [0.08, 0.1, 0], [0, 0, 0, 1]);
  const earR = makeBone('Ear_R', [-0.08, 0.1, 0], [0, 0, 0, 1]);
  const armL = makeBone('Arm_L', [0.129, 0.034, 0], [-0.871, -0.335, -0.335, 0.129]);
  const armR = makeBone('Arm_R', [-0.129, 0.034, 0], [-0.871, 0.335, 0.335, 0.129]);
  const toolMount = makeBone('ToolMount', [0, 0.244, 0], [-0.766, 0.47, 0.058, 0.435]);
  const legL = makeBone('Leg_L', [0.085, 0, 0], [0.997, 0, 0, 0.076]);
  const legR = makeBone('Leg_R', [-0.085, 0, 0], [0.997, 0, 0, 0.076]);
  const tail0 = makeBone('Tail_0', [0, -0.009, -0.122], [-0.331, -0.099, -0.099, 0.933]);

  root.add(hips);
  hips.add(legL, legR, spine, tail0);
  spine.add(chest);
  chest.add(armL, armR, head);
  head.add(earL, earR);
  armR.add(toolMount);

  const toolWrapper = new THREE.Group();
  toolMount.add(toolWrapper);

  const rigBones: Record<string, RigBoneRest> = {};
  for (const b of [hips, spine, chest, head, earL, earR, armL, armR, toolMount, legL, legR, tail0]) {
    rigBones[b.name] = { bone: b, restPos: b.position.clone(), restQuat: b.quaternion.clone() };
  }

  return {
    root,
    modelPath: '/assets/models/villagers/player_pug.glb',
    source: 'glb',
    mixer: null,
    actions: {},
    extraActions: {},
    activeClip: null,
    activeExtraClip: null,
    animTime: 0,
    toolMount,
    currentTool: 'axe',
    toolWrapper,
    toolRodTip: null,
    toolIdleBobber: null,
    toolNetRagdoll: null,
    rigBones
  };
}

describe('Specialized Tool Animations', () => {
  it('engine triggers distinct toolAction kinds and durations for every tool and resets cleanly', () => {
    const engine = new GameEngine();
    const p = engine.state.player;

    // 1. Critter Net
    engine.equipTool('critter_net');
    expect(p.toolAction).toBe('none');
    engine.useActiveTool();
    expect(p.toolAction).toBe('net_swing');
    expect(p.toolActionDuration).toBeGreaterThanOrEqual(0.5);
    expect(p.toolSwingTimer).toBeCloseTo(p.toolActionDuration, 5);

    // Switching tool resets active action cleanly
    engine.equipTool('shovel');
    expect(p.toolAction).toBe('none');
    expect(p.toolSwingTimer).toBe(0);

    // 2. Shovel
    engine.useActiveTool();
    expect(p.toolAction).toBe('shovel_dig');
    expect(p.toolActionDuration).toBeGreaterThanOrEqual(0.6);

    // Stepping past duration cleanly clears toolAction
    for (let i = 0; i < 12; i++) engine.step(0.08);
    expect(p.toolSwingTimer).toBe(0);
    expect(p.toolAction).toBe('none');

    // 3. Axe
    engine.equipTool('axe');
    engine.useActiveTool();
    expect(p.toolAction).toBe('axe_chop');
    expect(p.toolActionDuration).toBeGreaterThanOrEqual(0.5);

    // 4. Fishing Rod (cast into river & reel in)
    engine.equipTool('fishing_rod');
    p.x = 15.6;
    p.z = 19.5;
    p.yaw = Math.PI * 0.5; // face river (+X)
    engine.useActiveTool();
    expect(engine.state.fishing.phase).toBe('casting');
    expect(p.toolAction).toBe('fishing_cast');
    expect(p.toolActionDuration).toBeGreaterThanOrEqual(0.5);

    // Reel in triggers distinct fishing_reel heave
    engine.useActiveTool();
    expect(p.toolAction).toBe('fishing_reel');
    expect(engine.state.fishing.phase).toBe('idle');
  });

  it('produces biomechanically distinct choreography across all 4 tools', () => {
    // Carry poses are distinct (critter net rests high over shoulder vs axe low at side)
    const carryNet = evaluateToolPose('critter_net', 'none', 0, 'idle', 0);
    const carryAxe = evaluateToolPose('axe', 'none', 0, 'idle', 0);
    expect(carryNet.toolPitch).toBeLessThan(-1.0);
    expect(carryAxe.toolPitch).toBeGreaterThan(-0.5);

    // Axe chop: horizontal chopping plane (+pi/2 roll), wide right backswing -> left follow-through, head locked on target!
    const axeBack = evaluateToolPose('axe', 'axe_chop', 0.34, 'idle', 0);
    const axeImpact = evaluateToolPose('axe', 'axe_chop', 0.50, 'idle', 0);
    const axeFollow = evaluateToolPose('axe', 'axe_chop', 0.68, 'idle', 0);
    expect(axeBack.toolRoll).toBeGreaterThan(1.3);
    expect(axeBack.toolYaw).toBeLessThan(-1.2);
    expect(axeBack.headYaw).toBeGreaterThan(0.5); // eyes stay forward on trunk
    expect(Math.abs(axeImpact.toolYaw)).toBeLessThan(0.25);
    expect(axeFollow.toolYaw).toBeGreaterThan(0.9);

    // Shovel dig: natural right-side-up carry (blade down-forward, concave scoop UP), angled ground plunge + foot stomp, upward scoop-toss!
    const shovelCarry = evaluateToolPose('shovel', 'none', 0, 'idle', 0);
    const shovelStomp = evaluateToolPose('shovel', 'shovel_dig', 0.45, 'idle', 0);
    const shovelToss = evaluateToolPose('shovel', 'shovel_dig', 0.74, 'idle', 0);
    expect(shovelCarry.toolPitch).toBeGreaterThan(0.25); // blade angled downward-forward, D-handle up!
    expect(shovelCarry.toolRoll).toBeCloseTo(Math.PI, 2); // concave scoop & paw emblem right-side-up!
    expect(shovelStomp.toolPitch).toBeGreaterThan(0.7);
    expect(shovelStomp.toolRoll).toBeCloseTo(Math.PI, 2);
    expect(shovelStomp.legRPitch).toBeLessThan(-0.7); // foot stomp onto blade!
    expect(shovelToss.toolPitch).toBeLessThan(-1.0); // upward dirt toss!

    // Critter Net: high overhead wind-up -> ground swoop lunge -> scoop hold peek
    const netWind = evaluateToolPose('critter_net', 'net_swing', 0.25, 'idle', 0);
    const netSwoop = evaluateToolPose('critter_net', 'net_swing', 0.48, 'idle', 0);
    const netHold = evaluateToolPose('critter_net', 'net_swing', 0.65, 'idle', 0);
    expect(netWind.toolPitch).toBeLessThan(-1.8);
    expect(netSwoop.toolPitch).toBeGreaterThan(0.5);
    expect(netSwoop.hipZ).toBeGreaterThan(0.05);
    expect(netHold.headPitch).toBeGreaterThan(0.2);

    // Fishing Rod: cast windup vs whip vs waiting vs biting vs triumphant reel hop
    const castWind = evaluateToolPose('fishing_rod', 'fishing_cast', 0.34, 'casting', 0);
    const castWhip = evaluateToolPose('fishing_rod', 'fishing_cast', 0.62, 'casting', 0);
    const waitPose = evaluateToolPose('fishing_rod', 'none', 0, 'waiting', 1.0);
    const bitePose = evaluateToolPose('fishing_rod', 'none', 0, 'biting', 1.0);
    const reelPeak = evaluateToolPose('fishing_rod', 'fishing_reel', 0.25, 'idle', 1.0);
    expect(castWind.toolPitch).toBeLessThan(-1.8);
    expect(castWhip.toolPitch).toBeGreaterThan(0.0);
    expect(bitePose.spinePitch).toBeLessThan(waitPose.spinePitch - 0.2); // leans back against fish
    expect(reelPeak.hipY).toBeGreaterThan(0.08); // celebratory hop!
  });

  it('applies skeletal choreography with zero NaN and zero bone drift across repeated swings', () => {
    const handle = makeMockDogHandle();
    const restLegR = handle.rigBones!.Leg_R.restQuat.clone();
    const restHipsY = handle.rigBones!.Hips.restPos.y;

    const cases: Array<['fishing_rod' | 'critter_net' | 'shovel' | 'axe', 'fishing_cast' | 'net_swing' | 'shovel_dig' | 'axe_chop']> = [
      ['fishing_rod', 'fishing_cast'],
      ['critter_net', 'net_swing'],
      ['shovel', 'shovel_dig'],
      ['axe', 'axe_chop']
    ];

    for (const [tool, action] of cases) {
      for (let i = 0; i <= 10; i++) {
        // Simulate idle mixer resetting spine/chest/head/hips each frame, while leaving Leg_L/Leg_R un-keyed!
        for (const name of ['Hips', 'Spine', 'Chest', 'Head', 'Ear_L', 'Ear_R', 'Arm_L', 'Arm_R', 'Tail_0']) {
          handle.rigBones![name].bone.quaternion.copy(handle.rigBones![name].restQuat);
        }
        applySpecializedToolAnimation(handle, tool, action, i / 10, action === 'fishing_cast' ? 'casting' : 'idle', 'idle', i * 0.1);

        // Verify finite quaternion values on every bone and tool wrapper
        for (const r of Object.values(handle.rigBones!)) {
          const q = r.bone.quaternion;
          expect(Number.isFinite(q.x) && Number.isFinite(q.y) && Number.isFinite(q.z) && Number.isFinite(q.w)).toBe(true);
        }
        const twq = handle.toolWrapper!.quaternion;
        expect(Number.isFinite(twq.x) && Number.isFinite(twq.y) && Number.isFinite(twq.z) && Number.isFinite(twq.w)).toBe(true);
      }
    }

    // After returning to idle carry, un-keyed Leg_R and Hips.y MUST return cleanly to rest with zero accumulated drift!
    applySpecializedToolAnimation(handle, 'shovel', 'none', 0, 'idle', 'idle', 2.0);
    expect(handle.rigBones!.Leg_R.bone.quaternion.angleTo(restLegR)).toBeLessThan(1e-5);
    expect(handle.rigBones!.Hips.bone.position.y).toBeCloseTo(restHipsY, 5);
  });

  it('computes parabolic bobber flight arc and curved/taut fishing line cleanly', () => {
    const tip = new THREE.Vector3(10, 1.4, 15);
    const out = new THREE.Vector3();

    // During wind-up (p=0.2), bobber hangs tucked at rod tip
    const wind = computeFishingBobberPosition('casting', 0.2, tip, 13, 0.0, 15, 0.5, out);
    expect(wind.inAir).toBe(true);
    expect(wind.splashNow).toBe(false);
    expect(out.x).toBeCloseTo(tip.x, 3);

    // Mid-flight (p=0.64), bobber arcs high above both endpoints
    const mid = computeFishingBobberPosition('casting', 0.64, tip, 13, 0.0, 15, 0.5, out);
    expect(mid.inAir).toBe(true);
    expect(out.y).toBeGreaterThan(1.3);

    // Splashdown (p=0.95)
    const land = computeFishingBobberPosition('casting', 0.95, tip, 13, 0.0, 15, 0.5, out);
    expect(land.splashNow).toBe(true);
    expect(out.x).toBeCloseTo(13, 2);

    // Curved waiting line sags below straight chord; biting line pulls nearly straight/taut!
    const attrWait = new THREE.BufferAttribute(new Float32Array(12 * 3), 3);
    const attrBite = new THREE.BufferAttribute(new Float32Array(12 * 3), 3);
    const bobTop = new THREE.Vector3(13, 0.18, 15);
    updateCurvedFishingLine(attrWait, tip, bobTop, 'waiting', 1, 0);
    updateCurvedFishingLine(attrBite, tip, bobTop, 'biting', 1, 0);
    const midWaitY = attrWait.getY(6);
    const midBiteY = attrBite.getY(6);
    expect(midWaitY).toBeLessThan(midBiteY - 0.15);
  });

  it('holds Critter Net cleanly clear of Pip head and right ear across idle, walk, sprint, creep, and windup', () => {
    const handle = makeMockDogHandle();
    const netRoot = new THREE.Group();
    netRoot.position.set(0, 0.06, 0);
    netRoot.scale.setScalar(0.96);
    handle.toolWrapper!.add(netRoot);

    const headCenter = new THREE.Vector3(0, 0.76, 0.02);
    const rightEarTip = new THREE.Vector3(-0.29, 0.84, 0.02);
    // Exact bounding vertices of critter_net.glb hoop, handle top, and rest bag tip
    const checkPoints: Array<[string, [number, number, number]]> = [
      ['HoopBot', [0, 0.387, -0.019]],
      ['HoopCenter', [0, 0.622, -0.083]],
      ['HoopTop', [0, 0.856, -0.147]],
      ['HoopInner', [0.236, 0.622, -0.083]],
      ['HoopOuter', [-0.236, 0.622, -0.083]],
      ['BagRestTip', [0, 0.336, -0.452]],
      ['LeafCharm', [0.02, 0.23, -0.455]]
    ];

    const scenarios: Array<{ label: string; action: 'none' | 'net_swing'; progress: number; anim: 'idle' | 'walk'; creep: boolean; sprint: boolean }> = [
      { label: 'idle_carry', action: 'none', progress: 0, anim: 'idle', creep: false, sprint: false },
      { label: 'walk_carry', action: 'none', progress: 0, anim: 'walk', creep: false, sprint: false },
      { label: 'sprint_carry', action: 'none', progress: 0, anim: 'walk', creep: false, sprint: true },
      { label: 'creep_aim', action: 'none', progress: 0, anim: 'walk', creep: true, sprint: false },
      { label: 'net_windup', action: 'net_swing', progress: 0.25, anim: 'idle', creep: false, sprint: false }
    ];

    const wp = new THREE.Vector3();
    for (const sc of scenarios) {
      for (const r of Object.values(handle.rigBones!)) {
        r.bone.position.copy(r.restPos);
        r.bone.quaternion.copy(r.restQuat);
      }
      applySpecializedToolAnimation(handle, 'critter_net', sc.action, sc.progress, 'idle', sc.anim, 0.5, sc.creep, sc.sprint);
      handle.root.updateMatrixWorld(true);

      for (const [ptName, localCoords] of checkPoints) {
        wp.set(...localCoords).applyMatrix4(netRoot.matrixWorld);
        const distHead = wp.distanceTo(headCenter);
        const distEar = wp.distanceTo(rightEarTip);
        // Pip's head radius is ~0.28m (ears ~0.12m around rightEarTip) — require generous air clearance!
        expect(distHead, `${sc.label}:${ptName} head clearance`).toBeGreaterThan(0.42);
        expect(distEar, `${sc.label}:${ptName} right-ear clearance`).toBeGreaterThan(0.18);
      }
    }
  });

  it('rigs critter_net into a 5-bone SkinnedMesh ragdoll that drapes under gravity, streams while running, and deflects around Pip head', () => {
    // 1. Verify vertex skinning weights lock hoop/handle/rim to Bone 0 and smoothly weight netting + leaf charm
    expect(computeNetVertexSkinWeights(0.2, 0.62, -0.05, 'Felt_Coral')).toEqual({ i0: 0, i1: 0, w0: 1, w1: 0 });
    expect(computeNetVertexSkinWeights(0.0, 0.20, 0.0, 'Felt_Cedar')).toEqual({ i0: 0, i1: 0, w0: 1, w1: 0 });
    expect(computeNetVertexSkinWeights(0.0, 0.62, -0.083, 'Knit_Net').i0).toBe(0);
    expect(computeNetVertexSkinWeights(0.0, 0.62, -0.083, 'Knit_Net').w0).toBe(1);
    const midNetW = computeNetVertexSkinWeights(0.0, 0.50, -0.32, 'Knit_Net');
    expect(midNetW.w0 + midNetW.w1).toBeCloseTo(1, 5);
    expect(midNetW.i1).toBeGreaterThanOrEqual(2);
    const leafW = computeNetVertexSkinWeights(0.02, 0.24, -0.45, 'Felt_Sage');
    expect(leafW.i0).toBe(4);
    expect(leafW.w0).toBeGreaterThan(0.85);

    // 2. Run the full AssetManager template -> rig -> merge -> cloneSkinned -> deduplicateSkeletons pipeline!
    const tpl = new THREE.Group();
    const mkMesh = (name: string, matName: string, pos: [number, number, number]) => {
      const geo = new THREE.BoxGeometry(0.12, 0.12, 0.42, 1, 1, 6);
      geo.translate(...pos);
      const m = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ name: matName, color: '#f5f0e0', roughness: 0.92 }));
      m.name = name;
      return m;
    };
    tpl.add(mkMesh('Hoop', 'Felt_Coral', [0, 0.62, -0.05]));
    tpl.add(mkMesh('Handle', 'Felt_Cedar', [0, 0.15, 0]));
    tpl.add(mkMesh('NetBag', 'Knit_Net', [0, 0.48, -0.28]));
    tpl.add(mkMesh('LeafCharm', 'Felt_Sage', [0.02, 0.24, -0.45]));

    expect(rigCritterNetTemplateForRagdoll(tpl)).toBe(true);
    mergeCompatibleGlbPrimitives(tpl, '/assets/models/tools/critter_net.glb', null, null, false);
    const clone = cloneSkinned(tpl) as THREE.Group;
    deduplicateClonedSkeletons(clone);

    // Every SkinnedMesh in the clone MUST bind to the cloned bones (not the template!)
    const clonedBones = NET_BONE_NAMES.map((bn) => clone.getObjectByName(bn)!);
    expect(clonedBones.every(Boolean)).toBe(true);
    let skinnedCount = 0;
    clone.traverse((o) => {
      const sm = o as THREE.SkinnedMesh;
      if (sm.isSkinnedMesh) {
        skinnedCount++;
        expect(sm.skeleton.bones[0]).toBe(clonedBones[0]);
        expect(sm.skeleton.bones[4]).toBe(clonedBones[4]);
      }
    });
    expect(skinnedCount).toBeGreaterThanOrEqual(2);

    // 3. Mount onto Pip's rig & verify live Verlet ragdoll physics!
    const handle = makeMockDogHandle();
    const netWrap = new THREE.Group();
    netWrap.position.set(0, 0.06, 0);
    netWrap.scale.setScalar(0.96);
    netWrap.add(clone);
    handle.toolWrapper!.add(netWrap);

    applySpecializedToolAnimation(handle, 'critter_net', 'none', 0, 'idle', 'idle', 0);
    handle.root.updateMatrixWorld(true);
    const sim = NetRagdollSimulator.tryCreate(clone)!;
    expect(sim).not.toBeNull();
    sim.snapToRest();
    const restTipY = sim.getWorldNodes()[4].y;

    // 3a. Standing still: gravity naturally drapes the white netting downward below rigid rest pose!
    const headCenter = new THREE.Vector3(0, 0.76, 0.02);
    const torsoCenter = new THREE.Vector3(0, 0.36, 0);
    for (let i = 0; i < 45; i++) {
      sim.step(1 / 60, i / 60, { headCenterWorld: headCenter, torsoCenterWorld: torsoCenter, weather: 'clear', moveSpeed: 0 });
    }
    const idleNodes = sim.getWorldNodes();
    expect(idleNodes[4].y).toBeLessThan(restTipY - 0.08);
    // Exact inextensible segment lengths preserved!
    for (let i = 0; i < 3; i++) {
      const expectedLen = NET_SPINE_LOCAL[i + 2].distanceTo(NET_SPINE_LOCAL[i + 1]) * 0.96;
      expect(idleNodes[i + 1].distanceTo(idleNodes[i])).toBeCloseTo(expectedLen, 2);
    }

    // 3b. Sprinting forward (+Z): inertia & slipstream trail the netting cleanly behind the hoop!
    for (let i = 0; i < 60; i++) {
      handle.root.position.z += 4.4 * (1 / 60);
      headCenter.set(handle.root.position.x, 0.76, handle.root.position.z + 0.02);
      torsoCenter.set(handle.root.position.x, 0.36, handle.root.position.z);
      applySpecializedToolAnimation(handle, 'critter_net', 'none', 0, 'idle', 'walk', i / 60, false, true);
      handle.root.updateMatrixWorld(true);
      sim.step(1 / 60, (45 + i) / 60, { headCenterWorld: headCenter, torsoCenterWorld: torsoCenter, weather: 'rain', moveSpeed: 4.4 });
    }
    const runNodes = sim.getWorldNodes();
    // Trailing cleanly backward behind hoop mouth!
    expect(runNodes[4].z).toBeLessThan(runNodes[0].z - 0.32);
    // Every free node stays finite AND strictly deflected outside Pip's head sphere!
    for (let i = 1; i < 5; i++) {
      expect(Number.isFinite(runNodes[i].x) && Number.isFinite(runNodes[i].y) && Number.isFinite(runNodes[i].z)).toBe(true);
      expect(runNodes[i].distanceTo(headCenter)).toBeGreaterThanOrEqual(0.36);
    }
    // Bones rotated cleanly away from identity to animate the SkinnedMesh!
    expect((clonedBones[1] as THREE.Bone).quaternion.angleTo(new THREE.Quaternion())).toBeGreaterThan(0.15);
  });

  it('holds Shovel right-side-up with D-handle above paw, spade blade angled down-forward, and concave scoop facing UP', () => {
    const handle = makeMockDogHandle();
    const shovelRoot = new THREE.Group();
    shovelRoot.position.set(0, 0.01, 0);
    shovelRoot.scale.setScalar(0.96);
    handle.toolWrapper!.add(shovelRoot);

    const evalPts = (action: 'none' | 'shovel_dig', progress: number) => {
      for (const r of Object.values(handle.rigBones!)) {
        r.bone.position.copy(r.restPos);
        r.bone.quaternion.copy(r.restQuat);
      }
      applySpecializedToolAnimation(handle, 'shovel', action, progress, 'idle', 'idle', 0);
      handle.root.updateMatrixWorld(true);
      // Exact shovel.glb coordinates: D-handle at -Y, spade tip at +Y, concave scoop face toward +Z
      const dHandle = new THREE.Vector3(0, -0.24, 0).applyMatrix4(shovelRoot.matrixWorld);
      const bladeMid = new THREE.Vector3(0, 0.50, 0).applyMatrix4(shovelRoot.matrixWorld);
      const bladeTip = new THREE.Vector3(0, 0.72, 0).applyMatrix4(shovelRoot.matrixWorld);
      const scoopFacePt = new THREE.Vector3(0, 0.50, 0.10).applyMatrix4(shovelRoot.matrixWorld);
      const scoopNormal = scoopFacePt.clone().sub(bladeMid).normalize();
      return { dHandle, bladeTip, scoopNormal };
    };

    // 1. Carry pose: D-handle ABOVE blade tip, blade tip forward & hovering cleanly above turf, scoop face UP!
    const carry = evalPts('none', 0);
    expect(carry.dHandle.y, 'D-handle must sit above the spade blade tip').toBeGreaterThan(carry.bladeTip.y + 0.25);
    expect(carry.bladeTip.z, 'Spade blade must point forward').toBeGreaterThan(carry.dHandle.z + 0.55);
    expect(carry.bladeTip.y, 'Spade blade should hover cleanly above the ground while carrying').toBeGreaterThan(0.05);
    expect(carry.scoopNormal.y, 'Concave scoop & paw emblem must face UP (not flipped upside-down!)').toBeGreaterThan(0.8);

    // 2. Stomp dig pose: spade tip plunges sharply downward while concave scoop stays facing up-forward!
    const stomp = evalPts('shovel_dig', 0.45);
    expect(stomp.dHandle.y).toBeGreaterThan(stomp.bladeTip.y + 0.65);
    expect(stomp.scoopNormal.y).toBeGreaterThan(0.45);
    expect(stomp.scoopNormal.z).toBeGreaterThan(0.6);

    // 3. Scoop-toss pose: spade blade arcs sharply upward above the D-handle to fling dirt!
    const toss = evalPts('shovel_dig', 0.74);
    expect(toss.bladeTip.y).toBeGreaterThan(toss.dHandle.y + 0.45);
  });

  it('animates Kyoto Zen garden trailing-rake drag posture and ground-locked 2-point trailer kinematics cleanly', () => {
    const handle = makeMockDogHandle();

    // 1. Walking drag posture has grounded low hips, forward lean, trailing right arm (+rx backward!), and counter-rotated torso
    const walkPose = evaluateZenRakePose(true, 1.75, 0.4);
    const idlePose = evaluateZenRakePose(false, 0, 0.4);
    expect(walkPose.hipY).toBeLessThan(0); // centered low stance
    expect(walkPose.spinePitch).toBeGreaterThan(0.12); // core leans gently forward into pull
    expect(walkPose.armR[0]).toBeGreaterThan(0.65); // right paw reaches BACKWARD behind right hip!
    expect(walkPose.spineYaw).toBeLessThan(-0.05); // torso angles slightly toward trailing handle
    expect(walkPose.armR[0]).toBeGreaterThan(idlePose.armR[0]); // deeper pull reach while walking than paused

    // 2. Skeletal application stays 100% finite with zero bone NaN across walking & paused cycles
    for (let i = 0; i < 20; i++) {
      for (const r of Object.values(handle.rigBones!)) {
        r.bone.position.copy(r.restPos);
        r.bone.quaternion.copy(r.restQuat);
      }
      applyZenRakeDragAnimation(handle, i < 12, i < 12 ? 1.75 : 0, i * 0.12);
      for (const r of Object.values(handle.rigBones!)) {
        const q = r.bone.quaternion;
        expect(Number.isFinite(q.x) && Number.isFinite(q.y) && Number.isFinite(q.z) && Number.isFinite(q.w)).toBe(true);
      }
    }

    // 3. 2-point tractor-trailer solver keeps comb head strictly trailing behind Pip on the sand at exact shaft length!
    const solver = new ZenTrailingRakeSolver(1.06);
    const sandY = 1.46;
    const grip = new THREE.Vector3(16.0, sandY + 0.34, 6.5);
    solver.step(grip, Math.PI * 0.5, () => sandY, 1 / 60); // facing +X

    // Initial comb head spawns directly behind Pip (-X) flush on the sand
    expect(solver.headPos.x).toBeLessThan(grip.x - 0.85);
    expect(solver.headPos.y).toBeCloseTo(sandY, 4);
    expect(solver.headPos.distanceTo(grip)).toBeCloseTo(1.06, 2);

    // Walk forward (+X) then curve north (-Z): comb head drags smoothly along the curve & stays locked to sandY!
    for (let i = 0; i < 40; i++) {
      grip.x += 0.03;
      if (i > 20) grip.z -= 0.025;
      const yaw = i > 20 ? Math.atan2(0.03, -0.025) : Math.PI * 0.5;
      solver.step(grip, yaw, () => sandY, 1 / 60);
      expect(solver.headPos.y).toBeCloseTo(sandY, 4);
      expect(solver.headPos.distanceTo(grip)).toBeCloseTo(1.06, 2);
    }
    expect(solver.headPos.x).toBeLessThan(grip.x - 0.5);
    expect(solver.headPos.z).toBeGreaterThan(grip.z + 0.25); // trailing south behind Pip's north curve!

    // 4. Engine slows walk pace to serene meditative kinhin speed while dragging the Zen rake
    const engine = new GameEngine();
    engine.state.player.x = HOME_ZEN_GARDEN.centerX;
    engine.state.player.z = HOME_ZEN_GARDEN.centerZ;
    engine.state.player.y = HOME_ZEN_GARDEN.elevation;
    expect(engine.toggleZenRakeMode()).toBe(true);
    engine.setMoveInput(1, 0);
    engine.setMoveModifiers({ sprint: true });
    engine.step(0.05);
    expect(engine.getPlayerGroundSpeed()).toBeGreaterThan(1.0);
    expect(engine.getPlayerGroundSpeed()).toBeLessThan(2.0); // calm meditative pace even if sprint held!
  });

  it('orients the Watering Can upright with spout facing forward (+Z) at idle and tilts downward (-Y) during water_pour', () => {
    const handle = makeMockDogHandle();
    handle.currentTool = 'watering_can';
    const wrap = handle.toolWrapper!;

    // Local watering_can.glb geometry: upright +Y, spout pointing toward -Z
    const localUp = new THREE.Vector3(0, 1, 0);
    const localSpout = new THREE.Vector3(0, 0, -1);

    // 1. Idle carry: rim stays upright (+Y > 0.85) and spout faces forward (+Z > 0.85, NOT straight up into Pip's face!)
    applySpecializedToolAnimation(handle, 'watering_can', 'none', 0, 'idle', 'idle', 0);
    handle.root.updateMatrixWorld(true);
    const worldQIdle = new THREE.Quaternion();
    wrap.getWorldQuaternion(worldQIdle);
    const idleUp = localUp.clone().applyQuaternion(worldQIdle);
    const idleSpout = localSpout.clone().applyQuaternion(worldQIdle);
    expect(idleUp.y).toBeGreaterThan(0.85);
    expect(idleSpout.z).toBeGreaterThan(0.85);

    // 2. Mid-pour: spout pitches distinctly downward (-Y) toward the flower bed ahead!
    applySpecializedToolAnimation(handle, 'watering_can', 'water_pour', 0.45, 'idle', 'interact', 0);
    handle.root.updateMatrixWorld(true);
    const worldQPour = new THREE.Quaternion();
    wrap.getWorldQuaternion(worldQPour);
    const pourSpout = localSpout.clone().applyQuaternion(worldQPour);
    expect(pourSpout.y).toBeLessThan(-0.35);
    expect(pourSpout.z).toBeGreaterThan(0.4);
  });
});
