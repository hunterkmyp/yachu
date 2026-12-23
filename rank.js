/* 온라인 순위 (웹판에서만 불러옴). Firestore REST 사용 */
window.YachuRank = (function () {
  "use strict";
  const BASE = "https://firestore.googleapis.com/v1/projects/yacht-da0f1/databases/(default)/documents/rk/";
  const week = () => { const d = new Date(); d.setDate(d.getDate() - (d.getDay() + 6) % 7); const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }; // 이번 주 월요일
  async function call(path, body) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 6000);
    try {
      const r = await fetch(BASE + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: c.signal });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.json();
    } finally { clearTimeout(t); }
  }
  const boards = () => ({ all: "all", week: week() });
  async function top(which) {
    const rows = await call(boards()[which] + ":runQuery", { structuredQuery: { from: [{ collectionId: "s" }], orderBy: [{ field: { fieldPath: "s" }, direction: "DESCENDING" }], limit: 20 } });
    return rows.filter((x) => x.document).map((x) => ({ n: x.document.fields.n.stringValue, s: Number(x.document.fields.s.integerValue) }));
  }
  /* done: 이미 올라간 순위판 (다시 누를 때 중복 방지) */
  async function send(n, s, done) {
    const b = boards(), data = { fields: { n: { stringValue: n }, s: { integerValue: String(s) } } };
    for (const k of ["all", "week"]) if (!done[k]) { await call(b[k] + "/s", data); done[k] = true; }
  }
  return { top, send };
})();
