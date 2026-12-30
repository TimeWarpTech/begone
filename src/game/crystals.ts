// The crystals, one on each world with ground.
import { Mesh, MeshBuilder, TransformNode, Vector3 } from '#core/babylon.ts';
import { rng } from '#core/noise.ts';
import { scene } from '#game/render.ts';
import type { Crystal } from '#game/types.ts';
import { FWD, look, tangent } from '#game/util.ts';
import { START, systems } from '#game/worlds.ts';
import { mat } from '#world/models.ts';
import { Planet } from '#world/planet.ts';
import { shadeWorlds } from '#world/shade.ts';
import { toWorld } from '#world/turned.ts';

export let crystals: Crystal[];

const GEMS = ['Mercury', 'Venus', 'Earth', 'Moon', 'Mars', 'Ceres', 'Europa', 'Titan', 'Enceladus', 'Triton', 'Pluto'];

export function initCrystals() {
  crystals = [0].flatMap((s) =>
    systems[s]
      .filter((b): b is Planet => b instanceof Planet && GEMS.includes(b.name))
      .sort((a, b) => GEMS.indexOf(a.name) - GEMS.indexOf(b.name))
      .map((p, i): Crystal => {
        const r = rng(400 + s * 50 + i),
          side = tangent(new Vector3(0.4, 1, 0.3), p.sun);
        const near = p.name === 'Earth' ? START : p.sun.scale(0.72).add(side.scale(0.69)).normalize();
        const dir = p.name === 'Earth' ? p.findSpot(near, 3000 / p.R, r, 4) : p.findSpot(near, 0.02, r);
        const node = new TransformNode('crystal', scene);
        node.rotationQuaternion = look(tangent(FWD, dir), dir);
        const gem = MeshBuilder.CreatePolyhedron('gem', { type: 1, size: 0.6 }, scene);
        gem.parent = node;
        gem.scaling.y = 1.6;
        gem.material = mat(scene, 'gem', '#000000', { emit: '#7dffe0' });
        const beam = MeshBuilder.CreateCylinder(
          'beam',
          { height: 1, diameterTop: 1, diameterBottom: 0.3, tessellation: 12, cap: Mesh.NO_CAP },
          scene,
        );
        beam.parent = node;
        beam.material = mat(scene, 'beam', '#000000', { emit: '#4fe8cc', alpha: 0.25 });
        return {
          crystal: true,
          name: 'Crystal',
          R: 0,
          def: { type: 'crystal' },
          sys: s,
          planet: p,
          dir,
          node,
          gem,
          beam,
          r: p.ground(dir).r,
          get pos() {
            return p.pos.add(toWorld(p, this.dir).scale(this.r));
          },
          taken: false,
        };
      }),
  );
  for (const b of [...systems[1], ...systems[0].filter((q) => q.def.type === 'sun' || q.def.type === 'hole')])
    b.still = true; // these do not turn
  shadeWorlds(systems[0]);
}
