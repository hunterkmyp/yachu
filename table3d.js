/* 야추 다이스 — 3D 테이블 (three.js 그림 + cannon-es 물리)
   결과 눈은 게임이 먼저 난수로 정하고, 물리로 굴린 뒤 그 눈이 위로 오게 주사위를 돌려 붙인다.
   그래서 굴림은 진짜처럼 보이고 확률은 정확히 1/6 이다. */
(function () {
  "use strict";
  const T = window.V3, C = window.V3.CANNON;
  const D = 1.3, H = D / 2;                       // 주사위 크기
  const IN = { x: 5.2, z0: -3.7, z1: 3.1 };       // 굴림판 안쪽
  const RAIL_Z = 4.75, RAIL_Y = 0.3, ROW_Z = -0.2;
  const slotX = (i) => (i - 2) * 2.02;
  const FACE = { 1: [0, 1, 0], 6: [0, -1, 0], 3: [1, 0, 0], 4: [-1, 0, 0], 2: [0, 0, 1], 5: [0, 0, -1] };
  const SIDE_VALUES = [3, 4, 1, 6, 2, 5];          // +x -x +y -y +z -z
  const PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
    5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]] };
  const FELTS = { green: 0x17664a, navy: 0x2a549c, wine: 0x97304a };
  const SKINS = { ivory: ["#f7f0e0", "#231c17", "#c22d22"], black: ["#26262b", "#f4ead2", "#f0b23e"], ruby: ["#b3202c", "#fff3df", "#ffd36b"] };
  const V = (x, y, z) => new T.Vector3(x, y, z);
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);

  function canvas(w, h, draw) { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); return c; }

  const S = 256;
  function pipSpots(v) { const r = v === 1 ? 36 : 24, g = 62; return PIPS[v].map(([x, y]) => [S / 2 + x * g, S / 2 + y * g, r]); }
  function faceColor(v, skin) {
    return canvas(S, S, (g) => {
      g.fillStyle = skin[0]; g.fillRect(0, 0, S, S);
      for (const [x, y, r] of pipSpots(v)) {
        g.fillStyle = v === 1 ? skin[2] : skin[1];
        g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      }
    });
  }
  function faceNormal(v) { // 눈이 실제로 파인 것처럼 보이게 하는 법선 그림
    return canvas(S, S, (g) => {
      const im = g.createImageData(S, S), spots = pipSpots(v);
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        let nx = 0, ny = 0;
        for (const [cx, cy, r] of spots) {
          const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
          if (d < r + 2 && d > 0) { const k = d < r ? 0.75 * d / r : 0.75 * (r + 2 - d) / 2; nx = -dx / d * k; ny = dy / d * k; }
        }
        const nz = Math.sqrt(Math.max(0.05, 1 - nx * nx - ny * ny)), i = (y * S + x) * 4;
        im.data[i] = nx * 127 + 128; im.data[i + 1] = ny * 127 + 128; im.data[i + 2] = nz * 127 + 128; im.data[i + 3] = 255;
      }
      g.putImageData(im, 0, 0);
    });
  }
  function faceGloss(v) { // 초록 = 거칠기, 빨강 = 코팅: 눈은 무광이라 어느 각도에서도 또렷하다
    return canvas(S, S, (g) => { g.fillStyle = "rgb(255,107,0)"; g.fillRect(0, 0, S, S); g.fillStyle = "rgb(0,255,0)"; for (const [x, y, r] of pipSpots(v)) { g.beginPath(); g.arc(x, y, r + 1, 0, 7); g.fill(); } });
  }
  function roundRect(s, x0, y0, x1, y1, r) {
    s.moveTo(x0 + r, y0); s.lineTo(x1 - r, y0); s.absarc(x1 - r, y0 + r, r, -Math.PI / 2, 0);
    s.lineTo(x1, y1 - r); s.absarc(x1 - r, y1 - r, r, 0, Math.PI / 2);
    s.lineTo(x0 + r, y1); s.absarc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI);
    s.lineTo(x0, y0 + r); s.absarc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5);
    return s;
  }

  /* ---------- 물리: 미리 끝까지 굴려 보고 움직임을 녹화 ---------- */
  function simulate(n) {
    for (let attempt = 0; attempt < 40; attempt++) {
      const w = new C.World({ gravity: new C.Vec3(0, -46, 0) });
      w.solver.iterations = 14; w.allowSleep = false;
      const mDie = new C.Material(), mFelt = new C.Material(), mWood = new C.Material();
      w.addContactMaterial(new C.ContactMaterial(mDie, mFelt, { friction: 0.35, restitution: 0.32 }));
      w.addContactMaterial(new C.ContactMaterial(mDie, mWood, { friction: 0.08, restitution: 0.5 }));
      w.addContactMaterial(new C.ContactMaterial(mDie, mDie, { friction: 0.08, restitution: 0.35 }));
      const plane = (mat, p, axis, ang) => { const b = new C.Body({ mass: 0, material: mat, shape: new C.Plane() }); b.position.set(...p); b.quaternion.setFromAxisAngle(new C.Vec3(...axis), ang); w.addBody(b); };
      plane(mFelt, [0, 0, 0], [1, 0, 0], -Math.PI / 2);
      plane(mWood, [-IN.x, 0, 0], [0, 1, 0], Math.PI / 2);
      plane(mWood, [IN.x, 0, 0], [0, 1, 0], -Math.PI / 2);
      plane(mWood, [0, 0, IN.z0], [0, 1, 0], 0);
      plane(mWood, [0, 0, IN.z1], [0, 1, 0], Math.PI);
      const hits = [], R = (a) => (Math.random() * 2 - 1) * a; let t = 0;
      const bodies = Array.from({ length: n }, (_, j) => {
        const layer = j >> 1, side = n === 1 || (j === n - 1 && n % 2) ? 0 : j % 2 ? 0.8 : -0.8;
        const b = new C.Body({ mass: 1, material: mDie, shape: new C.Box(new C.Vec3(H, H, H)), linearDamping: 0.12, angularDamping: 0.14 });
        b.position.set(0.7 + layer * 1.35, 2.7 + layer * 0.95, -0.4 + side + R(0.05));
        b.quaternion.setFromEuler(R(3), R(3), R(3));
        b.velocity.set(-9 - Math.random() * 5, -2 + R(1.5), R(4));
        b.angularVelocity.set(R(16), R(16), 8 + R(12));
        let last = -1;
        b.addEventListener("collide", (e) => {
          const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
          if (v > 2.2 && t - last > 0.05) { last = t; hits.push({ t, v, kind: e.body.material === mFelt ? "felt" : "hard" }); }
        });
        w.addBody(b); return b;
      });
      const frames = []; let still = 0;
      for (let s = 0; s < 560 && still < 16; s++) {
        if (s % 2 === 0) frames.push(bodies.map((b) => [b.position.x, b.position.y, b.position.z, b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w]));
        w.step(1 / 120); t += 1 / 120;
        still = bodies.every((b) => b.velocity.lengthSquared() < 0.03 && b.angularVelocity.lengthSquared() < 0.05) ? still + 1 : 0;
      }
      frames.push(bodies.map((b) => [b.position.x, b.position.y, b.position.z, b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w]));
      const tops = bodies.map((b) => { // 어느 면이 위인지
        const up = V(0, 1, 0).applyQuaternion(new T.Quaternion(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w).invert());
        const a = [up.x, up.y, up.z], m = a.reduce((k, v, i) => (Math.abs(v) > Math.abs(a[k]) ? i : k), 0);
        return { ok: Math.abs(a[m]) > 0.99 && Math.abs(b.position.y - H) < 0.08, axis: V(m === 0 ? Math.sign(a[0]) : 0, m === 1 ? Math.sign(a[1]) : 0, m === 2 ? Math.sign(a[2]) : 0) };
      });
      if (still >= 16 && tops.every((o) => o.ok)) return { frames, tops, hits, dur: t, attempt };
    }
    return null;
  }

  function create(cv, onSound) {
    const renderer = new T.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: "high-performance" });
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap;
    renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
    const scene = new T.Scene(); scene.background = new T.Color(0x120a05);
    const cam = new T.PerspectiveCamera(28, 1, 1, 120);
    const pm = new T.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(new T.RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.32;

    const lamp = new T.SpotLight(0xffe2b8, 1900, 60, 0.6, 0.75, 2);
    lamp.position.set(-9, 15.5, -9); lamp.target.position.set(0.3, 0, 0.8);
    lamp.castShadow = true; lamp.shadow.mapSize.set(2048, 2048); lamp.shadow.radius = 5; lamp.shadow.bias = -0.0006; lamp.shadow.normalBias = 0.03;
    lamp.shadow.camera.near = 6; lamp.shadow.camera.far = 32;
    scene.add(lamp, lamp.target);
    const fill = new T.DirectionalLight(0x9fc2ff, 0.35); fill.position.set(8, 10, 9); scene.add(fill);

    let dirty = true; const wake = () => { dirty = true; };
    const loader = new T.TextureLoader(), aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const tex = (url, srgb, rep) => { const t = loader.load(url, wake); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rep, rep); t.anisotropy = aniso; if (srgb) t.colorSpace = T.SRGBColorSpace; return t; };
    const A = window.YACHU_ASSETS;
    const table = new T.Mesh(new T.PlaneGeometry(90, 90), new T.MeshStandardMaterial({ map: tex(A.woodColor, true, 5), normalMap: tex(A.woodNormal, false, 5), roughness: 0.62, color: 0xb9a08c }));
    table.rotation.x = -Math.PI / 2; table.position.y = -0.35; table.receiveShadow = true; scene.add(table);

    // 원목 틀 (굴림판 + 남긴 주사위 받침이 한 덩어리)
    const sh = roundRect(new T.Shape(), -6.05, -6.2, 6.05, 4.55, 1.1);
    sh.holes.push(roundRect(new T.Path(), -IN.x, -IN.z1, IN.x, -IN.z0, 0.7), roundRect(new T.Path(), -IN.x, -5.6, IN.x, -3.9, 0.45));
    const frameGeo = new T.ExtrudeGeometry(sh, { depth: 1.05, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.12, bevelOffset: -0.12, bevelSegments: 4, curveSegments: 14 });
    frameGeo.rotateX(-Math.PI / 2);
    const frame = new T.Mesh(frameGeo, new T.MeshPhysicalMaterial({ map: tex(A.woodColor, true, 0.1), normalMap: tex(A.woodNormal, false, 0.1), color: 0xffc99a, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.3 }));
    frame.position.y = -0.3; frame.castShadow = frame.receiveShadow = true; scene.add(frame);

    const feltTex = new T.CanvasTexture(canvas(512, 512, (g, w, h) => {
      const im = g.createImageData(w, h);
      for (let i = 0; i < im.data.length; i += 4) { const v = 205 + Math.random() * 50; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
      g.putImageData(im, 0, 0); g.lineWidth = 1;
      for (let i = 0; i < 2600; i++) { g.strokeStyle = Math.random() < 0.5 ? "rgba(255,255,255,.16)" : "rgba(0,0,0,.13)"; const x = Math.random() * w, y = Math.random() * h, a = Math.random() * 7; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * 6, y + Math.sin(a) * 6, x + Math.cos(a + 0.7) * 12, y + Math.sin(a + 0.7) * 12); g.stroke(); }
    }));
    feltTex.wrapS = feltTex.wrapT = T.RepeatWrapping; feltTex.repeat.set(4, 3); feltTex.colorSpace = T.SRGBColorSpace; feltTex.anisotropy = aniso;
    const feltMat = new T.MeshPhysicalMaterial({ map: feltTex, bumpMap: feltTex, bumpScale: 1.2, roughness: 1, sheen: 0.5, sheenRoughness: 0.6, color: FELTS.green });
    const felt = new T.Mesh(new T.PlaneGeometry(10.6, 7), feltMat); felt.rotation.x = -Math.PI / 2; felt.position.z = (IN.z0 + IN.z1) / 2; felt.receiveShadow = true; scene.add(felt);
    const railMat = feltMat.clone();
    const rail = new T.Mesh(new T.PlaneGeometry(10.6, 2), railMat); rail.rotation.x = -Math.PI / 2; rail.position.set(0, RAIL_Y, RAIL_Z); rail.receiveShadow = true; scene.add(rail);
    const brass = () => new T.MeshStandardMaterial({ color: 0xd9a94e, metalness: 0.9, roughness: 0.3, emissive: 0xffa722, emissiveIntensity: 0 });
    // 금색 선: 굴림판 테두리와 받침 5칸
    const ring = (w, h, r, th, mat) => { const o = roundRect(new T.Shape(), -w, -h, w, h, r); o.holes.push(roundRect(new T.Path(), -w + th, -h + th, w - th, h - th, Math.max(0.05, r - th))); const m = new T.Mesh(new T.ShapeGeometry(o, 10), mat); m.rotation.x = -Math.PI / 2; m.receiveShadow = true; scene.add(m); return m; };
    ring(4.75, 2.95, 0.5, 0.045, brass()).position.set(0, 0.012, felt.position.z);
    const slots = Array.from({ length: 5 }, (_, i) => { const m = ring(0.78, 0.72, 0.16, 0.05, brass()); m.position.set(slotX(i), RAIL_Y + 0.012, RAIL_Z); return m; });

    // 주사위
    const geo = new T.RoundedBoxGeometry(D, D, D, 6, 0.19);
    const normals = SIDE_VALUES.map((v) => { const t = new T.CanvasTexture(faceNormal(v)); t.anisotropy = aniso; return t; });
    const gloss = SIDE_VALUES.map((v) => { const t = new T.CanvasTexture(faceGloss(v)); t.anisotropy = aniso; return t; });
    const mats = SIDE_VALUES.map((v, i) => new T.MeshPhysicalMaterial({ normalMap: normals[i], normalScale: new T.Vector2(0.7, 0.7), roughnessMap: gloss[i], clearcoatMap: gloss[i], roughness: 1, clearcoat: 0.4, clearcoatRoughness: 0.32 }));
    const dice = Array.from({ length: 5 }, (_, i) => { const m = new T.Mesh(geo, mats); m.castShadow = m.receiveShadow = true; m.visible = false; m.position.set(slotX(i), H, ROW_Z); scene.add(m); return m; });

    // 가죽 컵
    const leather = new T.CanvasTexture(canvas(256, 256, (g) => { g.fillStyle = "#777"; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 2600; i++) { const v = 90 + Math.random() * 90 | 0; g.fillStyle = `rgba(${v},${v},${v},.55)`; g.beginPath(); g.ellipse(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 4, 1 + Math.random() * 3, Math.random() * 3, 0, 7); g.fill(); } }));
    leather.wrapS = leather.wrapT = T.RepeatWrapping; leather.repeat.set(5, 2);
    const cup = new T.Group();
    const prof = [[0, -1.5], [1.22, -1.5], [1.34, -1.42], [1.42, -1.2], [1.62, 1.35], [1.66, 1.48], [1.6, 1.55], [1.5, 1.5], [1.44, 1.3], [1.26, -1.2], [0, -1.3]].map(([x, y]) => new T.Vector2(x, y));
    const cupBody = new T.Mesh(new T.LatheGeometry(prof, 56), new T.MeshPhysicalMaterial({ color: 0x7a2e1d, roughness: 0.5, bumpMap: leather, bumpScale: 2.4, clearcoat: 0.25, clearcoatRoughness: 0.45, side: T.DoubleSide }));
    const band = (r, y) => { const m = new T.Mesh(new T.TorusGeometry(r, 0.055, 10, 56), brass()); m.rotation.x = Math.PI / 2; m.position.y = y; return m; };
    cup.add(cupBody, band(1.645, 1.22), band(1.44, -1.12));
    cup.traverse((o) => { o.castShadow = o.receiveShadow = true; });
    // 컵 속에 보이는 작은 주사위
    const inner = [[-0.5, -0.75, 0.35], [0.5, -0.8, 0.4], [0.05, -0.75, -0.55], [-0.42, 0, -0.2], [0.45, -0.02, -0.1]].map((p, i) => { const m = new T.Mesh(geo, mats); m.scale.setScalar(0.6); m.position.set(...p); m.rotation.set(i * 1.9, i * 2.3, i * 0.7); cup.add(m); return m; });
    const fillCup = (n) => { inner.forEach((m, i) => { m.visible = i < n; }); };
    scene.add(cup);
    const CUP_WAIT = V(0, 1.5, -0.3), CUP_SIDE = V(8.6, 1.15, -2.6), CUP_SHAKE = V(2.6, 4.1, -0.4);
    cup.position.copy(CUP_WAIT);

    /* ---------- 움직임 ---------- */
    let tweens = [], shaking = null, speed = 1, gen = 0; // gen: place() 로 새로 놓을 때마다 올려, 끊긴 움직임의 뒷처리를 막는다
    function tween(ms, fn, delay = 0) {
      return new Promise((res) => { tweens.push({ t0: performance.now() + delay * speed, ms: ms * speed, fn, res }); });
    }
    function moveCup(to, rotZ, ms) {
      const p = cup.position.clone(), q = cup.quaternion.clone(), q2 = new T.Quaternion().setFromAxisAngle(V(0, 0, 1), rotZ);
      return tween(ms, (k) => { k = ease(k); cup.position.lerpVectors(p, to, k); cup.quaternion.slerpQuaternions(q, q2, k); });
    }
    const restPose = (i, value, kept, from) => {
      // 눈이 바로 보이도록 가장 가까운 90도로 반듯하게
      const up = V(...FACE[value]), q = from ? from.clone() : new T.Quaternion();
      const now = up.clone().applyQuaternion(q); q.premultiply(new T.Quaternion().setFromUnitVectors(now, V(0, 1, 0)));
      const side = V(...(Math.abs(up.x) > 0.5 ? [0, 0, 1] : [1, 0, 0])).applyQuaternion(q);
      const a = Math.atan2(side.z, side.x), snap = Math.round(a / (Math.PI / 2)) * (Math.PI / 2);
      q.premultiply(new T.Quaternion().setFromAxisAngle(V(0, 1, 0), a - snap));
      return { p: V(slotX(i), kept ? RAIL_Y + H : H, kept ? RAIL_Z : ROW_Z), q };
    };
    function fly(i, pose, ms, lift, delay) {
      const d = dice[i], p = d.position.clone(), q = d.quaternion.clone();
      return tween(ms, (k) => { const e = ease(k); d.position.lerpVectors(p, pose.p, e); d.position.y += Math.sin(Math.PI * e) * lift; d.quaternion.slerpQuaternions(q, pose.q, e); }, delay);
    }
    const lightSlot = (i, on) => { slots[i].material.emissiveIntensity = on ? 0.9 : 0; wake(); };

    const api = {
      setSpeed(v) { speed = v; },
      setTheme(f, s) {
        feltMat.color.set(FELTS[f] || FELTS.green); railMat.color.copy(feltMat.color).multiplyScalar(0.55);
        const skin = SKINS[s] || SKINS.ivory;
        mats.forEach((m, i) => { if (m.map) m.map.dispose(); m.map = new T.CanvasTexture(faceColor(SIDE_VALUES[i], skin)); m.map.colorSpace = T.SRGBColorSpace; m.map.anisotropy = aniso; m.needsUpdate = true; });
        wake();
      },
      /* 움직임을 모두 멈추고 지금 상태를 바로 놓기. values 가 null 이면 주사위는 컵 안 */
      place(values, kept) {
        const old = tweens; tweens = []; shaking = null; gen++; old.forEach((t) => t.res());
        fillCup(values ? 0 : 5); cup.quaternion.identity(); cup.position.copy(values ? CUP_SIDE : CUP_WAIT);
        dice.forEach((d, i) => {
          d.visible = !!values; lightSlot(i, !!values && kept[i]);
          if (values) { const r = restPose(i, values[i], kept[i]); d.position.copy(r.p); d.quaternion.copy(r.q); }
        });
        wake();
      },
      /* 고르지 않은 주사위를 컵에 담고 흔들기 시작 */
      async gather(idx) {
        const my = gen;
        const go = moveCup(CUP_SHAKE, 0, 260);
        const inside = idx.filter((i) => dice[i].visible);
        await Promise.all([go, ...inside.map((i, n) => fly(i, { p: CUP_SHAKE.clone(), q: dice[i].quaternion.clone() }, 300, 2.6, n * 30).then(() => { if (my === gen) dice[i].visible = false; }))]);
        if (my !== gen) return;
        fillCup(idx.length); shaking = performance.now();
      },
      async pour(values, idx) {
        const my = gen;
        const sim = simulate(idx.length);
        shaking = null;
        const tip = moveCup(V(2.9, 4.3, -0.4), 2.0, 170);
        if (!sim) { // 물리가 끝내 안정되지 않으면(드묾) 바로 줄 세우기
          await tip; if (my !== gen) return; idx.forEach((i) => { const r = restPose(i, values[i], false); dice[i].position.copy(r.p); dice[i].quaternion.copy(r.q); dice[i].visible = true; });
          if (my === gen) await moveCup(CUP_SIDE, 0, 420); return;
        }
        await tween(110, () => {}); if (my !== gen) return; fillCup(0);
        const turn = idx.map((i, n) => new T.Quaternion().setFromUnitVectors(V(...FACE[values[i]]), sim.tops[n].axis));
        idx.forEach((i) => { dice[i].visible = true; });
        let h = 0; const a = new T.Quaternion(), b = new T.Quaternion();
        tip.then(() => { if (my === gen) moveCup(CUP_SIDE, 0, 520); });
        await tween(sim.dur * 1000, (k) => {
          const f = k * (sim.frames.length - 1), j = Math.min(sim.frames.length - 2, f | 0), u = f - j;
          idx.forEach((i, n) => {
            const p = sim.frames[j][n], q = sim.frames[j + 1][n];
            dice[i].position.set(p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, p[2] + (q[2] - p[2]) * u);
            a.set(p[3], p[4], p[5], p[6]); b.set(q[3], q[4], q[5], q[6]);
            dice[i].quaternion.slerpQuaternions(a, b, u).multiply(turn[n]);
          });
          while (h < sim.hits.length && sim.hits[h].t <= k * sim.dur) onSound(sim.hits[h++]);
        });
        if (my !== gen) return;
        await tween(170, () => {});
        if (my !== gen) return;
        await Promise.all(idx.map((i) => fly(i, restPose(i, values[i], false, dice[i].quaternion), 330, 0.7, 0)));
      },
      keep(i, value, on) { lightSlot(i, on); return fly(i, restPose(i, value, on, dice[i].quaternion), 230, 1.1, 0); },
      /* 차례가 끝나면 주사위를 컵으로 */
      async collect() {
        const my = gen;
        dice.forEach((_, i) => lightSlot(i, false));
        const go = moveCup(CUP_WAIT, 0, 380);
        await Promise.all([go, ...dice.map((d, i) => d.visible && fly(i, { p: CUP_WAIT.clone(), q: d.quaternion.clone() }, 340, 3.4, 60 + i * 35).then(() => { if (my === gen) d.visible = false; }))]); if (my === gen) fillCup(5);
      },
      /* 빈 화면 자리(rect)에 굴림판이 꼭 맞게 카메라를 놓는다 */
      fit(W, HH, rect) {
        const small = Math.min(W, HH) < 600;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 2 : 1.75)); renderer.setSize(W, HH, false);
        cam.clearViewOffset(); cam.aspect = rect.w / rect.h;
        const dir = V(0, 0.92, 0.33).normalize(), target = V(0, 0, 0.75);
        const pts = [[-6.2, 0.9, -4.7], [6.2, 0.9, -4.7], [-6.2, 0.9, 6.4], [6.2, 0.9, 6.4]].map((p) => V(...p));
        let lo = 10, hi = 110;
        for (let n = 0; n < 24; n++) {
          const d = (lo + hi) / 2; cam.position.copy(target).addScaledVector(dir, d); cam.lookAt(target); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
          pts.every((p) => { const q = p.clone().project(cam); return Math.abs(q.x) < 0.98 && Math.abs(q.y) < 0.98; }) ? (hi = d) : (lo = d);
        }
        cam.position.copy(target).addScaledVector(dir, hi);
        cam.setViewOffset(rect.w, rect.h, -rect.x, -rect.y, W, HH); cam.updateMatrixWorld();
        this.W = W; this.H = HH; wake();
      },
      /* 누름 단추를 얹을 화면 위치 */
      spot(i, kept, value) {
        const c = i < 0 ? V(0, 1.5, -0.3) : V(slotX(i), (kept ? RAIL_Y : 0) + H, kept ? RAIL_Z : ROW_Z);
        const r = (i < 0 ? 1.9 : 0.8), p = c.clone().project(cam), e = c.clone().add(V(r, 0, 0)).project(cam);
        return { x: (p.x + 1) / 2 * this.W, y: (1 - p.y) / 2 * this.H, r: Math.abs(e.x - p.x) / 2 * this.W };
      },
      info: () => renderer.info.render
    };

    function loop() {
      requestAnimationFrame(loop);
      const now = performance.now();
      if (tweens.length) {
        const live = tweens; tweens = [];
        const keep = [];
        for (const t of live) { if (now < t.t0) { keep.push(t); continue; } const k = Math.min(1, (now - t.t0) / t.ms); t.fn(k); if (k < 1) keep.push(t); else t.res(); }
        tweens = keep.concat(tweens); dirty = true;
      }
      if (shaking !== null) {
        const t = (now - shaking) / 1000;
        cup.position.set(CUP_SHAKE.x + Math.sin(t * 27) * 0.34, CUP_SHAKE.y + Math.sin(t * 34) * 0.42, CUP_SHAKE.z + Math.cos(t * 23) * 0.22);
        cup.rotation.set(Math.sin(t * 25) * 0.1, 0, Math.sin(t * 29) * 0.17); dirty = true;
      }
      if (dirty) { dirty = false; renderer.render(scene, cam); }
    }
    requestAnimationFrame(loop);
    return api;
  }
  window.Table3D = { create, simulate };
})();
