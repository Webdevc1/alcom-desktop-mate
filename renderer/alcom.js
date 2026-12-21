// Alcom's body: loads his Tripo .glb (with animation clips) or, if none is set,
// builds a stand-in warden with an eye-screen face and an anglerfish lure.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { hasMixamoRig, prepareArmor, buildSource, playClip, driveArmor, matchRest, aim } from './armorRig.js';

const ANIM_WORDS = {
  idle: ['idle', 'breath', 'stand'],
  walk: ['walk', 'run', 'swim'],
  victory: ['victory', 'celebrat', 'cheer', 'jump', 'dance', 'win'],
  defeated: ['defeat', 'die', 'death', 'sad', 'lose', 'fail'],
  typing: ['typing', 'type', 'work', 'keyboard'],
  pushups: ['pushup', 'push_up', 'push-up', 'push'],
  wave: ['wave', 'greet', 'hello'],
  sit: ['sit'],
  fall: ['fall'],
};
export function animKind(name) {
  const n = (name || '').toLowerCase();
  for (const [kind, words] of Object.entries(ANIM_WORDS)) if (words.some(w => n.includes(w))) return kind;
  return null;
}

const CYAN = 0x5ff8ff;
const RED = 0xff3b4a;
const HEIGHT = 2.0;           // world units, feet at y = 0
const LOOK_Y = 1.25;          // camera target height
const FOV = 26;
const DIST = 6.2;

export class Alcom {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true, premultipliedAlpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 50);
    this.camera.position.set(0, LOOK_Y, DIST);
    this.camera.lookAt(0, LOOK_Y, 0);

    this.scene.add(new THREE.HemisphereLight(0xa8e6ff, 0x0a1826, 1.3));
    const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(2, 4, 5); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x38d8ff, 2.0); rim.position.set(-3, 2, -4); this.scene.add(rim);

    // motion (hops, tilts) > turn (facing) > body (model or stand-in)
    this.motion = new THREE.Group();
    this.turn = new THREE.Group();
    this.motion.add(this.turn);
    this.scene.add(this.motion);

    this.mixer = null;
    this.clips = {};
    this.current = null;      // { kind, action }
    this.pose = 'idle';
    this.expression = 'normal';
    this.facing = 0;          // -1 left, 0 front, 1 right
    this.sitStyle = 'edge';   // edge: legs dangle over it | floor: knees up on the taskbar
    this.t = 0;
    this.blinkAt = 2;
    this.isPlaceholder = true;
    this.parts = null;
  }

  resize(w, h) {
    this.w = w; this.h = h;
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // Pixels between the bottom of the canvas and his feet.
  feetOffsetPx() {
    const halfH = DIST * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    return ((0 - (LOOK_Y - halfH)) / (2 * halfH)) * this.h;
  }
  // Pixels from the bottom of the canvas to the top of his head.
  headPx() {
    const halfH = DIST * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    return ((this.topY - (LOOK_Y - halfH)) / (2 * halfH)) * this.h;
  }

  unitsToPx(u) {
    const halfH = DIST * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    return (u / (2 * halfH)) * this.h;
  }
  // How far his seat is above his feet, in pixels (used to lower him when he sits).
  seatPx() {
    const hips = this.rig?.bind?.hipsRest?.y ?? (this.parts ? 0.74 : HEIGHT * 0.5);
    return this.unitsToPx(Math.max(0, hips - (this.sitStyle === 'floor' ? 0.32 : 0.1))) * (this.sitAmt || 0);
  }
  get sitting() { return this.pose === 'sit' || this.pose === 'sleep'; }
  // How high his hands reach with arms straight up, in pixels above his feet.
  reachPx() { return this.unitsToPx(this.rig ? 2.28 : 2.3); }

  clearBody() {
    for (const c of [...this.turn.children]) this.turn.remove(c);
    this.mixer = null; this.clips = {}; this.current = null; this.parts = null; this.rig = null; this.anim = null; this.vrm = null;
  }

  async load(model) {
    if (!model || !model.main) { this.buildPlaceholder(); return 'placeholder'; }
    const loader = new GLTFLoader();
    const draco = new DRACOLoader(); draco.setDecoderPath('../node_modules/three/examples/jsm/libs/draco/gltf/');
    const ktx2 = new KTX2Loader().setTranscoderPath('../node_modules/three/examples/jsm/libs/basis/').detectSupport(this.renderer);
    loader.setDRACOLoader(draco); loader.setKTX2Loader(ktx2); loader.setMeshoptDecoder(MeshoptDecoder);
    loader.register(parser => new VRMLoaderPlugin(parser));

    let gltf;
    try { gltf = await loader.loadAsync(model.main); }
    catch (e) { console.error('model load failed', e); this.buildPlaceholder(); return 'placeholder'; }

    this.clearBody();
    // VRM (Alcom from Warudo): we drive the bones ourselves and use its expressions.
    const vrm = gltf.userData.vrm || null;
    if (vrm) {
      VRMUtils.rotateVRM0(vrm);
      if (vrm.humanoid) vrm.humanoid.autoUpdateHumanBones = false;
      this.vrm = vrm;
    }
    const body = vrm ? vrm.scene : gltf.scene;
    body.traverse(o => { if (o.isMesh && o.geometry?.attributes?.tangent) o.geometry.deleteAttribute('tangent'); });

    // Abyssal warden armor + shared anims.glb: retarget the clips onto this set.
    if (model.rigAnims && hasMixamoRig(body)) {
      if (!this.envMap) {
        const pm = new THREE.PMREMGenerator(this.renderer);
        this.envMap = pm.fromScene(new RoomEnvironment(), 0.04).texture;
      }
      this.rig = prepareArmor(body, HEIGHT, this.envMap);
      this.turn.add(body);
      this.topY = HEIGHT; this.isPlaceholder = false;
      try {
        if (!this.animCache || this.animCache.url !== model.rigAnims) {
          const g = await loader.loadAsync(model.rigAnims);
          this.animCache = { url: model.rigAnims, S: buildSource(g) };
        }
        this.anim = this.animCache.S;
        if (this.anim) matchRest(this.rig, this.anim);
      } catch (e) { console.warn('anims load failed', e); this.anim = null; }
      this.clips = {};
      if (this.anim) for (const k of Object.keys(this.anim.clips)) this.clips[k] = this.anim.clips[k];
      this.anim && (this.anim.name = null);
      this.setPose(this.pose, true);
      return 'model';
    }

    body.traverse(o => {
      if (o.isMesh) {
        // Raw Tripo exports can carry broken tangents that render black.
        if (o.geometry?.attributes?.tangent) o.geometry.deleteAttribute('tangent');
        o.frustumCulled = false;
      }
    });
    // Normalise: HEIGHT tall, feet on y = 0, centred.
    const box = new THREE.Box3().setFromObject(body);
    const size = box.getSize(new THREE.Vector3());
    const s = HEIGHT / (size.y || 1);
    body.scale.setScalar(s);
    const box2 = new THREE.Box3().setFromObject(body);
    const c = box2.getCenter(new THREE.Vector3());
    body.position.set(-c.x, -box2.min.y, -c.z);
    this.turn.add(body);
    this.topY = HEIGHT;
    this.isPlaceholder = false;

    this.mixer = new THREE.AnimationMixer(body);
    this.mixer.addEventListener('finished', e => { if (this.onFinished) this.onFinished(e); });
    for (const clip of gltf.animations) {
      const k = animKind(clip.name) || (gltf.animations.length === 1 ? 'idle' : null);
      if (k && !this.clips[k]) this.clips[k] = clip;
    }
    const extra = Object.entries(model.anims || {}).filter(([k]) => !this.clips[k]);
    await Promise.all(extra.map(async ([k, url]) => {
      try {
        const g = await loader.loadAsync(url);
        if (g.animations[0]) this.clips[k] = g.animations[0];
      } catch (e) { console.warn('anim load failed', k, e); }
    }));
    // Walk clips with root motion would slide him off; keep them in place.
    if (this.clips.walk) {
      const clip = this.clips.walk.clone();
      clip.tracks = clip.tracks.filter(t => !(/hips|root|pelvis/i.test(t.name) && t.name.endsWith('.position')));
      this.clips.walk = clip;
    }
    this.current = null;
    this.setPose(this.pose, true);
    return 'model';
  }

  // ---------- the stand-in warden ----------
  buildPlaceholder() {
    this.clearBody();
    this.isPlaceholder = true;
    const armor = new THREE.MeshStandardMaterial({ color: 0x14304a, metalness: 0.65, roughness: 0.38 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x0a1724, metalness: 0.4, roughness: 0.6 });
    const glow = new THREE.MeshBasicMaterial({ color: CYAN });
    const screenMat = new THREE.MeshBasicMaterial({ color: 0x020a10 });
    const P = {};
    const root = new THREE.Group(); this.turn.add(root); P.root = root;

    const limb = (r, len, mat) => {
      const pivot = new THREE.Group();
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 12), mat);
      m.position.y = -(len / 2 + r * 0.6);
      pivot.add(m);
      return pivot;
    };
    // legs
    P.legL = limb(0.1, 0.42, dark); P.legL.position.set(-0.14, 0.72, 0); root.add(P.legL);
    P.legR = limb(0.1, 0.42, dark); P.legR.position.set(0.14, 0.72, 0); root.add(P.legR);
    // boots
    for (const leg of [P.legL, P.legR]) {
      const boot = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.12, 0.3, 3, 0.04), armor);
      boot.position.set(0, -0.68, 0.04); leg.add(boot);
    }
    // torso
    P.torso = new THREE.Group(); P.torso.position.y = 0.78; root.add(P.torso);
    const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.38, 8, 16), armor);
    chest.position.y = 0.32; chest.scale.set(1, 1, 0.78); P.torso.add(chest);
    const core = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.018, 8, 24), glow);
    core.position.set(0, 0.42, 0.215); P.torso.add(core); P.core = core;
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.03, 8, 32), dark);
    belt.rotation.x = Math.PI / 2; belt.scale.set(1, 0.8, 1); belt.position.y = 0.08; P.torso.add(belt);
    // shoulders + arms
    for (const side of [-1, 1]) {
      const pad = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12, 0, Math.PI * 2, 0, Math.PI / 1.8), armor);
      pad.position.set(side * 0.33, 0.62, 0); pad.rotation.z = -side * 0.4; P.torso.add(pad);
      const arm = limb(0.075, 0.38, dark); arm.position.set(side * 0.36, 0.58, 0); P.torso.add(arm);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 10), armor);
      hand.position.y = -0.58; arm.add(hand);
      P[side < 0 ? 'armL' : 'armR'] = arm;
    }
    // head
    P.head = new THREE.Group(); P.head.position.y = 0.86; P.torso.add(P.head);
    const skull = new THREE.Mesh(new RoundedBoxGeometry(0.52, 0.42, 0.44, 4, 0.12), armor);
    skull.position.y = 0.2; P.head.add(skull);
    const screen = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.27, 0.02, 3, 0.008), screenMat);
    screen.position.set(0, 0.19, 0.215); P.head.add(screen);
    // fins (gill plates)
    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.26, 4), armor);
      fin.position.set(side * 0.3, 0.2, -0.04); fin.rotation.z = -side * 1.2; fin.scale.z = 0.3; P.head.add(fin);
    }
    // eyes + brows (for expressions)
    P.eyes = [];
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.CircleGeometry(0.045, 20), new THREE.MeshBasicMaterial({ color: CYAN }));
      eye.position.set(side * 0.095, 0.19, 0.227); P.head.add(eye); P.eyes.push(eye);
      const brow = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.022), new THREE.MeshBasicMaterial({ color: CYAN }));
      brow.position.set(side * 0.095, 0.265, 0.227); brow.visible = false; brow.userData.side = side; P.head.add(brow);
      (P.brows ||= []).push(brow);
    }
    const mouth = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 0.012), new THREE.MeshBasicMaterial({ color: CYAN }));
    mouth.position.set(0, 0.105, 0.227); mouth.visible = false; P.head.add(mouth); P.mouth = mouth;
    // anglerfish lure
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.4, -0.08), new THREE.Vector3(0, 0.62, -0.02),
      new THREE.Vector3(0, 0.72, 0.16), new THREE.Vector3(0, 0.66, 0.32),
    ]);
    P.lure = new THREE.Group(); P.head.add(P.lure);
    P.lure.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.012, 6), dark));
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 12), glow);
    bulb.position.copy(curve.getPoint(1)); P.lure.add(bulb); P.bulb = bulb;
    const light = new THREE.PointLight(CYAN, 1.2, 1.6); light.position.copy(bulb.position); P.lure.add(light);

    this.parts = P;
    this.topY = 0.78 + 0.86 + 0.75;
    this.setExpression(this.expression);
  }

  setExpression(name) {
    this.expression = name;
    if (this.vrm?.expressionManager) {
      const em = this.vrm.expressionManager;
      for (const n of ['happy', 'angry', 'sad', 'surprised', 'relaxed', 'breach', 'focused', 'blink']) if (em.getExpression(n)) em.setValue(n, 0);
      const map = { sleep: 'blink', normal: null };
      const target = name in map ? map[name] : name;
      if (target && em.getExpression(target)) em.setValue(target, 1);
      return;
    }
    const P = this.parts; if (!P) return;
    const color = name === 'breach' || name === 'angry' ? RED : CYAN;
    for (const m of [...P.eyes, ...P.brows, P.mouth]) m.material.color.setHex(color);
    P.core.material.color.setHex(name === 'breach' ? RED : CYAN);
    P.bulb.material.color.setHex(name === 'breach' ? RED : CYAN);
    P.mouth.visible = false;
    P.brows.forEach(b => { b.visible = false; b.rotation.z = 0; b.position.y = 0.265; });
    P.eyes.forEach(e => { e.scale.set(1, 1, 1); e.rotation.z = 0; });
    switch (name) {
      case 'happy': P.eyes.forEach(e => e.scale.set(1.1, 0.35, 1)); P.eyes.forEach(e => e.position.y = 0.2); break;
      case 'angry': case 'breach':
        P.brows.forEach(b => { b.visible = true; b.rotation.z = b.userData.side * -0.5; b.position.y = 0.25; });
        P.eyes.forEach(e => e.scale.set(1, 0.75, 1)); break;
      case 'sad':
        P.brows.forEach(b => { b.visible = true; b.rotation.z = b.userData.side * 0.45; });
        P.eyes.forEach(e => e.scale.set(0.9, 0.7, 1)); break;
      case 'surprised': P.eyes.forEach(e => e.scale.set(1.35, 1.35, 1)); P.mouth.visible = true; P.mouth.scale.set(0.5, 2.5, 1); break;
      case 'focused': P.eyes.forEach(e => e.scale.set(1.15, 0.45, 1)); P.brows.forEach(b => { b.visible = true; b.position.y = 0.235; }); break;
      case 'sleep': P.eyes.forEach(e => e.scale.set(1.2, 0.12, 1)); break;
      default: P.eyes.forEach(e => e.position.y = 0.19);
    }
    if (name !== 'happy') P.eyes.forEach(e => e.position.y = 0.19);
  }

  // ---------- animation ----------
  hasClip(kind) { return !!this.clips[kind]; }

  setPose(kind, force = false) {
    if (kind === this.pose && !force) return;
    this.pose = kind;
    this.poseT = 0;
    if (this.rig && this.anim) {
      const name = this.anim.clips[kind] ? kind : 'idle';
      playClip(this.anim, name, { once: ['victory', 'defeated'].includes(name) });
      this.current = { kind: name };
      return;
    }
    if (!this.mixer) return;
    const clipKind = this.clips[kind] ? kind
      : kind === 'held' || kind === 'fall' ? (this.clips.fall ? 'fall' : 'idle')
      : kind === 'sleep' ? (this.clips.sit ? 'sit' : 'idle')
      : 'idle';
    const clip = this.clips[clipKind];
    if (!clip || this.current?.kind === clipKind) return;
    const once = ['victory', 'defeated', 'wave'].includes(clipKind);
    const action = this.mixer.clipAction(clip);
    action.reset();
    action.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    action.clampWhenFinished = once;
    action.enabled = true;
    action.play();
    if (this.current) action.crossFadeFrom(this.current.action, 0.25, false);
    this.current = { kind: clipKind, action };
  }

  setFacing(dir) { this.facing = dir; }

  update(dt) {
    this.t += dt; this.poseT = (this.poseT || 0) + dt;
    const t = this.t, pt = this.poseT, pose = this.pose;
    if (this.mixer) this.mixer.update(dt);
    if (this.rig && this.anim) driveArmor(this.rig, this.anim, dt);
    this.sitAmt = (this.sitAmt || 0) + ((this.sitting ? 1 : 0) - (this.sitAmt || 0)) * Math.min(1, dt * 6);

    // facing (side-on to the wall while climbing)
    const target = this.facing * (pose === 'climb' || pose === 'cling' ? 1.45 : 1.15);
    this.faceAngle = (this.faceAngle || 0) + (target - (this.faceAngle || 0)) * Math.min(1, dt * 8);
    // spinning: momentum with friction, then he turns back to face you
    this.spin = this.spin || 0; this.spinVel = this.spinVel || 0;
    if (!this.spinHeld) {
      this.spin += this.spinVel * dt;
      this.spinVel *= Math.exp(-1.1 * dt);
      if (Math.abs(this.spinVel) < 0.6) {
        this.spinVel = 0;
        const home = Math.round(this.spin / (Math.PI * 2)) * Math.PI * 2;
        this.spin += (home - this.spin) * Math.min(1, dt * 2.5);
      }
    }
    this.turn.rotation.y = this.faceAngle + this.spin;

    // shared root motion (works for both the model and the stand-in)
    const m = this.motion;
    let y = 0, rz = 0, rx = 0, sy = 1;
    const clip = !!this.current && this.current.kind === pose;
    if (pose === 'idle') y = clip ? 0 : Math.sin(t * 2) * 0.015;
    if (pose === 'walk' && !clip) y = Math.abs(Math.sin(t * 8)) * 0.04;
    if (pose === 'held') { rz = Math.sin(t * 5) * 0.18; }
    if (pose === 'fall') { rz = Math.sin(t * 14) * 0.08; }
    if (pose === 'land') { sy = 1 - 0.18 * Math.max(0, 1 - pt * 4); }
    if (pose === 'victory' && !clip) y = Math.max(0, Math.sin(pt * 7)) * 0.32;
    if (pose === 'hop') y = Math.max(0, Math.sin(pt * 9)) * 0.18 * Math.max(0, 1 - pt);
    if (pose === 'defeated' && !clip) rx = 0.15;
    if (pose === 'climb') y = Math.abs(Math.sin(t * 5)) * 0.03;
    if (pose === 'hang' || pose === 'shimmy') rz = Math.sin(t * 1.8) * 0.05;
    m.position.y = y; m.rotation.z = rz; m.rotation.x = rx;
    m.scale.set(1 + (1 - sy) * 0.5, sy, 1 + (1 - sy) * 0.5);
    if (this.dizzyUntil > performance.now()) { m.rotation.z += Math.sin(t * 6) * 0.1; m.rotation.x += Math.sin(t * 4.3) * 0.05; }

    if (this.rig?.bind) this.poseBones(pose, t);
    if (this.parts) this.animatePlaceholder(dt);
    if (this.vrm) this.animateVrm(dt);
    this.renderer.render(this.scene, this.camera);
  }

  // Poses the clips don't have: sitting on an edge with legs dangling, and climbing a wall.
  poseBones(pose, t) {
    if (pose !== 'climb' && pose !== 'cling' && pose !== 'hang' && pose !== 'shimmy' && (this.sitAmt || 0) < 0.02) return;   // also eases out of sitting
    const A = this.rig.bind.all;
    this.motion.updateMatrixWorld(true);
    const q = this.rig.root.getWorldQuaternion(new THREE.Quaternion());
    const d = (x, y, z) => new THREE.Vector3(x, y, z).normalize().applyQuaternion(q);
    const point = (n, dir) => {
      const b = A[n], k = b && b.children.find(c => /^mixamorig/.test(c.name));
      if (b && k) aim(b, k, dir);
    };
    if (pose === 'hang' || pose === 'shimmy') {
      // hanging from the top edge of the screen by both hands; shimmying moves hand over hand
      const m = pose === 'shimmy' ? Math.sin(t * 6) : 0, sway = Math.sin(t * 1.8);
      point('LeftArm', d(0.12 + 0.12 * m, 1, 0.05)); point('LeftForeArm', d(0.04 + 0.1 * m, 1, 0.02));
      point('RightArm', d(-0.12 + 0.12 * m, 1, 0.05)); point('RightForeArm', d(-0.04 + 0.1 * m, 1, 0.02));
      point('LeftUpLeg', d(0.08, -1, 0.18 * sway)); point('LeftLeg', d(0.03, -1, 0.1 + 0.25 * Math.max(0, sway)));
      point('RightUpLeg', d(-0.08, -1, -0.18 * sway)); point('RightLeg', d(-0.03, -1, 0.1 + 0.25 * Math.max(0, -sway)));
      return;
    }
    if (pose === 'climb' || pose === 'cling') {
      const kL = pose === 'cling' ? 0.75 : (Math.sin(t * 5) + 1) / 2, kR = 1 - kL;          // left hand reaches while right pulls
      const arm = (s, k) => d(s * (0.25 - 0.12 * k), 0.35 + 0.65 * k, 0.6 - 0.3 * k);
      point('LeftArm', arm(1, kL)); point('LeftForeArm', d(0.05, 0.55 + 0.45 * kL, 0.5 - 0.25 * kL));
      point('RightArm', arm(-1, kR)); point('RightForeArm', d(-0.05, 0.55 + 0.45 * kR, 0.5 - 0.25 * kR));
      const leg = (s, k) => d(s * 0.1, -1 + 0.8 * k, 0.15 + 0.75 * k);
      point('LeftUpLeg', leg(1, kR)); point('LeftLeg', d(0.05, -1, 0.15 - 0.3 * kR));
      point('RightUpLeg', leg(-1, kL)); point('RightLeg', d(-0.05, -1, 0.15 - 0.3 * kL));
      return;
    }
    // sitting: thighs forward, shins hanging and swinging a little
    const k = this.sitAmt || 0;
    const mix = (a, b) => a.clone().lerp(b, k).normalize();
    const asleep = pose === 'sleep';
    if (this.sitStyle === 'floor') {
      // sitting on the taskbar: knees up, feet planted, knees rocking and feet tapping
      const rock = asleep ? 0 : Math.sin(t * 1.9) * 0.28, tapL = asleep ? 0 : Math.max(0, Math.sin(t * 5.2)) * 0.4, tapR = asleep ? 0 : Math.max(0, Math.sin(t * 5.2 + 2)) * 0.4;
      point('LeftUpLeg', mix(d(0.08, -1, 0.02), d(0.24 + rock, 0.78, 0.58)));
      point('RightUpLeg', mix(d(-0.08, -1, 0.02), d(-0.24 + rock, 0.78, 0.58)));
      point('LeftLeg', mix(d(0.02, -1, 0.05), d(0.05, -1, 0.12 + tapL)));
      point('RightLeg', mix(d(-0.02, -1, 0.05), d(-0.05, -1, 0.12 + tapR)));
      // leaning back on his hands
      point('LeftArm', mix(d(0.3, -0.95, 0.02), d(0.4, -0.85, -0.3)));
      point('RightArm', mix(d(-0.3, -0.95, 0.02), d(-0.4, -0.85, -0.3)));
      point('LeftForeArm', mix(d(0.1, -1, 0.1), d(0.12, -1, -0.15)));
      point('RightForeArm', mix(d(-0.1, -1, 0.1), d(-0.12, -1, -0.15)));
      if (asleep) point('Neck', d(0.1, 0.8, 0.45));
      return;
    }
    // on an edge: legs kick back and forth from the knee, one after the other, livelier now and then
    const pep = 0.75 + 0.25 * Math.sin(t * 0.37);
    const kL = asleep ? 0 : Math.sin(t * 2.6) * pep, kR = asleep ? 0 : Math.sin(t * 2.6 + Math.PI) * pep;
    point('LeftUpLeg', mix(d(0.08, -1, 0.02), d(0.16, -0.1 + 0.12 * Math.max(0, kL), 1)));
    point('RightUpLeg', mix(d(-0.08, -1, 0.02), d(-0.16, -0.1 + 0.12 * Math.max(0, kR), 1)));
    point('LeftLeg', mix(d(0.02, -1, 0.05), d(0.04, -1, 0.1 + 0.8 * kL)));
    point('RightLeg', mix(d(-0.02, -1, 0.05), d(-0.04, -1, 0.1 + 0.8 * kR)));
    point('LeftArm', mix(d(0.3, -0.95, 0.02), d(0.42, -0.85, 0.1)));
    point('RightArm', mix(d(-0.3, -0.95, 0.02), d(-0.42, -0.85, 0.1)));
    point('LeftForeArm', mix(d(0.1, -1, 0.1), d(0.05, -0.75, 0.6)));
    point('RightForeArm', mix(d(-0.1, -1, 0.1), d(-0.05, -0.75, 0.6)));
    if (pose === 'sleep') { point('Neck', d(0.1, 0.8, 0.45)); }
  }

  animatePlaceholder(dt) {
    const P = this.parts, t = this.t, pt = this.poseT, pose = this.pose;
    const lerp = (obj, prop, v, k = 10) => { obj[prop] += (v - obj[prop]) * Math.min(1, dt * k); };
    let legL = 0, legR = 0, armLx = 0, armRx = 0, armLz = 0.08, armRz = -0.08, headX = 0, torsoX = 0, headZ = 0;
    switch (pose) {
      case 'walk': {
        const s = Math.sin(t * 8);
        legL = s * 0.55; legR = -s * 0.55; armLx = -s * 0.45; armRx = s * 0.45; break;
      }
      case 'held': {
        const s = Math.sin(t * 6);
        legL = s * 0.4; legR = -s * 0.4; armLz = 2.6; armRz = -2.6; break;
      }
      case 'fall': armLz = 2.2; armRz = -2.2; legL = 0.3; legR = -0.2; break;
      case 'typing': {
        armLx = -1.25 + Math.sin(t * 22) * 0.08; armRx = -1.25 + Math.sin(t * 22 + 1.7) * 0.08;
        armLz = -0.15; armRz = 0.15; headX = 0.18; break;
      }
      case 'victory': armLz = 2.7; armRz = -2.7; legL = -0.15; legR = 0.15; break;
      case 'hop': armLz = 0.9; armRz = -0.9; break;
      case 'wave': armRz = -2.4 + Math.sin(pt * 12) * 0.35; break;
      case 'defeated': headX = 0.5; torsoX = 0.2; armLx = 0.15; armRx = 0.15; break;
      case 'sleep': headX = 0.35; headZ = 0.18; legL = -1.45; legR = -1.45; break;
      case 'sit': legL = -1.3 + Math.sin(t * 2.6) * 0.45; legR = -1.3 + Math.sin(t * 2.6 + Math.PI) * 0.45; armLz = 0.35; armRz = -0.35; break;
      case 'hang': case 'shimmy': armLz = 3.0 + (pose === 'shimmy' ? Math.sin(t * 6) * 0.2 : 0); armRz = -3.0 + (pose === 'shimmy' ? Math.sin(t * 6) * 0.2 : 0); legL = Math.sin(t * 1.8) * 0.3; legR = -Math.sin(t * 1.8) * 0.3; break;
      case 'cling': armLz = 2.5; armRz = -2.5; armLx = -0.4; armRx = -0.4; legL = -0.5; break;
      case 'climb': {
        const s = Math.sin(t * 5);
        armLz = 2.5 + s * 0.4; armRz = -2.5 + s * 0.4; armLx = -0.4; armRx = -0.4; legL = -0.9 * Math.max(0, -s); legR = -0.9 * Math.max(0, s); break;
      }
      case 'pushups': armLz = 0.6; armRz = -0.6; break;
      case 'think': armRx = -1.6; armRz = 0.5; headZ = 0.15; break;
      default: armLx = Math.sin(t * 1.3) * 0.04; armRx = -Math.sin(t * 1.3) * 0.04; headZ = Math.sin(t * 0.7) * 0.04;
    }
    lerp(P.legL.rotation, 'x', legL, 14); lerp(P.legR.rotation, 'x', legR, 14);
    lerp(P.armL.rotation, 'x', armLx, 14); lerp(P.armR.rotation, 'x', armRx, 14);
    lerp(P.armL.rotation, 'z', armLz); lerp(P.armR.rotation, 'z', armRz);
    lerp(P.head.rotation, 'x', headX, 6); lerp(P.head.rotation, 'z', headZ, 6); lerp(P.torso.rotation, 'x', torsoX, 6);
    // lure sways and pulses
    P.lure.rotation.z = Math.sin(t * 1.7) * 0.12 + (pose === 'walk' ? Math.sin(t * 8) * 0.08 : 0);
    P.lure.rotation.x = Math.sin(t * 1.1) * 0.06;
    const pulse = 0.85 + Math.sin(t * 3) * 0.15;
    P.bulb.scale.setScalar(pulse); P.core.scale.setScalar(0.9 + Math.sin(t * 2.2) * 0.1);
    // blink
    if (this.expression === 'normal' || this.expression === 'focused') {
      if (t > this.blinkAt) {
        const k = t - this.blinkAt;
        const base = this.expression === 'focused' ? 0.45 : 1;
        P.eyes.forEach(e => e.scale.y = k < 0.12 ? base * 0.1 : base);
        if (k > 0.12) this.blinkAt = t + 2.5 + Math.random() * 3;
      }
    }
  }

  // Blinks and a talking mouth on the VRM's own expressions.
  animateVrm(dt) {
    const em = this.vrm.expressionManager; if (!em) return;
    const t = this.t;
    if (em.getExpression('blink') && (this.expression === 'normal' || this.expression === 'focused')) {
      let v = 0;
      if (t > this.blinkAt) { const k = t - this.blinkAt; v = k < 0.06 ? k / 0.06 : k < 0.14 ? 1 - (k - 0.06) / 0.08 : 0; if (k > 0.14) this.blinkAt = t + 2.5 + Math.random() * 3; }
      em.setValue('blink', v);
    }
    if (em.getExpression('aa')) em.setValue('aa', this.mouth > 0.02 ? this.mouth : this.talkUntil > performance.now() ? (0.5 + 0.5 * Math.sin(t * 22)) * 0.8 : 0);
    em.update();
    if (this.vrm.springBoneManager) this.vrm.springBoneManager.update(dt);
  }

  talk(ms) { this.talkUntil = performance.now() + ms; }

  // Is there a visible pixel of Alcom near (x, y) in canvas CSS pixels?
  hit(x, y) {
    if (x < 0 || y < 0 || x > this.w || y > this.h) return false;
    const gl = this.renderer.getContext();
    const dpr = this.renderer.getPixelRatio();
    const r = 4;
    const px = Math.round(x * dpr) - r, py = Math.round((this.h - y) * dpr) - r;
    const buf = new Uint8Array((r * 2) * (r * 2) * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(Math.max(0, px), Math.max(0, py), r * 2, r * 2, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    for (let i = 3; i < buf.length; i += 4) if (buf[i] > 24) return true;
    return false;
  }
}
