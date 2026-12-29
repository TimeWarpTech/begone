// What waits past the edge of everything.
import { tr } from './i18n.js';
const SIGNS = 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン0123456789Z=*+<>'.split('');
/** Fills the screen with falling signs, shows the lines one by one, and calls `done`. */
export function leaveMatrix(lines, done) {
  const box = document.createElement('div'), c = document.createElement('canvas'), t = document.createElement('p'); box.id = 'matrix'; box.translate = false; lines = lines.map((l) => tr(l)); box.append(c, t); document.body.append(box); const g = c.getContext('2d'), S = 16, W = c.width = innerWidth, H = c.height = innerHeight, drops = Array.from({ length: Math.ceil(W / S) }, () => -Math.random() * 60), start = performance.now(), calm = matchMedia('(prefers-reduced-motion: reduce)').matches; let last = 0, over = false;
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.font = `700 ${S}px monospace`;
  const end = () => { if (over) return; over = true; removeEventListener('keydown', skip); done(); box.classList.add('off'); setTimeout(() => box.remove(), 1200); }, skip = () => { if (performance.now() - start > 2500) end(); }; addEventListener('keydown', skip); box.addEventListener('pointerdown', skip);
  const tick = (n) => {
    if (over) return; const k = (n - start) / 1000; if (n - last > (calm ? 220 : 50)) { last = n; g.fillStyle = 'rgba(0,0,0,.09)'; g.fillRect(0, 0, W, H); drops.forEach((y, i) => { const s = SIGNS[Math.floor(Math.random() * SIGNS.length)]; g.fillStyle = '#062'; g.fillText(SIGNS[(i * 7 + Math.floor(y)) % SIGNS.length] ?? '0', i * S, (y - 1) * S); g.fillStyle = Math.random() < 0.3 ? '#dfffe6' : '#22e25a'; g.fillText(s, i * S, y * S); drops[i] = y * S > H && Math.random() > 0.96 ? 0 : y + 1; }); }
    const i = Math.min(lines.length - 1, Math.floor((k - 2) / 3.4)); if (i >= 0) { const s = lines[i]; t.textContent = s.slice(0, Math.floor((k - 2 - i * 3.4) * 22)); } if (k > 2 + lines.length * 3.4) end(); else requestAnimationFrame(tick);
  }; requestAnimationFrame(tick);
}
