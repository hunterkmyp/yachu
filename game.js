/* 야추 다이스 — 게임 진행과 화면 */
(function () {
  "use strict";
  const R = window.Rules, Snd = window.Sound, $ = (id) => document.getElementById(id);
  const LEVEL = { easy: ["쉬움", "가끔 엉뚱한 선택을 해요"], normal: ["보통", "제법 잘 고르지만 실수도 해요"], hard: ["어려움", "확률을 정확히 계산해요"] };
  const SAVE = "yachu.save", STAT = "yachu.stat", OPT = "yachu.opt", OLD_BEST = "yacht_dice_solo_best_v1";
  const store = {
    get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v === null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 저장이 막힌 환경에서도 게임은 진행 */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* 무시 */ } }
  };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const opt = Object.assign({ music: 0.5, sfx: 0.8, track: "cafe", speed: "normal", felt: "green", skin: "ivory", names: ["", ""] }, store.get(OPT, {}));
  const stat = Object.assign({ solo: [], games: 0, sum: 0, yachts: 0, ai: {} }, store.get(STAT, {}));
  if (!stat.moved) { // 초안 버전의 최고 점수 이어받기
    const old = Number(store.get(OLD_BEST, 0)); if (old > 0) stat.solo.push({ s: old, d: "" });
    stat.moved = true; store.set(STAT, stat);
  }

  let g = null, busy = false, epoch = 0, undo = null, ask = -1, tip = null, fresh = null, table = null, net = null;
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
  const reset = () => { epoch++; busy = false; held = false; ask = -1; tip = null; fresh = null; Snd.shake(false); $("rollBtn").classList.remove("held"); };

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
  function quit() { if (net) { net.leave(); net = null; } }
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
  function guide() { say(g.rolls ? "남길 주사위를 누르거나 점수를 기록하세요" : "점수판에서 기록할 칸을 고르세요"); }

  function toggle(i) {
    Snd.unlock();
    if (!myTurn() || busy || !g.rolled || !g.rolls) return;
    g.kept[i] = !g.kept[i]; ask = -1; tip = null; Snd.keep(g.kept[i]); if (table) table.keep(i, g.dice[i], g.kept[i]); save(); publish(P()); draw(); guide();
  }

  function record(c) {
    Snd.unlock();
    if (!myTurn() || busy || !g.rolled || P().s[c] !== null) return;
    const v = R.score(c, g.dice);
    if (v === 0 && ask !== c) { ask = c; tip = null; Snd.ui(); draw(); say("한 번 더 누르면 0점으로 기록돼요"); return; }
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
    g.rolls = 3; g.rolled = false; g.kept = [false, false, false, false, false];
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
    store.set(STAT, stat); say("게임이 끝났어요"); draw();
    const { mode, level, players } = g, online = window.YachuRank && mode === "solo" && !g.hinted;
    const d = dialog(`<div class="res"><h2>${head}</h2>${body}${window.YachuRank && mode === "solo" && g.hinted ? "<p>힌트를 쓴 판은 온라인 순위에 올리지 않아요.</p>" : ""}</div>${online ? `<div class="send"><input type="text" id="nick" maxlength="12" placeholder="닉네임 (1~12자)" aria-label="순위에 올릴 닉네임" value="${esc(opt.nick || "")}"><button type="button" class="ok" id="sendBtn">순위에 올리기</button><div id="board"></div></div>` : ""}<button class="ok" data-a="again">한 판 더</button><button class="ok alt" data-a="sheet">점수판 보기</button><button class="ok alt" data-a="home">처음 화면</button>`,
      { again: () => start(mode, level, players.map((p) => p.name)), sheet: () => {}, home });
    if (online) sender(d, tot[0]);
  }
  function sender(d, score) {
    const nick = d.querySelector("#nick"), btn = d.querySelector("#sendBtn"), box = d.querySelector("#board"), done = {};
    ranking(box);
    const go = async () => {
      const n = nick.value.trim().slice(0, 12);
      if (!n) { nick.focus(); return; }
      opt.nick = n; store.set(OPT, opt); btn.disabled = true; btn.textContent = "올리는 중";
      try { await window.YachuRank.send(n, score, done); btn.textContent = "올렸어요"; nick.disabled = true; ranking(box); }
      catch (e) { console.warn(e); btn.disabled = false; btn.textContent = "올리지 못했어요. 다시 시도"; }
    };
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
  function publish(actor) {
    if (!net || !g || g.mode !== "net" || actor.remote) return;
    net.push({ s: g.players.map((p) => p.s), cur: g.cur, round: g.round, rolls: g.rolls, dice: g.dice, kept: g.kept, rolled: g.rolled, over: g.over });
  }
  const int = (x, a, b) => Number.isInteger(x) && x >= a && x <= b;
  const valid = (t) => t && Array.isArray(t.s) && t.s.length === 2 && t.s.every((a) => Array.isArray(a) && a.length === 12 && a.every((v) => v === null || int(v, 0, 50)))
    && int(t.cur, 0, 1) && int(t.round, 1, 12) && int(t.rolls, 0, 3) && Array.isArray(t.dice) && t.dice.length === 5 && t.dice.every((d) => int(d, 1, 6))
    && Array.isArray(t.kept) && t.kept.length === 5 && t.kept.every((k) => typeof k === "boolean") && typeof t.rolled === "boolean" && typeof t.over === "boolean";
  async function follow(t) { // 상대가 보낸 상태를 화면에 옮김
    if (!g || g.mode !== "net" || g.over || !valid(t)) return;
    const chk = now(), from = g.cur, turned = t.cur !== from, rolled = t.rolled && (turned || t.rolls < g.rolls), them = g.players[1 - g.me];
    if (from === g.me) return; // 내 차례의 상태는 내가 기준
    const c = t.s[1 - g.me].findIndex((v, i) => v !== null && them.s[i] === null);
    them.s = t.s[1 - g.me].slice();
    if (turned) {
      if (c >= 0) { fresh = [from, c]; Snd.record(them.s[c]); say(`상대가 ${R.CATS[c].name}에 ${them.s[c]}점을 기록했어요`); }
      Object.assign(g, { cur: t.cur, round: t.round, rolls: 3, rolled: false, kept: [false, false, false, false, false], over: t.over });
      busy = true; draw(); if (table) await table.collect(); else await wait(200); chk(); busy = false; fresh = null; draw();
      if (g.over) { await wait(500); chk(); return finish(); }
      say("내 차례예요. 굴려 주세요"); return;
    }
    const before = g.kept.slice(); Object.assign(g, { rolls: t.rolls, dice: t.dice.slice(), kept: t.kept.slice(), rolled: t.rolled });
    if (rolled) {
      const idx = [0, 1, 2, 3, 4].filter((i) => !g.kept[i]);
      busy = true; draw(); say("상대가 굴리고 있어요"); Snd.grab();
      if (table) { await table.gather(idx); chk(); await table.pour(g.dice, idx); } else await wait(300);
      chk(); busy = false; draw(); say("상대가 고르고 있어요");
    } else { if (table) g.kept.forEach((k, i) => { if (k !== before[i]) table.keep(i, g.dice[i], k); }); draw(); }
  }
  function netResult(tot) {
    const me = g.me, w = tot[0] === tot[1] ? -1 : tot[0] > tot[1] ? 0 : 1;
    if (net) { const n = net; setTimeout(() => n.close(), 8000); net = null; } // 마지막 상태가 전해질 시간
    w === 1 - me ? Snd.lose() : Snd.win(); if (w === me) confetti(200);
    say("게임이 끝났어요"); draw();
    dialog(`<div class="res"><h2>${w < 0 ? "비겼어요" : w === me ? "이겼어요!" : "졌어요"}</h2><div class="vs">${g.players.map((p, i) => `<div class="${i === w ? "w" : ""}">${esc(p.name)}<strong>${tot[i]}</strong></div>`).join("")}</div></div><button class="ok" data-a="again">다시 상대 찾기</button><button class="ok alt" data-a="sheet">점수판 보기</button><button class="ok alt" data-a="home">처음 화면</button>`,
      { again: () => { home(); quick(); }, sheet: () => {}, home });
  }
  function quick() {
    const d = dialog(`<h2>빠른 대전</h2><p>지금 접속해 있는 사람과 한 턴씩 겨룹니다.</p><input type="text" id="qn" maxlength="12" placeholder="닉네임 (1~12자)" aria-label="대전 닉네임" value="${esc(opt.nick || "")}"><button type="button" class="ok" id="qgo">상대 찾기</button><button class="ok alt" data-a="x">닫기</button>`);
    const input = d.querySelector("#qn"), go = () => { const n = input.value.trim().slice(0, 12); if (!n) return input.focus(); opt.nick = n; store.set(OPT, opt); seek(n); };
    d.querySelector("#qgo").onclick = go; input.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); go(); } };
  }
  function seek(nick) {
    let stop = false;
    const d = dialog('<h2>상대를 찾는 중</h2><p id="qs" role="status">접속한 사람을 기다리고 있어요. 이 창을 열어 두세요.</p><button class="ok alt" data-a="x">그만두기</button>');
    const mine = d.firstChild;
    d.onclose = () => { if (d.firstChild === mine) { stop = true; d.onclose = null; } };
    Snd.unlock();
    window.YachuNet.find(nick, () => stop).then((s) => {
      if (!s) return; if (stop) return s.leave();
      d.onclose = null; d.close(); begin(s);
    }).catch((e) => { console.warn(e); if (!stop) d.querySelector("#qs").textContent = "빠른 대전에 연결하지 못했어요. 인터넷을 확인하고 다시 시도해 주세요."; });
  }
  function begin(s) {
    const clean = (n, i) => String(n || "").slice(0, 12) || `${i + 1}번 선수`;
    quit(); net = s;
    open({ v: 1, mode: "net", me: s.me, players: s.names.map((n, i) => ({ name: clean(n, i), ai: false, remote: i !== s.me, s: Array(12).fill(null) })), cur: 0, round: 1, rolls: 3, dice: [1, 1, 1, 1, 1], kept: [false, false, false, false, false], rolled: false, over: false });
    Snd.bonus(); say(s.me === 0 ? "상대를 만났어요. 먼저 굴려 주세요" : "상대를 만났어요. 상대가 먼저 해요");
    s.watch(follow, (left) => {
      if (net !== s) return; net = null; s.close(); if (!g || g.over) return;
      reset(); g.over = true; draw();
      dialog(`<h2>${left ? "상대가 나갔어요" : "연결이 끊겼어요"}</h2><p>대전을 마칩니다.</p><button class="ok" data-a="again">다시 상대 찾기</button><button class="ok alt" data-a="home">처음 화면</button>`, { again: () => { home(); quick(); }, home });
    });
  }

  /* ---------- 그리기 ---------- */
  function say(t) { $("say").textContent = t; }
  function draw() {
    if (!g) return;
    const p = P(), two = g.players.length > 1, live = myTurn() && !busy && g.rolled;
    $("turn").innerHTML = `${g.over ? "게임 끝" : two ? (p.name === "나" || (g.mode === "net" && g.cur === g.me) ? "내 차례" : `<span class="nm">${esc(p.name)}</span> 차례`) : "혼자 하기"}<small>${g.round} / 12 라운드${g.mode === "ai" ? " · " + LEVEL[g.level][0] : g.mode === "net" ? " · 빠른 대전" : ""}</small>`;
    const rb = $("rollBtn"); rb.disabled = !(canRoll() || held); $("rollText").textContent = g.over ? "끝났어요" : p.remote ? "상대 차례" : p.ai ? "컴퓨터 차례" : g.rolls === 0 ? "칸을 고르세요" : g.rolled || busy ? "다시 굴리기" : "굴리기";
    if (busy && !p.ai && g.rolls === 3) $("rollText").textContent = "굴리기";
    $("pips").innerHTML = [0, 1, 2].map((i) => `<i class="${i < g.rolls ? "on" : ""}"></i>`).join(""); rb.setAttribute("aria-label", `${$("rollText").textContent}, 남은 횟수 ${g.rolls}번`);
    $("undoBtn").disabled = !undo; $("hintBtn").disabled = !live || g.mode === "net";
    sheet(live); touch(live);
  }
  function sheet(live) {
    const box = $("sheet"), n = g.players.length, focus = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.c : undefined;
    box.style.setProperty("--n", n); box.toggleAttribute("data-two", n > 1);
    const row = (cat, c) => {
      const pick = live && P().s[c] === null, tag = pick ? "button" : "div", pre = pick ? R.score(c, g.dice) : 0;
      const cells = g.players.map((p, i) => {
        const v = p.s[c];
        if (v !== null) return `<span class="pt ${v ? "" : "zero"} ${fresh && fresh[0] === i && fresh[1] === c ? "new" : ""}">${v}</span>`;
        if (pick && i === g.cur) return `<span class="pt pre ${pre ? "" : "nil"}">${ask === c ? "0점<br>기록?" : pre}</span>`;
        if (tip && tip.cat === c && i === g.cur && g.rolled) return `<span class="pt pre">${R.score(c, g.dice)}</span>`;
        return '<span class="pt none">·</span>';
      }).join("");
      return `<${tag} class="row ${ask === c ? "ask" : ""} ${tip && tip.cat === c ? "tip" : ""}" ${pick ? `data-c="${c}" aria-label="${cat.name}, ${pre}점 기록"` : ""}><span class="cat">${cat.face ? dieSvg(cat.face) : ICON[cat.id]}<span><b>${cat.name}</b><small>${cat.sub}</small></span></span>${cells}</${tag}>`;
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
      dialog(`<h2>놀이 방법</h2><ol><li>주사위 다섯 개를 굴립니다. 한 차례에 세 번까지 굴릴 수 있어요.</li><li>마음에 드는 주사위를 누르면 아래 받침에 남고, 나머지만 다시 굴립니다.</li><li>점수판에서 한 칸을 골라 기록합니다. 칸마다 한 번만 쓸 수 있어요.</li><li>열두 칸을 모두 채우면 끝. 총점이 높으면 이깁니다.</li></ol>
      <h3>숫자 칸</h3><p>같은 숫자의 눈을 모두 더합니다. 여섯 칸의 합이 63점을 넘거나 같으면 보너스 35점!</p>
      <h3>조합 칸</h3><div class="ex">${R.CATS.slice(6).map((c) => `<span class="d">${c.ex.map(dieSvg).join("")}</span><span><b>${c.name}</b><small>${c.sub}</small></span>`).join("")}</div>
      <h3>단축키</h3><p>스페이스 굴리기(누르고 있으면 계속 흔들기) · 1~5 주사위 남기기 · H 힌트 · Z 되돌리기</p><h3>쓴 자료</h3><p>주사위 소리 Kenney · 나무 무늬 Poly Haven · 글꼴 Pretendard, 도현체 · three.js · cannon-es</p><button class="ok" data-a="x">알겠어요</button>`);
    },
    records() {
      const ai = Object.keys(LEVEL).filter((k) => stat.ai[k]);
      const d = dialog(`<h2>기록</h2>${window.YachuRank ? '<h3>온라인 순위</h3><div id="board"></div>' : ""}<h3>혼자 하기 (이 기기)</h3>${stat.solo.length ? `${stat.games ? `<p>${stat.games}판 · 평균 ${Math.round(stat.sum / stat.games)}점 · 야추를 만든 판 ${stat.yachts}번</p>` : ""}<table><tr><th>순위</th><th>점수</th><th>날짜</th></tr>${stat.solo.map((e, i) => `<tr><td>${i + 1}위</td><td>${e.s}</td><td>${esc(e.d || "예전 기록")}</td></tr>`).join("")}</table>` : '<p class="empty">아직 기록이 없어요. 한 판을 끝내면 여기에 남습니다.</p>'}
      <h3>컴퓨터와 대결</h3>${ai.length ? `<table><tr><th>난이도</th><th>승</th><th>무</th><th>패</th></tr>${ai.map((k) => `<tr><td>${LEVEL[k][0]}</td>${stat.ai[k].map((n) => `<td>${n}</td>`).join("")}</tr>`).join("")}</table>` : '<p class="empty">아직 대결한 적이 없어요.</p>'}<button class="ok" data-a="x">닫기</button>`);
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
    const m = $("menu"), s = store.get(SAVE, null), okSave = s && s.v === 1 && !s.over, best = stat.solo[0];
    const go = (a, t, d, main) => `<button class="go ${main ? "main" : ""}" data-a="${a}"><b>${t}</b><small>${d}</small></button>`;
    m.innerHTML = (okSave ? go("resume", "이어서 하기", `${s.mode === "solo" ? "혼자 하기" : s.mode === "ai" ? "컴퓨터와 대결" : "둘이서 하기"} · ${s.round}라운드`, true) : "")
      + (window.YachuNet ? go("quick", "빠른 대전", "접속한 사람과 한 턴씩", !okSave) : "")
      + go("solo", "혼자 하기", best ? `최고 기록 ${best.s}점` : "최고 점수에 도전", !okSave && !window.YachuNet)
      + (sub === "ai" ? `<div class="pickbox"><p>컴퓨터 실력을 고르세요</p>${Object.entries(LEVEL).map(([k, v]) => go("ai:" + k, v[0], v[1])).join("")}</div>` : go("ai", "컴퓨터와 대결", "실력 세 단계"))
      + (sub === "two" ? `<div class="pickbox"><p>두 사람의 이름</p><input type="text" id="n0" maxlength="6" placeholder="1번 선수" aria-label="첫 번째 이름" value="${esc(opt.names[0])}"><input type="text" id="n1" maxlength="6" placeholder="2번 선수" aria-label="두 번째 이름" value="${esc(opt.names[1])}">${go("two!", "시작하기", "한 기기에서 번갈아 굴려요", true)}</div>` : go("two", "둘이서 하기", "한 기기에서 번갈아"))
      + '<div class="links"><button data-open="rules">놀이 방법</button><button data-open="records">기록</button><button data-open="settings">설정</button></div>';
    m.onclick = (e) => {
      const b = e.target.closest("[data-a]"); if (!b) return; Snd.unlock(); Snd.ui(); const a = b.dataset.a;
      if (a === "resume") return open(s);
      if (a === "quick") return quick();
      if (a === "ai" || a === "two") return menu(a);
      const go2 = () => { if (a === "solo") start("solo"); else if (a === "two!") { opt.names = [$("n0").value.trim(), $("n1").value.trim()]; store.set(OPT, opt); start("two", null, opt.names); } else start("ai", a.slice(3)); };
      if (okSave) dialog('<h2>새로 시작할까요?</h2><p>하던 게임은 지워집니다.</p><button class="ok" data-a="yes">새로 시작</button><button class="ok alt" data-a="no">그대로 두기</button>', { yes: go2 }); else go2();
    };
  }

  function layout() {
    const W = innerWidth, H = innerHeight; let r = $("view").getBoundingClientRect();
    if (document.body.classList.contains("titling")) r = W > H ? { x: W * 0.36, y: H * 0.08, width: W * 0.62, height: H * 0.84 } : { x: 6, y: 10, width: W - 12, height: H * 0.42 };
    if (table) table.fit(W, H, { x: r.x, y: r.y, w: Math.max(80, r.width), h: Math.max(80, r.height) });
    if (g) touch(myTurn() && !busy && g.rolled);
  }

  /* ---------- 입력 ---------- */
  const rb = $("rollBtn");
  rb.addEventListener("pointerdown", (e) => { if (e.button === 0) press(); });
  addEventListener("pointerup", letGo); addEventListener("pointercancel", letGo); addEventListener("blur", letGo);
  rb.addEventListener("click", (e) => { if (e.detail === 0) { press(); letGo(); } });
  rb.addEventListener("contextmenu", (e) => e.preventDefault());
  $("undoBtn").onclick = takeBack; $("hintBtn").onclick = hint; $("homeBtn").onclick = () => { Snd.ui(); home(); };
  $("sheet").addEventListener("click", (e) => { const b = e.target.closest("[data-c]"); if (b) record(+b.dataset.c); });
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-open]"); if (b) { Snd.unlock(); Snd.ui(); PAGES[b.dataset.open](); } });
  addEventListener("keydown", (e) => {
    if ($("dlg").open || !g || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === "Space") {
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
  window.YachuGame = { get state() { return g; }, get busy() { return busy; }, get flat() { return !table; } };
})();
