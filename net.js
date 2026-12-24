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
  /* 신호값 = 초 단위 시각 × 1000 + 몇 번째 판 × 10 + 한마디 번호. 규칙을 바꾸지 않고 숫자 칸 하나로 함께 보낸다 */
  const signal = (game, emote) => Math.floor(Date.now() / 1000) * 1000 + (game % 100) * 10 + (emote || 0);
  /* 신호가 살아 있는 대기방 (서버 시각끼리 비교). code 가 -1 이면 공개방, 아니면 그 번호의 친구 방 */
  async function waiting(code, mine) {
    const q = { from: [{ collectionId: "mm" }], limit: 20 };
    if (code < 0) q.orderBy = [{ field: { fieldPath: "hb0" }, direction: "DESCENDING" }];
    else q.where = { fieldFilter: { field: { fieldPath: "left" }, op: "EQUAL", value: { integerValue: String(code) } } };
    const life = code < 0 ? 12000 : 600000; // 친구에게 번호를 보내느라 화면을 떠나도 10분은 기다림
    const rows = await call("POST", COL + ":runQuery", { structuredQuery: q });
    return rows.filter((x) => x.document && Date.parse(x.readTime) - Date.parse(x.document.updateTime) < life).map((x) => dec(x.document))
      .filter((d) => d.st === "wait" && d.left === code && (!mine || (d.name !== mine.name && d.made < mine.made)));
  }
  async function claim(rooms, nick) {
    for (const r of rooms) {
      try { await patch(r.name, { st: "play", n1: nick, left: -1, hb1: signal(0) }, r.up); return session(r.name, 1, [r.n0, nick]); }
      catch (e) { if (!e.status) throw e; } // 다른 사람이 먼저 들어감
    }
    return null;
  }
  const make = async (nick, code) => dec(await call("POST", COL + "/mm", enc({ st: "wait", n0: nick, n1: "", g: "", v: 0, hb0: signal(0), hb1: 0, left: code })));
  /* 방을 열고 기다림. stop() 이 참이 되면 그만두고 null */
  async function wait(mine, nick, stop, merge) {
    const close = async () => { const d = await get(mine.name); if (d.st !== "wait") return d; await patch(mine.name, { st: "end", left: -1 }, d.up); return null; };
    let fails = 0;
    const began = Date.now();
    for (let i = 1; ; i++) {
      await sleep(1500);
      const late = Date.now() - began > 600000; // 10분 넘게 상대가 없으면 방을 닫음
      if (stop() || late) { try { const d = await close(); if (d && d.st === "play") { const s = session(mine.name, 0, [nick, d.n1]); if (!stop()) return s; s.leave(); } } catch (e) { /* 신호가 끊긴 방은 무시됨 */ } if (!stop()) throw Object.assign(new Error("timeout"), { timeout: true }); return null; }
      try {
        const d = await get(mine.name);
        if (d.st === "play") return session(mine.name, 0, [nick, d.n1]);
        if (i % 2 === 0) await patch(mine.name, { hb0: signal(0) });
        if (merge && i % 3 === 0) { // 동시에 방을 만든 경우: 먼저 만든 방으로 합친다
          const older = await waiting(-1, mine);
          if (older.length) {
            const j = await close();
            if (j) return session(mine.name, 0, [nick, j.n1]);
            return (await claim(older, nick)) || find(nick, stop);
          }
        }
        fails = 0;
      } catch (e) { if (++fails > 8) throw e; } // 잠깐 끊긴 것은 넘어감
    }
  }
  async function find(nick, stop) {
    const s = await claim(await waiting(-1), nick);
    if (s) { if (stop()) { s.leave(); return null; } return s; }
    return wait(await make(nick, -1), nick, stop, true);
  }
  /* 친구 방: onCode(번호) 로 번호를 알려 주고 기다림 */
  async function host(nick, stop, onCode) {
    let code; do code = 1000 + Math.floor(Math.random() * 9000); while ((await waiting(code)).length);
    const mine = await make(nick, code); onCode(code);
    return wait(mine, nick, stop, false);
  }
  const join = async (nick, code) => claim(await waiting(code), nick);

  function session(name, me, names, from) {
    let dead = false, v = from ? from.v : 0, game = from ? from.game : 0, want = null, flushing = null, beat = 0, hello = 0, word = 0;
    const hb = "hb" + me, other = "hb" + (1 - me);
    const ping = () => { beat = Date.now(); return patch(name, { [hb]: signal(game, beat - hello < 6000 ? word : 0) }).catch(() => {}); }; // 한마디는 놓치지 않게 6초 동안 실어 보냄
    async function flush() { // 늘 가장 새로운 상태만 보냄. 될 때까지 다시 시도
      while (want) {
        const w = want;
        try { await patch(name, w); if (want === w) want = null; }
        catch (e) { if (e.status === 403 || e.status === 404) want = null; else await sleep(1000); }
      }
      flushing = null;
    }
    const send = (state) => { want = { g: JSON.stringify(state), v }; if (!flushing) flushing = flush(); };
    const end = (left) => { if (dead) return; dead = true; Promise.race([flushing, sleep(4000)]).then(() => patch(name, { st: "end", left })).catch(() => {}); };
    return {
      me, names,
      info: () => ({ name, me, names, v, game }),
      push(state) { v++; send(state); },
      again: (state) => send(state),
      emote: (n) => { hello = Date.now(); word = n; ping(); },
      raise(n) { game = n; ping(); },
      leave: () => end(me),
      expel: () => end(1 - me),
      close() { dead = true; },
      /* h: state(상태) · emote(번호) · game(상대 판 번호) · link(남은 초, 0 이면 정상) · gone("left" | "lost" | "me" | "offline") */
      async watch(h) {
        let seen, heard = 0, heardAt = 0, news = 0, at = Date.now(), ok = at, last = at, chain = Promise.resolve();
        const gone = (how) => { dead = true; chain = chain.then(() => h.gone(how)); };
        while (!dead) {
          await sleep(1000); if (dead) return;
          if (Date.now() - last > 8000) at = ok = Date.now(); // 내 화면이 꺼져 있던 시간은 세지 않음
          last = Date.now();
          try {
            if (last - beat > 4000) ping();
            const d = await get(name); if (dead) return; ok = Date.now();
            if (d[other] !== seen) { seen = d[other]; news++; at = ok; const c = seen % 1000; if (seen) { const e = c % 10; if (news > 1 && e && (e !== heard || ok - heardAt > 7000)) { heard = e; heardAt = ok; h.emote(e); } h.game(c / 10 | 0); } }
            if (d.v > v && d.g) { let st = null; try { st = JSON.parse(d.g); } catch (e) { /* 깨진 자료는 버림 */ } v = d.v; if (st) chain = chain.then(() => h.state(st)).catch(() => {}); }
            if (d.st === "end") return gone(d.left === me ? "me" : "left");
            const quiet = ok - at, limit = news > 1 ? 90000 : 180000;
            if (quiet > limit) { patch(name, { st: "end", left: 1 - me }).catch(() => {}); return gone("lost"); }
            h.link(quiet > 12000 ? Math.ceil((limit - quiet) / 1000) : 0);
          } catch (e) { if (Date.now() - ok > 30000) return gone("offline"); }
        }
      }
    };
  }
  /* 새로고침 뒤 이어하기 */
  const resume = async (i) => { const d = await get(i.name); return { d, s: session(i.name, i.me, i.names, { v: Math.max(i.v, d.v), game: i.game }) }; };
  return { find, host, join, resume };
})();
