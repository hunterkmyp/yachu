/* 폰에서는 전체화면으로 (웹판). 브라우저는 화면을 한 번 누른 뒤에만 허용하므로, 누를 때마다 풀려 있으면 다시 켠다 */
(function () {
  "use strict";
  const phone = matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 900;
  if (!phone) return;
  const installed = matchMedia("(display-mode: fullscreen), (display-mode: standalone)").matches || navigator.standalone === true;
  const el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen;
  const enter = (e) => {
    if (document.fullscreenElement || document.webkitFullscreenElement) return;
    if (e.target && e.target.closest && e.target.closest("input")) return; // 닉네임 입력 중에는 그대로
    try { const p = req && req.call(el, { navigationUI: "hide" }); if (p) p.catch(() => {}); } catch (err) { /* 지원하지 않는 기기 */ }
  };
  if (req) { addEventListener("pointerup", enter, true); addEventListener("click", enter, true); return; }
  // 아이폰 브라우저: 전체화면 기능이 없어 홈 화면에 추가해야 함
  if (installed) return;
  const tip = document.createElement("button");
  tip.type = "button";
  tip.textContent = "전체화면으로 하려면: 공유 단추 → 홈 화면에 추가 (눌러서 닫기)";
  tip.style.cssText = "position:fixed;left:8px;right:8px;top:calc(env(safe-area-inset-top) + 8px);z-index:50;padding:12px;border-radius:12px;background:#f0c069;color:#2a1b12;font:600 14px/1.4 sans-serif";
  tip.onclick = () => tip.remove();
  document.body.append(tip);
})();
