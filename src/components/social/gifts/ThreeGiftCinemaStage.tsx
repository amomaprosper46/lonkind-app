'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { AdaptiveQualityProfile } from '@/lib/gift-quality-profile';
import type { ChoreographyAct, GiftVisualSpec } from '@/lib/gift-animation-manifest';
import { resolveLonkindRemoteUrl } from '@/lib/capacitor-api-bridge';

export interface ThreeGiftCinemaStageProps {
  giftId: string;
  senderName: string;
  spec: GiftVisualSpec;
  combo?: number;
  quality: AdaptiveQualityProfile;
  reducedMotion?: boolean;
  onPhaseChange?: (act: ChoreographyAct, progress: number) => void;
  onComplete: () => void;
}

const YACHT_SHOUTS = [
  { text: 'WOOHOO! 🎉', start: 0.24, end: 0.42 },
  { text: 'LONKIND VIP! 🥂', start: 0.38, end: 0.56 },
  { text: "LET'S GO! 🔥", start: 0.52, end: 0.70 },
  { text: 'PARTY DECK! 💃', start: 0.64, end: 0.80 },
];

// Cached GLB promise for golden_crown.glb so subsequent plays are instant
let cachedCrownGlbPromise: Promise<THREE.Group | null> | null = null;
function loadRoyalCrownGlb(): Promise<THREE.Group | null> {
  if (!cachedCrownGlbPromise) {
    cachedCrownGlbPromise = new Promise((resolve) => {
      const loader = new GLTFLoader();
      loader.load(
        resolveLonkindRemoteUrl('/gifts/golden_crown.glb'),
        (gltf) => resolve(gltf.scene),
        undefined,
        () => resolve(null)
      );
    });
  }
  return cachedCrownGlbPromise;
}

/**
 * Creates a crisp embossed metallic gold CanvasTexture for the Luxury Yacht hull signature plate.
 */
function createHullSignatureTexture(senderName: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // Dark obsidian bevel plate with gold trim
    ctx.fillStyle = 'rgba(6, 12, 26, 0.9)';
    ctx.beginPath();
    ctx.roundRect(14, 18, canvas.width - 28, canvas.height - 36, 26);
    ctx.fill();

    const borderGrad = ctx.createLinearGradient(0, 0, canvas.width, 0);
    borderGrad.addColorStop(0, '#F59E0B');
    borderGrad.addColorStop(0.5, '#FEF08A');
    borderGrad.addColorStop(1, '#F59E0B');
    ctx.strokeStyle = borderGrad;
    ctx.lineWidth = 6;
    ctx.stroke();

    const cleanSender = senderName ? senderName.trim().slice(0, 14).toUpperCase() : 'VIP';
    const label = `LONKIND  •  ${cleanSender}`;
    ctx.font = '900 68px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(250, 204, 21, 0.9)';
    ctx.shadowBlur = 22;
    ctx.fillStyle = borderGrad;
    ctx.fillText(label, canvas.width / 2, canvas.height / 2 + 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a bright radial glow sprite texture for 3D WebGL particle systems (fireworks, exhaust, sparks, wake).
 */
function createGlowSpriteTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.28, 'rgba(255,255,255,0.85)');
    grad.addColorStop(0.65, 'rgba(255,255,255,0.22)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a real sculpted 3D Multi-Deck Luxury Mega-Yacht in Three.js with:
 * - Tapered gloss-white fiberglass hull + brushed 24k gold trim + glowing hull nameplate ("LONKIND • @sender")
 * - Teak wood decks, tinted glass wraparound cabins, radar mast & glowing underwater cyan LEDs
 * - 18 animated 3D party dancers bouncing & raising arms on bow & upper decks + sweeping party spotlights
 */
function build3DLuxuryYacht(senderName: string): {
  root: THREE.Group;
  dancers: Array<{ group: THREE.Group; leftArm: THREE.Mesh; rightArm: THREE.Mesh; baseY: number; phase: number }>;
  spotlights: THREE.Mesh[];
  oceanMesh: THREE.Mesh;
  oceanBaseY: Float32Array;
} {
  const root = new THREE.Group();

  const whiteHullMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    metalness: 0.35,
    roughness: 0.16,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0x92400e,
    emissiveIntensity: 0.45,
    metalness: 0.92,
    roughness: 0.18,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0b1628,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.32,
    metalness: 0.9,
    roughness: 0.08,
  });
  const teakMat = new THREE.MeshStandardMaterial({
    color: 0x92400e,
    metalness: 0.1,
    roughness: 0.65,
  });
  const warmCabinMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });
  const cyanLedMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.92,
  });

  // 1. Sculpted 3D Hull (Extruded sleek yacht profile along Z)
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-3.4, -0.42);
  hullShape.lineTo(2.55, -0.42);
  hullShape.quadraticCurveTo(3.65, -0.35, 4.15, 0.48); // Sharp luxury bow
  hullShape.lineTo(-3.55, 0.36);
  hullShape.quadraticCurveTo(-3.65, -0.1, -3.4, -0.42);

  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 1.75,
    bevelEnabled: true,
    bevelThickness: 0.18,
    bevelSize: 0.14,
    bevelSegments: 4,
  });
  hullGeo.center();
  const hullMesh = new THREE.Mesh(hullGeo, whiteHullMat);
  hullMesh.position.set(0, 0.1, 0);
  root.add(hullMesh);

  // Gold luxury accent stripe along hull
  const stripeGeo = new THREE.BoxGeometry(7.0, 0.09, 2.08);
  const stripeMesh = new THREE.Mesh(stripeGeo, goldMat);
  stripeMesh.position.set(0.15, 0.32, 0);
  root.add(stripeMesh);

  // Glowing Cyan Underwater Hull LED strip
  const ledGeo = new THREE.BoxGeometry(6.4, 0.1, 2.04);
  const ledMesh = new THREE.Mesh(ledGeo, cyanLedMat);
  ledMesh.position.set(0.05, -0.32, 0);
  root.add(ledMesh);

  // Embossed Glowing Gold Hull Nameplate ("LONKIND • @sender") on the front-facing 3D hull side
  const sigTex = createHullSignatureTexture(senderName);
  const plateMat = new THREE.MeshBasicMaterial({ map: sigTex, transparent: true });
  const plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.64), plateMat);
  plateMesh.position.set(0.18, 0.02, 1.07);
  root.add(plateMesh);

  // Main Teak Deck floor
  const mainDeck = new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.08, 1.88), teakMat);
  mainDeck.position.set(0.05, 0.56, 0);
  root.add(mainDeck);

  // 2. Main Deck Salon Cabin + Illuminated Warm Windows
  const cabin1 = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.68, 1.56), whiteHullMat);
  cabin1.position.set(-0.55, 0.92, 0);
  root.add(cabin1);

  const cabin1Glass = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.32, 1.62), glassMat);
  cabin1Glass.position.set(-0.45, 0.94, 0);
  root.add(cabin1Glass);

  // Warm interior party glow windows
  for (let w = 0; w < 5; w++) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.2, 1.65), warmCabinMat);
    win.position.set(-1.85 + w * 0.72, 0.94, 0);
    root.add(win);
  }

  // 3. Upper VIP Flybridge Deck + Lounge
  const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.1, 1.52), goldMat);
  upperDeck.position.set(-0.6, 1.3, 0);
  root.add(upperDeck);

  const bridgeCabin = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.5, 1.24), whiteHullMat);
  bridgeCabin.position.set(-0.75, 1.58, 0);
  root.add(bridgeCabin);

  const bridgeGlass = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.24, 1.28), glassMat);
  bridgeGlass.position.set(-0.68, 1.6, 0);
  root.add(bridgeGlass);

  // Radar Mast + Glowing Gold Beacon
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.08, 0.95, 10), whiteHullMat);
  mast.position.set(-0.75, 2.22, 0);
  root.add(mast);
  const radar = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.08, 0.16), goldMat);
  radar.position.set(-0.75, 2.62, 0);
  root.add(radar);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 12), warmCabinMat);
  beacon.position.set(-0.75, 2.74, 0);
  root.add(beacon);

  // 4. Real 3D Animated Dancing Party Crowd on Bow Deck & Upper VIP Deck!
  const dancers: Array<{ group: THREE.Group; leftArm: THREE.Mesh; rightArm: THREE.Mesh; baseY: number; phase: number }> = [];
  const partyColors = [0xf43f5e, 0x38bdf8, 0xfacc15, 0xa855f7, 0x10b981, 0xf97316];
  const headGeo = new THREE.SphereGeometry(0.085, 10, 10);
  const torsoGeo = new THREE.CylinderGeometry(0.075, 0.1, 0.28, 10);
  const armGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.24, 8);
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xfde68a, emissive: 0x78350f, emissiveIntensity: 0.35 });

  const crowdSpots: Array<[number, number, number]> = [
    // Bow party deck
    [1.75, 0.62, 0.35], [2.15, 0.62, -0.25], [2.45, 0.62, 0.28], [2.85, 0.62, 0.0],
    [1.95, 0.62, -0.45], [2.6, 0.62, -0.35], [1.55, 0.62, 0.55], [3.15, 0.62, 0.12],
    // Upper VIP deck
    [-2.0, 1.38, 0.32], [-1.6, 1.38, -0.25], [-0.15, 1.38, 0.38], [0.25, 1.38, -0.22],
    [0.65, 1.38, 0.28], [0.92, 1.38, -0.18], [-1.3, 1.85, 0.22], [-0.3, 1.85, -0.15],
    [0.05, 1.85, 0.18], [-0.95, 1.85, -0.25],
  ];

  crowdSpots.forEach(([x, y, z], idx) => {
    const g = new THREE.Group();
    const outfitMat = new THREE.MeshStandardMaterial({
      color: partyColors[idx % partyColors.length],
      emissive: partyColors[idx % partyColors.length],
      emissiveIntensity: 0.55,
      roughness: 0.35,
    });
    const torso = new THREE.Mesh(torsoGeo, outfitMat);
    torso.position.y = 0.16;
    g.add(torso);

    const head = new THREE.Mesh(headGeo, skinMat);
    head.position.y = 0.38;
    g.add(head);

    const leftArm = new THREE.Mesh(armGeo, outfitMat);
    leftArm.position.set(-0.11, 0.34, 0);
    leftArm.rotation.z = 0.7;
    g.add(leftArm);

    const rightArm = new THREE.Mesh(armGeo, outfitMat);
    rightArm.position.set(0.11, 0.34, 0);
    rightArm.rotation.z = -0.7;
    g.add(rightArm);

    g.position.set(x, y, z);
    root.add(g);
    dancers.push({ group: g, leftArm, rightArm, baseY: y, phase: idx * 0.65 });
  });

  // 5. Real 3D Sweeping Party Spotlight Cones on Deck
  const spotlights: THREE.Mesh[] = [];
  const beamColors = [0xfacc15, 0x38bdf8, 0x10e8b5];
  for (let b = 0; b < 3; b++) {
    const coneGeo = new THREE.ConeGeometry(0.9, 4.8, 18, 1, true);
    coneGeo.translate(0, 2.4, 0);
    const coneMat = new THREE.MeshBasicMaterial({
      color: beamColors[b],
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.set(-1.3 + b * 1.5, 1.35, 0);
    root.add(cone);
    spotlights.push(cone);
  }

  // 6. Real 3D Undulating Bioluminescent Ocean Wave Plane
  const oceanGeo = new THREE.PlaneGeometry(34, 14, 48, 22);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanPos = oceanGeo.attributes.position as THREE.BufferAttribute;
  const oceanBaseY = new Float32Array(oceanPos.count);
  for (let i = 0; i < oceanPos.count; i++) {
    oceanBaseY[i] = oceanPos.getY(i);
  }
  const oceanMat = new THREE.MeshStandardMaterial({
    color: 0x0284c7,
    emissive: 0x06b6d4,
    emissiveIntensity: 0.48,
    metalness: 0.75,
    roughness: 0.18,
    transparent: true,
    opacity: 0.42,
    wireframe: false,
  });
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.set(0, -0.58, 0);

  return { root, dancers, spotlights, oceanMesh, oceanBaseY };
}

/**
 * Builds a real sculpted 3D Neon Hypercar in Three.js with:
 * - Aerodynamic metallic clearcoat wedge body, carbon splitter, curved glass canopy & GT wing
 * - 4 real spinning 3D alloy wheels with glowing neon cyan rims & red brake calipers
 * - Volumetric 3D headlight beams, neon underglow & twin plasma exhaust cones
 */
function build3DNeonSupercar(): {
  root: THREE.Group;
  wheels: THREE.Group[];
  exhausts: THREE.Mesh[];
  highwayGrid: THREE.GridHelper;
} {
  const root = new THREE.Group();

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: 0x1e1b4b,
    emissive: 0x312e81,
    emissiveIntensity: 0.45,
    metalness: 0.88,
    roughness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const neonCyanMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
  const neonPinkMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x020617,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.35,
    metalness: 0.95,
    roughness: 0.05,
    clearcoat: 1.0,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.8, metalness: 0.1 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.96, roughness: 0.1 });

  // Sculpted side-profile wedge chassis extruded in 3D
  const chassisShape = new THREE.Shape();
  chassisShape.moveTo(-2.5, 0.05);
  chassisShape.lineTo(2.55, 0.02);
  chassisShape.quadraticCurveTo(2.72, 0.25, 2.38, 0.44); // Low aerodynamic nose
  chassisShape.lineTo(1.05, 0.56);
  chassisShape.quadraticCurveTo(0.25, 1.04, -0.55, 1.0); // Tear-drop cockpit roof
  chassisShape.lineTo(-1.85, 0.66);
  chassisShape.lineTo(-2.48, 0.58);
  chassisShape.closePath();

  const chassisGeo = new THREE.ExtrudeGeometry(chassisShape, {
    depth: 1.85,
    bevelEnabled: true,
    bevelThickness: 0.18,
    bevelSize: 0.12,
    bevelSegments: 4,
  });
  chassisGeo.center();
  const chassis = new THREE.Mesh(chassisGeo, bodyMat);
  chassis.position.set(0, 0.56, 0);
  root.add(chassis);

  // Curved tinted glass cockpit dome
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.42, 1.48), glassMat);
  canopy.position.set(-0.18, 0.92, 0);
  root.add(canopy);

  // Neon Cyan Body Side Accent Strips
  for (const side of [-1, 1]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.055, 0.06), neonCyanMat);
    strip.position.set(0.08, 0.44, side * 1.12);
    root.add(strip);
  }

  // Aggressive Carbon + Neon Rear GT Spoiler Wing
  const wing = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.06, 2.25), bodyMat);
  wing.position.set(-2.22, 1.08, 0);
  wing.rotation.z = 0.16;
  root.add(wing);
  const wingEdge = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.07, 2.28), neonPinkMat);
  wingEdge.position.set(-2.46, 1.11, 0);
  root.add(wingEdge);
  for (const side of [-0.62, 0.62]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.36, 0.08), chromeMat);
    strut.position.set(-2.12, 0.88, side);
    root.add(strut);
  }

  // Glowing Front LED Headlights + Volumetric 3D Headlight Beams
  for (const side of [-0.68, 0.68]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.38), neonCyanMat);
    lamp.position.set(2.58, 0.42, side);
    root.add(lamp);

    const beamGeo = new THREE.ConeGeometry(0.85, 5.2, 16, 1, true);
    beamGeo.rotateZ(-Math.PI / 2);
    beamGeo.translate(2.6, 0, 0);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(2.6, 0.38, side);
    root.add(beam);
  }

  // Glowing Rear Taillight Bar + Twin Nitro Exhaust Cones
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 1.85), neonPinkMat);
  tailBar.position.set(-2.58, 0.56, 0);
  root.add(tailBar);

  const exhausts: THREE.Mesh[] = [];
  for (const side of [-0.45, 0.45]) {
    const flameGeo = new THREE.ConeGeometry(0.24, 2.2, 14);
    flameGeo.rotateZ(Math.PI / 2);
    flameGeo.translate(-1.1, 0, 0);
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(-2.55, 0.28, side);
    root.add(flame);
    exhausts.push(flame);
  }

  // Neon Underglow Plane
  const underglow = new THREE.Mesh(
    new THREE.PlaneGeometry(5.2, 2.5),
    new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  underglow.rotation.x = -Math.PI / 2;
  underglow.position.set(0, 0.03, 0);
  root.add(underglow);

  // 4 Real 3D Spinning Wheels with Glowing Neon Rims
  const wheels: THREE.Group[] = [];
  const wheelPositions: Array<[number, number, number]> = [
    [1.52, 0.34, 1.04],
    [1.52, 0.34, -1.04],
    [-1.48, 0.34, 1.04],
    [-1.48, 0.34, -1.04],
  ];
  const tireGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.34, 22);
  tireGeo.rotateX(Math.PI / 2);
  const rimRingGeo = new THREE.TorusGeometry(0.28, 0.04, 10, 20);
  const spokeGeo = new THREE.BoxGeometry(0.5, 0.06, 0.08);

  wheelPositions.forEach(([x, y, z]) => {
    const wg = new THREE.Group();
    wg.add(new THREE.Mesh(tireGeo, tireMat));
    const rimOuter = new THREE.Mesh(rimRingGeo, neonCyanMat);
    rimOuter.position.z = z > 0 ? 0.17 : -0.17;
    wg.add(rimOuter);
    for (let s = 0; s < 3; s++) {
      const spoke = new THREE.Mesh(spokeGeo, chromeMat);
      spoke.rotation.z = (s * Math.PI) / 3;
      spoke.position.z = z > 0 ? 0.16 : -0.16;
      wg.add(spoke);
    }
    wg.position.set(x, y, z);
    root.add(wg);
    wheels.push(wg);
  });

  // 3D Scrolling Perspective Neon Highway Grid
  const highwayGrid = new THREE.GridHelper(48, 36, 0x22d3ee, 0x6366f1);
  highwayGrid.position.set(0, -0.05, 0);
  const gridMat = highwayGrid.material as THREE.Material;
  gridMat.transparent = true;
  gridMat.opacity = 0.42;

  return { root, wheels, exhausts, highwayGrid };
}

/**
 * Builds a real sculpted 3D Starship Rocket in Three.js with spinning orbital rings & volumetric thruster flame.
 */
function build3DSpaceRocket(): {
  root: THREE.Group;
  flame: THREE.Mesh;
  orbitalRing: THREE.Mesh;
} {
  const root = new THREE.Group();

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: 0xf1f5f9,
    metalness: 0.85,
    roughness: 0.18,
    clearcoat: 0.9,
  });
  const noseMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.55,
    metalness: 0.75,
    roughness: 0.2,
  });
  const finMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xb45309,
    emissiveIntensity: 0.5,
    metalness: 0.85,
    roughness: 0.22,
  });
  const windowMat = new THREE.MeshBasicMaterial({ color: 0x67e8f9 });

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.82, 3.0, 24), bodyMat);
  root.add(body);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.68, 1.5, 24), noseMat);
  nose.position.y = 2.25;
  root.add(nose);

  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 0.55, 20), finMat);
  nozzle.position.y = -1.72;
  root.add(nozzle);

  // Glowing Cockpit Porthole
  const portFrame = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.06, 12, 24), finMat);
  portFrame.position.set(0, 0.55, 0.72);
  root.add(portFrame);
  const portGlass = new THREE.Mesh(new THREE.CircleGeometry(0.25, 20), windowMat);
  portGlass.position.set(0, 0.55, 0.73);
  root.add(portGlass);

  // 4 Aerodynamic Swept Fins
  for (let f = 0; f < 4; f++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.25, 0.85), finMat);
    const angle = (f * Math.PI) / 2;
    fin.position.set(Math.cos(angle) * 0.92, -0.95, Math.sin(angle) * 0.92);
    fin.rotation.y = -angle;
    root.add(fin);
  }

  // Spinning Golden Orbital Halo Ring
  const orbitalRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.75, 0.045, 12, 48),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.75 })
  );
  orbitalRing.rotation.x = Math.PI * 0.38;
  root.add(orbitalRing);

  // Volumetric Thruster Plasma Flame
  const flameGeo = new THREE.ConeGeometry(0.68, 3.4, 20);
  flameGeo.rotateX(Math.PI);
  flameGeo.translate(0, -1.7, 0);
  const flame = new THREE.Mesh(
    flameGeo,
    new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  flame.position.y = -1.95;
  root.add(flame);

  return { root, flame, orbitalRing };
}

/**
 * Builds a real 3D Brilliant-Cut Diamond Crystal OR 3D Royal Crown (upgraded dynamically with golden_crown.glb).
 */
function build3DCrownOrDiamond(kind: 'crown' | 'diamond'): {
  root: THREE.Group;
  orbitRing: THREE.Mesh;
  spotlightCone?: THREE.Mesh;
} {
  const root = new THREE.Group();

  if (kind === 'diamond') {
    const diamondMat = new THREE.MeshPhysicalMaterial({
      color: 0x67e8f9,
      emissive: 0x0284c7,
      emissiveIntensity: 0.6,
      metalness: 0.25,
      roughness: 0.05,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.92,
      flatShading: true,
    });
    const topCone = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.65, 0.78, 12), diamondMat);
    topCone.position.y = 0.39;
    root.add(topCone);
    const botCone = new THREE.Mesh(new THREE.ConeGeometry(1.65, 1.95, 12), diamondMat);
    botCone.rotation.x = Math.PI;
    botCone.position.y = -0.97;
    root.add(botCone);

    const innerCore = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.82, 0),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending })
    );
    root.add(innerCore);

    const orbitRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.3, 0.04, 12, 48),
      new THREE.MeshBasicMaterial({ color: 0xa855f7, transparent: true, opacity: 0.8 })
    );
    orbitRing.rotation.x = Math.PI * 0.35;
    root.add(orbitRing);

    return { root, orbitRing };
  }

  // Royal Crown fallback geometry (immediately replaced/enhanced when `/gifts/golden_crown.glb` finishes loading)
  const goldMat = new THREE.MeshPhysicalMaterial({
    color: 0xfacc15,
    emissive: 0xb45309,
    emissiveIntensity: 0.45,
    metalness: 0.95,
    roughness: 0.12,
    clearcoat: 1.0,
  });
  const rubyMat = new THREE.MeshStandardMaterial({
    color: 0xf43f5e,
    emissive: 0xe11d48,
    emissiveIntensity: 0.9,
    metalness: 0.3,
    roughness: 0.1,
  });

  const fallbackCrown = new THREE.Group();
  fallbackCrown.name = 'FallbackCrownMesh';
  const band = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.32, 0.75, 24, 1, true), goldMat);
  fallbackCrown.add(band);
  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI * 2) / 8;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.95, 6), goldMat);
    spike.position.set(Math.cos(ang) * 1.38, 0.8, Math.sin(ang) * 1.38);
    fallbackCrown.add(spike);
    const jewel = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), rubyMat);
    jewel.position.set(Math.cos(ang) * 1.44, 0.05, Math.sin(ang) * 1.44);
    fallbackCrown.add(jewel);
  }
  root.add(fallbackCrown);

  const orbitRing = new THREE.Mesh(
    new THREE.TorusGeometry(2.2, 0.04, 12, 48),
    new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.75 })
  );
  orbitRing.rotation.x = Math.PI * 0.4;
  root.add(orbitRing);

  // Golden Host Spotlight Cone shining down over the live broadcast!
  const coneGeo = new THREE.ConeGeometry(3.6, 11, 24, 1, true);
  const spotlightCone = new THREE.Mesh(
    coneGeo,
    new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  spotlightCone.position.set(0, -1.8, -1.0);

  return { root, orbitRing, spotlightCone };
}

/**
 * Lonkind True 3D WebGL Gift Cinema Engine (Three.js)
 * ===================================================
 * Renders REAL hardware-accelerated 3D geometry, PBR metallic reflections, spinning wheels,
 * 3D ocean waves, dancing 3D yacht crowds, loaded GLB meshes (`golden_crown.glb`), volumetric
 * spotlights, and 3D fireworks — ZERO flat paper images!
 * Guarantees full WebGL disposal (`dispose()` + `forceContextLoss()`) on unmount.
 */
export default function ThreeGiftCinemaStage({
  giftId,
  senderName,
  spec,
  combo = 1,
  quality,
  reducedMotion = false,
  onPhaseChange,
  onComplete,
}: ThreeGiftCinemaStageProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const onPhaseChangeRef = useRef(onPhaseChange);
  onPhaseChangeRef.current = onPhaseChange;
  const [yachtShout, setYachtShout] = useState<string | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    let rafId = 0;
    let completed = false;
    let lastAct: ChoreographyAct | null = null;
    let lastShoutText: string | null = null;

    const width = Math.max(1, container.clientWidth || window.innerWidth);
    const height = Math.max(1, container.clientHeight || window.innerHeight);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 120);
    camera.position.set(0, 1.6, 10.5);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: quality.tier !== 'lite',
        powerPreference: 'high-performance',
      });
    } catch {
      onCompleteRef.current();
      return;
    }

    const dpr = Math.min(quality.maxDpr, window.devicePixelRatio || 1);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.25;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Rich Studio 3-Point PBR Lighting
    const ambient = new THREE.AmbientLight(0xffffff, 1.35);
    scene.add(ambient);
    const keyLight = new THREE.DirectionalLight(0xfffbeb, 2.8);
    keyLight.position.set(6, 10, 9);
    scene.add(keyLight);
    const rimCyan = new THREE.PointLight(0x38bdf8, 8, 30);
    rimCyan.position.set(-7, 4, 6);
    scene.add(rimCyan);
    const rimGold = new THREE.PointLight(0xfacc15, 7, 30);
    rimGold.position.set(7, 3, 5);
    scene.add(rimGold);

    // 3D Particle Burst System (fireworks, ocean spray, turbo sparks, stardust)
    const particleCount = Math.max(80, Math.round(240 * quality.particleScale));
    const pPositions = new Float32Array(particleCount * 3);
    const pColors = new Float32Array(particleCount * 3);
    const pVels = new Float32Array(particleCount * 3);
    const pLife = new Float32Array(particleCount);
    const paletteCols = spec.palette.map((hex) => new THREE.Color(hex));

    for (let i = 0; i < particleCount; i++) {
      pPositions[i * 3] = (Math.random() - 0.5) * 14;
      pPositions[i * 3 + 1] = (Math.random() - 0.5) * 8;
      pPositions[i * 3 + 2] = (Math.random() - 0.5) * 6;
      pVels[i * 3] = (Math.random() - 0.5) * 2.5;
      pVels[i * 3 + 1] = 0.5 + Math.random() * 2.5;
      pVels[i * 3 + 2] = (Math.random() - 0.5) * 2.5;
      pLife[i] = Math.random();
      const c = paletteCols[i % paletteCols.length];
      pColors[i * 3] = c.r;
      pColors[i * 3 + 1] = c.g;
      pColors[i * 3 + 2] = c.b;
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(pColors, 3));
    const glowTex = createGlowSpriteTexture();
    const pMat = new THREE.PointsMaterial({
      size: 0.36,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const particlePoints = new THREE.Points(pGeo, pMat);
    scene.add(particlePoints);

    // Build Archetype-Specific Real 3D Model
    let yachtParts: ReturnType<typeof build3DLuxuryYacht> | null = null;
    let carParts: ReturnType<typeof build3DNeonSupercar> | null = null;
    let rocketParts: ReturnType<typeof build3DSpaceRocket> | null = null;
    let crownDiamondParts: ReturnType<typeof build3DCrownOrDiamond> | null = null;

    if (spec.archetype === 'bioluminescent_voyage') {
      yachtParts = build3DLuxuryYacht(senderName);
      scene.add(yachtParts.root);
      scene.add(yachtParts.oceanMesh);
      camera.position.set(0, 2.0, 11.2);
    } else if (spec.archetype === 'hyper_velocity') {
      carParts = build3DNeonSupercar();
      scene.add(carParts.root);
      scene.add(carParts.highwayGrid);
      camera.position.set(0, 2.1, 9.6);
    } else if (spec.archetype === 'orbital_launch') {
      rocketParts = build3DSpaceRocket();
      scene.add(rocketParts.root);
      camera.position.set(0, 0.8, 9.8);
    } else {
      const kind = spec.archetype === 'prism_diamond' ? 'diamond' : 'crown';
      crownDiamondParts = build3DCrownOrDiamond(kind);
      scene.add(crownDiamondParts.root);
      if (crownDiamondParts.spotlightCone) {
        scene.add(crownDiamondParts.spotlightCone);
      }
      camera.position.set(0, 0.8, 8.6);

      // Upgrade Royal Crown dynamically with the real 3D GLB model (`/gifts/golden_crown.glb`)
      if (kind === 'crown') {
        loadRoyalCrownGlb().then((glbScene) => {
          if (disposed || !glbScene || !crownDiamondParts) return;
          const cloned = glbScene.clone(true);
          const box = new THREE.Box3().setFromObject(cloned);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);
          const maxDim = Math.max(0.01, size.x, size.y, size.z);
          const normScale = 3.1 / maxDim;
          cloned.scale.setScalar(normScale);
          cloned.position.set(-center.x * normScale, -center.y * normScale, -center.z * normScale);
          const fb = crownDiamondParts.root.getObjectByName('FallbackCrownMesh');
          if (fb) fb.visible = false;
          crownDiamondParts.root.add(cloned);
        });
      }
    }

    const handleResize = () => {
      if (disposed || !container) return;
      const w = Math.max(1, container.clientWidth || window.innerWidth);
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    const startMs = performance.now();
    const totalMs = Math.max(3600, spec.acts.totalDurationMs);
    let lastFrameMs = startMs;

    const triggerFireworkCluster = (cx: number, cy: number, cz: number, startIdx: number, count: number) => {
      for (let k = 0; k < count && startIdx + k < particleCount; k++) {
        const i = startIdx + k;
        pPositions[i * 3] = cx;
        pPositions[i * 3 + 1] = cy;
        pPositions[i * 3 + 2] = cz;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const spd = 2.6 + Math.random() * 4.5;
        pVels[i * 3] = Math.sin(phi) * Math.cos(theta) * spd;
        pVels[i * 3 + 1] = Math.cos(phi) * spd + 1.2;
        pVels[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * spd;
        pLife[i] = 0;
      }
    };

    let fwStage = 0;

    const animate = (nowMs: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.004, (nowMs - lastFrameMs) / 1000));
      lastFrameMs = nowMs;
      const elapsed = nowMs - startMs;
      const p = Math.min(1, elapsed / totalMs);
      const t = elapsed / 1000;

      const currentAct: ChoreographyAct =
        p < spec.acts.entranceEnd ? 'entrance' : p <= spec.acts.showcaseEnd ? 'showcase' : 'exit';
      if (currentAct !== lastAct) {
        lastAct = currentAct;
        onPhaseChangeRef.current?.(currentAct, p);
      }

      // ── 1. SIGNATURE 3D LUXURY YACHT CHOREOGRAPHY (Entrance -> Slow-Play -> Speed-Out) ──
      if (yachtParts) {
        let xPos = 0;
        let yaw = 0.24;
        let pitch = 0;
        if (reducedMotion) {
          xPos = 0;
          yaw = 0.2;
        } else if (p < 0.22) {
          const u = 1 - Math.pow(1 - p / 0.22, 3);
          xPos = -14 + 12.6 * u; // Enters fast from left -> -1.4
          yaw = 0.36 - 0.14 * u;
        } else if (p <= 0.78) {
          const u = (p - 0.22) / 0.56;
          xPos = -1.4 + 2.8 * u; // Cinematic SLOW-PLAY glide across center screen!
          yaw = 0.22 - 0.34 * u; // Subtle 3D hero turn showing hull nameplate + dancing decks
          pitch = Math.sin(t * 2.8) * 0.035;
        } else {
          const u = Math.pow((p - 0.78) / 0.22, 2.3);
          xPos = 1.4 + 19.5 * u; // Smooth SPEED-OUT acceleration off right edge!
          yaw = -0.12 - 0.14 * u;
          pitch = 0.08 * u; // Bow rises slightly on full throttle!
        }

        yachtParts.root.position.set(xPos, -0.55 + Math.sin(t * 3.1) * 0.1, 0);
        yachtParts.root.rotation.set(Math.sin(t * 2.1) * 0.03, yaw, pitch);
        camera.lookAt(xPos * 0.22, 0.35, 0);

        // Animate 3D dancing crowd waving arms to party beat
        yachtParts.dancers.forEach((d) => {
          const beat = Math.abs(Math.sin(t * 7.2 + d.phase));
          d.group.position.y = d.baseY + beat * 0.12;
          d.leftArm.rotation.z = 0.45 + Math.sin(t * 10 + d.phase) * 0.65;
          d.rightArm.rotation.z = -0.45 - Math.cos(t * 10 + d.phase) * 0.65;
        });

        // Sweep 3D party spotlights on deck
        yachtParts.spotlights.forEach((cone, idx) => {
          cone.rotation.z = Math.sin(t * (2.6 + idx * 0.5) + idx * 1.4) * 0.45;
          cone.rotation.x = Math.cos(t * 1.9 + idx) * 0.2;
        });

        // Animate 3D ocean surface waves
        const oAttr = yachtParts.oceanMesh.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < oAttr.count; i++) {
          const ox = oAttr.getX(i);
          const oz = oAttr.getZ(i);
          oAttr.setY(
            i,
            yachtParts.oceanBaseY[i] +
              Math.sin(ox * 0.65 - t * 4.2) * 0.16 +
              Math.cos(oz * 0.8 + t * 2.6) * 0.1
          );
        }
        oAttr.needsUpdate = true;

        // 3D Fireworks during slow-play + crowd shouts
        if (!reducedMotion) {
          if (p > 0.25 && fwStage < 1) {
            fwStage = 1;
            triggerFireworkCluster(-2.8, 3.0, -1.5, 0, Math.floor(particleCount / 3));
          }
          if (p > 0.45 && fwStage < 2) {
            fwStage = 2;
            triggerFireworkCluster(2.6, 3.2, -1.5, Math.floor(particleCount / 3), Math.floor(particleCount / 3));
          }
          if (p > 0.64 && fwStage < 3) {
            fwStage = 3;
            triggerFireworkCluster(0.2, 3.6, -1.0, Math.floor((particleCount * 2) / 3), Math.floor(particleCount / 3));
          }
        }

        let activeShout: string | null = null;
        for (const s of YACHT_SHOUTS) {
          if (p >= s.start && p <= s.end) activeShout = s.text;
        }
        if (activeShout !== lastShoutText) {
          lastShoutText = activeShout;
          setYachtShout(activeShout);
        }
      }

      // ── 2. REAL 3D NEON SUPERCAR CHOREOGRAPHY (Drift In -> 3D Orbit Rev -> Nitro Speed-Out) ──
      if (carParts) {
        let xPos = 0;
        let yaw = 0.42;
        if (reducedMotion) {
          xPos = 0;
          yaw = 0.35;
        } else if (p < 0.24) {
          const u = 1 - Math.pow(1 - p / 0.24, 3);
          xPos = -14 + 13.2 * u;
          yaw = 0.72 - 0.32 * u; // Dramatic 3D drift slide into frame
        } else if (p <= 0.76) {
          const u = (p - 0.24) / 0.52;
          xPos = -0.8 + 1.6 * u;
          yaw = 0.4 - 0.85 * u; // Smooth 3D turntable showcase
        } else {
          const u = Math.pow((p - 0.76) / 0.24, 2.4);
          xPos = 0.8 + 20 * u; // Nitro blast off right!
          yaw = -0.45 + 0.35 * u;
        }

        carParts.root.position.set(xPos, -1.15 + Math.sin(t * 24) * 0.015, 0);
        carParts.root.rotation.y = yaw;
        camera.lookAt(xPos * 0.18, -0.35, 0);

        // Spin all 4 real 3D wheels fast!
        const wheelSpin = currentAct === 'exit' ? 32 : 16;
        carParts.wheels.forEach((w) => {
          w.rotation.z -= wheelSpin * dt;
        });

        // Pulse twin plasma exhaust flames
        carParts.exhausts.forEach((f, i) => {
          const pulse = (currentAct === 'exit' ? 1.85 : 1.0) + Math.sin(t * 36 + i) * 0.28;
          f.scale.set(pulse, 1, 1);
        });

        // Scroll 3D neon highway grid underneath
        carParts.highwayGrid.position.x = -((t * (currentAct === 'exit' ? 22 : 11)) % 2.66);
      }

      // ── 3. REAL 3D SPACE ROCKET CHOREOGRAPHY (Ignite -> Orbital Slow-Play -> Blast-Off) ──
      if (rocketParts) {
        let yPos = 0;
        let rumbleX = 0;
        if (reducedMotion) {
          yPos = 0;
        } else if (p < 0.24) {
          const u = 1 - Math.pow(1 - p / 0.24, 3);
          yPos = -9.5 + 9.2 * u;
          rumbleX = Math.sin(t * 42) * 0.08;
        } else if (p <= 0.75) {
          const u = (p - 0.24) / 0.51;
          yPos = -0.3 + 0.9 * u + Math.sin(t * 4.5) * 0.14;
          rumbleX = Math.sin(t * 28) * 0.03;
        } else {
          const u = Math.pow((p - 0.75) / 0.25, 2.5);
          yPos = 0.6 + 15.5 * u;
        }

        rocketParts.root.position.set(rumbleX, yPos, 0);
        rocketParts.root.rotation.y = t * 1.4;
        rocketParts.orbitalRing.rotation.z = t * 2.6;
        const flameBoost = (currentAct === 'exit' ? 2.1 : 1.15) + Math.sin(t * 40) * 0.25;
        rocketParts.flame.scale.set(1, flameBoost, 1);
        camera.lookAt(0, Math.min(2.5, Math.max(-1.0, yPos * 0.35)), 0);
      }

      // ── 4. REAL 3D ROYAL CROWN (GLB) & DIAMOND RADIANCE ──
      if (crownDiamondParts) {
        let yPos = 0.2;
        let scale = 1;
        if (p < 0.22) {
          const u = 1 - Math.pow(1 - p / 0.22, 3);
          yPos = (spec.archetype === 'sovereign_crown' ? 6.0 : -4.0) * (1 - u) + 0.2;
          scale = 0.35 + 0.75 * u;
        } else if (p <= 0.8) {
          yPos = 0.2 + Math.sin(t * 3.0) * 0.22;
          scale = 1.1 + Math.sin(t * 2.5) * 0.06;
        } else {
          const u = (p - 0.8) / 0.2;
          yPos = 0.2 + 4.5 * u;
          scale = 1.1 * (1 - 0.55 * u);
        }

        crownDiamondParts.root.position.set(0, yPos, 0);
        crownDiamondParts.root.scale.setScalar(scale);
        crownDiamondParts.root.rotation.y = t * 1.35;
        crownDiamondParts.orbitRing.rotation.z = -t * 2.1;
        camera.lookAt(0, 0.1, 0);
      }

      // Update 3D Particle Field
      const posAttr = pGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < particleCount; i++) {
        pLife[i] += dt * 0.75;
        if (pLife[i] > 1.35 && !yachtParts) {
          pLife[i] = 0;
          pPositions[i * 3] = (Math.random() - 0.5) * 10;
          pPositions[i * 3 + 1] = -3.5;
          pPositions[i * 3 + 2] = (Math.random() - 0.5) * 5;
        } else {
          pPositions[i * 3] += pVels[i * 3] * dt;
          pPositions[i * 3 + 1] += pVels[i * 3 + 1] * dt;
          pPositions[i * 3 + 2] += pVels[i * 3 + 2] * dt;
          if (yachtParts) {
            pVels[i * 3 + 1] -= 3.2 * dt; // Firework gravity arc
          }
        }
      }
      posAttr.needsUpdate = true;

      // Smooth fade envelope at entrance/exit
      const alphaEnv = p < 0.08 ? p / 0.08 : p > 0.88 ? (1 - p) / 0.12 : 1;
      renderer.domElement.style.opacity = String(Math.max(0, Math.min(1, alphaEnv)));

      renderer.render(scene, camera);

      if (p >= 1) {
        if (!completed) {
          completed = true;
          onCompleteRef.current();
        }
        return;
      }
      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const mat = mesh.material;
        if (Array.isArray(mat)) {
          mat.forEach((m) => {
            if ((m as any).map) (m as any).map.dispose();
            m.dispose();
          });
        } else if (mat) {
          if ((mat as any).map) (mat as any).map.dispose();
          mat.dispose();
        }
      });
      glowTex.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      if (renderer.domElement.parentNode) {
        renderer.domElement.parentNode.removeChild(renderer.domElement);
      }
    };
  }, [giftId, senderName, spec, quality.maxDpr, quality.particleScale, quality.tier, reducedMotion]);

  return (
    <div className="pointer-events-none fixed inset-0 z-[45] overflow-hidden select-none">
      {/* True 60FPS Real-Time 3D WebGL Canvas */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Live Party Crowd Shouts for Luxury Yacht */}
      {yachtShout && spec.archetype === 'bioluminescent_voyage' && (
        <div className="absolute top-[28%] left-1/2 -translate-x-1/2 z-20 px-4 py-1.5 rounded-full bg-gradient-to-r from-amber-400 via-yellow-300 to-cyan-300 text-slate-950 font-black text-xs sm:text-sm shadow-[0_0_28px_rgba(250,204,21,0.9)] animate-bounce whitespace-nowrap">
          {yachtShout}
        </div>
      )}

      {/* Combo Multiplier Pill */}
      {combo > 1 && (
        <div className="absolute bottom-[22%] right-6 z-20 px-3.5 py-1 rounded-full bg-gradient-to-r from-amber-400 to-yellow-300 text-slate-950 font-black text-base shadow-[0_0_28px_rgba(250,204,21,0.9)]">
          x{combo}
        </div>
      )}
    </div>
  );
}
