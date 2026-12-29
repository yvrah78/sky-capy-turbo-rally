import type { PilotId } from './types.js';

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;

export const MAX_PLAYERS_PER_ROOM = 8;
export const MIN_RACERS_WITH_BOTS = 6;
export const MAX_ACTIVE_ROOMS = 100;
export const MAX_WS_PAYLOAD_BYTES = 4096;
export const MAX_DISPLAY_NAME_LENGTH = 16;

export const TICK_RATE_HZ = 20;
export const TICK_DT = 1 / TICK_RATE_HZ;

export const TOTAL_LAPS = 3;
export const COUNTDOWN_SECONDS = 3;

// Track physical dimensions
export const TRACK_HALF_WIDTH = 18;
export const TRACK_SOFT_WALL = 15.2;
export const TRACK_MIN_ALTITUDE = 1.6;
export const TRACK_MAX_ALTITUDE = 10.2;
export const TRACK_CRUISE_ALTITUDE = 2.9;

// Racer kinematics
export const BASE_CRUISE_SPEED = 66;
export const MAX_NORMAL_SPEED = 78;
export const BOOST_SPEED_BONUS = 28;
export const PEPPER_SPEED_BONUS = 44;
export const MIN_STUN_SPEED = 24;
export const MAX_LATERAL_SPEED = 32;
export const MAX_ALTITUDE_SPEED = 14;

export const MAX_SHIELDS = 3;
export const ROLL_DURATION = 0.68; // generous iPhone dodge window (was 0.52)
export const ROLL_COOLDOWN = 1.15; // snappier re-roll (was 1.35)
export const FIRE_COOLDOWN = 0.24;
export const CRATE_RESPAWN_SEC = 5.5;
export const PINATA_RESPAWN_SEC = 10.5;

export interface PilotDefinition {
  id: PilotId;
  name: string;
  speciesEn: string;
  speciesEs: string;
  taglineEn: string;
  taglineEs: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  kartHex: number;
  trimHex: number;
  glowHex: number;
}

export const PILOT_IDS: readonly PilotId[] = ['capy', 'axol', 'tuco', 'shiba'] as const;

export const PILOTS: Record<PilotId, PilotDefinition> = {
  capy: {
    id: 'capy',
    name: 'Capy',
    speciesEn: 'Capybara',
    speciesEs: 'Capibara',
    taglineEn: 'Chill Goggles • Coral Glider',
    taglineEs: 'Gafas Relax • Planeador Coral',
    primaryColor: '#ff7043',
    secondaryColor: '#ffca28',
    accentColor: '#fff3e0',
    kartHex: 0xff7043,
    trimHex: 0xffb74d,
    glowHex: 0xffe082,
  },
  axol: {
    id: 'axol',
    name: 'Axol',
    speciesEn: 'Axolotl',
    speciesEs: 'Ajolote',
    taglineEn: 'Glowing Gills • Neon Skimmer',
    taglineEs: 'Branquias Neón • Deslizador',
    primaryColor: '#00e5cc',
    secondaryColor: '#ff66b2',
    accentColor: '#e0fffb',
    kartHex: 0x00d9c0,
    trimHex: 0xff66b2,
    glowHex: 0x64ffda,
  },
  tuco: {
    id: 'tuco',
    name: 'Tuco',
    speciesEn: 'Toucan',
    speciesEs: 'Tucán',
    taglineEn: 'Beak Crest • Jungle Jet',
    taglineEs: 'Cresta Pico • Jet Tropical',
    primaryColor: '#ffd54f',
    secondaryColor: '#10b981',
    accentColor: '#ff6d00',
    kartHex: 0xffca28,
    trimHex: 0x10b981,
    glowHex: 0xa7f3d0,
  },
  shiba: {
    id: 'shiba',
    name: 'Shiba',
    speciesEn: 'Shiba Inu',
    speciesEs: 'Shiba Inu',
    taglineEn: 'Bouncy Ears • Sky Dart',
    taglineEs: 'Orejas Ágiles • Dardo Azul',
    primaryColor: '#38bdf8',
    secondaryColor: '#f8fafc',
    accentColor: '#f59e0b',
    kartHex: 0x38bdf8,
    trimHex: 0xf8fafc,
    glowHex: 0x7dd3fc,
  },
};

// 3-tier drift turbo: mini (blue) -> super (gold) -> ultra (violet) charge thresholds in seconds
export const DRIFT_TIER1_CHARGE_SEC = 0.45;
export const DRIFT_TIER2_CHARGE_SEC = 1.15;
export const DRIFT_TIER3_CHARGE_SEC = 2.05;
export const DRIFT_CHARGE_MAX_SEC = 3.2;
/** Boost seconds granted on drift release, indexed by tier 0..3. */
export const DRIFT_BOOST_SECONDS: readonly number[] = [0, 0.7, 1.3, 2.0];
/** Boost-energy granted on drift release, indexed by tier 0..3. */
export const DRIFT_BOOST_ENERGY: readonly number[] = [0, 10, 20, 32];
/** Extra drift charge multiplier while counter-steering (wiggle) during a drift. */
export const DRIFT_COUNTERSTEER_BONUS = 0.3;

// Ring combo chain
export const RING_COMBO_WINDOW_SEC = 4.8;
export const RING_COMBO_MAX = 6;
export const RING_COMBO_SPEED_PER = 2.6;
export const RING_COMBO_SPEED_CAP = 15;

// Comeback tuning
export const PEPPER_DURATION_SEC = 2.7;
export const PEPPER_COMEBACK_DURATION_SEC = 3.6;
export const COCONUT_HOMING_GAIN = 6.5;
export const COCONUT_COMEBACK_HOMING_GAIN = 8.5;

// Kart bumping
export const BUMP_RADIUS = 3.4;
export const BUMP_S_WINDOW = 4.2;

// AI rubber-banding (subtle, fair, bounded)
export const BOT_RUBBERBAND_MAX_BONUS = 9;
export const BOT_RUBBERBAND_MAX_PENALTY = 7;

export type BotPersonality = 'ace' | 'drifter' | 'brawler' | 'ringchaser' | 'trickster' | 'cruiser' | 'rookie';

export const BOT_ROSTER: readonly {
  name: string;
  pilot: PilotId;
  personality?: BotPersonality;
  pace?: number;
}[] = [
  { name: 'Breeze', pilot: 'axol', personality: 'cruiser', pace: 1.0 },
  { name: 'Mango', pilot: 'tuco', personality: 'brawler', pace: 1.01 },
  { name: 'Mochi', pilot: 'shiba', personality: 'drifter', pace: 1.0 },
  { name: 'Yuzu', pilot: 'capy', personality: 'ringchaser', pace: 1.0 },
  { name: 'Koi', pilot: 'axol', personality: 'trickster', pace: 0.99 },
  { name: 'Samba', pilot: 'tuco', personality: 'ace', pace: 1.02 },
  { name: 'Pochi', pilot: 'shiba', personality: 'rookie', pace: 0.97 },
];

// ---------------------------------------------------------------------------
// v22 catch-up & start clarity
// ---------------------------------------------------------------------------
/** Seconds after GO during which karts pass through each other (start-collision grace). */
export const START_GHOST_SEC = 4;
/** Grid row spacing (m) and column offset (m) for a cleaner staggered start. */
export const START_GRID_ROW_GAP = 9;
export const START_GRID_COL_OFFSET = 5.6;

export const RUBBERBAND_TRAIL_GAP_START = 70;
export const RUBBERBAND_TRAIL_MAX_BONUS = 8;
export const RUBBERBAND_LEAD_GAP_START = 120;
export const RUBBERBAND_LEAD_MAX_PENALTY = 4;

export const SLIPSTREAM_MIN_GAP = 5;
export const SLIPSTREAM_MAX_GAP = 30;
export const SLIPSTREAM_LATERAL = 4.5;
export const SLIPSTREAM_SPEED_BONUS = 6;
export const SLIPSTREAM_TRAIL_BONUS = 4;

export const RECOVERY_SLOW_SPEED = 30;
export const RECOVERY_SLOW_TIME_SEC = 1.6;
export const RECOVERY_WALL_TIME_SEC = 2.2;
export const RECOVERY_BOOST_SEC = 1.1;

export const HAZARD_SPEED_FACTOR = 0.7;
export const HAZARD_HIT_COOLDOWN_SEC = 1.8;
