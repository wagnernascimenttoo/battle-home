// As quatro armas de energia do Battle Home: desenho original, montado em código.
// Empunhadura e guarda-mão ficam onde estão os da Desert Eagle e da M4A1, então as mãos são as mesmas.
import * as THREE from 'three';
import { box, crossSection, merged, painted, shape, sideProfile } from './geo.js';
import { pistolHands, rifleHands } from './hands.js';
import { skinSlots } from './skins.js';

const BORE = 0.030;
const PISTOL_RELOAD = [[0.08, 0, 0, 0, 0], [0.26, -0.05, -0.20, 0.05, -0.35], [0.46, -0.05, -0.20, 0.05, -0.35], [0.60, 0, 0, 0, 0], [0.96, 0, 0, 0, 0]];
const RIFLE_RELOAD = [[0.03, 0, 0, 0, 0], [0.13, 0.005, -0.120, 0.130, 0], [0.30, -0.03, -0.34, 0.20, -0.2], [0.42, -0.03, -0.34, 0.20, -0.2], [0.60, 0.005, -0.120, 0.130, 0], [0.64, 0.005, -0.120, 0.130, 0], [0.80, 0, 0, 0, 0]];

const RIFLE = {
  base: [0.022, -0.132, -0.440], aim: [0.060, 0.110], pivot: [0, -0.070, 0.06],
  casing: 0, locksOpen: false, tilt: [0.16, 0.10, -0.50], raise: 0.045, magDrop: [0, -0.27, 0.03], hand: RIFLE_RELOAD,
};
const RIGS = {
  pistol: {
    base: [0.012, -0.108, -0.37], aim: [0.085, 0.045], pivot: [0, -0.085, 0.02], eye: [0, -0.0330, -0.36],
    kick: { pitch: 2.4, back: 0.8, roll: 1.2, yaw: 0.8 }, slideTravel: 0.022, flash: 0.10, casing: 0, locksOpen: false,
    tilt: [0.22, 0.28, -0.42], raise: 0.06, magDrop: [0, -0.22, 0.045], hand: PISTOL_RELOAD,
  },
  smg: { ...RIFLE, eye: [0, -0.0790, -0.35], kick: { pitch: 0.95, back: 0.45, roll: 0.9, yaw: 0.9 }, slideTravel: 0.020, flash: 0.11 },
  rifle: { ...RIFLE, eye: [0, -0.0850, -0.35], kick: { pitch: 2.0, back: 0.8, roll: 1.0, yaw: 0.7 }, slideTravel: 0.024, flash: 0.15 },
  shotgun: { ...RIFLE, eye: [0, -0.0700, -0.35], kick: { pitch: 4.2, back: 1.5, roll: 1.6, yaw: 1.2 }, slideTravel: 0.045, flash: 0.22 },
};

const mirrorX = (pts) => [...pts, ...pts.map(([x, y]) => [-x, y]).reverse()];
const cyl = (r0, r1, from, to, y = BORE, seg = 18, x = 0) => new THREE.CylinderGeometry(r1, r0, to - from, seg).rotateX(-Math.PI / 2).translate(x, y, -(from + to) / 2);
const grip = () => sideProfile([[0.054, -0.032], [0.010, -0.034], [0.000, -0.044], [-0.016, -0.116], [-0.012, -0.121], [0.026, -0.121], [0.032, -0.114], [0.050, -0.062]], 0.0290, 0.0045);
const guard = () => sideProfile(shape([[0.050, -0.031], [0.114, -0.031], [0.114, -0.056], [0.104, -0.063], [0.062, -0.060], [0.054, -0.050]]), 0.0100, 0.0008,
  [shape([[0.058, -0.034], [0.110, -0.034], [0.110, -0.054], [0.102, -0.059], [0.065, -0.056], [0.059, -0.049]])]);

// Junta as peças por material: cinco desenhos por arma, no máximo.
function assemble(id, { body, trim = [], dark = [], glow = [], slideParts = [], mag, muzzle, glowColor, paint, hands }) {
  const slots = skinSlots();
  const black = new THREE.MeshBasicMaterial({ color: 0x07090c });
  const light = new THREE.MeshBasicMaterial({ color: glowColor });
  const gun = new THREE.Group(), slide = new THREE.Group(), magGroup = new THREE.Group(), trigger = new THREE.Group();
  gun.add(slide, magGroup, trigger, painted(body, slots.paint, paint), merged([grip()], slots.grip, 24));
  if (trim.length) gun.add(merged(trim, slots.trim));
  if (dark.length) gun.add(merged(dark, black));
  if (glow.length) gun.add(merged(glow, light));
  if (slideParts.length) slide.add(merged(slideParts, slots.trim));
  magGroup.add(merged(mag.body, slots.mag), merged(mag.glow, light));
  trigger.position.set(0, -0.034, -0.083);
  trigger.add(merged([sideProfile([[-0.003, 0.002], [0.004, 0.002], [0.003, -0.010], [0.006, -0.019], [0.003, -0.020], [-0.001, -0.010]], 0.0070, 0.0008)], slots.trim));
  gun.add(hands.right, hands.left);
  const tip = new THREE.Object3D();
  tip.position.fromArray(muzzle);
  gun.add(tip);
  return { gun, slide, mag: magGroup, trigger, hammer: null, hands, casing: null, muzzle: tip, slots, rig: { ...RIGS[id], tint: glowColor } };
}

// Faísca P9: pistola compacta com bobina aparente.
async function pistol() {
  const body = [
    crossSection(mirrorX([[0.0095, 0.0180], [0.0150, 0.0100], [0.0150, -0.0150]]), 0, 0.150, 0.0014),
    crossSection(mirrorX([[0.0100, 0.0130], [0.0125, 0.0060], [0.0125, -0.0130]]), 0.150, 0.205, 0.0014),
    sideProfile([[-0.006, -0.0145], [0.190, -0.0145], [0.182, -0.0280], [0.120, -0.0310], [0.010, -0.0360], [-0.018, -0.0230]], 0.0260, 0.0014), guard(),
  ];
  const trim = [box(0.0060, 0.0070, 0.0100, -0.0060, 0.0215, -0.0120), box(0.0060, 0.0070, 0.0100, 0.0060, 0.0215, -0.0120), box(0.0030, 0.0080, 0.0100, 0, 0.0220, -0.1400), cyl(0.0088, 0.0080, 0.205, 0.218, 0, 18)];
  const dark = [cyl(0.0052, 0.0052, 0.2175, 0.2186, 0, 16)], glow = [];
  for (let i = 0; i < 5; i++) glow.push(box(0.0262, 0.0100, 0.0030, 0, -0.0010, -0.1580 - i * 0.0088));
  for (const x of [-1, 1]) { glow.push(box(0.0006, 0.0026, 0.0700, x * 0.0152, -0.0030, -0.0900)); for (let i = 0; i < 6; i++) dark.push(box(0.0010, 0.0180, 0.0018, x * 0.0151, -0.0010, -0.0100 - i * 0.0045)); }
  return assemble('pistol', {
    body, trim, dark, glow, slideParts: [box(0.0200, 0.0030, 0.0420, 0, 0.0188, -0.0560)],
    mag: { body: [box(0.0230, 0.0820, 0.0340, 0, -0.080, -0.0230, -0.22), box(0.0290, 0.0070, 0.0480, 0, -0.1250, -0.0100)], glow: [box(0.0296, 0.0020, 0.0300, 0, -0.1250, -0.0100)] },
    muzzle: [0, 0, -0.225], glowColor: 0x35f0c0, paint: { back: 0.03, length: 0.27, y: -0.01 }, hands: await pistolHands(),
  });
}

// Enxame S30: submetralhadora curta, com camisa de cano ventilada.
async function smg() {
  const body = [
    crossSection(mirrorX([[0.0090, 0.0540], [0.0170, 0.0440], [0.0170, 0.0060], [0.0130, -0.0060]]), -0.050, 0.195, 0.0016),
    sideProfile([[-0.030, -0.004], [0.180, -0.004], [0.176, -0.034], [0.112, -0.052], [0.106, -0.034], [0.010, -0.036], [-0.026, -0.022]], 0.0260, 0.0014), guard(),
    cyl(0.0265, 0.0235, 0.195, 0.330, BORE, 8), sideProfile([[-0.050, 0.046], [-0.150, 0.040], [-0.156, -0.048], [-0.142, -0.052], [-0.128, 0.014], [-0.050, 0.020]], 0.0200, 0.0022),
  ];
  const trim = [cyl(0.0110, 0.0110, 0.330, 0.352), cyl(0.0140, 0.0125, 0.350, 0.378), box(0.0170, 0.0060, 0.1700, 0, 0.0560, -0.0800)];
  trim.push(box(0.0040, 0.0200, 0.0100, -0.0085, 0.0690, -0.0100), box(0.0040, 0.0200, 0.0100, 0.0085, 0.0690, -0.0100), box(0.0030, 0.0200, 0.0080, 0, 0.0690, -0.1560));
  const dark = [cyl(0.0080, 0.0080, 0.3775, 0.3786), box(0.0010, 0.0130, 0.0460, 0.0172, 0.0300, -0.0950)], glow = [];
  for (let i = 0; i < 4; i++) glow.push(cyl(0.0258 - i * 0.0006, 0.0256 - i * 0.0006, 0.218 + i * 0.028, 0.223 + i * 0.028, BORE, 8));
  for (const x of [-1, 1]) glow.push(box(0.0006, 0.0030, 0.1100, x * 0.0173, 0.0130, -0.0900));
  return assemble('smg', {
    body, trim, dark, glow, slideParts: [box(0.0120, 0.0060, 0.0100, -0.0200, 0.0400, -0.1300), box(0.0012, 0.0100, 0.0400, 0.0176, 0.0300, -0.0950)],
    mag: { body: [box(0.0210, 0.1500, 0.0320, 0, -0.1080, -0.1500, 0.10)], glow: [-1, 1].map((x) => box(0.0008, 0.1100, 0.0040, x * 0.0108, -0.1080, -0.1500, 0.10)) },
    muzzle: [0, BORE, -0.390], glowColor: 0xffb02e, paint: { back: 0.16, length: 0.50, y: 0 }, hands: await rifleHands(),
  });
}

// Lança R7: fuzil longo de trilhos, com mira aberta.
async function rifle() {
  const body = [
    crossSection(mirrorX([[0.0070, 0.0520], [0.0150, 0.0430], [0.0160, 0.0080], [0.0130, -0.0040]]), -0.060, 0.200, 0.0014),
    sideProfile([[-0.050, -0.002], [0.190, -0.002], [0.186, -0.040], [0.120, -0.056], [0.108, -0.034], [0.010, -0.036], [-0.040, -0.020]], 0.0270, 0.0014), guard(),
    crossSection(mirrorX([[0.0120, 0.0540], [0.0240, 0.0420], [0.0240, 0.0160], [0.0130, 0.0050]]), 0.196, 0.360, 0.0018),
    sideProfile([[-0.058, 0.046], [-0.196, 0.044], [-0.204, -0.066], [-0.186, -0.070], [-0.150, -0.022], [-0.058, -0.012]], 0.0270, 0.0030),
  ];
  const trim = [box(0.0060, 0.0150, 0.1600, -0.0090, 0.0380, -0.4300), box(0.0060, 0.0150, 0.1600, 0.0090, 0.0380, -0.4300), box(0.0240, 0.0230, 0.0120, 0, 0.0360, -0.5060), box(0.0180, 0.0060, 0.0900, 0, 0.0550, -0.0700)];
  // mira aberta: um tubo fechado taparia o alvo na hora de mirar
  for (const x of [-1, 1]) trim.push(box(0.0030, 0.0380, 0.0340, x * 0.0190, 0.0830, -0.0700));
  trim.push(box(0.0410, 0.0030, 0.0400, 0, 0.1030, -0.0700), box(0.0410, 0.0060, 0.0400, 0, 0.0630, -0.0700));
  const dark = [], glow = [box(0.0090, 0.0050, 0.1500, 0, 0.0350, -0.4300), box(0.0300, 0.0012, 0.0010, 0, 0.0665, -0.0500)];
  for (const x of [-1, 1]) { glow.push(box(0.0006, 0.0030, 0.1300, x * 0.0242, 0.0300, -0.2800)); for (let i = 0; i < 5; i++) dark.push(box(0.0010, 0.0120, 0.0080, x * 0.0162, 0.0260, -0.0300 - i * 0.0160)); }
  return assemble('rifle', {
    body, trim, dark, glow, slideParts: [box(0.0100, 0.0070, 0.0140, 0.0200, 0.0430, -0.1300)],
    mag: { body: [sideProfile([[0.118, -0.040], [0.180, -0.036], [0.190, -0.118], [0.130, -0.126]], 0.0240, 0.0020)], glow: [-1, 1].map((x) => box(0.0008, 0.0500, 0.0060, x * 0.0123, -0.0830, -0.1560, -0.12)) },
    muzzle: [0, 0.036, -0.525], glowColor: 0x4da3ff, paint: { back: 0.21, length: 0.60, y: 0 }, hands: await rifleHands(),
  });
}

// Trovão X2: escopeta de cano duplo, curta e grossa.
async function shotgun() {
  const body = [
    crossSection(mirrorX([[0.0120, 0.0560], [0.0220, 0.0440], [0.0220, 0.0040], [0.0140, -0.0060]]), -0.040, 0.190, 0.0020),
    sideProfile([[-0.034, -0.002], [0.180, -0.002], [0.176, -0.036], [0.106, -0.040], [0.010, -0.036], [-0.034, -0.022]], 0.0280, 0.0014), guard(),
    crossSection(mirrorX([[0.0180, 0.0320], [0.0255, 0.0240], [0.0245, 0.0080], [0.0150, 0.0030]]), 0.200, 0.345, 0.0020),
    sideProfile([[-0.038, 0.040], [-0.190, 0.022], [-0.196, -0.078], [-0.176, -0.082], [-0.120, -0.024], [-0.038, -0.016]], 0.0300, 0.0040),
  ];
  const trim = [cyl(0.0120, 0.0120, 0.188, 0.420, 0.0420, 16, -0.0125), cyl(0.0120, 0.0120, 0.188, 0.420, 0.0420, 16, 0.0125), box(0.0540, 0.0300, 0.0160, 0, 0.0420, -0.4050), box(0.0060, 0.0050, 0.2000, 0, 0.0560, -0.2900), box(0.0030, 0.0110, 0.0060, 0, 0.0640, -0.3980)];
  trim.push(box(0.0050, 0.0110, 0.0100, -0.0070, 0.0620, -0.0100), box(0.0050, 0.0110, 0.0100, 0.0070, 0.0620, -0.0100));
  const dark = [cyl(0.0092, 0.0092, 0.4190, 0.4206, 0.0420, 16, -0.0125), cyl(0.0092, 0.0092, 0.4190, 0.4206, 0.0420, 16, 0.0125)], glow = [];
  for (let i = 0; i < 3; i++) glow.push(cyl(0.0126, 0.0126, 0.355 + i * 0.012, 0.359 + i * 0.012, 0.0420, 16, -0.0125), cyl(0.0126, 0.0126, 0.355 + i * 0.012, 0.359 + i * 0.012, 0.0420, 16, 0.0125));
  for (const x of [-1, 1]) for (let i = 0; i < 4; i++) glow.push(box(0.0008, 0.0200, 0.0060, x * 0.0222, 0.0250, -0.0400 - i * 0.0140));
  return assemble('shotgun', {
    body, trim, dark, glow, slideParts: [box(0.0120, 0.0090, 0.0140, 0.0260, 0.0400, -0.1400), box(0.0014, 0.0150, 0.0600, 0.0224, 0.0380, -0.1300)],
    mag: { body: [new THREE.CylinderGeometry(0.0360, 0.0360, 0.0420, 20).rotateZ(Math.PI / 2).translate(0, -0.0640, -0.1500), box(0.0220, 0.0400, 0.0400, 0, -0.0300, -0.1500)], glow: [new THREE.CylinderGeometry(0.0120, 0.0120, 0.0432, 16).rotateZ(Math.PI / 2).translate(0, -0.0640, -0.1500)] },
    muzzle: [0, 0.042, -0.430], glowColor: 0xff3d7f, paint: { back: 0.21, length: 0.58, y: 0 }, hands: await rifleHands(),
  });
}

export const BLASTERS = { pistol, smg, rifle, shotgun };
