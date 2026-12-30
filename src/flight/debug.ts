// The development panel and the arrows of the forces on the ship. Toggle: the key left of 1 (Backquote), or ?flightdebug.

import type { FlightDynamics } from './FlightDynamics.ts';
import { COLOURS } from './FlightTelemetry.ts';
import type { Vec3 } from './types.ts';

type Project = (point: Vec3) => [number, number] | null;

export function createFlightDebug() {
  let panel: ReturnType<typeof make> | null = null,
    on = new URLSearchParams(location.search).has('flightdebug');
  const make = () => {
    const box = document.createElement('pre');
    box.setAttribute('translate', 'no');
    box.id = 'flightdebug';
    box.style.cssText =
      'position:fixed;left:8px;top:30%;margin:0;padding:8px;font:11px/1.4 monospace;color:#fff;background:#000a;border-radius:6px;z-index:20;pointer-events:none';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:19';
    document.body.append(svg, box);
    return { box, svg };
  };
  return {
    toggle() {
      on = !on;
    },
    get on() {
      return on;
    },
    /** flight: the FlightDynamics or null. project([x, y, z] from the ship, in the game's axes) -> [x, y] on screen or null. */
    update(flight: FlightDynamics | null, project: Project) {
      const show = on && !!flight;
      if (!panel) {
        if (!show) return;
        panel = make();
      }
      const { box, svg } = panel;
      box.hidden = !show;
      svg.style.display = show ? '' : 'none';
      if (!show || !flight) return;
      const t = flight.telemetry(),
        n = (v: number, d = 0) => (Number.isFinite(v) ? v.toFixed(d) : '-');
      box.textContent = [
        `speed ${n(t.speed, 1)} m/s  vertical ${n(t.verticalSpeed, 1)}`,
        `altitude ${n(t.altitude)} m  agl ${n(t.agl, 1)}`,
        `mach ${n(t.mach, 2)} ${t.regime}  q ${n(t.q)} Pa`,
        `aoa ${n(t.aoa * 57.3, 1)}  slip ${n(t.sideslip * 57.3, 1)}  stall ${n(t.stall, 2)}`,
        `lift ${n(t.lift / 1000)}  drag ${n(t.drag / 1000)} kN`,
        `thrust ${n(t.thrust / 1000)}  weight ${n(t.weight / 1000)} kN`,
        `throttle ${n(flight.controller.throttle, 2)}  g ${n(t.g, 2)}`,
        `mass ${n(t.mass / 1000, 1)} t  fuel ${n(t.fuel / 1000, 1)} t`,
        `ground ${t.onGround}  gear ${flight.controller.gearDown}  guide ${flight.controller.guide?.type ?? '-'}`,
      ].join('\n');
      const from = project([0, 0, 0]);
      let lines = '';
      if (from)
        for (const [name, v] of Object.entries(flight.vectors(14))) {
          const to = project(v);
          if (to)
            lines += `<line x1="${from[0]}" y1="${from[1]}" x2="${to[0]}" y2="${to[1]}" stroke="${COLOURS[name]}" stroke-width="2.5"/><text x="${to[0]}" y="${to[1]}" fill="${COLOURS[name]}" font="11px monospace">${name}</text>`;
        }
      svg.innerHTML = lines;
      svg.setAttribute('translate', 'no');
    },
  };
}
