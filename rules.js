/* 야추 다이스 — 규칙과 AI 두뇌 (화면과 무관한 순수 계산) */
(function (root) {
  "use strict";
  const CATS = [
    { id: "aces", face: 1, name: "에이스", sub: "1이 나온 눈의 합" },
    { id: "deuces", face: 2, name: "듀스", sub: "2가 나온 눈의 합" },
    { id: "threes", face: 3, name: "트레이", sub: "3이 나온 눈의 합" },
    { id: "fours", face: 4, name: "포", sub: "4가 나온 눈의 합" },
    { id: "fives", face: 5, name: "파이브", sub: "5가 나온 눈의 합" },
    { id: "sixes", face: 6, name: "식스", sub: "6이 나온 눈의 합" },
    { id: "choice", name: "초이스", sub: "아무 조합 · 눈 전부의 합", ex: [2, 3, 4, 6, 6] },
    { id: "fourKind", name: "포카드", sub: "같은 눈 4개 이상 · 전부의 합", ex: [5, 5, 5, 5, 2] },
    { id: "fullHouse", name: "풀하우스", sub: "같은 눈 3개 + 2개 · 전부의 합", ex: [6, 6, 6, 3, 3] },
    { id: "smallStraight", name: "스몰 스트레이트", sub: "이어지는 눈 4개 · 15점", ex: [2, 3, 4, 5, 5] },
    { id: "largeStraight", name: "라지 스트레이트", sub: "이어지는 눈 5개 · 30점", ex: [2, 3, 4, 5, 6] },
    { id: "yacht", name: "야추", sub: "다섯 개 모두 같은 눈 · 50점", ex: [4, 4, 4, 4, 4] }
  ];
  const BONUS_AT = 63, BONUS = 35;

  function score(c, dice) {
    const k = [0, 0, 0, 0, 0, 0, 0];
    let total = 0;
    for (const d of dice) { k[d]++; total += d; }
    if (c < 6) return k[c + 1] * (c + 1);
    if (c === 6) return total;
    if (c === 7) return k.some((n) => n >= 4) ? total : 0;
    if (c === 8) return k.includes(3) && k.includes(2) ? total : 0;
    let run = 0, best = 0;
    for (let f = 1; f <= 6; f++) { run = k[f] ? run + 1 : 0; best = Math.max(best, run); }
    if (c === 9) return best >= 4 ? 15 : 0;
    if (c === 10) return best >= 5 ? 30 : 0;
    return k.includes(5) ? 50 : 0;
  }
  const upper = (s) => s.slice(0, 6).reduce((a, v) => a + (v || 0), 0);
  const bonus = (s) => (upper(s) >= BONUS_AT ? BONUS : 0);
  const total = (s) => s.reduce((a, v) => a + (v || 0), 0) + bonus(s);

  /* ---- 두뇌: 주사위 모음(순서 무시) 462가지를 미리 만들어 기대 점수를 정확히 계산 ---- */
  const sets = [], index = new Map();
  const key = (k) => k.join("");
  for (let s = 0; s <= 5; s++)
    (function rec(f, left, k) {
      if (f === 5) { const a = [...k, left]; index.set(key(a), sets.length); sets.push({ k: a, n: s }); return; }
      for (let i = 0; i <= left; i++) rec(f + 1, left - i, [...k, i]);
    })(0, s, []);
  for (const o of sets) {
    o.dice = o.k.flatMap((n, f) => Array(n).fill(f + 1));
    o.up = o.k.map((n, f) => { if (o.n === 5) return -1; const a = o.k.slice(); a[f]++; return index.get(key(a)); });
    o.down = o.k.map((n, f) => { if (!n) return -1; const a = o.k.slice(); a[f]--; return index.get(key(a)); });
    if (o.n === 5) o.sc = CATS.map((_, c) => score(c, o.dice));
  }
  const toIndex = (dice) => { const k = [0, 0, 0, 0, 0, 0]; dice.forEach((d) => k[d - 1]++); return index.get(key(k)); };

  /* 남은 칸의 앞날 가치: solve.c 로 구한 최적 전략 표를 상단·하단으로 나눠 요약 */
  let UP = null, LOW = null;
  function loadBrain(b) { UP = b.up; LOW = b.low; }
  const future = (mask, up) => UP[(mask & 63) * 64 + up] + LOW[mask >> 6];

  function gain(set, c, mask, up) {
    const s = set.sc[c];
    if (c > 5) return s + future(mask | (1 << c), up);
    const u = Math.min(63, up + s);
    return s + (u >= 63 && up < 63 ? BONUS : 0) + future(mask | (1 << c), u);
  }
  const stateOf = (scores) => {
    let mask = 0;
    scores.forEach((v, i) => { if (v !== null) mask |= 1 << i; });
    return [mask, Math.min(63, upper(scores))];
  };

  /* 결과: { cats:[{c,v}], keep:[눈...] | null, value } */
  function think(scores, dice, rollsLeft) {
    const [mask, up] = stateOf(scores);
    const now = sets[toIndex(dice)];
    const cats = CATS.map((_, c) => c).filter((c) => !(mask >> c & 1))
      .map((c) => ({ c, v: gain(now, c, mask, up) })).sort((a, b) => b.v - a.v);
    if (!rollsLeft) return { cats, keep: null, value: cats[0].v };
    let val = new Float64Array(sets.length), avg = null;
    sets.forEach((o, i) => {
      if (o.n < 5) return;
      let b = -1e9;
      for (const { c } of cats) b = Math.max(b, gain(o, c, mask, up));
      val[i] = b;
    });
    for (let r = 0; r < rollsLeft; r++) {
      avg = val.slice();
      for (let i = sets.length - 1; i >= 0; i--) if (sets[i].n < 5) {
        let t = 0; for (const j of sets[i].up) t += avg[j];
        avg[i] = t / 6;
      }
      if (r === rollsLeft - 1) break;
      const best = avg.slice();
      for (let i = 1; i < sets.length; i++) for (const j of sets[i].down) if (j >= 0 && best[j] > best[i]) best[i] = best[j];
      val = best;
    }
    const options = [], seen = new Set();
    for (let m = 0; m < 32; m++) {
      const keep = dice.filter((_, i) => m >> i & 1), i = toIndex(keep);
      if (seen.has(i)) continue;
      seen.add(i);
      options.push({ keep, v: keep.length === 5 ? cats[0].v : avg[i] });
    }
    options.sort((a, b) => b.v - a.v || b.keep.length - a.keep.length);
    return { cats, options, keep: options[0].keep, value: options[0].v };
  }

  /* 난이도: 기대 점수에 흔들림을 섞는다. 0 이면 최선 */
  const LEVELS = { easy: 9, normal: 3.2, hard: 0 };
  function decide(level, scores, dice, rollsLeft, rnd = Math.random) {
    const t = think(scores, dice, rollsLeft), noise = LEVELS[level];
    const pick = (list) => list.map((o) => ({ o, v: o.v + (rnd() + rnd() - 1) * noise })).sort((a, b) => b.v - a.v)[0].o;
    if (rollsLeft) { const o = pick(t.options); if (o.keep.length < 5) return { keep: o.keep }; }
    return { cat: pick(t.cats).c };
  }
  /* 남길 눈 목록 -> 주사위 자리별 true/false */
  function keepMask(dice, keep) {
    const left = keep.slice();
    return dice.map((d) => { const i = left.indexOf(d); if (i < 0) return false; left.splice(i, 1); return true; });
  }

  root.Rules = { CATS, BONUS_AT, BONUS, score, upper, bonus, total, think, decide, keepMask, loadBrain };
})(typeof window !== "undefined" ? window : globalThis);
