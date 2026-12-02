// Builds the static office: floor, walls, windows, glass rooms, furniture,
// plants and lights. Low-poly, generated in code (no external assets).
import * as THREE from "three";
import { HOMES, ROOMS, type P } from "./layout";

const mat = (color: string, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0.05, ...opts });

const M = {
  wall: mat("#f4efe8"),
  wallTrim: mat("#d9cfc2"),
  wood: mat("#b98a5e", { roughness: 0.6 }),
  darkWood: mat("#6b4a33", { roughness: 0.6 }),
  desk: mat("#efe6da", { roughness: 0.5 }),
  deskLeg: mat("#3f3f46", { metalness: 0.5, roughness: 0.4 }),
  chair: mat("#27272a", { roughness: 0.6 }),
  chairSeat: mat("#3f3f46"),
  screen: mat("#0f172a", { roughness: 0.3 }),
  screenOn: new THREE.MeshStandardMaterial({ color: "#93c5fd", emissive: "#3b82f6", emissiveIntensity: 0.6 }),
  frame: mat("#334155", { metalness: 0.6, roughness: 0.3 }),
  glass: new THREE.MeshPhysicalMaterial({ color: "#cfe8f3", transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0, depthWrite: false }),
  window: new THREE.MeshStandardMaterial({ color: "#bfe3f5", emissive: "#9fd3ee", emissiveIntensity: 0.55 }),
  pot: mat("#e7e2da"),
  potDark: mat("#57534e"),
  leaf: mat("#3f8f4e", { roughness: 0.9 }),
  leafLight: mat("#5bae63", { roughness: 0.9 }),
  sofa: mat("#7c8b7a"),
  rug: mat("#d8c7b0"),
  rugMeeting: mat("#cbd5e1"),
  white: mat("#ffffff"),
  accent: mat("#c2410c"),
};

function box(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D, shadow = true) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function cyl(rt: number, rb: number, h: number, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D, seg = 16) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function floorTexture() {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 512;
  const g = c.getContext("2d")!;
  for (let row = 0; row < 16; row++) {
    for (let col = 0; col < 4; col++) {
      const shade = 168 + Math.floor(Math.random() * 22);
      g.fillStyle = `rgb(${shade + 22},${shade - 6},${shade - 48})`;
      const off = (row % 2) * 64;
      g.fillRect(col * 128 + off - 128, row * 32, 127, 31);
      g.fillRect(col * 128 + off, row * 32, 127, 31);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 4);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function plant(parent: THREE.Object3D, x: number, z: number, size = 1) {
  const g = new THREE.Group();
  cyl(0.28 * size, 0.22 * size, 0.5 * size, M.pot, 0, 0.25 * size, 0, g);
  const leaves = [[0, 0.95, 0, 0.42], [0.18, 1.2, 0.1, 0.32], [-0.16, 1.15, -0.08, 0.3], [0.05, 1.45, -0.05, 0.26]];
  leaves.forEach(([lx, ly, lz, r], i) => {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r * size, 0), i % 2 ? M.leafLight : M.leaf);
    m.position.set(lx * size, ly * size, lz * size);
    m.castShadow = true;
    g.add(m);
  });
  g.position.set(x, 0, z);
  parent.add(g);
}

function chair(parent: THREE.Object3D, x: number, z: number, faceZ = 1, rotY?: number) {
  const g = new THREE.Group();
  cyl(0.04, 0.04, 0.4, M.deskLeg, 0, 0.2, 0, g, 8);
  cyl(0.25, 0.25, 0.04, M.deskLeg, 0, 0.03, 0, g, 5);
  box(0.55, 0.08, 0.5, M.chairSeat, 0, 0.45, 0, g);
  box(0.55, 0.6, 0.07, M.chair, 0, 0.78, -0.24, g);
  g.position.set(x, 0, z);
  g.rotation.y = rotY ?? (faceZ > 0 ? 0 : Math.PI);
  parent.add(g);
  return g;
}

/** Desk with two monitors facing the seat. Returns the screen meshes (to light up while working). */
function desk(parent: THREE.Object3D, [x, z]: P, seatZ: number, wide = false): THREE.Mesh[] {
  const g = new THREE.Group();
  const w = wide ? 2.2 : 1.7;
  box(w, 0.06, 0.8, M.desk, 0, 0.74, 0, g);
  for (const sx of [-1, 1]) box(0.05, 0.72, 0.7, M.deskLeg, sx * (w / 2 - 0.06), 0.36, 0, g);
  const dir = Math.sign(seatZ - z) || 1; // screens face the seat
  const screens: THREE.Mesh[] = [];
  for (const sx of wide ? [-0.38, 0.38] : [-0.34, 0.34]) {
    box(0.06, 0.25, 0.06, M.frame, sx, 0.9, -dir * 0.22, g);
    box(0.62, 0.38, 0.04, M.screen, sx, 1.18, -dir * 0.24, g);
    const s = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.32), M.screen);
    s.position.set(sx, 1.18, -dir * 0.24 + dir * 0.025);
    s.rotation.y = dir > 0 ? 0 : Math.PI;
    g.add(s);
    screens.push(s);
  }
  box(0.45, 0.02, 0.15, M.chair, 0, 0.78, dir * 0.12, g); // keyboard
  cyl(0.05, 0.04, 0.1, M.white, w / 2 - 0.25, 0.82, dir * 0.1, g, 10); // mug
  g.position.set(x, 0, z);
  parent.add(g);
  return screens;
}

function glassWall(parent: THREE.Object3D, x1: number, z1: number, x2: number, z2: number) {
  const len = Math.hypot(x2 - x1, z2 - z1);
  const g = new THREE.Group();
  const pane = new THREE.Mesh(new THREE.BoxGeometry(len, 2.5, 0.04), M.glass);
  pane.position.y = 1.25;
  pane.renderOrder = 2;
  g.add(pane);
  box(len, 0.06, 0.08, M.frame, 0, 2.5, 0, g, false);
  box(len, 0.06, 0.08, M.frame, 0, 0.03, 0, g, false);
  for (const e of [-len / 2, len / 2]) box(0.07, 2.5, 0.08, M.frame, e, 1.25, 0, g, false);
  g.position.set((x1 + x2) / 2, 0, (z1 + z2) / 2);
  g.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
  parent.add(g);
}

/** Glass wall with a door gap. */
function glassWallWithDoor(parent: THREE.Object3D, x1: number, x2: number, z: number, doorX: number, doorW = 1.4) {
  if (doorX - doorW / 2 > x1) glassWall(parent, x1, z, doorX - doorW / 2, z);
  if (doorX + doorW / 2 < x2) glassWall(parent, doorX + doorW / 2, z, x2, z);
}

function windowRow(parent: THREE.Object3D, axis: "x" | "z", from: number, to: number, at: number) {
  for (let p = from + 1.6; p < to - 1; p += 3.2) {
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.9), M.window);
    const frameH = box(2.6, 0.08, 0.1, M.frame, 0, 0, 0, parent, false);
    const frameL = box(2.6, 0.08, 0.1, M.frame, 0, 0, 0, parent, false);
    const mullion = box(0.06, 1.9, 0.1, M.frame, 0, 0, 0, parent, false);
    if (axis === "x") {
      pane.position.set(p, 1.75, at + 0.07);
      frameH.position.set(p, 2.72, at + 0.08); frameL.position.set(p, 0.78, at + 0.08); mullion.position.set(p, 1.75, at + 0.08);
    } else {
      pane.position.set(at + 0.07, 1.75, p); pane.rotation.y = Math.PI / 2;
      for (const f of [frameH, frameL, mullion]) f.rotation.y = Math.PI / 2;
      frameH.position.set(at + 0.08, 2.72, p); frameL.position.set(at + 0.08, 0.78, p); mullion.position.set(at + 0.08, 1.75, p);
    }
    parent.add(pane);
  }
}

export type OfficeObjects = { screens: Record<string, THREE.Mesh[]>; screenOff: THREE.Material; screenOn: THREE.Material };

export function buildOffice(scene: THREE.Scene): OfficeObjects {
  const root = new THREE.Group();
  scene.add(root);

  // Floor
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(26, 18), new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.7 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  root.add(floor);
  const base = new THREE.Mesh(new THREE.BoxGeometry(26.4, 0.4, 18.4), M.wallTrim);
  base.position.y = -0.21;
  root.add(base);

  // Outer walls (back and left) with windows; front and right are cut away for the view.
  box(26, 3, 0.15, M.wall, 0, 1.5, -9.05, root);
  box(0.15, 3, 18, M.wall, -13.05, 1.5, 0, root);
  windowRow(root, "x", -13, 13, -9.05);
  windowRow(root, "z", -9, 9, -13.05);
  box(26, 0.12, 0.2, M.wallTrim, 0, 3.02, -9.05, root, false);

  // Glass rooms (back row)
  glassWallWithDoor(root, -13, -6, -2.5, HOMES.ceo.exit[1][0]);
  glassWallWithDoor(root, -6, 0, -2.5, HOMES.team_leader.exit[1][0]);
  glassWallWithDoor(root, 0, 13, -2.5, ROOMS.meeting.entry[1][0], 1.6);
  glassWall(root, -6, -9, -6, -2.5);
  glassWall(root, 0, -9, 0, -2.5);
  // Presentation room walls
  glassWallWithDoor(root, 8.6, 13, 0, ROOMS.presentation.entry[1][0], 1.4);
  glassWall(root, 8.6, 0, 8.6, 9);

  // Rugs
  const rug = (w: number, d: number, m: THREE.Material, x: number, z: number) => {
    const r = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m);
    r.rotation.x = -Math.PI / 2; r.position.set(x, 0.01, z); r.receiveShadow = true; root.add(r);
  };
  rug(4.2, 3.2, M.rug, -9.6, -5.3);
  rug(4.2, 3.2, M.rug, -3.0, -5.3);
  rug(7.5, 4.6, M.rugMeeting, 6.5, -5.65);
  rug(5.2, 2.8, M.rug, -9.3, 7.2);

  // Desks (all agents) + chairs
  const screens: Record<string, THREE.Mesh[]> = {};
  for (const [id, h] of Object.entries(HOMES)) {
    screens[id] = desk(root, h.desk, h.seat[1], h.kind === "office");
    chair(root, h.seat[0], h.seat[1], 1);
    if (h.kind === "office") {
      // Visitor chairs, shelf and plant in private offices
      chair(root, h.visitor[0] - 0.6, h.visitor[1] - 0.3, -1);
      box(1.6, 1.8, 0.4, M.darkWood, h.desk[0] + 2.2, 0.9, -8.7, root);
      for (let i = 0; i < 4; i++) box(0.25, 0.32, 0.3, i % 2 ? M.accent : M.white, h.desk[0] + 1.7 + i * 0.33, 1.95, -8.65, root);
      plant(root, h.desk[0] - 2.2, -8.3, 1.1);
    }
  }
  // CEO gets a nicer desk accent
  box(2.3, 0.04, 0.85, M.darkWood, HOMES.ceo.desk[0], 0.79, HOMES.ceo.desk[1], root);

  // Meeting room: big table + chairs + screen
  const mt = ROOMS.meeting.face;
  box(4.4, 0.08, 1.7, M.wood, mt[0], 0.76, mt[1], root);
  for (const sx of [-1.8, 1.8]) box(0.12, 0.72, 1.2, M.deskLeg, mt[0] + sx, 0.36, mt[1], root);
  for (const dx of [-1.5, 0, 1.5]) {
    chair(root, mt[0] + dx, mt[1] - 1.3, 1);
    chair(root, mt[0] + dx, mt[1] + 1.3, -1);
  }
  box(3.2, 1.6, 0.08, M.screen, mt[0], 1.7, -8.9, root);
  plant(root, 12.2, -8.2, 1.2);
  plant(root, 1.0, -8.2, 0.9);

  // Presentation room: big screen on the right wall, audience chairs
  const ps = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 2.3), new THREE.MeshStandardMaterial({ color: "#1e293b", emissive: "#334155", emissiveIntensity: 0.4 }));
  ps.position.set(12.92, 1.75, 4.2); ps.rotation.y = -Math.PI / 2; root.add(ps);
  box(0.08, 2.5, 4.4, M.frame, 12.97, 1.75, 4.2, root, false);
  for (const z of [2.6, 4.2, 5.8]) for (const x of [9.6, 10.6]) chair(root, x, z, 1, Math.PI / 2);
  plant(root, 12.4, 8.3, 1.0);

  // Lounge: sofa, coffee table, coffee bar, plants
  const sofa = new THREE.Group();
  box(3.2, 0.45, 0.9, M.sofa, 0, 0.32, 0, sofa);
  box(3.2, 0.6, 0.25, M.sofa, 0, 0.8, -0.35, sofa);
  for (const sx of [-1.55, 1.55]) box(0.2, 0.55, 0.9, M.sofa, sx, 0.5, 0, sofa);
  sofa.position.set(-9.5, 0, 8.0); sofa.rotation.y = Math.PI; root.add(sofa);
  cyl(0.6, 0.6, 0.06, M.wood, -9.5, 0.45, 6.6, root, 24);
  cyl(0.06, 0.06, 0.42, M.deskLeg, -9.5, 0.22, 6.6, root, 8);
  box(2.2, 0.95, 0.65, M.darkWood, -5.2, 0.48, 8.4, root);
  box(0.45, 0.5, 0.4, M.screen, -5.6, 1.2, 8.4, root); // coffee machine
  for (let i = 0; i < 3; i++) cyl(0.05, 0.04, 0.1, M.white, -4.9 + i * 0.18, 1.0, 8.35, root, 10);
  plant(root, -12.3, 8.3, 1.3);
  plant(root, -12.3, 4.4, 1.0);
  plant(root, -7.0, 8.3, 0.9);
  // Plants in the workspace
  plant(root, 6.9, 2.2, 1.0);
  plant(root, -12.3, 0.8, 1.1);
  plant(root, -2.6, 4.6, 0.9);
  plant(root, 4.9, 4.6, 0.9);

  // Lights
  scene.add(new THREE.HemisphereLight("#fff7ed", "#d6c7b2", 1.1));
  const sun = new THREE.DirectionalLight("#ffe8c8", 1.6);
  sun.position.set(-8, 16, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 14, bottom: -14, near: 1, far: 50 });
  sun.shadow.bias = -0.0005;
  scene.add(sun);
  for (const [x, z] of [[-3, 1], [-9, -5], [6.5, -5.5], [10.8, 4]] as P[]) {
    const l = new THREE.PointLight("#ffd9a0", 6, 9, 1.6);
    l.position.set(x, 3.2, z);
    scene.add(l);
  }

  return { screens, screenOff: M.screen, screenOn: M.screenOn };
}
