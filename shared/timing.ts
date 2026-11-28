import { HANGAR } from './board.ts';
import type { Capture, GameEvent, MoveEvent, RollEvent, StepKind } from './rules.ts';

// Animation lengths in ms. The client plays them; the server waits for them before a bot acts.
export const STEP_MS: Record<StepKind, number> = {
  launch: 480,
  step: 200,
  bounce: 200,
  jump: 400,
  fly: 850,
  bridge: 950,
};
export const ROLL_MS = 750;
/** A dice held down and let go tumbles in slow motion this long instead, slowing to its number. */
export const SLOW_ROLL_MS = 2600;
export const CAPTURE_MS = 700;
/** A bomb or a magic box dropping onto its square. */
export const BOMB_MS = 700;
/** How long an opened magic box shows what was inside; the piece waits on the box meanwhile. */
export const BOX_REVEAL_MS = 3000;
/**
 * A roll that can't be played stays on the dice this long before the next player goes, in games with a
 * computer player, which would otherwise roll before anyone saw it. Among people the next one just rolls.
 */
export const PASS_HOLD_MS = 2000;
/** A trickster's swap: the two pieces fly to each other's square. */
export const TRICK_MS = 1100;
/** Picking a power on a power square. */
export const POWER_MS = 300;
/** A hero coming on to the board (launched). */
export const HERO_MS = 1100;
/** The 1, 2, 3 counted on the board before the dragon or the engineer goes off. */
export const COUNTDOWN_MS = 1800;

/** How long an event plays. `holdPasses`: whether an unplayable roll is held for PASS_HOLD_MS (games with a bot). */
export function eventDuration(event: GameEvent | null | undefined, holdPasses = true): number {
  if (!event) return 0;
  if (event.type === 'roll') {
    return (event.slow ? SLOW_ROLL_MS : ROLL_MS) + zombieMs(event) + dragonMs(event) + (event.penalized.length ? CAPTURE_MS : 0) + (event.outcome === 'pass' && holdPasses ? PASS_HOLD_MS : 0);
  }
  // The engineer's last super bomb drops, then it counts down and goes off.
  if (event.type === 'bomb' && event.ends) return BOMB_MS + COUNTDOWN_MS + CAPTURE_MS;
  if (event.type === 'bomb' || event.type === 'box' || event.type === 'bridge' || event.type === 'safe') return BOMB_MS;
  if (event.type === 'power' || event.type === 'vest' || event.type === 'hero') return POWER_MS;
  if (event.type === 'trick') return TRICK_MS;
  if (event.hero?.launch) return HERO_MS;
  let ms = settledAt(event);
  // Knocked-out pieces, the mover itself after a bomb, or a super bomb's blast fly back to the hangar.
  if (event.captures.length || event.zombies?.length || event.to === HANGAR || event.bombed?.blast?.some((v) => !v.saved)) ms += CAPTURE_MS;
  return ms;
}

/** How long the dice shows its number before the dragon moves with it. */
export const DRAGON_PAUSE_MS = 450;

/** When the dragon stops after a roll, in ms from the start of the roll (the zombies go first). */
export function dragonStopsAt(event: RollEvent): number {
  return ROLL_MS + zombieMs(event) + DRAGON_PAUSE_MS + (event.dragon?.steps ?? 0) * STEP_MS.step;
}

/** When the zombies stop after a roll, in ms from the start of the roll. */
export function zombiesStopAt(event: RollEvent): number {
  return ROLL_MS + DRAGON_PAUSE_MS + Math.max(0, ...(event.zombies?.moves ?? []).map((m) => m.steps)) * STEP_MS.step;
}

/**
 * The zombies stepping back with a roll, all at once, before the dragon: a pause while the dice shows, their steps,
 * then what they bit or blew up flying home.
 */
export function zombieMs(event: RollEvent): number {
  const z = event.zombies;
  if (!z) return 0;
  return zombiesStopAt(event) - ROLL_MS + (z.bitten.length || z.blown.length || z.crumbled?.length ? CAPTURE_MS : 0);
}

/** The dragon stepping along with a roll, square by square, then anything it ate flying home, or the 1, 2, 3 and its blast. */
export function dragonMs(event: RollEvent): number {
  const d = event.dragon;
  if (!d) return 0;
  return DRAGON_PAUSE_MS + d.steps * STEP_MS.step + (d.eaten.length || d.exploded ? CAPTURE_MS : 0) + (d.exploded ? COUNTDOWN_MS : 0);
}

/** When step `i` of a move's path ends, in ms from the start of the move. Steps after an opened box wait for its reveal. */
export function stepEnd(ev: MoveEvent, i: number): number {
  let t = ev.box?.outcome && i > ev.box.atStep ? BOX_REVEAL_MS : 0;
  for (let j = 0; j <= i && j < ev.path.length; j++) t += STEP_MS[ev.path[j].kind];
  return t;
}

/** When a knock-out happens, in ms from the start of the move: on landing, or halfway through a flight. */
export function captureAt(ev: MoveEvent, c: Capture): number {
  const i = Math.min(c.atStep, ev.path.length - 1);
  const end = stepEnd(ev, i);
  return c.byFlight ? end - STEP_MS[ev.path[i].kind] / 2 : end;
}

/** When the moving piece reaches the end of its path, in ms from the start of the move. */
export function arrivalAt(ev: MoveEvent): number {
  return stepEnd(ev, ev.path.length - 1);
}

/** When a magic box the move landed on opens. */
export function boxOpenAt(ev: MoveEvent): number {
  return ev.box ? stepEnd(ev, ev.box.atStep) : 0;
}

/** When the move is over, box reveal included (before any piece flies home). */
export function settledAt(ev: MoveEvent): number {
  return Math.max(arrivalAt(ev), ev.box?.outcome ? boxOpenAt(ev) + BOX_REVEAL_MS : 0);
}

/** When a bomb blows the mover up: on landing for a placed bomb, after the reveal for one in a box. */
export function blastAt(ev: MoveEvent): number {
  // A bomb under a flight line gets the plane halfway, as a flight's knock-out does.
  if (ev.bombed && !ev.bombed.saved) return stepEnd(ev, ev.bombed.atStep) - (ev.bombed.byFlight ? STEP_MS.fly / 2 : 0);
  return boxOpenAt(ev) + BOX_REVEAL_MS;
}
