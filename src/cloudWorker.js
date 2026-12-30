// Makes the two noise volumes of the clouds once, off the main thread.
import { buildBase, buildDetail } from './cloudMath.js';
onmessage = ({ data: { id, n } }) => { try { const base = buildBase(n), detail = buildDetail(32); postMessage({ id, base, detail }, [base.buffer, detail.buffer]); } catch (e) { postMessage({ id, error: String(e.message) }); } };
