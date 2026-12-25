/* 야추 다이스 — 게임 진행과 화면 */
(function () {
  "use strict";
  const R = window.Rules, Snd = window.Sound, $ = (id) => document.getElementById(id);
  const LEVEL = { easy: ["쉬움", "가끔 엉뚱한 선택을 해요"], normal: ["보통", "제법 잘 고르지만 실수도 해요"], hard: ["어려움", "확률을 정확히 계산해요"] };
  const SAVE = "yachu.save", STAT = "yachu.stat", OPT = "yachu.opt", NET = "yachu.net", OLD_BEST = "yacht_dice_solo_best_v1";
  const store = {
    get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v === null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 저장이 막힌 환경에서도 게임은 진행 */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* 무시 */ } }
  };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const opt = Object.assign({ music: 0.5, sfx: 0.8, track: "cafe", speed: "normal", felt: "green", skin: "ivory", names: ["", ""] }, store.get(OPT, {}));
  const stat = Object.assign({ solo: [], games: 0, sum: 0, yachts: 0, ai: {} }, store.get(STAT, {}));
  if (!Array.isArray(stat.solo)) stat.solo = []; // 저장 자료가 깨졌어도 게임은 열리게
  if (!stat.ai || typeof stat.ai !== "object") stat.ai = {};
  if (!Array.isArray(opt.names)) opt.names = ["", ""];
  if (!stat.moved) { // 초안 버전의 최고 점수 이어받기
    const old = Number(store.get(OLD_BEST, 0)); if (old > 0) stat.solo.push({ s: old, d: "" });
    stat.moved = true; store.set(STAT, stat);
  }

  let g = null, busy = false, epoch = 0, undo = null, ask = -1, tip = null, fresh = null, table = null, net = null, clock = 0, stall = 0, link = 0, peer = 0, wish = -1, result = null, overAt = 0, lock = null;
  const CANCEL = { cancel: true };
  const now = () => { const e = epoch; return () => { if (e !== epoch) throw CANCEL; }; };
  const fast = () => (opt.speed === "fast" ? 0.55 : 1);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms * fast()));
  const run = (fn) => fn().catch((e) => { if (e !== CANCEL) { console.error(e); busy = false; if (g) { place(); draw(); } } });
  const d6 = () => { const a = new Uint8Array(1); do crypto.getRandomValues(a); while (a[0] >= 252); return a[0] % 6 + 1; };

  const SPOT = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  const dieSvg = (v) => `<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="1" y="1" width="30" height="30" rx="7" fill="#fffaf0" stroke="#a78e6d" stroke-width="1.6"/>${SPOT[v].map((p) => `<circle cx="${8 + (p % 3) * 8}" cy="${8 + (p / 3 | 0) * 8}" r="${v === 1 ? 4.6 : 2.9}" fill="${v === 1 ? "#c2352a" : "#2a1b12"}"/>`).join("")}</svg>`;
  const mark = (t) => `<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="1" y="1" width="30" height="30" rx="7" fill="#1c6a4d"/>${t}</svg>`;
  const dots = (a) => a.map(([x, y, c]) => `<rect x="${x}" y="${y}" width="6" height="6" rx="1.6" fill="${c || "#fff6e0"}"/>`).join("");
  const ICON = {
    choice: mark('<path d="M9 16.500l4.5 4.500L23 11" fill="none" stroke="#fff6e0" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>'),
    fourKind: mark(dots([[8.5, 8.5], [17.5, 8.5], [8.5, 17.5], [17.5, 17.5]])),
    fullHouse: mark(dots([[4.5, 8.5], [13, 8.5], [21.5, 8.5], [8.5, 17.5, "#f0c069"], [17.5, 17.5, "#f0c069"]])),
    smallStraight: mark(dots([[3.5, 20], [10, 15.5], [16.5, 11], [23, 6.5]])),
    largeStraight: mark(dots([[2.5, 22], [7.7, 17.8], [13, 13.5], [18.3, 9.2], [23.5, 5]])),
    yacht: mark('<path d="M16 5.500l3.2 6.7 7.3 1-5.3 5.1 1.3 7.300L16 22.100l-6.5 3.5 1.3-7.3-5.3-5.1 7.3-1z" fill="#f0c069"/>')
  };

  /* ---------- 게임 상태 ---------- */
  const P = () => g.players[g.cur];
  const myTurn = () => g && !g.over && !P().ai && !P().remote;
  const canRoll = () => myTurn() && !busy && g.rolls > 0;
  const save = () => { if (!g || g.mode === "net") return; if (!g.over) store.set(SAVE, g); else store.del(SAVE); };
  const place = () => table && table.place(g && g.rolled ? g.dice : null, g ? g.kept : []);
  const reset = () => { epoch++; result = null; overAt = 0; busy = false; held = false; ask = -1; tip = null; fresh = null; Snd.shake(false); $("rollBtn").classList.remove("held"); };

  function start(mode, level, names) {
    const mk = (name, ai) => ({ name, ai: !!ai, s: Array(12).fill(null) });
    const players = mode === "solo" ? [mk("나")] : mode === "ai" ? [mk("나"), mk("컴퓨터", true)] : [mk(names[0] || "1번 선수"), mk(names[1] || "2번 선수")];
    open({ v: 1, mode, level, players, cur: 0, round: 1, rolls: 3, dice: [1, 1, 1, 1, 1], kept: [false, false, false, false, false], rolled: false, over: false });
    say("컵을 누르거나 굴리기를 눌러 시작하세요");
  }
  function open(state) {
    if (state.mode !== "net") quit(); reset(); undo = null; g = state; if (document.activeElement) document.activeElement.blur(); document.body.classList.remove("titling"); save(); draw(); layout(); place();
    if (P().ai) run(aiTurn);
    else if (g.rolled) guide();
  }
  function quit() { wish = -1; link = 0; if (net) { store.del(NET); net.leave(); net = null; } }
  function home() { save(); quit(); reset(); g = null; undo = null; if (table) table.place([6, 5, 4, 1, 3], [false, true, false, true, false]); document.body.classList.add("titling"); menu(); layout(); }

  /* 굴리기: 누르고 있으면 계속 흔들고, 떼면 쏟는다 */
  let held = false, release = null;
  function press() {
    Snd.unlock();
    if (!canRoll() || held) return;
    if (g.rolled && g.kept.every(Boolean)) { say("모두 남겨 뒀어요. 기록하거나 주사위를 빼 주세요"); return; }
    held = true; $("rollBtn").classList.add("held");
    run(() => roll(new Promise((r) => { release = r; })));
  }
  function letGo() { if (!held) return; held = false; $("rollBtn").classList.remove("held"); if (release) release(); }

  async function roll(until) {
    const chk = now(), idx = [0, 1, 2, 3, 4].filter((i) => !g.kept[i]);
    busy = true; undo = null; ask = -1; tip = null;
    draw(); say(P().ai ? "컴퓨터가 굴리고 있어요" : "손을 떼면 쏟아집니다");
    Snd.grab();
    const gathered = table ? table.gather(idx) : wait(150);
    await gathered; chk(); Snd.shake(true);
    await Promise.all([until, wait(420)]); chk(); Snd.shake(false);
    idx.forEach((i) => { g.dice[i] = d6(); });       // 결과는 여기서 확정
    g.rolls--; g.rolled = true; save(); publish(P());               // 닫았다 열어도 다시 굴릴 수 없음
    if (!P().ai) say("");
    if (table) await table.pour(g.dice, idx); else await wait(300);
    chk(); busy = false;
    const c = combo(); if (c >= 0) { callout(R.CATS[c].name + "!", c === 11); c === 11 ? Snd.yacht() : Snd.combo(); if (c === 11) confetti(150); }
    draw(); if (!P().ai) guide();
  }
  function combo() { for (const c of [11, 10, 7, 8, 9]) if (P().s[c] === null && R.score(c, g.dice) > 0) return c; return -1; }
  function guide() { say(g.rolls ? "주사위를 남기거나, 점수 칸을 눌러 기록하세요" : "점수판에서 기록할 칸을 눌러 주세요"); }

  function toggle(i) {
    Snd.unlock();
    if (!myTurn() || busy || !g.rolled || !g.rolls) return;
    g.kept[i] = !g.kept[i]; ask = -1; tip = null; Snd.keep(g.kept[i]); if (table) table.keep(i, g.dice[i], g.kept[i]); save(); publish(P()); draw(); guide();
  }

  function record(c) {
    Snd.unlock();
    if (!myTurn() || busy || !g.rolled || P().s[c] !== null) return;
    if (ask !== c) { ask = c; tip = null; Snd.ui(); draw(); return; } // 처음 누르면 고르기만, "기록하고 다음"이나 같은 칸을 다시 누르면 기록
    undo = g.mode === "net" ? null : JSON.stringify(g);
    run(() => commit(c));
  }
  async function commit(c) {
    const chk = now(), p = P(), v = R.score(c, g.dice), had = R.bonus(p.s);
    p.s[c] = v; if (c === 11 && v) p.y = 1;
    ask = -1; tip = null; fresh = [g.cur, c]; busy = true;
    if (!had && R.bonus(p.s)) { Snd.bonus(); callout("보너스 +35", false); confetti(60); } else Snd.record(v);
    say(`${p.ai ? "컴퓨터가 " : ""}${R.CATS[c].name}에 ${v}점을 기록했어요`);
    g.cur = (g.cur + 1) % g.players.length; if (!g.cur) g.round++;
    g.rolls = 3; g.rolled = false; g.kept = [false, false, false, false, false]; clock = Date.now(); stall = 0;
    if (g.round > 12) { g.over = true; g.round = 12; undo = null; }
    save(); publish(p); draw();
    if (table) await table.collect(); else await wait(200);
    chk(); busy = false; fresh = null; draw();
    if (g.over) { await wait(500); chk(); return finish(); }
    if (P().ai) { await wait(700); chk(); return aiTurn(); }
    if (g.mode === "net") return say("상대 차례예요");
    if (g.players.length > 1) say(`${P().name === "나" ? "내" : P().name} 차례예요. 굴려 주세요`);
  }
  function takeBack() {
    if (!undo) return; const s = JSON.parse(undo); undo = null; Snd.ui();
    reset(); g = s; save(); place(); draw(); say("방금 기록을 되돌렸어요");
  }

  async function aiTurn() {
    const chk = now();
    for (;;) {
      if (!g.rolled) { await wait(350); chk(); await roll(wait(250)); chk(); }
      await wait(650); chk();
      const a = R.decide(g.level, P().s, g.dice, g.rolls);
      if (a.cat !== undefined) {
        g.kept = g.kept.map(() => false); tip = { cat: a.cat }; draw(); say("컴퓨터가 " + R.CATS[a.cat].name + "을 골랐어요".replace("을", josa(R.CATS[a.cat].name)));
        await wait(750); chk(); return commit(a.cat);
      }
      const m = R.keepMask(g.dice, a.keep), moves = [];
      m.forEach((on, i) => { if (on !== g.kept[i]) { g.kept[i] = on; if (table) moves.push(table.keep(i, g.dice[i], on)); } });
      if (moves.length) { Snd.keep(true); draw(); await Promise.all(moves); chk(); await wait(350); chk(); }
      await roll(wait(200)); chk();
    }
  }
  const josa = (w) => ((w.charCodeAt(w.length - 1) - 0xac00) % 28 ? "을" : "를");

  function hint() {
    Snd.unlock();
    if (!myTurn() || g.mode === "net" || busy || !g.rolled) return;
    g.hinted = true; save();
    const t = R.think(P().s, g.dice, g.rolls), c = t.cats[0].c; Snd.ui(); ask = -1;
    if (t.keep && t.keep.length < 5) {
      tip = { keep: R.keepMask(g.dice, t.keep) };
      say(t.keep.length ? `${t.keep.slice().sort().join(" · ")}만 남기고 다시 굴리는 게 좋아요` : "전부 다시 굴리는 게 좋아요");
    } else { tip = { cat: c }; say(`${R.CATS[c].name} 칸에 ${R.score(c, g.dice)}점을 기록하는 게 좋아요`); }
    draw();
  }

  function finish() {
    const tot = g.players.map((p) => R.total(p.s)); let head, body, rank = -1;
    if (g.mode === "net") return netResult(tot);
    if (g.mode === "solo") {
      const e = { s: tot[0], d: new Date().toLocaleDateString("ko-KR") };
      stat.games++; stat.sum += tot[0]; if (g.players[0].y) stat.yachts++;
      stat.solo.push(e); stat.solo.sort((a, b) => b.s - a.s); stat.solo.length = Math.min(10, stat.solo.length); rank = stat.solo.indexOf(e);
      head = rank === 0 ? "최고 기록이에요!" : rank > 0 ? `역대 ${rank + 1}위 기록` : "수고하셨어요";
      const u = R.upper(g.players[0].s), b = R.bonus(g.players[0].s);
      body = `<div class="big">${tot[0]}</div><p>숫자 칸 ${u} · 보너스 ${b} · 조합 칸 ${tot[0] - u - b}</p>`;
      rank === 0 ? (Snd.win(), confetti(200)) : Snd.win();
    } else {
      const w = tot[0] === tot[1] ? -1 : tot[0] > tot[1] ? 0 : 1;
      head = w < 0 ? "비겼어요" : g.mode === "ai" ? (w ? "컴퓨터가 이겼어요" : "이겼어요!") : `${esc(g.players[w].name)} 승리!`;
      body = `<div class="vs">${g.players.map((p, i) => `<div class="${i === w ? "w" : ""}">${esc(p.name)}<strong>${tot[i]}</strong></div>`).join("")}</div>`;
      if (w >= 0) body += `<p>${Math.abs(tot[0] - tot[1])}점 차이</p>`;
      if (g.mode === "ai") { const a = stat.ai[g.level] = stat.ai[g.level] || [0, 0, 0]; a[w < 0 ? 1 : w === 0 ? 0 : 2]++; }
      if (g.mode === "ai" && w === 1) Snd.lose(); else { Snd.win(); if (w >= 0) confetti(200); }
    }
    store.set(STAT, stat); say("게임이 끝났어요");
    const { mode, level, players } = g, online = window.YachuRank && mode === "solo" && !g.hinted, hinted = window.YachuRank && mode === "solo" && g.hinted, sent = { done: {}, ok: false };
    result = () => {
      const d = dialog(`<div class="res"><h2>${head}</h2>${body}${hinted ? "<p>힌트를 쓴 판은 온라인 순위에 올리지 않아요.</p>" : ""}</div>${online ? `<div class="send"><input type="text" id="nick" maxlength="12" placeholder="닉네임 (1~12자)" aria-label="순위에 올릴 닉네임" value="${esc(opt.nick || "")}"><button type="button" class="ok" id="sendBtn">순위에 올리기</button><div id="board"></div></div>` : ""}<button class="ok" data-a="again">한 판 더</button><button class="ok alt" data-a="sheet">점수판 보기</button><button class="ok alt" data-a="home">처음 화면</button>`,
        { again: () => start(mode, level, players.map((p) => p.name)), sheet: () => {}, home });
      if (online) sender(d, tot[0], sent);
    };
    draw(); result();
  }
  function sender(d, score, sent) {
    const nick = d.querySelector("#nick"), btn = d.querySelector("#sendBtn"), box = d.querySelector("#board");
    const shown = () => { btn.disabled = true; btn.textContent = "올렸어요"; nick.disabled = true; };
    ranking(box); if (sent.ok) shown();
    const wait = () => { btn.disabled = true; btn.textContent = "올리는 중"; sent.busy.then(() => { shown(); ranking(box); }, () => { btn.disabled = false; btn.textContent = "올리지 못했어요. 다시 시도"; }); };
    const go = () => {
      if (sent.busy || sent.ok) return;
      const n = nick.value.trim().slice(0, 12);
      if (!n) { nick.focus(); return; }
      opt.nick = n; store.set(OPT, opt);
      sent.busy = window.YachuRank.send(n, score, sent.done).then(() => { sent.ok = true; sent.busy = null; }, (e) => { console.warn(e); sent.busy = null; throw e; });
      wait();
    };
    if (sent.busy) wait();
    btn.onclick = go; nick.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); go(); } };
  }
  function ranking(box, which = "all") {
    const tab = (k, t) => `<button type="button" data-w="${k}" aria-pressed="${which === k}">${t}</button>`;
    box.innerHTML = `<span class="seg">${tab("all", "전체 순위")}${tab("week", "이번 주")}</span><div class="list"><p class="empty">불러오는 중</p></div>`;
    box.querySelectorAll("[data-w]").forEach((b) => { b.onclick = () => ranking(box, b.dataset.w); });
    const list = box.querySelector(".list");
    window.YachuRank.top(which).then((rows) => {
      list.innerHTML = rows.length ? `<table><tr><th>순위</th><th>닉네임</th><th>점수</th></tr>${rows.map((e, i) => `<tr><td>${i + 1}위</td><td>${esc(e.n)}</td><td>${e.s}</td></tr>`).join("")}</table>` : '<p class="empty">아직 올라온 기록이 없어요.</p>';
    }).catch((e) => { console.warn(e); list.innerHTML = '<p class="empty">온라인 순위를 불러오지 못했어요. 이 기기 기록은 "기록"에 남아 있어요.</p>'; });
  }

  /* ---------- 빠른 대전 ---------- */
  const TURN = 60, STALL = 110, IDLE = 180000, TALK = ["반가워요!", "좋아요!", "아깝다", "대단해요!", "서둘러 주세요", "고마워요!"];
  const pack = () => ({ k: g.k, s: g.players.map((p) => p.s), cur: g.cur, round: g.round, rolls: g.rolls, dice: g.dice, kept: g.kept, rolled: g.rolled, over: g.over });
  const saveNet = () => { if (net && g && g.mode === "net" && !g.over) store.set(NET, { ...net.info(), g: pack(), clock }); };
  function publish(actor) {
    if (!net || !g || g.mode !== "net" || actor.remote) return;
    net.push(pack()); saveNet();
  }
  const int = (x, a, b) => Number.isInteger(x) && x >= a && x <= b;
  const valid = (t) => t && int(t.k, 0, 9999) && Array.isArray(t.s) && t.s.length === 2 && t.s.every((a) => Array.isArray(a) && a.length === 12 && a.every((v) => v === null || int(v, 0, 50)))
    && int(t.cur, 0, 1) && int(t.round, 1, 12) && int(t.rolls, 0, 3) && Array.isArray(t.dice) && t.dice.length === 5 && t.dice.every((d) => int(d, 1, 6))
    && Array.isArray(t.kept) && t.kept.length === 5 && t.kept.every((k) => typeof k === "boolean") && typeof t.rolled === "boolean" && typeof t.over === "boolean";
  function yourTurn() { say("내 차례예요. 굴려 주세요"); Snd.combo(); if (navigator.vibrate) navigator.vibrate([120, 80, 120]); if (document.hidden) document.title = "● 내 차례 — 야추"; }
  async function follow(t) { // 상대가 보낸 상태를 화면에 옮김
    if (!g || g.mode !== "net" || !valid(t)) return;
    if (t.k === wish && t.k !== g.k) play(t.k); // 상대가 다음 판을 먼저 시작함
    if (t.k !== g.k || g.over || g.cur === g.me) return; // 내 차례의 상태는 내가 기준
    const chk = now(), from = g.cur, turned = t.cur !== from, them = g.players[1 - g.me];
    const c = t.s[1 - g.me].findIndex((v, i) => v !== null && them.s[i] === null);
    them.s = t.s[1 - g.me].slice();
    if (turned) {
      if (c >= 0) { fresh = [from, c]; Snd.record(them.s[c]); say(`상대가 ${R.CATS[c].name}에 ${them.s[c]}점을 기록했어요`); }
      Object.assign(g, { cur: t.cur, round: t.round, rolls: 3, rolled: false, kept: [false, false, false, false, false], over: t.over });
      clock = Date.now(); stall = 0; saveNet();
      busy = true; draw(); if (table) await table.collect(); else await wait(200); chk(); busy = false; fresh = null; draw();
      if (g.over) { await wait(500); chk(); return finish(); }
      clock = Date.now(); saveNet(); return yourTurn();
    }
    const was = { dice: g.dice, kept: g.kept, rolled: g.rolled }, rolled = t.rolled && t.rolls < g.rolls;
    Object.assign(g, { rolls: t.rolls, dice: t.dice.slice(), kept: t.kept.slice(), rolled: t.rolled }); saveNet();
    // 중간 상태를 건너뛰었어도 마지막 모습이 맞게: 굴린 주사위를 먼저 가리고, 남긴 주사위는 받침으로
    const idx = [0, 1, 2, 3, 4].filter((i) => rolled && (!t.kept[i] || !was.rolled || was.dice[i] !== t.dice[i]));
    const shift = (list, dice) => Promise.all(list.map((i) => table && table.keep(i, dice[i], g.kept[i])));
    busy = true; draw();
    if (was.rolled) await shift([0, 1, 2, 3, 4].filter((i) => was.kept[i] !== t.kept[i] && !(idx.includes(i) && t.kept[i])), was.dice); chk();
    if (idx.length) {
      say("상대가 굴리고 있어요"); Snd.grab();
      if (table) { await table.gather(idx); chk(); await table.pour(g.dice, idx); chk(); await shift(idx.filter((i) => g.kept[i]), g.dice); } else await wait(300);
      chk();
    }
    busy = false; draw(); say("상대가 고르고 있어요");
  }
  function tally(k) { // 전적: w 승 · d 무 · l 패
    const n = stat.net = Object.assign({ w: 0, d: 0, l: 0, run: 0, best: 0 }, stat.net);
    n[k]++; n.run = k === "w" ? n.run + 1 : k === "l" ? 0 : n.run; n.best = Math.max(n.best, n.run); store.set(STAT, stat); store.del(NET);
    return `<p>전적 ${n.w}승 ${n.d}무 ${n.l}패${n.run > 1 ? ` · ${n.run}연승 중` : ""}</p>`;
  }
  function netResult(tot) {
    const me = g.me, w = tot[0] === tot[1] ? -1 : tot[0] > tot[1] ? 0 : 1, line = tally(w < 0 ? "d" : w === me ? "w" : "l");
    w === 1 - me ? Snd.lose() : Snd.win(); if (w === me) confetti(200);
    say("게임이 끝났어요"); overAt = Date.now();
    result = () => {
      const d = dialog(`<div class="res"><h2>${w < 0 ? "비겼어요" : w === me ? "이겼어요!" : "졌어요"}</h2><div class="vs">${g.players.map((p, i) => `<div class="${i === w ? "w" : ""}">${esc(p.name)}<strong>${tot[i]}</strong></div>`).join("")}</div>${line}</div><button type="button" class="ok" id="more">같은 상대와 한 판 더</button><button class="ok alt" data-a="again">다른 상대 찾기</button><button class="ok alt" data-a="sheet">점수판 보기</button><button class="ok alt" data-a="home">처음 화면</button>`,
        { again: () => { home(); quick(); }, sheet: () => {}, home });
      d.querySelector("#more").onclick = () => { if (!net) return; Snd.ui(); wish = g.k + 1; overAt = Date.now(); net.raise(wish); rematch(); };
      if (!net) gone(); else rematch();
    };
    draw(); result();
  }
  function gone(t = "상대가 나갔어요") { const b = document.getElementById("more"); if (b) { b.disabled = true; b.textContent = t; } }
  function rematch() { // 두 사람 모두 원하면 다음 판. 선공은 판마다 바뀜
    if (!net || !g || !g.over) return;
    const b = document.getElementById("more"), ready = peer === (g.k + 1) % 100;
    if (wish === g.k + 1 && ready) return play(wish);
    if (ready) say("상대가 한 판 더 원해요. 결과 보기를 눌러 주세요");
    if (b) { b.disabled = wish === g.k + 1; b.textContent = b.disabled ? "상대의 대답을 기다리는 중" : ready ? "상대가 한 판 더 원해요. 시작하기" : "같은 상대와 한 판 더"; }
  }
  function quick(room) {
    const d = dialog(`<h2>빠른 대전</h2><p>한 턴씩 번갈아 겨룹니다. 한 턴은 ${TURN}초예요.</p><input type="text" id="qn" maxlength="12" placeholder="닉네임 (1~12자)" aria-label="대전 닉네임" value="${esc(opt.nick || "")}"><button type="button" class="ok" id="qgo">아무나 만나기</button><h3>친구와 하기</h3><button type="button" class="ok alt" id="qhost">방 만들기</button><div class="join"><input type="text" id="qc" inputmode="numeric" maxlength="4" placeholder="방 번호 4자리" aria-label="방 번호" value="${esc(room || "")}"><button type="button" class="ok" id="qjoin">들어가기</button></div><p id="qe" class="empty" role="status"></p><button class="ok alt" data-a="x">닫기</button>`);
    const q = (id) => d.querySelector(id), note = (t) => { q("#qe").textContent = t; };
    const nick = () => { const n = q("#qn").value.trim().slice(0, 12); if (!n) { note("닉네임을 먼저 적어 주세요"); q("#qn").focus(); return ""; } opt.nick = n; store.set(OPT, opt); return n; };
    const N = window.YachuNet;
    q("#qgo").onclick = () => { const n = nick(); if (n) seek("상대를 찾는 중", "접속한 사람을 기다리고 있어요. 이 창을 열어 두세요.", (stop) => N.find(n, stop)); };
    q("#qhost").onclick = () => { const n = nick(); if (n) seek("친구를 기다리는 중", "방을 만들고 있어요", (stop, set) => N.host(n, stop, (code) => {
      set(`친구가 이 번호로 들어오면 시작합니다.<strong class="code">${code}</strong><button type="button" class="ok" id="qs2">초대 주소 보내기</button>`);
      const b = document.getElementById("qs2"), url = `${location.origin}${location.pathname}?room=${code}`;
      if (b) b.onclick = async () => { try { if (navigator.share) await navigator.share({ title: "야추 다이스", text: `야추 한 판 해요! 방 번호 ${code}`, url }); else { await navigator.clipboard.writeText(url); b.textContent = "주소를 복사했어요"; } } catch (e) { /* 보내기를 취소함 */ } };
    })); };
    const enter = async () => {
      const n = nick(), code = q("#qc").value.trim(); if (!n) return; if (!/^\d{4}$/.test(code)) { note("방 번호 4자리를 적어 주세요"); return q("#qc").focus(); }
      const b = q("#qjoin"); b.disabled = true; note("들어가는 중"); Snd.unlock();
      try { const s = await N.join(n, +code); if (s) { if (!b.isConnected || !d.open) return s.leave(); d.close(); return begin(s); } note("그 번호의 방이 없어요. 번호를 확인해 주세요"); } catch (e) { console.warn(e); note("연결하지 못했어요. 인터넷을 확인해 주세요"); }
      b.disabled = false;
    };
    q("#qjoin").onclick = enter; q("#qc").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); enter(); } };
    q("#qn").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); (room ? q("#qjoin") : q("#qgo")).click(); } };
  }
  function seek(title, text, finder) {
    let stop = false;
    const d = dialog(`<h2>${title}</h2><div id="qs" role="status"><p>${text}</p></div><button class="ok alt" data-a="x">그만두기</button>`), mine = d.firstChild, box = d.querySelector("#qs");
    d.onclose = () => { if (d.firstChild === mine) { stop = true; d.onclose = null; } };
    Snd.unlock();
    finder(() => stop, (html) => { box.innerHTML = html; }).then((s) => {
      if (!s) return; if (stop) return s.leave();
      d.onclose = null; d.close(); begin(s);
    }).catch((e) => { console.warn(e); if (!stop) box.textContent = e.timeout ? "10분 동안 상대가 없어 멈췄어요. 다시 시도해 주세요." : "연결하지 못했어요. 인터넷을 확인하고 다시 시도해 주세요."; });
  }
  function play(k, st, at) { // k 번째 판 (0부터). st 가 있으면 이어하기
    const clean = (n, i) => String(n || "").slice(0, 12) || `${i + 1}번 선수`, s = net;
    wish = -1; stall = 0; clock = at || Date.now(); if ($("dlg").open) $("dlg").close();
    const t = st || { cur: k % 2, round: 1, rolls: 3, dice: [1, 1, 1, 1, 1], kept: [false, false, false, false, false], rolled: false, over: false, s: [Array(12).fill(null), Array(12).fill(null)] };
    open({ v: 1, mode: "net", k, me: s.me, players: s.names.map((n, i) => ({ name: clean(n, i), ai: false, remote: i !== s.me, s: t.s[i] })), cur: t.cur, round: t.round, rolls: t.rolls, dice: t.dice, kept: t.kept, rolled: t.rolled, over: t.over });
    saveNet();
    if (g.over) return finish();
    if (g.cur !== g.me) say(st ? "상대 차례예요" : "상대가 먼저 해요"); else if (!g.rolled) yourTurn();
  }
  function begin(s, k = 0, st, at) {
    if (net) net.leave(); net = s; peer = k % 100; link = 0; Snd.bonus(); play(k, st, at);
    s.watch({
      state: (t) => run(() => follow(t)),
      emote: (n) => { if (TALK[n - 1]) bubble(g.players[1 - s.me].name, TALK[n - 1]); },
      game: (n) => { peer = n; rematch(); },
      link: (left) => { if (left && !g.over) say(`상대 연결이 끊겼어요. ${left}초 기다립니다`); else if (link && !left && !g.over) say(g.cur === g.me ? "상대가 돌아왔어요. 내 차례예요" : "상대가 돌아왔어요"); link = left; },
      gone: (how) => { if (net === s) lost(how); }
    });
  }
  function lost(how) {
    net = null; if (!g) return;
    if (g.over) return gone();
    reset(); g.over = true;
    if (how === "offline") { // 내 인터넷이 끊김: 저장해 둔 대전으로 다시 연결
      g.off = true;
      result = () => dialog('<h2>인터넷이 끊겼어요</h2><p>90초 안에 돌아오면 이어서 할 수 있어요.</p><button class="ok" data-a="re">다시 연결</button><button class="ok alt" data-a="home">그만두기</button>', { re: () => comeBack(store.get(NET, null)), home: () => { tally("l"); home(); } });
      draw(); return result();
    }
    draw(); over(how);
  }
  function over(how) {
    if (g) g.off = false; // 결과가 정해졌으면 "처음"에서 다시 패배로 세지 않음
    const win = how !== "me", line = tally(win ? "w" : "l"); win ? Snd.win() : Snd.lose();
    result = () => dialog(`<div class="res"><h2>${how === "left" ? "상대가 나갔어요" : win ? "상대가 돌아오지 않았어요" : "자리를 비워 대전이 끝났어요"}</h2><p>${win ? "이긴 것" : "진 것"}으로 기록합니다.</p>${line}</div><button class="ok" data-a="again">다른 상대 찾기</button><button class="ok alt" data-a="home">처음 화면</button>`, { again: () => { home(); quick(); }, home });
    result(); if (g) draw();
  }
  function comeBack(i) {
    if (!i || !i.name) return home();
    dialog("<h2>대전으로 돌아가는 중</h2><p>잠시만 기다려 주세요.</p>");
    const at = epoch;
    window.YachuNet.resume(i).then(({ d, s }) => {
      if (at !== epoch) return s.close();
      if (d.st === "end") { $("dlg").close(); return over(d.left === i.me ? "me" : "left"); }
      let t = null; try { t = JSON.parse(d.g); } catch (e) { /* 아직 아무도 두지 않음 */ }
      const mine = !valid(t) || t.k !== i.game || d.v < i.v; // 내 마지막 수가 서버에 닿지 않았으면 내 것이 기준
      if (mine) { t = i.g; if (i.v > d.v) s.again(t); }
      begin(s, i.game, t, t.cur === i.g.cur && t.round === i.g.round ? i.clock : 0);
    }).catch((e) => {
      console.warn(e);
      if (at !== epoch) return;
      if (e.status === 404) { store.del(NET); return home(); }
      dialog('<h2>대전에 다시 연결하지 못했어요</h2><p>인터넷을 확인해 주세요.</p><button class="ok" data-a="re">다시 연결</button><button class="ok alt" data-a="no">그만두기</button>', { re: () => comeBack(i), no: () => { tally("l"); home(); } });
    });
  }
  function talk() {
    dialog(`<h2>한마디</h2><div class="talk">${TALK.map((t, i) => `<button class="ok alt" data-a="${i}">${t}</button>`).join("")}</div>`, Object.fromEntries(TALK.map((t, i) => [i, () => {
      if (!net || Date.now() - (talk.at || 0) < 2000) return; talk.at = Date.now(); net.emote(i + 1); bubble("나", t);
    }])));
  }
  function bubble(who, t) { const b = $("bubble"), v = $("view").getBoundingClientRect(); b.innerHTML = `<small>${esc(who)}</small>${esc(t)}`; b.style.left = v.x + v.width / 2 + "px"; b.style.top = v.y + 10 + "px"; b.className = ""; void b.offsetWidth; b.className = "on"; Snd.ui(); }
  function leaveNet() {
    if (g && g.over && !result) return; // 결과를 정리하는 잠깐 동안은 나가지 않음 (기록이 빠지지 않게)
    if (g && g.off) { tally("l"); return home(); }
    if (!net || !g || g.over) return home();
    dialog('<h2>대전을 그만둘까요?</h2><p>지금 나가면 진 것으로 기록됩니다.</p><button class="ok" data-a="stay">계속하기</button><button class="ok alt" data-a="go">나가기</button>', { stay: () => {}, go: () => { if (net && g && !g.over) tally("l"); home(); } });
  }
  const timeLeft = () => Math.max(0, Math.ceil(TURN - (Date.now() - clock) / 1000));
  function tick() {
    const el = document.getElementById("clock"); if (!net || !g || g.mode !== "net") return;
    if (g.over) { if (overAt && Date.now() - overAt > IDLE) { net.leave(); net = null; gone("시간이 지나 연결을 끝냈어요"); } return; }
    const left = timeLeft();
    if (el) { el.textContent = left; el.classList.toggle("hot", left <= 10); }
    if (g.cur === g.me) {
      if (left > 0) return; if (held) return letGo(); if (busy) return;
      run(async () => { // 시간 초과: 굴리지 않았으면 한 번 굴리고 가장 좋은 칸에 기록
        callout("시간 초과", false); if (!g.rolled) await roll(wait(50));
        await commit(R.think(P().s, g.dice, 0).cats[0].c);
      });
    } else if (!link && (stall += 0.5) > STALL) { const n = net; n.expel(); lost("lost"); } // 연결은 됐는데 두지 않음
  }
  async function awake() { // 게임 중에는 화면이 꺼지지 않게 (지원하는 기기만)
    if (!navigator.wakeLock || document.hidden) return;
    const want = !!g && !g.over;
    if (want && !lock) { lock = "…"; try { lock = await navigator.wakeLock.request("screen"); lock.onrelease = () => { lock = null; }; } catch (e) { lock = null; } }
    else if (!want && lock && lock.release) { const l = lock; lock = null; l.release().catch(() => {}); }
  }
  setInterval(() => { tick(); awake(); }, 500);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) document.title = "야추 다이스"; });

  /* ---------- 그리기 ---------- */
  function say(t) { $("say").textContent = t; }
  function draw() {
    if (!g) return;
    const p = P(), two = g.players.length > 1, live = myTurn() && !busy && g.rolled;
    $("turn").innerHTML = `${g.over ? "게임 끝" : two ? (p.name === "나" || (g.mode === "net" && g.cur === g.me) ? "내 차례" : `<span class="nm">${esc(p.name)}</span> 차례`) : "혼자 하기"}${g.mode === "net" && !g.over ? ` <span id="clock" class="${timeLeft() <= 10 ? "hot" : ""}">${timeLeft()}</span>` : ""}<small>${g.round} / 12 라운드${g.mode === "ai" ? " · " + LEVEL[g.level][0] : g.mode === "net" ? " · 빠른 대전" : ""}</small>`;
    const rb = $("rollBtn"); rb.disabled = !(canRoll() || held || (g.over && result)); $("rollText").textContent = g.over ? "결과 보기" : p.remote ? "상대 차례" : p.ai ? "컴퓨터 차례" : g.rolls === 0 ? "칸을 고르세요" : g.rolled || busy ? "다시 굴리기" : "굴리기";
    if (busy && !p.ai && g.rolls === 3) $("rollText").textContent = "굴리기";
    $("pips").innerHTML = [0, 1, 2].map((i) => `<i class="${i < g.rolls ? "on" : ""}"></i>`).join(""); rb.setAttribute("aria-label", `${$("rollText").textContent}, 남은 횟수 ${g.rolls}번`);
    $("undoBtn").disabled = g.mode === "net" ? !net : !undo; $("undoBtn").textContent = g.mode === "net" ? "한마디" : "되돌리기"; $("hintBtn").style.visibility = g.mode === "net" ? "hidden" : ""; $("hintBtn").disabled = !live || g.mode === "net";
    next(live); sheet(live); touch(live);
  }
  /* 다음 차례로 넘어가는 단추. 안내 글 자리에 겹쳐 놓아 화면이 흔들리지 않음 */
  const nb = document.createElement("button"); nb.id = "nextBtn"; nb.type = "button"; nb.hidden = true;
  const slot = document.createElement("div"); slot.className = "slot"; $("say").before(slot); slot.append($("say"), nb);
  nb.onclick = () => { if (ask >= 0) record(ask); };
  function next(live) {
    const show = live && (ask >= 0 || !g.rolls);
    nb.hidden = !show; slot.classList.toggle("on", show);
    $("sheet").toggleAttribute("data-need", live && !g.rolls && ask < 0); // 더 굴릴 수 없으면 점수판을 깜빡여 알림
    if (!show) return;
    const v = ask >= 0 ? R.score(ask, g.dice) : null, last = g.round === 12 && g.cur === g.players.length - 1;
    nb.disabled = ask < 0; nb.classList.toggle("zero", v === 0);
    nb.textContent = ask < 0 ? "점수판에서 칸을 눌러 주세요" : `${R.CATS[ask].name} ${v}점 기록하고 ${last ? "결과\u00a0보기" : "다음"}\u00a0▶`;
  }
  function sheet(live) {
    const box = $("sheet"), n = g.players.length, focus = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.c : undefined;
    box.style.setProperty("--n", n); box.toggleAttribute("data-two", n > 1);
    const row = (cat, c) => {
      const pick = live && P().s[c] === null, tag = pick ? "button" : "div", pre = pick ? R.score(c, g.dice) : 0;
      const cells = g.players.map((p, i) => {
        const v = p.s[c];
        if (v !== null) return `<span class="pt ${v ? "" : "zero"} ${fresh && fresh[0] === i && fresh[1] === c ? "new" : ""}">${v}</span>`;
        if (pick && i === g.cur) return `<span class="pt pre ${pre ? "" : "nil"}">${pre}</span>`;
        if (tip && tip.cat === c && i === g.cur && g.rolled) return `<span class="pt pre">${R.score(c, g.dice)}</span>`;
        return '<span class="pt none">·</span>';
      }).join("");
      return `<${tag} class="row ${ask === c ? "ask" + (pre ? "" : " zero") : ""} ${tip && tip.cat === c ? "tip" : ""}" ${pick ? `data-c="${c}" aria-label="${cat.name}, ${pre}점 기록"` : ""}><span class="cat">${cat.face ? dieSvg(cat.face) : ICON[cat.id]}<span><b>${cat.name}</b><small>${cat.sub}</small></span></span>${cells}</${tag}>`;
    };
    const up = g.players.map((p) => R.upper(p.s)), me = up[g.players[g.cur].ai ? 0 : g.cur], left = R.BONUS_AT - me;
    box.innerHTML = `<div class="who" data-n="${n}"><span>점수판</span>${g.players.map((p, i) => `<span class="nm ${i === g.cur && !g.over ? "now" : ""}">${esc(p.name)}</span>`).join("")}</div>
      <div class="half">${R.CATS.slice(0, 6).map(row).join("")}
        <div class="sum"><span class="cat">${left > 0 ? `보너스 35점까지 ${left}점` : "보너스 35점 획득!"}<span class="bar" style="display:block"><i style="width:${Math.min(100, me / R.BONUS_AT * 100)}%"></i></span></span>${g.players.map((p, i) => `<span class="pt">${R.bonus(p.s) ? "+35" : up[i]}</span>`).join("")}</div></div>
      <div class="half low">${R.CATS.slice(6).map((c, i) => row(c, i + 6)).join("")}
        <div class="sum all"><span class="cat">총점</span>${g.players.map((p) => `<span class="pt">${R.total(p.s)}</span>`).join("")}</div></div>`;
    if (focus !== undefined) { const b = box.querySelector(`[data-c="${focus}"]`); if (b) b.focus({ preventScroll: true }); }
  }
  /* 3D 주사위 자리에 투명 단추를 얹는다. 3D 를 못 쓰는 기기에서는 단추 자체가 주사위 그림 */
  function touch(live) {
    const box = $("touch"), old = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.i : undefined; box.innerHTML = "";
    if (!g || !myTurn() && table) return;
    const v = $("view").getBoundingClientRect();
    const spot = (i, kept) => { if (table) return table.spot(i, kept); const u = Math.min(v.width / 5.6, v.height / 2.6); return { x: v.x + v.width / 2 + (i - 2) * u * 1.08, y: v.y + v.height * (kept ? 0.76 : 0.28), r: u * 0.44 }; };
    const add = (s, cls, label, fn, html) => { const b = document.createElement("button"); b.className = cls; b.style.cssText = `left:${s.x}px;top:${s.y}px;width:${s.r * 2}px;height:${s.r * 2}px`; b.setAttribute("aria-label", label); b.innerHTML = html; box.append(b); fn(b); return b; };
    if (!g.rolled) { if (table && canRoll()) add(spot(-1), "cup", "컵 흔들기", (b) => b.addEventListener("pointerdown", (e) => { e.preventDefault(); press(); }), ""); return; }
    if (busy && table) return;
    g.dice.forEach((d, i) => add(spot(i, g.kept[i]), "die" + (tip && tip.keep && tip.keep[i] ? " tip" : ""), `${i + 1}번 주사위 ${d}, ${g.kept[i] ? "남겨 둠" : "다시 굴림"}`, (b) => { b.dataset.i = i; b.setAttribute("aria-pressed", g.kept[i]); b.disabled = !live || !g.rolls; b.onclick = () => toggle(i); }, (table ? "" : dieSvg(d)) + (g.rolls && live ? `<kbd>${i + 1}</kbd>` : "")));
    if (old !== undefined && box.children[old]) box.children[old].focus();
  }
  function callout(t, big) { const c = $("callout"), v = $("view").getBoundingClientRect(); c.textContent = t; c.style.left = v.x + v.width / 2 + "px"; c.style.top = v.y + v.height * 0.36 + "px"; c.className = ""; void c.offsetWidth; c.className = "on" + (big ? " big" : ""); }

  let bits = [];
  function confetti(n) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const c = $("fx"), x = c.getContext("2d"), v = $("view").getBoundingClientRect(), idle = !bits.length;
    c.width = innerWidth; c.height = innerHeight;
    for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2, s = 9 + Math.random() * 15; bits.push({ x: v.x + v.width / 2, y: v.y + v.height * 0.55, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: Math.random() * 6, w: 7 + Math.random() * 8, c: ["#f0c069", "#c2352a", "#fbf1dd", "#3d9c76", "#4d86c9"][i % 5], l: 150 + Math.random() * 60 }); }
    if (!idle) return;
    let last = performance.now();
    (function tick(t) {
      const k = Math.min(3, Math.max(0.5, ((t || last) - last) / 16.7)); last = t || last;
      x.clearRect(0, 0, c.width, c.height); bits = bits.filter((b) => b.l > 0 && b.y < c.height + 30);
      for (const b of bits) { b.vx *= 0.975 ** k; b.vy = b.vy * 0.975 ** k + 0.42 * k; b.x += b.vx * k; b.y += b.vy * k; b.r += 0.16 * k; b.l -= k; x.save(); x.translate(b.x, b.y); x.rotate(b.r); x.scale(1, Math.cos(b.r * 2.3)); x.fillStyle = b.c; x.fillRect(-b.w / 2, -b.w / 3, b.w, b.w / 1.5); x.restore(); }
      if (bits.length) requestAnimationFrame(tick);
    })();
  }

  /* ---------- 창 ---------- */
  function dialog(html, acts = {}) {
    const d = $("dlg"); d.innerHTML = `<div class="dl">${html}</div>`;
    d.onclick = (e) => {
      const b = e.target.closest("[data-a]");
      if (b) { d.close(); Snd.ui(); if (acts[b.dataset.a]) acts[b.dataset.a](); } else if (e.target === d) d.close();
    };
    if (!d.open) d.showModal(); d.scrollTop = 0; return d;
  }
  const PAGES = {
    rules() {
      dialog(`<h2>놀이 방법</h2><ol><li>주사위 다섯 개를 굴립니다. 한 차례에 세 번까지 굴릴 수 있어요.</li><li>마음에 드는 주사위를 누르면 아래 받침에 남고, 나머지만 다시 굴립니다.</li><li>점수판에서 한 칸을 누르고 <b>기록하고 다음</b> 단추를 누릅니다. 칸마다 한 번만 쓸 수 있어요.</li><li>열두 칸을 모두 채우면 끝. 총점이 높으면 이깁니다.</li></ol>
      <h3>숫자 칸</h3><p>같은 숫자의 눈을 모두 더합니다. 여섯 칸의 합이 63점을 넘거나 같으면 보너스 35점!</p>
      <h3>조합 칸</h3><div class="ex">${R.CATS.slice(6).map((c) => `<span class="d">${c.ex.map(dieSvg).join("")}</span><span><b>${c.name}</b><small>${c.sub}</small></span>`).join("")}</div>
      <h3>단축키</h3><p>스페이스 굴리기(누르고 있으면 계속 흔들기) · 엔터 기록하고 다음 · 1~5 주사위 남기기 · H 힌트 · Z 되돌리기</p><h3>쓴 자료</h3><p>주사위 소리 Kenney · 나무 무늬 Poly Haven · 글꼴 Pretendard, 도현체 · three.js · cannon-es</p><button class="ok" data-a="x">알겠어요</button>`);
    },
    records() {
      const ai = Object.keys(LEVEL).filter((k) => stat.ai[k]);
      const d = dialog(`<h2>기록</h2>${window.YachuRank ? '<h3>온라인 순위</h3><div id="board"></div>' : ""}<h3>혼자 하기 (이 기기)</h3>${stat.solo.length ? `${stat.games ? `<p>${stat.games}판 · 평균 ${Math.round(stat.sum / stat.games)}점 · 야추를 만든 판 ${stat.yachts}번</p>` : ""}<table><tr><th>순위</th><th>점수</th><th>날짜</th></tr>${stat.solo.map((e, i) => `<tr><td>${i + 1}위</td><td>${e.s}</td><td>${esc(e.d || "예전 기록")}</td></tr>`).join("")}</table>` : '<p class="empty">아직 기록이 없어요. 한 판을 끝내면 여기에 남습니다.</p>'}
      <h3>컴퓨터와 대결</h3>${ai.length ? `<table><tr><th>난이도</th><th>승</th><th>무</th><th>패</th></tr>${ai.map((k) => `<tr><td>${LEVEL[k][0]}</td>${stat.ai[k].map((n) => `<td>${n}</td>`).join("")}</tr>`).join("")}</table>` : '<p class="empty">아직 대결한 적이 없어요.</p>'}${window.YachuNet ? `<h3>빠른 대전</h3>${stat.net ? `<p>${stat.net.w}승 ${stat.net.d}무 ${stat.net.l}패 · 최고 ${stat.net.best}연승</p>` : '<p class="empty">아직 대전한 적이 없어요.</p>'}` : ""}<button class="ok" data-a="x">닫기</button>`);
      if (window.YachuRank) ranking(d.querySelector("#board"));
    },
    settings() {
      const seg = (k, o) => `<span class="seg" data-k="${k}">${Object.entries(o).map(([v, t]) => `<button data-v="${v}" aria-pressed="${opt[k] === v}">${t}</button>`).join("")}</span>`;
      const d = dialog(`<h2>설정</h2><div class="set"><label for="vm">배경음</label><input id="vm" type="range" min="0" max="1" step=".05" value="${opt.music}"><span>음악</span>${seg("track", { cafe: "카페 재즈", bossa: "보사노바", night: "고요한 밤" })}<label for="vs">효과음</label><input id="vs" type="range" min="0" max="1" step=".05" value="${opt.sfx}"><span>빠르기</span>${seg("speed", { normal: "보통", fast: "빠르게" })}<span>천 색깔</span>${seg("felt", { green: "초록", navy: "남색", wine: "와인" })}<span>주사위</span>${seg("skin", { ivory: "상아", black: "검정", ruby: "빨강" })}</div><button class="ok" data-a="x">닫기</button>`);
      d.querySelector("#vm").oninput = (e) => { opt.music = +e.target.value; Snd.unlock(); Snd.setMusic(opt.music); store.set(OPT, opt); };
      const vs = d.querySelector("#vs"); vs.oninput = () => { opt.sfx = +vs.value; Snd.unlock(); Snd.setSfx(opt.sfx); store.set(OPT, opt); }; vs.onchange = () => Snd.keep(true);
      d.querySelectorAll(".seg button").forEach((b) => { b.onclick = () => { const k = b.parentNode.dataset.k; opt[k] = b.dataset.v; b.parentNode.querySelectorAll("button").forEach((o) => o.setAttribute("aria-pressed", o === b)); Snd.unlock(); if (k === "track") Snd.playTrack(opt.track); else Snd.ui(); apply(); store.set(OPT, opt); }; });
    }
  };
  function apply() { Snd.music = opt.music; Snd.sfx = opt.sfx; Snd.track = opt.track; if (table) { table.setTheme(opt.felt, opt.skin); table.setSpeed(fast()); } }

  function menu(sub) {
    const m = $("menu"), s = store.get(SAVE, null), okSave = s && s.v === 1 && !s.over && Array.isArray(s.players) && s.players.length > 0 && Array.isArray(s.dice) && Array.isArray(s.kept), best = stat.solo[0];
    const go = (a, t, d, main) => `<button class="go ${main ? "main" : ""}" data-a="${a}"><b>${t}</b><small>${d}</small></button>`;
    m.innerHTML = (okSave ? go("resume", "이어서 하기", `${s.mode === "solo" ? "혼자 하기" : s.mode === "ai" ? "컴퓨터와 대결" : "둘이서 하기"} · ${s.round}라운드`, true) : "")
      + (window.YachuNet ? go("quick", "빠른 대전", "접속한 사람이나 친구와 한 턴씩", !okSave) : "")
      + go("solo", "혼자 하기", best ? `최고 기록 ${best.s}점` : "최고 점수에 도전", !okSave && !window.YachuNet)
      + (sub === "ai" ? `<div class="pickbox"><p>컴퓨터 실력을 고르세요</p>${Object.entries(LEVEL).map(([k, v]) => go("ai:" + k, v[0], v[1])).join("")}</div>` : go("ai", "컴퓨터와 대결", "실력 세 단계"))
      + (sub === "two" ? `<div class="pickbox"><p>두 사람의 이름</p><input type="text" id="n0" maxlength="6" placeholder="1번 선수" aria-label="첫 번째 이름" value="${esc(opt.names[0])}"><input type="text" id="n1" maxlength="6" placeholder="2번 선수" aria-label="두 번째 이름" value="${esc(opt.names[1])}">${go("two!", "시작하기", "한 기기에서 번갈아 굴려요", true)}</div>` : go("two", "둘이서 하기", "한 기기에서 번갈아"))
      + '<div class="links"><button data-open="rules">놀이 방법</button><button data-open="records">기록</button><button data-open="settings">설정</button></div>';
    m.onclick = (e) => {
      const b = e.target.closest("[data-a]"); if (!b) return; Snd.unlock(); Snd.ui(); const a = b.dataset.a;
      if (a === "resume") return open(s);
      if (a === "quick") return quick();
      if (a === "ai" || a === "two") { menu(a); return layout(); }
      const go2 = () => { if (a === "solo") start("solo"); else if (a === "two!") { opt.names = [$("n0").value.trim(), $("n1").value.trim()]; store.set(OPT, opt); start("two", null, opt.names); } else start("ai", a.slice(3)); };
      if (okSave) dialog('<h2>새로 시작할까요?</h2><p>하던 게임은 지워집니다.</p><button class="ok" data-a="yes">새로 시작</button><button class="ok alt" data-a="no">그대로 두기</button>', { yes: go2 }); else go2();
    };
  }

  function layout() {
    const W = innerWidth, H = innerHeight; let r = $("view").getBoundingClientRect();
    if (document.body.classList.contains("titling")) r = W > H ? { x: W * 0.36, y: H * 0.08, width: W * 0.62, height: H * 0.84 } : { x: 6, y: 10, width: W - 12, height: Math.max(130, Math.min(H * 0.42, document.querySelector("#title h1").getBoundingClientRect().top - 18)) }; // 제목과 겹치지 않게
    if (table) table.fit(W, H, { x: r.x, y: r.y, w: Math.max(80, r.width), h: Math.max(80, r.height) });
    if (g) touch(myTurn() && !busy && g.rolled);
  }

  /* ---------- 입력 ---------- */
  const rb = $("rollBtn");
  rb.addEventListener("pointerdown", (e) => { if (e.button === 0) press(); });
  addEventListener("pointerup", letGo); addEventListener("pointercancel", letGo); addEventListener("blur", letGo);
  rb.addEventListener("click", (e) => { if (g && g.over) { if (result) { Snd.ui(); result(); } } else if (e.detail === 0) { press(); letGo(); } });
  rb.addEventListener("contextmenu", (e) => e.preventDefault());
  $("undoBtn").onclick = () => { if (g && g.mode === "net") { Snd.ui(); talk(); } else takeBack(); }; $("hintBtn").onclick = hint; $("homeBtn").onclick = () => { Snd.ui(); leaveNet(); };
  $("sheet").addEventListener("click", (e) => { const b = e.target.closest("[data-c]"); if (b) record(+b.dataset.c); });
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-open]"); if (b) { Snd.unlock(); Snd.ui(); PAGES[b.dataset.open](); } });
  addEventListener("keydown", (e) => {
    if ($("dlg").open || !g || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.code === "Enter" || e.code === "NumpadEnter") && ask >= 0 && !e.repeat && !(document.activeElement && document.activeElement.tagName === "BUTTON")) { e.preventDefault(); record(ask); return; }
    if (e.code === "Space") {
      if (g.over) return;
      const a = document.activeElement; if (a && a !== rb && a.tagName === "BUTTON" && $("app").contains(a) && a.matches(":focus-visible")) return;
      e.preventDefault(); if (!e.repeat) press();
    } else if (/^(Digit|Numpad)[1-5]$/.test(e.code)) toggle(+e.code.slice(-1) - 1);
    else if (e.code === "KeyH") hint(); else if (e.code === "KeyZ") takeBack();
  });
  addEventListener("keyup", (e) => { if (e.code === "Space") { if (held) e.preventDefault(); letGo(); } });
  addEventListener("resize", layout);
  if (window.ResizeObserver) new ResizeObserver(layout).observe($("view"));

  /* ---------- 시작 ---------- */
  { const un = (s) => { const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return Float32Array.from(new Int16Array(a.buffer), (x) => x / 100); }, A = window.YACHU_ASSETS; R.loadBrain({ up: un(A.brain.up), low: un(A.brain.low) }); }
  try { table = window.Table3D.create($("scene"), (h) => Snd.hit(h)); } catch (e) { console.warn("3D 를 쓸 수 없어 평면 주사위로 진행합니다", e); $("scene").style.display = "none"; }
  apply(); home();
  document.fonts.ready.then(layout);
  if (window.YachuNet) {
    const i = store.get(NET, null), room = (location.search.match(/[?&]room=(\d{4})\b/) || [])[1];
    if (room) history.replaceState(null, "", location.pathname);
    if (i) comeBack(i); else if (room) quick(room);
  }
  window.YachuGame = { get state() { return g; }, get busy() { return busy; }, get flat() { return !table; } };
})();
