export type PilotId = 'capy' | 'axol' | 'tuco' | 'shiba';

export type ItemId = 'coconut' | 'pepper' | 'shield' | 'jam';

export type RoomPhase = 'lobby' | 'countdown' | 'racing' | 'finished';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface TrackFrame {
  s: number;
  pos: Vec3;
  tangent: Vec3;
  right: Vec3;
  up: Vec3;
  curvature: number;
}

export interface TrackRing {
  id: number;
  s: number;
  lateral: number;
  altitude: number;
  radius: number;
}

export interface TrackBoostPad {
  id: number;
  s: number;
  lateral: number;
  width: number;
  length: number;
}

export interface TrackCrate {
  id: number;
  s: number;
  lateral: number;
  altitude: number;
}

export interface TrackPinata {
  id: number;
  s: number;
  lateral: number;
  altitude: number;
  colorIndex: number;
}

export interface TrackArch {
  id: number;
  s: number;
  hue: number;
}

export interface TrackIsland {
  id: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  hasWindmill: boolean;
  hasMonolith: boolean;
  treeCount: number;
  seed: number;
}

export interface PlayerInput {
  seq: number;
  steer: number; // -1 (left) .. 1 (right)
  pitch: number; // -1 (dive) .. 1 (climb)
  drift: boolean;
  fire: boolean;
  roll: boolean;
  useItem: boolean;
}

export interface RacerStats {
  hits: number;
  rings: number;
  deflections: number;
  pinatas: number;
}

export interface RacerState {
  id: string;
  name: string;
  pilot: PilotId;
  isBot: boolean;
  isHost: boolean;
  ready: boolean;
  connected: boolean;

  // Spline-space kinematics
  s: number;
  lateral: number;
  altitude: number;
  latVel: number;
  altVel: number;
  speed: number;
  headingOffset: number; // visual yaw offset
  bankAngle: number; // visual roll angle
  pitchAngle: number; // visual pitch angle

  // Race progress
  lap: number; // 0 before crossing start arch, 1..TOTAL_LAPS during race, TOTAL_LAPS+1 finished
  totalProgress: number;
  rank: number;
  finished: boolean;
  finishTimeMs: number | null;

  // Combat / Arcade state
  shields: number; // 0..MAX_SHIELDS
  boostEnergy: number; // 0..100
  boostTimer: number;
  pepperTimer: number;
  driftDir: number; // -1, 0, 1
  driftCharge: number;
  driftTier: number; // 0 = none, 1 = blue (mini), 2 = gold (super), 3 = violet (ultra)
  rollTimer: number;
  rollDir: number;
  rollCooldown: number;
  fireCooldown: number;
  stunTimer: number;
  jamTimer: number;
  ringCombo: number;
  ringComboTimer: number;

  // Items
  item: ItemId | null;
  pendingItem: ItemId | null;
  itemRouletteTimer: number;
  incomingLock: boolean;

  stats: RacerStats;
  /** Server-internal: this racer's current item/coconut was granted as a trailing comeback. */
  comebackItem?: boolean;
}

export interface ProjectileState {
  id: string;
  kind: 'bolt' | 'coconut';
  ownerId: string;
  targetId: string | null;
  s: number;
  lateral: number;
  altitude: number;
  speed: number;
  ttl: number;
  deflected: boolean;
  /** Optional internal-grade homing strength (comeback coconuts home harder). */
  homingGain?: number;
}

export interface HazardState {
  id: string;
  kind: 'jam';
  ownerId: string;
  s: number;
  lateral: number;
  altitude: number;
  radius: number;
  ttl: number;
}

export type GameEventKind =
  | 'fire'
  | 'roll'
  | 'ring'
  | 'pad'
  | 'crate'
  | 'item_ready'
  | 'coconut_launch'
  | 'pepper'
  | 'shield_wave'
  | 'jam_drop'
  | 'jam_hit'
  | 'hit'
  | 'deflect'
  | 'pinata'
  | 'drift_boost'
  | 'lap'
  | 'finish'
  | 'countdown'
  | 'recover'
  | 'hazard';

export interface GameEvent {
  id: number;
  kind: GameEventKind;
  racerId?: string;
  targetId?: string;
  s?: number;
  lateral?: number;
  altitude?: number;
  value?: number;
  item?: ItemId;
}

export interface RosterEntry {
  id: string;
  name: string;
  pilot: PilotId;
  isHost: boolean;
  ready: boolean;
  isBot: boolean;
}

export interface RoomStatePayload {
  code: string;
  /** v22: world chosen by the host (synced to everyone in the room). */
  worldId?: import('./worlds.js').WorldId;
  phase: RoomPhase;
  hostId: string;
  maxPlayers: number;
  players: RosterEntry[];
  countdownSec: number;
}

export interface SnapshotRacer {
  id: string;
  name: string;
  pilot: PilotId;
  isBot: boolean;
  s: number;
  lateral: number;
  altitude: number;
  speed: number;
  headingOffset: number;
  bankAngle: number;
  pitchAngle: number;
  lap: number;
  rank: number;
  finished: boolean;
  finishTimeMs: number | null;
  shields: number;
  boostEnergy: number;
  boostTimer: number;
  pepperTimer: number;
  driftDir: number;
  driftTier: number;
  rollTimer: number;
  rollDir: number;
  rollCooldown: number;
  stunTimer: number;
  jamTimer: number;
  ringCombo: number;
  item: ItemId | null;
  itemRouletteTimer: number;
  incomingLock: boolean;
  stats: RacerStats;
  /** Optional: seconds of drift charge accumulated (for HUD charge meters). */
  driftCharge?: number;
  /** Optional: seconds left in the ring-combo chain window. */
  ringComboTimer?: number;
  /** Optional: true while this racer holds a comeback-grade item effect window. */
  comebackActive?: boolean;
  /** Optional: true while riding another racer's slipstream. */
  drafting?: boolean;
}

export interface RaceSnapshotPayload {
  tick: number;
  /** v22: world used for this race. */
  worldId?: import('./worlds.js').WorldId;
  /** v22: true during the start-collision grace window. */
  startGrace?: boolean;
  serverTime: number;
  phase: RoomPhase;
  countdownSec: number;
  raceElapsedMs: number;
  racers: SnapshotRacer[];
  projectiles: ProjectileState[];
  hazards: HazardState[];
  inactiveCrates: number[];
  inactivePinatas: number[];
  events: GameEvent[];
}

// Client -> Server messages
export type ClientMessage =
  | { type: 'create_room'; name: string; pilot: PilotId; quickPlay?: boolean; worldId?: import('./worlds.js').WorldId }
  | { type: 'join_room'; code: string; name: string; pilot: PilotId }
  | { type: 'update_profile'; name?: string; pilot?: PilotId }
  | { type: 'set_ready'; ready: boolean }
  | { type: 'start_race' }
  | { type: 'set_world'; worldId: import('./worlds.js').WorldId }
  | { type: 'rematch' }
  | { type: 'leave_room' }
  | { type: 'input'; input: PlayerInput }
  | { type: 'ping'; t: number };

// Server -> Client messages
export type ServerMessage =
  | { type: 'welcome'; playerId: string }
  | { type: 'room_state'; room: RoomStatePayload }
  | { type: 'snapshot'; snapshot: RaceSnapshotPayload }
  | { type: 'error'; code: string; message: string }
  | { type: 'pong'; t: number; serverTime: number };
