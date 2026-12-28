// Cross-origin isolation lets the terrain workers share one copy of the elevation maps.
const headers = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };
export default { server: { headers }, preview: { headers }, build: { chunkSizeWarningLimit: 9000 }, worker: { format: 'es' } };
