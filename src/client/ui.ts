import { MAX_DISPLAY_NAME_LENGTH, MAX_SHIELDS, PILOT_IDS, PILOTS, TOTAL_LAPS } from '../shared/constants.js';
import { DEFAULT_TRACK, SkyTrack } from '../shared/track.js';
import type {
  ItemId,
  PilotId,
  RaceSnapshotPayload,
  RoomStatePayload,
  SnapshotRacer,
} from '../shared/types.js';
import { formatOrdinal, formatTimeMs, I18N, type Lang } from './i18n.js';
import type { ConnectionStatus } from './network.js';

export interface UIActions {
  onSelectPilot(pilot: PilotId): void;
  onQuickPlay(name: string, pilot: PilotId): void;
  onCreateRoom(name: string, pilot: PilotId): void;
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
  private readonly track: SkyTrack;

  private lang: Lang = 'en';
  private muted = false;
  private selectedPilot: PilotId = 'capy';
  private callsign = 'SkyCapy';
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
  private hudComboPill!: HTMLElement;
  private hudCountdown!: HTMLElement;
  private hudIncoming!: HTMLElement;
  private hudEventToast!: HTMLElement;
  private hudRoomBadge!: HTMLButtonElement;
  private hudMuteBtn!: HTMLButtonElement;
  private hudLangBtn!: HTMLButtonElement;
  private hudShieldsRow!: HTMLElement;
  private hudBoostFill!: HTMLElement;
  private hudRollTag!: HTMLElement;
  private hudItemBox!: HTMLElement;
  private hudItemIcon!: HTMLElement;
  private hudItemName!: HTMLElement;
  private minimapCanvas!: HTMLCanvasElement;
  private minimapCtx!: CanvasRenderingContext2D;

  // Lobby utility controls
  private lobbyMuteBtn!: HTMLButtonElement;
  private lobbyLangBtn!: HTMLButtonElement;

  constructor(root: HTMLElement, actions: UIActions, inviteCode: string | null, track: SkyTrack = DEFAULT_TRACK) {
    this.root = root;
    this.actions = actions;
    this.track = track;
    this.inviteCodePrefill = inviteCode;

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
    this.root.appendChild(this.hudLayer);

    // Podium layer
    this.podiumLayer = el('div', 'podium-layer hidden');
    this.root.appendChild(this.podiumLayer);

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
    this.hudEventToast.style.color = accent;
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

    this.hudPosVal.textContent = formatOrdinal(local.rank, this.lang);
    this.hudPosTotal.textContent = `/ ${snapshot.racers.length}`;
    const displayLap = Math.max(1, Math.min(TOTAL_LAPS, local.lap || 1));
    this.hudLapVal.textContent = `${displayLap} / ${TOTAL_LAPS}`;

    if (local.ringCombo > 0) {
      this.hudComboPill.textContent = `x${local.ringCombo} ${this.t.ringChain}`;
      this.hudComboPill.classList.remove('hidden');
    } else {
      this.hudComboPill.classList.add('hidden');
    }

    // Incoming lock-on alert
    if (local.incomingLock) {
      this.hudIncoming.textContent = this.t.incomingAlert;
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

    // Boost / Overdrive bar
    const boostPct = Math.max(0, Math.min(100, local.boostEnergy));
    this.hudBoostFill.style.width = `${boostPct}%`;
    this.hudBoostFill.classList.toggle('overdrive-hot', local.pepperTimer > 0 || local.boostTimer > 0);

    // Barrel Roll ready indicator
    if (local.rollCooldown <= 0) {
      this.hudRollTag.textContent = this.t.rollReady;
      this.hudRollTag.classList.add('ready');
    } else {
      this.hudRollTag.textContent = `ROLL ${local.rollCooldown.toFixed(1)}s`;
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
      this.hudItemName.textContent = `${this.t.items[local.item]} [F]`;
    } else {
      this.hudItemBox.classList.remove('rolling');
      this.hudItemBox.classList.add('empty');
      this.hudItemBox.style.borderColor = 'rgba(255,255,255,0.28)';
      this.hudItemIcon.textContent = '?';
      this.hudItemIcon.style.background = 'rgba(255,255,255,0.14)';
      this.hudItemName.textContent = this.t.noItem;
    }

    // Crisp Loop Minimap
    this.drawMinimap(snapshot.racers, local.id);
  }

  private toggleLang(): void {
    this.lang = this.lang === 'en' ? 'es' : 'en';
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

  private copyInviteLink(button: HTMLButtonElement, code: string): void {
    const url = `${window.location.origin}/?room=${encodeURIComponent(code)}`;
    const prev = button.textContent;
    const markCopied = () => {
      button.textContent = this.t.copied;
      button.classList.add('copied');
      window.setTimeout(() => {
        button.textContent = prev;
        button.classList.remove('copied');
      }, 1800);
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
    nameInput.addEventListener('input', () => {
      this.callsign = nameInput.value;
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

    // Primary Actions
    const actionsWrap = el('div', 'lobby-actions');

    const quickBtn = el('button', 'btn btn-primary', this.t.quickPlay);
    quickBtn.type = 'button';
    quickBtn.dataset.testid = 'quick-play-btn';
    quickBtn.addEventListener('click', () => {
      this.actions.onQuickPlay(this.callsign, this.selectedPilot);
    });

    const createBtn = el('button', 'btn btn-secondary', this.t.createRoom);
    createBtn.type = 'button';
    createBtn.dataset.testid = 'create-room-btn';
    createBtn.addEventListener('click', () => {
      this.actions.onCreateRoom(this.callsign, this.selectedPilot);
    });

    // Join by Code row
    const joinGroup = el('div', 'join-row');
    const codeInput = el('input', 'text-input code-input');
    codeInput.type = 'text';
    codeInput.maxLength = 6;
    codeInput.placeholder = this.t.roomCodePlaceholder;
    codeInput.value = this.inviteCodePrefill ?? '';
    codeInput.dataset.testid = 'room-code-input';
    codeInput.addEventListener('input', () => {
      codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    });

    const joinBtn = el('button', 'btn btn-accent', this.t.joinBtn);
    joinBtn.type = 'button';
    joinBtn.dataset.testid = 'join-room-btn';
    const submitJoin = () => {
      const code = codeInput.value.trim().toUpperCase();
      if (code.length !== 6) {
        this.showError('Enter a valid 6-character room code.');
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
      el('span', 'room-code-value', room.code),
    );
    codeMeta.lastElementChild?.setAttribute('data-testid', 'active-room-code');

    const copyBtn = el('button', 'btn btn-accent btn-sm', this.t.copyInvite);
    copyBtn.type = 'button';
    copyBtn.dataset.testid = 'copy-invite-btn';
    copyBtn.addEventListener('click', () => this.copyInviteLink(copyBtn, room.code));

    codeBox.append(codeMeta, copyBtn);
    this.lobbyCard.appendChild(codeBox);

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
    this.hudPosVal = el('span', 'pos-big', '1st');
    this.hudPosVal.dataset.testid = 'hud-position';
    this.hudPosTotal = el('span', 'pos-sub', '/ 6');
    posCard.append(this.hudPosVal, this.hudPosTotal);

    const lapCard = el('div', 'hud-card lap-card');
    lapCard.appendChild(el('span', 'hud-micro-label', this.t.lap));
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
      this.syncUtilityLabels();
    });

    const hudLeaveBtn = el('button', 'pill-btn danger-pill', this.t.leaveRoom);
    hudLeaveBtn.type = 'button';
    hudLeaveBtn.addEventListener('click', () => this.actions.onLeaveRoom());

    topRight.append(this.hudRoomBadge, this.hudLangBtn, this.hudMuteBtn, hudLeaveBtn);
    topRow.append(topLeft, topRight);

    // Center overlays (Countdown, Incoming Coconut Alert, Event Toast)
    const centerOverlay = el('div', 'hud-center-overlay');
    this.hudCountdown = el('div', 'hud-countdown hidden', '3');
    this.hudIncoming = el('div', 'hud-incoming hidden', '');
    this.hudEventToast = el('div', 'hud-toast hidden', '');
    centerOverlay.append(this.hudIncoming, this.hudCountdown, this.hudEventToast);

    // Bottom Row
    const bottomRow = el('div', 'hud-bottom');

    // Bottom-left: Crisp Minimap
    const mapWrap = el('div', 'hud-card minimap-card');
    this.minimapCanvas = document.createElement('canvas');
    this.minimapCanvas.width = 148;
    this.minimapCanvas.height = 148;
    this.minimapCanvas.className = 'minimap-canvas';
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;
    mapWrap.appendChild(this.minimapCanvas);

    // Bottom-center: Shields + Overdrive Bar + Roll status
    const centerHud = el('div', 'hud-card meter-card');
    const meterTop = el('div', 'meter-top-row');
    this.hudShieldsRow = el('div', 'shields-row');
    for (let i = 0; i < MAX_SHIELDS; i++) {
      this.hudShieldsRow.appendChild(el('span', 'shield-pip active'));
    }
    this.hudRollTag = el('span', 'roll-tag ready', this.t.rollReady);
    meterTop.append(this.hudShieldsRow, this.hudRollTag);

    const barOuter = el('div', 'boost-bar-outer');
    this.hudBoostFill = el('div', 'boost-bar-fill');
    barOuter.appendChild(this.hudBoostFill);

    const controlsHint = el('div', 'hud-controls-micro', this.t.controlsShort);
    centerHud.append(meterTop, barOuter, controlsHint);

    // Bottom-right: Active Item Badge
    this.hudItemBox = el('div', 'hud-card item-card');
    this.hudItemBox.dataset.testid = 'hud-item';
    this.hudItemIcon = el('div', 'item-icon', '?');
    this.hudItemName = el('div', 'item-name', this.t.noItem);
    this.hudItemBox.append(this.hudItemIcon, this.hudItemName);
    this.hudItemBox.addEventListener('click', () => this.actions.onTouchItem());

    bottomRow.append(mapWrap, centerHud, this.hudItemBox);

    // Mobile Touch Controls Layer (shown on touch / narrow screens via CSS)
    const touchLayer = this.buildTouchControls();

    this.hudLayer.append(topRow, centerOverlay, bottomRow, touchLayer);
  }

  private buildTouchControls(): HTMLElement {
    const wrap = el('div', 'touch-controls');

    // Left virtual thumb joystick
    const stickBase = el('div', 'touch-stick-base');
    const stickKnob = el('div', 'touch-stick-knob');
    stickBase.appendChild(stickKnob);

    let activePointerId: number | null = null;
    const maxRadius = 42;

    const updateStick = (clientX: number, clientY: number) => {
      const rect = stickBase.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxRadius) {
        dx = (dx / dist) * maxRadius;
        dy = (dy / dist) * maxRadius;
      }
      stickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.actions.onTouchStick(dx / maxRadius, -dy / maxRadius);
    };

    stickBase.addEventListener('pointerdown', (e) => {
      activePointerId = e.pointerId;
      stickBase.setPointerCapture(e.pointerId);
      updateStick(e.clientX, e.clientY);
    });
    stickBase.addEventListener('pointermove', (e) => {
      if (e.pointerId !== activePointerId) return;
      updateStick(e.clientX, e.clientY);
    });
    const resetStick = (e: PointerEvent) => {
      if (e.pointerId !== activePointerId) return;
      activePointerId = null;
      stickKnob.style.transform = 'translate(0px, 0px)';
      this.actions.onTouchStick(0, 0);
    };
    stickBase.addEventListener('pointerup', resetStick);
    stickBase.addEventListener('pointercancel', resetStick);

    // Right arcade action buttons
    const rightBtns = el('div', 'touch-buttons');
    const makeHoldBtn = (label: string, cls: string, onChange: (active: boolean) => void) => {
      const b = el('button', `touch-btn ${cls}`, label);
      b.type = 'button';
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        b.classList.add('pressed');
        onChange(true);
      });
      const release = () => {
        b.classList.remove('pressed');
        onChange(false);
      };
      b.addEventListener('pointerup', release);
      b.addEventListener('pointercancel', release);
      b.addEventListener('pointerleave', release);
      return b;
    };

    const makeTapBtn = (label: string, cls: string, onTap: () => void) => {
      const b = el('button', `touch-btn ${cls}`, label);
      b.type = 'button';
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        b.classList.add('pressed');
        onTap();
        window.setTimeout(() => b.classList.remove('pressed'), 140);
      });
      return b;
    };

    rightBtns.append(
      makeTapBtn('ROLL', 'touch-roll', () => this.actions.onTouchRoll()),
      makeTapBtn('ITEM', 'touch-item', () => this.actions.onTouchItem()),
      makeHoldBtn('DRIFT', 'touch-drift', (a) => this.actions.onTouchDrift(a)),
      makeHoldBtn('FIRE', 'touch-fire', (a) => this.actions.onTouchFire(a)),
    );

    wrap.append(stickBase, rightBtns);
    return wrap;
  }

  private drawMinimap(racers: readonly SnapshotRacer[], localId: string): void {
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const { minX, maxX, minZ, maxZ } = this.track.bounds;
    const pad = 16;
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
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.strokeStyle = '#64ffda';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Start/Finish tick
    const startPt = this.track.sampleAt(0).pos;
    const [sx, sy] = toMap(startPt.x, startPt.z);
    ctx.fillStyle = '#ffd54f';
    ctx.fillRect(sx - 4, sy - 4, 8, 8);

    // Draw racer dots (local player last so always on top)
    const ordered = [...racers].sort((a, b) => (a.id === localId ? 1 : b.id === localId ? -1 : 0));
    for (const r of ordered) {
      const pos = this.track.splineToWorld(r.s, r.lateral, 0);
      const [rx, ry] = toMap(pos.x, pos.z);
      const def = PILOTS[r.pilot];
      const isMe = r.id === localId;
      ctx.beginPath();
      ctx.arc(rx, ry, isMe ? 5.5 : 3.8, 0, Math.PI * 2);
      ctx.fillStyle = isMe ? '#ffffff' : def.primaryColor;
      ctx.fill();
      if (isMe) {
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = def.primaryColor;
        ctx.stroke();
      }
    }
  }

  private renderPodium(): void {
    this.podiumLayer.replaceChildren();
    const snap = this.currentSnapshot;
    const racers = snap ? [...snap.racers].sort((a, b) => a.rank - b.rank) : [];

    const card = el('div', 'podium-card');
    card.appendChild(el('h2', 'podium-title', this.t.podiumTitle));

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
      const tr = el('tr', r.id === this.localPlayerId ? 'is-me' : '');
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
      const inviteBtn = el('button', 'btn btn-accent', this.t.copyInvite);
      inviteBtn.type = 'button';
      const code = this.currentRoom.code;
      inviteBtn.addEventListener('click', () => this.copyInviteLink(inviteBtn, code));
      actionsRow.appendChild(inviteBtn);
    }

    const lobbyBtn = el('button', 'btn btn-secondary', this.t.backToLobby);
    lobbyBtn.type = 'button';
    lobbyBtn.addEventListener('click', () => this.actions.onLeaveRoom());
    actionsRow.appendChild(lobbyBtn);

    card.appendChild(actionsRow);
    this.podiumLayer.appendChild(card);
  }
}
