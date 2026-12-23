// Desert Eagle modelada do zero em código (sem arquivos nem marcas de terceiros).
// Metros. Origem no eixo do cano, no plano traseiro do ferrolho; cano para -Z.
import * as THREE from 'three';
import { box, crossSection, merged, painted, shape, sideProfile } from './geo.js';
import { pistolHands } from './hands.js';
import { skinSlots } from './skins.js';

const PAINT = { back: 0.02, length: 0.30, y: -0.01 };

// Como a arma se comporta em primeira pessoa (ver viewmodel.js)
const RIG = {
  base: [0.012, -0.108, -0.37], aim: [0.085, 0.045], pivot: [0, -0.085, 0.02], eye: [0, -0.0270, -0.30],
  kick: { pitch: 4.6, back: 1.35, roll: 1.8, yaw: 1.1 },
  slideTravel: 0.046, eject: [0.016, 0.012, -0.08], flash: 0.13, casing: 1, locksOpen: true,
  tilt: [0.22, 0.28, -0.42], raise: 0.06, magDrop: [0, -0.22, 0.045],
  // mão esquerda na recarga: [fração do tempo, x, y, z, giro]
  hand: [[0.08, 0, 0, 0, 0], [0.26, -0.05, -0.20, 0.05, -0.35], [0.46, -0.05, -0.20, 0.05, -0.35], [0.60, 0, 0, 0, 0], [0.63, 0, 0, 0, 0],
    [0.72, -0.012, 0.062, 0.055, 0], [0.80, -0.012, 0.062, 0.101, 0], [0.85, -0.012, 0.062, 0.070, 0], [0.96, 0, 0, 0, 0]],
};

const mirrorX = (pts) => [...pts, ...pts.map(([x, y]) => [-x, y]).reverse()];

export async function buildDeagle() {
  const slots = skinSlots();
  const { paint: steel, trim: bright, mag: dark, grip: rubber } = slots;
  const black = new THREE.MeshBasicMaterial({ color: 0x030303 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 1, roughness: 0.3 });
  const dots = new THREE.MeshBasicMaterial({ color: 0xf4f6f2 });

  const gun = new THREE.Group();
  const slide = new THREE.Group();
  const mag = new THREE.Group();
  gun.add(slide, mag);

  // --- cano fixo: seção trapezoidal alta com trilho no topo
  const barrel = [crossSection(mirrorX([[0.0068, 0.0205], [0.0135, 0.0085], [0.0142, -0.004], [0.0125, -0.0085]]), 0.088, 0.268, 0.0009)];
  for (let i = 0; i < 12; i++) barrel.push(box(0.0118, 0.0026, 0.0055, 0, 0.0212, -0.112 - i * 0.0108));
  gun.add(painted(barrel, steel, PAINT));
  const bore = new THREE.CylinderGeometry(0.0064, 0.0064, 0.012, 20).rotateX(Math.PI / 2).translate(0, 0.004, -0.2625);
  const chamber = box(0.0165, 0.013, 0.05, 0, 0.004, -0.078);
  gun.add(merged([bore, chamber], black));

  // --- ferrolho: bloco traseiro + braços laterais que correm sob o cano
  const rear = crossSection(mirrorX([[0.0098, 0.0190], [0.0158, 0.0118], [0.0160, -0.0145]]), 0.0, 0.066, 0.0013);
  const armL = box(0.0036, 0.0125, 0.182, -0.0151, -0.0082, -0.153);
  const armR = box(0.0036, 0.0125, 0.182, 0.0151, -0.0082, -0.153);
  const nose = crossSection(mirrorX([[0.0168, -0.0022], [0.0168, -0.0145]]), 0.226, 0.246, 0.0012);
  const bridge = box(0.0205, 0.0045, 0.026, 0, 0.0168, -0.078);
  slide.add(painted([rear, armL, armR, nose, bridge], steel, PAINT));
  const cuts = [];
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) cuts.push(box(0.0011, 0.0215, 0.0017, s * 0.0162, -0.0025, -0.0225 - i * 0.0041));
  // janela de ejeção (lado direito) e recorte traseiro do percussor
  cuts.push(box(0.0012, 0.0115, 0.034, 0.0150, 0.0090, -0.0800, 0, 0, 0.42));
  cuts.push(box(0.0100, 0.0250, 0.0012, 0, 0.0005, 0.0004));
  slide.add(merged(cuts, black));
  slide.add(merged([
    new THREE.CylinderGeometry(0.0042, 0.0042, 0.003, 18).rotateX(Math.PI / 2).translate(0, 0.0068, 0.0016),
    // alça de mira traseira com entalhe
    box(0.0076, 0.0078, 0.0105, -0.0077, 0.0225, -0.0100), box(0.0076, 0.0078, 0.0105, 0.0077, 0.0225, -0.0100), box(0.0230, 0.0036, 0.0125, 0, 0.0200, -0.0100),
    // travas de segurança
    box(0.0042, 0.0120, 0.0100, -0.0182, 0.0010, -0.0100), box(0.0042, 0.0120, 0.0100, 0.0182, 0.0010, -0.0100),
    box(0.0048, 0.0042, 0.0170, -0.0192, 0.0040, -0.0175, 0.25), box(0.0048, 0.0042, 0.0170, 0.0192, 0.0040, -0.0175, 0.25),
  ], bright));
  slide.add(merged([box(0.0020, 0.0020, 0.0004, -0.0072, 0.0232, -0.0046), box(0.0020, 0.0020, 0.0004, 0.0072, 0.0232, -0.0046)], dots));
  gun.add(merged([box(0.0032, 0.0085, 0.0130, 0, 0.0245, -0.2490)], dark));
  gun.add(merged([box(0.0018, 0.0018, 0.0004, 0, 0.0268, -0.2423)], dots));

  // --- armação, guarda-mato e rabo de castor
  const frame = sideProfile([[-0.004, -0.0145], [0.232, -0.0145], [0.226, -0.0245], [0.128, -0.0290], [0.070, -0.0320], [0.010, -0.0360], [-0.012, -0.0290], [-0.020, -0.0225]], 0.0270, 0.0014);
  const guard = shape([[0.058, -0.030], [0.116, -0.027], [0.119, -0.050], [0.110, -0.060], [0.066, -0.060], [0.056, -0.048]]);
  const hole = shape([[0.062, -0.032], [0.111, -0.031], [0.113, -0.049], [0.106, -0.0555], [0.069, -0.0555], [0.061, -0.047]]);
  gun.add(painted([frame, sideProfile(guard, 0.0120, 0.0008, [hole])], steel, PAINT));
  // --- empunhadura emborrachada
  const grip = sideProfile([[0.056, -0.031], [0.012, -0.034], [0.002, -0.044], [-0.016, -0.116], [-0.013, -0.122], [0.038, -0.122], [0.044, -0.116], [0.058, -0.062]], 0.0310, 0.0042);
  gun.add(merged([grip], rubber, 24));
  mag.add(merged([box(0.0240, 0.0850, 0.0360, 0, -0.080, -0.0230, -0.22), box(0.0300, 0.0060, 0.0520, 0, -0.1260, -0.0130)], dark));

  // --- gatilho e cão (articulados)
  const trigger = new THREE.Group();
  trigger.position.set(0, -0.030, -0.083);
  trigger.add(merged([sideProfile([[-0.003, 0.002], [0.004, 0.002], [0.003, -0.010], [0.007, -0.021], [0.004, -0.022], [-0.001, -0.011]], 0.0075, 0.0008)], bright));
  gun.add(trigger);
  const hammer = new THREE.Group();
  hammer.position.set(0, -0.0150, 0.0020);
  const spur = [box(0.0090, 0.0250, 0.0065, 0, 0.0100, 0.0050, 0.12), box(0.0110, 0.0085, 0.0125, 0, 0.0215, 0.0095, 0.35)];
  hammer.add(merged(spur, bright));
  const grooves = [];
  for (let i = 0; i < 5; i++) grooves.push(box(0.0100, 0.0008, 0.0010, 0, 0.0185 + i * 0.0017, 0.0160 - i * 0.0004));
  hammer.add(merged(grooves, black));
  gun.add(hammer);

  // --- mãos
  const hands = await pistolHands();
  gun.add(hands.right, hands.left);

  const casing = new THREE.Mesh(new THREE.CylinderGeometry(0.0062, 0.0066, 0.030, 12), brass);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.004, -0.275);
  gun.add(muzzle);
  return { gun, slide, mag, trigger, hammer, hands, casing, muzzle, slots, rig: RIG };
}
