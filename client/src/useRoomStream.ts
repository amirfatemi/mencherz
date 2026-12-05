import { useCallback, useEffect, useRef, useState } from 'react';
import { GOAL, HANGAR, HANGAR_CENTERS, HANGAR_SLOTS, TRACK_CELLS, squarePoint, type Point, type Seat } from '../../shared/board.ts';
import type { RoomUpdate, RoomView } from '../../shared/protocol.ts';
import { REACTION_MS } from '../../shared/reactions.ts';
import { CHARM, ENDGAME_ROUNDS, EVENT_ROUNDS, HERO, blastOf, charmOf, zombieWalk, type BoxHit, type MoveEvent, type RollEvent, type StepKind, type TrickEvent } from '../../shared/rules.ts';
import type { Bomb, GameState, WorldEventKind } from '../../shared/rules.ts';
import { POINTS, killStreakName } from '../../shared/scoring.ts';
import {
  BOMB_MS,
  BOX_REVEAL_MS,
  CAPTURE_MS,
  COUNTDOWN_MS,
  DRAGON_PAUSE_MS,
  HERO_MS,
  ROLL_MS,
  SLOW_ROLL_MS,
  TRICK_MS,
  STEP_MS,
  arrivalAt,
  blastAt,
  boxOpenAt,
  captureAt,
  settledAt,
  stepEnd,
  zombieMs,
} from '../../shared/timing.ts';
import { dragonPoint, heading, lerpAngle, movePoint, restHeading } from './geometry.ts';
import { HERO_LOOK } from './heroes.ts';
import { sfx } from './sound.ts';
import { getSocket, call } from './socket.ts';

export interface AnimPiece extends Point {
  angle: number;
  scale: number;
  /** 0..1 hop height. */
  lift: number;
  spin: number;
  /** Gone from the board from here on (a zombie knocked out or blown up), before the new state shows. */
  gone?: boolean;
}

/** A score that floats up from the board for a moment. */
export interface Popup extends Point {
  id: number;
  text: string;
  seat: Seat;
  /** A kill streak: shown larger. */
  big?: boolean;
}

/** A magic box being opened: who opened it and what was inside. */
export interface BoxReveal {
  key: number;
  seat: Seat;
  box: BoxHit;
}

/** The 1, 2, 3 counted over something about to go off. */
export interface Countdown {
  n: number;
  at: Point;
}

/** A hero's moves (and its launch) are keyed alike; a charmed piece by its own colour. */
const pieceKey = (seat: Seat, piece: number) => {
  if (piece < CHARM) return `${seat}:${Math.min(piece, HERO)}`;
  const c = charmOf(piece);
  return `${c.seat}:${c.piece}`;
};

/** A short banner across the board for a big moment. */
export interface Banner {
  key: number;
  text: string;
  tone: 'kill' | 'gold' | 'event';
}

const BANNER_MS = 1700;
/** A surprise event's banner stays up longer: it's news, and its card (EventCard) keeps it on show after. */
const EVENT_BANNER_MS = 3200;

const EVENT_FOR = `${EVENT_ROUNDS.toLocaleString('fa-IR')} دور`;
/** What each surprise event's banner says. */
export const EVENT_BANNERS: Record<WorldEventKind, string> = {
  storm: `🌪 طوفان! پرش و پرواز ${EVENT_FOR} بسته‌اند`,
  goldRain: `💰 باران طلا! رسیدن به خانه ۱٫۲ برابر، ${EVENT_FOR}`,
  earthquake: '🌋 زلزله! بمب‌ها و جعبه‌ها جابه‌جا شدند',
  darkNight: `🌙 شب تاریک! زدن ۱٫۲ برابر، ${EVENT_FOR}`,
  fog: `🌫 مه! بمب‌ها، جعبه‌ها و پل‌ها ${EVENT_FOR} پنهان‌اند`,
};

/**
 * The banner a move earns, with when it shows. Kill streaks, kings and revenge are cinematic (`slow`: the move
 * plays in slow motion); the dragon and a bounty always show.
 */
function moveBanner(ev: MoveEvent): { at: number; text: string; tone: Banner['tone']; slow: boolean } | null {
  const sacrifice = ev.captures.find((c) => c.sacrifice);
  if (sacrifice) return { at: captureAt(ev, sacrifice), text: `💂🛡️ نگهبان جای مهره‌ها فدا شد! +${sacrifice.points}`, tone: 'event', slow: false };
  const raised = ev.hero?.raised ?? [];
  if (raised.length) return { at: arrivalAt(ev), text: `💀 مرده زنده شد! یک مهره از خانه برگشت +${raised.reduce((n, r) => n + r.points, 0)}`, tone: 'kill', slow: true };
  const spree = ev.captures.find((c) => (c.streak ?? 1) >= 2);
  if (spree) return { at: captureAt(ev, spree), text: `💀 ${killStreakName(spree.streak)!.toUpperCase()}!`, tone: 'kill', slow: true };
  const king = ev.captures.find((c) => c.king);
  if (king) return { at: captureAt(ev, king), text: '👑 KING DOWN!', tone: 'kill', slow: true };
  const revenge = ev.captures.find((c) => c.revenge);
  if (revenge) return { at: captureAt(ev, revenge), text: '⚔️ انتقام!', tone: 'kill', slow: true };
  const zd = ev.zombies?.find((z) => z.dragon);
  if (zd) return { at: stepEnd(ev, zd.atStep), text: `🐉🧟 زامبی‌اژدها شکار شد! +${zd.points}`, tone: 'gold', slow: false };
  if (ev.dragon) {
    const killer = ev.hero ? `${HERO_LOOK[ev.hero.kind].face} ${HERO_LOOK[ev.hero.kind].fa}` : '👑 پادشاه';
    const text = ev.dragon.king || ev.hero?.kind === 'rider' ? `${killer} اژدها را کشت! +${ev.dragon.points}` : `🐉 اژدها شکار شد! +${ev.dragon.points}`;
    return { at: arrivalAt(ev), text, tone: 'gold', slow: false };
  }
  const hero = ev.hero;
  if (hero?.stolen.length) {
    const took = hero.stolen.reduce((n, x) => n + x.points, 0) + (hero.bounty ?? 0);
    if (hero.crowned) return { at: arrivalAt(ev), text: `👑🥷 شاه دزد! +${took}`, tone: 'gold', slow: true };
    const text = hero.stolen.some((x) => x.king) ? `🥷 پادشاه را دزدید! +${took}` : `🥷 دزدی! +${took}`;
    return { at: arrivalAt(ev), text, tone: 'gold', slow: false };
  }
  if (hero?.charmed.length) return { at: arrivalAt(ev), text: '🧙‍♀️🪄 طلسم شد! حالا مال توست', tone: 'event', slow: false };
  if (hero?.stilled) {
    const text = hero.stilled.dragon ? '❄️🐉 اژدها یخ زد! چند تاس تکان نمی‌خورد' : '❄️🧟 زامبی‌ها یخ زدند! چند تاس تکان نمی‌خورند';
    return { at: arrivalAt(ev), text, tone: 'event', slow: false };
  }
  if (hero?.froze.length) return { at: arrivalAt(ev), text: '❄️ یخ زدند!', tone: 'event', slow: false };
  if (hero?.jested?.length) return { at: arrivalAt(ev), text: '🤡 دلقک! حالا عقب‌عقب می‌روند', tone: 'event', slow: false };
  if (hero?.hijacked.length) {
    const n = hero.hijacked.length;
    return { at: arrivalAt(ev), text: n === 1 ? '👷💣 بمب مال مهندس شد!' : `👷💣 ${n.toLocaleString('fa-IR')} بمب مال مهندس شد!`, tone: 'gold', slow: false };
  }
  const bounty = ev.captures.find((c) => c.bounty);
  if (bounty) return { at: captureAt(ev, bounty), text: `🎯 جایزه گرفت! +${bounty.bounty}`, tone: 'gold', slow: false };
  return null;
}

/**
 * The zombies shambling back with a roll, all at once, once the dice has shown its number for a moment; then the
 * pieces they bit flying home, and those that stopped on a bomb going up with it.
 */
function zombieTimeline(ev: RollEvent): Timeline {
  const z = ev.zombies!;
  const tl: Timeline = { motions: [], booms: [], total: 0 };
  let end = DRAGON_PAUSE_MS;
  z.moves.forEach((m, i) => {
    const cells = [m.from, ...zombieWalk(m.from, m.steps, m.dragon)];
    const segments: Segment[] = [{ from: dragonPoint(m.from), to: dragonPoint(m.from), start: 0, dur: DRAGON_PAUSE_MS, kind: 'step' }];
    for (let k = 0; k < m.steps; k++) {
      segments.push({ from: dragonPoint(cells[k]), to: dragonPoint(cells[k + 1]), start: DRAGON_PAUSE_MS + k * STEP_MS.step, dur: STEP_MS.step, kind: 'step' });
    }
    end = Math.max(end, DRAGON_PAUSE_MS + m.steps * STEP_MS.step);
    tl.motions.push({ key: `zombie:${i}`, startAngle: 0, segments });
  });
  tl.total = end;
  for (const b of z.bitten) {
    tl.motions.push(returnHome(b.seat, b.piece, b.from, end));
    tl.booms.push({ at: movePoint(b.seat, b.piece, b.from), start: end });
    tl.total = end + CAPTURE_MS;
  }
  // Each new one (a king bitten) rises in a puff on its own square.
  for (const at of z.made) tl.booms.push({ at: dragonPoint(at), start: end + CAPTURE_MS / 2 });
  for (const b of z.blown) {
    tl.booms.push({ at: squarePoint(b.square), start: end });
    tl.motions[b.by].goneAt = end;
    for (const v of b.blast ?? []) {
      if (v.saved) continue;
      tl.motions.push(returnHome(v.seat, v.piece, v.from, end));
      tl.booms.push({ at: movePoint(v.seat, v.piece, v.from), start: end });
    }
    tl.total = end + CAPTURE_MS;
  }
  return tl;
}

/** One timeline after another: `b` starts `after` ms in, `a`'s pieces holding where it left them. */
function then(a: Timeline | null, b: Timeline | null, after: number): Timeline | null {
  if (!a || !b) return a ?? b;
  const later = (t: Timeline): Timeline => ({
    motions: t.motions.map((m) => ({ ...m, ...(m.goneAt !== undefined ? { goneAt: m.goneAt + after } : {}), segments: m.segments.map((s) => ({ ...s, start: s.start + after })) })),
    booms: t.booms.map((x) => ({ ...x, start: x.start + after })),
    total: t.total + after,
  });
  const c = later(b);
  return { motions: [...a.motions, ...c.motions], booms: [...a.booms, ...c.booms], total: Math.max(a.total, c.total) };
}

/**
 * The dragon stepping along its route with a roll, once the dice has shown its number for a moment, and the
 * pieces it eats where it stops flying home.
 */
function dragonTimeline(ev: RollEvent): Timeline {
  const d = ev.dragon!;
  const segments: Segment[] = [{ from: dragonPoint(d.from), to: dragonPoint(d.from), start: 0, dur: DRAGON_PAUSE_MS, kind: 'step' }];
  for (let k = 0; k < d.steps; k++) {
    const start = DRAGON_PAUSE_MS + k * STEP_MS.step;
    segments.push({ from: dragonPoint(d.from + k), to: dragonPoint(d.from + k + 1), start, dur: STEP_MS.step, kind: 'step' });
  }
  const end = DRAGON_PAUSE_MS + d.steps * STEP_MS.step;
  const tl: Timeline = { motions: [{ key: 'dragon', startAngle: 0, segments }], booms: [], total: end };
  for (const e of d.eaten) {
    tl.motions.push(returnHome(e.seat, e.piece, e.from, end));
    tl.booms.push({ at: movePoint(e.seat, e.piece, e.from), start: end });
    tl.total = end + CAPTURE_MS;
  }
  return tl;
}

/** The dragon exploding: a blast where it stands, and the pieces it took flying home. */
function dragonBlastTimeline(blast: NonNullable<GameState['dragonBlast']>): Timeline {
  const here = dragonPoint(blast.at);
  const stay: Motion = { key: 'dragon', startAngle: 0, segments: [{ from: here, to: here, start: 0, dur: CAPTURE_MS, kind: 'step' }] };
  const tl: Timeline = { motions: [stay], booms: [{ at: here, start: 0 }], total: CAPTURE_MS };
  for (const v of blast.hit) {
    tl.booms.push({ at: movePoint(v.seat, v.piece, v.from), start: 0 });
    if (!v.saved) tl.motions.push(returnHome(v.seat, v.piece, v.from, 0));
  }
  return tl;
}

/** The engineer going off: a blast where it stood, it gone, and what it took flying home. */
function heroBlastTimeline(blast: NonNullable<GameState['heroBlast']>): Timeline {
  const here = TRACK_CELLS[blast.square];
  const gone: Motion = { key: pieceKey(blast.seat, HERO), startAngle: 0, segments: [{ from: here, to: HANGAR_CENTERS[blast.seat], start: 0, dur: CAPTURE_MS, kind: 'capture' }] };
  const tl: Timeline = { motions: [gone], booms: [{ at: here, start: 0 }], total: CAPTURE_MS };
  for (const v of blast.hit) {
    tl.booms.push({ at: movePoint(v.seat, v.piece, v.from), start: 0 });
    if (!v.saved) tl.motions.push(returnHome(v.seat, v.piece, v.from, 0));
  }
  return tl;
}

/** A reaction GIF showing over a seat's hangar. */
export interface ActiveReaction {
  key: number;
  seat: Seat;
  id: string;
}

export interface AnimFrame {
  /** Positions in board grid units, keyed "seat:piece". */
  pieces: Map<string, AnimPiece>;
  effects: (Point & { t: number })[];
}

type SegKind = StepKind | 'capture';

interface Segment {
  from: Point;
  to: Point;
  start: number;
  dur: number;
  kind: SegKind;
}

interface Motion {
  key: string;
  /** Heading before the first segment, so turns ease in instead of snapping. */
  startAngle: number;
  segments: Segment[];
  /** When it disappears, if it does. */
  goneAt?: number;
}

interface Timeline {
  motions: Motion[];
  booms: { at: Point; start: number }[];
  total: number;
}

const BOOM_MS = 520;
const POPUP_MS = 1400;
let popupIds = 0;

/** When each scoring moment of a move happens, measured from the start of its animation. */
interface ScoreMoment {
  at: Point;
  delay: number;
  text: string;
  seat: Seat;
  big?: boolean;
}

/** With cinematic moments on, a kill streak gets a banner (see moveBanner), so its popup shows just the points. */
function scoreMoments(ev: MoveEvent, cinematic: boolean): ScoreMoment[] {
  const out = ev.captures.map((c): ScoreMoment => {
    const spree = cinematic ? null : killStreakName(c.streak ?? 1);
    const marks = `${c.king ? '👑 ' : ''}${c.revenge ? '⚔️ ' : ''}`;
    return {
      at: movePoint(c.seat, c.piece, c.from),
      delay: captureAt(ev, c),
      text: spree ? `${spree}! ${marks}+${c.points}` : `${marks}+${c.points}`,
      seat: ev.seat,
      big: !!spree,
    };
  });
  if (ev.bridge) {
    const text = ev.bridge.kind === 'heaven' ? '🌈 +10' : `🔥 ${ev.bridge.to - ev.bridge.from}`;
    out.push({ at: TRACK_CELLS[ev.bridge.square], delay: stepEnd(ev, ev.bridge.atStep - 1), text, seat: ev.seat, big: false });
  }
  if (ev.to === GOAL && !ev.hero) {
    const text = ev.bonus ? `+${POINTS.home} · 🏆 +${ev.bonus}` : `+${POINTS.home}`;
    out.push({ at: movePoint(ev.seat, ev.piece, GOAL), delay: arrivalAt(ev), text, seat: ev.seat });
  }
  const hero = ev.hero;
  if (hero) {
    for (const sq of hero.hijacked) {
      const i = ev.path.findIndex((step) => step.pos === sq);
      out.push({ at: TRACK_CELLS[sq], delay: stepEnd(ev, i), text: '💣🔄', seat: ev.seat });
    }
    const took = hero.stolen.reduce((n, x) => n + x.points, 0) + (hero.bounty ?? 0);
    if (hero.stolen.length) out.push({ at: TRACK_CELLS[ev.to], delay: arrivalAt(ev), text: `💰 +${took}`, seat: ev.seat });
  }
  for (const g of ev.heroSaves ?? []) out.push({ at: TRACK_CELLS[g.square], delay: arrivalAt(ev), text: '🛡️', seat: g.seat });
  for (const z of ev.zombies ?? []) out.push({ at: dragonPoint(z.at), delay: stepEnd(ev, z.atStep), text: `${z.dragon ? '🐉' : ''}🧟 +${z.points}`, seat: ev.seat, big: !!z.dragon });
  for (const v of ev.hero?.charmed ?? []) out.push({ at: movePoint(v.seat, v.piece, v.from), delay: arrivalAt(ev), text: '🪄', seat: ev.seat });
  const b = ev.bombed;
  if (b) {
    const text = b.saved ? '🦺 Saved!' : b.points ? `💣 +${b.points}` : '💣';
    // The dragon's bomb scores for nobody: its pop is in the mover's colour.
    const bomber = b.owner ?? ev.seat;
    out.push({ at: squarePoint(b.square), delay: stepEnd(ev, b.atStep), text, seat: b.saved ? ev.seat : bomber });
    for (const v of b.blast ?? []) {
      out.push({ at: movePoint(v.seat, v.piece, v.from), delay: stepEnd(ev, b.atStep), text: v.saved ? '🦺 Saved!' : v.points ? `💥 +${v.points}` : '💥', seat: v.saved ? v.seat : bomber });
    }
  }
  // What a magic box held is shown on its own card (see BoxReveal), not as a popup.
  return out;
}

/**
 * A knocked-out piece flying back to its hangar; a hero flies to its player's hangar and is gone. `at`: where it
 * starts from, when not its square (a plane a bomb got in the air).
 */
function returnHome(seat: Seat, piece: number, from: number, start: number, at = movePoint(seat, piece, from)): Motion {
  const hero = piece >= HERO;
  return {
    key: pieceKey(seat, piece),
    startAngle: hero ? 0 : restHeading(seat, piece, from),
    segments: [{ from: at, to: hero ? HANGAR_CENTERS[seat] : HANGAR_SLOTS[seat][piece], start, dur: CAPTURE_MS, kind: 'capture' }],
  };
}

/** The trickster's swap: each piece flies straight to where the other stood. */
function trickTimeline(ev: TrickEvent): Timeline {
  const fly = (seat: Seat, piece: number, from: number, to: number): Motion => ({
    key: pieceKey(seat, piece),
    startAngle: restHeading(seat, piece, from),
    segments: [{ from: movePoint(seat, piece, from), to: movePoint(seat, piece, to), start: 0, dur: TRICK_MS, kind: 'fly' }],
  });
  return { motions: [fly(ev.seat, ev.piece, ev.from, ev.to), fly(ev.other.seat, ev.other.piece, ev.other.from, ev.other.to)], booms: [], total: TRICK_MS };
}

function moveTimeline(ev: MoveEvent): Timeline {
  // Whose piece moves: the mover's, or one it charmed.
  const [ms, mp] = ev.charm ? [ev.charm.seat, ev.charm.piece] : [ev.seat, ev.piece];
  const segments: Segment[] = [];
  let from = movePoint(ev.seat, ev.piece, ev.from);
  ev.path.forEach((step, i) => {
    const to = movePoint(ev.seat, ev.piece, step.pos);
    const dur = STEP_MS[step.kind];
    // stepEnd counts the pause while an opened magic box shows its contents; the piece waits on the box.
    segments.push({ from, to, start: stepEnd(ev, i) - dur, dur, kind: step.kind });
    from = to;
  });
  const t = settledAt(ev);
  const tl: Timeline = {
    motions: [{ key: pieceKey(ev.seat, ev.piece), startAngle: ev.hero ? 0 : restHeading(ms, mp, ev.from), segments }],
    booms: [],
    total: t,
  };
  // A hero whose lap is done leaves with a puff where it stopped (the engineer goes off later, with a countdown).
  if (ev.hero?.ends && ev.hero.kind !== 'engineer' && ev.to !== HANGAR) tl.booms.push({ at: TRACK_CELLS[ev.to], start: t });
  for (const c of ev.captures) {
    const start = captureAt(ev, c);
    tl.motions.push(returnHome(c.seat, c.piece, c.from, start));
    tl.booms.push({ at: movePoint(c.seat, c.piece, c.from), start });
    tl.total = Math.max(tl.total, start + CAPTURE_MS);
  }
  // Zombies knocked out vanish in a puff where they stood.
  for (const z of ev.zombies ?? []) {
    const start = stepEnd(ev, z.atStep);
    const p = dragonPoint(z.at);
    tl.motions.push({ key: `zombie:${z.i}`, startAngle: 0, segments: [{ from: p, to: p, start, dur: 1, kind: 'step' }], goneAt: start });
    tl.booms.push({ at: p, start });
    tl.total = Math.max(tl.total, start + CAPTURE_MS);
  }
  const blast = blastOf(ev);
  if (blast) {
    // Later motions for the same piece take over, so it flies home from where it blew up.
    const at = blastAt(ev);
    // A bomb under a flight line gets the plane over the bomb, halfway.
    tl.motions.push(returnHome(ms, mp, blast.pos, at, ev.bombed?.byFlight ? squarePoint(blast.square) : undefined));
    tl.booms.push({ at: squarePoint(blast.square), start: at });
    tl.total = Math.max(tl.total, at + CAPTURE_MS);
  }
  // A super bomb takes the pieces around it along, whether or not the one that set it off survived.
  for (const v of ev.bombed?.blast ?? []) {
    if (v.saved) continue;
    const at = stepEnd(ev, ev.bombed!.atStep);
    tl.motions.push(returnHome(v.seat, v.piece, v.from, at));
    tl.booms.push({ at: movePoint(v.seat, v.piece, v.from), start: at });
    tl.total = Math.max(tl.total, at + CAPTURE_MS);
  }
  return tl;
}

function penaltyTimeline(ev: RollEvent): Timeline {
  const tl: Timeline = { motions: [], booms: [], total: CAPTURE_MS };
  for (const p of ev.penalized) {
    tl.motions.push(returnHome(ev.seat, p.piece, p.from, 0));
    tl.booms.push({ at: movePoint(ev.seat, p.piece, p.from), start: 0 });
  }
  return tl;
}

const ease = (u: number) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);

// How high each kind of move hops (0..1) and how much it grows at the top of the arc.
const HOP: Record<SegKind, { lift: number; grow: number }> = {
  step: { lift: 0.28, grow: 0.04 },
  bounce: { lift: 0.28, grow: 0.04 },
  launch: { lift: 0.6, grow: 0.15 },
  jump: { lift: 0.85, grow: 0.3 },
  fly: { lift: 1, grow: 0.7 },
  bridge: { lift: 1, grow: 0.55 },
  capture: { lift: 1, grow: -0.3 },
};

function frameAt(tl: Timeline, t: number): AnimFrame {
  const pieces = new Map<string, AnimPiece>();
  for (const m of tl.motions) {
    if (t < m.segments[0].start) continue;
    let i = m.segments.length - 1;
    let u = 1;
    for (let j = 0; j < m.segments.length; j++) {
      const s = m.segments[j];
      if (t < s.start + s.dur) {
        i = j;
        u = Math.max(0, (t - s.start) / s.dur);
        break;
      }
    }
    const seg = m.segments[i];
    const e = ease(u);
    const arc = Math.sin(Math.PI * u);
    const hop = HOP[seg.kind];
    const dir = heading(seg.from, seg.to);
    const prev = i > 0 ? heading(m.segments[i - 1].from, m.segments[i - 1].to) : m.startAngle;
    pieces.set(m.key, {
      x: seg.from.x + (seg.to.x - seg.from.x) * e,
      y: seg.from.y + (seg.to.y - seg.from.y) * e,
      angle: seg.kind === 'capture' ? prev : lerpAngle(prev, dir, Math.min(1, u / 0.35)),
      scale: 1 + hop.grow * arc,
      lift: hop.lift * arc,
      spin: seg.kind === 'capture' ? 540 * e : 0,
      ...(m.goneAt !== undefined && t >= m.goneAt ? { gone: true } : {}),
    });
  }
  const effects = tl.booms
    .filter((b) => t >= b.start && t < b.start + BOOM_MS)
    .map((b) => ({ ...b.at, t: (t - b.start) / BOOM_MS }));
  return { pieces, effects };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The sounds of a move, each with when it plays, in ms from the start of the move's animation. */
function moveSounds(ev: MoveEvent): { at: number; play: () => void }[] {
  const out: { at: number; play: () => void }[] = [];
  ev.path.forEach((step, i) => {
    const end = stepEnd(ev, i);
    if (step.kind === 'fly' || step.kind === 'bridge') out.push({ at: end - STEP_MS[step.kind], play: sfx.fly });
    else if (step.kind === 'jump') out.push({ at: end - STEP_MS.jump, play: sfx.jump });
    else if (step.kind === 'launch') out.push({ at: 0, play: sfx.launch });
    else out.push({ at: end, play: sfx.step });
  });
  for (const c of ev.captures) out.push({ at: captureAt(ev, c), play: (c.streak ?? 1) >= 2 ? sfx.streak : sfx.hit });
  for (const z of ev.zombies ?? []) out.push({ at: stepEnd(ev, z.atStep), play: sfx.hit });
  if (blastOf(ev) || ev.bombed?.blast?.some((v) => !v.saved)) out.push({ at: blastOf(ev) ? blastAt(ev) : stepEnd(ev, ev.bombed!.atStep), play: sfx.boom });
  if (ev.bombed?.saved) out.push({ at: stepEnd(ev, ev.bombed.atStep), play: sfx.good });
  const box = ev.box;
  if (box?.outcome) {
    const open = boxOpenAt(ev);
    out.push({ at: open, play: sfx.box });
    const outcome = box.outcome === 'freeze' ? sfx.freeze : (box.outcome === 'bomb' && !box.saved) || box.outcome === 'minus' ? sfx.bad : sfx.good;
    out.push({ at: open + 350, play: outcome });
  }
  if (ev.to === GOAL) out.push({ at: arrivalAt(ev), play: sfx.home });
  if (ev.seatFinished || ev.gameOver) out.push({ at: arrivalAt(ev) + 450, play: sfx.win });
  if (ev.power) out.push({ at: arrivalAt(ev), play: sfx.power });
  return out;
}

/**
 * Joins a room and replays its updates in order, animating dice rolls and moves before
 * each new state is shown. Falls behind gracefully by speeding up or skipping animations.
 */
export function useRoomStream(code: string) {
  const [view, setView] = useState<RoomView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [anim, setAnim] = useState<AnimFrame | null>(null);
  const [rolling, setRolling] = useState<boolean | 'slow'>(false);
  const [lastRoll, setLastRoll] = useState<{ seat: Seat; value: number } | null>(null);
  /** The dice has stopped and shows its number while the rest of the roll plays (the dragon moving with it). */
  const [landed, setLanded] = useState(false);
  const [animating, setAnimating] = useState(false);
  const [popups, setPopups] = useState<Popup[]>([]);
  const [reactions, setReactions] = useState<ActiveReaction[]>([]);
  const [reveal, setReveal] = useState<BoxReveal | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [shake, setShake] = useState(false);
  const [countdown, setCountdown] = useState<Countdown | null>(null);
  /** The engineer's last super bomb, shown going down before the state with it comes in. */
  const [dropped, setDropped] = useState<Bomb | null>(null);
  /** A roll that couldn't be played: it stays on the dice while the next player goes, until the next roll. */
  const [held, setHeld] = useState<{ seat: Seat; value: number } | null>(null);

  const queue = useRef<RoomUpdate[]>([]);
  const running = useRef(false);
  const current = useRef<RoomView | null>(null);
  const alive = useRef(true);
  const clockOffset = useRef(0);

  const commit = useCallback((room: RoomView) => {
    setAnim(null);
    setLanded(false);
    setDropped(null);
    if (current.current && room.serverNow < current.current.serverNow) return;
    current.current = room;
    clockOffset.current = room.serverNow - Date.now();
    setView(room);
  }, []);

  const play = useCallback((tl: Timeline, speed: number) => {
    return new Promise<void>((resolve) => {
      const t0 = performance.now();
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(fallback);
        resolve();
      };
      // Hidden tabs get no animation frames; the timer makes sure the queue keeps moving.
      const fallback = setTimeout(finish, tl.total / speed + 60);
      const tick = () => {
        if (done) return;
        if (!alive.current) return finish();
        const t = (performance.now() - t0) * speed;
        setAnim(frameAt(tl, Math.min(t, tl.total)));
        if (t >= tl.total) return finish();
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }, []);

  const showBanner = useCallback((text: string, tone: Banner['tone']) => {
    const shown: Banner = { key: ++popupIds, text, tone };
    setBanner(shown);
    sfx.sting();
    setTimeout(() => setBanner((b) => (b?.key === shown.key ? null : b)), tone === 'event' ? EVENT_BANNER_MS : BANNER_MS);
  }, []);

  const pump = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      while (queue.current.length && alive.current) {
        const u = queue.current.shift()!;
        const ev = u.event;
        const behind = queue.current.length;
        const skip = document.hidden || behind > 6;
        const speed = behind > 2 ? 3 : 1;
        if (ev?.type === 'roll') {
          setLastRoll({ seat: ev.seat, value: ev.dice });
          setHeld(null);
        }
        const cinematic = u.room.settings.cinematic !== false;
        // Announced once the update has played: a new surprise event, or the dragon arriving.
        const before = current.current?.game;
        const announce = () => {
          const after = u.room.game;
          if (!before || !after || skip) return;
          if (after.event && after.event.n !== before.event?.n) {
            showBanner(EVENT_BANNERS[after.event.kind], 'event');
            sfx.event(after.event.kind);
          } else if (after.dragon && !before.dragon) {
            showBanner('🐉 اژدها آمد! مراقب باشید', 'event');
            sfx.roar();
          } else if (after.heal && after.heal.n !== before.heal?.n) {
            showBanner('🩺 طبیب نجاتش داد! مهره به‌جای آشیانه کنار طبیب برگشت', 'event');
          } else if (after.endsAt && !before.endsAt && after.phase !== 'over') {
            showBanner(`🏁 نفر دوم هم رسید! بازی ${ENDGAME_ROUNDS.toLocaleString('fa-IR')} دور دیگر تمام می‌شود`, 'event');
          }
        };
        // The dragon or the engineer going off: it stays where it is for a 1, 2, 3, then blows, just before the new state shows.
        const after = u.room.game;
        const blasts: { at: Point; text: string; timeline: Timeline }[] = [];
        if (!skip && before && after?.dragonBlast && after.dragonBlast.n !== before.dragonBlast?.n) {
          blasts.push({ at: dragonPoint(after.dragonBlast.at), text: '🐉💥 اژدها منفجر شد!', timeline: dragonBlastTimeline(after.dragonBlast) });
        }
        if (!skip && before && after?.heroBlast && after.heroBlast.n !== before.heroBlast?.n) {
          blasts.push({ at: TRACK_CELLS[after.heroBlast.square], text: '👷💥 مهندس بمب منفجر شد!', timeline: heroBlastTimeline(after.heroBlast) });
        }
        const explode = async () => {
          for (const b of blasts) {
            for (let n = 1; n <= 3; n++) {
              setCountdown({ n, at: b.at });
              sfx.tick(n === 3);
              await sleep(COUNTDOWN_MS / 3 / speed);
            }
            setCountdown(null);
            showBanner(b.text, 'kill');
            sfx.boom();
            if (cinematic) {
              setShake(true);
              setTimeout(() => setShake(false), 650);
            }
            await play(b.timeline, speed);
          }
        };
        if (ev && current.current?.game && !skip) {
          setAnimating(true);
          // Reactions can come with any event (a move, or a roll of three sixes), timed from its start.
          for (const r of u.reactions ?? []) {
            const shown: ActiveReaction = { key: ++popupIds, seat: r.seat, id: r.id };
            setTimeout(() => {
              if (!alive.current) return;
              // A newer reaction for the same hangar replaces the old one.
              setReactions((list) => [...list.filter((x) => x.seat !== shown.seat), shown]);
              setTimeout(() => setReactions((list) => list.filter((x) => x.key !== shown.key)), REACTION_MS);
            }, r.at / speed);
          }
          if (ev.type === 'roll') {
            // A held dice tumbles in slow motion, slowing down to its number.
            const slow = !!ev.slow && !skip;
            setRolling(slow ? 'slow' : true);
            if (slow) sfx.slowRoll(SLOW_ROLL_MS / 1000);
            else sfx.roll();
            await sleep((slow ? SLOW_ROLL_MS : ROLL_MS) / speed);
            setRolling(false);
            if (slow) sfx.slam();
            setLanded(true);
            if (ev.outcome === 'penalty' || ev.outcome === 'forfeit') sfx.bad();
            else sfx.land();
            // The zombies go first, then the dragon, then the player.
            const z = ev.zombies;
            const zMs = z ? zombieMs(ev) : 0;
            if (z) {
              const stop = (DRAGON_PAUSE_MS + Math.max(0, ...z.moves.map((m) => m.steps)) * STEP_MS.step) / speed;
              setTimeout(() => alive.current && sfx.groan(), DRAGON_PAUSE_MS / speed);
              if (z.bitten.length) setTimeout(() => alive.current && sfx.hit(), stop);
              if (z.blown.length) setTimeout(() => alive.current && sfx.boom(), stop);
              const count = u.room.game?.zombies?.length ?? 0;
              const keeper = z.saved?.[0];
              const text = z.turned
                ? '🐉🧟 زامبی اژدها را گاز گرفت! حالا زامبی‌اژدهاست'
                : keeper
                  ? keeper.by === 'rider'
                    ? '🐲 اژدهاسوار جای مهره جلوی زامبی فدا شد!'
                    : '💂 نگهبان مهره‌ها را از گاز زامبی حفظ کرد!'
                  : z.made.length
                    ? `🧟👑 زامبی پادشاه را گاز گرفت! حالا ${count.toLocaleString('fa-IR')} زامبی داریم`
                    : z.bitten.length
                      ? '🧟 زامبی گاز گرفت! مهره به آشیانه برگشت'
                      : z.blown.length
                        ? '🧟💥 زامبی روی بمب منفجر شد!'
                        : null;
              if (text && !skip) setTimeout(() => alive.current && showBanner(text, keeper ? 'event' : z.turned || z.bitten.length ? 'kill' : 'gold'), stop);
            }
            const d = ev.dragon;
            if (d) {
              // The number shows first; then the dragon goes as far as it says.
              const stops = (zMs + DRAGON_PAUSE_MS + d.steps * STEP_MS.step) / speed;
              setTimeout(() => alive.current && sfx.roar(), (zMs + DRAGON_PAUSE_MS) / speed);
              if (d.eaten.length) setTimeout(() => alive.current && sfx.hit(), stops);
              if (d.saved?.length && !skip) {
                const who = d.saved[0].by === 'rider' ? '🐲 اژدهاسوار' : '💂 نگهبان';
                setTimeout(() => alive.current && showBanner(`${who} جای مهره‌ها فدا شد!`, 'event'), stops);
              }
              if (d.bomb !== undefined && !skip) {
                setTimeout(() => {
                  if (!alive.current) return;
                  sfx.place();
                  showBanner(d.superBomb ? '🐉💥 سه شیش پشت هم! اژدها ابر بمب گذاشت' : '🐉💣 دو شیش پشت هم! اژدها بمب گذاشت', 'kill');
                }, stops);
              }
              if (d.turned && !skip) {
                setTimeout(() => {
                  if (!alive.current) return;
                  sfx.groan();
                  showBanner('🐉🧟 اژدها روی زامبی رفت و زامبی‌اژدها شد!', 'kill');
                }, stops + (d.bomb !== undefined ? 1200 / speed : 0));
              }
            }
            const walks = then(z ? zombieTimeline(ev) : null, d ? dragonTimeline(ev) : null, zMs);
            if (walks) await play(walks, speed);
            if (ev.penalized.length) await play(penaltyTimeline(ev), speed);
            if (ev.outcome === 'pass') {
              // Show the turn moving on at once, with the number still up.
              await explode();
              commit(u.room);
              announce();
              setHeld({ seat: ev.seat, value: ev.dice });
              continue;
            }
          } else if (ev.type === 'power' || ev.type === 'vest') {
            (ev.type === 'power' ? sfx.power : sfx.good)();
            if (ev.type === 'power' && ev.choice === 'zombie' && ev.square !== undefined && !skip) {
              sfx.groan();
              showBanner('🧟 یک زامبی وارد بازی شد! عقب‌عقب می‌آید', 'event');
            }
            await explode();
            commit(u.room);
            announce();
            continue;
          } else if (ev.type === 'hero') {
            // Heroes picked for the game: nothing to play.
            commit(u.room);
            announce();
            continue;
          } else if (ev.type === 'move' && ev.hero?.launch) {
            // A hero comes on with a fanfare and a banner, and grows in at the takeoff spot (CSS).
            const look = HERO_LOOK[ev.hero.kind];
            sfx.hero();
            commit(u.room);
            announce();
            showBanner(`${look.face} ${look.fa} آمد! ${look.badge}`, 'gold');
            await sleep(HERO_MS / speed);
            continue;
          } else if (ev.type === 'trick') {
            // The trickster's swap: the two pieces fly to each other's square.
            showBanner('🎩 شعبده‌بازی! جای دو مهره عوض شد', 'event');
            sfx.fly();
            await play(trickTimeline(ev), speed);
            commit(u.room);
            announce();
            continue;
          } else if (ev.type === 'bomb' && ev.ends) {
            // The engineer's last super bomb goes down, then it counts to three where it stands and goes off.
            setDropped({ square: ev.square, owner: ev.seat, super: true });
            sfx.place();
            await sleep(BOMB_MS / speed);
            await explode();
            commit(u.room);
            announce();
            continue;
          } else if (ev.type === 'bomb' || ev.type === 'box' || ev.type === 'bridge' || ev.type === 'safe') {
            // The bomb or box drops in (CSS) once the new state is shown.
            sfx.place();
            await explode();
            commit(u.room);
            announce();
            await sleep(BOMB_MS / speed);
            continue;
          } else {
            // A big knock-out plays in slow motion, with its banner; a super bomb shakes the board.
            const big = moveBanner(ev);
            const pace = big?.slow && cinematic ? speed * 0.6 : speed;
            if (big && (!big.slow || cinematic)) setTimeout(() => alive.current && showBanner(big.text, big.tone), big.at / pace);
            if (cinematic && ev.bombed?.blast?.some((v) => !v.saved)) {
              setTimeout(() => {
                if (!alive.current) return;
                setShake(true);
                setTimeout(() => setShake(false), 650);
              }, stepEnd(ev, ev.bombed.atStep) / pace);
            }
            for (const s of moveSounds(ev)) setTimeout(() => alive.current && s.play(), s.at / pace);
            for (const m of scoreMoments(ev, cinematic)) {
              const popup: Popup = { ...m.at, id: ++popupIds, text: m.text, seat: m.seat, big: m.big };
              setTimeout(() => {
                if (!alive.current) return;
                setPopups((list) => [...list, popup]);
                setTimeout(() => setPopups((list) => list.filter((p) => p.id !== popup.id)), POPUP_MS);
              }, m.delay / pace);
            }
            if (ev.box?.outcome) {
              const shown: BoxReveal = { key: ++popupIds, seat: ev.seat, box: ev.box };
              setTimeout(() => {
                if (!alive.current) return;
                setReveal(shown);
                setTimeout(() => setReveal((r) => (r?.key === shown.key ? null : r)), BOX_REVEAL_MS / pace);
              }, boxOpenAt(ev) / pace);
            }
            await play(moveTimeline(ev), pace);
          }
          await explode();
        }
        commit(u.room);
        announce();
      }
    } finally {
      running.current = false;
      setAnimating(false);
      setRolling(false);
      setLanded(false);
      setCountdown(null);

    }
  }, [commit, play, showBanner]);

  useEffect(() => {
    alive.current = true;
    const socket = getSocket();
    const join = () =>
      call('room:join', { code })
        .then((room) => {
          queue.current = [];
          current.current = null;
          setHeld(null);
          commit(room);
          const last = room.events.at(-1);
          if (last?.type === 'roll') setLastRoll({ seat: last.seat, value: last.dice });
          setError(null);
        })
        .catch((e: Error) => setError(e.message));
    const onUpdate = (u: RoomUpdate) => {
      if (u.room.code !== code) return;
      queue.current.push(u);
      void pump();
    };
    const onClosed = (info: { code: string; reason: string }) => {
      if (info.code === code) setError(`This game was closed (${info.reason.toLowerCase()}).`);
    };
    socket.on('room:update', onUpdate);
    socket.on('room:closed', onClosed);
    socket.on('connect', join);
    if (socket.connected) join();
    return () => {
      alive.current = false;
      socket.off('room:update', onUpdate);
      socket.off('room:closed', onClosed);
      socket.off('connect', join);
      socket.emit('room:unwatch', { code });
    };
  }, [code, commit, pump]);

  const now = useCallback(() => Date.now() + clockOffset.current, []);

  return { view, error, anim, rolling, landed, lastRoll, held, animating, popups, reactions, reveal, banner, shake, countdown, dropped, now };
}
