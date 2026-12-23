// M4A1 modelada do zero em código (sem arquivos nem marcas de terceiros).
// Mesmos eixos da Desert Eagle: a empunhadura fica no mesmo lugar, então a mão direita é a mesma.
import * as THREE from 'three';
import { box, crossSection, merged, painted, shape, sideProfile } from './geo.js';
import { rifleHands } from './hands.js';
import { skinSlots } from './skins.js';

const BORE = 0.030;
const PAINT = { back: 0.21, length: 0.76, y: 0.0 };

const RIG = {
  base: [0.022, -0.135, -0.440], aim: [0.060, 0.110], pivot: [0, -0.070, 0.06], eye: [0, -0.0960, -0.17],
  kick: { pitch: 1.25, back: 0.62, roll: 0.9, yaw: 0.8 },
  slideTravel: 0.034, eject: [0.022, 0.034, -0.10], flash: 0.17, casing: 0.75, locksOpen: false,
  tilt: [0.16, 0.10, -0.50], raise: 0.045, magDrop: [0, -0.27, 0.03],
  hand: [[0.03, 0, 0, 0, 0], [0.13, 0.005, -0.120, 0.130, 0], [0.30, -0.03, -0.34, 0.20, -0.2], [0.42, -0.03, -0.34, 0.20, -0.2], [0.60, 0.005, -0.120, 0.130, 0],
    [0.64, 0.005, -0.120, 0.130, 0], [0.76, -0.030, 0.030, 0.255, 0.3], [0.81, -0.030, 0.030, 0.295, 0.3], [0.85, -0.030, 0.030, 0.290, 0.3], [0.97, 0, 0, 0, 0]],
};

const cyl = (r0, r1, from, to, y = BORE, seg = 18) => new THREE.CylinderGeometry(r1, r0, to - from, seg).rotateX(-Math.PI / 2).translate(0, y, -(from + to) / 2);
const mirrorX = (pts) => [...pts, ...pts.map(([x, y]) => [-x, y]).reverse()];

export async function buildM4() {
  const slots = skinSlots();
  const { paint, trim, mag: magMat, grip: rubber } = slots;
  const black = new THREE.MeshBasicMaterial({ color: 0x040405 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 1, roughness: 0.3 });
  const gun = new THREE.Group(), slide = new THREE.Group(), rack = new THREE.Group(), mag = new THREE.Group();
  gun.add(slide, rack, mag);

  const body = [], metal = [], dark = [];
  // --- caixa inferior com alojamento do carregador
  body.push(sideProfile([[-0.030, -0.004], [0.186, -0.004], [0.186, -0.030], [0.176, -0.064], [0.112, -0.064], [0.106, -0.034], [0.010, -0.036], [-0.014, -0.030], [-0.030, -0.018]], 0.0270, 0.0014));
  // --- caixa superior
  body.push(crossSection(mirrorX([[0.0070, 0.0500], [0.0140, 0.0420], [0.0145, 0.0100], [0.0130, -0.0040]]), -0.030, 0.190, 0.0012));
  // defletor de cápsulas e auxiliar de fechamento (direita)
  body.push(box(0.0090, 0.0160, 0.0200, 0.0165, 0.0330, -0.0440, 0, -0.5), new THREE.CylinderGeometry(0.0062, 0.0062, 0.026, 12).rotateX(1.15).translate(0.0170, 0.0270, -0.0160));
  // --- alça de transporte com furo de mira
  const handle = shape([[0.004, 0.049], [0.186, 0.049], [0.182, 0.060], [0.164, 0.082], [0.156, 0.087], [0.010, 0.087], [0.000, 0.078]]);
  const window = shape([[0.036, 0.0535], [0.168, 0.0535], [0.152, 0.0755], [0.042, 0.0755]]);
  body.push(sideProfile(handle, 0.0150, 0.0014, [window]));
  body.push(box(0.0060, 0.0170, 0.0240, -0.0095, 0.0910, -0.0140), box(0.0060, 0.0170, 0.0240, 0.0095, 0.0910, -0.0140), box(0.0250, 0.0050, 0.0260, 0, 0.0850, -0.0140));
  metal.push(new THREE.TorusGeometry(0.0038, 0.0013, 6, 14).translate(0, 0.0945, -0.0140));
  metal.push(new THREE.CylinderGeometry(0.0075, 0.0075, 0.0060, 14).rotateZ(Math.PI / 2).translate(0.0155, 0.0900, -0.0140));

  // --- guarda-mão redondo, com frisos
  body.push(cyl(0.0265, 0.0240, 0.196, 0.352, BORE, 20), cyl(0.0290, 0.0290, 0.188, 0.200, BORE, 20), cyl(0.0255, 0.0240, 0.350, 0.358, BORE, 20));
  for (let i = 0; i < 12; i++) body.push(cyl(0.0284 - i * 0.00022, 0.0284 - i * 0.00022, 0.207 + i * 0.0120, 0.2125 + i * 0.0120, BORE, 20));
  // --- torre da mira frontal
  body.push(sideProfile([[0.362, 0.018], [0.404, 0.018], [0.394, 0.050], [0.386, 0.092], [0.379, 0.092], [0.374, 0.050]], 0.0110, 0.0010));
  for (const x of [-1, 1]) metal.push(box(0.0022, 0.0170, 0.0100, x * 0.0062, 0.0960, -0.3825, 0, 0, x * -0.22));
  metal.push(box(0.0018, 0.0120, 0.0018, 0, 0.0950, -0.3825));
  // --- cano e quebra-chamas
  metal.push(cyl(0.0088, 0.0088, 0.350, 0.425), cyl(0.0070, 0.0070, 0.420, 0.448), cyl(0.0088, 0.0088, 0.445, 0.490), cyl(0.0108, 0.0112, 0.488, 0.528), cyl(0.0098, 0.0098, 0.484, 0.490));
  dark.push(cyl(0.0068, 0.0068, 0.5270, 0.5285));
  for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.283; dark.push(box(0.0030, 0.0010, 0.0240, 0, 0.0110, 0, 0, 0, a).translate(0, BORE, -0.5080)); }

  // --- tubo e coronha retraída
  metal.push(cyl(0.0140, 0.0140, -0.110, -0.030, 0.0180, 16));
  body.push(sideProfile([[-0.075, 0.036], [-0.180, 0.038], [-0.184, 0.034], [-0.184, -0.070], [-0.176, -0.074], [-0.164, -0.060], [-0.120, -0.010], [-0.078, -0.002]], 0.0280, 0.0026));

  // --- detalhes escuros: janela de ejeção, frestas, pinos e botões
  dark.push(box(0.0010, 0.0150, 0.0560, 0.0147, 0.0300, -0.0930), box(0.0010, 0.0014, 0.2100, 0.0140, -0.0040, -0.0800), box(0.0010, 0.0014, 0.2100, -0.0140, -0.0040, -0.0800));
  for (const u of [0.002, 0.172]) for (const x of [-1, 1]) metal.push(new THREE.CylinderGeometry(0.0038, 0.0038, 0.0015, 12).rotateZ(Math.PI / 2).translate(x * 0.0142, -0.0120, -u));
  metal.push(box(0.0030, 0.0050, 0.0180, -0.0150, -0.0190, -0.0180, 0.5), box(0.0030, 0.0220, 0.0080, -0.0150, -0.0100, -0.1000), new THREE.CylinderGeometry(0.0048, 0.0048, 0.0040, 12).rotateZ(Math.PI / 2).translate(0.0150, -0.0220, -0.1000));

  // --- guarda-mato e empunhadura
  const guard = shape([[0.050, -0.032], [0.114, -0.032], [0.114, -0.058], [0.106, -0.063], [0.062, -0.060], [0.054, -0.050]]);
  const hole = shape([[0.058, -0.034], [0.110, -0.034], [0.110, -0.055], [0.104, -0.059], [0.065, -0.056], [0.059, -0.049]]);
  body.push(sideProfile(guard, 0.0100, 0.0008, [hole]));
  gun.add(painted(body, paint, PAINT), merged(metal, trim), merged(dark, black));
  gun.add(merged([sideProfile([[0.054, -0.032], [0.010, -0.034], [0.000, -0.044], [-0.016, -0.116], [-0.012, -0.121], [0.026, -0.121], [0.032, -0.114], [0.050, -0.062]], 0.0290, 0.0045)], rubber, 24));
  const trigger = new THREE.Group();
  trigger.position.set(0, -0.034, -0.083);
  trigger.add(merged([sideProfile([[-0.003, 0.002], [0.004, 0.002], [0.003, -0.010], [0.006, -0.019], [0.003, -0.020], [-0.001, -0.010]], 0.0070, 0.0008)], trim));
  gun.add(trigger);

  // --- ferrolho visível na janela, alavanca de manejo
  slide.add(merged([box(0.0012, 0.0115, 0.0500, 0.0150, 0.0300, -0.0950)], trim));
  rack.add(merged([box(0.0110, 0.0060, 0.0300, 0, 0.0470, 0.0220), box(0.0400, 0.0070, 0.0090, 0, 0.0470, 0.0370), box(0.0060, 0.0080, 0.0180, -0.0180, 0.0470, 0.0300)], trim));

  // --- carregador curvo de 30
  const curve = [];
  for (let i = 0; i <= 6; i++) { const k = i / 6; curve.push([0.114 + 0.026 * k * k, -0.050 - 0.118 * k]); }
  const outline = [...curve, ...curve.map(([u, y]) => [u + 0.060, y + 0.008]).reverse()];
  const ribs = [];
  for (const x of [-1, 1]) for (const d of [0.016, 0.028, 0.040]) for (let i = 1; i < 6; i++) ribs.push(box(0.0014, 0.0210, 0.0030, x * 0.0112, (curve[i][1] + curve[i + 1][1]) / 2 + 0.004, -((curve[i][0] + curve[i + 1][0]) / 2 + d), -(curve[i + 1][0] - curve[i][0]) / 0.0197));
  mag.add(merged([sideProfile(outline, 0.0220, 0.0014), ...ribs, box(0.0260, 0.0060, 0.0640, 0, -0.1690, -0.1700, -0.14)], magMat));

  const hands = await rifleHands();
  gun.add(hands.right, hands.left);
  const casing = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0048, 0.034, 10), brass);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, BORE, -0.540);
  gun.add(muzzle);
  return { gun, slide, rack, mag, trigger, hammer: null, hands, casing, muzzle, slots, rig: RIG };
}
