/* 야추 다이스 — 소리. 효과음은 실제 주사위 녹음(Kenney, CC0), 배경음은 그 자리에서 연주(Web Audio) */
(function () {
  "use strict";
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const CH = { M9: [4, 7, 11, 14], m9: [3, 7, 10, 14], d9: [4, 10, 14, 21], m7b5: [3, 6, 10, 15], d7b9: [4, 10, 13, 20] };
  // [근음, 화음] 한 마디씩
  const TRACKS = {
    cafe: { name: "카페 재즈", bpm: 88, swing: 0.64, comp: [[0, 3], [3], [0, 5], [2, 5]], bass: "two", drums: "brush",
      prog: [[48, "M9"], [45, "m9"], [50, "m9"], [43, "d9"], [52, "m9"], [45, "d7b9"], [50, "m9"], [43, "d9"], [53, "M9"], [53, "m9"], [52, "m9"], [45, "d7b9"], [50, "m9"], [43, "d9"], [48, "M9"], [43, "d9"]] },
    bossa: { name: "보사노바", bpm: 126, swing: 0.5, comp: [[0, 3, 6], [2, 5], [0, 3, 6], [1, 4, 7]], bass: "bossa", drums: "bossa",
      prog: [[41, "M9"], [41, "M9"], [43, "d9"], [43, "d9"], [43, "m9"], [42, "d9"], [41, "M9"], [48, "d9"], [46, "M9"], [46, "m9"], [45, "m9"], [50, "d7b9"], [43, "m9"], [48, "d9"], [41, "M9"], [48, "d7b9"]] },
    night: { name: "고요한 밤", bpm: 66, swing: 0.5, comp: [[0], [0, 4], [0], [0, 5]], bass: "long", drums: "none",
      prog: [[45, "m9"], [53, "M9"], [48, "M9"], [43, "d9"], [50, "m9"], [45, "m9"], [47, "m7b5"], [52, "d7b9"]] }
  };

  /* 연주자: AudioContext 와 출력만 주면 한 칸(8분음표)씩 악기를 울린다 */
  function player(ctx, out, id) {
    const tr = TRACKS[id], beat = 60 / tr.bpm;
    let seed = 7 + id.length * 31; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const dry = ctx.createGain(); dry.connect(out);
    const len = ctx.sampleRate * 2.2 | 0, ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let lp = 0; for (let i = 0; i < len; i++) { lp += ((Math.random() * 2 - 1) - lp) * 0.35; d[i] = lp * Math.pow(1 - i / len, 3.2); } }
    const rev = ctx.createConvolver(); rev.buffer = ir; const wet = ctx.createGain(); wet.gain.value = id === "night" ? 0.6 : 0.32; wet.connect(rev); rev.connect(out);
    const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); { const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const env = (t, peak, a, dur, pan, send) => {
      const g = ctx.createGain(), p = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain(); if (p.pan) p.pan.value = pan;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.setTargetAtTime(0, t + a, dur / 4);
      g.connect(p); p.connect(dry); if (send) p.connect(wet); return g;
    };
    const osc = (type, f, t, end, to, gain = 1) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.value = f; g.gain.value = gain; o.connect(g); g.connect(to); o.start(t); o.stop(end); return g; };
    const ep = (m, t, dur, v) => { // 전자 피아노: 사인파 + 종소리 배음
      const g = env(t, v, 0.006, dur, (m - 62) / 40, true), f = mtof(m), end = t + dur * 1.6;
      osc("sine", f, t, end, g); osc("sine", f * 2.001, t, end, g, 0.22);
      const tine = env(t, v * 0.28, 0.002, 0.35, (m - 62) / 40, true); osc("sine", f * 7, t, t + 0.5, tine, 0.4);
    };
    const vib = (m, t, dur, v) => { const g = env(t, v, 0.004, dur, 0.25, true), f = mtof(m), end = t + dur * 1.7; osc("sine", f, t, end, g); osc("sine", f * 4, t, t + 0.6, env(t, v * 0.3, 0.002, 0.3, 0.25, true)); };
    const bass = (m, t, dur, v) => { const g = env(t, v, 0.012, dur, 0, false), lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.setValueAtTime(900, t); lp.frequency.setTargetAtTime(260, t, 0.09); lp.connect(g); osc("triangle", mtof(m), t, t + dur * 1.5, lp); osc("sine", mtof(m), t, t + dur * 1.5, lp, 0.6); };
    const hat = (t, v, f, dur, type = "highpass") => { const s = ctx.createBufferSource(); s.buffer = noise; const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; s.connect(b); b.connect(env(t, v, dur > 0.15 ? 0.05 : 0.002, dur, -0.2, false)); s.start(t, rnd() * 0.5, dur * 1.6); };
    let last = [60, 64, 67, 71], mel = 74, motif = [];
    const voice = (root, type) => { // 앞 화음과 가까운 자리로 이어 치기
      const pcs = CH[type].map((n) => (root + n) % 12);
      last = pcs.map((pc) => { let best = 60, bd = 99; for (let m = 53; m <= 71; m++) if (m % 12 === pc) { const d = Math.min(...last.map((l) => Math.abs(l - m))) + Math.abs(m - 62) * 0.15; if (d < bd) { bd = d; best = m; } } return best; });
      return [...new Set(last)];
    };
    return {
      step: (n) => { const pair = beat; return n % 2 ? pair * (1 - tr.swing) : pair * tr.swing; },
      play(n, t) {
        const s = n % 8, bar = (n >> 3), pb = bar % tr.prog.length, [root, type] = tr.prog[pb], next = tr.prog[(pb + 1) % tr.prog.length][0], chorus = Math.floor(bar / tr.prog.length);
        const human = () => t + rnd() * 0.012;
        if (s === 0) this.v = voice(root, type);
        if (tr.comp[bar % tr.comp.length].includes(s)) for (const m of this.v) ep(m, human(), id === "night" ? 3 : s === 0 ? 1.5 : 0.7, 0.052 + rnd() * 0.012);
        const low = root > 47 ? root - 12 : root;
        if (tr.bass === "two") { if (s === 0) bass(low, t, 0.9, 0.3); if (s === 4) bass(low + 7 > 48 ? low - 5 : low + 7, t, 0.8, 0.25); if (s === 7 && rnd() < 0.6) bass((next > 47 ? next - 12 : next) + (rnd() < 0.5 ? 1 : -1), t, 0.25, 0.2); }
        if (tr.bass === "bossa") { if (s === 0) bass(low, t, 0.6, 0.28); if (s === 3) bass(low + 7, t, 0.25, 0.2); if (s === 4) bass(low + 7, t, 0.6, 0.26); if (s === 7) bass(low, t, 0.2, 0.2); }
        if (tr.bass === "long" && s === 0) bass(low, t, 3, 0.2);
        if (tr.drums === "brush") { if (s % 2 === 0 || s === 3 || s === 7) hat(t, 0.028, 7500, 0.09); if (s === 2 || s === 6) hat(t, 0.034, 2600, 0.24, "bandpass"); }
        if (tr.drums === "bossa") { hat(t, s % 2 ? 0.012 : 0.02, 8500, 0.05); if ([0, 3, 6].includes(s) ? bar % 2 === 0 : [2, 4].includes(s) && bar % 2) { const g = env(t, 0.05, 0.001, 0.05, 0.3, true); osc("sine", 1150, t, t + 0.1, g); } }
        // 가락: 두 마디 동기를 되풀이하며 화음 음 쪽으로 움직인다. 넉 마디마다 쉬어 말하듯이
        if (bar % 4 === 0 && s === 0) motif = Array.from({ length: 16 }, (_, i) => (rnd() < (i % 2 ? 0.2 : 0.36) ? (rnd() < 0.5 ? -1 : 1) * (1 + (rnd() * 2 | 0)) : 0));
        const mv = bar % 4 < 3 && (chorus % 3 !== 2 || id === "night") ? motif[(bar % 2) * 8 + s] : 0;
        if (mv) {
          const pool = []; for (let m = 67; m <= 86; m++) if (CH[type].some((c) => (root + c) % 12 === m % 12)) pool.push(m);
          let i = pool.reduce((b, m, k) => (Math.abs(m - mel) < Math.abs(pool[b] - mel) ? k : b), 0) + mv;
          if (i < 0) i = 1; if (i >= pool.length) i = pool.length - 2;
          mel = pool[i]; vib(mel, human(), id === "night" ? 2.4 : 1.1, 0.075);
        }
      }
    };
  }

  const A = {
    ctx: null, buf: {}, music: 0.5, sfx: 0.8, track: "cafe", timer: 0, shakeOn: false,
    /* 브라우저는 첫 누름 뒤에만 소리를 허락한다 */
    unlock() {
      if (!this.ctx) {
        const K = window.AudioContext || window.webkitAudioContext; if (!K) return;
        const c = this.ctx = new K();
        const lim = c.createDynamicsCompressor(); lim.threshold.value = -8; lim.ratio.value = 6; lim.connect(c.destination);
        this.mOut = c.createGain(); this.sOut = c.createGain(); this.mOut.connect(lim); this.sOut.connect(lim);
        this.mOut.gain.value = 0; this.sOut.gain.value = this.sfx;
        for (const [k, url] of Object.entries(window.YACHU_ASSETS.sound)) {
          const bin = atob(url.split(",")[1]), b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
          c.decodeAudioData(b.buffer, (d) => { this.buf[k] = d; }, () => {});
        }
        this.playTrack(this.track);
      }
      if (this.ctx.state !== "running" && !document.hidden) this.ctx.resume(); // 아이폰은 전화 뒤 "interrupted" 상태가 됨
    },
    playTrack(id) {
      this.track = TRACKS[id] ? id : "cafe"; if (!this.ctx) return;
      const c = this.ctx; clearInterval(this.timer);
      if (this.bus) { const old = this.bus; old.gain.setTargetAtTime(0, c.currentTime, 0.2); setTimeout(() => old.disconnect(), 1500); }
      this.bus = c.createGain(); this.bus.connect(this.mOut);
      this.mOut.gain.setTargetAtTime(this.music * 1.8, c.currentTime, 0.4);
      const p = player(c, this.bus, this.track); let n = 0, at = c.currentTime + 0.3;
      this.timer = setInterval(() => {
        if (c.state !== "running") return;
        if (at < c.currentTime) at = c.currentTime + 0.05;
        while (at < c.currentTime + 0.35) { if (this.music > 0) p.play(n, at); at += p.step(n); n++; }
      }, 90);
    },
    setMusic(v) { this.music = v; if (this.ctx) this.mOut.gain.setTargetAtTime(v * 1.8, this.ctx.currentTime, 0.05); },
    setSfx(v) { this.sfx = v; if (this.ctx) this.sOut.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03); },
    clip(name, vol = 1, rate = 1, cut = 0) {
      const b = this.buf[name]; if (!b || !this.sfx || !this.ctx) return null;
      const s = this.ctx.createBufferSource(), g = this.ctx.createGain(); s.buffer = b; s.playbackRate.value = rate; g.gain.value = vol;
      if (cut) { const f = this.ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = cut; s.connect(f); f.connect(g); } else s.connect(g);
      g.connect(this.sOut); s.start(); return { s, g, d: b.duration / rate };
    },
    shake(on) {
      this.shakeOn = on; clearTimeout(this.shakeT);
      if (!on) { if (this.shakeClip) this.shakeClip.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04); this.shakeClip = null; return; }
      const again = () => { if (!this.shakeOn) return; this.shakeClip = this.clip("shake" + (1 + (Math.random() * 3 | 0)), 0.8, 0.95 + Math.random() * 0.12); this.shakeT = setTimeout(again, this.shakeClip ? this.shakeClip.d * 900 : 300); };
      again();
    },
    hit(h) { const k = Math.min(1, h.v / 15); this.clip("die" + (1 + (Math.random() * 4 | 0)), 0.1 + k * 0.6, 0.92 + Math.random() * 0.22, h.kind === "felt" ? 1600 + k * 2600 : 0); },
    bell(notes, gap = 0.09, vol = 0.2, dur = 0.9) {
      if (!this.ctx || !this.sfx) return; const c = this.ctx;
      notes.forEach((m, i) => { const t = c.currentTime + 0.01 + i * gap; [[1, 1, dur], [2.76, 0.28, dur * 0.4], [5.4, 0.12, dur * 0.2]].forEach(([r, v, d]) => { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = mtof(m) * r; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * v, t + 0.004); g.gain.setTargetAtTime(0, t + 0.004, d / 4); o.connect(g); g.connect(this.sOut); o.start(t); o.stop(t + d * 1.5); }); });
    },
    ui() { this.clip("slide", 0.35, 1.25); },
    grab() { this.clip("grab" + (1 + (Math.random() * 2 | 0)), 0.45, 1.1); },
    keep(on) { this.clip("die" + (1 + (Math.random() * 4 | 0)), 0.4, on ? 1.12 : 0.9, on ? 0 : 2400); },
    record(points) { this.clip("card", 0.8); if (points >= 20) this.bell([72, 76, 79], 0.07, 0.12); else if (points > 0) this.bell([72, 76], 0.07, 0.1, 0.6); else this.bell([60, 56], 0.13, 0.1, 0.6); },
    combo() { this.bell([76, 81], 0.08, 0.13, 0.8); },
    bonus() { this.clip("chips", 0.8); this.bell([72, 76, 79, 84], 0.09, 0.17); },
    yacht() { this.clip("chips", 0.9); this.bell([67, 72, 76, 79, 84, 88, 91], 0.085, 0.2, 1.6); setTimeout(() => this.bell([72, 79, 84, 88], 0.012, 0.13, 2.2), 720); },
    win() { this.bell([72, 72, 72, 77, 81, 84], 0.13, 0.18, 1.2); },
    lose() { this.bell([72, 68, 65, 60], 0.18, 0.13, 1.2); },
    TRACKS, player
  };
  document.addEventListener("visibilitychange", () => { if (A.ctx) document.hidden ? A.ctx.suspend() : A.ctx.resume(); });
  window.Sound = A;
})();
