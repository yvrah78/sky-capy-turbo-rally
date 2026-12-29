import './styles.css';
import { validateRoomCode } from '../shared/protocol.js';
import type { GameEvent, RaceSnapshotPayload, RoomStatePayload } from '../shared/types.js';
import { ArcadeAudio } from './audio.js';
import { InputController } from './controls.js';
import { GameNetwork } from './network.js';
import { GameRenderer } from './scene/renderer.js';
import { GameUI } from './ui.js';
import { DEFAULT_WORLD_ID, validateWorldId, type WorldId } from '../shared/worlds.js';

function readInviteRoomCode(): string | null {
  const params = new URLSearchParams(window.location.search);
  return validateRoomCode(params.get('room'));
}

function setUrlRoomCode(code: string | null): void {
  const url = new URL(window.location.href);
  if (code) {
    url.searchParams.set('room', code);
  } else {
    url.searchParams.delete('room');
  }
  window.history.replaceState({}, '', url.toString());
}

function bootstrap(): void {
  const canvasRoot = document.getElementById('canvas-root');
  const uiRoot = document.getElementById('ui-root');
  if (!canvasRoot || !uiRoot) return;

  const audio = new ArcadeAudio();
  const renderer = new GameRenderer(canvasRoot);
  const inviteCode = readInviteRoomCode();

  let localPlayerId: string | null = null;
  let currentRoom: RoomStatePayload | null = null;
  let currentName = 'SkyCapy';
  let lastProcessedEventId = 0;

  const controls = new InputController(canvasRoot, () => {
    audio.unlock();
  });

  const network = new GameNetwork({
    onStatus(status) {
      ui.setConnectionStatus(status);
    },
    onWelcome(playerId) {
      localPlayerId = playerId;
      renderer.setLocalPlayerId(playerId);
      ui.setLocalPlayerId(playerId);
    },
    onRoomState(room) {
      const prevPhase = currentRoom?.phase;
      currentRoom = room;
      setUrlRoomCode(room.code);
      ui.setRoomState(room);

      const roomWorld = validateWorldId(room.worldId) ?? DEFAULT_WORLD_ID;
      renderer.setWorld(roomWorld);
      ui.setActiveWorld(roomWorld);
      audio.setWorldTheme(roomWorld);

      if (room.phase === 'lobby') {
        controls.setEnabled(false);
        audio.setRacingIntensity(false);
        renderer.setMode('showroom');
      } else if (room.phase === 'countdown' || room.phase === 'racing') {
        controls.setEnabled(true);
        audio.setRacingIntensity(true);
        if (prevPhase !== 'countdown' && prevPhase !== 'racing') {
          lastProcessedEventId = 0;
        }
        renderer.setMode('race');
      } else if (room.phase === 'finished') {
        controls.setEnabled(false);
        audio.setRacingIntensity(false);
      }
    },
    onSnapshot(snapshot) {
      handleSnapshot(snapshot);
    },
    onError(_code, message) {
      ui.showError(message);
    },
  });

  const ui = new GameUI(
    uiRoot,
    {
      onSelectPilot(pilot) {
        audio.unlock();
        renderer.setShowroomPilot(pilot);
        if (currentRoom && currentRoom.phase === 'lobby') {
          network.updateProfile(currentName, pilot);
        }
      },
      onQuickPlay(name, pilot, worldId) {
        audio.unlock();
        currentName = name;
        network.createRoom(name, pilot, true, worldId);
      },
      onCreateRoom(name, pilot, worldId) {
        audio.unlock();
        currentName = name;
        network.createRoom(name, pilot, false, worldId);
      },
      onSelectWorld(worldId) {
        audio.unlock();
        network.setWorld(worldId);
      },
      onJoinRoom(code, name, pilot) {
        audio.unlock();
        currentName = name;
        network.joinRoom(code, name, pilot);
      },
      onToggleReady(ready) {
        audio.unlock();
        network.setReady(ready);
      },
      onStartRace() {
        audio.unlock();
        network.startRace();
      },
      onRematch() {
        audio.unlock();
        lastProcessedEventId = 0;
        network.rematch();
      },
      onLeaveRoom() {
        audio.unlock();
        network.leaveRoom();
        currentRoom = null;
        setUrlRoomCode(null);
        controls.setEnabled(false);
        audio.setRacingIntensity(false);
        renderer.setMode('showroom');
        ui.setRoomState(null);
      },
      onToggleMute() {
        audio.unlock();
        return audio.toggleMute();
      },
      onTouchStick(steer, pitch) {
        controls.setTouchStick(steer, pitch);
      },
      onTouchFire(active) {
        controls.setTouchFire(active);
      },
      onTouchDrift(active) {
        controls.setTouchDrift(active);
      },
      onTouchRoll() {
        controls.triggerRoll();
      },
      onTouchItem() {
        controls.triggerItem();
      },
    },
    inviteCode,
  );

  // Entry-lobby world preview (before a room exists): show the chosen world in the showroom.
  ui.onWorldPreview((worldId: WorldId) => {
    if (currentRoom) return;
    renderer.setWorld(worldId);
    audio.setWorldTheme(worldId);
  });
  {
    const initial = ui.getSelectedWorld();
    renderer.setWorld(initial);
    audio.setWorldTheme(initial);
  }

  function handleSnapshot(snapshot: RaceSnapshotPayload): void {
    if (snapshot.worldId) {
      const w = validateWorldId(snapshot.worldId);
      if (w) {
        renderer.setWorld(w);
        ui.setActiveWorld(w);
        audio.setWorldTheme(w);
      }
    }
    renderer.applySnapshot(snapshot);
    ui.updateSnapshot(snapshot);
    ui.updateRivalMarkers(renderer.getRivalScreenMarkers(localPlayerId), snapshot, localPlayerId);

    const meNow = snapshot.racers.find((r) => r.id === localPlayerId);
    if (meNow) {
      audio.setRaceDynamics({
        phase: snapshot.phase,
        lap: meNow.lap,
        rank: meNow.rank,
        total: snapshot.racers.length,
        boosting: meNow.boostTimer > 0 || meNow.pepperTimer > 0,
        drafting: meNow.drafting === true,
      });
    }

    if (snapshot.phase === 'finished') {
      renderer.setMode('podium', snapshot.racers);
    }

    // Play drift spark audio when local player is drifting
    const me = snapshot.racers.find((r) => r.id === localPlayerId);
    if (me && me.driftTier > 0) {
      audio.playDriftSpark(me.driftTier);
    }

    for (const ev of snapshot.events) {
      if (ev.id <= lastProcessedEventId) continue;
      lastProcessedEventId = ev.id;
      handleEventAudioAndToast(ev);
    }
  }

  function handleEventAudioAndToast(ev: GameEvent): void {
    const isMe = ev.racerId === localPlayerId;
    const hitMe = ev.targetId === localPlayerId;

    switch (ev.kind) {
      case 'countdown':
        audio.playCountdown(ev.value ?? 0);
        break;
      case 'fire':
        if (isMe) audio.playBlaster();
        break;
      case 'roll':
        if (isMe) audio.playBarrelRoll();
        break;
      case 'ring':
        if (isMe) audio.playRing(ev.value ?? 1);
        break;
      case 'pad':
        if (isMe) audio.playBoostPad();
        break;
      case 'drift_boost':
        if (isMe) audio.playDriftBoost(ev.value ?? 1);
        break;
      case 'crate':
        if (isMe) audio.playCratePickup();
        break;
      case 'item_ready':
        if (isMe) audio.playItemReady();
        break;
      case 'coconut_launch':
        if (isMe || hitMe) audio.playCoconutLaunch();
        break;
      case 'pepper':
        if (isMe) audio.playPepper();
        break;
      case 'shield_wave':
        audio.playShieldWave();
        break;
      case 'jam_drop':
      case 'jam_hit':
        if (isMe || hitMe) audio.playJam();
        break;
      case 'hit':
        if (isMe || hitMe) audio.playHit();
        break;
      case 'deflect':
        if (isMe) {
          audio.playDeflect();
          ui.showLocalizedToast('toastDeflect', '#64ffda');
        }
        break;
      case 'pinata':
        if (isMe) {
          audio.playPinata();
          ui.showLocalizedToast('toastPinata', '#ffd54f');
        }
        break;
      case 'lap':
        if (isMe) {
          audio.playLap();
          if ((ev.value ?? 0) === 3) {
            ui.showLocalizedToast('toastFinalLap', '#ff8a65');
          }
        }
        break;
      case 'recover':
        if (isMe) ui.showHudToast(document.documentElement.lang === 'es' ? '¡De vuelta a la pista!' : 'Back on track!', '#7dffe0');
        break;
      case 'hazard':
        if (isMe) audio.playHit();
        break;
      case 'finish':
        if (isMe) audio.playFinish();
        break;
    }
  }

  // Send inputs smoothly at 20 Hz while in countdown/racing
  let inputAccum = 0;
  renderer.setFrameHook((dt) => {
    if (!currentRoom || (currentRoom.phase !== 'countdown' && currentRoom.phase !== 'racing')) {
      return;
    }
    inputAccum += dt;
    if (inputAccum >= 0.05) {
      inputAccum = Math.min(0.05, inputAccum - 0.05);
      network.sendInput(controls.sampleInput());
    }
  });

  renderer.start();
  network.connect();
}

bootstrap();
