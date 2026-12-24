import * as THREE from 'three';
import type { ToolId } from '../data/types';
import type { CharacterAnimState, FishingState, ToolActionKind } from '../game/worldMap';
import type { LoadedAssetHandle } from './AssetManager';
import type { ProceduralDogRig } from './builders';

export interface ToolPoseState {
  // Body & spine character-space Euler deltas (order YXZ: rz roll, rx pitch, ry yaw)
  hipY: number;
  hipZ: number;
  hipPitch: number;
  hipYaw: number;
  spinePitch: number;
  spineYaw: number;
  spineRoll: number;
  chestPitch: number;
  chestYaw: number;
  chestRoll: number;
  headPitch: number;
  headYaw: number;
  headRoll: number;
  earBounce: number;
  tailWag: number;
  // Arms (character-space YXZ Euler delta premultiplied onto rest Arm_R / Arm_L)
  armR: [number, number, number];
  armL: [number, number, number];
  armLWeight: number;
  // Legs (applied only when standing still so walking footsteps stay synced!)
  legRPitch: number;
  legRYaw: number;
  legLPitch: number;
  legLYaw: number;
  // Tool character-space orientation (pitch: - up / + down, yaw: + left / - right, roll: spin around shaft, cant: + lean outward to right -X)
  toolPitch: number;
  toolYaw: number;
  toolRoll: number;
  toolCant: number;
  // Optional wrist micro-offset in ToolMount local space
  toolOffsetY: number;
}

const ZERO_POSE: ToolPoseState = {
  hipY: 0, hipZ: 0, hipPitch: 0, hipYaw: 0,
  spinePitch: 0, spineYaw: 0, spineRoll: 0,
  chestPitch: 0, chestYaw: 0, chestRoll: 0,
  headPitch: 0, headYaw: 0, headRoll: 0,
  earBounce: 0, tailWag: 0,
  armR: [0, 0, 0], armL: [0, 0, 0], armLWeight: 0,
  legRPitch: 0, legRYaw: 0, legLPitch: 0, legLYaw: 0,
  toolPitch: -0.45, toolYaw: 0, toolRoll: 0, toolCant: 0, toolOffsetY: 0
};

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => {
  const u = clamp01(t);
  return u * u * (3 - 2 * u);
};
const easeOutBack = (t: number) => {
  const u = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
};
const easeInOutCubic = (t: number) => {
  const u = clamp01(t);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
};

function makePose(partial: Partial<ToolPoseState>): ToolPoseState {
  return {
    ...ZERO_POSE,
    ...partial,
    armR: partial.armR ? [partial.armR[0], partial.armR[1], partial.armR[2]] : [0, 0, 0],
    armL: partial.armL ? [partial.armL[0], partial.armL[1], partial.armL[2]] : [0, 0, 0]
  };
}

function lerpPose(a: ToolPoseState, b: ToolPoseState, u: number, out: ToolPoseState): ToolPoseState {
  out.hipY = lerp(a.hipY, b.hipY, u);
  out.hipZ = lerp(a.hipZ, b.hipZ, u);
  out.hipPitch = lerp(a.hipPitch, b.hipPitch, u);
  out.hipYaw = lerp(a.hipYaw, b.hipYaw, u);
  out.spinePitch = lerp(a.spinePitch, b.spinePitch, u);
  out.spineYaw = lerp(a.spineYaw, b.spineYaw, u);
  out.spineRoll = lerp(a.spineRoll, b.spineRoll, u);
  out.chestPitch = lerp(a.chestPitch, b.chestPitch, u);
  out.chestYaw = lerp(a.chestYaw, b.chestYaw, u);
  out.chestRoll = lerp(a.chestRoll, b.chestRoll, u);
  out.headPitch = lerp(a.headPitch, b.headPitch, u);
  out.headYaw = lerp(a.headYaw, b.headYaw, u);
  out.headRoll = lerp(a.headRoll, b.headRoll, u);
  out.earBounce = lerp(a.earBounce, b.earBounce, u);
  out.tailWag = lerp(a.tailWag, b.tailWag, u);
  out.armR[0] = lerp(a.armR[0], b.armR[0], u);
  out.armR[1] = lerp(a.armR[1], b.armR[1], u);
  out.armR[2] = lerp(a.armR[2], b.armR[2], u);
  out.armL[0] = lerp(a.armL[0], b.armL[0], u);
  out.armL[1] = lerp(a.armL[1], b.armL[1], u);
  out.armL[2] = lerp(a.armL[2], b.armL[2], u);
  out.armLWeight = lerp(a.armLWeight, b.armLWeight, u);
  out.legRPitch = lerp(a.legRPitch, b.legRPitch, u);
  out.legRYaw = lerp(a.legRYaw, b.legRYaw, u);
  out.legLPitch = lerp(a.legLPitch, b.legLPitch, u);
  out.legLYaw = lerp(a.legLYaw, b.legLYaw, u);
  out.toolPitch = lerp(a.toolPitch, b.toolPitch, u);
  out.toolYaw = lerp(a.toolYaw, b.toolYaw, u);
  out.toolRoll = lerp(a.toolRoll, b.toolRoll, u);
  out.toolCant = lerp(a.toolCant, b.toolCant, u);
  out.toolOffsetY = lerp(a.toolOffsetY, b.toolOffsetY, u);
  return out;
}

// ============================================================================
// Signature Carry Poses (distinct resting silhouette for every single tool!)
// ============================================================================
const CARRY_POSES: Record<ToolId, ToolPoseState> = {
  // Fishing Rod: poised angled forward-up carry, ready to cast
  fishing_rod: makePose({
    armR: [-0.36, 0.06, 0.34],
    toolPitch: -0.52,
    toolYaw: 0.04,
    toolRoll: 0
  }),
  // Critter Net: elevated ACNH over-right-shoulder carry angled cleanly outward away from Pip's head & right ear!
  critter_net: makePose({
    armR: [-0.88, -0.20, -0.38],
    toolPitch: -1.22,
    toolYaw: 0.24,
    toolRoll: 0.22,
    toolCant: 0.44
  }),
  // Shovel: natural dig-ready carry — D-handle UP above paw, spade blade angled down-forward hovering cleanly above grass, concave scoop & paw emblem facing UP!
  shovel: makePose({
    armR: [-0.98, 0.12, 0.34],
    toolPitch: 0.32,
    toolYaw: 0.06,
    toolRoll: Math.PI,
    toolCant: 0.12,
    toolOffsetY: 0.02
  }),
  // Axe: weighty low lumberjack side carry with blade slightly angled out
  axe: makePose({
    armR: [-0.14, -0.08, 0.24],
    toolPitch: -0.32,
    toolYaw: -0.12,
    toolRoll: 0.32
  }),
  // Watering Can: cozy garden-side carry held upright with spout angled cheerfully forward!
  watering_can: makePose({
    armR: [-0.26, 0.08, 0.28],
    toolPitch: -0.12,
    toolYaw: 0.04,
    toolRoll: 0.0
  })
};

// ============================================================================
// 1. FISHING ROD — Cast Windup -> Snappy Whip -> Waiting -> Nibbling -> Biting -> Reel Heave
// ============================================================================
const FISH_CAST_WINDUP = makePose({
  hipY: -0.025, hipZ: -0.03,
  spinePitch: -0.18, spineYaw: -0.14,
  chestPitch: -0.20, chestYaw: -0.18,
  headPitch: -0.12, headYaw: 0.24,
  earBounce: -0.22,
  armR: [-2.18, -0.16, 0.50],
  armL: [0.32, 0.16, -0.12], armLWeight: 0.85,
  legLPitch: -0.18, legRPitch: 0.22,
  toolPitch: -2.14, toolYaw: -0.18, toolRoll: 0
});

const FISH_CAST_WHIP = makePose({
  hipY: -0.015, hipZ: 0.05,
  spinePitch: 0.20, spineYaw: 0.10,
  chestPitch: 0.18, chestYaw: 0.12,
  headPitch: 0.08, headYaw: -0.16,
  earBounce: 0.26, tailWag: 0.18,
  armR: [-0.88, 0.14, 0.56],
  armL: [0.36, 0.12, -0.22], armLWeight: 0.75,
  legLPitch: 0.22, legRPitch: -0.24,
  toolPitch: 0.16, toolYaw: 0.05, toolRoll: 0
});

const FISH_WAIT = makePose({
  hipY: -0.01, hipZ: 0.02,
  spinePitch: 0.10, chestPitch: 0.08,
  headPitch: 0.10,
  armR: [-1.02, 0.16, 0.58],
  armL: [-0.96, -0.24, -0.58], armLWeight: 0.92,
  legLPitch: -0.06, legRPitch: 0.06,
  toolPitch: -0.34, toolYaw: 0.0, toolRoll: 0
});

const FISH_BITE = makePose({
  hipY: -0.042, hipZ: -0.045,
  spinePitch: -0.18, chestPitch: -0.18,
  headPitch: -0.06, earBounce: 0.30,
  armR: [-1.52, 0.14, 0.58],
  armL: [-1.42, -0.20, -0.58], armLWeight: 1.0,
  legLPitch: -0.24, legRPitch: -0.20,
  toolPitch: -0.92, toolYaw: 0.0, toolRoll: 0
});

const FISH_REEL_PEAK = makePose({
  hipY: 0.115, hipZ: -0.04,
  spinePitch: -0.24, chestPitch: -0.22,
  headPitch: -0.22, earBounce: 0.36, tailWag: 0.42,
  armR: [-2.28, 0.08, 0.54],
  armL: [-2.12, -0.12, -0.54], armLWeight: 1.0,
  legLPitch: 0.32, legRPitch: 0.32,
  toolPitch: -1.96, toolYaw: 0.0, toolRoll: 0
});

// ============================================================================
// 2. CRITTER NET — High Overhead Cock -> Crisp Ground Swoop -> Comedic Scoop-Hold -> Spring Lift
// ============================================================================
const NET_CREEP = makePose({
  hipY: -0.026, hipZ: 0.015,
  spinePitch: 0.14, spineYaw: -0.08,
  chestPitch: 0.12, chestYaw: -0.10,
  headPitch: 0.08, headYaw: 0.14,
  earBounce: -0.10,
  armR: [-1.18, -0.24, -0.18],
  armL: [0.22, 0.14, -0.18], armLWeight: 0.55,
  toolPitch: -1.58, toolYaw: 0.22, toolRoll: 0.28, toolCant: 0.44
});

const NET_WINDUP = makePose({
  hipY: -0.032, hipZ: -0.025,
  spinePitch: -0.15, spineYaw: -0.20,
  chestPitch: -0.15, chestYaw: -0.24,
  headPitch: -0.10, headYaw: 0.32,
  earBounce: -0.26,
  armR: [-2.18, -0.24, -0.12],
  armL: [0.34, 0.16, -0.16], armLWeight: 0.85,
  legLPitch: -0.14, legRPitch: 0.22,
  toolPitch: -2.18, toolYaw: 0.16, toolRoll: 0.20, toolCant: 0.34
});

const NET_SWOOP = makePose({
  hipY: -0.048, hipZ: 0.075,
  spinePitch: 0.30, spineYaw: 0.14,
  chestPitch: 0.26, chestYaw: 0.18,
  headPitch: 0.22, headYaw: -0.22,
  earBounce: 0.34, tailWag: 0.22,
  armR: [-0.82, 0.22, 0.58],
  armL: [0.48, 0.14, -0.26], armLWeight: 0.90,
  legLPitch: -0.34, legRPitch: 0.32,
  toolPitch: 0.64, toolYaw: 0.12, toolRoll: 0,
  toolOffsetY: 0.02
});

const NET_HOLD = makePose({
  hipY: -0.036, hipZ: 0.055,
  spinePitch: 0.22, spineYaw: 0.08,
  chestPitch: 0.18, chestYaw: 0.10,
  headPitch: 0.28, headYaw: -0.12, headRoll: 0.12,
  earBounce: 0.12,
  armR: [-0.92, 0.18, 0.58],
  armL: [0.24, 0.08, -0.20], armLWeight: 0.72,
  legLPitch: -0.26, legRPitch: 0.24,
  toolPitch: 0.42, toolYaw: 0.05, toolRoll: 0
});

// ============================================================================
// 3. SHOVEL — Two-Paw Vertical Plunge -> Cute Foot-Push/Stomp -> Leverage Scoop-Toss Up!
// (toolRoll = Math.PI keeps shovel.glb's +Z concave scoop & paw emblem facing UP right-side-up!)
// ============================================================================
const SHOVEL_AIM = makePose({
  hipY: 0.02, hipZ: 0.02,
  spinePitch: 0.12, spineYaw: 0.04,
  chestPitch: 0.10, chestYaw: 0.04,
  headPitch: 0.18,
  armR: [-1.42, 0.22, 0.58],
  armL: [-1.36, -0.26, -0.58], armLWeight: 1.0,
  legRPitch: -0.28, legLPitch: 0.06,
  toolPitch: 0.72, toolYaw: 0.06, toolRoll: Math.PI,
  toolOffsetY: -0.06
});

const SHOVEL_STOMP = makePose({
  hipY: -0.028, hipZ: 0.048,
  spinePitch: 0.20, spineYaw: 0.05,
  chestPitch: 0.16, chestYaw: 0.06,
  headPitch: 0.22,
  earBounce: 0.28,
  armR: [-1.24, 0.22, 0.58],
  armL: [-1.20, -0.26, -0.58], armLWeight: 1.0,
  // Signature cute Animal Crossing foot-stomp onto the shovel rim with spade blade visibly angled into top turf!
  legRPitch: -0.98, legRYaw: 0.14,
  legLPitch: 0.14,
  toolPitch: 0.92, toolYaw: 0.06, toolRoll: Math.PI,
  toolOffsetY: -0.09
});

const SHOVEL_TOSS = makePose({
  hipY: 0.055, hipZ: -0.02,
  spinePitch: -0.20, spineYaw: -0.26, spineRoll: -0.08,
  chestPitch: -0.18, chestYaw: -0.30, chestRoll: -0.06,
  headPitch: -0.14, headYaw: 0.36,
  earBounce: -0.26, tailWag: 0.30,
  armR: [-1.84, -0.34, 0.46],
  armL: [-1.38, -0.18, -0.50], armLWeight: 0.92,
  legRPitch: 0.14, legLPitch: -0.16,
  toolPitch: -1.08, toolYaw: -0.52, toolRoll: Math.PI + 0.34,
  toolOffsetY: 0.04
});

// ============================================================================
// 4. AXE — Heavy Horizontal Lumberjack Backswing -> Explosive Right-to-Left Chop -> Recoil!
// ============================================================================
const AXE_BACKSWING = makePose({
  hipY: -0.02, hipZ: -0.02, hipYaw: -0.20,
  spinePitch: -0.08, spineYaw: -0.38, spineRoll: -0.08,
  chestPitch: -0.08, chestYaw: -0.50, chestRoll: -0.08,
  // Counter-rotate head strongly left so Pip keeps both glossy eyes locked on the tree trunk!
  headPitch: 0.04, headYaw: 0.90,
  earBounce: -0.22,
  armR: [-1.46, -0.96, 0.52],
  armL: [-1.32, -0.90, -0.52], armLWeight: 1.0,
  legRPitch: 0.24, legRYaw: -0.20,
  legLPitch: -0.22, legLYaw: 0.14,
  // Axe lifted cleanly above grass in the horizontal chopping plane (roll ~ +pi/2 -> sharp blade faces forward/left!)
  toolPitch: -0.36, toolYaw: -1.68, toolRoll: 1.52
});

const AXE_IMPACT = makePose({
  hipY: -0.036, hipZ: 0.055, hipYaw: 0.08,
  spinePitch: 0.14, spineYaw: 0.10, spineRoll: 0.04,
  chestPitch: 0.14, chestYaw: 0.16, chestRoll: 0.05,
  headPitch: 0.06, headYaw: -0.26,
  earBounce: 0.34, tailWag: 0.24,
  armR: [-1.24, 0.14, 0.55],
  armL: [-1.18, -0.16, -0.55], armLWeight: 1.0,
  legRPitch: -0.14, legLPitch: -0.26,
  toolPitch: 0.05, toolYaw: 0.12, toolRoll: 1.57
});

const AXE_FOLLOW = makePose({
  hipY: -0.012, hipZ: 0.04, hipYaw: 0.22,
  spinePitch: 0.16, spineYaw: 0.30, spineRoll: 0.09,
  chestPitch: 0.18, chestYaw: 0.44, chestRoll: 0.08,
  headPitch: 0.05, headYaw: -0.68,
  earBounce: 0.24,
  armR: [-1.18, 0.72, 0.54],
  armL: [-1.06, 0.44, -0.54], armLWeight: 0.95,
  legRPitch: -0.22, legLPitch: 0.18,
  toolPitch: -0.10, toolYaw: 1.24, toolRoll: 1.52
});

// ============================================================================
// 5. WATERING CAN — Gentle Forward Lean & Tilted Spout Sprinkle!
// ============================================================================
const WATER_POUR_POSE = makePose({
  hipY: -0.018, hipZ: 0.032,
  spinePitch: 0.18, chestPitch: 0.14,
  headPitch: 0.20, earBounce: 0.16, tailWag: 0.20,
  armR: [-1.12, 0.12, 0.42],
  armL: [0.16, 0.08, -0.18], armLWeight: 0.45,
  toolPitch: 0.76, toolYaw: 0.06, toolRoll: 0.08,
  toolOffsetY: 0.04
});

/**
 * Computes the complete specialized full-body + tool pose for any tool, action phase, and progress (0..1).
 * Pure math (no Three.js scene mutations) so it is trivially unit-tested and shared by GLB + procedural rigs!
 */
export function evaluateToolPose(
  tool: ToolId,
  action: ToolActionKind,
  progress: number,
  fishingPhase: FishingState['phase'],
  t: number,
  out: ToolPoseState = makePose({}),
  isCreeping = false,
  isSprinting = false
): ToolPoseState {
  const carry = CARRY_POSES[tool];
  const p = clamp01(progress);

  // 1. Active Fishing Rod States (Cast, Waiting, Nibbling, Biting, Reel-In)
  if (tool === 'fishing_rod') {
    if (action === 'fishing_cast') {
      if (p < 0.34) {
        lerpPose(carry, FISH_CAST_WINDUP, easeInOutCubic(p / 0.34), out);
      } else if (p < 0.62) {
        lerpPose(FISH_CAST_WINDUP, FISH_CAST_WHIP, smooth((p - 0.34) / 0.28), out);
      } else {
        const endPose = fishingPhase === 'idle' ? carry : FISH_WAIT;
        const u = (p - 0.62) / 0.38;
        lerpPose(FISH_CAST_WHIP, endPose, smooth(u), out);
        // Elastic bamboo rod spring-recoil vibration right after the whip!
        const spring = Math.sin(u * Math.PI * 2.6) * Math.exp(-u * 3.8) * 0.24;
        out.toolPitch += spring;
        out.armR[0] += spring * 0.35;
      }
      return out;
    }

    if (action === 'fishing_reel') {
      if (p < 0.22) {
        lerpPose(FISH_BITE, FISH_REEL_PEAK, easeInOutCubic(p / 0.22), out);
      } else if (p < 0.56) {
        lerpPose(FISH_REEL_PEAK, FISH_REEL_PEAK, 0, out);
        // Smooth airborne hang & happy wiggle right at apex of the heave (zero discontinuity at p=0.22!)
        const u = (p - 0.22) / 0.34;
        out.hipY = 0.115 * Math.cos(u * Math.PI * 0.46);
        out.chestRoll = Math.sin(u * Math.PI * 3) * 0.08;
        out.tailWag = Math.sin(u * Math.PI * 6) * 0.45;
      } else {
        const u = (p - 0.56) / 0.44;
        lerpPose(FISH_REEL_PEAK, carry, smooth(u), out);
        out.hipY = lerp(0.115 * Math.cos(Math.PI * 0.46), carry.hipY, smooth(u));
      }
      return out;
    }

    if (fishingPhase === 'waiting') {
      lerpPose(FISH_WAIT, FISH_WAIT, 0, out);
      const breathe = Math.sin(t * 2.5);
      out.hipY += breathe * 0.008;
      out.toolPitch += breathe * 0.045;
      out.armR[0] += breathe * 0.03;
      out.armL[0] += breathe * 0.03;
      out.headYaw = Math.sin(t * 1.15) * 0.09;
      out.headRoll = Math.sin(t * 1.15) * 0.05;
      out.tailWag = Math.sin(t * 3.4) * 0.12;
      return out;
    }

    if (fishingPhase === 'nibbling') {
      lerpPose(FISH_WAIT, FISH_WAIT, 0, out);
      // Rhythmic eager rod-tip dips & perked ears as the fish pokes the bobber!
      const tug = Math.max(0, Math.sin(t * 17.5));
      const pulse = tug * tug;
      out.hipY -= pulse * 0.022;
      out.spinePitch += pulse * 0.10;
      out.chestPitch += pulse * 0.08;
      out.toolPitch += pulse * 0.30;
      out.armR[0] += pulse * 0.14;
      out.armL[0] += pulse * 0.14;
      out.earBounce = 0.22 + pulse * 0.20;
      out.tailWag = Math.sin(t * 14) * 0.24;
      return out;
    }

    if (fishingPhase === 'biting') {
      lerpPose(FISH_BITE, FISH_BITE, 0, out);
      // Urgent tug-of-war quiver against a taut rod!
      const vib = Math.sin(t * 38);
      const pull = Math.sin(t * 12) * 0.5 + 0.5;
      out.hipY -= pull * 0.018;
      out.spinePitch -= pull * 0.08;
      out.chestRoll = vib * 0.055;
      out.toolPitch += vib * 0.12 - pull * 0.10;
      out.toolYaw += Math.cos(t * 31) * 0.07;
      out.armR[0] += vib * 0.07;
      out.armL[0] += vib * 0.07;
      out.earBounce = 0.30 + Math.abs(vib) * 0.14;
      out.tailWag = Math.sin(t * 28) * 0.48;
      return out;
    }
  }

  // 2. Critter Net: High Overhead Windup -> Crisp Swoop -> Comedic Scoop-Hold -> Springy Lift
  if (action === 'net_swing') {
    if (p < 0.25) {
      lerpPose(carry, NET_WINDUP, easeInOutCubic(p / 0.25), out);
    } else if (p < 0.48) {
      const u = (p - 0.25) / 0.23;
      lerpPose(NET_WINDUP, NET_SWOOP, Math.min(1.06, easeOutBack(u) * 0.96), out);
    } else if (p < 0.75) {
      const u = (p - 0.48) / 0.27;
      lerpPose(NET_SWOOP, NET_HOLD, smooth(u), out);
      // Cute attentive little head peek ("did I catch it?!")
      out.headRoll += Math.sin(u * Math.PI) * 0.14;
    } else {
      lerpPose(NET_HOLD, carry, smooth((p - 0.75) / 0.25), out);
    }
    return out;
  }

  // 3. Shovel: Two-Paw Vertical Aim -> Ground Plunge + Foot-Stomp -> Leverage Scoop-Toss Up!
  if (action === 'shovel_dig') {
    if (p < 0.18) {
      lerpPose(carry, SHOVEL_AIM, easeInOutCubic(p / 0.18), out);
    } else if (p < 0.46) {
      const u = (p - 0.18) / 0.28;
      lerpPose(SHOVEL_AIM, SHOVEL_STOMP, smooth(u), out);
      // Crisp foot-push impact bounce at peak of stomp!
      if (u > 0.55) {
        const b = Math.sin(((u - 0.55) / 0.45) * Math.PI) * 0.018;
        out.hipY -= b;
      }
    } else if (p < 0.74) {
      const u = (p - 0.46) / 0.28;
      lerpPose(SHOVEL_STOMP, SHOVEL_TOSS, easeInOutCubic(u), out);
    } else {
      lerpPose(SHOVEL_TOSS, carry, smooth((p - 0.74) / 0.26), out);
    }
    return out;
  }

  // 4. Axe: Heavy Wide-Right Horizontal Backswing -> Explosive Slash -> Tactile Recoil -> Settle
  if (action === 'axe_chop') {
    if (p < 0.34) {
      lerpPose(carry, AXE_BACKSWING, easeInOutCubic(p / 0.34), out);
    } else if (p < 0.50) {
      // Lightning-fast horizontal lumberjack slash right into the trunk!
      const u = (p - 0.34) / 0.16;
      lerpPose(AXE_BACKSWING, AXE_IMPACT, u * u, out);
    } else if (p < 0.68) {
      // Tactile wood-impact recoil bounce -> follow-through across left!
      const u = (p - 0.50) / 0.18;
      lerpPose(AXE_IMPACT, AXE_FOLLOW, smooth(u), out);
      const recoil = Math.sin(u * Math.PI * 2) * Math.exp(-u * 3.0) * 0.22;
      out.toolYaw -= recoil;
      out.chestYaw -= recoil * 0.35;
      out.earBounce += Math.abs(recoil) * 1.2;
    } else {
      lerpPose(AXE_FOLLOW, carry, smooth((p - 0.68) / 0.32), out);
    }
    return out;
  }

  // 5. Watering Can: Gentle tilt forward -> rhythmic sprinkle sway -> upright return
  if (action === 'water_pour') {
    if (p < 0.24) {
      lerpPose(carry, WATER_POUR_POSE, easeInOutCubic(p / 0.24), out);
    } else if (p < 0.78) {
      lerpPose(WATER_POUR_POSE, WATER_POUR_POSE, 0, out);
      const u = (p - 0.24) / 0.54;
      out.toolPitch += Math.sin(u * Math.PI * 3) * 0.10;
      out.toolYaw += Math.sin(u * Math.PI * 2) * 0.18;
      out.tailWag = Math.sin(u * Math.PI * 4) * 0.28;
    } else {
      lerpPose(WATER_POUR_POSE, carry, smooth((p - 0.78) / 0.22), out);
    }
    return out;
  }

  // Precision ACNH Critter Net Creep-Walk stance (hold Primary Action with net to sneak up poised to scoop!)
  if (tool === 'critter_net' && isCreeping) {
    lerpPose(NET_CREEP, NET_CREEP, 0, out);
    out.toolPitch += Math.sin(t * 3.8) * 0.025;
    out.earBounce += Math.sin(t * 3.8) * 0.03;
    return out;
  }

  // Default: Signature Resting Carry Pose (with gentle living idle bob + spirited sprint sweep for net!)
  lerpPose(carry, carry, 0, out);
  if (tool === 'critter_net' && isSprinting) {
    out.toolPitch -= 0.10 + Math.sin(t * 11.5) * 0.055;
    out.toolCant += 0.06;
  } else {
    out.toolPitch += Math.sin(t * 2.4) * 0.025;
  }
  return out;
}

// ============================================================================
// Reusable zero-GC scratch quaternions/eulers for 60fps skeletal application
// ============================================================================
const Q_BASE_TOOL = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI * 0.5);
const Q_BASE_WATERING_CAN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const qTmpA = new THREE.Quaternion();
const qTmpB = new THREE.Quaternion();
const qMountChar = new THREE.Quaternion();
const qDesiredTool = new THREE.Quaternion();
const qAxis = new THREE.Quaternion();
const eTmp = new THREE.Euler(0, 0, 0, 'YXZ');
const V_X = new THREE.Vector3(1, 0, 0);
const V_Y = new THREE.Vector3(0, 1, 0);
const V_Z = new THREE.Vector3(0, 0, 1);
const poseScratch = makePose({});
const zeroScratch = makePose({});

function setDeltaQuatYXZ(rx: number, ry: number, rz: number, target: THREE.Quaternion): THREE.Quaternion {
  eTmp.set(rx, ry, rz, 'YXZ');
  return target.setFromEuler(eTmp);
}

/**
 * Applies full specialized skeletal + character-space tool choreography onto any rigged dog `.glb`
 * right after `assetManager.updateMixer(...)`. Works identically across `player_pug.glb` and all 10 breeds!
 */
export function applySpecializedToolAnimation(
  handle: LoadedAssetHandle,
  tool: ToolId | null,
  action: ToolActionKind,
  progress: number,
  fishingPhase: FishingState['phase'],
  animState: CharacterAnimState,
  t: number,
  isCreeping = false,
  isSprinting = false
): void {
  const bones = handle.rigBones;
  if (!bones) return;

  // Always restore un-keyed leg bones to clean rest when not walking so repeated shovel stomps / axe stances NEVER drift!
  if (animState !== 'walk') {
    if (bones.Leg_L) bones.Leg_L.bone.quaternion.copy(bones.Leg_L.restQuat);
    if (bones.Leg_R) bones.Leg_R.bone.quaternion.copy(bones.Leg_R.restQuat);
  }
  if (bones.Hips) {
    bones.Hips.bone.position.z = bones.Hips.restPos.z;
    // Restore Hips Y baseline only when idle/interact so happy_wiggle/walk root bounce stays intact
    if (animState !== 'walk' && animState !== 'happy_wiggle') {
      bones.Hips.bone.position.y = bones.Hips.restPos.y;
    }
  }

  if (!tool) return;

  const isBusy = action !== 'none' || fishingPhase !== 'idle';
  const creepingNet = !isBusy && tool === 'critter_net' && isCreeping;
  // During pure celebration wiggle AFTER a swing finishes, let the joyful wiggle shine without arm lock
  if (!isBusy && !creepingNet && animState === 'happy_wiggle') {
    const carry = CARRY_POSES[tool];
    orientToolInCharSpace(handle, tool, carry.toolPitch, carry.toolYaw, carry.toolRoll, carry.toolCant, 0);
    return;
  }

  const pose = evaluateToolPose(tool, action, progress, fishingPhase, t, poseScratch, isCreeping, isSprinting);
  const walking = animState === 'walk';

  // When merely walking with a tool, soften arm carry lock so stride stays bouncy,
  // while keeping the Critter Net's right paw firmly angled outward clear of Pip's head & right ear!
  const bodyW = isBusy ? (walking ? 0.72 : 1.0) : (creepingNet ? 0.65 : 0);
  const armRW = isBusy || creepingNet ? 1.0 : (walking ? (tool === 'critter_net' ? 0.80 : 0.55) : 0.94);
  const armLW = isBusy || creepingNet ? pose.armLWeight * (walking ? 0.78 : 1.0) : 0;
  const legW = isBusy && !walking ? 1.0 : 0;

  // Hips root squash / hop / stance
  if (bones.Hips && bodyW > 0.001) {
    bones.Hips.bone.position.y += pose.hipY * bodyW;
    bones.Hips.bone.position.z += pose.hipZ * bodyW;
    setDeltaQuatYXZ(pose.hipPitch * bodyW, pose.hipYaw * bodyW, 0, qTmpA);
    bones.Hips.bone.quaternion.premultiply(qTmpA);
  }

  // Spine & Chest twist / lean
  if (bones.Spine && bodyW > 0.001) {
    setDeltaQuatYXZ(pose.spinePitch * bodyW, pose.spineYaw * bodyW, pose.spineRoll * bodyW, qTmpA);
    bones.Spine.bone.quaternion.premultiply(qTmpA);
  }
  if (bones.Chest && bodyW > 0.001) {
    setDeltaQuatYXZ(pose.chestPitch * bodyW, pose.chestYaw * bodyW, pose.chestRoll * bodyW, qTmpA);
    bones.Chest.bone.quaternion.premultiply(qTmpA);
  }

  // Head counter-rotation & expressive peek
  if (bones.Head && bodyW > 0.001) {
    setDeltaQuatYXZ(pose.headPitch * bodyW, pose.headYaw * bodyW, pose.headRoll * bodyW, qTmpA);
    bones.Head.bone.quaternion.premultiply(qTmpA);
  }

  // Cute floppy ear secondary follow-through
  if (bodyW > 0.001 && Math.abs(pose.earBounce) > 0.001) {
    const eb = pose.earBounce * bodyW;
    if (bones.Ear_L) {
      qTmpA.setFromAxisAngle(V_Z, -eb);
      bones.Ear_L.bone.quaternion.premultiply(qTmpA);
    }
    if (bones.Ear_R) {
      qTmpA.setFromAxisAngle(V_Z, eb);
      bones.Ear_R.bone.quaternion.premultiply(qTmpA);
    }
  }

  // Expressive tail wag (especially excited during fishing bites & catches!)
  if (bones.Tail_0 && bodyW > 0.001 && Math.abs(pose.tailWag) > 0.001) {
    qTmpA.setFromAxisAngle(V_Y, pose.tailWag * bodyW);
    bones.Tail_0.bone.quaternion.premultiply(qTmpA);
  }

  // Right Arm (primary tool paw) — compute cleanly from rest pose blended with mixer so arm angle is rock-solid!
  if (bones.Arm_R) {
    setDeltaQuatYXZ(pose.armR[0], pose.armR[1], pose.armR[2], qTmpA);
    qTmpB.copy(qTmpA).multiply(bones.Arm_R.restQuat);
    bones.Arm_R.bone.quaternion.slerp(qTmpB, armRW);
  }

  // Left Arm (two-handed grip on fishing rod, shovel, axe; counterbalance on net & cast!)
  if (bones.Arm_L && armLW > 0.001) {
    setDeltaQuatYXZ(pose.armL[0], pose.armL[1], pose.armL[2], qTmpA);
    qTmpB.copy(qTmpA).multiply(bones.Arm_L.restQuat);
    bones.Arm_L.bone.quaternion.slerp(qTmpB, armLW);
  }

  // Legs (shovel foot-stomp, net lunge, axe lumberjack stance, fishing reel hop!)
  if (legW > 0.001) {
    if (bones.Leg_R && (Math.abs(pose.legRPitch) > 0.001 || Math.abs(pose.legRYaw) > 0.001)) {
      setDeltaQuatYXZ(pose.legRPitch * legW, pose.legRYaw * legW, 0, qTmpA);
      bones.Leg_R.bone.quaternion.premultiply(qTmpA);
    }
    if (bones.Leg_L && (Math.abs(pose.legLPitch) > 0.001 || Math.abs(pose.legLYaw) > 0.001)) {
      setDeltaQuatYXZ(pose.legLPitch * legW, pose.legLYaw * legW, 0, qTmpA);
      bones.Leg_L.bone.quaternion.premultiply(qTmpA);
    }
  }

  // Orient the held tool directly in Pip's character space while locked to ToolMount paw pivot!
  orientToolInCharSpace(handle, tool, pose.toolPitch, pose.toolYaw, pose.toolRoll, pose.toolCant, pose.toolOffsetY);
}

/**
 * Sets `handle.toolWrapper.quaternion` so that the tool points along the exact desired
 * character-space (cant, pitch, yaw, roll) regardless of Arm_R rest roll or breed proportions.
 */
function orientToolInCharSpace(
  handle: LoadedAssetHandle,
  tool: ToolId,
  pitch: number,
  yaw: number,
  roll: number,
  cant: number,
  offsetY: number
): void {
  const wrap = handle.toolWrapper;
  const bones = handle.rigBones;
  if (!wrap || !bones) return;

  // Compute exact ToolMount orientation in character space: Hips * Spine * Chest * Arm_R * ToolMount
  qMountChar.identity();
  if (bones.Hips) qMountChar.multiply(bones.Hips.bone.quaternion);
  if (bones.Spine) qMountChar.multiply(bones.Spine.bone.quaternion);
  if (bones.Chest) qMountChar.multiply(bones.Chest.bone.quaternion);
  if (bones.Arm_R) qMountChar.multiply(bones.Arm_R.bone.quaternion);
  if (bones.ToolMount) qMountChar.multiply(bones.ToolMount.bone.quaternion);

  // Desired tool orientation in character space: Rz(cant) * Ry(yaw) * Rx(pitch) * Rz(roll) * baseQuat
  // (Standard tools align shaft +Y -> char +Z via Rx(+pi/2); watering_can is upright +Y with spout -Z -> Ry(pi) maps spout to +Z!)
  qDesiredTool.identity();
  if (Math.abs(cant) > 1e-5) {
    qAxis.setFromAxisAngle(V_Z, cant);
    qDesiredTool.multiply(qAxis);
  }
  qAxis.setFromAxisAngle(V_Y, yaw);
  qDesiredTool.multiply(qAxis);
  qAxis.setFromAxisAngle(V_X, pitch);
  qDesiredTool.multiply(qAxis);
  qAxis.setFromAxisAngle(V_Z, roll);
  qDesiredTool.multiply(qAxis);
  qDesiredTool.multiply(tool === 'watering_can' ? Q_BASE_WATERING_CAN : Q_BASE_TOOL);

  wrap.quaternion.copy(qMountChar).invert().multiply(qDesiredTool);
  wrap.position.set(0, offsetY, 0);
}

/**
 * Mirrors the exact same 4 specialized tool animations onto the procedural fallback dog rig!
 */
export function applyProceduralDogToolPose(
  rig: ProceduralDogRig,
  tool: ToolId | null,
  action: ToolActionKind,
  progress: number,
  fishingPhase: FishingState['phase'],
  animState: CharacterAnimState,
  t: number,
  isCreeping = false,
  isSprinting = false
): void {
  if (!tool) {
    rig.toolMount.rotation.set(0, 0, 0);
    rig.bodyPivot.rotation.x = 0;
    rig.bodyPivot.rotation.y = 0;
    return;
  }

  const isBusy = action !== 'none' || fishingPhase !== 'idle';
  const pose = evaluateToolPose(tool, action, progress, fishingPhase, t, zeroScratch, isCreeping, isSprinting);

  if (isBusy) {
    rig.bodyPivot.position.y += pose.hipY;
    rig.bodyPivot.rotation.x = (pose.spinePitch + pose.chestPitch) * 0.65;
    rig.bodyPivot.rotation.y = (pose.spineYaw + pose.chestYaw) * 0.65;
    rig.headGroup.rotation.x = pose.headPitch * 0.8;
    rig.headGroup.rotation.y = pose.headYaw * 0.8;
    if (Math.abs(pose.tailWag) > 0.01) {
      rig.tailGroup.rotation.y = pose.tailWag;
    }
    if (animState !== 'walk' && rig.legs.length >= 2) {
      // Front-right leg stomps forward for shovel dig or lunges for net!
      rig.legs[0].rotation.x = pose.legRPitch * 0.85;
      rig.legs[1].rotation.x = pose.legLPitch * 0.85;
    }
  } else {
    rig.bodyPivot.rotation.x = 0;
    rig.bodyPivot.rotation.y = 0;
    rig.headGroup.rotation.x = 0;
    rig.headGroup.rotation.y = 0;
  }

  // Procedural tools are pre-angled ~+0.55 rad forward-up in buildHeldToolMesh, so offset pitch relative to carry!
  rig.toolMount.rotation.order = 'YXZ';
  const procRoll = tool === 'shovel' ? pose.toolRoll - Math.PI : pose.toolRoll;
  rig.toolMount.rotation.set(pose.toolPitch + 0.52, pose.toolYaw, procRoll - pose.toolCant);
}

/**
 * Applies an adorable cozy seated pose (legs kicked playfully forward & gently swinging, relaxed paws on lap,
 * gentle head sway) onto any rigged dog `.glb` while resting on a park bench, stool, or cushion!
 */
export function applySeatedDogPose(handle: LoadedAssetHandle, t: number, phaseSeed = 0): void {
  const bones = handle.rigBones;
  if (!bones) return;
  const phase = t * 2.4 + phaseSeed;
  const kick = Math.sin(phase) * 0.12;

  if (bones.Hips) {
    bones.Hips.bone.position.y = bones.Hips.restPos.y - 0.06;
    bones.Hips.bone.position.z = bones.Hips.restPos.z;
    setDeltaQuatYXZ(-0.08, 0, 0, qTmpA);
    bones.Hips.bone.quaternion.premultiply(qTmpA);
  }
  if (bones.Leg_L) {
    bones.Leg_L.bone.quaternion.copy(bones.Leg_L.restQuat);
    setDeltaQuatYXZ(-1.26 + kick, 0.10, 0, qTmpA);
    bones.Leg_L.bone.quaternion.premultiply(qTmpA);
  }
  if (bones.Leg_R) {
    bones.Leg_R.bone.quaternion.copy(bones.Leg_R.restQuat);
    setDeltaQuatYXZ(-1.26 - kick, -0.10, 0, qTmpA);
    bones.Leg_R.bone.quaternion.premultiply(qTmpA);
  }
  if (bones.Arm_L) {
    setDeltaQuatYXZ(-0.52, -0.16, -0.12, qTmpA);
    qTmpB.copy(qTmpA).multiply(bones.Arm_L.restQuat);
    bones.Arm_L.bone.quaternion.slerp(qTmpB, 0.85);
  }
  if (bones.Arm_R) {
    setDeltaQuatYXZ(-0.52, 0.16, 0.12, qTmpA);
    qTmpB.copy(qTmpA).multiply(bones.Arm_R.restQuat);
    bones.Arm_R.bone.quaternion.slerp(qTmpB, 0.85);
  }
  if (bones.Head) {
    setDeltaQuatYXZ(0.04, Math.sin(t * 0.85 + phaseSeed) * 0.18, Math.cos(t * 1.1 + phaseSeed) * 0.05, qTmpA);
    bones.Head.bone.quaternion.premultiply(qTmpA);
  }
  if (bones.Tail_0) {
    qTmpA.setFromAxisAngle(V_Y, Math.sin(t * 4.2 + phaseSeed) * 0.16);
    bones.Tail_0.bone.quaternion.premultiply(qTmpA);
  }
}

/** Mirrors the cozy seated bench pose onto the procedural fallback dog rig. */
export function applySeatedProceduralDogPose(rig: ProceduralDogRig, t: number, phaseSeed = 0): void {
  const kick = Math.sin(t * 2.4 + phaseSeed) * 0.14;
  rig.bodyPivot.position.y -= 0.06;
  rig.bodyPivot.rotation.x = -0.06;
  rig.headGroup.rotation.y = Math.sin(t * 0.85 + phaseSeed) * 0.2;
  if (rig.legs.length >= 2) {
    rig.legs[0].rotation.x = -1.15 + kick;
    rig.legs[1].rotation.x = -1.15 - kick;
  }
}

// ============================================================================
// 5. KYOTO ZEN GARDEN TRAILING-RAKE DRAG ANIMATION (Real Karesansui Samonbiki!)
// ============================================================================
// Modeled directly on real full-size Kyoto Zen garden raking posture:
//  - Low centered hips + gentle forward core-driven pulling lean (never stiff-arm yanking!)
//  - Right arm reaching back-and-down beside hip gripping the long trailing wooden kumade handle
//  - Subtle torso counter-rotation + soft glance over trailing shoulder checking parallel furrows
//  - Measured mindful weight-shift sway & gentle left-arm counterbalance synced to footsteps!

const zenRakePoseScratch = makePose({});

export function evaluateZenRakePose(
  isWalking: boolean,
  groundSpeedMps: number,
  t: number,
  out: ToolPoseState = makePose({}),
  catchStrain = 0
): ToolPoseState {
  // Stride frequency synced cleanly to Pip's calm meditative raking walk (~1.22m per full 2-step cycle)
  const strideFreq = Math.max(2.4, (Math.max(0.6, groundSpeedMps) / 1.22) * Math.PI * 2);
  const ph = t * strideFreq;
  const breath = Math.sin(t * 2.1);
  const tug = Math.max(0, Math.min(1, catchStrain));

  if (isWalking || tug > 0.05) {
    const stepW = isWalking ? 1 : 0;
    const tugVib = tug > 0.05 ? Math.sin(t * 28) * 0.035 * tug : 0;
    out.hipY = -0.032 - tug * 0.014 + Math.sin(ph * 2) * 0.009 * stepW;
    out.hipZ = 0.036 + tug * 0.024 + Math.cos(ph * 2) * 0.008 * stepW;
    out.hipPitch = 0.06 + tug * 0.07;
    out.hipYaw = -0.10 + Math.sin(ph) * 0.06 * stepW;

    // Grounded forward core pull with subtle torso twist toward the trailing right-side handle
    out.spinePitch = 0.18 + tug * 0.12 + Math.sin(ph * 2) * 0.025 * stepW;
    out.spineYaw = -0.18 + Math.sin(ph) * 0.08 * stepW + tugVib;
    out.spineRoll = Math.cos(ph) * 0.055 * stepW;

    out.chestPitch = 0.14 + tug * 0.09 + Math.sin(ph * 2) * 0.02 * stepW;
    out.chestYaw = -0.22 + Math.sin(ph) * 0.10 * stepW + tugVib;
    out.chestRoll = Math.cos(ph) * 0.04 * stepW;

    // Mindful gaze: looks forward-and-slightly-back over trailing shoulder checking furrow alignment!
    out.headPitch = 0.10 + tug * 0.04 + Math.sin(ph * 2) * 0.022 * stepW;
    out.headYaw = 0.24 + Math.sin(t * 1.15) * 0.14;
    out.headRoll = -0.07 + Math.cos(ph) * 0.035 * stepW;

    out.earBounce = 0.09 + tug * 0.08 + Math.sin(ph * 2 - 0.5) * 0.075 * stepW;
    out.tailWag = Math.sin(ph * 2) * 0.16 * stepW;

    // Right arm reaches cleanly BACK & DOWN (+rx swings hanging -Y arm backward toward -Z!) gripping trailing bamboo pole
    out.armR[0] = 0.80 + tug * 0.22 + Math.sin(ph) * 0.09 * stepW;
    out.armR[1] = -0.16;
    out.armR[2] = 0.28;

    // Left arm provides calm rhythmic walking counterbalance
    out.armL[0] = -0.28 - tug * 0.18 - Math.sin(ph) * 0.26 * stepW;
    out.armL[1] = 0.10;
    out.armL[2] = -0.22;
    out.armLWeight = 0.78;
  } else {
    // Calm meditative pause: rake resting gently behind Pip on the sand while breathing evenly
    out.hipY = -0.018 + breath * 0.005;
    out.hipZ = 0.014;
    out.hipPitch = 0.03;
    out.hipYaw = -0.08;

    out.spinePitch = 0.10 + breath * 0.018;
    out.spineYaw = -0.14;
    out.spineRoll = 0.015;

    out.chestPitch = 0.08 + breath * 0.014;
    out.chestYaw = -0.16;
    out.chestRoll = 0.01;

    out.headPitch = 0.06 + breath * 0.025;
    out.headYaw = 0.18 + Math.sin(t * 0.75) * 0.12;
    out.headRoll = -0.04;

    out.earBounce = breath * 0.03;
    out.tailWag = Math.sin(t * 2.4) * 0.08;

    out.armR[0] = 0.62 + breath * 0.03;
    out.armR[1] = -0.12;
    out.armR[2] = 0.24;

    out.armL[0] = -0.14;
    out.armL[1] = 0.06;
    out.armL[2] = -0.16;
    out.armLWeight = 0.55;
  }

  out.legRPitch = 0;
  out.legRYaw = 0;
  out.legLPitch = 0;
  out.legLYaw = 0;
  out.toolPitch = 0;
  out.toolYaw = 0;
  out.toolRoll = 0;
  out.toolCant = 0;
  out.toolOffsetY = 0;
  return out;
}

/**
 * Applies the authentic Kyoto Zen Garden trailing-rake dragging animation onto any rigged dog `.glb`
 * right after `assetManager.updateMixer(...)`. Preserves walking leg strides while sculpting hips,
 * leaning core, shoulder counter-twist, trailing right grip arm, and mindful over-shoulder gaze!
 */
export function applyZenRakeDragAnimation(
  handle: LoadedAssetHandle,
  isWalking: boolean,
  groundSpeedMps: number,
  t: number,
  catchStrain = 0
): void {
  const bones = handle.rigBones;
  if (!bones) return;

  if (!isWalking) {
    if (bones.Leg_L) bones.Leg_L.bone.quaternion.copy(bones.Leg_L.restQuat);
    if (bones.Leg_R) bones.Leg_R.bone.quaternion.copy(bones.Leg_R.restQuat);
  }
  if (bones.Hips) {
    bones.Hips.bone.position.z = bones.Hips.restPos.z;
    if (!isWalking) bones.Hips.bone.position.y = bones.Hips.restPos.y;
  }

  const pose = evaluateZenRakePose(isWalking, groundSpeedMps, t, zenRakePoseScratch, catchStrain);

  if (bones.Hips) {
    bones.Hips.bone.position.y += pose.hipY;
    bones.Hips.bone.position.z += pose.hipZ;
    setDeltaQuatYXZ(pose.hipPitch, pose.hipYaw, 0, qTmpA);
    bones.Hips.bone.quaternion.premultiply(qTmpA);
  }
  if (bones.Spine) {
    setDeltaQuatYXZ(pose.spinePitch, pose.spineYaw, pose.spineRoll, qTmpA);
    bones.Spine.bone.quaternion.premultiply(qTmpA);
  }
  if (bones.Chest) {
    setDeltaQuatYXZ(pose.chestPitch, pose.chestYaw, pose.chestRoll, qTmpA);
    bones.Chest.bone.quaternion.premultiply(qTmpA);
  }
  if (bones.Head) {
    setDeltaQuatYXZ(pose.headPitch, pose.headYaw, pose.headRoll, qTmpA);
    bones.Head.bone.quaternion.premultiply(qTmpA);
  }
  if (Math.abs(pose.earBounce) > 0.001) {
    if (bones.Ear_L) {
      qTmpA.setFromAxisAngle(V_Z, -pose.earBounce);
      bones.Ear_L.bone.quaternion.premultiply(qTmpA);
    }
    if (bones.Ear_R) {
      qTmpA.setFromAxisAngle(V_Z, pose.earBounce);
      bones.Ear_R.bone.quaternion.premultiply(qTmpA);
    }
  }
  if (bones.Tail_0 && Math.abs(pose.tailWag) > 0.001) {
    qTmpA.setFromAxisAngle(V_Y, pose.tailWag);
    bones.Tail_0.bone.quaternion.premultiply(qTmpA);
  }
  if (bones.Arm_R) {
    setDeltaQuatYXZ(pose.armR[0], pose.armR[1], pose.armR[2], qTmpA);
    qTmpB.copy(qTmpA).multiply(bones.Arm_R.restQuat);
    bones.Arm_R.bone.quaternion.slerp(qTmpB, 0.96);
  }
  if (bones.Arm_L) {
    setDeltaQuatYXZ(pose.armL[0], pose.armL[1], pose.armL[2], qTmpA);
    qTmpB.copy(qTmpA).multiply(bones.Arm_L.restQuat);
    bones.Arm_L.bone.quaternion.slerp(qTmpB, pose.armLWeight);
  }
}

/** Mirrors the authentic Zen Garden trailing-rake posture onto the procedural fallback dog rig. */
export function applyProceduralZenRakePose(
  rig: ProceduralDogRig,
  isWalking: boolean,
  groundSpeedMps: number,
  t: number,
  catchStrain = 0
): void {
  const pose = evaluateZenRakePose(isWalking, groundSpeedMps, t, zenRakePoseScratch, catchStrain);
  rig.bodyPivot.position.y += pose.hipY;
  rig.bodyPivot.rotation.x = (pose.spinePitch + pose.chestPitch) * 0.72;
  rig.bodyPivot.rotation.y = (pose.spineYaw + pose.chestYaw) * 0.65;
  rig.headGroup.rotation.x = pose.headPitch * 0.85;
  rig.headGroup.rotation.y = pose.headYaw * 0.85;
  rig.tailGroup.rotation.y = pose.tailWag;
}

/**
 * 2-Point Tractor-Trailer Ground-Locked Kinematics Solver for a real full-size wooden Kyoto Zen rake!
 * Connects Pip's live trailing right paw (`gripWorld`) to the 5-tine comb head (`headPos`) dragging
 * flush on the live 3D sand surface behind Pip's heels — curving smoothly around boulders & corners
 * with ZERO floating tines, ZERO underground clipping, and exact tine-to-furrow sync!
 */
export class ZenTrailingRakeSolver {
  public readonly shaftLength: number;
  public readonly headPos = new THREE.Vector3();
  public readonly prevHeadPos = new THREE.Vector3();
  public dragYaw = 0;
  public initialized = false;

  constructor(shaftLength = 1.06) {
    this.shaftLength = shaftLength;
  }

  public reset(gripWorld: THREE.Vector3, playerYaw: number, groundY: number): void {
    const dy = Math.max(0.05, gripWorld.y - groundY);
    const horiz = Math.sqrt(Math.max(0.22, this.shaftLength * this.shaftLength - dy * dy));
    const fx = Math.sin(playerYaw);
    const fz = Math.cos(playerYaw);
    this.headPos.set(gripWorld.x - fx * horiz, groundY, gripWorld.z - fz * horiz);
    this.prevHeadPos.copy(this.headPos);
    this.dragYaw = playerYaw;
    this.initialized = true;
  }

  public step(
    gripWorld: THREE.Vector3,
    playerYaw: number,
    sampleGroundY: (wx: number, wz: number) => number,
    dt: number,
    obstacles?: readonly { x: number; z: number; radius: number }[],
    sandboxBounds?: { minX: number; maxX: number; minZ: number; maxZ: number }
  ): { movedDist: number; dragYaw: number } {
    if (!this.initialized) {
      const fx = Math.sin(playerYaw);
      const fz = Math.cos(playerYaw);
      const gy = sampleGroundY(gripWorld.x - fx * 0.9, gripWorld.z - fz * 0.9);
      this.reset(gripWorld, playerYaw, gy);
      return { movedDist: 0, dragYaw: this.dragYaw };
    }

    this.prevHeadPos.copy(this.headPos);

    // Direction from live paw grip -> trailing comb head on the horizontal plane
    let rx = this.headPos.x - gripWorld.x;
    let rz = this.headPos.z - gripWorld.z;
    let rLen = Math.hypot(rx, rz);

    const fx = Math.sin(playerYaw);
    const fz = Math.cos(playerYaw);

    if (rLen < 1e-4) {
      rx = -fx;
      rz = -fz;
      rLen = 1;
    } else {
      rx /= rLen;
      rz /= rLen;
    }

    // If the player spins 180° directly over the rake, smoothly guide the rake around Pip's right flank so it never clips through legs!
    const aheadDot = rx * fx + rz * fz; // -1 = directly behind Pip (ideal!), +1 = directly in front!
    if (aheadDot > -0.15) {
      const rightX = -fz;
      const rightZ = fx;
      const sideSign = rx * rightX + rz * rightZ >= 0 ? 1 : -1;
      const push = Math.min(1, dt * 6.5) * (aheadDot + 0.35);
      rx += (-fx * 0.85 + rightX * sideSign * 0.65) * push;
      rz += (-fz * 0.85 + rightZ * sideSign * 0.65) * push;
      const nLen = Math.hypot(rx, rz);
      if (nLen > 1e-4) {
        rx /= nLen;
        rz /= nLen;
      }
    }

    // Exact rigid shaft projection onto the live 3D sand elevation beneath the comb head
    const estY = sampleGroundY(gripWorld.x + rx * (this.shaftLength * 0.88), gripWorld.z + rz * (this.shaftLength * 0.88));
    const dy = Math.max(0.05, Math.min(this.shaftLength * 0.82, gripWorld.y - estY));
    const horiz = Math.sqrt(Math.max(0.22, this.shaftLength * this.shaftLength - dy * dy));

    let hx = gripWorld.x + rx * horiz;
    let hz = gripWorld.z + rz * horiz;

    // Gently deflect trailing wooden comb head around mossy Zen stones so the rake glides past boulders cleanly!
    if (obstacles && obstacles.length > 0) {
      for (let i = 0; i < obstacles.length; i++) {
        const obs = obstacles[i];
        const clearR = obs.radius + 0.22;
        const dxo = hx - obs.x;
        const dzo = hz - obs.z;
        const dist = Math.hypot(dxo, dzo);
        if (dist < clearR) {
          const ux = dist > 1e-4 ? dxo / dist : -fz;
          const uz = dist > 1e-4 ? dzo / dist : fx;
          hx = obs.x + ux * clearR;
          hz = obs.z + uz * clearR;
        }
      }
    }

    // Catch the 5-tine wooden comb head cleanly inside the cedar sandbox frame so it rides flush along all 4 walls!
    if (sandboxBounds) {
      hx = Math.max(sandboxBounds.minX, Math.min(sandboxBounds.maxX, hx));
      hz = Math.max(sandboxBounds.minZ, Math.min(sandboxBounds.maxZ, hz));
    }

    this.headPos.set(hx, sampleGroundY(hx, hz), hz);

    // Pull heading points from trailing comb head forward toward Pip's grip paw!
    this.dragYaw = Math.atan2(gripWorld.x - this.headPos.x, gripWorld.z - this.headPos.z);

    const movedDist = Math.hypot(this.headPos.x - this.prevHeadPos.x, this.headPos.z - this.prevHeadPos.z);
    return { movedDist, dragYaw: this.dragYaw };
  }
}

/**
 * Computes the bobber's live world position during cast flight (tucked at rod tip during wind-up,
 * then sailing along a graceful parabolic arc into the water!) or floating/nibbling/biting on the water.
 */
export function computeFishingBobberPosition(
  phase: FishingState['phase'],
  castProgress: number,
  rodTip: THREE.Vector3,
  targetX: number,
  targetY: number,
  targetZ: number,
  t: number,
  out: THREE.Vector3
): { inAir: boolean; splashNow: boolean } {
  if (phase === 'casting') {
    const p = clamp01(castProgress);
    if (p < 0.36) {
      // Bobber swings back with the rod tip during wind-up!
      out.set(rodTip.x, rodTip.y - 0.16, rodTip.z);
      return { inAir: true, splashNow: false };
    }
    const flight = clamp01((p - 0.36) / 0.56);
    const eased = 1 - Math.pow(1 - flight, 1.85);
    const arcHeight = Math.sin(flight * Math.PI) * 1.05;
    out.set(
      lerp(rodTip.x, targetX, eased),
      lerp(rodTip.y - 0.08, targetY, eased) + arcHeight,
      lerp(rodTip.z, targetZ, eased)
    );
    return { inAir: flight < 0.98, splashNow: flight >= 0.96 };
  }

  const bob =
    phase === 'biting'
      ? -0.18 + Math.sin(t * 32) * 0.055
      : phase === 'nibbling'
        ? -0.09 + Math.sin(t * 24) * 0.045
        : Math.sin(t * 5) * 0.028;
  out.set(targetX, targetY + bob, targetZ);
  return { inAir: false, splashNow: false };
}

/**
 * Populates a smooth multi-segment fishing line (catenary sag when waiting, crisp whip curve during cast,
 * razor-taut quivering line during a fish bite!).
 */
export function updateCurvedFishingLine(
  attr: THREE.BufferAttribute,
  rodTip: THREE.Vector3,
  bobberTop: THREE.Vector3,
  phase: FishingState['phase'],
  castProgress: number,
  t: number
): void {
  const count = attr.count;
  if (count < 2) return;

  const sag =
    phase === 'biting'
      ? 0.015
      : phase === 'nibbling'
        ? 0.08 + Math.sin(t * 22) * 0.03
        : phase === 'casting'
          ? castProgress < 0.36
            ? 0.04
            : -0.22 * Math.sin(clamp01((castProgress - 0.36) / 0.56) * Math.PI)
          : 0.22 + Math.sin(t * 2.8) * 0.025;

  const vibAmp = phase === 'biting' ? 0.022 : phase === 'nibbling' ? 0.008 : 0;

  for (let i = 0; i < count; i++) {
    const u = i / (count - 1);
    const arch = 4 * u * (1 - u); // 0 at ends, 1 at midpoint
    const vib = vibAmp > 0 ? Math.sin(t * 54 + u * Math.PI * 3) * vibAmp * arch : 0;
    const x = lerp(rodTip.x, bobberTop.x, u) + vib;
    const y = lerp(rodTip.y, bobberTop.y, u) - sag * arch;
    const z = lerp(rodTip.z, bobberTop.z, u) + vib * 0.6;
    attr.setXYZ(i, x, y, z);
  }
  attr.needsUpdate = true;
}
