declare module 'n8ao' {
  import type * as THREE from 'three';
  import type { Pass } from 'postprocessing';

  export type N8AOQualityMode =
    | 'Performance'
    | 'Low'
    | 'Medium'
    | 'High'
    | 'Ultra'
    | 'Neural-Performance'
    | 'Neural-Low'
    | 'Neural-Medium'
    | 'Neural-High';

  export type N8AODisplayMode = 'Combined' | 'AO' | 'No AO' | 'Split' | 'Split AO';

  export interface N8AOConfiguration {
    aoSamples: number;
    aoRadius: number;
    aoTones: number;
    denoiseSamples: number;
    denoiseRadius: number;
    distanceFalloff: number;
    intensity: number;
    denoiseIterations: number;
    renderMode: 0 | 1 | 2 | 3 | 4;
    biasOffset: number;
    biasMultiplier: number;
    color: THREE.Color;
    gammaCorrection: boolean;
    depthBufferType: 1 | 2 | 3;
    screenSpaceRadius: boolean;
    halfRes: boolean;
    depthAwareUpsampling: boolean;
    colorMultiply: boolean;
    transparencyAware: boolean;
    accumulate: boolean;
    neuralDenoise: boolean;
    depthMips: boolean;
  }

  export class N8AOPostPass extends Pass {
    public width: number;
    public height: number;
    public camera: THREE.Camera;
    public scene: THREE.Scene;
    public configuration: N8AOConfiguration;
    public autosetGamma: boolean;
    public autoDetectTransparency: boolean;
    public lastTime: number;

    constructor(scene: THREE.Scene, camera: THREE.Camera, width?: number, height?: number);

    public setSize(width: number, height: number): void;
    public setDisplayMode(mode: N8AODisplayMode): void;
    public setQualityMode(mode: N8AOQualityMode): void;
    public enableDebugMode(): void;
    public disableDebugMode(): void;
    public dispose(): void;
  }

  export const DepthType: {
    readonly Default: 1;
    readonly Log: 2;
    readonly Reverse: 3;
  };
}
