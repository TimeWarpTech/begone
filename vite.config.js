import { machine } from './tools/machine.js';
// Cross-origin isolation lets the terrain workers share one copy of the elevation maps.
const headers = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };
// The live planes come from adsb.lol, which browsers may not ask directly, so the game's server passes the question on. Nothing about the player goes with it.
const drop = ['cookie', 'origin', 'referer', 'user-agent', 'accept-language', 'sec-ch-ua', 'sec-ch-ua-platform', 'sec-ch-ua-mobile', 'authorization'];
const proxy = { '/live/planes': { target: 'https://api.adsb.lol', changeOrigin: true, rewrite: (p) => p.replace('/live/planes', '/v2/point'), configure: (x) => { x.on('proxyReq', (q) => { for (const k of drop) q.removeHeader(k); q.setHeader('user-agent', 'live-map-client/1.0'); }); x.on('proxyRes', (r) => { delete r.headers['set-cookie']; }); } } };
export default { plugins: [machine()], server: { headers, proxy }, preview: { headers, proxy }, build: { chunkSizeWarningLimit: 9000 }, worker: { format: 'es' } };
