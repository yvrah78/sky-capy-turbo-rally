import { MAX_DISPLAY_NAME_LENGTH, MAX_SHIELDS, PILOT_IDS, PILOTS, TOTAL_LAPS } from '../shared/constants.js';
import { DEFAULT_TRACK, SkyTrack } from '../shared/track.js';
import { DEFAULT_WORLD_ID, WORLDS, WORLD_IDS, getWorldTrack, type WorldId } from '../shared/worlds.js';
import type {
  ItemId,
  PilotId,
  RaceSnapshotPayload,
  RoomStatePayload,
  SnapshotRacer,
} from '../shared/types.js';
import {
  detectInitialLang,
  formatOrdinal,
  formatTimeMs,
  I18N,
  PREF_KEYS,
  readPref,
  writePref,
  type Lang,
} from './i18n.js';
import { hapticTap } from './controls.js';
import type { ConnectionStatus } from './network.js';

export interface RivalMarkerView {
  id: string;
  name: string;
  pilot: PilotId;
  rank: number;
  x: number;
  y: number;
  angle: number;
  offscreen: boolean;
  gapM: number;
  distM: number;
}

export interface UIActions {
  onSelectPilot(pilot: PilotId): void;
  onQuickPlay(name: string, pilot: PilotId, worldId: WorldId): void;
  onCreateRoom(name: string, pilot: PilotId, worldId: WorldId): void;
  onSelectWorld(worldId: WorldId): void;
  onJoinRoom(code: string, name: string, pilot: PilotId): void;
  onToggleReady(ready: boolean): void;
  onStartRace(): void;
  onRematch(): void;
  onLeaveRoom(): void;
  onToggleMute(): boolean;
  onTouchStick(steer: number, pitch: number): void;
  onTouchFire(active: boolean): void;
  onTouchDrift(active: boolean): void;
  onTouchRoll(): void;
  onTouchItem(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const ITEM_SYMBOLS: Record<ItemId, string> = {
  coconut: 'COCO',
  pepper: 'FIRE',
  shield: 'WAVE',
  jam: 'JAM',
};

const ITEM_COLORS: Record<ItemId, string> = {
  coconut: '#ff8a65',
  pepper: '#ff5252',
  shield: '#00f5d4',
  jam: '#c084fc',
};

export class GameUI {
  private readonly root: HTMLElement;
  private readonly actions: UIActions;
  private track: SkyTrack;
  private selectedWorld: WorldId = GameUI.loadWorld();
  private activeWorld: WorldId = DEFAULT_WORLD_ID;

  private lang: Lang = detectInitialLang();
  private muted = readPref(PREF_KEYS.muted) === '1';
  private selectedPilot: PilotId = 'capy';
  private callsign = GameUI.loadCallsign();
  private inviteCodePrefill: string | null = null;
  private localPlayerId: string | null = null;
  private currentRoom: RoomStatePayload | null = null;
  private currentSnapshot: RaceSnapshotPayload | null = null;
  private connStatus: ConnectionStatus = 'connecting';
  private errorMessage: string | null = null;
  private errorTimer: number | null = null;
  private toastTimer: number | null = null;

  // Persistent DOM layers
  private connBanner: HTMLElement;
  private errorToast: HTMLElement;
  private topUtilityBar: HTMLElement;
  private lobbyLayer: HTMLElement;
  private lobbyCard: HTMLElement;
  private hudLayer: HTMLElement;
  private podiumLayer: HTMLElement;

  // HUD live nodes (updated smoothly without rebuilding DOM)
  private hudPosVal!: HTMLElement;
  private hudPosTotal!: HTMLElement;
  private hudLapVal!: HTMLElement;
  private hudLapLabel!: HTMLElement;
  private posCard!: HTMLElement;
  private boostOuter!: HTMLElement;
  private hudDriftPill!: HTMLElement;
  private shareToast!: HTMLElement;
  private shareToastTimer: number | null = null;
  private hudLeaveBtn!: HTMLButtonElement;
  private hudControlsHint!: HTMLElement;
  private touchLabels: { node: HTMLElement; key: 'btnRoll' | 'btnItem' | 'btnDrift' | 'btnFire' }[] = [];
  private lastRank: number | null = null;
  private lastLap: number | null = null;
  private lastBoosting = false;
  private hudComboPill!: HTMLElement;
  private hudCountdown!: HTMLElement;
  private hudIncoming!: HTMLElement;
  private hudEventToast!: HTMLElement;
  private hudRoomBadge!: HTMLButtonElement;
  private hudMuteBtn!: HTMLButtonElement;
  private hudLangBtn!: HTMLButtonElement;
  private hudShieldsRow!: HTMLElement;
  private hudBoostFill!: HTMLElement;
  private hudBoostLabel!: HTMLElement;
  private hudSpeedVal!: HTMLElement;
  private hudRollTag!: HTMLElement;
  private hudItemBox!: HTMLElement;
  private hudItemIcon!: HTMLElement;
  private hudItemName!: HTMLElement;
  private minimapCanvas!: HTMLCanvasElement;
  private minimapCtx!: CanvasRenderingContext2D;
  private hudGapCard!: HTMLElement;
  private rivalLayer!: HTMLElement;
  private rivalMarkers = new Map<string, HTMLElement>();
  private worldChangeListener: ((id: WorldId) => void) | null = null;

  // Lobby utility controls
  private lobbyMuteBtn!: HTMLButtonElement;
  private lobbyLangBtn!: HTMLButtonElement;

  private static loadCallsign(): string {
    const stored = readPref(PREF_KEYS.callsign);
    if (stored === null) return 'SkyCapy';
    return stored.slice(0, MAX_DISPLAY_NAME_LENGTH);
  }

  constructor(root: HTMLElement, actions: UIActions, inviteCode: string | null, track: SkyTrack = DEFAULT_TRACK) {
    this.root = root;
    this.actions = actions;
    this.track = track;
    this.inviteCodePrefill = inviteCode;
    document.documentElement.lang = this.lang;

    // Connection status banner (especially helpful on Render free-tier cold starts)
    this.connBanner = el('div', 'conn-banner hidden');
    this.root.appendChild(this.connBanner);

    // Floating error banner
    this.errorToast = el('div', 'error-toast hidden');
    this.root.appendChild(this.errorToast);

    // Top-right utility buttons for Lobby/Podium
    const topBar = el('div', 'top-utility-bar');
    this.topUtilityBar = topBar;
    this.lobbyLangBtn = el('button', 'pill-btn', 'EN / ES');
    this.lobbyLangBtn.type = 'button';
    this.lobbyLangBtn.dataset.testid = 'lang-toggle';
    this.lobbyLangBtn.addEventListener('click', () => this.toggleLang());

    this.lobbyMuteBtn = el('button', 'pill-btn', I18N[this.lang].muteOff);
    this.lobbyMuteBtn.type = 'button';
    this.lobbyMuteBtn.dataset.testid = 'mute-toggle';
    this.lobbyMuteBtn.addEventListener('click', () => {
      this.muted = this.actions.onToggleMute();
      writePref(PREF_KEYS.muted, this.muted ? '1' : '0');
      this.syncUtilityLabels();
    });

    topBar.append(this.lobbyLangBtn, this.lobbyMuteBtn);
    this.root.appendChild(topBar);

    // Lobby layer
    this.lobbyLayer = el('div', 'lobby-layer');
    this.lobbyCard = el('div', 'lobby-card');
    this.lobbyLayer.appendChild(this.lobbyCard);
    this.root.appendChild(this.lobbyLayer);

    // Active Race HUD layer
    this.hudLayer = el('div', 'hud-layer hidden');
    this.buildHudDom();
    this.rivalLayer = el('div', 'rival-layer hidden');
    this.rivalLayer.dataset.testid = 'rival-layer';
    this.hudLayer.appendChild(this.rivalLayer);
    this.hudGapCard = el('div', 'hud-card gap-card hidden');
    this.hudGapCard.dataset.testid = 'gap-card';
    this.hudLayer.appendChild(this.hudGapCard);
    this.root.appendChild(this.hudLayer);

    // Podium layer
    this.podiumLayer = el('div', 'podium-layer hidden');
    this.root.appendChild(this.podiumLayer);

    // Share / copy confirmation toast
    this.shareToast = el('div', 'share-toast hidden');
    this.shareToast.setAttribute('role', 'status');
    this.shareToast.setAttribute('aria-live', 'polite');
    this.root.appendChild(this.shareToast);

    this.syncUtilityLabels();

    this.renderLobby();
    this.setConnectionStatus('connecting');
  }

  private get t() {
    return I18N[this.lang];
  }

  setLocalPlayerId(id: string): void {
    this.localPlayerId = id;
    if (this.currentRoom) {
      this.renderLobby();
    }
  }

  setConnectionStatus(status: ConnectionStatus): void {
    this.connStatus = status;
    if (status === 'connected') {
      this.connBanner.classList.add('hidden');
      this.connBanner.textContent = '';
    } else {
      this.connBanner.classList.remove('hidden');
      this.connBanner.textContent =
        status === 'connecting' ? this.t.connectingBanner : this.t.reconnectingBanner;
    }
  }

  showError(message: string): void {
    this.errorMessage = message;
    this.errorToast.textContent = message;
    this.errorToast.classList.remove('hidden');
    if (this.errorTimer !== null) clearTimeout(this.errorTimer);
    this.errorTimer = window.setTimeout(() => {
      this.errorMessage = null;
      this.errorToast.classList.add('hidden');
    }, 4500);
  }

  showHudToast(text: string, accent = '#ffe066'): void {
    this.hudEventToast.textContent = text;
    this.hudEventToast.style.borderColor = accent;
    // Warm glass toast: keep text dark ink for readability; accent drives the border only.
    this.hudEventToast.style.color = '';
    this.hudEventToast.classList.remove('hidden');
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.hudEventToast.classList.add('hidden');
    }, 1500);
  }

  showLocalizedToast(key: 'toastDeflect' | 'toastPinata' | 'toastFinalLap', accent: string): void {
    this.showHudToast(this.t[key], accent);
  }

  setRoomState(room: RoomStatePayload | null): void {
    this.currentRoom = room;
    if (!room || room.phase === 'lobby') {
      this.lastRank = null;
      this.lastLap = null;
      this.lastBoosting = false;
      document.documentElement.dataset.scRace = '0';
    }
    if (!room) {
      this.topUtilityBar.classList.remove('hidden');
      this.lobbyLayer.classList.remove('hidden');
      this.hudLayer.classList.add('hidden');
      this.podiumLayer.classList.add('hidden');
      this.renderLobby();
      return;
    }

    if (room.phase === 'lobby') {
      this.topUtilityBar.classList.remove('hidden');
      this.lobbyLayer.classList.remove('hidden');
      this.hudLayer.classList.add('hidden');
      this.podiumLayer.classList.add('hidden');
      this.renderLobby();
    } else if (room.phase === 'countdown' || room.phase === 'racing') {
      this.topUtilityBar.classList.add('hidden');
      this.lobbyLayer.classList.add('hidden');
      this.podiumLayer.classList.add('hidden');
      this.hudLayer.classList.remove('hidden');
      this.hudRoomBadge.textContent = `${this.t.roomLabel}: ${room.code}`;
    } else if (room.phase === 'finished') {
      this.topUtilityBar.classList.remove('hidden');
      this.lobbyLayer.classList.add('hidden');
      this.hudLayer.classList.add('hidden');
      this.podiumLayer.classList.remove('hidden');
      this.renderPodium();
    }
  }

  updateSnapshot(snapshot: RaceSnapshotPayload): void {
    this.currentSnapshot = snapshot;

    if (snapshot.phase === 'finished') {
      if (this.podiumLayer.classList.contains('hidden')) {
        this.topUtilityBar.classList.remove('hidden');
        this.lobbyLayer.classList.add('hidden');
        this.hudLayer.classList.add('hidden');
        this.podiumLayer.classList.remove('hidden');
        this.renderPodium();
      }
      return;
    }

    // Countdown banner
    if (snapshot.phase === 'countdown' && snapshot.countdownSec > 0) {
      this.hudCountdown.textContent = String(snapshot.countdownSec);
      this.hudCountdown.classList.remove('hidden');
    } else if (snapshot.phase === 'racing' && snapshot.raceElapsedMs < 900) {
      this.hudCountdown.textContent = this.t.toastGo;
      this.hudCountdown.classList.remove('hidden');
    } else {
      this.hudCountdown.classList.add('hidden');
    }

    const local =
      snapshot.racers.find((r) => r.id === this.localPlayerId) ??
      snapshot.racers.find((r) => !r.isBot) ??
      snapshot.racers[0];
    if (!local) return;

    const ordinal = formatOrdinal(local.rank, this.lang);
    if (this.hudPosVal.textContent !== ordinal) {
      this.hudPosVal.textContent = ordinal;
    }
    if (this.lastRank !== null && this.lastRank !== local.rank && snapshot.phase === 'racing') {
      this.popElement(this.posCard, local.rank < this.lastRank ? 'pop-up' : 'pop-down');
    }
    this.lastRank = local.rank;
    this.hudPosTotal.textContent = `/ ${snapshot.racers.length}`;
    const displayLap = Math.max(1, Math.min(TOTAL_LAPS, local.lap || 1));
    this.hudLapVal.textContent = `${displayLap} / ${TOTAL_LAPS}`;
    this.hudLapLabel.textContent = this.t.lap;

    // Lap change callout (LAP 2!). The final lap has its own toast from main.ts.
    if (
      this.lastLap !== null &&
      displayLap > this.lastLap &&
      displayLap < TOTAL_LAPS &&
      snapshot.phase === 'racing'
    ) {
      this.showHudToast(`${this.t.lapCallout} ${displayLap}!`, '#7efce8');
    }
    this.lastLap = displayLap;

    // Drift tier pill
    const tier = local.driftTier;
    if (tier > 0 && local.driftDir !== 0) {
      this.hudDriftPill.textContent =
        tier >= 3 ? this.t.driftTier3 : tier >= 2 ? this.t.driftTier2 : this.t.driftTier1;
      this.hudDriftPill.classList.remove('hidden');
      this.hudDriftPill.classList.toggle('tier-3', tier >= 3);
      this.hudDriftPill.classList.toggle('tier-2', tier === 2);
      this.hudDriftPill.classList.toggle('tier-1', tier < 2);
    } else {
      this.hudDriftPill.classList.add('hidden');
    }

    if (local.ringCombo > 0) {
      this.hudComboPill.textContent = `x${local.ringCombo} ${this.t.ringChain}`;
      this.hudComboPill.classList.remove('hidden');
    } else {
      this.hudComboPill.classList.add('hidden');
    }

    // Incoming lock-on alert
    if (local.incomingLock) {
      this.hudIncoming.textContent = this.isTouchDevice()
        ? this.t.incomingAlertTouch
        : this.t.incomingAlert;
      this.hudIncoming.classList.remove('hidden');
    } else {
      this.hudIncoming.classList.add('hidden');
    }

    // Shield pips
    const pips = this.hudShieldsRow.children;
    for (let i = 0; i < MAX_SHIELDS; i++) {
      const pip = pips[i] as HTMLElement | undefined;
      if (pip) {
        pip.classList.toggle('active', i < local.shields);
      }
    }

    // Speed readout (arcade km/h feel) + Boost / Overdrive bar
    const kmh = Math.max(0, Math.round(local.speed * 2.4));
    this.hudSpeedVal.textContent = `${kmh}`;
    this.hudBoostLabel.textContent = `⚡ ${this.t.overdrive}`;
    const boostPct = Math.max(0, Math.min(100, local.boostEnergy));
    this.hudBoostFill.style.width = `${boostPct}%`;
    const boosting = local.pepperTimer > 0 || local.boostTimer > 0;
    this.hudBoostFill.classList.toggle('overdrive-hot', boosting);
    this.boostOuter.classList.toggle('is-full', boostPct >= 99 && !boosting);
    this.boostOuter.classList.toggle('is-surging', boosting);
    if (boosting && !this.lastBoosting && snapshot.phase === 'racing') {
      this.showHudToast(this.t.boostCallout, '#ffd54f');
    }
    this.lastBoosting = boosting;

    // Publish drive state for the audio engine hum (read by audio.ts, same workstream)
    const ds = document.documentElement.dataset;
    ds.scSpeed = String(Math.round(local.speed));
    ds.scBoost = boosting ? '1' : '0';
    ds.scRace = snapshot.phase === 'racing' ? '1' : '0';

    const isTouch = this.isTouchDevice();

    // Barrel Roll ready indicator
    if (local.rollCooldown <= 0) {
      this.hudRollTag.textContent = isTouch ? this.t.rollReadyTouch : this.t.rollReady;
      this.hudRollTag.classList.add('ready');
    } else {
      this.hudRollTag.textContent = `${this.t.rollCooling} ${local.rollCooldown.toFixed(1)}s`;
      this.hudRollTag.classList.remove('ready');
    }

    // Active Item badge
    if (local.itemRouletteTimer > 0) {
      this.hudItemBox.classList.add('rolling');
      this.hudItemBox.classList.remove('empty');
      this.hudItemBox.style.borderColor = '#ffd54f';
      this.hudItemIcon.textContent = '?';
      this.hudItemIcon.style.background = 'linear-gradient(135deg, #ff6ec7, #ffd54f, #00e5cc)';
      this.hudItemName.textContent = this.t.rollingItem;
    } else if (local.item) {
      this.hudItemBox.classList.remove('rolling');
      this.hudItemBox.classList.remove('empty');
      const col = ITEM_COLORS[local.item];
      this.hudItemBox.style.borderColor = col;
      this.hudItemIcon.textContent = ITEM_SYMBOLS[local.item];
      this.hudItemIcon.style.background = col;
      this.hudItemName.textContent = isTouch
        ? `${this.t.items[local.item]} (${this.t.itemTapHint})`
        : `${this.t.items[local.item]} [F]`;
    } else {
      this.hudItemBox.classList.remove('rolling');
      this.hudItemBox.classList.add('empty');
      this.hudItemBox.style.borderColor = 'rgba(255,255,255,0.45)';
      this.hudItemIcon.textContent = '?';
      this.hudItemIcon.style.background = 'rgba(255,255,255,0.14)';
      this.hudItemName.textContent = isTouch ? this.t.noItemShort : this.t.noItem;
    }

    // Crisp Loop Minimap
    this.drawMinimap(snapshot.racers, local.id);
  }

  private toggleLang(): void {
    this.lang = this.lang === 'en' ? 'es' : 'en';
    writePref(PREF_KEYS.lang, this.lang);
    document.documentElement.lang = this.lang;
    for (const t of this.touchLabels) t.node.textContent = this.t[t.key];
    this.hudControlsHint.textContent = this.controlsHintText();
    this.hudBoostLabel.textContent = `⚡ ${this.t.overdrive}`;
    this.hudLeaveBtn.textContent = this.t.leaveRoom;
    if (this.lastRank !== null) this.hudPosVal.textContent = formatOrdinal(this.lastRank, this.lang);
    this.syncUtilityLabels();
    this.setConnectionStatus(this.connStatus);
    if (!this.lobbyLayer.classList.contains('hidden')) {
      this.renderLobby();
    }
    if (!this.podiumLayer.classList.contains('hidden')) {
      this.renderPodium();
    }
    if (this.currentRoom) {
      this.hudRoomBadge.textContent = `${this.t.roomLabel}: ${this.currentRoom.code}`;
    }
  }

  private syncUtilityLabels(): void {
    const muteLabel = this.muted ? this.t.muteOn : this.t.muteOff;
    this.lobbyMuteBtn.textContent = muteLabel;
    this.hudMuteBtn.textContent = muteLabel;
    this.lobbyLangBtn.textContent = this.lang === 'en' ? 'EN / ES' : 'ES / EN';
    this.hudLangBtn.textContent = this.lang === 'en' ? 'EN / ES' : 'ES / EN';
  }

  private isTouchDevice(): boolean {
    return typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  }

  private controlsHintText(): string {
    return this.isTouchDevice() ? this.t.controlsTouch : this.t.controlsShort;
  }

  /** Room codes are restricted to A-Z0-9 before they ever reach a URL. */
  private safeRoomCode(code: string): string {
    return code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  }

  private inviteUrl(code: string): string {
    return `${window.location.origin}/?room=${encodeURIComponent(this.safeRoomCode(code))}`;
  }

  private showShareToast(text: string): void {
    this.shareToast.textContent = text;
    this.shareToast.classList.remove('hidden');
    if (this.shareToastTimer !== null) clearTimeout(this.shareToastTimer);
    this.shareToastTimer = window.setTimeout(() => {
      this.shareToast.classList.add('hidden');
    }, 2200);
  }

  private popElement(node: HTMLElement, cls: string): void {
    node.classList.remove('pop-up', 'pop-down');
    // force reflow so the animation restarts on consecutive changes
    void node.offsetWidth;
    node.classList.add(cls);
    window.setTimeout(() => node.classList.remove(cls), 520);
  }

  /** Native share sheet (iPhone) first; clipboard + toast fallback. */
  private async shareInvite(code: string, fallbackBtn?: HTMLButtonElement): Promise<void> {
    const safe = this.safeRoomCode(code);
    const url = this.inviteUrl(safe);
    const text = this.t.shareText.replace('{CODE}', safe);
    const nav = navigator as Navigator & {
      share?: (data: ShareData) => Promise<void>;
      canShare?: (data: ShareData) => boolean;
    };
    if (typeof nav.share === 'function') {
      try {
        await nav.share({ title: this.t.shareTitle, text, url });
        return;
      } catch (err) {
        // User dismissed the share sheet: do nothing. Other failures fall back to copy.
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    if (fallbackBtn) {
      this.copyInviteLink(fallbackBtn, safe);
      return;
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        this.fallbackCopy(url);
      }
    } catch {
      this.fallbackCopy(url);
    }
    this.showShareToast(this.t.copiedToast);
  }

  private copyInviteLink(button: HTMLButtonElement, code: string): void {
    const url = this.inviteUrl(code);
    const prev = button.textContent;
    const markCopied = () => {
      button.textContent = this.t.copied;
      button.classList.add('copied');
      window.setTimeout(() => {
        button.textContent = prev;
        button.classList.remove('copied');
      }, 1800);
      this.showShareToast(this.t.copiedToast);
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      void navigator.clipboard.writeText(url).then(markCopied).catch(() => {
        this.fallbackCopy(url);
        markCopied();
      });
    } else {
      this.fallbackCopy(url);
      markCopied();
    }
  }

  private fallbackCopy(text: string): void {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } catch {
      // ignore
    }
    document.body.removeChild(ta);
  }

  private renderLobby(): void {
    this.lobbyCard.replaceChildren();

    // Brand Header
    const header = el('div', 'brand-header');
    const title = el('h1', 'brand-title', 'SKY CAPY');
    const sub = el('div', 'brand-subtitle', this.t.subtitle);
    header.append(title, sub);
    this.lobbyCard.appendChild(header);

    if (this.currentRoom && this.currentRoom.phase === 'lobby') {
      this.renderWaitingRoom(this.currentRoom);
    } else {
      this.renderEntryLobby();
    }
  }

  private renderEntryLobby(): void {
    // Invite link detected callout
    if (this.inviteCodePrefill) {
      const inviteBanner = el('div', 'invite-pill');
      inviteBanner.textContent = `${this.t.inviteHint} (${this.inviteCodePrefill})`;
      this.lobbyCard.appendChild(inviteBanner);
    }

    // Callsign input
    const nameGroup = el('div', 'field-group');
    const nameLabel = el('label', 'field-label', this.t.callsign);
    nameLabel.htmlFor = 'callsign-input';
    const nameInput = el('input', 'text-input');
    nameInput.id = 'callsign-input';
    nameInput.type = 'text';
    nameInput.maxLength = MAX_DISPLAY_NAME_LENGTH;
    nameInput.placeholder = this.t.callsignPlaceholder;
    nameInput.value = this.callsign;
    nameInput.dataset.testid = 'callsign-input';
    nameInput.autocomplete = 'off';
    nameInput.spellcheck = false;
    nameInput.addEventListener('input', () => {
      this.callsign = nameInput.value;
      writePref(PREF_KEYS.callsign, this.callsign.slice(0, MAX_DISPLAY_NAME_LENGTH));
    });
    nameGroup.append(nameLabel, nameInput);
    this.lobbyCard.appendChild(nameGroup);

    // 4-Pilot Picker Grid
    const pilotSection = el('div', 'field-group');
    pilotSection.appendChild(el('div', 'field-label', this.t.choosePilot));
    const grid = el('div', 'pilot-grid');
    for (const pid of PILOT_IDS) {
      const def = PILOTS[pid];
      const btn = el('button', `pilot-card${this.selectedPilot === pid ? ' selected' : ''}`);
      btn.type = 'button';
      btn.dataset.testid = `pilot-${pid}`;
      btn.style.setProperty('--pilot-color', def.primaryColor);
      btn.style.setProperty('--pilot-trim', def.secondaryColor);

      const topRow = el('div', 'pilot-card-top');
      const dot = el('span', 'pilot-swatch');
      dot.style.background = `linear-gradient(135deg, ${def.primaryColor}, ${def.secondaryColor})`;
      const nameSpan = el('span', 'pilot-name', def.name);
      const spSpan = el('span', 'pilot-species', this.lang === 'en' ? def.speciesEn : def.speciesEs);
      topRow.append(dot, nameSpan, spSpan);

      const tag = el('div', 'pilot-tag', this.lang === 'en' ? def.taglineEn : def.taglineEs);
      btn.append(topRow, tag);

      btn.addEventListener('click', () => {
        this.selectedPilot = pid;
        this.actions.onSelectPilot(pid);
        this.renderLobby();
      });
      grid.appendChild(btn);
    }
    pilotSection.appendChild(grid);
    this.lobbyCard.appendChild(pilotSection);

    this.lobbyCard.appendChild(this.buildWorldPicker(true));

    // Primary Actions
    const actionsWrap = el('div', 'lobby-actions');

    const quickBtn = el('button', 'btn btn-primary', this.t.quickPlay);
    quickBtn.type = 'button';
    quickBtn.dataset.testid = 'quick-play-btn';
    quickBtn.addEventListener('click', () => {
      this.actions.onQuickPlay(this.callsign, this.selectedPilot, this.selectedWorld);
    });

    const createBtn = el('button', 'btn btn-secondary', this.t.createRoom);
    createBtn.type = 'button';
    createBtn.dataset.testid = 'create-room-btn';
    createBtn.addEventListener('click', () => {
      this.actions.onCreateRoom(this.callsign, this.selectedPilot, this.selectedWorld);
    });

    // Join by Code row
    const joinGroup = el('div', 'join-row');
    const codeInput = el('input', 'text-input code-input');
    codeInput.type = 'text';
    codeInput.maxLength = 6;
    codeInput.placeholder = this.t.roomCodePlaceholder;
    codeInput.value = this.inviteCodePrefill ?? '';
    codeInput.dataset.testid = 'room-code-input';
    codeInput.autocapitalize = 'characters';
    codeInput.autocomplete = 'off';
    codeInput.spellcheck = false;
    codeInput.setAttribute('autocorrect', 'off');
    codeInput.addEventListener('input', () => {
      codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    });

    const joinBtn = el('button', 'btn btn-accent', this.t.joinBtn);
    joinBtn.type = 'button';
    joinBtn.dataset.testid = 'join-room-btn';
    const submitJoin = () => {
      const code = codeInput.value.trim().toUpperCase();
      if (code.length !== 6) {
        this.showError(this.t.codeInvalid);
        return;
      }
      this.actions.onJoinRoom(code, this.callsign, this.selectedPilot);
    };
    joinBtn.addEventListener('click', submitJoin);
    codeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submitJoin();
    });

    joinGroup.append(codeInput, joinBtn);

    if (this.inviteCodePrefill) {
      // Promote Join row right to the top when arriving via ?room=CODE invite!
      actionsWrap.append(joinGroup, quickBtn, createBtn);
    } else {
      actionsWrap.append(quickBtn, createBtn, joinGroup);
    }

    this.lobbyCard.appendChild(actionsWrap);

    // Compact controls cheat sheet
    const controlsNote = el('div', 'controls-note', this.t.controlsShort);
    this.lobbyCard.appendChild(controlsNote);

    if (this.errorMessage) {
      this.errorToast.textContent = this.errorMessage;
      this.errorToast.classList.remove('hidden');
    }
  }

  private renderWaitingRoom(room: RoomStatePayload): void {
    const isHost = room.hostId === this.localPlayerId;
    const me = room.players.find((p) => p.id === this.localPlayerId);

    // Room code & Copy Invite Link box
    const codeBox = el('div', 'room-code-box');
    const codeMeta = el('div', 'room-code-meta');
    codeMeta.append(
      el('span', 'room-code-label', this.t.roomLabel),
      el('span', 'room-code-value', this.safeRoomCode(room.code)),
    );
    codeMeta.lastElementChild?.setAttribute('data-testid', 'active-room-code');
    codeBox.appendChild(codeMeta);

    const inviteActions = el('div', 'invite-actions');
    const shareBtn = el('button', 'btn btn-primary btn-share', this.t.shareInvite);
    shareBtn.type = 'button';
    shareBtn.dataset.testid = 'share-invite-btn';
    const copyBtn = el('button', 'btn btn-accent', this.t.copyShort);
    copyBtn.type = 'button';
    copyBtn.dataset.testid = 'copy-invite-btn';
    copyBtn.setAttribute('aria-label', this.t.copyInvite);
    copyBtn.addEventListener('click', () => {
      hapticTap(10);
      this.copyInviteLink(copyBtn, room.code);
    });
    shareBtn.addEventListener('click', () => {
      hapticTap(10);
      void this.shareInvite(room.code, copyBtn);
    });
    inviteActions.append(shareBtn, copyBtn);

    this.lobbyCard.appendChild(codeBox);
    this.lobbyCard.appendChild(inviteActions);

    // Compact pilot swap strip while waiting
    const swapStrip = el('div', 'pilot-mini-strip');
    for (const pid of PILOT_IDS) {
      const def = PILOTS[pid];
      const b = el('button', `pilot-mini-btn${this.selectedPilot === pid ? ' selected' : ''}`, def.name);
      b.type = 'button';
      b.style.setProperty('--pilot-color', def.primaryColor);
      b.addEventListener('click', () => {
        this.selectedPilot = pid;
        this.actions.onSelectPilot(pid);
        this.renderLobby();
      });
      swapStrip.appendChild(b);
    }
    this.lobbyCard.appendChild(swapStrip);

    // Roster list
    const rosterWrap = el('div', 'roster-wrap');
    const rosterHeader = el(
      'div',
      'field-label',
      `${this.t.rosterTitle} (${room.players.length}/${room.maxPlayers})`,
    );
    rosterWrap.appendChild(rosterHeader);

    const list = el('div', 'roster-list');
    list.dataset.testid = 'roster-list';
    for (const p of room.players) {
      const def = PILOTS[p.pilot];
      const row = el('div', `roster-row${p.id === this.localPlayerId ? ' is-me' : ''}`);
      row.dataset.testid = 'roster-row';

      const left = el('div', 'roster-left');
      const dot = el('span', 'pilot-swatch');
      dot.style.background = `linear-gradient(135deg, ${def.primaryColor}, ${def.secondaryColor})`;
      const pName = el('span', 'roster-name', p.name);
      const pPilot = el('span', 'roster-pilot', def.name);
      left.append(dot, pName, pPilot);

      const right = el('div', 'roster-badges');
      if (p.isHost) {
        right.appendChild(el('span', 'badge badge-host', this.t.hostTag));
      }
      right.appendChild(
        el(
          'span',
          `badge ${p.ready ? 'badge-ready' : 'badge-wait'}`,
          p.ready ? this.t.readyTag : this.t.waitingTag,
        ),
      );

      row.append(left, right);
      list.appendChild(row);
    }
    rosterWrap.appendChild(list);
    rosterWrap.appendChild(el('div', 'bots-note', this.t.botsFillHint));
    this.lobbyCard.appendChild(rosterWrap);
    this.lobbyCard.appendChild(this.buildWorldPicker(isHost));

    // Waiting Room action buttons
    const btnStack = el('div', 'lobby-actions');

    const readyBtn = el(
      'button',
      `btn ${me?.ready ? 'btn-secondary' : 'btn-accent'}`,
      me?.ready ? this.t.unready : this.t.markReady,
    );
    readyBtn.type = 'button';
    readyBtn.dataset.testid = 'ready-toggle-btn';
    readyBtn.addEventListener('click', () => {
      this.actions.onToggleReady(!(me?.ready ?? false));
    });
    btnStack.appendChild(readyBtn);

    if (isHost) {
      const startBtn = el('button', 'btn btn-primary', this.t.startRace);
      startBtn.type = 'button';
      startBtn.dataset.testid = 'start-race-btn';
      startBtn.addEventListener('click', () => this.actions.onStartRace());
      btnStack.appendChild(startBtn);
    } else {
      btnStack.appendChild(el('div', 'waiting-host-note', this.t.waitingForHost));
    }

    const leaveBtn = el('button', 'btn btn-ghost', this.t.leaveRoom);
    leaveBtn.type = 'button';
    leaveBtn.dataset.testid = 'leave-room-btn';
    leaveBtn.addEventListener('click', () => this.actions.onLeaveRoom());
    btnStack.appendChild(leaveBtn);

    this.lobbyCard.appendChild(btnStack);
  }

  private buildHudDom(): void {
    // Top Row
    const topRow = el('div', 'hud-top');

    // Top-left: Position + Lap + Ring Combo
    const topLeft = el('div', 'hud-cluster hud-top-left');
    const posCard = el('div', 'hud-card pos-card');
    this.posCard = posCard;
    this.hudPosVal = el('span', 'pos-big', '1st');
    this.hudPosVal.dataset.testid = 'hud-position';
    this.hudPosTotal = el('span', 'pos-sub', '/ 6');
    posCard.append(this.hudPosVal, this.hudPosTotal);

    const lapCard = el('div', 'hud-card lap-card');
    this.hudLapLabel = el('span', 'hud-micro-label', this.t.lap);
    lapCard.appendChild(this.hudLapLabel);
    this.hudLapVal = el('span', 'lap-val', `1 / ${TOTAL_LAPS}`);
    this.hudLapVal.dataset.testid = 'hud-lap';
    lapCard.appendChild(this.hudLapVal);

    this.hudComboPill = el('div', 'hud-combo-pill hidden', '');
    topLeft.append(posCard, lapCard, this.hudComboPill);

    // Top-right: Room badge (click to copy invite!), Mute, Lang, Leave
    const topRight = el('div', 'hud-cluster hud-top-right');
    this.hudRoomBadge = el('button', 'pill-btn room-pill', 'ROOM: ------');
    this.hudRoomBadge.type = 'button';
    this.hudRoomBadge.dataset.testid = 'hud-room-badge';
    this.hudRoomBadge.addEventListener('click', () => {
      if (this.currentRoom) {
        this.copyInviteLink(this.hudRoomBadge, this.currentRoom.code);
      }
    });

    this.hudLangBtn = el('button', 'pill-btn hud-aux-btn', 'EN / ES');
    this.hudLangBtn.type = 'button';
    this.hudLangBtn.addEventListener('click', () => this.toggleLang());

    this.hudMuteBtn = el('button', 'pill-btn hud-aux-btn', this.t.muteOff);
    this.hudMuteBtn.type = 'button';
    this.hudMuteBtn.addEventListener('click', () => {
      this.muted = this.actions.onToggleMute();
      writePref(PREF_KEYS.muted, this.muted ? '1' : '0');
      this.syncUtilityLabels();
    });

    const hudLeaveBtn = el('button', 'pill-btn danger-pill', this.t.leaveRoom);
    hudLeaveBtn.type = 'button';
    this.hudLeaveBtn = hudLeaveBtn;
    hudLeaveBtn.addEventListener('click', () => this.actions.onLeaveRoom());

    const topRightCol = el('div', 'hud-top-right-col');
    topRight.append(this.hudRoomBadge, this.hudLangBtn, this.hudMuteBtn, hudLeaveBtn);

    // Top-right corner: Crisp Minimap tucked safely below utility buttons (keeps bottom sightline clean!)
    const mapWrap = el('div', 'hud-card minimap-card');
    this.minimapCanvas = document.createElement('canvas');
    this.minimapCanvas.width = 148;
    this.minimapCanvas.height = 148;
    this.minimapCanvas.className = 'minimap-canvas';
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;
    mapWrap.appendChild(this.minimapCanvas);

    topRightCol.append(topRight, mapWrap);
    topRow.append(topLeft, topRightCol);

    // Center overlays (Countdown, Incoming Coconut Alert, Event Toast)
    const centerOverlay = el('div', 'hud-center-overlay');
    this.hudCountdown = el('div', 'hud-countdown hidden', '3');
    this.hudIncoming = el('div', 'hud-incoming hidden', '');
    this.hudEventToast = el('div', 'hud-toast hidden', '');
    this.hudDriftPill = el('div', 'hud-drift-pill hidden', '');
    centerOverlay.append(this.hudIncoming, this.hudCountdown, this.hudEventToast, this.hudDriftPill);

    // Bottom Row: slim low-profile status dock tucked right along the bottom edge
    const bottomRow = el('div', 'hud-bottom');

    const centerHud = el('div', 'hud-card meter-card');
    const meterTop = el('div', 'meter-top-row');

    const shieldGroup = el('div', 'shield-group');
    shieldGroup.appendChild(el('span', 'shield-ico', '🛡'));
    this.hudShieldsRow = el('div', 'shields-row');
    for (let i = 0; i < MAX_SHIELDS; i++) {
      this.hudShieldsRow.appendChild(el('span', 'shield-pip active'));
    }
    shieldGroup.appendChild(this.hudShieldsRow);

    const speedBox = el('div', 'speed-chip');
    this.hudSpeedVal = el('span', 'speed-val', '0');
    speedBox.append(this.hudSpeedVal, el('span', 'speed-unit', 'km/h'));

    this.hudRollTag = el(
      'span',
      'roll-tag ready',
      this.isTouchDevice() ? this.t.rollReadyTouch : this.t.rollReady,
    );
    meterTop.append(shieldGroup, speedBox, this.hudRollTag);

    const boostRow = el('div', 'boost-row');
    this.hudBoostLabel = el('span', 'boost-lbl', `⚡ ${this.t.overdrive}`);
    const barOuter = el('div', 'boost-bar-outer');
    this.boostOuter = barOuter;
    this.hudBoostFill = el('div', 'boost-bar-fill');
    barOuter.appendChild(this.hudBoostFill);
    boostRow.append(this.hudBoostLabel, barOuter);

    this.hudControlsHint = el('div', 'hud-controls-micro', this.controlsHintText());
    const controlsHint = this.hudControlsHint;
    centerHud.append(meterTop, boostRow, controlsHint);

    // Compact Active Item Badge right beside the status dock
    this.hudItemBox = el('div', 'hud-card item-card empty');
    this.hudItemBox.dataset.testid = 'hud-item';
    this.hudItemIcon = el('div', 'item-icon', '?');
    this.hudItemName = el('div', 'item-name', this.isTouchDevice() ? this.t.noItemShort : this.t.noItem);
    this.hudItemBox.append(this.hudItemIcon, this.hudItemName);
    this.hudItemBox.addEventListener('click', () => this.actions.onTouchItem());

    bottomRow.append(centerHud, this.hudItemBox);

    // Mobile Touch Controls Layer (shown on touch / narrow screens via CSS)
    const touchLayer = this.buildTouchControls();

    this.hudLayer.append(topRow, centerOverlay, bottomRow, touchLayer);
  }

  private buildTouchControls(): HTMLElement {
    const wrap = el('div', 'touch-controls');

    const makeSvgIcon = (kind: 'fire' | 'drift' | 'roll' | 'item'): SVGSVGElement => {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('class', 'touch-svg');
      const add = (tag: string, attrs: Record<string, string>) => {
        const node = document.createElementNS(ns, tag);
        for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
        svg.appendChild(node);
      };
      if (kind === 'fire') {
        // Bold plasma dart / blaster bolt
        add('path', {
          d: 'M13 2L4.5 13.2h5.2L8.8 22l10.7-12.2h-5.6L13 2z',
          fill: 'currentColor',
          stroke: 'rgba(255,255,255,0.6)',
          'stroke-width': '0.8',
          'stroke-linejoin': 'round',
        });
      } else if (kind === 'drift') {
        // Twin swept drift arcs / tire tracks
        add('path', {
          d: 'M5 17.5c2.2-5 6.8-8.2 13-9.5M8.5 19.5c2-4 5.6-6.6 10.5-7.6',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '2.5',
          'stroke-linecap': 'round',
        });
        add('circle', { cx: '18.2', cy: '8', r: '1.7', fill: 'currentColor' });
      } else if (kind === 'roll') {
        // Crisp curved barrel-roll spin arrow
        add('path', {
          d: 'M19 12a7 7 0 1 1-2.05-4.95',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '2.5',
          'stroke-linecap': 'round',
        });
        add('path', {
          d: 'M14.2 3.8l3.5 3.6-4.7 1.1',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '2.4',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        });
      } else {
        // Sparkling mystery star item icon
        add('path', {
          d: 'M12 2.8l2.6 5.6 6.1.7-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6-4.5-4.2 6.1-.7L12 2.8z',
          fill: 'currentColor',
          stroke: 'rgba(255,255,255,0.55)',
          'stroke-width': '0.8',
          'stroke-linejoin': 'round',
        });
      }
      return svg;
    };

    const makeStickSvg = (): SVGSVGElement => {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 100 100');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('class', 'touch-stick-guide');
      const add = (tag: string, attrs: Record<string, string>) => {
        const node = document.createElementNS(ns, tag);
        for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
        svg.appendChild(node);
      };
      // Recessed guide ring + subtle axes
      add('circle', {
        cx: '50', cy: '50', r: '36',
        fill: 'none', stroke: 'rgba(255,255,255,0.42)',
        'stroke-width': '1.1', 'stroke-dasharray': '4 5',
      });
      add('circle', {
        cx: '50', cy: '50', r: '22',
        fill: 'none', stroke: 'rgba(255,255,255,0.22)',
        'stroke-width': '0.9',
      });
      // Four crisp directional chevrons (Up / Down / Left / Right)
      add('path', { d: 'M50 8l4.5 6.5h-9z', fill: 'rgba(255,255,255,0.85)' });
      add('path', { d: 'M50 92l4.5-6.5h-9z', fill: 'rgba(255,255,255,0.85)' });
      add('path', { d: 'M8 50l6.5-4.5v9z', fill: 'rgba(255,255,255,0.85)' });
      add('path', { d: 'M92 50l-6.5-4.5v9z', fill: 'rgba(255,255,255,0.85)' });
      return svg;
    };

    // ---------------- Left virtual thumb joystick ----------------
    const stickBase = el('div', 'touch-stick-base');
    const stickKnob = el('div', 'touch-stick-knob');
    stickKnob.appendChild(el('span', 'touch-stick-pip'));
    stickBase.append(makeStickSvg(), stickKnob);
    stickBase.setAttribute('aria-label', 'Joystick');

    let stickPointerId: number | null = null;
    let originX = 0;
    let originY = 0;

    const radius = () => Math.max(30, stickBase.getBoundingClientRect().width * 0.36);

    const applyStick = (clientX: number, clientY: number) => {
      const maxRadius = radius();
      let dx = clientX - originX;
      let dy = clientY - originY;
      const dist = Math.hypot(dx, dy);
      if (dist > maxRadius) {
        dx = (dx / dist) * maxRadius;
        dy = (dy / dist) * maxRadius;
      }
      stickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
      // Progressive steering curve + wider vertical deadzone so steering left/right
      // never accidentally climbs/dives and fine mid-range turns feel silky smooth.
      const rawX = dx / maxRadius;
      const rawY = -dy / maxRadius;
      const absX = Math.abs(rawX);
      const absY = Math.abs(rawY);
      const xDead = 0.07;
      const yDead = 0.22;
      const sx =
        absX < xDead ? 0 : Math.sign(rawX) * Math.pow((absX - xDead) / (1 - xDead), 1.3);
      const sy = absY < yDead ? 0 : Math.sign(rawY) * ((absY - yDead) / (1 - yDead));
      this.actions.onTouchStick(sx, sy);
    };

    const releaseStick = (e: PointerEvent) => {
      if (e.pointerId !== stickPointerId) return;
      stickPointerId = null;
      stickKnob.style.transform = 'translate(0px, 0px)';
      stickBase.classList.remove('active');
      this.actions.onTouchStick(0, 0);
    };

    stickBase.addEventListener('pointerdown', (e) => {
      // Ignore extra fingers landing on the stick while one is already steering
      if (stickPointerId !== null) return;
      e.preventDefault();
      stickPointerId = e.pointerId;
      try {
        stickBase.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      // Floating origin: the stick centers wherever the thumb first lands
      const rect = stickBase.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxRadius = radius();
      const off = Math.hypot(e.clientX - cx, e.clientY - cy);
      if (off <= maxRadius * 1.6) {
        originX = e.clientX;
        originY = e.clientY;
      } else {
        originX = cx;
        originY = cy;
      }
      stickBase.classList.add('active');
      applyStick(e.clientX, e.clientY);
    });
    stickBase.addEventListener('pointermove', (e) => {
      if (e.pointerId !== stickPointerId) return;
      e.preventDefault();
      applyStick(e.clientX, e.clientY);
    });
    stickBase.addEventListener('pointerup', releaseStick);
    stickBase.addEventListener('pointercancel', releaseStick);
    stickBase.addEventListener('lostpointercapture', releaseStick);

    // ---------------- Right arcade action buttons (curved arc) ----------------
    const rightBtns = el('div', 'touch-buttons');

    /**
     * Hold button with per-pointer tracking: stays active while ANY pointer that
     * started on it is still down, and releases on up / cancel / lost capture even
     * if the finger slid off the button.
     */
    const makeHoldBtn = (
      key: 'btnDrift' | 'btnFire',
      icon: 'drift' | 'fire',
      cls: string,
      onChange: (active: boolean) => void,
    ) => {
      const b = el('button', `touch-btn ${cls}`);
      b.type = 'button';
      const ico = el('span', 'touch-ico');
      ico.appendChild(makeSvgIcon(icon));
      const lbl = el('span', 'touch-lbl', this.t[key]);
      b.append(ico, lbl);
      b.setAttribute('aria-label', this.t[key]);
      this.touchLabels.push({ node: lbl, key });
      const pointers = new Set<number>();

      const sync = () => {
        const active = pointers.size > 0;
        b.classList.toggle('pressed', active);
        onChange(active);
      };

      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        try {
          b.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        const wasIdle = pointers.size === 0;
        pointers.add(e.pointerId);
        if (wasIdle) hapticTap(10);
        sync();
      });
      const release = (e: PointerEvent) => {
        if (!pointers.delete(e.pointerId)) return;
        sync();
      };
      b.addEventListener('pointerup', release);
      b.addEventListener('pointercancel', release);
      b.addEventListener('lostpointercapture', release);
      // NOTE: deliberately no pointerleave release — with capture, sliding off must keep holding.
      return b;
    };

    const makeTapBtn = (
      key: 'btnRoll' | 'btnItem',
      icon: 'roll' | 'item',
      cls: string,
      onTap: () => void,
    ) => {
      const b = el('button', `touch-btn ${cls}`);
      b.type = 'button';
      const ico = el('span', 'touch-ico');
      ico.appendChild(makeSvgIcon(icon));
      const lbl = el('span', 'touch-lbl', this.t[key]);
      b.append(ico, lbl);
      b.setAttribute('aria-label', this.t[key]);
      this.touchLabels.push({ node: lbl, key });
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        try {
          b.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        b.classList.add('pressed');
        hapticTap(14);
        onTap();
      });
      const up = () => {
        window.setTimeout(() => b.classList.remove('pressed'), 110);
      };
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('lostpointercapture', up);
      return b;
    };

    rightBtns.append(
      makeTapBtn('btnRoll', 'roll', 'touch-roll', () => this.actions.onTouchRoll()),
      makeTapBtn('btnItem', 'item', 'touch-item', () => this.actions.onTouchItem()),
      makeHoldBtn('btnDrift', 'drift', 'touch-drift', (a) => this.actions.onTouchDrift(a)),
      makeHoldBtn('btnFire', 'fire', 'touch-fire', (a) => this.actions.onTouchFire(a)),
    );

    // Safety: if the page loses focus, release held touch states
    window.addEventListener('blur', () => {
      if (stickPointerId !== null) {
        stickPointerId = null;
        stickKnob.style.transform = 'translate(0px, 0px)';
        stickBase.classList.remove('active');
        this.actions.onTouchStick(0, 0);
      }
      this.actions.onTouchDrift(false);
      this.actions.onTouchFire(false);
      for (const b of Array.from(rightBtns.children)) b.classList.remove('pressed');
    });

    wrap.append(stickBase, rightBtns);
    return wrap;
  }

  private drawMinimap(racers: readonly SnapshotRacer[], localId: string): void {
    const ctx = this.minimapCtx;
    // Crisp on Retina iPhones: back the canvas at devicePixelRatio, draw in CSS pixels
    const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    const cssW = this.minimapCanvas.clientWidth || 136;
    const cssH = this.minimapCanvas.clientHeight || 136;
    const wantW = Math.round(cssW * dpr);
    const wantH = Math.round(cssH * dpr);
    if (this.minimapCanvas.width !== wantW || this.minimapCanvas.height !== wantH) {
      this.minimapCanvas.width = wantW;
      this.minimapCanvas.height = wantH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = cssW;
    const h = cssH;
    const k = w / 148; // scale decorations with map size
    ctx.clearRect(0, 0, w, h);

    const { minX, maxX, minZ, maxZ } = this.track.bounds;
    const pad = 16 * k;
    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);
    const scale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanZ);
    const offX = (w - spanX * scale) * 0.5;
    const offY = (h - spanZ * scale) * 0.5;

    const toMap = (x: number, z: number): [number, number] => [
      offX + (x - minX) * scale,
      offY + (z - minZ) * scale,
    ];

    // Draw closed track loop
    ctx.beginPath();
    this.track.minimapPoints.forEach((pt, idx) => {
      const [mx, my] = toMap(pt.x, pt.z);
      if (idx === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    });
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(255, 248, 231, 0.55)';
    ctx.lineWidth = 8 * k;
    ctx.stroke();
    ctx.strokeStyle = '#0fb9a8';
    ctx.lineWidth = 3 * k;
    ctx.stroke();

    // Start/Finish tick
    const startPt = this.track.sampleAt(0).pos;
    const [sx, sy] = toMap(startPt.x, startPt.z);
    ctx.fillStyle = '#ffb300';
    ctx.strokeStyle = '#fff8e7';
    ctx.lineWidth = 1.5 * k;
    ctx.fillRect(sx - 4 * k, sy - 4 * k, 8 * k, 8 * k);
    ctx.strokeRect(sx - 4 * k, sy - 4 * k, 8 * k, 8 * k);

    // Draw racer dots (local player last so always on top)
    const ordered = [...racers].sort((a, b) => (a.id === localId ? 1 : b.id === localId ? -1 : 0));
    for (const r of ordered) {
      const pos = this.track.splineToWorld(r.s, r.lateral, 0);
      const [rx, ry] = toMap(pos.x, pos.z);
      const def = PILOTS[r.pilot];
      const isMe = r.id === localId;
      ctx.beginPath();
      ctx.arc(rx, ry, (isMe ? 6 : 4) * k, 0, Math.PI * 2);
      ctx.fillStyle = isMe ? '#ffffff' : def.primaryColor;
      ctx.fill();
      ctx.lineWidth = (isMe ? 2.5 : 1.2) * k;
      ctx.strokeStyle = isMe ? def.primaryColor : 'rgba(58, 36, 22, 0.55)';
      ctx.stroke();
    }
  }

  private static loadWorld(): WorldId {
    try {
      const v = window.localStorage.getItem('skyCapyWorld');
      return (WORLD_IDS as readonly string[]).includes(v ?? '') ? (v as WorldId) : DEFAULT_WORLD_ID;
    } catch {
      return DEFAULT_WORLD_ID;
    }
  }

  getSelectedWorld(): WorldId {
    return this.selectedWorld;
  }

  onWorldPreview(fn: (id: WorldId) => void): void {
    this.worldChangeListener = fn;
  }

  /** Switch minimap + labels to the world the server says the room is using. */
  setActiveWorld(id: WorldId): void {
    if (id === this.activeWorld) return;
    this.activeWorld = id;
    this.track = getWorldTrack(id);
  }

  private buildWorldPicker(canChoose: boolean): HTMLElement {
    const es = this.lang === 'es';
    const wrap = el('div', 'field-group world-picker');
    const current = this.currentRoom?.worldId ?? this.selectedWorld;
    const label = el(
      'div',
      'field-label',
      canChoose ? (es ? 'Elige el mundo' : 'Choose world') : (es ? 'Mundo (elige el anfitrión)' : 'World (host picks)'),
    );
    wrap.appendChild(label);
    const grid = el('div', 'world-grid');
    grid.dataset.testid = 'world-picker';
    for (const id of WORLD_IDS) {
      const def = WORLDS[id];
      const btn = el('button', 'world-card' + (current === id ? ' selected' : ''));
      btn.type = 'button';
      btn.dataset.testid = 'world-' + id;
      btn.dataset.world = id;
      btn.disabled = !canChoose;
      btn.setAttribute('aria-pressed', current === id ? 'true' : 'false');
      const sw = el('span', 'world-swatch');
      sw.style.background = 'linear-gradient(135deg, ' + def.swatch[0] + ', ' + def.swatch[1] + ' 55%, ' + def.swatch[2] + ')';
      const nm = el('span', 'world-name', es ? def.nameEs : def.nameEn);
      btn.append(sw, nm);
      btn.title = es ? def.tagEs : def.tagEn;
      if (canChoose) {
        btn.addEventListener('click', () => {
          hapticTap(8);
          this.selectedWorld = id;
          try {
            window.localStorage.setItem('skyCapyWorld', id);
          } catch {
            // ignore
          }
          if (this.currentRoom && this.currentRoom.phase === 'lobby') {
            this.actions.onSelectWorld(id);
          } else {
            this.worldChangeListener?.(id);
            this.renderLobby();
          }
        });
      }
      grid.appendChild(btn);
    }
    wrap.appendChild(grid);
    const tag = WORLDS[current];
    wrap.appendChild(el('div', 'world-tag', es ? tag.tagEs : tag.tagEn));
    return wrap;
  }

  /** v22: off-screen rival arrows / nameplates + ahead/behind gap indicator. */
  updateRivalMarkers(
    markers: readonly RivalMarkerView[],
    snapshot: RaceSnapshotPayload,
    localId: string | null,
  ): void {
    const es = this.lang === 'es';
    const racing = snapshot.phase === 'racing' || snapshot.phase === 'countdown';
    this.rivalLayer.classList.toggle('hidden', !racing);
    const seen = new Set<string>();
    for (const m of markers) {
      seen.add(m.id);
      let node = this.rivalMarkers.get(m.id);
      if (!node) {
        node = el('div', 'rival-marker');
        node.dataset.testid = 'rival-marker';
        const arrow = el('span', 'rival-arrow', '➤');
        const tag = el('span', 'rival-tag');
        node.append(arrow, tag);
        this.rivalLayer.appendChild(node);
        this.rivalMarkers.set(m.id, node);
      }
      const def = PILOTS[m.pilot];
      node.style.setProperty('--rival-color', def.primaryColor);
      node.classList.toggle('offscreen', m.offscreen);
      node.classList.toggle('ahead', m.gapM >= 0);
      // On-screen rivals only get a small nameplate when reasonably near; off-screen get edge arrows.
      const show = m.offscreen ? Math.abs(m.gapM) < 420 : m.distM < 70;
      node.style.display = show ? '' : 'none';
      node.style.transform = 'translate(' + Math.round(m.x) + 'px, ' + Math.round(m.y) + 'px) translate(-50%, -50%)';
      const arrow = node.firstElementChild as HTMLElement;
      arrow.style.transform = 'rotate(' + m.angle.toFixed(2) + 'rad)';
      arrow.style.display = m.offscreen ? '' : 'none';
      const tag = node.lastElementChild as HTMLElement;
      const gap = Math.round(Math.abs(m.gapM));
      tag.textContent = m.rank + ' · ' + m.name + ' · ' + (m.gapM >= 0 ? '+' : '−') + gap + 'm';
    }
    for (const [id, node] of this.rivalMarkers) {
      if (!seen.has(id)) {
        node.remove();
        this.rivalMarkers.delete(id);
      }
    }

    // Gap indicator: nearest rival ahead and behind by race progress
    const local = snapshot.racers.find((r) => r.id === localId);
    if (!local || !racing) {
      this.hudGapCard.classList.add('hidden');
      return;
    }
    const L = this.track.length;
    const prog = (r: SnapshotRacer) => (r.lap === 0 ? r.s - L : (r.lap - 1) * L + r.s);
    let ahead: { r: SnapshotRacer; gap: number } | null = null;
    let behind: { r: SnapshotRacer; gap: number } | null = null;
    for (const r of snapshot.racers) {
      if (r.id === local.id) continue;
      const gap = prog(r) - prog(local);
      if (gap >= 0) {
        if (!ahead || gap < ahead.gap) ahead = { r, gap };
      } else if (!behind || gap > behind.gap) {
        behind = { r, gap };
      }
    }
    const fmt = (x: { r: SnapshotRacer; gap: number } | null, arrow: string) =>
      x ? arrow + ' ' + x.r.name.replace(' [AI]', '') + ' ' + Math.round(Math.abs(x.gap)) + 'm' : arrow + ' —';
    const lines = [fmt(ahead, '▲'), fmt(behind, '▼')];
    if (local.drafting) lines.push(es ? '≈ REBUFO' : '≈ SLIPSTREAM');
    if (snapshot.startGrace) lines.push(es ? '👻 SALIDA LIMPIA' : '👻 CLEAN START');
    this.hudGapCard.textContent = lines.join('\n');
    this.hudGapCard.classList.toggle('drafting', local.drafting === true);
    this.hudGapCard.classList.remove('hidden');
  }

  private renderPodium(): void {
    this.podiumLayer.replaceChildren();
    const snap = this.currentSnapshot;
    const racers = snap ? [...snap.racers].sort((a, b) => a.rank - b.rank) : [];

    const card = el('div', 'podium-card');
    card.appendChild(el('h2', 'podium-title', this.t.podiumTitle));

    const me =
      racers.find((r) => r.id === this.localPlayerId) ?? racers.find((r) => !r.isBot) ?? null;
    if (me) {
      const banner = el('div', `podium-result rank-${Math.min(4, Math.max(1, me.rank))}`);
      banner.append(
        el('span', 'podium-result-label', this.t.yourResult),
        el('span', 'podium-result-pos', formatOrdinal(me.rank, this.lang)),
      );
      card.appendChild(banner);

      const steps = el('div', 'podium-steps');
      for (const place of [2, 1, 3]) {
        const r = racers.find((x) => x.rank === place);
        const step = el('div', `podium-step step-${place}${r && r.id === this.localPlayerId ? ' is-me' : ''}`);
        if (r) {
          const def = PILOTS[r.pilot];
          const dot = el('span', 'pilot-swatch');
          dot.style.background = `linear-gradient(135deg, ${def.primaryColor}, ${def.secondaryColor})`;
          step.append(dot, el('span', 'podium-step-name', r.name), el('span', 'podium-step-time', formatTimeMs(r.finishTimeMs)));
        } else {
          step.appendChild(el('span', 'podium-step-name', '—'));
        }
        step.appendChild(el('span', 'podium-step-rank', formatOrdinal(place, this.lang)));
        steps.appendChild(step);
      }
      card.appendChild(steps);
    }

    const table = el('table', 'podium-table');
    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const h of [
      this.t.colRank,
      this.t.colPilot,
      this.t.colTime,
      this.t.colHits,
      this.t.colRings,
      this.t.colDeflects,
    ]) {
      headRow.appendChild(el('th', '', h));
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const r of racers) {
      const tr = el('tr', [`rank-row-${Math.min(4, r.rank)}`, r.id === this.localPlayerId ? 'is-me' : ''].join(' ').trim());
      const def = PILOTS[r.pilot];
      tr.appendChild(el('td', 'rank-cell', formatOrdinal(r.rank, this.lang)));

      const pilotCell = el('td', 'pilot-cell');
      const dot = el('span', 'pilot-swatch');
      dot.style.background = def.primaryColor;
      pilotCell.append(dot, document.createTextNode(`${r.name} (${def.name})`));
      tr.appendChild(pilotCell);

      tr.appendChild(el('td', 'mono-cell', formatTimeMs(r.finishTimeMs)));
      tr.appendChild(el('td', 'num-cell', String(r.stats.hits)));
      tr.appendChild(el('td', 'num-cell', String(r.stats.rings)));
      tr.appendChild(el('td', 'num-cell', String(r.stats.deflections)));
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    card.appendChild(table);

    const actionsRow = el('div', 'podium-actions');
    const rematchBtn = el('button', 'btn btn-primary', this.t.rematch);
    rematchBtn.type = 'button';
    rematchBtn.dataset.testid = 'rematch-btn';
    rematchBtn.addEventListener('click', () => this.actions.onRematch());

    actionsRow.appendChild(rematchBtn);

    if (this.currentRoom) {
      const code = this.currentRoom.code;
      const shareBtn = el('button', 'btn btn-accent', this.t.shareInvite);
      shareBtn.type = 'button';
      shareBtn.addEventListener('click', () => {
        hapticTap(10);
        void this.shareInvite(code);
      });
      actionsRow.appendChild(shareBtn);
    }

    const lobbyBtn = el('button', 'btn btn-secondary', this.t.backToLobby);
    lobbyBtn.type = 'button';
    lobbyBtn.addEventListener('click', () => this.actions.onLeaveRoom());
    actionsRow.appendChild(lobbyBtn);

    card.appendChild(actionsRow);
    this.podiumLayer.appendChild(card);
  }
}
