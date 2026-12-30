// The ships you can choose in the hangar, and how the two ways of flying change them. Numbers only, no Babylon, so Node can test it.
// Every ship stands equally high on its gear (DIM.gear), so that landing, boarding and the walls of a city work the same for all.
// accel, top, turn, brake: times what the Atlas does. armour: how much damage it takes, less is tougher.
// eye: the pilot's eyes. chase: the camera behind. wheels: where legs stand in the way of someone walking, [x, z, radius].
import type { ShipTraits } from '../flight/types.ts';
import { DIM, WHEELS } from './shipLayout.ts';
import type { Leg, Vec3 } from './types.ts';

export interface ShipChoice extends ShipTraits {
  name: string;
  about: string;
  armour: number;
  eye: Vec3;
  chase: Vec3;
  wheels: Leg[];
}

const legs = (list: [number, number, number][]): Leg[] => list.map(([x, z, r]) => ({ at: [x, -DIM.gear, z], r }));
export const FLEET: ShipChoice[] = [
  {
    id: 'atlas',
    name: 'Atlas',
    about: 'Large spaceplane. Good at everything.',
    accel: 1,
    top: 1,
    turn: 1,
    brake: 1,
    armour: 1,
    eye: DIM.eye,
    chase: DIM.chase,
    wheels: WHEELS,
  },
  {
    id: 'comet',
    name: 'Comet',
    about: 'The first ship of the game. Light and lively.',
    accel: 1.25,
    top: 1.1,
    turn: 1.3,
    brake: 1.2,
    armour: 1.15,
    eye: [0, 2.75, 4.6],
    chase: [0, 8.5, -36],
    wheels: legs([
      [0, 5.5, 0.85],
      [-4, -4.2, 0.85],
      [4, -4.2, 0.85],
    ]),
  },
  {
    id: 'meridian',
    name: 'Meridian',
    about: 'Explorer for the deep sky. Slow to turn, the fastest of all in the end.',
    accel: 0.8,
    top: 1.8,
    turn: 0.75,
    brake: 0.8,
    armour: 0.9,
    eye: [0, 2.1, 13.4],
    chase: [0, 12, -48],
    wheels: legs([
      [0, 10.5, 0.7],
      [-3.6, -6.5, 0.7],
      [3.6, -6.5, 0.7],
    ]),
  },
  {
    id: 'wasp',
    name: 'Wasp',
    about: 'Racer. Quick, sharp and thin-skinned.',
    accel: 1.7,
    top: 1.35,
    turn: 1.5,
    brake: 1.4,
    armour: 1.5,
    eye: [0, 1.95, 4.4],
    chase: [0, 7.5, -36],
    wheels: legs([
      [0, 8, 0.6],
      [-2.6, -5.5, 0.6],
      [2.6, -5.5, 0.6],
    ]),
  },
  {
    id: 'mule',
    name: 'Mule',
    about: 'Cargo hauler. Slow, and hard to break.',
    accel: 0.7,
    top: 0.8,
    turn: 0.7,
    brake: 1.1,
    armour: 0.45,
    eye: [0, 2.9, 12.6],
    chase: [0, 12, -44],
    wheels: legs([
      [-2.6, 8.5, 0.8],
      [2.6, 8.5, 0.8],
      [-3.4, -7, 0.8],
      [3.4, -7, 0.8],
    ]),
  },
];
export const shipOf = (id: string) => FLEET.find((s) => s.id === id) ?? FLEET[0];
