/* 빠른 대전 (웹판 전용). Firestore REST 로 상대를 찾고 1초 남짓마다 상태를 주고받는다 */
window.YachuNet = (function () {
  "use strict";
  const HOST = "https://firestore.googleapis.com/v1/";
  const COL = "projects/yacht-da0f1/databases/(default)/documents";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const enc = (o) => ({ fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "number" ? { integerValue: String(v) } : { stringValue: v }])) });
  const dec = (d) => ({ name: d.name, up: d.updateTime, made: d.createTime, ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, "integerValue" in v ? Number(v.integerValue) : v.stringValue])) });
  async function call(method, path, body) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 6000);
    try {
      const r = await fetch(HOST + path, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined, signal: c.signal, cache: "no-store" });
      if (!r.ok) throw Object.assign(new Error("HTTP " + r.status), { status: r.status });
      return await r.json();
    } finally { clearTimeout(t); }
  }
  const patch = (name, o, ifUp) => call("PATCH", name + "?" + Object.keys(o).map((k) => "updateMask.fieldPaths=" + k).join("&") + (ifUp ? "&currentDocument.updateTime=" + encodeURIComponent(ifUp) : ""), enc(o)).then(dec);
  const get = (name) => call("GET", name).then(dec);
  /* 최근 12초 안에 신호가 있던 대기방 (서버 시각끼리 비교) */
  async function waiting(mine) {
    const rows = await call("POST", COL + ":runQuery", { structuredQuery: { from: [{ collectionId: "mm" }], orderBy: [{ field: { fieldPath: "hb0" }, direction: "DESCENDING" }], limit: 20 } });
    return rows.filter((x) => x.document && Date.parse(x.readTime) - Date.parse(x.document.updateTime) < 12000).map((x) => dec(x.document))
      .filter((d) => d.st === "wait" && (!mine || (d.name !== mine.name && d.made < mine.made)));
  }
  async function claim(rooms, nick) {
    for (const r of rooms) {
      try { await patch(r.name, { st: "play", n1: nick }, r.up); return session(r.name, 1, [r.n0, nick]); }
      catch (e) { if (!e.status) throw e; } // 다른 사람이 먼저 들어감
    }
    return null;
  }
  /* stop() 이 참이 되면 그만두고 null */
  async function find(nick, stop) {
    let s = await claim(await waiting(), nick);
    if (s) { if (stop()) { s.leave(); return null; } return s; }
    const mine = dec(await call("POST", COL + "/mm", enc({ st: "wait", n0: nick, n1: "", g: "", v: 0, hb0: Date.now(), hb1: 0, left: -1 })));
    const close = async () => { const d = await get(mine.name); if (d.st !== "wait") return d; await patch(mine.name, { st: "end" }, d.up); return null; };
    for (let i = 1; ; i++) {
      await sleep(1500);
      if (stop()) { try { const d = await close(); if (d) session(mine.name, 0, [nick, d.n1]).leave(); } catch (e) { /* 대기방은 신호가 끊기면 무시됨 */ } return null; }
      const d = await get(mine.name);
      if (d.st === "play") return session(mine.name, 0, [nick, d.n1]);
      if (i % 2 === 0) await patch(mine.name, { hb0: Date.now() });
      if (i % 3 === 0) { // 동시에 방을 만든 경우: 먼저 만든 방으로 합친다
        const older = await waiting(mine);
        if (older.length) {
          let j = null; try { j = await close(); } catch (e) { continue; }
          if (j) return session(mine.name, 0, [nick, j.n1]);
          return (await claim(older, nick)) || find(nick, stop);
        }
      }
    }
  }
  function session(name, me, names) {
    let dead = false, v = 0, chain = Promise.resolve();
    const hb = "hb" + me, other = "hb" + (1 - me);
    return {
      me, names,
      push(state) { // 순서대로 보내고, 실패하면 다시 시도
        const body = { g: JSON.stringify(state), v: ++v };
        if (state.over) body.st = "play"; // 종료 표시는 나갈 때만
        chain = chain.then(async () => { for (let i = 0; i < 5; i++) { try { await patch(name, body); return; } catch (e) { await sleep(800 * (i + 1)); } } });
      },
      /* onState(상태), onGone() : 상대가 나갔거나 연결이 끊김 */
      async watch(onState, onGone) {
        let seen, at = Date.now(), ok = Date.now(), beat = 0;
        while (!dead) {
          await sleep(1100); if (dead) return;
          try {
            if (Date.now() - beat > 5000) { beat = Date.now(); await patch(name, { [hb]: beat }); }
            const d = await get(name); ok = Date.now();
            if (d[other] !== seen) { seen = d[other]; at = ok; }
            if (d.v > v && d.g) { let st = null; try { st = JSON.parse(d.g); } catch (e) { /* 깨진 자료는 버림 */ } if (st) { v = d.v; await onState(st); } }
            if (dead) return;
            if (d.left === 1 - me) return onGone(true);
            if (Date.now() - at > 45000) return onGone(true);
          } catch (e) { if (Date.now() - ok > 30000) return onGone(false); }
        }
      },
      leave() { if (dead) return; dead = true; chain.then(() => patch(name, { st: "end", left: me })).catch(() => {}); },
      close() { dead = true; }
    };
  }
  return { find };
})();
