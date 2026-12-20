// Plays the Abyssal System's shared clips (anims.glb, made on the Scrapdiver)
// on any warden armor set. Adapted from abyssal-system/game/src/scene/armorModel.js:
// each frame copies the clip's model-space rotation change onto the target's bind pose.
import * as THREE from 'three';

const NAMES = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand'];

export const hasMixamoRig = root => !!root.getObjectByName('mixamorigHips');

export function aim(b, child, dir) {
  const p = new THREE.Vector3(), c = new THREE.Vector3(), bw = new THREE.Quaternion(), pw = new THREE.Quaternion();
  b.updateWorldMatrix(true, true); b.getWorldPosition(p); child.getWorldPosition(c);
  const q = new THREE.Quaternion().setFromUnitVectors(c.sub(p).normalize(), dir.clone().normalize());
  b.getWorldQuaternion(bw); b.parent.getWorldQuaternion(pw);
  b.quaternion.copy(pw.invert().multiply(q.multiply(bw))); b.updateWorldMatrix(false, true);
}

// Call while `root` is not parented yet: everything here is in the model's own space.
export function prepareArmor(root, height, envMap) {
  root.position.set(0, 0, 0); root.rotation.set(0, 0, 0); root.scale.setScalar(1); root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root), s = height / (box.max.y - box.min.y);
  root.scale.setScalar(s); root.updateMatrixWorld(true);
  const b2 = new THREE.Box3().setFromObject(root), c = b2.getCenter(new THREE.Vector3());
  root.position.set(-c.x, -b2.min.y, -c.z); root.updateMatrixWorld(true);

  const glow = [];
  root.traverse(o => {
    if (!o.isMesh) return;
    o.frustumCulled = false;
    for (const m of [].concat(o.material)) {
      if (envMap) { m.envMap = envMap; m.envMapIntensity = 0.9; }
      if (m.emissiveMap) { m.emissive.set(0xffffff); m.emissiveIntensity = 2; glow.push(m); }
    }
  });

  const bones = {};
  for (const n of NAMES) bones[n] = root.getObjectByName('mixamorig' + n);
  const ok = NAMES.every(n => bones[n]);
  const all = {}, order = [], parentOf = {}, restQ = {}, restLocal = {};
  if (bones.Hips) bones.Hips.traverse(o => { if (/^mixamorig/.test(o.name)) { const n = o.name.slice(9); all[n] = o; order.push(n); } });
  for (const n of order) {
    const o = all[n]; restQ[n] = o.getWorldQuaternion(new THREE.Quaternion()); restLocal[n] = o.quaternion.clone();
    if (/^mixamorig/.test(o.parent.name)) parentOf[n] = o.parent.name.slice(9);
  }
  const hips = bones.Hips;
  const bind = hips ? {
    all, order, parentOf, restQ, restLocal,
    hipsParentQ: hips.parent.getWorldQuaternion(new THREE.Quaternion()),
    hipsParentInv: hips.parent.matrixWorld.clone().invert(),
    hipsRest: hips.getWorldPosition(new THREE.Vector3()),
  } : null;
  if (ok) {
    // A-pose -> relaxed, used until the clips arrive
    aim(bones.LeftArm, bones.LeftForeArm, new THREE.Vector3(.34, -.94, .02));
    aim(bones.RightArm, bones.RightForeArm, new THREE.Vector3(-.34, -.94, .02));
    aim(bones.LeftForeArm, bones.LeftHand, new THREE.Vector3(.2, -.93, .3));
    aim(bones.RightForeArm, bones.RightHand, new THREE.Vector3(-.2, -.93, .3));
  }
  return { root, bones, glow, ok, bind };
}

export function buildSource(g) {
  const scene = g.scene; scene.updateMatrixWorld(true);
  const all = {}, order = [], parentOf = {};
  scene.traverse(o => { if (/^mixamorig/.test(o.name) && !all[o.name.slice(9)]) { const n = o.name.slice(9); all[n] = o; order.push(n); } });
  const hips = all.Hips; if (!hips) return null;
  const restInv = {}, restDir = {};
  for (const n of order) {
    const kid = all[n].children.find(c => /^mixamorig/.test(c.name));
    if (kid) restDir[n] = kid.getWorldPosition(new THREE.Vector3()).sub(all[n].getWorldPosition(new THREE.Vector3())).normalize();
    restInv[n] = all[n].getWorldQuaternion(new THREE.Quaternion()).invert();
    if (/^mixamorig/.test(all[n].parent.name)) parentOf[n] = all[n].parent.name.slice(9);
  }
  const clips = {}; g.animations.forEach(c => { clips[c.name] = c; });
  const mixer = new THREE.AnimationMixer(scene);
  const S = {
    scene, all, order, parentOf, restInv, restDir, clips, mixer, actions: {}, cur: null, name: null, rootQ: {},
    hipsParentQ: hips.parent.getWorldQuaternion(new THREE.Quaternion()), hipsParentM: hips.parent.matrixWorld.clone(),
    hipsRestY: hips.getWorldPosition(new THREE.Vector3()).y,
  };
  playClip(S, 'idle');
  return S;
}

export function playClip(S, name, { once = false, fade = 0.3 } = {}) {
  const clip = S.clips[name]; if (!clip) return false;
  if (S.name === name && !once) return true;
  const a = S.actions[name] || (S.actions[name] = S.mixer.clipAction(clip));
  a.reset(); a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = once;
  a.setEffectiveWeight(1).play();
  if (S.cur && S.cur !== a) S.cur.crossFadeTo(a, fade, false);
  S.cur = a; S.name = name; return true;
}

const vq = new THREE.Quaternion(), pv = new THREE.Vector3();
export function driveArmor(R, S, dt) {
  S.mixer.update(dt);
  for (const n of S.order) {
    const p = S.parentOf[n];
    (S.rootQ[n] || (S.rootQ[n] = new THREE.Quaternion())).copy(p ? S.rootQ[p] : S.hipsParentQ).multiply(S.all[n].quaternion);
  }
  const B = R.bind; if (!B) return;
  const tq2 = R._tq || (R._tq = {});
  for (const n of B.order) {
    const o = B.all[n], pq = n === 'Hips' ? B.hipsParentQ : tq2[B.parentOf[n]];
    const w = tq2[n] || (tq2[n] = new THREE.Quaternion());
    if (S.rootQ[n]) w.copy(S.rootQ[n]).multiply(S.restInv[n]).multiply(B.restQ[n]);
    else w.copy(pq || B.hipsParentQ).multiply(B.restLocal[n]);
    o.quaternion.copy(vq.copy(pq || B.hipsParentQ).invert().multiply(w));
  }
  // hips height (jumps, push-ups), scaled to this set; no sideways drift
  pv.copy(S.all.Hips.position).applyMatrix4(S.hipsParentM);
  const dy = (pv.y - S.hipsRestY) * (B.hipsRest.y / S.hipsRestY);
  B.all.Hips.position.copy(pv.set(B.hipsRest.x, B.hipsRest.y + dy, B.hipsRest.z).applyMatrix4(B.hipsParentInv));
  const pulse = 1.8 + .6 * Math.sin(performance.now() / 430);
  R.glow.forEach(m => { m.emissiveIntensity = pulse; });
}

// Models rigged in a different rest pose (Alcom is in a T-pose, the clips were made on an
// A-pose) get their limbs turned to the clips' rest pose first, then the bind data is redone.
const LIMBS = ['LeftShoulder', 'LeftArm', 'LeftForeArm', 'RightShoulder', 'RightArm', 'RightForeArm', 'LeftUpLeg', 'LeftLeg', 'RightUpLeg', 'RightLeg'];
export function matchRest(R, S) {
  const B = R.bind; if (!B || R.matchedTo === S) return;
  // undo the relaxed-arm tweak and start from the file's own rest pose
  for (const n of B.order) B.all[n].quaternion.copy(B.restLocal[n]);
  R.root.updateMatrixWorld(true);
  for (const n of LIMBS) {
    const o = B.all[n], dir = S.restDir[n];
    const kid = o && o.children.find(c => /^mixamorig/.test(c.name));
    if (o && kid && dir) aim(o, kid, dir);
  }
  R.root.updateMatrixWorld(true);
  for (const n of B.order) { const o = B.all[n]; B.restQ[n] = o.getWorldQuaternion(new THREE.Quaternion()); B.restLocal[n] = o.quaternion.clone(); }
  R._tq = null; R.matchedTo = S;
}
