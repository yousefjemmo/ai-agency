"use client";

// The isometric virtual office. Characters only move/animate according to the
// live office state from the server (real agent activity).
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import type { OfficeAgent, OfficeState } from "@/lib/office-state";
import { AGENT_COLORS, HOMES, routeTo, type P } from "./layout";
import { buildOffice, type OfficeObjects } from "./build";

const WALK_SPEED = 2.2; // m/s
const TALK_SECONDS = 3.2;
const ICONS: Record<string, string> = {
  searching: "🔍", reading: "📄", writing: "✍️", designing: "🎨", talking: "💬", working: "⚙️", thinking: "💭",
};

type Mode = "home" | "walk" | "talk" | "return";

class Character {
  root = new THREE.Group();
  mixer: THREE.AnimationMixer;
  actions: Record<string, THREE.AnimationAction> = {};
  current: THREE.AnimationAction | null = null;
  pos = new THREE.Vector2();
  mode: Mode = "home";
  path: P[] = [];
  idx = 0;
  face: P | null = null;
  until = 0;
  handledVisit = -1;
  nextNo = 0;
  desired: OfficeAgent | null = null;
  materials: THREE.MeshStandardMaterial[] = [];
  label: HTMLDivElement;
  bubble: HTMLDivElement;
  ghost = false;

  constructor(public id: string, model: THREE.Object3D, clips: THREE.AnimationClip[], scale: number, onPick: (id: string) => void) {
    const body = SkeletonUtils.clone(model);
    body.scale.setScalar(scale);
    body.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      const m = (mesh.material as THREE.MeshStandardMaterial).clone();
      if (m.name === "Main") m.color.set(AGENT_COLORS[id] ?? "#64748b");
      mesh.material = m;
      mesh.userData.agentId = id;
      this.materials.push(m);
    });
    this.root.add(body);
    this.root.userData.agentId = id;
    this.mixer = new THREE.AnimationMixer(body);
    for (const c of clips) this.actions[c.name] = this.mixer.clipAction(c);
    for (const n of ["Sitting", "Yes", "No", "Wave", "ThumbsUp"]) {
      const a = this.actions[n];
      if (a) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
    }
    const home = HOMES[id];
    this.pos.set(home.stand[0], home.stand[1]);
    this.root.position.set(this.pos.x, 0, this.pos.y);

    const wrap = document.createElement("div");
    wrap.className = "office-label";
    wrap.addEventListener("pointerdown", (e) => { e.stopPropagation(); onPick(id); });
    this.bubble = document.createElement("div");
    this.bubble.className = "office-bubble";
    this.label = document.createElement("div");
    this.label.className = "office-name";
    wrap.append(this.bubble, this.label);
    const css = new CSS2DObject(wrap);
    css.position.set(0, 2.15, 0);
    this.root.add(css);
    this.play("Idle");
  }

  play(name: string, fade = 0.3) {
    const next = this.actions[name];
    if (!next || next === this.current) return;
    next.reset().setEffectiveWeight(1).fadeIn(fade).play();
    this.current?.fadeOut(fade);
    this.current = next;
  }

  setGhost(on: boolean) {
    if (on === this.ghost) return;
    this.ghost = on;
    for (const m of this.materials) { m.transparent = on; m.opacity = on ? 0.35 : 1; m.needsUpdate = true; }
  }

  faceTowards(x: number, z: number) {
    const a = Math.atan2(x - this.pos.x, z - this.pos.y);
    this.root.rotation.y = a;
  }

  update(dt: number, now: number) {
    this.mixer.update(dt);
    const d = this.desired;
    const home = HOMES[this.id];
    if (!d) return;

    // New hand-over / conversation (one walk per recorded event).
    if (d.visit && d.visit.eventId !== this.handledVisit && this.mode === "home") {
      this.handledVisit = d.visit.eventId;
      const slot = Object.keys(HOMES).indexOf(this.id);
      const r = routeTo(this.id, d.visit.target, slot);
      if (r) { this.path = r.path; this.idx = 0; this.face = r.face; this.mode = "walk"; }
    }

    if (this.mode === "walk" || this.mode === "return") {
      const target = this.path[this.idx];
      const dx = target[0] - this.pos.x, dz = target[1] - this.pos.y;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.05) {
        this.idx++;
        if (this.idx >= this.path.length) {
          if (this.mode === "walk") {
            this.mode = "talk";
            this.until = now + TALK_SECONDS;
            if (this.face) this.faceTowards(this.face[0], this.face[1]);
            this.play(d.visit?.target === "presentation" ? "Wave" : "Yes");
          } else {
            this.mode = "home";
          }
        }
      } else {
        const step = Math.min(dist, WALK_SPEED * dt);
        this.pos.x += (dx / dist) * step;
        this.pos.y += (dz / dist) * step;
        this.root.rotation.y = Math.atan2(dx, dz);
        this.play("Walking");
      }
    } else if (this.mode === "talk") {
      if (now > this.until) {
        this.mode = "return";
        this.path = [...this.path].reverse().slice(1).concat([home.stand]);
        this.idx = 0;
      }
    } else {
      // At home: pose follows the real status.
      const seated = d.pose === "working";
      const spot = seated ? home.seat : home.stand;
      const dx = spot[0] - this.pos.x, dz = spot[1] - this.pos.y;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.05) {
        const step = Math.min(dist, WALK_SPEED * dt);
        this.pos.x += (dx / dist) * step;
        this.pos.y += (dz / dist) * step;
        this.root.rotation.y = Math.atan2(dx, dz);
        this.play("Walking");
      } else if (seated) {
        this.root.rotation.y = 0;
        this.play("Sitting");
      } else if (d.pose === "error") {
        this.root.rotation.y = 0;
        if (now > this.nextNo) { this.current = null; this.play("No"); this.nextNo = now + 6; }
      } else {
        this.root.rotation.y = 0;
        this.play("Idle");
      }
    }
    this.root.position.set(this.pos.x, seatedOffset(this), this.pos.y);
  }

  applyLabels(d: OfficeAgent, selected: boolean) {
    this.label.textContent = d.name;
    this.label.style.setProperty("--c", AGENT_COLORS[d.id] ?? "#64748b");
    this.label.dataset.selected = selected ? "1" : "";
    let text = "";
    if (this.mode === "walk" || this.mode === "talk") text = `${d.visit?.target === "presentation" ? "📊" : "🤝"} ${d.visit?.label ?? "Talking"}`;
    else if (d.pose === "working") text = `${ICONS[d.activity ?? "working"] ?? "⚙️"} ${d.bubble ?? ""}`;
    else if (d.pose === "waiting") text = `⏳ ${d.bubble}`;
    else if (d.pose === "error") text = `⚠️ ${d.bubble}`;
    else if (d.pose === "offline") text = "Offline";
    this.bubble.textContent = text.length > 56 ? text.slice(0, 54) + "…" : text;
    this.bubble.style.display = text ? "block" : "none";
    this.bubble.dataset.kind = d.pose;
  }
}

/** The Sitting clip keeps the model at floor level; lift it onto the chair. */
function seatedOffset(c: Character) {
  return c.mode === "home" && c.desired?.pose === "working" && c.current === c.actions.Sitting ? 0.18 : 0;
}

export default function OfficeCanvas({
  state, selected, onSelect,
}: { state: OfficeState | null; selected: string | null; onSelect: (id: string | null) => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const charsRef = useRef<Record<string, Character>>({});
  const objectsRef = useRef<OfficeObjects | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const stateRef = useRef<OfficeState | null>(state);
  const selectedRef = useRef<string | null>(selected);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    const host = hostRef.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    host.appendChild(renderer.domElement);
    const labels = new CSS2DRenderer();
    labels.domElement.className = "office-labels";
    host.appendChild(labels.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#e9edf2");
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    camera.position.set(22, 22, 22);
    const controls = new OrbitControls(camera, labels.domElement);
    controls.target.set(-0.5, 0, -0.5);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minZoom = 0.7;
    controls.maxZoom = 3.5;
    controls.minPolarAngle = 0.55;
    controls.maxPolarAngle = 1.05;
    controls.minAzimuthAngle = 0.15;
    controls.maxAzimuthAngle = 1.45;
    controls.screenSpacePanning = false;
    controlsRef.current = controls;

    objectsRef.current = buildOffice(scene);

    const resize = () => {
      const w = host.clientWidth, h = host.clientHeight;
      // Desktop: a close view. Phones: fit most of the office in the narrow screen (pinch to zoom in).
      const view = w < 640 ? Math.max(20, 27 / (w / h)) : 17.5;
      const aspect = w / h;
      camera.left = (-view * aspect) / 2; camera.right = (view * aspect) / 2;
      camera.top = view / 2; camera.bottom = -view / 2;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      labels.setSize(w, h);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    // Click a character to see details.
    const ray = new THREE.Raycaster();
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
      const r = labels.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      const hit = ray.intersectObjects(Object.values(charsRef.current).map((c) => c.root), true)[0];
      onSelectRef.current((hit?.object.userData.agentId as string) ?? null);
    };
    labels.domElement.addEventListener("pointerdown", onDown);
    labels.domElement.addEventListener("pointerup", onUp);

    let disposed = false;
    new GLTFLoader().load("/office/robot.glb", (gltf) => {
      if (disposed) return;
      const size = new THREE.Box3().setFromObject(gltf.scene).getSize(new THREE.Vector3());
      const scale = 1.55 / size.y;
      for (const id of Object.keys(HOMES)) {
        const c = new Character(id, gltf.scene, gltf.animations, scale, (pid) => onSelectRef.current(pid));
        charsRef.current[id] = c;
        scene.add(c.root);
      }
      applyState();
    });

    const clock = new THREE.Clock();
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const dt = Math.min(clock.getDelta(), 0.1);
      const now = clock.elapsedTime;
      for (const c of Object.values(charsRef.current)) c.update(dt, now);
      // Smoothly follow the selected character.
      const sel = selectedRef.current ? charsRef.current[selectedRef.current] : null;
      if (sel) {
        const t = new THREE.Vector3(sel.pos.x, 0, sel.pos.y);
        controls.target.lerp(t, 0.04);
      }
      controls.update();
      renderer.render(scene, camera);
      labels.render(scene, camera);
    };
    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      host.replaceChildren();
      charsRef.current = {};
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function applyState() {
    const s = stateRef.current;
    const objs = objectsRef.current;
    if (!s || !objs) return;
    for (const a of s.agents) {
      const c = charsRef.current[a.id];
      if (!c) continue;
      c.desired = a;
      c.setGhost(a.pose === "offline");
      c.applyLabels(a, selectedRef.current === a.id);
      for (const sc of objs.screens[a.id] ?? []) sc.material = a.pose === "working" ? objs.screenOn : objs.screenOff;
    }
  }

  useEffect(() => {
    stateRef.current = state;
    selectedRef.current = selected;
    applyState();
    // Keep bubbles in sync with walking state.
    const id = setInterval(applyState, 500);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, selected]);

  return <div ref={hostRef} className="office-host" />;
}
