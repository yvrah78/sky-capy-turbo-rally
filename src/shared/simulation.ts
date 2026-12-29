import {
  BASE_CRUISE_SPEED,
  BOOST_SPEED_BONUS,
  BOT_ROSTER,
  BOT_RUBBERBAND_MAX_BONUS,
  BOT_RUBBERBAND_MAX_PENALTY,
  BUMP_RADIUS,
  BUMP_S_WINDOW,
  COCONUT_COMEBACK_HOMING_GAIN,
  COCONUT_HOMING_GAIN,
  COUNTDOWN_SECONDS,
  CRATE_RESPAWN_SEC,
  DRIFT_BOOST_ENERGY,
  DRIFT_BOOST_SECONDS,
  DRIFT_CHARGE_MAX_SEC,
  DRIFT_COUNTERSTEER_BONUS,
  DRIFT_TIER1_CHARGE_SEC,
  DRIFT_TIER2_CHARGE_SEC,
  DRIFT_TIER3_CHARGE_SEC,
  FIRE_COOLDOWN,
  MAX_ALTITUDE_SPEED,
  MAX_LATERAL_SPEED,
  MAX_NORMAL_SPEED,
  MAX_SHIELDS,
  MIN_RACERS_WITH_BOTS,
  MIN_STUN_SPEED,
  PEPPER_COMEBACK_DURATION_SEC,
  PEPPER_DURATION_SEC,
  PEPPER_SPEED_BONUS,
  PINATA_RESPAWN_SEC,
  RING_COMBO_MAX,
  RING_COMBO_SPEED_CAP,
  RING_COMBO_SPEED_PER,
  RING_COMBO_WINDOW_SEC,
  ROLL_COOLDOWN,
  ROLL_DURATION,
  TOTAL_LAPS,
  TRACK_CRUISE_ALTITUDE,
  TRACK_HALF_WIDTH,
  TRACK_MAX_ALTITUDE,
  TRACK_MIN_ALTITUDE,
  TRACK_SOFT_WALL,
  START_GHOST_SEC,
  START_GRID_ROW_GAP,
  START_GRID_COL_OFFSET,
  RUBBERBAND_TRAIL_GAP_START,
  RUBBERBAND_TRAIL_MAX_BONUS,
  RUBBERBAND_LEAD_GAP_START,
  RUBBERBAND_LEAD_MAX_PENALTY,
  SLIPSTREAM_MIN_GAP,
  SLIPSTREAM_MAX_GAP,
  SLIPSTREAM_LATERAL,
  SLIPSTREAM_SPEED_BONUS,
  SLIPSTREAM_TRAIL_BONUS,
  RECOVERY_SLOW_SPEED,
  RECOVERY_SLOW_TIME_SEC,
  RECOVERY_WALL_TIME_SEC,
  RECOVERY_BOOST_SEC,
  HAZARD_SPEED_FACTOR,
  HAZARD_HIT_COOLDOWN_SEC,
} from './constants.js';
import type { WorldHazard, WorldId } from './worlds.js';
import { DEFAULT_WORLD_ID, getWorldHazards } from './worlds.js';
import { DEFAULT_TRACK, SkyTrack } from './track.js';
import type { BotPersonality } from './constants.js';
import type {
  GameEvent,
  HazardState,
  ItemId,
  PilotId,
  PlayerInput,
  ProjectileState,
  RaceSnapshotPayload,
  RacerState,
  RoomPhase,
  SnapshotRacer,
} from './types.js';

export const NEUTRAL_INPUT: PlayerInput = {
  seq: 0,
  steer: 0,
  pitch: 0,
  drift: false,
  fire: false,
  roll: false,
  useItem: false,
};

export interface ParticipantSpec {
  id: string;
  name: string;
  pilot: PilotId;
  isHost: boolean;
  ready: boolean;
}

export class RaceSimulation {
  readonly track: SkyTrack;
  phase: RoomPhase = 'lobby';
  tick = 0;
  countdownTimer = 0;
  lastCountdownWhole = -1;
  raceElapsedMs = 0;
  firstHumanFinishMs: number | null = null;

  racers: RacerState[] = [];
  projectiles: ProjectileState[] = [];
  hazards: HazardState[] = [];
  crateCooldowns: number[];
  pinataCooldowns: number[];

  private nextEventId = 1;
  private nextEntitySeq = 1;
  private ringCooldownByRacer = new Map<string, Map<number, number>>();
  private padCooldownByRacer = new Map<string, Map<number, number>>();
  private prevDriftByRacer = new Map<string, boolean>();
  private rng: () => number;
  private botStyleById = new Map<string, { personality: BotPersonality; pace: number }>();

  /** v22 catch-up: world hazards for this race (empty on the classic Sunset world). */
  readonly worldId: WorldId;
  readonly worldHazards: readonly WorldHazard[];
  private prevStunByRacer = new Map<string, number>();
  private slowTimeByRacer = new Map<string, number>();
  private wallTimeByRacer = new Map<string, number>();
  private hazardCooldownByRacer = new Map<string, number>();
  private draftingIds = new Set<string>();

  constructor(
    track: SkyTrack = DEFAULT_TRACK,
    rng: () => number = Math.random,
    worldId: WorldId = DEFAULT_WORLD_ID,
  ) {
    this.track = track;
    this.rng = rng;
    this.worldId = worldId;
    this.worldHazards = getWorldHazards(worldId);
    this.crateCooldowns = new Array(track.crates.length).fill(0);
    this.pinataCooldowns = new Array(track.pinatas.length).fill(0);
  }

  startRace(humans: ParticipantSpec[]): GameEvent[] {
    const events: GameEvent[] = [];
    this.phase = 'countdown';
    this.tick = 0;
    this.countdownTimer = COUNTDOWN_SECONDS;
    this.lastCountdownWhole = COUNTDOWN_SECONDS;
    this.raceElapsedMs = 0;
    this.firstHumanFinishMs = null;
    this.projectiles = [];
    this.hazards = [];
    this.crateCooldowns.fill(0);
    this.pinataCooldowns.fill(0);
    this.ringCooldownByRacer.clear();
    this.padCooldownByRacer.clear();
    this.prevDriftByRacer.clear();
    this.botStyleById.clear();
    this.prevStunByRacer.clear();
    this.slowTimeByRacer.clear();
    this.wallTimeByRacer.clear();
    this.hazardCooldownByRacer.clear();
    this.draftingIds.clear();

    const participants: Array<ParticipantSpec & { isBot: boolean }> = humans.map((h) => ({
      ...h,
      isBot: false,
    }));

    // Fill remaining grid slots up to MIN_RACERS_WITH_BOTS with lively AI bots
    const botsNeeded = Math.max(0, MIN_RACERS_WITH_BOTS - participants.length);
    for (let i = 0; i < botsNeeded; i++) {
      const botDef = BOT_ROSTER[i % BOT_ROSTER.length]!;
      this.botStyleById.set(`bot-${i + 1}`, {
        personality: botDef.personality ?? 'cruiser',
        pace: botDef.pace ?? 1,
      });
      participants.push({
        id: `bot-${i + 1}`,
        name: `${botDef.name} [AI]`,
        pilot: botDef.pilot,
        isHost: false,
        ready: true,
        isBot: true,
      });
    }

    const L = this.track.length;
    this.racers = participants.map((p, idx) => {
      const row = Math.floor(idx / 2);
      const col = idx % 2 === 0 ? -START_GRID_COL_OFFSET : START_GRID_COL_OFFSET;
      const startOffset = 10 + row * START_GRID_ROW_GAP;
      const startS = this.track.wrapS(L - startOffset);
      return {
        id: p.id,
        name: p.name,
        pilot: p.pilot,
        isBot: p.isBot,
        isHost: p.isHost,
        ready: true,
        connected: true,
        s: startS,
        lateral: col,
        altitude: TRACK_CRUISE_ALTITUDE,
        latVel: 0,
        altVel: 0,
        speed: 0,
        headingOffset: 0,
        bankAngle: 0,
        pitchAngle: 0,
        lap: 0,
        totalProgress: -startOffset,
        rank: idx + 1,
        finished: false,
        finishTimeMs: null,
        shields: MAX_SHIELDS,
        boostEnergy: 25,
        boostTimer: 0,
        pepperTimer: 0,
        driftDir: 0,
        driftCharge: 0,
        driftTier: 0,
        rollTimer: 0,
        rollDir: 1,
        rollCooldown: 0,
        fireCooldown: 0,
        stunTimer: 0,
        jamTimer: 0,
        ringCombo: 0,
        ringComboTimer: 0,
        item: null,
        pendingItem: null,
        itemRouletteTimer: 0,
        incomingLock: false,
        stats: {
          hits: 0,
          rings: 0,
          deflections: 0,
          pinatas: 0,
        },
      };
    });

    events.push(this.emit('countdown', { value: COUNTDOWN_SECONDS }));
    return events;
  }

  resetToLobby(): void {
    this.phase = 'lobby';
    this.countdownTimer = 0;
    this.raceElapsedMs = 0;
    this.firstHumanFinishMs = null;
    this.racers = [];
    this.projectiles = [];
    this.hazards = [];
  }

  removeHuman(playerId: string): void {
    const r = this.racers.find((x) => x.id === playerId);
    if (r) {
      r.connected = false;
      r.isBot = true; // AI takes over smoothly if they disconnect mid-race
    }
  }

  step(dt: number, humanInputs: ReadonlyMap<string, PlayerInput>): GameEvent[] {
    const events: GameEvent[] = [];
    this.tick++;

    if (this.phase === 'lobby' || this.phase === 'finished') {
      return events;
    }

    if (this.phase === 'countdown') {
      this.countdownTimer -= dt;
      const whole = Math.max(0, Math.ceil(this.countdownTimer));
      if (whole !== this.lastCountdownWhole && whole > 0) {
        this.lastCountdownWhole = whole;
        events.push(this.emit('countdown', { value: whole }));
      }
      if (this.countdownTimer <= 0) {
        this.phase = 'racing';
        this.countdownTimer = 0;
        events.push(this.emit('countdown', { value: 0 }));
        // Starting line launch pop!
        for (const r of this.racers) {
          r.speed = BASE_CRUISE_SPEED * 0.72;
          r.boostTimer = 0.65;
        }
      }
      return events;
    }

    // Active Racing phase
    this.raceElapsedMs += Math.round(dt * 1000);

    // Tick respawning track props
    for (let i = 0; i < this.crateCooldowns.length; i++) {
      if (this.crateCooldowns[i]! > 0) {
        this.crateCooldowns[i] = Math.max(0, this.crateCooldowns[i]! - dt);
      }
    }
    for (let i = 0; i < this.pinataCooldowns.length; i++) {
      if (this.pinataCooldowns[i]! > 0) {
        this.pinataCooldowns[i] = Math.max(0, this.pinataCooldowns[i]! - dt);
      }
    }

    // Clear incoming lock indicators (recomputed during projectile update)
    for (const r of this.racers) {
      r.incomingLock = false;
    }

    // Step each racer
    for (const r of this.racers) {
      const input = r.isBot || r.finished
        ? this.computeBotInput(r)
        : (humanInputs.get(r.id) ?? NEUTRAL_INPUT);
      this.stepRacer(r, input, dt, events);
    }

    // Step projectiles (plasma bolts & homing Comet Coconuts)
    this.stepProjectiles(dt, events);

    // Step hazards (Sticky Jam Clouds)
    this.stepHazards(dt, events);

    // Start-collision grace: karts pass through each other for the first seconds so a
    // messy launch cannot scatter the pack (server-authoritative for every racer).
    // During the grace window karts still separate gently (never overlap) but get no
    // elastic knock-back, so nobody is punted sideways off the racing line at launch.
    this.resolveRacerBumps(this.isStartGraceActive());

    // World hazards (lava vents, energy barriers, ice patches, sand drifts)
    this.stepWorldHazards(dt, events);

    // Update live rankings
    this.updateRankings();

    // Check race finish condition
    const activeHumans = this.racers.filter((r) => !r.isBot && r.connected);
    const finishedHumans = activeHumans.filter((r) => r.finished);

    if (activeHumans.length > 0 && finishedHumans.length > 0 && this.firstHumanFinishMs === null) {
      this.firstHumanFinishMs = this.raceElapsedMs;
    }

    const allHumansDone = activeHumans.length > 0 && finishedHumans.length === activeHumans.length;
    const finishGraceExpired =
      this.firstHumanFinishMs !== null && this.raceElapsedMs - this.firstHumanFinishMs >= 12000;
    const allRacersDone = this.racers.every((r) => r.finished);

    if (allRacersDone || allHumansDone || finishGraceExpired) {
      // Assign projected finish times for any unfinished racers so podium table is complete
      for (const r of this.racers) {
        if (!r.finished) {
          const remainingDist = Math.max(5, TOTAL_LAPS * this.track.length - r.totalProgress);
          const estExtraMs = Math.round((remainingDist / Math.max(45, r.speed || BASE_CRUISE_SPEED)) * 1000);
          r.finishTimeMs = this.raceElapsedMs + estExtraMs;
          r.finished = true;
        }
      }
      this.updateRankings();
      this.phase = 'finished';
    }

    return events;
  }

  private emit(kind: GameEvent['kind'], extra: Omit<GameEvent, 'id' | 'kind'> = {}): GameEvent {
    return {
      id: this.nextEventId++,
      kind,
      ...extra,
    };
  }

  private stepRacer(r: RacerState, input: PlayerInput, dt: number, events: GameEvent[]): void {
    // Cooldowns & timers
    r.boostTimer = Math.max(0, r.boostTimer - dt);
    r.pepperTimer = Math.max(0, r.pepperTimer - dt);
    r.rollTimer = Math.max(0, r.rollTimer - dt);
    r.rollCooldown = Math.max(0, r.rollCooldown - dt);
    r.fireCooldown = Math.max(0, r.fireCooldown - dt);
    r.stunTimer = Math.max(0, r.stunTimer - dt);
    r.jamTimer = Math.max(0, r.jamTimer - dt);

    if (r.ringComboTimer > 0) {
      r.ringComboTimer = Math.max(0, r.ringComboTimer - dt);
      if (r.ringComboTimer === 0) r.ringCombo = 0;
    }

    // Item roulette lock-in
    if (r.itemRouletteTimer > 0) {
      r.itemRouletteTimer = Math.max(0, r.itemRouletteTimer - dt);
      if (r.itemRouletteTimer === 0 && r.pendingItem) {
        r.item = r.pendingItem;
        r.pendingItem = null;
        events.push(this.emit('item_ready', { racerId: r.id, item: r.item }));
      }
    }

    // Recharge shields back to full after recovering from a shield-break stun
    if (r.shields === 0 && r.stunTimer === 0) {
      r.shields = MAX_SHIELDS;
    }

    // Decay per-racer ring & pad touch cooldowns
    this.decayMapCooldowns(this.ringCooldownByRacer.get(r.id), dt);
    this.decayMapCooldowns(this.padCooldownByRacer.get(r.id), dt);

    const steer = r.stunTimer > 0 ? Math.sin(this.raceElapsedMs * 0.025) * 0.45 : input.steer;
    const pitch = r.stunTimer > 0 ? 0 : input.pitch;

    // Trigger Barrel Roll
    if (input.roll && r.rollCooldown <= 0 && r.stunTimer <= 0 && !r.finished) {
      r.rollTimer = ROLL_DURATION;
      r.rollCooldown = ROLL_COOLDOWN;
      r.rollDir = steer < -0.1 ? -1 : 1;
      r.boostTimer = Math.max(r.boostTimer, 0.35);
      events.push(
        this.emit('roll', { racerId: r.id, s: r.s, lateral: r.lateral, altitude: r.altitude }),
      );
    }

    // Trigger Twin Plasma Blaster
    if (input.fire && r.fireCooldown <= 0 && r.stunTimer <= 0 && !r.finished) {
      r.fireCooldown = FIRE_COOLDOWN;
      this.spawnPlasmaBolt(r, events);
    }

    // Trigger Active Item
    if (input.useItem && r.item && r.stunTimer <= 0 && !r.finished) {
      this.activateItem(r, r.item, events);
      r.item = null;
    }

    // Drift & Overdrive Boost mechanics
    const wasDrifting = this.prevDriftByRacer.get(r.id) ?? false;
    const wantsDrift = input.drift && r.stunTimer <= 0 && !r.finished;
    const turningHard = Math.abs(steer) > 0.16;

    let overdriveActive = false;
    if (wantsDrift && (turningHard || r.driftDir !== 0)) {
      if (r.driftDir === 0) {
        r.driftDir = steer >= 0 ? 1 : -1;
      }
      // Counter-steering (wiggling against the drift direction) charges slightly faster,
      // rewarding active iPhone thumb play without being required.
      const counterSteer = steer * r.driftDir < -0.25 ? 1 + DRIFT_COUNTERSTEER_BONUS : 1;
      r.driftCharge = Math.min(DRIFT_CHARGE_MAX_SEC, r.driftCharge + dt * counterSteer);
      r.driftTier =
        r.driftCharge >= DRIFT_TIER3_CHARGE_SEC
          ? 3
          : r.driftCharge >= DRIFT_TIER2_CHARGE_SEC
            ? 2
            : r.driftCharge >= DRIFT_TIER1_CHARGE_SEC
              ? 1
              : 0;
    } else {
      if (wasDrifting && r.driftTier > 0) {
        // Release Drift Turbo! tier 1 = mini, 2 = super, 3 = ultra
        const tier = Math.min(3, r.driftTier);
        const bonusSec = DRIFT_BOOST_SECONDS[tier] ?? 0.7;
        const energyGain = DRIFT_BOOST_ENERGY[tier] ?? 10;
        r.boostTimer = Math.max(r.boostTimer, bonusSec);
        r.boostEnergy = Math.min(100, r.boostEnergy + energyGain);
        events.push(
          this.emit('drift_boost', {
            racerId: r.id,
            value: tier,
            s: r.s,
            lateral: r.lateral,
            altitude: r.altitude,
          }),
        );
      }
      r.driftDir = 0;
      r.driftCharge = 0;
      r.driftTier = 0;

      // Holding Shift while going straight burns Overdrive bar smoothly
      if (wantsDrift && r.boostEnergy >= 18) {
        overdriveActive = true;
        r.boostEnergy = Math.max(0, r.boostEnergy - dt * 36);
      }
    }
    this.prevDriftByRacer.set(r.id, r.driftDir !== 0);

    // Automatic surge celebration if boost energy hits 100
    if (r.boostEnergy >= 100) {
      r.boostEnergy = 45;
      r.boostTimer = Math.max(r.boostTimer, 1.25);
      events.push(
        this.emit('drift_boost', {
          racerId: r.id,
          value: 2,
          s: r.s,
          lateral: r.lateral,
          altitude: r.altitude,
        }),
      );
    }

    // Target forward speed calculation
    const groundEffect = r.altitude < 3.4 ? 5.5 : 0;
    const ringBonus = Math.min(RING_COMBO_SPEED_CAP, r.ringCombo * RING_COMBO_SPEED_PER);
    let targetSpeed = BASE_CRUISE_SPEED + groundEffect + ringBonus;

    if (r.driftDir !== 0) {
      targetSpeed *= 0.94;
    }
    if (r.boostTimer > 0 || overdriveActive) {
      targetSpeed = Math.max(targetSpeed, MAX_NORMAL_SPEED + BOOST_SPEED_BONUS);
    }
    if (r.pepperTimer > 0) {
      targetSpeed = MAX_NORMAL_SPEED + PEPPER_SPEED_BONUS;
    }
    if (r.jamTimer > 0 && r.pepperTimer <= 0) {
      targetSpeed *= 0.62;
    }
    if (r.stunTimer > 0) {
      targetSpeed = MIN_STUN_SPEED;
    }

    // Mild friendly rubber-banding for AI bots so races stay competitive and exciting
    if (r.isBot && !r.finished) {
      const style = this.botStyleById.get(r.id);
      targetSpeed *= style?.pace ?? 1;
      // Disconnected humans taken over by AI keep neutral pace.
      const leadProgress = this.getLeadHumanProgress();
      if (leadProgress !== null && style) {
        const gap = leadProgress - r.totalProgress;
        // Subtle, bounded rubber-banding: catch-up only when far behind, gentle ease-off
        // only when far ahead. Never exceeds normal boost capability.
        if (gap > 110) {
          targetSpeed += Math.min(BOT_RUBBERBAND_MAX_BONUS, (gap - 110) * 0.06);
        } else if (gap < -130) {
          targetSpeed -= Math.min(BOT_RUBBERBAND_MAX_PENALTY, (-gap - 130) * 0.05);
        }
      }
    }

    // v22 catch-up: mild pack rubber-banding + slipstream (applies to humans and bots alike)
    if (!r.finished && r.stunTimer <= 0) {
      targetSpeed += this.computeCatchUpBonus(r);
    }

    const accel = targetSpeed > r.speed ? 48 : 34;
    if (r.speed < targetSpeed) {
      r.speed = Math.min(targetSpeed, r.speed + accel * dt);
    } else {
      r.speed = Math.max(targetSpeed, r.speed - accel * dt);
    }

    // Lateral velocity & smooth, controllable drift bite
    let driftBias = 0;
    if (r.driftDir !== 0) {
      // Attenuate drift slide smoothly near the outer soft wall so drifting never fights the guardrail
      const towardWall = r.lateral * r.driftDir;
      const wallFade =
        towardWall > TRACK_SOFT_WALL - 3.5
          ? Math.max(0, 1 - (towardWall - (TRACK_SOFT_WALL - 3.5)) / 3.5)
          : 1;
      // Full bite while carving into or holding the turn; gentler when neutral/counter-steering
      const steerFactor = steer * r.driftDir > 0.15 ? 1.0 : steer * r.driftDir < -0.15 ? 0.55 : 0.45;
      driftBias = r.driftDir * 6.5 * wallFade * steerFactor;
    }
    const desiredLatVel = Math.max(
      -MAX_LATERAL_SPEED * 1.08,
      Math.min(MAX_LATERAL_SPEED * 1.08, steer * MAX_LATERAL_SPEED + driftBias),
    );
    const latSmooth = 1 - Math.exp(-10.5 * dt);
    r.latVel += (desiredLatVel - r.latVel) * latSmooth;
    r.lateral += r.latVel * dt;

    // Smooth elastic boundary guidance (glides along rail instead of harsh pinball bounce)
    if (r.lateral > TRACK_SOFT_WALL) {
      const pen = r.lateral - TRACK_SOFT_WALL;
      r.latVel -= pen * 30 * dt;
      if (r.lateral > TRACK_HALF_WIDTH) {
        r.lateral = TRACK_HALF_WIDTH;
        r.latVel = Math.min(r.latVel, -Math.min(2.0, Math.abs(r.latVel) * 0.18));
      }
    } else if (r.lateral < -TRACK_SOFT_WALL) {
      const pen = -TRACK_SOFT_WALL - r.lateral;
      r.latVel += pen * 30 * dt;
      if (r.lateral < -TRACK_HALF_WIDTH) {
        r.lateral = -TRACK_HALF_WIDTH;
        r.latVel = Math.max(r.latVel, Math.min(2.0, Math.abs(r.latVel) * 0.18));
      }
    }

    // Altitude control (W/Up climbs to aerial rings, S/Down dives to boost deck)
    let desiredAltVel = pitch * MAX_ALTITUDE_SPEED;
    if (Math.abs(pitch) < 0.05) {
      // Gentle comfort spring only when very close to extremes
      if (r.altitude > TRACK_MAX_ALTITUDE - 0.8) {
        desiredAltVel = -2.2;
      } else if (r.altitude < TRACK_MIN_ALTITUDE + 0.3) {
        desiredAltVel = 1.5;
      } else {
        desiredAltVel = 0;
      }
    }
    const altSmooth = 1 - Math.exp(-9.5 * dt);
    r.altVel += (desiredAltVel - r.altVel) * altSmooth;
    r.altitude = Math.max(
      TRACK_MIN_ALTITUDE,
      Math.min(TRACK_MAX_ALTITUDE, r.altitude + r.altVel * dt),
    );

    // Frame-rate-independent visual attitude angles for juicy, fluid kart animation
    const attSmooth = 1 - Math.exp(-11 * dt);
    const pitchSmooth = 1 - Math.exp(-10 * dt);
    const targetBank = steer * 0.5 + r.driftDir * 0.2;
    r.bankAngle += (targetBank - r.bankAngle) * attSmooth;
    const targetHeading = steer * 0.22 + r.driftDir * 0.26;
    r.headingOffset += (targetHeading - r.headingOffset) * attSmooth;
    const targetPitch = (r.altVel / MAX_ALTITUDE_SPEED) * 0.34;
    r.pitchAngle += (targetPitch - r.pitchAngle) * pitchSmooth;

    // Advance forward along closed spline & track lap crossings
    const prevS = r.s;
    const ds = r.speed * dt;
    const L = this.track.length;
    const nextRawS = prevS + ds;
    r.s = this.track.wrapS(nextRawS);

    if (prevS > L * 0.72 && r.s < L * 0.28) {
      r.lap += 1;
      if (r.lap > 1 && r.lap <= TOTAL_LAPS) {
        events.push(this.emit('lap', { racerId: r.id, value: r.lap }));
      } else if (r.lap > TOTAL_LAPS && !r.finished) {
        r.finished = true;
        r.finishTimeMs = this.raceElapsedMs;
        events.push(this.emit('finish', { racerId: r.id, value: r.finishTimeMs }));
      }
    }

    r.totalProgress = r.lap === 0 ? r.s - L : (r.lap - 1) * L + r.s;

    // Check track pickups & targets (swept along [prevS, r.s] so Turbo Pepper never tunnels)
    if (!r.finished) {
      this.checkTrackFeatures(r, prevS, events);
    }

    this.updateRecovery(r, dt, events);
  }

  /** True during the first START_GHOST_SEC of racing (start-collision grace). */
  isStartGraceActive(): boolean {
    return this.phase === 'racing' && this.raceElapsedMs < START_GHOST_SEC * 1000;
  }

  /**
   * Mild Mario-Kart-style catch-up, computed from race positions only (fair, deterministic):
   * - trailing racers gain a small speed bonus that grows with the gap to the leader;
   * - a runaway leader eases off slightly;
   * - slipstream: sitting just behind another racer in its wake grants a draft boost,
   *   stronger for trailing racers.
   */
  computeCatchUpBonus(r: RacerState): number {
    let bonus = 0;
    let leaderProgress = -Infinity;
    for (const o of this.racers) leaderProgress = Math.max(leaderProgress, o.totalProgress);
    const gapToLeader = leaderProgress - r.totalProgress;
    if (r.rank > 1 && gapToLeader > RUBBERBAND_TRAIL_GAP_START) {
      bonus += Math.min(
        RUBBERBAND_TRAIL_MAX_BONUS,
        (gapToLeader - RUBBERBAND_TRAIL_GAP_START) * 0.045,
      );
    }
    if (r.rank === 1) {
      let second = -Infinity;
      for (const o of this.racers) if (o !== r) second = Math.max(second, o.totalProgress);
      const lead = second === -Infinity ? 0 : r.totalProgress - second;
      if (lead > RUBBERBAND_LEAD_GAP_START) {
        bonus -= Math.min(RUBBERBAND_LEAD_MAX_PENALTY, (lead - RUBBERBAND_LEAD_GAP_START) * 0.03);
      }
    }
    if (this.isDrafting(r)) {
      bonus += SLIPSTREAM_SPEED_BONUS + (r.rank > 1 && gapToLeader > RUBBERBAND_TRAIL_GAP_START ? SLIPSTREAM_TRAIL_BONUS : 0);
    }
    return bonus;
  }

  /** Slipstream check: another racer SLIPSTREAM_MIN_GAP..MAX_GAP ahead, close laterally/vertically. */
  isDrafting(r: RacerState): boolean {
    if (r.finished) return false;
    for (const o of this.racers) {
      if (o === r) continue;
      const ds = this.track.signedDeltaS(r.s, o.s);
      if (ds < SLIPSTREAM_MIN_GAP || ds > SLIPSTREAM_MAX_GAP) continue;
      if (Math.abs(o.lateral - r.lateral) > SLIPSTREAM_LATERAL) continue;
      if (Math.abs(o.altitude - r.altitude) > 3.2) continue;
      return true;
    }
    return false;
  }

  /**
   * Quick recovery: a racer that stays slow (stun/jam pile-up) or pinned to the outer wall
   * for too long is re-centred on the racing line with cruise speed and a short boost,
   * losing no distance. Server-authoritative.
   */
  private updateRecovery(r: RacerState, dt: number, events: GameEvent[]): void {
    if (r.finished) return;
    const slow = r.speed < RECOVERY_SLOW_SPEED ? (this.slowTimeByRacer.get(r.id) ?? 0) + dt : 0;
    this.slowTimeByRacer.set(r.id, slow);
    const pinned =
      Math.abs(r.lateral) > TRACK_SOFT_WALL + 1.2 && r.speed < BASE_CRUISE_SPEED * 0.8
        ? (this.wallTimeByRacer.get(r.id) ?? 0) + dt
        : 0;
    this.wallTimeByRacer.set(r.id, pinned);
    // Right after a spin-out stun ends, trailing racers get a short recovery boost so a
    // hit at the chaotic start does not drop them out of sight of the pack.
    const prevStun = this.prevStunByRacer.get(r.id) ?? 0;
    this.prevStunByRacer.set(r.id, r.stunTimer);
    if (prevStun > 0 && r.stunTimer === 0 && r.rank > 1) {
      r.boostTimer = Math.max(r.boostTimer, RECOVERY_BOOST_SEC);
      r.speed = Math.max(r.speed, BASE_CRUISE_SPEED * 0.9);
    }
    if (slow >= RECOVERY_SLOW_TIME_SEC || pinned >= RECOVERY_WALL_TIME_SEC) {
      this.slowTimeByRacer.set(r.id, 0);
      this.wallTimeByRacer.set(r.id, 0);
      r.lateral = Math.max(-6, Math.min(6, r.lateral * 0.25));
      r.altitude = TRACK_CRUISE_ALTITUDE;
      r.latVel = 0;
      r.altVel = 0;
      r.stunTimer = 0;
      r.jamTimer = 0;
      r.speed = Math.max(r.speed, BASE_CRUISE_SPEED);
      r.boostTimer = Math.max(r.boostTimer, RECOVERY_BOOST_SEC);
      if (r.shields === 0) r.shields = 1;
      events.push(
        this.emit('recover', { racerId: r.id, s: r.s, lateral: r.lateral, altitude: r.altitude }),
      );
    }
  }

  /** World hazards: mild, avoidable slow-downs with a per-racer cooldown. */
  private stepWorldHazards(dt: number, events: GameEvent[]): void {
    if (this.worldHazards.length === 0) return;
    for (const [id, cd] of this.hazardCooldownByRacer) {
      if (cd > 0) this.hazardCooldownByRacer.set(id, Math.max(0, cd - dt));
    }
    if (this.isStartGraceActive()) return;
    for (const r of this.racers) {
      if (r.finished) continue;
      if ((this.hazardCooldownByRacer.get(r.id) ?? 0) > 0) continue;
      for (const h of this.worldHazards) {
        const ds = Math.abs(this.track.signedDeltaS(r.s, h.s));
        if (ds > h.halfLen) continue;
        if (Math.abs(r.lateral - h.lateral) > h.halfWid) continue;
        // Aerial hazards only bite low flyers; ice/sand are deck hazards too.
        if (r.altitude > 6.2) continue;
        if (r.pepperTimer > 0) continue; // Turbo Pepper plows through
        const factor = h.kind === 'ice_patch' ? 0.9 : HAZARD_SPEED_FACTOR;
        r.speed *= factor;
        if (h.kind === 'ice_patch') {
          r.latVel += (r.lateral >= h.lateral ? 1 : -1) * 6;
        }
        this.hazardCooldownByRacer.set(r.id, HAZARD_HIT_COOLDOWN_SEC);
        events.push(
          this.emit('hazard', {
            racerId: r.id,
            value: h.id,
            s: h.s,
            lateral: h.lateral,
            altitude: 0.5,
          }),
        );
        break;
      }
    }
  }

  private sweptMinDistS(prevS: number, currS: number, targetS: number): number {
    const segDs = this.track.signedDeltaS(prevS, currS);
    if (Math.abs(segDs) < 0.01) {
      return Math.abs(this.track.signedDeltaS(currS, targetS));
    }
    const rel = this.track.signedDeltaS(prevS, targetS);
    if (segDs > 0) {
      if (rel >= 0 && rel <= segDs) return 0;
    } else if (rel <= 0 && rel >= segDs) {
      return 0;
    }
    return Math.min(Math.abs(rel), Math.abs(this.track.signedDeltaS(currS, targetS)));
  }

  private checkTrackFeatures(r: RacerState, prevS: number, events: GameEvent[]): void {
    // 1. Golden Boost Rings
    let ringMap = this.ringCooldownByRacer.get(r.id);
    if (!ringMap) {
      ringMap = new Map();
      this.ringCooldownByRacer.set(r.id, ringMap);
    }
    for (const ring of this.track.rings) {
      if ((ringMap.get(ring.id) ?? 0) > 0) continue;
      const ds = this.sweptMinDistS(prevS, r.s, ring.s);
      if (ds < 6.2) {
        const dLat = r.lateral - ring.lateral;
        const dAlt = r.altitude - ring.altitude;
        if (Math.hypot(dLat, dAlt) <= ring.radius + 1.8) {
          ringMap.set(ring.id, 3.0);
          r.ringCombo = Math.min(RING_COMBO_MAX, r.ringCombo + 1);
          r.ringComboTimer = RING_COMBO_WINDOW_SEC + Math.min(1.2, (r.ringCombo - 1) * 0.3);
          r.stats.rings += 1;
          // Successive rings extend the boost and feed more energy (combo reward)
          r.boostTimer = Math.max(r.boostTimer, 0.75 + (r.ringCombo - 1) * 0.18);
          r.boostEnergy = Math.min(100, r.boostEnergy + 22 + (r.ringCombo - 1) * 3);
          events.push(
            this.emit('ring', {
              racerId: r.id,
              value: r.ringCombo,
              s: ring.s,
              lateral: ring.lateral,
              altitude: ring.altitude,
            }),
          );
        }
      }
    }

    // 2. Checkered Deck Boost Pads
    let padMap = this.padCooldownByRacer.get(r.id);
    if (!padMap) {
      padMap = new Map();
      this.padCooldownByRacer.set(r.id, padMap);
    }
    if (r.altitude <= 4.0) {
      for (const pad of this.track.boostPads) {
        if ((padMap.get(pad.id) ?? 0) > 0) continue;
        const ds = this.sweptMinDistS(prevS, r.s, pad.s);
        if (ds <= pad.length * 0.55 && Math.abs(r.lateral - pad.lateral) <= pad.width * 0.65) {
          padMap.set(pad.id, 2.2);
          r.boostTimer = Math.max(r.boostTimer, 1.05);
          r.boostEnergy = Math.min(100, r.boostEnergy + 16);
          events.push(
            this.emit('pad', {
              racerId: r.id,
              s: pad.s,
              lateral: pad.lateral,
              altitude: 0.4,
            }),
          );
        }
      }
    }

    // 3. Mystery Item Crates
    for (const crate of this.track.crates) {
      if (this.crateCooldowns[crate.id]! > 0) continue;
      const ds = this.sweptMinDistS(prevS, r.s, crate.s);
      if (ds < 5.0) {
        const dLat = r.lateral - crate.lateral;
        const dAlt = r.altitude - crate.altitude;
        if (Math.hypot(dLat, dAlt) <= 3.6) {
          this.crateCooldowns[crate.id] = CRATE_RESPAWN_SEC;
          if (!r.item && r.itemRouletteTimer <= 0) {
            r.pendingItem = this.rollWeightedItem(r.rank, this.racers.length);
            r.comebackItem = this.isTrailingRank(r.rank, this.racers.length);
            r.itemRouletteTimer = 0.85;
          } else {
            r.boostEnergy = Math.min(100, r.boostEnergy + 14);
          }
          events.push(
            this.emit('crate', {
              racerId: r.id,
              value: crate.id,
              s: crate.s,
              lateral: crate.lateral,
              altitude: crate.altitude,
            }),
          );
        }
      }
    }

    // 4. Barrel-rolling directly through a Floating Piñata smashes it!
    if (r.rollTimer > 0) {
      for (const pinata of this.track.pinatas) {
        if (this.pinataCooldowns[pinata.id]! > 0) continue;
        const ds = Math.abs(this.track.signedDeltaS(r.s, pinata.s));
        if (ds < 5.5 && Math.hypot(r.lateral - pinata.lateral, r.altitude - pinata.altitude) < 4.5) {
          this.smashPinata(r, pinata.id, events);
        }
      }
    }
  }

  /** Trailing pack: last two ranks (and never the leader). */
  private isTrailingRank(rank: number, total: number): boolean {
    return rank > 1 && rank >= Math.max(3, total - 1);
  }

  /**
   * Rank-weighted item odds (pure, exported for tests/tuning).
   * Leader: defensive/utility. Mid-pack: versatile. Trailing: comeback surges.
   */
  private rollWeightedItem(rank: number, total: number): ItemId {
    const roll = this.rng();
    const w = itemWeightsForRank(rank, total);
    let acc = 0;
    for (const id of ITEM_ORDER) {
      acc += w[id];
      if (roll < acc) return id;
    }
    return 'jam';
  }

  private spawnPlasmaBolt(shooter: RacerState, events: GameEvent[]): void {
    const id = `bolt-${this.nextEntitySeq++}`;
    this.projectiles.push({
      id,
      kind: 'bolt',
      ownerId: shooter.id,
      targetId: null,
      s: this.track.wrapS(shooter.s + 4.5),
      lateral: shooter.lateral,
      altitude: shooter.altitude,
      speed: Math.max(195, shooter.speed + 115),
      ttl: 1.05,
      deflected: false,
    });
    events.push(
      this.emit('fire', {
        racerId: shooter.id,
        s: shooter.s,
        lateral: shooter.lateral,
        altitude: shooter.altitude,
      }),
    );
  }

  private activateItem(r: RacerState, item: ItemId, events: GameEvent[]): void {
    switch (item) {
      case 'coconut': {
        // Pick the closest racer ahead along totalProgress
        let bestTarget: RacerState | null = null;
        let bestAhead = Infinity;
        for (const other of this.racers) {
          if (other.id === r.id || other.finished) continue;
          const diff = other.totalProgress - r.totalProgress;
          if (diff > 3 && diff < bestAhead) {
            bestAhead = diff;
            bestTarget = other;
          }
        }
        const id = `coco-${this.nextEntitySeq++}`;
        const comeback = r.comebackItem === true;
        this.projectiles.push({
          id,
          kind: 'coconut',
          ownerId: r.id,
          targetId: bestTarget ? bestTarget.id : null,
          s: this.track.wrapS(r.s + 5.5),
          lateral: r.lateral,
          altitude: r.altitude,
          speed: Math.max(138, r.speed + 52) + (comeback ? 14 : 0),
          homingGain: comeback ? COCONUT_COMEBACK_HOMING_GAIN : COCONUT_HOMING_GAIN,
          ttl: 5.2,
          deflected: false,
        });
        events.push(
          this.emit('coconut_launch', {
            racerId: r.id,
            targetId: bestTarget?.id,
            s: r.s,
            lateral: r.lateral,
            altitude: r.altitude,
          }),
        );
        break;
      }
      case 'pepper': {
        // Trailing racers get an Overdrive surge: longer pepper burn for dramatic comebacks
        const pepperDur =
          r.comebackItem === true || this.isTrailingRank(r.rank, this.racers.length)
            ? PEPPER_COMEBACK_DURATION_SEC
            : PEPPER_DURATION_SEC;
        r.pepperTimer = pepperDur;
        r.boostTimer = Math.max(r.boostTimer, pepperDur);
        r.jamTimer = 0;
        r.boostEnergy = Math.min(100, r.boostEnergy + 30);
        events.push(
          this.emit('pepper', {
            racerId: r.id,
            s: r.s,
            lateral: r.lateral,
            altitude: r.altitude,
          }),
        );
        break;
      }
      case 'shield': {
        r.shields = MAX_SHIELDS;
        events.push(
          this.emit('shield_wave', {
            racerId: r.id,
            s: r.s,
            lateral: r.lateral,
            altitude: r.altitude,
          }),
        );
        // Radial shockwave blasts nearby rivals!
        for (const other of this.racers) {
          if (other.id === r.id || other.finished) continue;
          const ds = this.track.signedDeltaS(r.s, other.s);
          const dLat = other.lateral - r.lateral;
          const dAlt = other.altitude - r.altitude;
          const dist = Math.hypot(ds, dLat, dAlt);
          if (dist <= 24) {
            if (other.rollTimer > 0) {
              other.stats.deflections += 1;
              other.boostTimer = Math.max(other.boostTimer, 0.7);
              events.push(
                this.emit('deflect', {
                  racerId: other.id,
                  targetId: r.id,
                  s: other.s,
                  lateral: other.lateral,
                  altitude: other.altitude,
                }),
              );
            } else {
              other.latVel += (dLat >= 0 ? 1 : -1) * 24;
              other.stunTimer = Math.max(other.stunTimer, 1.05);
              other.speed = Math.min(other.speed, MIN_STUN_SPEED + 8);
              r.stats.hits += 1;
              events.push(
                this.emit('hit', {
                  racerId: r.id,
                  targetId: other.id,
                  s: other.s,
                  lateral: other.lateral,
                  altitude: other.altitude,
                }),
              );
            }
          }
        }
        break;
      }
      case 'jam': {
        const id = `jam-${this.nextEntitySeq++}`;
        this.hazards.push({
          id,
          kind: 'jam',
          ownerId: r.id,
          s: this.track.wrapS(r.s - 9),
          lateral: r.lateral,
          altitude: r.altitude,
          radius: 4.8,
          ttl: 14,
        });
        events.push(
          this.emit('jam_drop', {
            racerId: r.id,
            s: this.track.wrapS(r.s - 9),
            lateral: r.lateral,
            altitude: r.altitude,
          }),
        );
        break;
      }
    }
  }

  private stepProjectiles(dt: number, events: GameEvent[]): void {
    const alive: ProjectileState[] = [];

    for (const p of this.projectiles) {
      p.ttl -= dt;
      if (p.ttl <= 0) continue;

      p.s = this.track.wrapS(p.s + p.speed * dt);

      if (p.deflected) {
        // Deflected projectiles veer harmlessly outward & upward
        p.lateral += (p.lateral >= 0 ? 1 : -1) * 28 * dt;
        p.altitude += 14 * dt;
        alive.push(p);
        continue;
      }

      if (p.kind === 'coconut') {
        // Homing guidance toward locked target
        let target = p.targetId ? this.racers.find((x) => x.id === p.targetId && !x.finished) : null;
        if (!target) {
          // Acquire nearest rival ahead if original target finished
          let bestDs = 160;
          for (const cand of this.racers) {
            if (cand.id === p.ownerId || cand.finished) continue;
            const ds = this.track.signedDeltaS(p.s, cand.s);
            if (ds > 0 && ds < bestDs) {
              bestDs = ds;
              target = cand;
            }
          }
          p.targetId = target ? target.id : null;
        }
        if (target) {
          const ds = this.track.signedDeltaS(p.s, target.s);
          if (ds > -6 && ds < 145) {
            target.incomingLock = true;
          }
          const gain = p.homingGain ?? COCONUT_HOMING_GAIN;
          const homeSmooth = 1 - Math.exp(-gain * dt);
          p.lateral += (target.lateral - p.lateral) * homeSmooth;
          p.altitude += (target.altitude - p.altitude) * homeSmooth;
        }
      } else {
        // Mild aim-assist on plasma bolts toward rival or piñata in tight forward cone
        let bestLat: number | null = null;
        let bestAlt: number | null = null;
        let bestScore = 110;
        for (const cand of this.racers) {
          if (cand.id === p.ownerId || cand.finished) continue;
          const ds = this.track.signedDeltaS(p.s, cand.s);
          if (ds > 2 && ds < bestScore) {
            const dCross = Math.hypot(cand.lateral - p.lateral, cand.altitude - p.altitude);
            if (dCross < 6.5) {
              bestScore = ds;
              bestLat = cand.lateral;
              bestAlt = cand.altitude;
            }
          }
        }
        if (bestLat === null) {
          for (const pin of this.track.pinatas) {
            if (this.pinataCooldowns[pin.id]! > 0) continue;
            const ds = this.track.signedDeltaS(p.s, pin.s);
            if (ds > 2 && ds < bestScore) {
              const dCross = Math.hypot(pin.lateral - p.lateral, pin.altitude - p.altitude);
              if (dCross < 6.8) {
                bestScore = ds;
                bestLat = pin.lateral;
                bestAlt = pin.altitude;
              }
            }
          }
        }
        if (bestLat !== null && bestAlt !== null) {
          p.lateral += (bestLat - p.lateral) * Math.min(1, dt * 4.2);
          p.altitude += (bestAlt - p.altitude) * Math.min(1, dt * 4.2);
        }
      }

      // Check collision with floating piñatas
      let consumed = false;
      for (const pin of this.track.pinatas) {
        if (this.pinataCooldowns[pin.id]! > 0) continue;
        const ds = Math.abs(this.track.signedDeltaS(p.s, pin.s));
        if (ds < 7.5 && Math.hypot(p.lateral - pin.lateral, p.altitude - pin.altitude) < 4.5) {
          const shooter = this.racers.find((x) => x.id === p.ownerId);
          if (shooter) {
            this.smashPinata(shooter, pin.id, events);
          }
          consumed = true;
          break;
        }
      }
      if (consumed) continue;

      // Check collision with rival racers
      for (const target of this.racers) {
        if (target.id === p.ownerId || target.finished) continue;
        const ds = Math.abs(this.track.signedDeltaS(p.s, target.s));
        const hitRadius = p.kind === 'coconut' ? 4.4 : 3.6;
        const sWindow = p.kind === 'coconut' ? 7.0 : 8.5;
        if (ds < sWindow && Math.hypot(p.lateral - target.lateral, p.altitude - target.altitude) < hitRadius) {
          if (target.rollTimer > 0) {
            // BARREL ROLL DEFLECTION!
            p.deflected = true;
            p.ttl = Math.min(p.ttl, 0.45);
            target.stats.deflections += 1;
            target.boostEnergy = Math.min(100, target.boostEnergy + 26);
            target.boostTimer = Math.max(target.boostTimer, 0.9);
            events.push(
              this.emit('deflect', {
                racerId: target.id,
                targetId: p.ownerId,
                s: target.s,
                lateral: target.lateral,
                altitude: target.altitude,
              }),
            );
            alive.push(p);
          } else {
            const attacker = this.racers.find((x) => x.id === p.ownerId);
            if (attacker) attacker.stats.hits += 1;

            if (p.kind === 'coconut') {
              target.shields = Math.max(0, target.shields - 2);
              target.stunTimer = Math.max(target.stunTimer, 1.3);
              target.speed = MIN_STUN_SPEED;
              target.ringCombo = 0;
            } else {
              target.shields = Math.max(0, target.shields - 1);
              if (target.shields === 0) {
                target.stunTimer = Math.max(target.stunTimer, 1.05);
                target.speed = MIN_STUN_SPEED;
                target.ringCombo = 0;
              } else {
                target.speed = Math.max(MIN_STUN_SPEED + 12, target.speed - 14);
              }
            }
            events.push(
              this.emit('hit', {
                racerId: p.ownerId,
                targetId: target.id,
                value: p.kind === 'coconut' ? 2 : 1,
                s: target.s,
                lateral: target.lateral,
                altitude: target.altitude,
              }),
            );
          }
          consumed = true;
          break;
        }
      }

      if (!consumed) {
        alive.push(p);
      }
    }

    this.projectiles = alive;
  }

  private stepHazards(dt: number, events: GameEvent[]): void {
    const alive: HazardState[] = [];
    for (const h of this.hazards) {
      h.ttl -= dt;
      if (h.ttl <= 0) continue;

      let triggered = false;
      for (const r of this.racers) {
        if (r.finished) continue;
        // Grace period so owner doesn't hit their own fresh drop
        if (r.id === h.ownerId && h.ttl > 12.2) continue;
        const ds = Math.abs(this.track.signedDeltaS(r.s, h.s));
        if (ds < h.radius + 1.8 && Math.hypot(r.lateral - h.lateral, r.altitude - h.altitude) < h.radius + 1.2) {
          if (r.pepperTimer <= 0 && r.rollTimer <= 0) {
            r.jamTimer = 2.2;
            r.speed = Math.max(MIN_STUN_SPEED + 6, r.speed * 0.65);
            const owner = this.racers.find((x) => x.id === h.ownerId);
            if (owner && owner.id !== r.id) owner.stats.hits += 1;
            events.push(
              this.emit('jam_hit', {
                racerId: h.ownerId,
                targetId: r.id,
                s: h.s,
                lateral: h.lateral,
                altitude: h.altitude,
              }),
            );
          }
          triggered = true;
          break;
        }
      }

      if (!triggered) alive.push(h);
    }
    this.hazards = alive;
  }

  private smashPinata(r: RacerState, pinataId: number, events: GameEvent[]): void {
    const pin = this.track.pinatas[pinataId];
    if (!pin) return;
    this.pinataCooldowns[pinataId] = PINATA_RESPAWN_SEC;
    r.stats.pinatas += 1;
    r.stats.hits += 1;
    r.boostEnergy = Math.min(100, r.boostEnergy + 18);
    r.boostTimer = Math.max(r.boostTimer, 0.85);
    events.push(
      this.emit('pinata', {
        racerId: r.id,
        value: pinataId,
        s: pin.s,
        lateral: pin.lateral,
        altitude: pin.altitude,
      }),
    );
  }

  /**
   * Bouncy, playful kart-to-kart separation in the lateral/altitude plane.
   * - Separates along the true contact normal (including vertically stacked karts).
   * - Perfectly overlapping karts get a deterministic split direction (no NaN / stuck).
   * - Adds a small elastic velocity kick so karts bounce apart instead of grinding.
   * - Near track edges the inward kart absorbs more of the push so nobody wedges on the wall.
   */
  private resolveRacerBumps(ghost = false): void {
    const n = this.racers.length;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = this.racers[i]!;
        const b = this.racers[j]!;
        const dsSigned = this.track.signedDeltaS(a.s, b.s); // + => b ahead of a
        if (Math.abs(dsSigned) >= BUMP_S_WINDOW) continue;
        const dLat = b.lateral - a.lateral;
        const dAlt = b.altitude - a.altitude;
        const dist = Math.hypot(dLat, dAlt);
        if (dist >= BUMP_RADIUS) continue;

        let nx: number;
        let ny: number;
        if (dist > 0.05) {
          nx = dLat / dist;
          ny = dAlt / dist;
        } else {
          // Coincident: split deterministically by id ordering, mostly sideways
          const sign = a.id < b.id ? 1 : -1;
          nx = sign;
          ny = 0;
        }

        const overlap = BUMP_RADIUS - dist;
        const push = overlap * 0.5;

        // Edge-aware weighting: if one kart is pinned near a side wall, push the other more.
        const aEdge = Math.abs(a.lateral) > TRACK_SOFT_WALL - 0.6 && Math.sign(nx) === -Math.sign(a.lateral); // separation pushes a outward
        const bEdge = Math.abs(b.lateral) > TRACK_SOFT_WALL - 0.6 && Math.sign(nx) === Math.sign(b.lateral); // separation pushes b outward
        let shareA = 0.5;
        if (aEdge && !bEdge) shareA = 0.15;
        else if (bEdge && !aEdge) shareA = 0.85;

        a.lateral -= nx * push * 2 * shareA;
        b.lateral += nx * push * 2 * (1 - shareA);
        a.altitude -= ny * push * 2 * shareA;
        b.altitude += ny * push * 2 * (1 - shareA);

        // Proportional elastic velocity kick (soft on grazes, bouncy on solid hits)
        if (ghost) continue;
        const kick = Math.min(8.5, 0.8 + overlap * 3.2);
        a.latVel -= nx * kick * 2 * shareA;
        b.latVel += nx * kick * 2 * (1 - shareA);
        a.altVel -= ny * kick * 0.9 * 2 * shareA;
        b.altVel += ny * kick * 0.9 * 2 * (1 - shareA);

      }
    }

    // Keep everyone inside the track envelope after separation
    for (const r of this.racers) {
      if (r.lateral > TRACK_HALF_WIDTH) {
        r.lateral = TRACK_HALF_WIDTH;
        r.latVel = Math.min(r.latVel, 0);
      } else if (r.lateral < -TRACK_HALF_WIDTH) {
        r.lateral = -TRACK_HALF_WIDTH;
        r.latVel = Math.max(r.latVel, 0);
      }
      r.altitude = Math.max(TRACK_MIN_ALTITUDE, Math.min(TRACK_MAX_ALTITUDE, r.altitude));
    }
  }

  private updateRankings(): void {
    const sorted = [...this.racers].sort((a, b) => {
      if (a.finished && b.finished) {
        return (a.finishTimeMs ?? Infinity) - (b.finishTimeMs ?? Infinity);
      }
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });
    sorted.forEach((r, idx) => {
      r.rank = idx + 1;
    });
  }

  private getLeadHumanProgress(): number | null {
    let best: number | null = null;
    for (const r of this.racers) {
      if (!r.isBot && r.connected) {
        if (best === null || r.totalProgress > best) best = r.totalProgress;
      }
    }
    return best;
  }

  private computeBotInput(bot: RacerState): PlayerInput {
    const style = this.botStyleById.get(bot.id)?.personality ?? 'cruiser';
    const prefersLowRoad = style === 'brawler' || style === 'rookie';
    const prefersRings = style === 'ringchaser' || style === 'drifter' || style === 'ace';

    // Pick nearest upcoming attractive target (ring, crate, boost pad) by personality
    let targetLat = Math.sin(bot.s * 0.015 + bot.rank * 1.4) * 6;
    let targetAlt = prefersLowRoad ? TRACK_CRUISE_ALTITUDE - 0.4 : TRACK_CRUISE_ALTITUDE + 0.6;
    let bestScore = 115;

    for (const ring of this.track.rings) {
      const ds = this.track.signedDeltaS(bot.s, ring.s);
      if (ds > 8 && ds < 115) {
        const score = prefersRings ? ds * 0.75 : prefersLowRoad ? ds * 1.6 : ds;
        if (score < bestScore) {
          bestScore = score;
          targetLat = ring.lateral;
          targetAlt = ring.altitude;
        }
      }
    }

    if (prefersLowRoad || style === 'cruiser') {
      for (const pad of this.track.boostPads) {
        const ds = this.track.signedDeltaS(bot.s, pad.s);
        if (ds > 6 && ds < 100) {
          const score = prefersLowRoad ? ds * 0.7 : ds * 1.1;
          if (score < bestScore) {
            bestScore = score;
            targetLat = pad.lateral;
            targetAlt = TRACK_CRUISE_ALTITUDE - 0.6;
          }
        }
      }
    }

    if (!bot.item && bot.itemRouletteTimer <= 0) {
      for (const crate of this.track.crates) {
        if (this.crateCooldowns[crate.id]! > 0) continue;
        const ds = this.track.signedDeltaS(bot.s, crate.s);
        if (ds > 6 && ds < Math.min(bestScore, 75)) {
          bestScore = ds;
          targetLat = crate.lateral;
          targetAlt = crate.altitude;
        }
      }
    }

    // Steer around Sticky Jam Clouds ahead
    for (const h of this.hazards) {
      const ds = this.track.signedDeltaS(bot.s, h.s);
      if (ds > 2 && ds < 55 && Math.abs(h.lateral - bot.lateral) < 6) {
        targetLat = h.lateral >= 0 ? -9 : 9;
      }
    }

    // Dodge incoming homing coconuts laterally when not rolling
    if (bot.incomingLock && bot.rollTimer <= 0) {
      targetLat = bot.lateral >= 0 ? bot.lateral - 7 : bot.lateral + 7;
    }

    const latErr = targetLat - bot.lateral;
    const altErr = targetAlt - bot.altitude;
    const steerGain = style === 'ace' ? 0.17 : style === 'rookie' ? 0.12 : 0.14;
    const steer = Math.max(-1, Math.min(1, latErr * steerGain));
    const pitch = Math.max(-1, Math.min(1, altErr * 0.35));

    const frame = this.track.sampleAt(bot.s);
    const curveThresh = style === 'drifter' ? 0.08 : 0.11;
    // Hold drift through sweeping curves; drifters & aces release-boost more eagerly by
    // drifting whenever the curve is meaningful.
    const drift = Math.abs(frame.curvature) > curveThresh && Math.abs(steer) > 0.24;

    // Fire blaster when rival or piñata is roughly ahead
    let fire = false;
    const startGrace = this.isStartGraceActive();
    const fireChance = style === 'brawler' ? 0.34 : style === 'rookie' ? 0.14 : 0.22;
    if (!startGrace && bot.fireCooldown <= 0 && this.rng() < fireChance) {
      for (const other of this.racers) {
        if (other.id === bot.id || other.finished) continue;
        const ds = this.track.signedDeltaS(bot.s, other.s);
        if (ds > 10 && ds < 85 && Math.abs(other.lateral - bot.lateral) < 5.5) {
          fire = true;
          break;
        }
      }
      if (!fire && (style === 'ringchaser' || style === 'trickster')) {
        for (const pin of this.track.pinatas) {
          if (this.pinataCooldowns[pin.id]! > 0) continue;
          const ds = this.track.signedDeltaS(bot.s, pin.s);
          if (ds > 8 && ds < 80 && Math.hypot(pin.lateral - bot.lateral, pin.altitude - bot.altitude) < 6) {
            fire = true;
            break;
          }
        }
      }
    }

    // Barrel roll defensively if locked on by incoming Comet Coconut
    const rollChance = style === 'ace' ? 0.42 : style === 'rookie' ? 0.18 : 0.3;
    const roll = bot.incomingLock && bot.rollCooldown <= 0 && this.rng() < rollChance;

    // Use active item smartly
    let useItem = false;
    if (bot.item && !startGrace) {
      if (bot.item === 'pepper' || bot.item === 'coconut') {
        useItem = this.rng() < (style === 'brawler' ? 0.18 : 0.12);
      } else if (bot.item === 'jam') {
        useItem = this.rng() < (style === 'trickster' ? 0.16 : 0.08);
      } else if (bot.item === 'shield') {
        const rivalNear = this.racers.some(
          (o) => o.id !== bot.id && Math.abs(this.track.signedDeltaS(bot.s, o.s)) < 20,
        );
        useItem = rivalNear || bot.shields < MAX_SHIELDS;
      }
    }

    return {
      seq: this.tick,
      steer,
      pitch,
      drift,
      fire,
      roll,
      useItem,
    };
  }

  private decayMapCooldowns(map: Map<number, number> | undefined, dt: number): void {
    if (!map) return;
    for (const [k, v] of map.entries()) {
      const next = v - dt;
      if (next <= 0) map.delete(k);
      else map.set(k, next);
    }
  }

  toSnapshot(events: GameEvent[]): RaceSnapshotPayload {
    const inactiveCrates: number[] = [];
    for (let i = 0; i < this.crateCooldowns.length; i++) {
      if (this.crateCooldowns[i]! > 0) inactiveCrates.push(i);
    }
    const inactivePinatas: number[] = [];
    for (let i = 0; i < this.pinataCooldowns.length; i++) {
      if (this.pinataCooldowns[i]! > 0) inactivePinatas.push(i);
    }

    const racers: SnapshotRacer[] = this.racers.map((r) => ({
      id: r.id,
      name: r.name,
      pilot: r.pilot,
      isBot: r.isBot,
      s: Math.round(r.s * 100) / 100,
      lateral: Math.round(r.lateral * 100) / 100,
      altitude: Math.round(r.altitude * 100) / 100,
      speed: Math.round(r.speed * 10) / 10,
      headingOffset: Math.round(r.headingOffset * 1000) / 1000,
      bankAngle: Math.round(r.bankAngle * 1000) / 1000,
      pitchAngle: Math.round(r.pitchAngle * 1000) / 1000,
      lap: r.lap,
      rank: r.rank,
      finished: r.finished,
      finishTimeMs: r.finishTimeMs,
      shields: r.shields,
      boostEnergy: Math.round(r.boostEnergy),
      boostTimer: Math.round(r.boostTimer * 100) / 100,
      pepperTimer: Math.round(r.pepperTimer * 100) / 100,
      driftDir: r.driftDir,
      driftTier: r.driftTier,
      rollTimer: Math.round(r.rollTimer * 100) / 100,
      rollDir: r.rollDir,
      rollCooldown: Math.round(r.rollCooldown * 100) / 100,
      stunTimer: Math.round(r.stunTimer * 100) / 100,
      jamTimer: Math.round(r.jamTimer * 100) / 100,
      ringCombo: r.ringCombo,
      item: r.item,
      itemRouletteTimer: Math.round(r.itemRouletteTimer * 100) / 100,
      incomingLock: r.incomingLock,
      stats: { ...r.stats },
      driftCharge: Math.round(r.driftCharge * 100) / 100,
      ringComboTimer: Math.round(r.ringComboTimer * 100) / 100,
      comebackActive:
        r.comebackItem === true && (r.pepperTimer > 0 || r.item === 'pepper' || r.item === 'coconut'),
      drafting: this.draftingIds.has(r.id),
    }));

    this.draftingIds.clear();
    if (this.phase === 'racing') {
      for (const r of this.racers) if (this.isDrafting(r)) this.draftingIds.add(r.id);
    }

    return {
      tick: this.tick,
      serverTime: Date.now(),
      phase: this.phase,
      worldId: this.worldId,
      startGrace: this.isStartGraceActive(),
      countdownSec: Math.ceil(this.countdownTimer),
      raceElapsedMs: this.raceElapsedMs,
      racers,
      projectiles: this.projectiles.map((p) => ({
        ...p,
        s: Math.round(p.s * 100) / 100,
        lateral: Math.round(p.lateral * 100) / 100,
        altitude: Math.round(p.altitude * 100) / 100,
      })),
      hazards: this.hazards.map((h) => ({ ...h })),
      inactiveCrates,
      inactivePinatas,
      events,
    };
  }
}

const ITEM_ORDER: readonly ItemId[] = ['coconut', 'pepper', 'shield', 'jam'];

export interface ItemWeights {
  coconut: number;
  pepper: number;
  shield: number;
  jam: number;
}

/**
 * Rank-based item drop weights (sum to 1). Exported for tests & tuning docs.
 * - Leader (rank 1): mostly defensive/utility (jam trap, shield) + small speed.
 * - Mid-pack: versatile mix of coconut / pepper / shield / jam.
 * - Trailing (last two ranks, never leader): comeback pepper surge + homing coconut.
 */
export function itemWeightsForRank(rank: number, total: number): ItemWeights {
  if (rank <= 1) return { coconut: 0.07, pepper: 0.15, shield: 0.36, jam: 0.42 };
  if (rank > 1 && rank >= Math.max(3, total - 1)) {
    return { coconut: 0.36, pepper: 0.44, shield: 0.13, jam: 0.07 };
  }
  return { coconut: 0.31, pepper: 0.29, shield: 0.22, jam: 0.18 };
}
