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
export const ROLL_DURATION = 0.52;
export const ROLL_COOLDOWN = 1.35;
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

export const BOT_ROSTER: readonly { name: string; pilot: PilotId }[] = [
  { name: 'Breeze', pilot: 'axol' },
  { name: 'Mango', pilot: 'tuco' },
  { name: 'Mochi', pilot: 'shiba' },
  { name: 'Yuzu', pilot: 'capy' },
  { name: 'Koi', pilot: 'axol' },
  { name: 'Samba', pilot: 'tuco' },
  { name: 'Pochi', pilot: 'shiba' },
];
