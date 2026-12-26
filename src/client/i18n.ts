import type { ItemId } from '../shared/types.js';

export type Lang = 'en' | 'es';

export interface Strings {
  subtitle: string;
  callsign: string;
  callsignPlaceholder: string;
  choosePilot: string;
  quickPlay: string;
  createRoom: string;
  joinByCode: string;
  joinBtn: string;
  roomCodePlaceholder: string;
  inviteHint: string;
  roomLabel: string;
  copyInvite: string;
  copied: string;
  rosterTitle: string;
  botsFillHint: string;
  hostTag: string;
  readyTag: string;
  waitingTag: string;
  markReady: string;
  unready: string;
  startRace: string;
  waitingForHost: string;
  leaveRoom: string;
  lap: string;
  overdrive: string;
  rollReady: string;
  incomingAlert: string;
  ringChain: string;
  noItem: string;
  rollingItem: string;
  controlsShort: string;
  connectingBanner: string;
  reconnectingBanner: string;
  podiumTitle: string;
  colRank: string;
  colPilot: string;
  colTime: string;
  colHits: string;
  colRings: string;
  colDeflects: string;
  rematch: string;
  backToLobby: string;
  muteOn: string;
  muteOff: string;
  items: Record<ItemId, string>;
  toastDeflect: string;
  toastPinata: string;
  toastFinalLap: string;
  toastGo: string;
  // Workstream C additions (iPhone UX polish)
  shareInvite: string;
  shareTitle: string;
  shareText: string;
  copyShort: string;
  codeInvalid: string;
  copiedToast: string;
  touchControls: string;
  btnRoll: string;
  btnItem: string;
  btnDrift: string;
  btnFire: string;
  driftLabel: string;
  driftTier1: string;
  driftTier2: string;
  driftTier3: string;
  boostCallout: string;
  lapCallout: string;
  yourResult: string;
  youTag: string;
  rollCooling: string;
  controlsTouch: string;
  rollReadyTouch: string;
  incomingAlertTouch: string;
  noItemShort: string;
  itemTapHint: string;
}

export const I18N: Record<Lang, Strings> = {
  en: {
    subtitle: 'TURBO RALLY • SKY ARCHIPELAGO',
    callsign: 'Pilot Callsign',
    callsignPlaceholder: 'Your name (max 16)',
    choosePilot: 'Choose Your Squad Pilot',
    quickPlay: 'Quick Play (Solo vs Bots)',
    createRoom: 'Create Online Room',
    joinByCode: 'Join Room by Code',
    joinBtn: 'Join',
    roomCodePlaceholder: '6-CHAR CODE',
    inviteHint: 'Invite link detected! Pick your pilot & jump in.',
    roomLabel: 'ROOM',
    copyInvite: 'Copy Invite Link',
    copied: 'Link Copied!',
    rosterTitle: 'Flight Roster',
    botsFillHint: 'AI Bot pilots automatically fill remaining grid slots up to 6 racers.',
    hostTag: 'HOST',
    readyTag: 'READY',
    waitingTag: 'WAITING',
    markReady: 'Ready Up',
    unready: 'Cancel Ready',
    startRace: 'Start Race!',
    waitingForHost: 'Waiting for host to launch...',
    leaveRoom: 'Leave',
    lap: 'LAP',
    overdrive: 'OVERDRIVE',
    rollReady: 'ROLL READY [Q/E]',
    incomingAlert: 'INCOMING COCONUT! BARREL ROLL [Q/E]!',
    ringChain: 'RING CHAIN',
    noItem: 'FLY THROUGH ? CRATE',
    rollingItem: 'ROULETTE...',
    controlsShort: 'WASD/Arrows Steer+Alt • Space Fire • Q/E Roll • Shift Drift • F Item',
    connectingBanner: 'Connecting to Sky Server (free-tier cold start can take ~30s)...',
    reconnectingBanner: 'Connection hiccup — waking up server & reconnecting...',
    podiumTitle: 'SKY ARCHIPELAGO PODIUM',
    colRank: 'POS',
    colPilot: 'PILOT',
    colTime: 'TIME',
    colHits: 'HITS',
    colRings: 'RINGS',
    colDeflects: 'DEFLECTS',
    rematch: 'Play Again / Rematch',
    backToLobby: 'Back to Showroom',
    muteOn: 'Sound Off',
    muteOff: 'Sound On',
    items: {
      coconut: 'Comet Coconut',
      pepper: 'Turbo Pepper',
      shield: 'Bubble Shield',
      jam: 'Sticky Jam Cloud',
    },
    toastDeflect: 'BARREL ROLL DEFLECT!',
    toastPinata: 'PIÑATA CONFETTI BOOST!',
    toastFinalLap: 'FINAL LAP!',
    toastGo: 'GO!!',
    shareInvite: 'Share Invite',
    shareTitle: 'SKY CAPY: TURBO RALLY',
    shareText: 'Race me in the sky? 🌤️ Room {CODE} is open in SKY CAPY: TURBO RALLY. Tap to join:',
    copyShort: 'Copy',
    codeInvalid: 'Enter a valid 6-character room code.',
    copiedToast: 'Invite link copied! Send it to your crew.',
    touchControls: 'Left thumb steers • Right thumb: FIRE, DRIFT, ROLL, ITEM',
    btnRoll: 'ROLL',
    btnItem: 'ITEM',
    btnDrift: 'DRIFT',
    btnFire: 'FIRE',
    driftLabel: 'DRIFT',
    driftTier1: 'DRIFT!',
    driftTier2: 'SUPER DRIFT!',
    driftTier3: 'ULTRA DRIFT!',
    boostCallout: 'BOOST!',
    lapCallout: 'LAP',
    yourResult: 'You finished',
    youTag: 'YOU',
    rollCooling: 'ROLL',
    controlsTouch: 'Joystick Steer • FIRE Shoot • DRIFT Hold • ROLL Dodge • ITEM Use',
    rollReadyTouch: 'ROLL READY',
    incomingAlertTouch: 'INCOMING! TAP ROLL!',
    noItemShort: 'CRATE ?',
    itemTapHint: 'TAP',
  },
  es: {
    subtitle: 'TURBO RALLY • ARCHIPIÉLAGO CELESTE',
    callsign: 'Apodo de Piloto',
    callsignPlaceholder: 'Tu nombre (máx. 16)',
    choosePilot: 'Elige tu Piloto',
    quickPlay: 'Partida Rápida (Solo vs Bots)',
    createRoom: 'Crear Sala Online',
    joinByCode: 'Unirse con Código',
    joinBtn: 'Entrar',
    roomCodePlaceholder: 'CÓDIGO DE 6',
    inviteHint: '¡Invitación detectada! Elige piloto y únete.',
    roomLabel: 'SALA',
    copyInvite: 'Copiar Enlace',
    copied: '¡Enlace Copiado!',
    rosterTitle: 'Escuadrón en Sala',
    botsFillHint: 'Pilotos Bot IA completan la parrilla automáticamente hasta 6 corredores.',
    hostTag: 'ANFITRIÓN',
    readyTag: 'LISTO',
    waitingTag: 'ESPERANDO',
    markReady: '¡Estoy Listo!',
    unready: 'Cancelar Listo',
    startRace: '¡Iniciar Carrera!',
    waitingForHost: 'Esperando al anfitrión...',
    leaveRoom: 'Salir',
    lap: 'VUELTA',
    overdrive: 'TURBO',
    rollReady: 'GIRO LISTO [Q/E]',
    incomingAlert: '¡COCO EN CAMINO! ¡GIRO TONEL [Q/E]!',
    ringChain: 'RACHA DE AROS',
    noItem: 'ATRAVIESA LA CAJA ?',
    rollingItem: 'RULETA...',
    controlsShort: 'WASD/Flechas Volar • Espacio Disparo • Q/E Giro • Shift Derrape • F Objeto',
    connectingBanner: 'Conectando al servidor (el inicio en frío puede tardar ~30 s)...',
    reconnectingBanner: 'Reconectando con el servidor...',
    podiumTitle: 'PODIO DEL ARCHIPIÉLAGO',
    colRank: 'POS',
    colPilot: 'PILOTO',
    colTime: 'TIEMPO',
    colHits: 'IMPACTOS',
    colRings: 'AROS',
    colDeflects: 'DESVÍOS',
    rematch: 'Revancha / Jugar Otra Vez',
    backToLobby: 'Volver al Hangar',
    muteOn: 'Sonido Apagado',
    muteOff: 'Sonido Encendido',
    items: {
      coconut: 'Coco Cometa',
      pepper: 'Chile Turbo',
      shield: 'Escudo Burbuja',
      jam: 'Nube de Mermelada',
    },
    toastDeflect: '¡DESVÍO CON GIRO TONEL!',
    toastPinata: '¡PIÑATA CONFETI TURBO!',
    toastFinalLap: '¡ÚLTIMA VUELTA!',
    toastGo: '¡YA!',
    shareInvite: 'Compartir Invitación',
    shareTitle: 'SKY CAPY: TURBO RALLY',
    shareText: '¿Corremos en el cielo? 🌤️ La sala {CODE} está abierta en SKY CAPY: TURBO RALLY. Toca para unirte:',
    copyShort: 'Copiar',
    codeInvalid: 'Escribe un código de sala válido de 6 caracteres.',
    copiedToast: '¡Enlace copiado! Mándaselo a tu escuadrón.',
    touchControls: 'Pulgar izquierdo dirige • Pulgar derecho: DISPARO, DERRAPE, GIRO, OBJETO',
    btnRoll: 'GIRO',
    btnItem: 'OBJETO',
    btnDrift: 'DERRAPE',
    btnFire: 'DISPARO',
    driftLabel: 'DERRAPE',
    driftTier1: '¡DERRAPE!',
    driftTier2: '¡SUPERDERRAPE!',
    driftTier3: '¡ULTRADERRAPE!',
    boostCallout: '¡TURBO!',
    lapCallout: 'VUELTA',
    yourResult: 'Terminaste',
    youTag: 'TÚ',
    rollCooling: 'GIRO',
    controlsTouch: 'Joystick Dirigir • DISPARO Tirar • DERRAPE Mantener • GIRO Esquivar • OBJETO Usar',
    rollReadyTouch: 'GIRO LISTO',
    incomingAlertTouch: '¡COCO! ¡TOCA GIRO!',
    noItemShort: 'CAJA ?',
    itemTapHint: 'TOCA',
  },
};

export function formatOrdinal(rank: number, lang: Lang): string {
  if (lang === 'es') return `${rank}º`;
  const mod100 = rank % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${rank}th`;
  switch (rank % 10) {
    case 1:
      return `${rank}st`;
    case 2:
      return `${rank}nd`;
    case 3:
      return `${rank}rd`;
    default:
      return `${rank}th`;
  }
}

export function formatTimeMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '--:--.--';
  const totalSec = Math.max(0, ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const hundredths = Math.floor((ms % 1000) / 10);
  return `${mins}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Safe localStorage helpers (never throw: private mode / blocked storage)
// ---------------------------------------------------------------------------
export const PREF_KEYS = {
  lang: 'skycapy.lang',
  muted: 'skycapy.muted',
  callsign: 'skycapy.callsign',
} as const;

export function readPref(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writePref(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // storage unavailable — ignore
  }
}

/** Stored language, else browser language (es* -> ES), else EN. */
export function detectInitialLang(): Lang {
  const stored = readPref(PREF_KEYS.lang);
  if (stored === 'en' || stored === 'es') return stored;
  try {
    const nav = (navigator.language || '').toLowerCase();
    if (nav.startsWith('es')) return 'es';
  } catch {
    // ignore
  }
  return 'en';
}
