import * as THREE from 'three';

export type WoolBurstKind = 'stars' | 'hearts' | 'dust' | 'confetti';

interface ParticleSlot {
  active: boolean;
  age: number;
  life: number;
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  spin: number;
  baseScale: number;
  color: THREE.Color;
}

const CONFETTI_COLORS = ['#ff8fab', '#ffd166', '#7dd3fc', '#86efac', '#c4b5fd', '#ff9f68'];
const HEART_COLORS = ['#ff6b8b', '#ff8fa3', '#ffb3c1'];
const STAR_COLORS = ['#ffe066', '#fff2a6', '#ffc94d'];
const DUST_COLORS = ['#eadbc3', '#d9c4a3', '#f2e8d5'];

const tmpPos = new THREE.Vector3();
const tmpEuler = new THREE.Euler();
const tmpQuat = new THREE.Quaternion();
const tmpScale = new THREE.Vector3();
const tmpMat = new THREE.Matrix4();

/**
 * Single-draw-call GPU-Instanced 3D needle-felted wool particle burst system (stars, hearts, dust, confetti).
 * Uses ONE shared InstancedMesh (`count = activeCount` -> 0 draw calls when idle, 1 draw call when bursting!),
 * ZERO dynamic PointLights, and ZERO per-frame allocations!
 */
export class WoolBurstSystem {
  public readonly group = new THREE.Group();
  private instMesh: THREE.InstancedMesh;
  private slots: ParticleSlot[] = [];
  private cursor = 0;
  private hasActive = false;

  constructor(poolSize = 56) {
    const geo = new THREE.DodecahedronGeometry(0.085, 0);
    const mat = new THREE.MeshLambertMaterial({
      color: '#ffffff',
      emissive: new THREE.Color('#2a2216'),
      emissiveIntensity: 0.22
    });
    this.instMesh = new THREE.InstancedMesh(geo, mat, poolSize);
    this.instMesh.count = 0;
    this.instMesh.frustumCulled = false;
    this.instMesh.castShadow = false;
    this.instMesh.receiveShadow = false;
    this.group.add(this.instMesh);

    for (let i = 0; i < poolSize; i++) {
      this.slots.push({
        active: false,
        age: 0,
        life: 0.7,
        x: 0, y: 0, z: 0,
        rx: 0, ry: 0,
        vx: 0, vy: 0, vz: 0,
        gravity: 3.5,
        spin: 4,
        baseScale: 1,
        color: new THREE.Color('#ffe066')
      });
    }
  }

  public spawn(kind: WoolBurstKind, x: number, y: number, z: number, colorOverride?: string) {
    const count = kind === 'confetti' ? 18 : kind === 'dust' ? 6 : 9;
    const palette =
      kind === 'confetti' ? CONFETTI_COLORS
        : kind === 'hearts' ? HEART_COLORS
          : kind === 'dust' ? DUST_COLORS
            : STAR_COLORS;

    for (let i = 0; i < count; i++) {
      const slot = this.slots[this.cursor];
      this.cursor = (this.cursor + 1) % this.slots.length;

      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.55;
      const spd = kind === 'confetti' ? 1.6 + Math.random() * 1.7 : kind === 'dust' ? 0.65 + Math.random() * 0.7 : 0.75 + Math.random() * 0.9;
      slot.active = true;
      slot.age = 0;
      slot.life = kind === 'confetti' ? 0.95 + Math.random() * 0.45 : kind === 'hearts' ? 0.85 + Math.random() * 0.35 : kind === 'dust' ? 0.42 + Math.random() * 0.2 : 0.65 + Math.random() * 0.3;
      slot.x = x + (Math.random() - 0.5) * 0.16;
      slot.y = y;
      slot.z = z + (Math.random() - 0.5) * 0.16;
      slot.rx = 0;
      slot.ry = 0;
      slot.vx = Math.cos(ang) * spd;
      slot.vz = Math.sin(ang) * spd;
      slot.vy = kind === 'confetti' ? 2.6 + Math.random() * 1.9 : kind === 'hearts' ? 1.3 + Math.random() * 0.8 : kind === 'dust' ? 0.65 + Math.random() * 0.5 : 1.7 + Math.random() * 1.2;
      slot.gravity = kind === 'hearts' ? 0.45 : kind === 'dust' ? 1.4 : 4.2;
      slot.spin = (Math.random() - 0.5) * 10;
      slot.baseScale = kind === 'hearts' ? 1.18 : kind === 'dust' ? 0.82 : 1.05;
      slot.color.set(colorOverride ?? palette[i % palette.length]);
    }
    this.hasActive = true;
  }

  public update(dt: number) {
    if (!this.hasActive) return;

    let writeIdx = 0;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        continue;
      }
      const u = s.age / s.life;
      s.vy -= s.gravity * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.rx += s.spin * dt;
      s.ry += s.spin * 0.8 * dt;
      const sc = Math.max(0.01, u < 0.15 ? (u / 0.15) * s.baseScale : (1 - (u - 0.15) / 0.85) * s.baseScale);

      tmpPos.set(s.x, s.y, s.z);
      tmpEuler.set(s.rx, s.ry, 0);
      tmpQuat.setFromEuler(tmpEuler);
      tmpScale.setScalar(sc);
      tmpMat.compose(tmpPos, tmpQuat, tmpScale);

      this.instMesh.setMatrixAt(writeIdx, tmpMat);
      this.instMesh.setColorAt(writeIdx, s.color);
      writeIdx++;
    }

    this.instMesh.count = writeIdx;
    this.instMesh.visible = writeIdx > 0;
    if (writeIdx > 0) {
      this.instMesh.instanceMatrix.needsUpdate = true;
      if (this.instMesh.instanceColor) this.instMesh.instanceColor.needsUpdate = true;
    } else {
      this.hasActive = false;
    }
  }
}
