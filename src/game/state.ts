// What changes while you play and is written by more than one part of the game.
import type { Trains as TrainsType } from '#city/trains.ts';
import { Quaternion, Vector3 } from '#core/babylon.ts';
import type { AnyMesh, Body, FoundItem, GameOptions, Ride, Stop, Target } from '#game/types.ts';
import type { ShipChoice } from '#ship/fleet.ts';
import { shipOf } from '#ship/fleet.ts';
import type { Finder } from '#ui/finder.ts';

export type GameState = {
  origin: [string, number, number, boolean?];
  mx: number;
  my: number;
  shakeAmt: number;
  camQ: Quaternion;
  blend: number;
  bodies: Body[];
  sysId: number;
  camAbs: Vector3;
  target: Target | undefined;
  warp: number;
  mode: string;
  cockpit: boolean;
  // While you ride, your place is counted inside the carriage: `x` to the right, `z` forward, `yaw` is where you look.
  ride: Ride | null;
  // how far back the camera may go, and what is hidden when it has no room
  carQ: Quaternion | null;
  nearNow: string;
  unseen: AnyMesh[];
  skyWait: number;
  unsure: boolean;
  drawnMark: string | null;
  doorNow: ReturnType<TrainsType['door']> | null;
  stopNow: Stop | null;
  helpUntil: number;
  seenEclipse: string;
  eyes: Body | null;
  // seconds inside a building that arrived late, on top of you
  hidden: number;
  // A graphics card that is too full, too busy, or a computer that slept, throws away everything that was drawn. The page then stays black for ever, so the game starts again at the same place, with less detail if it happens often.
  whereTo: () => [string, number, number, boolean] | null;
  wasSet: Partial<GameOptions>;
  playedOn: number;
  dive: { t: number } | null;
  playing: boolean;
  view: string;
  pausedAt: number;
  /** What the ship in use is like: how it flies, where the pilot sits (fleet.js). */
  craftNow: ShipChoice;
  listedAt: number;
  finder: Finder<FoundItem> | null;
  started: boolean;
  going: [string, number, number, boolean?] | null;
  opened: boolean;
  openedAt: number;
};

export const state: GameState = {
  origin: ['', 0, 0],
  mx: 0,
  my: 0,
  shakeAmt: 0,
  camQ: new Quaternion(),
  blend: 1,
  bodies: [],
  sysId: 0,
  camAbs: Vector3.Zero(),
  target: undefined,
  warp: 0,
  mode: 'foot',
  cockpit: false,
  ride: null,
  carQ: null,
  nearNow: '',
  unseen: [],
  skyWait: 0,
  unsure: false,
  drawnMark: null,
  doorNow: null,
  stopNow: null,
  helpUntil: 0,
  seenEclipse: '',
  eyes: null,
  hidden: 0,
  whereTo: (): [string, number, number, boolean] | null => null,
  wasSet: {},
  playedOn: 0,
  dive: null,
  playing: false,
  view: 'ground',
  pausedAt: 0,
  craftNow: shipOf('atlas'),
  listedAt: 0,
  finder: null,
  started: false,
  going: null,
  opened: false,
  openedAt: 0,
};
