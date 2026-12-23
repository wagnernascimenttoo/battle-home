// Mãos enluvadas (geradas por scripts/art/hands.py). A direita serve nas duas armas.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import pistolUrl from '../assets/hands.glb?url';
import supportUrl from '../assets/hand-support.glb?url';

let leather;
const files = new Map();
function load(url) {
  if (!files.has(url)) files.set(url, new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url).catch((e) => { files.delete(url); throw e; }));
  return files.get(url);
}

function hand(gltf, side) {
  leather ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.02 });
  const node = gltf.scene.getObjectByName(side);
  let mesh = node;
  node.traverse((o) => { if (o.isMesh) mesh = o; });
  // a compactação guarda a escala no nó: mantém dentro de um grupo que a animação pode mover
  gltf.scene.updateMatrixWorld(true);
  const m = new THREE.Mesh(mesh.geometry, leather);
  mesh.matrixWorld.decompose(m.position, m.quaternion, m.scale);
  return new THREE.Group().add(m);
}

export async function pistolHands() {
  const g = await load(pistolUrl);
  return { right: hand(g, 'right'), left: hand(g, 'left') };
}

export async function grenadeHand() { return hand(await load(pistolUrl), 'left'); }

export async function rifleHands() {
  const [g, s] = await Promise.all([load(pistolUrl), load(supportUrl)]);
  return { right: hand(g, 'right'), left: hand(s, 'left') };
}
