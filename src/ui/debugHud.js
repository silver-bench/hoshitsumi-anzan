// F1 または ?debug=1 で切り替える計測表示
export function createDebugHud(root, getStats) {
  const el = document.createElement('pre');
  el.className = 'hud';
  el.id = 'debug-hud';
  el.hidden = new URLSearchParams(location.search).get('debug') !== '1';
  root.append(el);
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'F1') return;
    e.preventDefault(); // ブラウザのヘルプを開かせない
    el.hidden = !el.hidden;
  });
  let frames = 0;
  let time = 0;
  return (rawDt) => {
    frames += 1;
    time += rawDt;
    if (time < 0.5) return;
    if (!el.hidden) {
      const s = getStats();
      el.textContent = `FPS ${(frames / time).toFixed(1)}\nDraw ${s.calls}\nTris ${s.triangles.toLocaleString('en-US')}\n${s.width}x${s.height} @${s.ratio.toFixed(2)}`;
    }
    frames = 0;
    time = 0;
  };
}
