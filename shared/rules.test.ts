import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { botAction, chooseBomb, chooseBox, chooseMove, chooseTeam, chooseTrick, type BotLevel } from './ai.ts';
import {
  ABSOLUTE,
  FLIGHT_CROSSES,
  FLIGHT_FROM,
  FLIGHT_TO,
  GOAL,
  HANGAR,
  HOME,
  HOME_FIRST,
  homeCell,
  homeCellOf,
  HOME_LAST,
  SEATS,
  TAKEOFF,
  TAKEOFF_CELLS,
  TRACK,
  TRACK_CELLS,
  TRACK_FIRST,
  TRACK_LAST,
  flightCrossedSeat,
  isOnTrack,
  isOwnColor,
  trackColor,
  trackIndex,
  type Seat,
} from './board.ts';
import { MEANNESS, rollWeighted, rollWeights } from './dice.ts';
import { REACTIONS, REACTION_BY_ID, reactionsFor } from './reactions.ts';
import { BOX_REVEAL_MS, CAPTURE_MS, COUNTDOWN_MS, DRAGON_PAUSE_MS, ROLL_MS, SLOW_ROLL_MS, STEP_MS, blastAt, boxOpenAt, eventDuration } from './timing.ts';
import { EARLY_UNTIL, KING, LATE_FROM, POINTS, REVENGE, captureValue, killStreakBonus } from './scoring.ts';
import {
  DEFAULT_RULES,
  applyBomb,
  applyBox,
  applyHero,
  applyTrick,
  trickOptions,
  applyMove,
  applyPlace,
  applyPower,
  applyRoll,
  applyVest,
  distinctMoves,
  vestOptions,
  freeSquares,
  createGame,
  newStats,
  placeOptions,
  planMove,
  ambushStart,
  availablePowers,
  AMBUSH_ROUNDS,
  BOUNTY,
  DRAGON_EVERY_ROUNDS,
  DRAGON_FIRST_ROUNDS,
  DRAGON_PATH,
  DRAGON_PRIZE,
  asSeen,
  charmMove,
  legalPieces,
  CHARM_ROUNDS,
  FROST_REACH,
  FROST_TURNS,
  HERO,
  HERO_BACK,
  GUARDIAN_KILL,
  HERO_START,
  HERO_KILL,
  HERO_LIFE,
  ICE_TURNS,
  LAUNCH,
  HERO_REST,
  POWER_FROM_ROUNDS,
  POWER_REST_ROUNDS,
  ENDGAME_ROUNDS,
  FROST_STILL_ROLLS,
  trickTargets,
  powerRestLeft,
  HERO_TEAM,
  HERO_ROLE,
  HERO_ROLES,
  heroRestLeft,
  HERO_BOX,
  KING_THIEF_TIMES,
  THIEF_TIMES,
  type BombEvent,
  type HeroKind,
  type PowerChoice,
  EVENT_BOOST,
  EVENT_EVERY_ROUNDS,
  WORLD_EVENTS,
  ONCE_POWERS,
  canLaunch,
  MAX_ZOMBIES,
  TRACK_AT,
  ZOMBIE_KILL,
  zombieWalk,
  wallSquares,
  BOX_OUTCOMES,
  type BoxOutcome,
  type GameState,
  type Rules,
} from './rules.ts';

// Magic boxes are off unless a test turns them on, so games start straight at the first roll.
// Power squares are off too, so no move stops on one by chance, and so are kings, so piece 0 scores like
// any other, and surprise events, the bounty, the dragon and heroes; tests for those turn them on.
const QUIET: Partial<Rules> = { magicBoxes: false, powerSquares: false, kings: false, events: false, bounty: false, dragon: false, heroes: false, launchOn: 'six', difficulty: 'normal' };
function game(seats: Seat[] = [0, 1, 2, 3], rules: Partial<Rules> = {}): GameState {
  return createGame(seats, { ...DEFAULT_RULES, ...QUIET, ...rules });
}

function at(g: GameState, seat: Seat, positions: number[]): GameState {
  g.pieces[seat] = [...positions, HANGAR, HANGAR, HANGAR, HANGAR].slice(0, 4);
  return g;
}

/** Relative position for `seat` of the square that `ofSeat` sees at `pos`. */
function sameSquare(ofSeat: Seat, pos: number, seat: Seat): number {
  const idx = trackIndex(ofSeat, pos);
  for (let p = 1; p <= TRACK_LAST; p++) if (trackIndex(seat, p) === idx) return p;
  throw new Error(`seat ${seat} never visits that square`);
}

const randInt = (n: number) => Math.floor(Math.random() * n);

/** Plays whatever the game is waiting for, as a bot would, with a weighted dice. */
function botStep(g: GameState, level: BotLevel) {
  const a = botAction(g, level)!;
  switch (a.type) {
    case 'roll':
      return applyRoll(g, rollWeighted(rollWeights(g), randInt), randInt);
    case 'move':
      return applyMove(g, a.piece, randInt);
    case 'bomb':
      return applyBomb(g, a.square, randInt);
    case 'box':
      return applyBox(g, a.square);
    case 'place':
      return applyPlace(g, a.square, randInt);
    case 'power':
      return applyPower(g, a.choice, randInt, a.over);
    case 'vest':
      return applyVest(g, a.piece, randInt);
    case 'hero':
      return applyHero(g, a.kinds);
    case 'trick':
      return applyTrick(g, a.piece, a.other);
  }
}

const inside = (p: { x: number; y: number }, sq: (typeof TRACK)[number]) =>
  sq.shape.kind === 'rect' && p.x >= sq.shape.x0 && p.x <= sq.shape.x1 && p.y >= sq.shape.y0 && p.y <= sq.shape.y1;

describe('board geometry', () => {
  test('track squares are unique and consecutive squares touch', () => {
    const keys = new Set(TRACK_CELLS.map((p) => `${p.x},${p.y}`));
    assert.equal(keys.size, 52);
    for (let i = 0; i < 52; i++) {
      const a = TRACK_CELLS[i];
      const b = TRACK_CELLS[(i + 1) % 52];
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) <= 1.3, `gap after ${i}`);
    }
  });

  test('takeoff sits next to the first square, and the arrow square next to H1', () => {
    for (const s of SEATS) {
      const t = TAKEOFF_CELLS[s];
      const first = TRACK_CELLS[trackIndex(s, 1)];
      assert.ok(Math.hypot(t.x - first.x, t.y - first.y) < 1.8, `seat ${s} takeoff`);
      const tip = TRACK_CELLS[trackIndex(s, TRACK_LAST)];
      const h1 = HOME[s][0].spot;
      assert.ok(Math.hypot(tip.x - h1.x, tip.y - h1.y) < 1.4, `seat ${s} home entry`);
    }
  });

  test('every seat owns positions 1, 5, 9, ..., 49', () => {
    for (const s of SEATS) {
      for (let pos = 1; pos <= TRACK_LAST; pos++) {
        assert.equal(trackColor(trackIndex(s, pos)) === s, isOwnColor(pos), `seat ${s} pos ${pos}`);
      }
    }
  });

  test('each flight line crosses H3 of the opposite seat', () => {
    for (const s of SEATS) {
      const a = TRACK_CELLS[trackIndex(s, FLIGHT_FROM)];
      const b = TRACK_CELLS[trackIndex(s, FLIGHT_TO)];
      assert.ok(Math.abs(a.x - b.x) < 1e-9 || Math.abs(a.y - b.y) < 1e-9, 'flight line is straight');
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      assert.ok(inside(mid, HOME[flightCrossedSeat(s)][FLIGHT_CROSSES - HOME_FIRST]), `seat ${s}`);
    }
  });
});

describe('launching', () => {
  test('default rules only launch on a six', () => {
    const g = game();
    assert.equal(planMove(g, 0, 0, 5), null);
    assert.deepEqual(planMove(g, 0, 0, 6)?.path, [{ pos: TAKEOFF, kind: 'launch' }]);
  });

  test('launch variants', () => {
    assert.ok(planMove(game([0, 1], { launchOn: 'fiveSix' }), 0, 0, 5));
    assert.ok(planMove(game([0, 1], { launchOn: 'even' }), 0, 0, 2));
    assert.equal(planMove(game([0, 1], { launchOn: 'even' }), 0, 0, 3), null);
  });

  test('no legal move passes the turn at once, with nothing held', () => {
    const { state, event } = applyRoll(game(), 3);
    assert.equal(event.outcome, 'pass');
    assert.equal(state.turn, 1);
    assert.equal(eventDuration(event), ROLL_MS, 'bots and timers go on as soon as the dice lands');
  });
});

describe('movement', () => {
  test('landing on own colour jumps four', () => {
    const plan = planMove(at(game(), 0, [TAKEOFF]), 0, 0, 6)!;
    assert.equal(plan.to, 10);
    assert.equal(plan.jumped, true);
    assert.deepEqual(plan.path.at(-1), { pos: 10, kind: 'jump' });
  });

  test('a 1 from takeoff goes to the triangle next to it; a 2 lands on your colour and jumps', () => {
    assert.equal(planMove(at(game(), 0, [TAKEOFF]), 0, 0, 1)!.to, 1);
    assert.equal(trackIndex(0, 1), 2, 'the half of the takeoff corner square');
    assert.equal(planMove(at(game(), 0, [TAKEOFF]), 0, 0, 2)!.to, 6);
  });

  test('landing on the flight square flies, then jumps', () => {
    const plan = planMove(at(game(), 0, [15]), 0, 0, 3)!;
    assert.equal(plan.flew, true);
    assert.equal(plan.jumped, true);
    assert.equal(plan.to, FLIGHT_TO + 4);
  });

  test('a jump onto the flight square flies but does not jump again', () => {
    const plan = planMove(at(game(), 0, [10]), 0, 0, 4)!;
    assert.deepEqual(
      plan.path.slice(-2).map((p) => p.kind),
      ['jump', 'fly'],
    );
    assert.equal(plan.to, FLIGHT_TO);
  });

  test('jumps and flights can be switched off', () => {
    const g = at(game([0, 1], { jumps: false, flights: false }), 0, [15]);
    assert.equal(planMove(g, 0, 0, 3)!.to, FLIGHT_FROM);
  });

  test('the arrow square does not jump', () => {
    const plan = planMove(at(game(), 0, [46]), 0, 0, 4)!;
    assert.equal(plan.to, TRACK_LAST);
    assert.equal(plan.jumped, false);
  });

  test('overshooting the goal bounces back', () => {
    const plan = planMove(at(game(), 0, [GOAL - 3]), 0, 0, 5)!;
    assert.equal(plan.to, GOAL - 2);
    assert.deepEqual(
      plan.path.map((p) => p.kind),
      ['step', 'step', 'step', 'bounce', 'bounce'],
    );
  });

  test('exact finish rule forbids overshooting', () => {
    assert.equal(planMove(at(game([0, 1], { finish: 'exact' }), 0, [GOAL - 3]), 0, 0, 5), null);
    assert.equal(planMove(at(game([0, 1], { finish: 'exact' }), 0, [GOAL - 3]), 0, 0, 3)!.to, GOAL);
  });
});

describe('captures', () => {
  test('landing on an opponent sends it home', () => {
    const g = at(game(), 0, [5]);
    at(g, 1, [sameSquare(0, 7, 1)]);
    g.phase = 'move';
    g.dice = 2;
    g.movable = [0];
    const { state, event } = applyMove(g, 0);
    assert.equal(event.captures.length, 1);
    assert.equal(state.pieces[1][0], HANGAR);
  });

  test('a knock-out on your colour stays there instead of jumping', () => {
    const g = at(game(), 0, [TAKEOFF]);
    at(g, 1, [sameSquare(0, 6, 1), sameSquare(0, 10, 1)]);
    const plan = planMove(g, 0, 0, 6)!;
    assert.equal(plan.to, 6);
    assert.equal(plan.jumped, false);
    assert.deepEqual(
      plan.captures.map((c) => [c.from, c.atStep]),
      [[sameSquare(0, 6, 1), 5]],
    );
  });

  test('a jump still knocks out the piece where it lands', () => {
    const g = at(game(), 0, [TAKEOFF]);
    at(g, 1, [sameSquare(0, 10, 1)]);
    const plan = planMove(g, 0, 0, 6)!;
    assert.equal(plan.to, 10);
    assert.deepEqual(
      plan.captures.map((c) => c.atStep),
      [6],
    );
  });

  test('a knock-out on the flight square stays there instead of flying', () => {
    const g = at(game(), 0, [15]);
    at(g, 1, [sameSquare(0, FLIGHT_FROM, 1)]);
    const plan = planMove(g, 0, 0, 3)!;
    assert.equal(plan.to, FLIGHT_FROM);
    assert.equal(plan.flew, false);
    assert.equal(plan.captures.length, 1);
  });

  test('a knock-out where a flight lands stops the jump after it', () => {
    const g = at(game(), 0, [15]);
    at(g, 1, [sameSquare(0, FLIGHT_TO, 1)]);
    const plan = planMove(g, 0, 0, 3)!;
    assert.equal(plan.flew, true);
    assert.equal(plan.jumped, false);
    assert.equal(plan.to, FLIGHT_TO);
    assert.equal(plan.captures.length, 1);
  });

  test('a flight knocks out the plane on the crossed home square', () => {
    const g = at(game(), 0, [15]);
    at(g, 2, [FLIGHT_CROSSES]);
    const plan = planMove(g, 0, 0, 3)!;
    assert.deepEqual(
      plan.captures.map((c) => [c.seat, c.byFlight]),
      [[2, true]],
    );
    g.rules.flightCapture = false;
    assert.equal(planMove(g, 0, 0, 3)!.captures.length, 0);
  });

  test('a bomb on the crossed home square blows the plane out of the air, as a plane there would be knocked out', () => {
    const g = at(game(), 0, [15]);
    g.bombs = [{ square: homeCell(2, FLIGHT_CROSSES), owner: 1 }];
    Object.assign(g, { phase: 'move', dice: 3, movable: [0] });
    const r = applyMove(g, 0);
    assert.deepEqual([r.event.flew, r.event.to, r.event.bombed?.byFlight, r.event.bombed?.square], [true, HANGAR, true, homeCell(2, FLIGHT_CROSSES)]);
    assert.deepEqual([r.state.pieces[0][0], r.state.bombs, r.state.stats[1].points], [HANGAR, [], r.event.bombed!.points]);
    assert.ok(r.event.bombed!.points > 0, 'the bomb pays its owner');
    assert.equal(blastAt(r.event), STEP_MS.step * 3 + STEP_MS.fly / 2, 'halfway through the flight');
    // A vest saves it: it lands and carries on as usual, and the vest is used up.
    const usual = planMove({ ...g, bombs: [] }, 0, 0, 3)!.to;
    const vest = structuredClone(g);
    vest.vested[0][0] = 1;
    const v = applyMove(vest, 0);
    assert.deepEqual([v.event.to, v.event.bombed?.saved, v.state.vested[0][0], v.state.bombs], [usual, true, 0, []]);
    // A bomb elsewhere in the column is out of the flight's way; without flight captures so is this one.
    const aside = structuredClone(g);
    aside.bombs = [{ square: homeCell(2, FLIGHT_CROSSES + 1), owner: 1 }];
    assert.deepEqual([planMove(aside, 0, 0, 3)?.to, planMove(aside, 0, 0, 3)?.bombed], [usual, undefined]);
    g.rules.flightCapture = false;
    assert.equal(planMove(g, 0, 0, 3)?.to, usual);
  });

  test('own planes stack instead of capturing', () => {
    const g = at(game(), 0, [5, 7]);
    assert.equal(planMove(g, 0, 0, 2)!.captures.length, 0);
  });
});

describe('turns', () => {
  test('a six gives another roll', () => {
    let g = at(game(), 0, [TAKEOFF]);
    g = applyRoll(g, 6).state;
    const { state, event } = applyMove(g, 0);
    assert.equal(event.extraRoll, true);
    assert.equal(state.turn, 0);
    assert.equal(state.phase, 'roll');
  });

  test('three sixes send the planes moved on them back', () => {
    let g = game([0, 1, 2, 3], { threeSixes: 'penalty', bombs: false });
    g = applyMove(applyRoll(g, 6).state, 0).state;
    g = applyMove(applyRoll(g, 6).state, 0).state;
    assert.equal(g.pieces[0][0], 10);
    const { state, event } = applyRoll(g, 6);
    assert.equal(event.outcome, 'penalty');
    assert.deepEqual(event.penalized, [{ piece: 0, from: 10 }]);
    assert.equal(state.pieces[0][0], HANGAR);
    assert.equal(state.turn, 1);
  });

  test('three sixes can just end the turn', () => {
    let g = game([0, 1], { threeSixes: 'forfeit' });
    g = applyMove(applyRoll(g, 6).state, 0).state;
    g = applyMove(applyRoll(g, 6).state, 0).state;
    const { state, event } = applyRoll(g, 6);
    assert.equal(event.outcome, 'forfeit');
    assert.equal(state.pieces[0][0], 10);
    assert.equal(state.turn, 1);
  });

  test('a six with no legal move rolls again', () => {
    const g = at(game([0, 1], { finish: 'exact' }), 0, [GOAL, GOAL, GOAL, GOAL - 3]);
    const { state, event } = applyRoll(g, 6);
    assert.equal(event.outcome, 'again');
    assert.equal(state.turn, 0);
    assert.equal(state.phase, 'roll');
  });

  test('bringing the last plane home wins', () => {
    let g = at(game([0, 2]), 0, [GOAL, GOAL, GOAL, GOAL - 3]);
    g = applyRoll(g, 3).state;
    const { state, event } = applyMove(g, 3);
    assert.equal(event.gameOver, true);
    assert.equal(state.phase, 'over');
    assert.deepEqual(state.ranking, [0, 2]);
  });

  test('play on for a full ranking', () => {
    let g = at(game([0, 1, 2], { playUntil: 'all' }), 0, [GOAL, GOAL, GOAL, GOAL - 3]);
    g = applyRoll(g, 3).state;
    const { state, event } = applyMove(g, 3);
    assert.equal(event.gameOver, false);
    assert.equal(state.turn, 1);
    assert.deepEqual(state.ranking, [0]);
  });
});

describe('bots', () => {
  function play(seats: Seat[], rules: Partial<Rules>, levels: BotLevel[], seed: number) {
    let x = seed;
    const rand = () => {
      x = (x * 1664525 + 1013904223) % 4294967296;
      return x / 4294967296;
    };
    let g = game(seats, rules);
    let actions = 0;
    while (g.phase !== 'over') {
      assert.ok(++actions < 20000, 'game did not finish');
      if (g.phase === 'roll') {
        g = applyRoll(g, 1 + Math.floor(rand() * 6)).state;
      } else if (g.phase === 'bomb') {
        g = applyBomb(g, chooseBomb(g, levels[g.turn], rand)).state;
      } else {
        g = applyMove(g, chooseMove(g, levels[g.turn], rand)).state;
      }
      const seen = new Map<number, Seat>();
      for (const s of g.active) {
        for (const p of g.pieces[s]) {
          assert.ok(p >= HANGAR && p <= GOAL);
          if (!isOnTrack(p)) continue;
          const idx = trackIndex(s, p);
          const owner = seen.get(idx);
          assert.ok(owner === undefined || owner === s, 'two colours share a square');
          seen.set(idx, s);
        }
      }
    }
    return g;
  }

  test('bot games always finish with legal positions', () => {
    for (let i = 0; i < 60; i++) {
      const g = play([0, 1, 2, 3], {}, ['easy', 'normal', 'hard', 'normal'], i + 1);
      assert.equal(g.ranking.length, 4);
    }
    for (let i = 0; i < 20; i++) {
      play([0, 2], { finish: 'exact', launchOn: 'even', playUntil: 'all', bonusRollOnCapture: true }, ['hard', 'easy', 'hard', 'easy'], 1000 + i);
    }
  });

  test('hard bots beat easy bots more often than not', () => {
    let hardWins = 0;
    for (let i = 0; i < 80; i++) {
      const g = play([0, 2], {}, ['hard', 'easy', 'easy', 'easy'], 500 + i);
      if (g.ranking[0] === 0) hardWins++;
    }
    assert.ok(hardWins > 44, `hard won ${hardWins}/80`);
  });
});

describe('points', () => {
  test('knock-outs are worth more the further the victim had come', () => {
    assert.equal(captureValue(1), POINTS.captureEarly);
    assert.equal(captureValue(EARLY_UNTIL), POINTS.captureEarly);
    assert.equal(captureValue(EARLY_UNTIL + 1), POINTS.captureMid);
    assert.equal(captureValue(LATE_FROM - 1), POINTS.captureMid);
    assert.equal(captureValue(LATE_FROM), POINTS.captureLate);
    assert.equal(captureValue(TRACK_LAST), POINTS.captureLate);
    assert.equal(captureValue(FLIGHT_CROSSES), POINTS.captureHomeColumn);
  });

  test('a move scores its knock-outs and tallies both sides', () => {
    const g = at(game(), 0, [5]);
    at(g, 1, [sameSquare(0, 7, 1)]);
    const victimPos = g.pieces[1][0];
    Object.assign(g, { phase: 'move', dice: 2, movable: [0] });
    const { state, event } = applyMove(g, 0);
    assert.equal(event.points, captureValue(victimPos));
    assert.deepEqual(state.stats[0], { ...newStats(), points: captureValue(victimPos), captures: 1, bestHit: captureValue(victimPos), bestStreak: 1 });
    assert.equal(state.stats[1].lost, 1);
  });

  test('a flight knocking out a piece in its home column is worth 70', () => {
    const g = at(game(), 0, [15]);
    at(g, 2, [FLIGHT_CROSSES]);
    assert.equal(planMove(g, 0, 0, 3)!.points, POINTS.captureHomeColumn);
  });

  test('the first to bring all four home gets the bonus; the next one does not', () => {
    const g = at(game([0, 1, 2], { playUntil: 'all' }), 0, [GOAL, GOAL, GOAL, GOAL - 2]);
    at(g, 1, [GOAL, GOAL, GOAL, GOAL - 2]);
    Object.assign(g, { phase: 'move', dice: 2, movable: [3] });
    const first = applyMove(g, 3);
    assert.equal(first.event.bonus, POINTS.firstHome);
    assert.equal(first.state.stats[0].points, POINTS.home + POINTS.firstHome);
    const s2 = first.state;
    Object.assign(s2, { turn: 1, phase: 'move', dice: 2, movable: [3] });
    const second = applyMove(s2, 3);
    assert.equal(second.event.seatFinished, true);
    assert.equal(second.event.bonus, 0);
    assert.equal(second.state.stats[1].points, POINTS.home);
  });

  test('a piece reaching the centre scores 100', () => {
    const g = at(game(), 0, [GOAL - 3]);
    Object.assign(g, { phase: 'move', dice: 3, movable: [0] });
    const { state, event } = applyMove(g, 0);
    assert.equal(event.points, POINTS.home);
    assert.equal(state.stats[0].home, 1);
  });

  test('by points, a big scorer beats the first player home, bonus and all', () => {
    let g = at(game([0, 2]), 0, [GOAL, GOAL, GOAL, GOAL - 3]);
    g.stats[0].points = 300;
    g.stats[2].points = 300 + POINTS.home + POINTS.firstHome + 50;
    g = applyRoll(g, 3).state;
    const { state } = applyMove(g, 3);
    assert.equal(state.phase, 'over');
    assert.deepEqual(state.ranking, [0, 2]);
    assert.deepEqual(state.standings, [2, 0]);
  });

  test('race mode keeps the finishing order', () => {
    let g = at(game([0, 2], { winBy: 'race' }), 0, [GOAL, GOAL, GOAL, GOAL - 3]);
    g.stats[2].points = 999;
    g = applyRoll(g, 3).state;
    assert.deepEqual(applyMove(g, 3).state.standings, [0, 2]);
  });

  test('bot games add up: points = 100 per piece home + knock-out values', () => {
    let x = 7;
    const rand = () => ((x = (x * 1664525 + 1013904223) % 4294967296), x / 4294967296);
    let g = game([0, 1, 2, 3], { playUntil: 'all' });
    const earned = [0, 0, 0, 0];
    while (g.phase !== 'over') {
      if (g.phase === 'roll') g = applyRoll(g, 1 + Math.floor(rand() * 6)).state;
      else if (g.phase === 'bomb') g = applyBomb(g, chooseBomb(g, 'hard', rand)).state;
      else {
        const r = applyMove(g, chooseMove(g, 'hard', rand));
        earned[r.event.seat] += r.event.captures.reduce((s, c) => s + c.points, 0);
        if (r.event.bombed && r.event.bombed.owner !== null) earned[r.event.bombed.owner] += r.event.bombed.points;
        g = r.state;
      }
    }
    for (const s of SEATS) {
      const bonus = s === g.ranking[0] ? POINTS.firstHome : 0;
      assert.equal(g.stats[s].points, g.stats[s].home * POINTS.home + earned[s] + bonus);
    }
    assert.equal(g.standings.length, 4);
    assert.ok(g.standings.every((s, i) => i === 0 || g.stats[g.standings[i - 1]].points >= g.stats[s].points));
  });
});

describe('three sixes and bombs', () => {
  function twoSixes(rules: Partial<Rules> = {}) {
    let g = at(game([0, 1], rules), 0, [10, GOAL, HOME_FIRST + 1]);
    g = applyMove(applyRoll(g, 6).state, 0).state;
    g = applyMove(applyRoll(g, 6).state, 0).state;
    return g;
  }

  test('by default a third six sends every piece not yet home back, then the player places a bomb', () => {
    const { state, event } = applyRoll(twoSixes(), 6);
    assert.equal(event.outcome, 'penalty');
    assert.equal(event.bomb, true);
    assert.deepEqual(state.pieces[0], [HANGAR, GOAL, HANGAR, HANGAR]);
    assert.equal(state.phase, 'bomb');
    assert.equal(state.turn, 0);
  });

  test('a bomb goes on an empty track square and the turn moves on', () => {
    const g = applyRoll(twoSixes(), 6).state;
    at(g, 1, [7]);
    const taken = trackIndex(1, 7);
    assert.ok(!freeSquares(g).includes(taken), 'not under a piece');
    assert.throws(() => applyBomb(g, taken), /empty track square/);
    assert.throws(() => applyBomb(g, 52), /empty track square/);
    const { state, event } = applyBomb(g, trackIndex(1, 9));
    assert.deepEqual(event, { type: 'bomb', seat: 0, square: trackIndex(1, 9) });
    assert.deepEqual(state.bombs, [{ square: trackIndex(1, 9), owner: 0 }]);
    assert.equal(state.turn, 1);
    assert.equal(state.phase, 'roll');
    assert.throws(() => applyBomb(state, trackIndex(1, 20)), /Not time/);
  });

  test('landing on a bomb sends the piece home and scores for the bomber', () => {
    const g = at(game([0, 1]), 1, [30, 10]);
    g.bombs = [{ square: trackIndex(1, 32), owner: 0 }];
    g.turn = 1;
    const passing = planMove(g, 1, 0, 3)!;
    assert.equal(passing.bombed, undefined, 'passing over is fine');
    Object.assign(g, { phase: 'move', dice: 2, movable: [0, 1] });
    const { state, event } = applyMove(g, 0);
    assert.equal(event.to, HANGAR);
    assert.deepEqual(event.bombed, { owner: 0, square: trackIndex(1, 32), pos: 32, atStep: 1, points: captureValue(32), saved: false, revenge: false, king: false });
    assert.equal(state.pieces[1][0], HANGAR);
    assert.deepEqual(state.bombs, []);
    assert.equal(state.stats[0].points, captureValue(32));
    assert.equal(state.stats[0].captures, 1);
    assert.equal(state.stats[1].lost, 1);
  });

  test('a colour jump onto a bomb blows up too', () => {
    const g = at(game([0, 1]), 0, [8]);
    g.bombs = [{ square: trackIndex(0, 14), owner: 1 }];
    const plan = planMove(g, 0, 0, 2)!;
    assert.deepEqual(plan.path.map((p) => p.kind), ['step', 'step', 'jump']);
    assert.equal(plan.bombed?.pos, 14);
    assert.equal(plan.to, HANGAR);
  });

  test('the dice is fair on normal and leans towards trouble on hard', () => {
    const g = twoSixes();
    assert.deepEqual(rollWeights(g), [1, 1, 1, 1, 1, 1]);
    g.rules.difficulty = 'hard';
    assert.deepEqual(rollWeights(g), [1, 1, 1, 1, 1, MEANNESS.hard]);
    g.rules.difficulty = 'easy';
    assert.deepEqual(rollWeights(g), [1, 1, 1, 1, 1, MEANNESS.easy]);

    const b = at(game([0, 1], { difficulty: 'hard' }), 0, [10]);
    b.bombs = [{ square: trackIndex(0, 13), owner: 1 }];
    assert.deepEqual(rollWeights(b), [1, 1, MEANNESS.hard, 1, 1, 1]);
  });

  test('weighted rolls follow the weights', () => {
    const counts = [0, 0, 0, 0, 0, 0];
    const w = [1, 1, 1, 1, 1, 3];
    const total = 800;
    for (let r = 0; r < total; r++) counts[rollWeighted(w, () => r) - 1]++;
    assert.deepEqual(counts, [100, 100, 100, 100, 100, 300]);
  });

  test('bots drop bombs in front of opponents', () => {
    const g = applyRoll(twoSixes(), 6).state;
    at(g, 1, [20]);
    const sq = chooseBomb(g, 'hard', () => 0);
    assert.ok(freeSquares(g).includes(sq));
    const ahead = [1, 2, 3, 4, 5, 6].map((d) => trackIndex(1, 20 + d));
    assert.ok(ahead.includes(sq), `bomb at ${sq} should be in front of the piece`);
  });

  test('bot games with every rule on, bombs on hard, still finish', () => {
    const seen = new Set<string>();
    for (let n = 0; n < 8; n++) {
      let g = createGame([0, 1, 2, 3], { ...DEFAULT_RULES, difficulty: 'hard' });
      for (let i = 0; i < 20000 && g.phase !== 'over'; i++) {
        seen.add(g.phase);
        g = botStep(g, 'normal').state;
      }
      assert.equal(g.phase, 'over');
    }
    for (const phase of ['box', 'roll', 'move', 'power', 'place', 'hero']) assert.ok(seen.has(phase), `reached the ${phase} phase`);
  });
});

describe('magic boxes', () => {
  const pick = (outcome: BoxOutcome) => () => BOX_OUTCOMES.indexOf(outcome);

  test('everyone hides a box in turn order before the first roll', () => {
    let g = createGame([0, 1, 3], { ...DEFAULT_RULES, powerSquares: false, heroes: false }, 1);
    assert.equal(g.phase, 'box');
    assert.equal(g.turn, 1);
    assert.throws(() => applyRoll(g, 6), /Not time to roll/);
    g = applyBox(g, 10).state;
    assert.equal(g.turn, 3);
    assert.throws(() => applyBox(g, 10), /empty track square/, 'one box per square');
    g = applyBox(g, 11).state;
    assert.equal(g.turn, 0);
    assert.equal(g.phase, 'box');
    g = applyBox(g, 12).state;
    assert.equal(g.phase, 'roll');
    assert.equal(g.turn, 1, 'the first player starts');
    assert.deepEqual(
      g.boxes.map((b) => b.owner),
      [1, 3, 0],
    );
    assert.throws(() => applyBox(g, 20), /Not time/);
  });

  function onBox(outcome: BoxOutcome) {
    const g = at(game([0, 1]), 0, [30, 5]);
    g.boxes = [{ square: trackIndex(0, 32), owner: 1 }];
    Object.assign(g, { phase: 'move', dice: 2, movable: [0, 1] });
    return applyMove(g, 0, pick(outcome));
  }

  test('a bomb inside sends the piece home and scores for the box owner', () => {
    const { state, event } = onBox('bomb');
    assert.equal(event.box?.outcome, 'bomb');
    assert.equal(event.to, HANGAR);
    assert.equal(state.pieces[0][0], HANGAR);
    assert.deepEqual(state.boxes, []);
    assert.equal(state.stats[1].points, captureValue(32));
    assert.equal(state.stats[0].lost, 1);
  });

  test('a vest goes on one piece of your choice, in the hangar or out, and stops its next bomb', () => {
    const { state } = onBox('vest');
    assert.equal(state.pieces[0][0], 32);
    assert.equal(state.phase, 'vest', 'the mover picks who wears it');
    assert.equal(state.turn, 0);
    assert.deepEqual(vestOptions(state), [0, 1, 2, 3]);
    assert.throws(() => applyMove(state, 0), /Not time/);
    const worn = applyVest(state, 1);
    assert.deepEqual(worn.event, { type: 'vest', seat: 0, piece: 1 });
    assert.deepEqual(worn.state.vested[0], [0, 1, 0, 0]);
    assert.equal(worn.state.turn, 1, 'then the turn passes as usual');
    const g = worn.state;
    g.bombs = [{ square: trackIndex(0, 35), owner: 1 }, { square: trackIndex(0, 8), owner: 1 }];
    Object.assign(g, { turn: 0, phase: 'move', dice: 3, movable: [0, 1] });
    assert.equal(planMove(g, 0, 0, 3)!.bombed?.saved, false, "the other piece isn't covered");
    const r = applyMove(g, 1);
    assert.equal(r.event.bombed?.saved, true);
    assert.equal(r.state.pieces[0][1], 8, 'the piece stays on the board');
    assert.deepEqual(r.state.vested[0], [0, 0, 0, 0], 'used up');
    assert.equal(r.state.stats[1].points, 0, 'no points for a bomb the vest stopped');
  });

  test('a vest stays on its piece through a knock-out', () => {
    const g = at(game([0, 1]), 0, [30]);
    g.vested[0][0] = 1;
    at(g, 1, [sameSquare(0, 28, 1)]);
    Object.assign(g, { turn: 1, phase: 'move', dice: 2, movable: [0] });
    const r = applyMove(g, 0);
    assert.equal(r.state.pieces[0][0], HANGAR);
    assert.equal(r.state.vested[0][0], 1);
  });

  test('a points box gives 20 or takes 10, and the piece stays put', () => {
    const plus = onBox('plus');
    assert.equal(plus.state.pieces[0][0], 32);
    assert.equal(plus.event.points, POINTS.boxBonus);
    assert.equal(plus.state.stats[0].points, POINTS.boxBonus);
    assert.deepEqual(plus.state.boxes, [], 'opened boxes are gone');
    const minus = onBox('minus');
    assert.equal(minus.event.points, -POINTS.boxPenalty);
    assert.equal(minus.state.stats[0].points, -POINTS.boxPenalty);
  });

  test('ice freezes the piece on the box, with no jump, for its next three turns', () => {
    const g = at(game([0, 1]), 0, [30, 5]);
    assert.ok(isOwnColor(34));
    g.boxes = [{ square: trackIndex(0, 34), owner: 1 }];
    Object.assign(g, { phase: 'move', dice: 4, movable: [0, 1] });
    const r = applyMove(g, 0, pick('freeze'));
    assert.equal(r.event.box?.outcome, 'freeze');
    assert.equal(r.event.jumped, false, 'stuck on the box, no colour jump');
    assert.equal(r.state.pieces[0][0], 34);
    assert.equal(ICE_TURNS, 3);
    let s = r.state;
    for (let turn = 1; turn <= ICE_TURNS; turn++) {
      s = applyRoll(s, 3).state;
      assert.equal(s.turn, 0, 'seat 1 had nothing to move');
      const frozenTurn = applyRoll(s, 2);
      assert.deepEqual(frozenTurn.event.movable, [1], `the frozen piece sits out its turn ${turn}`);
      assert.equal(planMove(frozenTurn.state, 0, 0, 2), null);
      s = applyMove(frozenTurn.state, 1).state;
    }
    s = applyRoll(s, 3).state;
    assert.deepEqual(applyRoll(s, 2).event.movable, [0, 1], 'free again after those three');
  });

  test('ice lasts through a bonus roll on a 6 as well', () => {
    const g = at(game([0, 1]), 0, [26, 5]);
    g.boxes = [{ square: trackIndex(0, 32), owner: 1 }];
    Object.assign(g, { phase: 'move', dice: 6, movable: [0, 1] });
    const r = applyMove(g, 0, pick('freeze'));
    assert.equal(r.state.turn, 0, 'a 6 rolls again');
    assert.deepEqual(applyRoll(r.state, 1).event.movable, [1]);
  });

  test('a frozen piece can still be knocked out, which frees it', () => {
    const { state } = onBox('freeze');
    assert.equal(state.frozen[0][0], ICE_TURNS);
    at(state, 1, [sameSquare(0, 29, 1)]);
    Object.assign(state, { phase: 'move', dice: 3, movable: [0] });
    const r = applyMove(state, 0);
    assert.deepEqual(
      r.event.captures.map((c) => [c.seat, c.piece]),
      [[0, 0]],
    );
    assert.equal(r.state.pieces[0][0], HANGAR);
    assert.equal(r.state.frozen[0][0], 0);
  });

  test('a box opens for its owner too, with no points for blowing yourself up; passing over is safe', () => {
    const g = at(game([0, 1]), 0, [30, 5]);
    g.boxes = [
      { square: trackIndex(0, 32), owner: 0 },
      { square: trackIndex(0, 31), owner: 1 },
    ];
    Object.assign(g, { phase: 'move', dice: 2, movable: [0, 1] });
    const { state, event } = applyMove(g, 0, pick('bomb'));
    assert.equal(event.box?.owner, 0, 'its own box, not the one it passed');
    assert.equal(event.box?.points, 0);
    assert.equal(state.pieces[0][0], HANGAR);
    assert.deepEqual(state.boxes, [{ square: trackIndex(0, 31), owner: 1 }]);
    assert.equal(state.stats[0].points, 0);
    assert.equal(state.stats[0].captures, 0);
    assert.equal(state.stats[0].lost, 1);
  });

  test('a preview leaves the box closed', () => {
    const g = at(game([0, 1]), 0, [30]);
    g.boxes = [{ square: trackIndex(0, 32), owner: 1 }];
    const plan = planMove(g, 0, 0, 2)!;
    assert.ok(plan.box, 'the box is on the way');
    assert.equal(plan.box.outcome, undefined);
    assert.equal(plan.to, 32);
  });

  test('an opened box holds the move for its reveal and always gets a GIF', () => {
    const plus = onBox('plus').event;
    assert.equal(eventDuration(plus), boxOpenAt(plus) + BOX_REVEAL_MS);
    const bomb = onBox('bomb').event;
    assert.equal(blastAt(bomb), boxOpenAt(bomb) + BOX_REVEAL_MS, 'the bomb goes off after the reveal');
    const mood = (outcome: BoxOutcome) => reactionsFor(onBox(outcome).event, (group) => REACTIONS.find((r) => r.group === group)!.id).map((r) => [r.seat, REACTION_BY_ID.get(r.id)!.group]);
    assert.deepEqual(mood('vest'), [[0, 'happy']]);
    assert.deepEqual(mood('plus'), [[0, 'happy']]);
    assert.deepEqual(mood('minus'), [[0, 'sad']]);
    assert.deepEqual(mood('freeze'), [
      [0, 'sad'],
      [1, 'happy'],
    ]);
    assert.deepEqual(mood('bomb'), [
      [0, 'sad'],
      [1, 'happy'],
    ]);
  });

  test('bots hide boxes where opponents will pass', () => {
    const g = createGame([0, 2], { ...DEFAULT_RULES, powerSquares: false, heroes: false }, 0);
    const sq = chooseBox(g, 'hard', () => 0);
    const early = Array.from({ length: 12 }, (_, i) => trackIndex(2, i + 1));
    assert.ok(early.includes(sq), `box at ${sq} should be on the opponent's first stretch`);
  });
});

describe('slow-motion dice', () => {
  test('a dice thrown in slow motion takes longer to land, and the game waits for it', () => {
    const r = applyRoll(at(game([0, 1]), 0, [10]), 3);
    assert.equal(eventDuration(r.event), ROLL_MS);
    assert.equal(eventDuration({ ...r.event, slow: true }), SLOW_ROLL_MS);
  });
});

describe('bot priorities', () => {
  test('knocking a piece out comes before bringing one home', () => {
    for (const level of ['normal', 'hard'] as const) {
      const g = at(game([0, 2]), 0, [GOAL - 3, 9]);
      at(g, 2, [sameSquare(0, 12, 2)]);
      Object.assign(g, { phase: 'move', dice: 3, movable: [0, 1] });
      assert.equal(chooseMove(g, level, () => 0), 1, level);
    }
  });

  test('without a knock-out, bringing a piece home comes first', () => {
    const g = at(game([0, 2]), 0, [GOAL - 3, 9]);
    Object.assign(g, { phase: 'move', dice: 3, movable: [0, 1] });
    assert.equal(chooseMove(g, 'hard', () => 0), 0);
  });

  test('each character plays its own way: Ares knocks out, Apollo goes home, and each picks heroes it likes', () => {
    const g = at(game([0, 2]), 0, [GOAL - 3, 9]);
    at(g, 2, [sameSquare(0, 12, 2)]);
    Object.assign(g, { phase: 'move', dice: 3, movable: [0, 1] });
    assert.equal(chooseMove(g, 'normal', () => 0, 'ares'), 1, 'the hunter knocks out');
    assert.equal(chooseMove(g, 'normal', () => 0, 'apollo'), 0, 'the racer goes home');
    assert.equal(chooseMove(g, 'normal', () => 0), 1, 'a plain bot hunts first, as bots always did');
    // Two of each character's favourite heroes, and one more.
    for (const [persona, liked] of [
      ['ares', ['archer', 'death', 'thief']],
      ['poseidon', ['engineer', 'jester', 'thief']],
    ] as const) {
      const team = chooseTeam(() => 0.3, persona);
      assert.deepEqual(team.map((k) => HERO_ROLE[k]), [...HERO_ROLES], 'one of each category');
      assert.equal(team.filter((k) => (liked as readonly string[]).includes(k)).length, persona === 'ares' ? 2 : 3, persona);
    }
    assert.equal(botAction({ ...g, phase: 'hero' } as GameState, 'normal', () => 0.3, 'poseidon')?.type, 'hero');
  });
});

describe('revenge and playing on', () => {
  /** Seat `hitter` knocks out the piece `victim` has at `pos` (their own numbering), with a 2. */
  function knockOut(g: GameState, hitter: Seat, victim: Seat, pos: number) {
    at(g, hitter, [sameSquare(victim, pos, hitter) - 2]);
    at(g, victim, [pos]);
    Object.assign(g, { turn: hitter, phase: 'move', dice: 2, movable: [0] });
    return applyMove(g, 0);
  }

  test('knocking out whoever last knocked you out counts 1.5 times, once', () => {
    let g = game([0, 2]);
    const first = knockOut(g, 2, 0, 30);
    assert.equal(first.event.captures[0].revenge, false);
    assert.deepEqual(first.state.lastHitBy, [2, null, null, null]);

    g = first.state;
    const back = knockOut(g, 0, 2, 30);
    assert.equal(back.event.captures[0].revenge, true);
    assert.equal(back.event.captures[0].points, Math.round(captureValue(30) * REVENGE));
    assert.deepEqual(back.state.lastHitBy, [null, null, 0, null], 'settled, and now 2 may take revenge');

    const again = knockOut(back.state, 0, 2, 30);
    assert.equal(again.event.captures[0].revenge, false, 'one revenge per knock-out received');
  });

  test('a bomb counts as a knock-out for revenge', () => {
    const g = at(game([0, 1]), 1, [30]);
    g.bombs = [{ square: trackIndex(1, 32), owner: 0 }];
    g.lastHitBy = [1, null, null, null];
    Object.assign(g, { turn: 1, phase: 'move', dice: 2, movable: [0] });
    const { event, state } = applyMove(g, 0);
    assert.equal(event.bombed?.revenge, true);
    assert.equal(event.bombed?.points, Math.round(captureValue(32) * REVENGE));
    assert.deepEqual(state.lastHitBy, [null, 0, null, null]);
  });

  test('by default the game goes on after the first player finishes, until only one is left', () => {
    let g = at(game([0, 1, 2]), 0, [GOAL, GOAL, GOAL, GOAL - 2]);
    Object.assign(g, { phase: 'move', dice: 2, movable: [3] });
    const r = applyMove(g, 3);
    assert.equal(r.event.seatFinished, true);
    assert.equal(r.state.phase, 'roll', 'still playing');
    assert.equal(r.state.turn, 1);
    g = at(r.state, 1, [GOAL, GOAL, GOAL, GOAL - 2]);
    Object.assign(g, { phase: 'move', dice: 2, movable: [3] });
    const second = applyMove(g, 3);
    assert.equal(second.state.phase, 'over', 'third place is decided');
    assert.deepEqual(second.state.ranking, [0, 1, 2]);
  });
});

describe('walls', () => {
  // Seat 0's piece at 1; seat 1 has two pieces on seat 0's square 4.
  function walled() {
    const g = at(game([0, 1]), 0, [1]);
    const wall = sameSquare(0, 4, 1);
    at(g, 1, [wall, wall]);
    return g;
  }

  test('two pieces of one colour on a square make a wall', () => {
    assert.deepEqual(wallSquares(walled()), [trackIndex(0, 4)]);
  });

  test('other colours cannot pass a wall', () => {
    const g = walled();
    assert.equal(planMove(g, 0, 0, 5), null);
    assert.equal(planMove(g, 0, 0, 2)?.to, 3, 'stopping short is fine');
  });

  test('a colour jump cannot leap over a wall either', () => {
    const plan = planMove(walled(), 0, 0, 1)!;
    assert.ok(isOwnColor(2));
    assert.equal(plan.jumped, false);
    assert.equal(plan.to, 2);
  });

  test('landing on a wall knocks out both pieces, and scores both, the second as a double kill', () => {
    const g = walled();
    const plan = planMove(g, 0, 0, 3)!;
    const v = g.pieces[1][0];
    assert.deepEqual(
      plan.captures.map((c) => [c.seat, c.streak, c.points]),
      [
        [1, 1, captureValue(v)],
        [1, 2, Math.round(captureValue(v) * killStreakBonus(2))],
      ],
    );
  });

  test('your own wall does not block you, and walls can be switched off', () => {
    const own = at(game([0, 1]), 0, [1, 4, 4]);
    assert.equal(planMove(own, 0, 0, 5)?.to, 10, 'passes, then jumps from 6');
    const off = walled();
    off.rules.walls = false;
    assert.equal(planMove(off, 0, 0, 5)?.to, 10, 'passes, then jumps from 6');
  });
});

describe('kill streaks', () => {
  function hit(kills: number) {
    const g = at(game([0, 1]), 0, [20]);
    g.kills[0][0] = kills;
    at(g, 1, [sameSquare(0, 22, 1)]);
    Object.assign(g, { phase: 'move', dice: 2, movable: [0] });
    return { g, v: g.pieces[1][0], ...applyMove(g, 0) };
  }

  test("a piece's second knock-out counts 1.5 times, its third and later twice", () => {
    for (const [before, times] of [
      [0, 1],
      [1, 1.5],
      [2, 2],
      [5, 2],
    ]) {
      const { event, v } = hit(before);
      assert.equal(event.captures[0].streak, before + 1);
      assert.equal(event.captures[0].points, Math.round(captureValue(v) * times));
    }
  });

  test('the streak counts on, and ends for a piece that is knocked out', () => {
    const { state, g } = hit(1);
    assert.equal(state.kills[0][0], 2);
    g.kills[1][0] = 3;
    assert.equal(applyMove(g, 0).state.kills[1][0], 0);
  });
});

describe('kings', () => {
  const crowned = () => game([0, 1], { kings: true });
  function knock(hitter: number, victim: number) {
    const g = crowned();
    g.pieces[0] = [HANGAR, HANGAR, HANGAR, HANGAR];
    g.pieces[0][hitter] = 20;
    g.pieces[1][victim] = sameSquare(0, 22, 1);
    return { v: g.pieces[1][victim], plan: planMove(g, 0, hitter, 2)! };
  }

  test('knocking out a king counts 1.5 times; knocking out with one counts as usual', () => {
    for (const [hitter, victim, times] of [
      [1, 1, 1],
      [1, 0, KING],
      [0, 1, 1],
      [0, 0, KING],
    ]) {
      const { v, plan } = knock(hitter, victim);
      assert.equal(plan.captures[0].points, Math.round(captureValue(v) * times), `piece ${hitter} hits piece ${victim}`);
      assert.equal(plan.captures[0].king, victim === 0);
    }
  });

  test('a king sharing a square with its pieces is a move of its own', () => {
    const g = at(crowned(), 0, [20, 20, 20]);
    Object.assign(g, { phase: 'move', dice: 3, movable: [0, 1, 2] });
    assert.deepEqual(distinctMoves(g), [0, 1]);
    g.rules.kings = false;
    assert.deepEqual(distinctMoves(g), [0]);
  });

  test("a bomb's owner gets the king's bonus too", () => {
    const g = at(crowned(), 1, [30]);
    g.bombs = [{ square: trackIndex(1, 32), owner: 0 }];
    const plan = planMove(g, 1, 0, 2)!;
    assert.equal(plan.bombed?.king, true);
    assert.equal(plan.bombed?.points, Math.round(captureValue(32) * KING));
  });

  test('even the biggest knock-out, a revenge triple kill of a king in its home column, stays under the biggest award', () => {
    const g = at(crowned(), 0, [15]);
    at(g, 2, [FLIGHT_CROSSES]);
    g.active = [0, 1, 2];
    g.lastHitBy[0] = 2;
    g.kills[0][0] = 2;
    const c = planMove(g, 0, 0, 3)!.captures[0];
    assert.equal(c.points, Math.round(captureValue(FLIGHT_CROSSES) * REVENGE * KING * killStreakBonus(3)));
    assert.ok(c.points < POINTS.firstHome);
  });
});

describe('power squares and bridges', () => {
  const powered = (rand: (n: number) => number = () => 0) => createGame([0, 1], { ...DEFAULT_RULES, magicBoxes: false, kings: false, events: false, bounty: false, dragon: false, heroes: false }, 0, rand);

  test('there is one, and nothing else can go on it', () => {
    const g = powered();
    assert.equal(g.power.length, 1);
    assert.ok(!freeSquares(g).includes(g.power[0]));
  });

  test('they are nobody\'s colour: no colour jump from them, and never on a flight square', () => {
    const g = at(powered(), 0, [3]);
    assert.ok(isOwnColor(6));
    g.power = [trackIndex(0, 6)];
    const plan = planMove(g, 0, 0, 3)!;
    assert.equal(plan.jumped, false);
    assert.equal(plan.to, 6);
    assert.equal(plan.power, true);
    const flights = SEATS.map((seat) => trackIndex(seat, FLIGHT_FROM));
    for (let n = 0; n < 30; n++) {
      const fresh = createGame([0, 1, 2, 3], { ...DEFAULT_RULES, magicBoxes: false, heroes: false }, 0);
      assert.ok(!fresh.power.some((sq) => flights.includes(sq)));
    }
  });

  test('they move every five rounds', () => {
    let g = powered();
    const first = [...g.power];
    const last = (n: number) => n - 1;
    for (let turn = 1; turn < 10; turn++) g = applyRoll(g, 3, last).state;
    assert.deepEqual(g.power, first, 'not yet after nine turns of two players');
    g = applyRoll(g, 3, last).state;
    assert.notDeepEqual(g.power, first);
    assert.equal(g.power.length, 1);
  });

  function onPower(dice = 2) {
    const g = at(powered(), 0, [3]);
    g.power = [trackIndex(0, 3 + dice), trackIndex(0, 45)];
    Object.assign(g, { phase: 'move', dice, movable: [0] });
    g.powerRest = {};
    return applyMove(g, 0, () => 0);
  }

  test('ending a move on one asks for a power; the turn then carries on', () => {
    const { state, event } = onPower();
    assert.equal(event.power, true);
    assert.equal(state.phase, 'power');
    const box = applyPower(state, 'box').state;
    assert.equal(box.phase, 'place');
    const placed = applyPlace(box, trackIndex(1, 8));
    assert.deepEqual(placed.event, { type: 'box', seat: 0, square: trackIndex(1, 8) });
    assert.deepEqual(placed.state.boxes, [{ square: trackIndex(1, 8), owner: 0 }]);
    assert.equal(placed.state.turn, 1, 'a 2: the turn passes');
    const six = applyPlace(applyPower(onPower(6).state, 'box').state, trackIndex(1, 8)).state;
    assert.equal(six.turn, 0, 'a 6: roll again');
    assert.equal(six.phase, 'roll');
  });

  test('a box from a power square opens like any other, for its owner too', () => {
    const g = applyPlace(applyPower(onPower().state, 'box').state, trackIndex(0, 8)).state;
    Object.assign(g, { turn: 0, phase: 'move', dice: 3, movable: [0] });
    const r = applyMove(g, 0, () => BOX_OUTCOMES.indexOf('plus'));
    assert.equal(r.event.box?.owner, 0);
    assert.equal(r.event.points, POINTS.boxBonus);
  });

  test('a heaven bridge carries whoever lands on it 10 squares ahead, once', () => {
    let g = applyPower(onPower().state, 'heaven').state;
    assert.equal(g.phase, 'place');
    const square = trackIndex(1, 12);
    assert.ok(freeSquares(g).includes(square));
    g = applyPlace(g, square).state;
    assert.deepEqual(g.bridges, [{ square, to: trackIndex(1, 22), kind: 'heaven', owner: 0 }]);
    assert.equal(g.turn, 1);
    at(g, 1, [9]);
    Object.assign(g, { phase: 'move', dice: 3, movable: [0] });
    const r = applyMove(g, 0);
    assert.equal(r.event.bridge?.kind, 'heaven');
    assert.equal(r.event.path.at(-1)?.kind, 'bridge');
    assert.equal(r.state.pieces[1][0], 22);
    assert.deepEqual(r.state.bridges, [], 'used up');
  });

  test('a hell bridge sends back 20, or to the takeoff spot', () => {
    const g = at(powered(), 1, [27, 12]);
    g.bridges = [
      { square: trackIndex(1, 30), to: trackIndex(1, 10), kind: 'hell', owner: 0 },
      { square: trackIndex(1, 14), to: trackIndex(1, 46), kind: 'hell', owner: 0 },
    ];
    assert.equal(planMove(g, 1, 0, 3)!.to, 10);
    assert.equal(planMove(g, 1, 1, 2)!.to, TAKEOFF, 'not back past its start');
  });

  test('a heaven bridge does nothing for a piece about to turn home', () => {
    const g = at(powered(), 0, [44]);
    g.bridges = [{ square: trackIndex(0, 46), to: trackIndex(0, 56 % 52), kind: 'heaven', owner: 1 }];
    g.power = [];
    const plan = planMove(g, 0, 0, 2)!;
    assert.equal(plan.bridge, undefined);
    assert.equal(plan.to, 50, 'it jumps from its colour as usual');
  });
});

describe('safe squares and the ambush', () => {
  // Seat 0 is on the power square (its square 5) and picks a power.
  function power(seats: Seat[] = [0, 1]) {
    const g = at(game(seats, { powerSquares: true }), 0, [3, 20]);
    g.powerRest = {};
    g.power = [trackIndex(0, 5)];
    Object.assign(g, { phase: 'move', dice: 2, movable: [0, 1] });
    return applyMove(g, 0, () => 0).state;
  }

  test("a safe square keeps its owner's piece from being knocked out for two rounds", () => {
    let g = applyPower(power(), 'safe').state;
    assert.equal(g.phase, 'place');
    const square = trackIndex(0, 20);
    assert.ok(placeOptions(g).includes(square), 'it can go under your own piece');
    assert.ok(!placeOptions(g).includes(g.power[0]), 'not on the power square');
    g = applyPlace(g, square).state;
    assert.deepEqual(g.safe, [{ square, owner: 0, until: g.turnNo + 3 }]);
    at(g, 1, [sameSquare(0, 18, 1)]);
    Object.assign(g, { turn: 1, phase: 'move', dice: 2, movable: [0] });
    const r = applyMove(g, 0);
    assert.deepEqual(r.event.captures, [], 'the opponent lands, but hits nothing');
    assert.equal(r.state.pieces[0][1], 20);
    assert.equal(trackIndex(1, r.state.pieces[1][0]), square, 'both stand on it');
    assert.ok(!freeSquares(r.state).includes(square), 'nothing else can go there meanwhile');
  });

  test('a safe square protects only its owner, and lasts two rounds', () => {
    // Placed on seat 0's turn 1; nobody has anything to move after that, so every roll passes.
    let g = at(applyPlace(applyPower(power(), 'safe').state, trackIndex(0, 20)).state, 0, []);
    assert.equal(g.turn, 1);
    for (let turn = 0; turn < 2; turn++) g = applyRoll(g, 3).state;
    assert.equal(g.safe.length, 1, 'still there for the other player\'s second turn');
    g = applyRoll(g, 3).state;
    assert.equal(g.turn, 0);
    assert.deepEqual(g.safe, [], 'gone when its owner comes round the second time');
  });

  test('the ambush adds a second flight over a home column, and every flight over it knocks out the whole column', () => {
    const g = applyPower(power([0, 1, 2, 3]), 'ambush', undefined, 2).state;
    assert.deepEqual(g.ambush, { over: 2, owner: 0, until: 1 + AMBUSH_ROUNDS * 4 }, 'ten rounds of four players from turn 1');
    at(g, 2, [HOME_FIRST, HOME_FIRST + 2, HOME_LAST]);
    // Yellow's flight crosses green's home column. Yellow's ✈ corner square is half red: red flies from that
    // triangle to the red square on the far side, over the same column.
    assert.equal(ambushStart(2), trackIndex(0, FLIGHT_FROM - 1));
    assert.equal(trackColor(ambushStart(2)), 3);
    assert.equal(trackColor(trackIndex(0, FLIGHT_FROM + 11)), 3);
    at(g, 3, [sameSquare(0, FLIGHT_FROM - 1, 3) - 2]);
    Object.assign(g, { turn: 3, phase: 'move', dice: 2, movable: [0] });
    const plan = planMove(g, 3, 0, 2)!;
    assert.equal(plan.flew, true);
    const landing = plan.path.find((step) => step.kind === 'fly')!.pos;
    assert.equal(trackIndex(3, landing), trackIndex(0, FLIGHT_FROM + 11), 'red to red');
    const blue = at(structuredClone(g), 1, [sameSquare(0, FLIGHT_FROM + 1, 1) - 2]);
    Object.assign(blue, { turn: 1 });
    assert.equal(planMove(blue, 1, 0, 2)!.flew, false, 'blue has no flight over it');
    assert.deepEqual(
      plan.captures.filter((c) => c.byFlight).map((c) => [c.seat, c.from]),
      [
        [2, HOME_FIRST],
        [2, HOME_FIRST + 2],
        [2, HOME_LAST],
      ],
    );
    const own = at(structuredClone(g), 0, [FLIGHT_FROM - 2]);
    Object.assign(own, { turn: 0 });
    assert.equal(planMove(own, 0, 0, 2)!.captures.length, 3, "yellow's own flight takes the whole column too");
    const green = at(structuredClone(g), 2, [sameSquare(0, FLIGHT_FROM, 2) - 2]);
    assert.equal(planMove(green, 2, 0, 2)!.flew, false, "green can't use the bridge over its own column");
  });

  test('the ambush needs another player still playing, and ends after ten rounds', () => {
    assert.throws(() => applyPower(power(), 'ambush', undefined, 0), /another player/);
    let g = at(applyPower(power(), 'ambush', undefined, 1).state, 0, []);
    // Set on turn 1 of two players: it lasts until its owner comes round the tenth time, on turn 21.
    while (g.turnNo < AMBUSH_ROUNDS * 2) g = applyRoll(g, 3).state;
    assert.ok(g.ambush);
    g = applyRoll(g, 3).state;
    assert.equal(g.turnNo, 1 + AMBUSH_ROUNDS * 2);
    assert.equal(g.ambush, null);
  });
});

describe('once-a-game powers and the super bomb', () => {
  function power(seats: Seat[] = [0, 1, 2]) {
    const g = at(game(seats, { powerSquares: true }), 0, [3]);
    g.powerRest = {};
    g.power = [trackIndex(0, 5)];
    Object.assign(g, { phase: 'move', dice: 2, movable: [0] });
    return applyMove(g, 0, () => 0).state;
  }

  test('the ambush can be picked once a game; boxes and safe squares any time', () => {
    assert.deepEqual(ONCE_POWERS, ['ambush']);
    const g = applyPower(power(), 'ambush', () => 0, 1).state;
    assert.deepEqual(g.usedPowers, ['ambush']);
    const later = power();
    later.usedPowers = ['ambush'];
    assert.deepEqual(availablePowers(later), ['heaven', 'hell', 'box', 'safe', 'superBomb', 'zombie']);
    assert.throws(() => applyPower(later, 'ambush', () => 0, 1), /already been used/);
    assert.deepEqual(applyPower(later, 'box').state.usedPowers, ['ambush'], 'a box never runs out');
    assert.deepEqual(applyPower(later, 'superBomb').state.usedPowers, ['ambush'], 'nor does the super bomb');
    // A zombie only while there's room for one more.
    later.zombies = Array.from({ length: MAX_ZOMBIES }, (_, i) => ({ at: TRACK_AT[i] }));
    assert.deepEqual(availablePowers(later), ['heaven', 'hell', 'box', 'safe', 'superBomb']);
  });

  test('each bridge rests 15 rounds after it is used, for everyone, then comes back; the dragon does not stop them', () => {
    const p = power();
    const picked = applyPower(p, 'heaven').state;
    assert.deepEqual([picked.usedPowers ?? [], picked.powerRest?.heaven], [[], p.turnNo + POWER_REST_ROUNDS * 3]);
    const next = structuredClone(picked);
    Object.assign(next, { phase: 'power', placing: null, turnNo: picked.turnNo + 3 });
    assert.deepEqual([availablePowers(next).includes('heaven'), availablePowers(next).includes('hell'), powerRestLeft(next, 'heaven')], [false, true, POWER_REST_ROUNDS - 1]);
    assert.throws(() => applyPower(next, 'heaven'), /back in 14 rounds/);
    next.turnNo = picked.powerRest!.heaven!;
    assert.ok(availablePowers(next).includes('heaven'), 'back after 15 rounds');
    next.dragon = { at: TRACK_AT[40], moved: 0, sixes: 0 };
    assert.deepEqual(['heaven', 'hell'].map((c) => availablePowers(next).includes(c as PowerChoice)), [true, true], 'with the dragon out too');
  });

  test('the super bomb and the zombie come from round 15, never while the dragon is out, and rest 15 rounds after each use', () => {
    const land = (patch: Partial<GameState> = {}) => {
      const g = at(game([0, 1, 2], { powerSquares: true }), 0, [3]);
      g.power = [trackIndex(0, 5)];
      Object.assign(g, { phase: 'move', dice: 2, movable: [0] }, patch);
      return applyMove(g, 0, () => 0).state;
    };
    assert.deepEqual([POWER_FROM_ROUNDS, POWER_REST_ROUNDS], [15, 15]);
    // At the start both rest until round 15.
    const early = land();
    assert.deepEqual([availablePowers(early).includes('superBomb'), availablePowers(early).includes('zombie')], [false, false]);
    assert.equal(powerRestLeft(early, 'zombie'), POWER_FROM_ROUNDS);
    assert.throws(() => applyPower(early, 'superBomb'), /back in 15 rounds/);
    // From round 15 both are there.
    const later = land({ turnNo: 1 + POWER_FROM_ROUNDS * 3 });
    assert.deepEqual([availablePowers(later).includes('superBomb'), availablePowers(later).includes('zombie')], [true, true]);
    // A pick rests that one, for everyone, 15 rounds; the other is still there.
    const picked = applyPower(later, 'zombie', () => 0).state;
    assert.equal(picked.powerRest?.zombie, later.turnNo + POWER_REST_ROUNDS * 3);
    const next = structuredClone(picked);
    Object.assign(next, { phase: 'power', turnNo: picked.turnNo + 3 });
    assert.deepEqual([availablePowers(next).includes('zombie'), availablePowers(next).includes('superBomb'), powerRestLeft(next, 'zombie')], [false, true, POWER_REST_ROUNDS - 1]);
    // Not while the dragon is on the board.
    const dragon = land({ turnNo: 1 + POWER_FROM_ROUNDS * 3, dragon: { at: TRACK_AT[40], moved: 0, sixes: 0 } });
    assert.deepEqual([availablePowers(dragon).includes('superBomb'), availablePowers(dragon).includes('zombie')], [false, false]);
    assert.throws(() => applyPower(dragon, 'zombie'), /Not while the dragon/);
    assert.equal(applyPower(dragon, 'box').state.phase, 'place', 'the rest are there as usual');
  });

  test('a super bomb also blows up every piece within three squares, ahead or behind, the owner\'s too', () => {
    let g = applyPower(power(), 'superBomb').state;
    assert.equal(g.phase, 'place');
    const square = trackIndex(1, 20);
    g = applyPlace(g, square).state;
    assert.deepEqual(g.bombs, [{ square, owner: 0, super: true }]);
    // Blue steps on it from two behind, where a green piece also stands. Around it: yellow (the owner) one
    // ahead, blue two ahead, green four ahead.
    at(g, 1, [18, 22]);
    at(g, 2, [sameSquare(1, 18, 2), sameSquare(1, 24, 2)]);
    g.pieces[0] = [sameSquare(1, 21, 0), GOAL, GOAL, GOAL];
    Object.assign(g, { turn: 1, phase: 'move', dice: 2, movable: [0, 1] });
    const r = applyMove(g, 0);
    assert.deepEqual(
      r.event.bombed?.blast?.map((v) => [v.seat, v.piece, v.saved]).sort(),
      [
        [0, 0, false],
        [1, 1, false],
        [2, 0, false],
      ].sort(),
    );
    assert.equal(r.state.pieces[1][0], HANGAR, 'the piece that stepped on it');
    assert.equal(r.state.pieces[1][1], HANGAR, 'two ahead');
    assert.equal(r.state.pieces[2][0], HANGAR, 'two behind');
    assert.equal(r.state.pieces[0][0], HANGAR, "the owner's own piece one ahead");
    assert.equal(r.state.pieces[2][1], sameSquare(1, 24, 2), 'four ahead is out of reach');
    assert.deepEqual(r.state.bombs, []);
    assert.equal(
      r.state.stats[0].points,
      captureValue(20) + captureValue(22) + captureValue(sameSquare(1, 18, 2)),
      'the owner scores the others, not its own',
    );
  });

  test('a vest or a safe square keeps a piece out of the blast; home columns are out of reach', () => {
    const g = power([0, 1]);
    g.phase = 'move';
    g.bombs = [{ square: trackIndex(1, 20), owner: 0, super: true }];
    at(g, 1, [18, 21, 22]);
    g.pieces[0] = [sameSquare(1, 19, 0), GOAL, GOAL, HOME_FIRST];
    g.vested[1][1] = 1;
    g.safe = [{ square: trackIndex(1, 22), owner: 1, until: 99 }];
    Object.assign(g, { turn: 1, dice: 2, movable: [0, 1, 2] });
    const blast = planMove(g, 1, 0, 2)!.bombed!.blast!;
    assert.deepEqual(
      blast.map((v) => [v.seat, v.piece, v.saved]).sort(),
      [
        [0, 0, false],
        [1, 1, true],
      ].sort(),
    );
  });
});

describe('surprise events', () => {
  // Two players with nothing out: every roll of 3 passes, so the turns tick over.
  const passes = (g: GameState, n: number, rand: (k: number) => number = () => 0) => {
    for (let i = 0; i < n; i++) g = applyRoll(g, 3, rand).state;
    return g;
  };

  test('one comes every fifteen rounds and lasts five rounds, but the earthquake, which just happens', () => {
    assert.deepEqual(Object.values(WORLD_EVENTS).map((e) => e.rounds), [5, 5, 1, 5, 5]);
    let g = game([0, 1], { events: true });
    g = passes(g, EVENT_EVERY_ROUNDS * 2 - 1);
    assert.equal(g.event, null);
    // rand 0 picks the first that applies: a storm (no bombs for an earthquake, no boxes for fog).
    g = passes(g, 1);
    assert.deepEqual(g.event, { kind: 'storm', n: 1, until: g.turnNo + 2 * 5 });
    g = passes(g, 2 * 5 - 1);
    assert.equal(g.event?.kind, 'storm', 'still on in its fifth round');
    g = passes(g, 1);
    assert.equal(g.event, null, 'gone after five');
  });

  test('a storm grounds every flight and every colour jump', () => {
    const g = at(game([0, 1]), 0, [15, 3]);
    assert.equal(planMove(g, 0, 0, 3)!.flew, true);
    assert.equal(planMove(g, 0, 1, 3)!.jumped, true);
    g.event = { kind: 'storm', n: 1, until: 99 };
    assert.equal(planMove(g, 0, 0, 3)!.flew, false);
    assert.deepEqual([planMove(g, 0, 1, 3)!.jumped, planMove(g, 0, 1, 3)!.to], [false, 6]);
  });

  test('gold rain makes a piece home worth 1.2 times; a dark night, a knock-out', () => {
    const g = at(game([0, 1]), 0, [GOAL - 2, 20]);
    at(g, 1, [sameSquare(0, 22, 1)]);
    g.event = { kind: 'goldRain', n: 1, until: 99 };
    assert.equal(planMove(g, 0, 0, 2)!.points, Math.round(EVENT_BOOST * POINTS.home));
    g.event = { kind: 'darkNight', n: 1, until: 99 };
    assert.equal(planMove(g, 0, 1, 2)!.points, Math.round(EVENT_BOOST * captureValue(g.pieces[1][0])));
  });

  test('an earthquake moves every bomb, super bomb and magic box, once', () => {
    let g = game([0, 1], { events: true });
    g.bombs = [{ square: 10, owner: 1 }, { square: 30, owner: 0, super: true }];
    g.boxes = [{ square: 20, owner: 0 }];
    g.eventAt = g.turnNo + 1;
    const last = (k: number) => k - 1;
    // With a bomb down, all five can happen; the third is the earthquake.
    g = applyRoll(g, 3, (k) => (k === 5 ? 2 : last(k))).state;
    assert.equal(g.event?.kind, 'earthquake');
    assert.deepEqual([g.bombs.length, g.boxes.length, g.bombs[1].super], [2, 1, true]);
    assert.notEqual(g.bombs[0].square, 10);
    assert.notEqual(g.bombs[1].square, 30);
    assert.notEqual(g.boxes[0].square, 20);
    assert.equal(new Set([...g.bombs, ...g.boxes].map((b) => b.square)).size, 3, 'each on a square of its own');
    // Announced for a round, and nothing moves again.
    const where = (s: GameState) => [...s.bombs, ...s.boxes].map((b) => b.square).join();
    const moved = where(g);
    g = passes(g, 2, last);
    assert.deepEqual([g.event, where(g)], [null, moved]);
  });

  test("an earthquake keeps a bomb in a home column in one, and can drop a track bomb into anyone's but its owner's", () => {
    const where = { home: new Set<number>(), track: 0, trackHome: new Set<number>() };
    for (let i = 0; i < 200; i++) {
      let g = game([0, 1, 2, 3], { events: true });
      g.bombs = [{ square: homeCell(1, FLIGHT_CROSSES), owner: null }, { square: 10, owner: 0 }];
      g.pieces[3] = [GOAL, GOAL, GOAL, GOAL];
      g.eventAt = g.turnNo + 1;
      // The third of five events is the earthquake; where things land is up to chance.
      g = applyRoll(g, 3, (k) => (k === 5 ? 2 : Math.floor(Math.random() * k))).state;
      assert.equal(g.event?.kind, 'earthquake');
      const [dragon, mine] = g.bombs.map((b) => homeCellOf(b.square));
      assert.ok(dragon && dragon.seat !== 3 && g.bombs[0].square !== homeCell(1, FLIGHT_CROSSES), 'still in a home column, of a player still playing, another cell');
      where.home.add(dragon.seat);
      if (mine) {
        assert.ok(mine.seat !== 0 && mine.seat !== 3, "never its owner's, nor a finished player's");
        where.trackHome.add(mine.seat);
      } else where.track++;
    }
    assert.deepEqual([...where.home].sort(), [0, 1, 2], 'any column');
    assert.deepEqual([...where.trackHome].sort(), [1, 2]);
    assert.ok(where.track > 100, 'mostly on the track still');
  });

  test('fog needs something to hide, and hides bombs, boxes and bridges for five rounds, from bots too', () => {
    let g = game([0, 1], { events: true });
    g.eventAt = g.turnNo + 1;
    const last = (k: number) => k - 1;
    // Nothing down: storm, gold rain and dark night only.
    assert.equal(applyRoll(g, 3, last).state.event?.kind, 'darkNight');
    g.bridges = [{ square: 30, to: 40, kind: 'heaven', owner: 1 }];
    g = applyRoll(g, 3, last).state;
    assert.deepEqual(g.event, { kind: 'fog', n: 1, until: g.turnNo + 2 * WORLD_EVENTS.fog.rounds });
    assert.equal(WORLD_EVENTS.fog.rounds, 5);
    g.bombs = [{ square: 12, owner: 1 }];
    g.boxes = [{ square: 14, owner: 1 }];
    const seen = asSeen(g);
    assert.deepEqual([seen.bombs, seen.boxes, seen.bridges], [[], [], []]);
    assert.equal(g.bombs.length, 1, 'still there, just unseen');
    // A bot picks between a piece that would hit the hidden bomb and one that wouldn't as if it weren't there.
    const bot = at(g, 0, [sameSquare(1, 1, 0), 20]);
    bot.bombs = [{ square: trackIndex(0, 22), owner: 1 }];
    Object.assign(bot, { turn: 0, phase: 'move', dice: 2, movable: [0, 1] });
    assert.equal(planMove(asSeen(bot), 0, 1, 2)!.bombed, undefined);
  });
});

describe('the bounty on the leader', () => {
  test('sits on the points leader, grows each time their turn comes, and pays the hitter', () => {
    let g = at(game([0, 1], { bounty: true }), 1, [30]);
    g.stats[1].points = 50;
    // Blue's piece is frozen and yellow has nothing out, so every roll passes until yellow moves.
    g.frozen[1][0] = 99;
    g = applyRoll(g, 3).state;
    assert.deepEqual(g.bounty, { seat: 1, value: BOUNTY.start }, 'blue leads: the bounty is on blue');
    g = applyRoll(applyRoll(g, 3).state, 3).state;
    assert.deepEqual(g.bounty, { seat: 1, value: BOUNTY.start + BOUNTY.perRound }, 'still first when their turn came round');
    g = applyRoll(g, 3).state;
    assert.equal(g.turn, 0);
    at(g, 0, [sameSquare(1, 28, 0)]);
    Object.assign(g, { phase: 'move', dice: 2, movable: [0] });
    const r = applyMove(g, 0);
    assert.equal(r.event.captures[0].bounty, BOUNTY.start + BOUNTY.perRound);
    assert.equal(r.event.captures[0].points, captureValue(30) + BOUNTY.start + BOUNTY.perRound);
    assert.equal(r.state.turn, 1);
    assert.equal(r.state.bounty?.value, BOUNTY.start + BOUNTY.perRound, 'claimed: back to where it starts, then up a round as blue comes round');
  });

  test('nobody has it on a tie', () => {
    let g = game([0, 1], { bounty: true });
    g.stats[0].points = g.stats[1].points = 20;
    g = applyRoll(g, 3).state;
    assert.equal(g.bounty, null);
  });
});

describe('the dragon', () => {
  const onTrack = (square: number) => DRAGON_PATH.findIndex((c) => 'square' in c && c.square === square);
  const inHome = (seat: Seat, pos: number) => DRAGON_PATH.findIndex((c) => !('square' in c) && c.seat === seat && c.pos === pos);
  // Blue's relative position on an absolute track square.
  const blueAt = (square: number) => [...Array(50).keys()].map((p) => p + 1).find((p) => trackIndex(1, p) === square)!;

  test('its route is the track, and up every home column and back from its arrow square', () => {
    assert.equal(DRAGON_PATH.length, 52 + 4 * 9);
    const arrow = trackIndex(1, TRACK_LAST);
    const after = DRAGON_PATH.slice(onTrack(arrow), onTrack(arrow) + 11);
    assert.deepEqual(
      after.map((c) => ('square' in c ? `t${c.square}` : `${c.seat}:${c.pos}`)),
      [`t${arrow}`, '1:51', '1:52', '1:53', '1:54', '1:55', '1:54', '1:53', '1:52', '1:51', `t${arrow + 1}`],
    );
  });

  test('comes after ten rounds, moves with every roll once the dice shows, and eats what it stops on', () => {
    let g = game([0, 1], { dragon: true });
    for (let i = 0; i < DRAGON_FIRST_ROUNDS * 2 - 1; i++) g = applyRoll(g, 3, () => 0).state;
    assert.equal(g.dragon, null);
    g = applyRoll(g, 3, () => 0).state;
    assert.deepEqual(g.dragon && { moved: g.dragon.moved, sixes: g.dragon.sixes }, { moved: 0, sixes: 0 }, 'here after ten rounds');
    g.dragon = { at: onTrack(20), moved: 0, sixes: 0 };
    at(g, 1, [blueAt(24)]);
    const r = applyRoll(g, 4);
    assert.deepEqual(r.event.dragon, { from: onTrack(20), to: onTrack(24), steps: 4, eaten: [{ seat: 1, piece: 0, from: blueAt(24) }] });
    assert.equal(r.state.dragon?.moved, 4);
    assert.equal(r.state.pieces[1][0], HANGAR);
    assert.equal(r.state.stats[1].lost, 1);
    assert.equal(eventDuration(r.event), ROLL_MS + DRAGON_PAUSE_MS + 4 * STEP_MS.step + CAPTURE_MS);
  });

  test('it goes up home columns too, eating what it finds there, and comes back down', () => {
    const g = at(game([0, 1], { dragon: true }), 1, [HOME_FIRST + 1]);
    g.dragon = { at: onTrack(trackIndex(1, TRACK_LAST) - 1), moved: 0, sixes: 0 };
    const up = applyRoll(g, 3);
    assert.equal(up.event.dragon?.to, inHome(1, HOME_FIRST + 1));
    assert.deepEqual(up.event.dragon?.eaten, [{ seat: 1, piece: 0, from: HOME_FIRST + 1 }]);
    const g2 = at(game([0, 1], { dragon: true }), 1, []);
    g2.dragon = { at: inHome(1, HOME_FIRST + 2), moved: 0, sixes: 0 };
    // From the third square, a 5: up to the end and back down to the second.
    const down = DRAGON_PATH.findIndex((c, i) => i > inHome(1, HOME_LAST) && !('square' in c) && c.pos === HOME_FIRST + 1);
    assert.equal(applyRoll(g2, 5).state.dragon?.at, down, 'past the end and back down');
  });

  test("it sets off no bomb or box on its way, and doesn't take bridges", () => {
    const g = at(game([0, 1], { dragon: true }), 0, []);
    g.dragon = { at: onTrack(20), moved: 0, sixes: 0 };
    g.bombs = [{ square: 22, owner: 1 }];
    g.boxes = [{ square: 24, owner: 1 }];
    g.bridges = [{ square: 24, to: 34, kind: 'heaven', owner: 1 }];
    const r = applyRoll(g, 4).state;
    assert.equal(r.dragon?.at, onTrack(24));
    assert.deepEqual([r.bombs.length, r.boxes.length, r.bridges.length], [1, 1, 1]);
  });

  test('two sixes in a row leave a bomb where it stops and three a super bomb, home columns too; what they take scores for the dragon', () => {
    let g = at(game([0, 1], { dragon: true }), 0, []);
    g.frozen[0] = [99, 99, 99, 99];
    // From square 10 a six takes it up blue's home column; the next to square 13, the third to 19.
    g.dragon = { at: onTrack(10), moved: 0, sixes: 0 };
    g = applyRoll(g, 6).state;
    assert.deepEqual([g.dragon?.sixes, g.bombs.length, g.phase, g.turn], [1, 0, 'roll', 0]);
    const r = applyRoll(g, 6);
    assert.deepEqual([r.event.dragon?.bomb, r.event.dragon?.superBomb], [13, undefined]);
    assert.deepEqual(r.state.bombs, [{ square: 13, owner: null }]);
    const third = applyRoll(r.state, 6);
    assert.deepEqual([third.event.dragon?.bomb, third.event.dragon?.superBomb], [19, true]);
    assert.deepEqual(third.state.bombs[1], { square: 19, owner: null, super: true });
    assert.equal(third.state.dragon?.sixes, 0, 'and the count starts over');
    // Landing on the dragon's bomb blows a piece up: no player scores, the dragon does.
    const blown = at(game([0, 1], { dragon: true }), 1, [blueAt(24)]);
    blown.bombs = [{ square: 26, owner: null }];
    blown.turn = 1;
    const plan = planMove(blown, 1, 0, 2)!;
    assert.deepEqual([plan.to, plan.bombed?.points, plan.bombed?.owner], [HANGAR, 0, null]);
    Object.assign(blown, { phase: 'move', dice: 2, movable: [0] });
    const after = applyMove(blown, 0).state;
    assert.deepEqual(after.stats.map((st) => st.points), [0, 0, 0, 0]);
    assert.deepEqual(after.dragonStats, { points: captureValue(blueAt(26)), captures: 1, slain: 0 });
    // A second six that takes it up a home column leaves a bomb on that cell.
    const home = at(game([0, 1], { dragon: true }), 0, []);
    home.dragon = { at: onTrack(trackIndex(1, TRACK_LAST)) - 3, moved: 0, sixes: 1 };
    const up = applyRoll(home, 6);
    const cell = DRAGON_PATH[up.state.dragon!.at] as { seat: Seat; pos: number };
    assert.ok(cell.seat === 1 && cell.pos >= HOME_FIRST, 'up blue\'s home column');
    assert.deepEqual([up.event.dragon?.bomb, up.state.bombs], [homeCell(1, cell.pos), [{ square: homeCell(1, cell.pos), owner: null }]]);
    // Blue stepping on it there goes back, and the dragon scores a home-column knock-out.
    const step = at(up.state, 1, [cell.pos - 2]);
    Object.assign(step, { turn: 1, phase: 'move', dice: 2, movable: [0] });
    const hit = applyMove(step, 0);
    assert.deepEqual([hit.event.bombed?.square, hit.state.pieces[1][0], hit.state.bombs], [homeCell(1, cell.pos), HANGAR, []]);
    assert.equal(hit.state.dragonStats.points, POINTS.captureHomeColumn);
    // A super bomb in a home column takes that column's pieces within reach along.
    const big = at(game([0, 1], { dragon: true }), 1, [HOME_FIRST, HOME_FIRST + 3, TRACK_LAST]);
    big.bombs = [{ square: homeCell(1, HOME_FIRST + 2), owner: null, super: true }];
    Object.assign(big, { turn: 1, phase: 'move', dice: 2, movable: [0, 1, 2] });
    const boom = applyMove(big, 0);
    assert.deepEqual(boom.event.bombed?.blast?.map((v) => [v.piece, v.from]), [[1, HOME_FIRST + 3]]);
    assert.deepEqual(boom.state.pieces[1].slice(0, 3), [HANGAR, HANGAR, TRACK_LAST], 'the track is out of its reach');
    assert.deepEqual([boom.state.dragonStats.captures, boom.state.dragonStats.points], [2, 2 * POINTS.captureHomeColumn]);
  });

  test('the dragon plays like a player: what it eats scores for it, and slaying it counts against it', () => {
    const g = at(game([0, 1], { dragon: true }), 1, [blueAt(24)]);
    g.dragon = { at: onTrack(20), moved: 0, sixes: 0 };
    const r = applyRoll(g, 4);
    assert.deepEqual(r.state.dragonStats, { points: captureValue(blueAt(24)), captures: 1, slain: 0 });
    const s = at(game([0, 1], { dragon: true }), 0, [10]);
    s.dragon = { at: onTrack(trackIndex(0, 13)), moved: 5, sixes: 0 };
    Object.assign(s, { phase: 'move', dice: 3, movable: [0] });
    assert.equal(applyMove(s, 0).state.dragonStats.slain, 1);
  });

  test('a king that lands on it slays it for the big prize, any other piece for a little; either way another comes ten rounds later', () => {
    const g = at(game([0, 1], { dragon: true, kings: true }), 0, [10, 10]);
    g.dragon = { at: onTrack(trackIndex(0, 13)), moved: 5, sixes: 0 };
    const king = planMove(g, 0, 0, 3)!;
    assert.deepEqual(king.dragon, { at: onTrack(trackIndex(0, 13)), atStep: 2, points: DRAGON_PRIZE.king, king: true });
    assert.equal(king.points, DRAGON_PRIZE.king);
    assert.equal(planMove(g, 0, 1, 3)!.points, DRAGON_PRIZE.piece);
    Object.assign(g, { phase: 'move', dice: 3, movable: [0, 1] });
    const byKing = applyMove(g, 0).state;
    assert.deepEqual([byKing.dragon, byKing.stats[0].dragons], [null, 1]);
    assert.equal(byKing.dragonAt, g.turnNo + DRAGON_EVERY_ROUNDS * 2, 'ten rounds of two players');
    let later = byKing;
    later.frozen[0] = [99, 99, 99, 99];
    while (later.turnNo < later.dragonAt - 1) later = applyRoll(later, 3).state;
    assert.equal(later.dragon, null, 'not yet');
    later = applyRoll(later, 3).state;
    assert.notEqual(later.dragon, null, 'a king slays it, and another comes all the same');
    assert.deepEqual([later.dragon!.moved, later.dragon!.sixes], [0, 0]);
    const byPawn = applyMove(g, 1).state;
    assert.deepEqual([byPawn.dragon, byPawn.dragonAt], [null, g.turnNo + DRAGON_EVERY_ROUNDS * 2]);
    // In a home column too; with kings off, any piece slays it like a king.
    const home = at(game([0, 1], { dragon: true }), 0, [HOME_FIRST]);
    home.dragon = { at: inHome(0, HOME_FIRST + 2), moved: 0, sixes: 0 };
    assert.equal(planMove(home, 0, 0, 2)!.dragon?.king, true);
  });

  test('once round the board it explodes where it started, taking the pieces next to it; the next comes ten rounds later', () => {
    const g = at(game([0, 1], { dragon: true }), 0, []);
    // Four cells left of its lap, from square 2 (no arrow squares near): a 6 takes it just the 4, to square 6.
    g.dragon = { at: onTrack(2), moved: DRAGON_PATH.length - 4, sixes: 0 };
    at(g, 1, [blueAt(7), blueAt(5), blueAt(8)]);
    g.frozen[1] = [99, 99, 99, 0];
    g.vested[1][1] = 1;
    g.frozen[0] = [99, 99, 99, 99];
    const r = applyRoll(g, 6);
    assert.deepEqual(r.event.dragon, { from: onTrack(2), to: onTrack(6), steps: 4, eaten: [], exploded: true });
    assert.equal(r.state.dragon, null);
    assert.deepEqual(r.state.dragonBlast, {
      n: 1,
      at: onTrack(6),
      hit: [
        { seat: 1, piece: 0, from: blueAt(7), saved: false },
        { seat: 1, piece: 1, from: blueAt(5), saved: true },
      ],
    });
    assert.deepEqual(r.state.pieces[1].slice(0, 3), [HANGAR, blueAt(5), blueAt(8)], 'one away goes; two away stays; a vest saves');
    assert.equal(r.state.dragonAt, g.turnNo + DRAGON_EVERY_ROUNDS * 2);
    assert.equal(eventDuration(r.event), ROLL_MS + DRAGON_PAUSE_MS + 4 * STEP_MS.step + CAPTURE_MS + COUNTDOWN_MS, 'with its 1, 2, 3');
  });
});

describe('zombies', () => {
  const onTrack = (square: number) => TRACK_AT[square];
  const blueAt = (square: number) => [...Array(50).keys()].map((p) => p + 1).find((p) => trackIndex(1, p) === square)!;
  const yellowAt = (square: number) => [...Array(50).keys()].map((p) => p + 1).find((p) => trackIndex(0, p) === square)!;
  /** Two players, these zombies on these track squares, and nothing out. */
  const withZombies = (squares: number[], rules: Partial<Rules> = {}) => {
    const g = game([0, 1], rules);
    g.zombies = squares.map((sq) => ({ at: onTrack(sq) }));
    return g;
  };

  test('one comes in from a power square on a random free square', () => {
    const g = at(game([0, 1, 2], { powerSquares: true }), 0, [3]);
    g.power = [trackIndex(0, 5)];
    g.powerRest = {};
    Object.assign(g, { phase: 'move', dice: 2, movable: [0] });
    const on = applyMove(g, 0).state;
    assert.equal(on.phase, 'power');
    const r = applyPower(on, 'zombie', () => 0);
    assert.equal(r.event.square, 0, 'the first free square');
    assert.deepEqual([r.state.zombies, r.state.phase, r.state.turn], [[{ at: onTrack(0) }], 'roll', 1]);
    assert.deepEqual(r.state.usedPowers ?? [], [], 'never used up, only resting');
  });

  test('they go back round the track with every roll, never up a home column, before the dragon', () => {
    const arrow = trackIndex(1, TRACK_LAST);
    const g = withZombies([10, arrow + 2, 1], { dragon: true });
    g.dragon = { at: onTrack(30), moved: 0, sixes: 0 };
    const r = applyRoll(g, 4);
    assert.deepEqual(r.event.zombies?.moves, [
      { from: onTrack(10), to: onTrack(6), steps: 4 },
      { from: onTrack(arrow + 2), to: onTrack(arrow - 2), steps: 4 },
      { from: onTrack(1), to: onTrack(49), steps: 4 },
    ]);
    assert.deepEqual(zombieWalk(onTrack(arrow + 2), 4), [arrow + 1, arrow, arrow - 1, arrow - 2].map(onTrack), 'past the home column');
    assert.deepEqual(r.state.zombies.map((z) => z.at), [6, arrow - 2, 49].map(onTrack));
    assert.equal(r.state.dragon?.at, onTrack(34), 'the dragon moves as usual');
    assert.equal(eventDuration(r.event), ROLL_MS + DRAGON_PAUSE_MS + 4 * STEP_MS.step + DRAGON_PAUSE_MS + 4 * STEP_MS.step, 'zombies, then the dragon');
  });

  test('one bites whoever it stops on, back to the hangar; only a king bitten rises as a zombie of its own, on a random free square', () => {
    let g = withZombies([10], { kings: true });
    at(g, 1, [blueAt(3), blueAt(6)]);
    at(g, 0, [HANGAR, yellowAt(6)]);
    let r = applyRoll(g, 4, () => 0);
    assert.deepEqual(r.event.zombies?.bitten, [
      { seat: 0, piece: 1, from: yellowAt(6), by: 0 },
      { seat: 1, piece: 1, from: blueAt(6), by: 0 },
    ], 'the roller\'s own pieces too');
    assert.deepEqual([r.state.pieces[0][1], r.state.pieces[1][1], r.state.stats[1].lost], [HANGAR, HANGAR, 1]);
    assert.deepEqual([r.state.zombies, r.event.zombies?.made], [[{ at: onTrack(6) }], []], 'no new zombie for a plain piece');
    assert.equal(eventDuration(r.event), ROLL_MS + DRAGON_PAUSE_MS + 4 * STEP_MS.step + CAPTURE_MS);
    // A king bitten turns: a new zombie, apart, on the first free square as the rand picks it here.
    g = r.state;
    Object.assign(g, { turn: 0, phase: 'roll' });
    r = applyRoll(g, 3, () => 0);
    assert.deepEqual([r.event.zombies?.bitten, r.state.pieces[1][0]], [[{ seat: 1, piece: 0, from: blueAt(3), by: 0 }], HANGAR]);
    assert.deepEqual([r.state.zombies, r.event.zombies?.made], [[{ at: onTrack(3) }, { at: onTrack(0) }], [onTrack(0)]]);
    // It stays until knocked out: no lap to end.
    const old = withZombies([10]);
    for (let k = 0; k < 20; k++) Object.assign(old, applyRoll(Object.assign(old, { turn: 0, phase: 'roll' }), 6).state);
    assert.equal(old.zombies.length, 1, 'still about after going round twice');
    // Not on its own safe square; no more than MAX_ZOMBIES.
    const safe = withZombies([10]);
    at(safe, 1, [blueAt(6)]);
    safe.safe = [{ square: 6, owner: 1, until: 99 }];
    assert.deepEqual(applyRoll(safe, 4).state.pieces[1][0], blueAt(6));
    const full = withZombies(Array.from({ length: MAX_ZOMBIES }, (_, i) => 10 + i * 5), { kings: true });
    at(full, 1, [blueAt(6)]);
    const f = applyRoll(full, 4);
    assert.deepEqual([f.state.pieces[1][0], f.state.zombies.length, f.event.zombies?.made], [HANGAR, MAX_ZOMBIES, []]);
  });

  test('it bites heroes too, opens no magic box, and a bomb where it stops blows it up for its owner', () => {
    const g = withZombies([10], { heroes: true });
    g.heroTeams = [['archer', 'guardian', 'frost', 'thief'], ['archer', 'guardian', 'frost', 'thief']];
    g.phase = 'roll';
    g.heroes[1] = { kind: 'frost', square: 6, left: 20, kills: 0, vests: 0, frozen: 0 };
    g.boxes = [{ square: 6, owner: 0 }];
    const r = applyRoll(g, 4);
    assert.deepEqual([r.state.heroes[1], r.state.zombies.length, r.state.boxes], [null, 1, [{ square: 6, owner: 0 }]]);
    const boom = withZombies([10]);
    boom.bombs = [{ square: 6, owner: 1 }];
    const b = applyRoll(boom, 4);
    assert.deepEqual([b.state.zombies, b.state.bombs, b.state.stats[1].points], [[], [], ZOMBIE_KILL]);
    assert.deepEqual(b.event.zombies?.blown, [{ by: 0, square: 6, owner: 1, points: ZOMBIE_KILL }]);
    // A super bomb takes the pieces around along, as it would for a piece.
    const big = withZombies([10]);
    big.bombs = [{ square: 6, owner: 1, super: true }];
    at(big, 0, [yellowAt(8)]);
    const s = applyRoll(big, 4);
    assert.deepEqual([s.state.zombies, s.state.pieces[0][0], s.event.zombies?.blown[0].blast?.map((v) => v.seat)], [[], HANGAR, [0]]);
    assert.equal(s.state.stats[1].points, ZOMBIE_KILL + s.event.zombies!.blown[0].blast![0].points);
  });

  test('landing on a zombie knocks it out for 2 and ends the move there', () => {
    const own = [...Array(40).keys()].find((p) => p > 6 && isOwnColor(p))!;
    const g = withZombies([trackIndex(0, own)]);
    at(g, 0, [own - 3]);
    Object.assign(g, { phase: 'move', dice: 3, movable: [0] });
    assert.equal(planMove(g, 0, 0, 3)?.zombies?.length, 1, 'shown in the preview');
    const r = applyMove(g, 0);
    assert.deepEqual(r.event.zombies, [{ i: 0, at: onTrack(trackIndex(0, own)), atStep: 2, points: ZOMBIE_KILL }]);
    assert.deepEqual([r.event.to, r.event.jumped, r.state.zombies, r.state.stats[0].points], [own, false, [], ZOMBIE_KILL]);
  });

  test('a zombie and the dragon meeting make a zombie dragon, and the next dragon comes ten rounds later', () => {
    // A zombie stopping on the dragon.
    const g = withZombies([10], { dragon: true });
    g.dragon = { at: onTrack(6), moved: 3, sixes: 0 };
    const r = applyRoll(g, 4);
    assert.equal(r.event.zombies?.turned, true);
    assert.equal(r.event.dragon, undefined, 'no dragon to move');
    assert.deepEqual([r.state.dragon, r.state.zombies], [null, [{ at: onTrack(6) }, { at: onTrack(6), dragon: true }]]);
    assert.equal(r.state.dragonAt, g.turnNo + DRAGON_EVERY_ROUNDS * 2);
    // The dragon stopping on a zombie: it can't eat it.
    const d = withZombies([28], { dragon: true });
    d.dragon = { at: onTrack(20), moved: 0, sixes: 0 };
    const e = applyRoll(d, 4);
    assert.deepEqual([e.event.dragon?.turned, e.state.dragon, e.state.zombies], [true, null, [{ at: onTrack(24) }, { at: onTrack(24), dragon: true }]]);
  });

  test('the zombie dragon goes the dragon\'s way back, home columns too, sets off no bomb, and stays until a piece lands on it', () => {
    const arrow = trackIndex(1, TRACK_LAST);
    const g = game([0, 1], { dragon: true });
    g.zombies = [{ at: onTrack(arrow + 1), dragon: true }];
    g.dragonAt = 999;
    at(g, 1, [53]);
    g.bombs = [{ square: homeCell(1, 53), owner: null }];
    const r = applyRoll(g, 3);
    // Back from the square after the arrow, it goes down the column's way back: 51, 52, 53.
    const back = onTrack(arrow + 1) - 3;
    assert.deepEqual(DRAGON_PATH[back], { seat: 1, pos: 53 });
    assert.deepEqual(r.event.zombies?.moves, [{ from: onTrack(arrow + 1), to: back, steps: 3, dragon: true }]);
    assert.deepEqual(r.event.zombies?.bitten, [{ seat: 1, piece: 0, from: 53, by: 0 }]);
    assert.deepEqual(r.state.zombies, [{ at: back, dragon: true }], 'a plain piece bitten makes no zombie');
    assert.deepEqual(r.state.bombs, g.bombs);
    // Round and round, no lap to end: it's there until slain, for a dragon's prize, as slaying the dragon.
    const slay = r.state;
    slay.bombs = [];
    at(slay, 1, [HOME_FIRST]);
    Object.assign(slay, { turn: 1, phase: 'move', dice: 2, movable: [0] });
    const s = applyMove(slay, 0);
    assert.deepEqual(s.event.zombies, [{ i: 0, at: back, atStep: 1, points: DRAGON_PRIZE.king, dragon: true }]);
    assert.deepEqual([s.state.zombies, s.state.dragonStats.slain, s.state.stats[1].dragons, s.state.stats[1].points], [[], 1, 1, DRAGON_PRIZE.king]);
    // No new dragon while a zombie, the zombie dragon too, is about: one big danger at a time.
    const both = game([0, 1], { dragon: true });
    both.zombies = [{ at: onTrack(40), dragon: true }];
    both.dragonAt = both.turnNo + 1;
    const n = applyRoll(both, 3).state;
    assert.deepEqual([n.dragon, n.zombies[0].dragon], [null, true]);
    n.zombies = [];
    Object.assign(n, { turn: 0, phase: 'roll' });
    assert.ok(applyRoll(n, 3).state.dragon, 'once they are gone it comes');
  });
});

describe('heroes', () => {
  const blueAt = (square: number) => [...Array(50).keys()].map((p) => p + 1).find((p) => trackIndex(1, p) === square)!;
  const cell = (square: number) => DRAGON_PATH.findIndex((c) => 'square' in c && c.square === square);
  // One of each category (attack, defence, control, points), in no particular order.
  const TEAMS: HeroKind[][] = [
    ['archer', 'wizard', 'death', 'healer'],
    ['thief', 'frost', 'rider', 'engineer'],
    ['guardian', 'engineer', 'trickster', 'death'],
    ['archer', 'healer', 'jester', 'thief'],
  ];
  /** Two players with heroes picked, yellow with a hero of this kind on this square, and nothing else out. */
  const withHero = (kind: HeroKind, square: number, rules: Partial<Rules> = {}) => {
    const g = at(game([0, 1], { heroes: true, ...rules }), 0, []);
    g.heroTeams = TEAMS.map((t) => [...t]);
    g.phase = 'roll';
    g.heroes[0] = { kind, square, left: HERO_LIFE, kills: 0, vests: 0, frozen: 0 };
    return g;
  };
  const rollFor = (g: GameState, dice: number) => Object.assign(g, { turn: 0, phase: 'move', dice, movable: legalPieces(g, 0, dice) });

  test('players pick their heroes in turn before the magic boxes go down', () => {
    let g = game([0, 1, 2], { heroes: true, magicBoxes: true });
    assert.equal(g.phase, 'hero');
    assert.equal(HERO_TEAM, 4);
    assert.throws(() => applyHero(g, ['archer', 'archer', 'thief', 'frost']), /different/);
    assert.throws(() => applyHero(g, ['archer', 'thief', 'frost']), /different/);
    assert.throws(() => applyHero(g, ['archer', 'engineer', 'guardian', 'thief']), /one hero of each kind/, 'two attackers and no control');
    assert.throws(() => applyRoll(g, 6), /Not time to roll/);
    const first = applyHero(g, TEAMS[0]);
    assert.deepEqual(first.event, { type: 'hero', seat: 0, kinds: TEAMS[0] });
    g = first.state;
    assert.deepEqual([g.turn, g.phase], [1, 'hero']);
    g = applyHero(applyHero(g, TEAMS[1]).state, TEAMS[2]).state;
    assert.deepEqual([g.turn, g.phase, g.heroTeams.slice(0, 3)], [0, 'box', TEAMS.slice(0, 3)]);
    // Without magic boxes the first player rolls next.
    const plain = applyHero(applyHero(game([0, 1], { heroes: true }), TEAMS[0]).state, TEAMS[1]).state;
    assert.deepEqual([plain.turn, plain.phase], [0, 'roll']);
  });

  test('a roll that launches a piece can launch any of the four heroes instead, one on the board at a time, again and again', () => {
    const g = withHero('archer', 0);
    g.heroes[0] = null;
    const six = applyRoll(g, 6).state;
    assert.deepEqual(six.movable, [0, 1, 2, 3, LAUNCH, LAUNCH + 1, LAUNCH + 2, LAUNCH + 3]);
    const on = applyMove(six, LAUNCH + 1);
    assert.deepEqual(on.state.heroes[0], { kind: 'wizard', square: HERO_START, left: HERO_LIFE, kills: 0, vests: 0, frozen: 0 });
    assert.deepEqual([on.event.hero?.launch, on.event.from, on.event.to, on.state.phase, on.state.turn], [true, HANGAR, HERO_START, 'roll', 0], 'and a six rolls again');
    assert.deepEqual(applyRoll(on.state, 6).state.movable, [0, 1, 2, 3, HERO], 'with the wizard out, no other hero comes on');
    assert.deepEqual(applyRoll(g, 3).event.outcome, 'pass', "a roll that launches nothing doesn't bring a hero on");
    // Once it's gone, any of the four can come on again, the same one too (when it has rested).
    const gone = structuredClone(on.state);
    gone.heroes[0] = null;
    assert.ok(planMove(gone, 0, LAUNCH + 1, 6));
    assert.equal(planMove(game([0, 1]), 0, LAUNCH, 6), null, 'nor without heroes');
  });

  test('it comes on at the takeoff spot, where nothing reaches it, and its first move goes onto the track, forward only', () => {
    const g = withHero('archer', HERO_START);
    at(g, 1, [blueAt(trackIndex(0, 2))]);
    rollFor(g, 2);
    assert.deepEqual(g.movable, [HERO], 'no going back off the takeoff spot');
    const r = applyMove(g, HERO);
    assert.deepEqual(r.event.from, HERO_START);
    assert.deepEqual(r.event.path.map((p) => p.pos), [trackIndex(0, 1), trackIndex(0, 2)]);
    assert.deepEqual(r.event.captures.map((c) => c.seat), [1]);
    assert.equal(r.state.heroes[0]?.left, HERO_LIFE - 2);
    // Nobody can knock it out at the takeoff spot, nor a guardian there watch over anything.
    const w = withHero('frost', HERO_START);
    at(w, 1, [blueAt((trackIndex(0, 1) + 50) % 52)]);
    Object.assign(w, { turn: 1, phase: 'move', dice: 2, movable: [0] });
    assert.deepEqual(applyMove(w, 0).event.captures, []);
  });

  test('it goes round the track, never up a home column, uses the roll, and is gone after one lap', () => {
    const arrow = trackIndex(0, TRACK_LAST);
    const g = rollFor(withHero('guardian', arrow), 3);
    assert.deepEqual(g.movable, [HERO], 'the pieces are all in the hangar');
    const r = applyMove(g, HERO);
    assert.deepEqual(r.event.path.map((p) => p.pos), [1, 2, 3].map((k) => (arrow + k) % 52), 'past the turn home');
    assert.deepEqual([r.state.heroes[0]?.square, r.state.heroes[0]?.left], [(arrow + 3) % 52, HERO_LIFE - 3]);
    assert.deepEqual(r.state.pieces[0], [HANGAR, HANGAR, HANGAR, HANGAR]);
    // Two squares of life left: a 5 takes it just two, and then it's gone.
    const end = withHero('frost', 20);
    end.heroes[0]!.left = 2;
    const e = applyMove(rollFor(end, 5), HERO);
    assert.deepEqual([e.event.to, e.event.hero?.ends, e.state.heroes[0]], [22, true, null]);
  });

  test('a hero that leaves the board rests before it can come again, the strongest longest; the others can come meanwhile', () => {
    // The frost's lap ends: it rests, the archer and wizard don't.
    const end = withHero('frost', 20);
    end.heroTeams[0] = ['frost', 'archer', 'wizard'];
    end.heroes[0]!.left = 2;
    let g = applyMove(rollFor(end, 5), HERO).state;
    assert.equal(g.heroes[0], null);
    assert.equal(g.heroRest[0].frost, end.turnNo + HERO_REST.frost * 2);
    assert.equal(heroRestLeft(g, 0, 'frost'), HERO_REST.frost);
    rollFor(g, 6);
    assert.deepEqual(g.movable, [0, 1, 2, 3, LAUNCH + 1, LAUNCH + 2], 'pieces, but not the frost again yet');
    // A round short it still rests; after all of them it can come.
    assert.deepEqual(
      [HERO_REST.archer, HERO_REST.thief, HERO_REST.death, HERO_REST.wizard, HERO_REST.engineer, HERO_REST.frost, HERO_REST.rider, HERO_REST.trickster, HERO_REST.guardian, HERO_REST.healer, HERO_REST.jester],
      [30, 20, 16, 16, 16, 12, 12, 12, 8, 8, 8],
    );
    g.turnNo = end.turnNo + (HERO_REST.frost - 1) * 2;
    assert.deepEqual([heroRestLeft(g, 0, 'frost'), rollFor(g, 6).movable], [1, [0, 1, 2, 3, LAUNCH + 1, LAUNCH + 2]]);
    g.turnNo = end.turnNo + HERO_REST.frost * 2;
    assert.deepEqual([heroRestLeft(g, 0, 'frost'), rollFor(g, 6).movable], [0, [0, 1, 2, 3, LAUNCH, LAUNCH + 1, LAUNCH + 2]]);
    // Knocked out counts as leaving, too.
    const shot = withHero('thief', 30);
    at(shot, 1, [blueAt(28)]);
    Object.assign(shot, { turn: 1, phase: 'move', dice: 2, movable: [0] });
    const out = applyMove(shot, 0).state;
    assert.deepEqual([out.heroes[0], out.heroRest[0].thief], [null, shot.turnNo + HERO_REST.thief * 2]);
  });

  test('the archer goes either way and knocks out what it lands on; whoever lands on a hero gets HERO_KILL, GUARDIAN_KILL for the guardian', () => {
    const g = withHero('archer', 30);
    at(g, 1, [blueAt(28)]);
    rollFor(g, 2);
    assert.deepEqual(g.movable, [HERO, HERO_BACK]);
    const back = applyMove(g, HERO_BACK);
    assert.deepEqual(back.event.path.map((p) => p.pos), [29, 28]);
    assert.deepEqual(back.event.captures.map((c) => [c.seat, c.piece]), [[1, 0]]);
    assert.deepEqual([back.state.pieces[1][0], back.state.heroes[0]?.left], [HANGAR, HERO_LIFE - 2], 'going back uses up its life too');
    assert.equal(back.state.stats[0].points, back.event.captures[0].points);
    const h = withHero('frost', 30);
    at(h, 1, [blueAt(27)]);
    Object.assign(h, { turn: 1, phase: 'move', dice: 3, movable: [0] });
    const hit = applyMove(h, 0);
    assert.deepEqual(hit.event.captures.map((c) => [c.seat, c.piece, c.points]), [[0, HERO, HERO_KILL]]);
    assert.deepEqual([hit.state.heroes[0], hit.state.stats[1].points, hit.state.stats[0].lost], [null, HERO_KILL, 1]);
    const guardian = withHero('guardian', 30);
    at(guardian, 1, [blueAt(27)]);
    Object.assign(guardian, { turn: 1, phase: 'move', dice: 3, movable: [0] });
    const big = applyMove(guardian, 0);
    assert.deepEqual([big.event.captures.map((c) => c.points), big.state.stats[1].points], [[GUARDIAN_KILL], GUARDIAN_KILL]);
  });

  test("the engineer takes over another colour's bomb it stops on, not those it passes nor the dragon's, and no bomb hurts it; at its end a super bomb goes down, then it goes off, sparing its own side", () => {
    const g = rollFor(withHero('engineer', 8), 4);
    g.bombs = [{ square: 10, owner: 1, super: true }, { square: 12, owner: 1 }, { square: 11, owner: null }, { square: 9, owner: 0 }, { square: 20, owner: 1 }];
    const r = applyMove(g, HERO);
    assert.deepEqual([r.event.hero?.hijacked, r.event.points, r.state.heroes[0]?.square], [[12], 0, 12], 'no points for it');
    assert.deepEqual(
      r.state.bombs,
      [{ square: 10, owner: 1, super: true }, { square: 12, owner: 0 }, { square: 11, owner: null }, { square: 9, owner: 0 }, { square: 20, owner: 1 }],
      "the one it stopped on stays where it is, but it's yellow's now; passing one isn't enough",
    );
    // Now it's yellow's bomb: blue stepping on it scores for yellow.
    at(r.state, 1, [blueAt(10)]);
    Object.assign(r.state, { turn: 1, phase: 'move', dice: 2, movable: [0] });
    const blown = applyMove(r.state, 0);
    assert.deepEqual([blown.event.bombed?.owner, blown.state.pieces[1][0], blown.state.stats[0].points], [0, HANGAR, blown.event.bombed?.points]);
    // The dragon's bomb stays the dragon's, and doesn't hurt it either.
    const dragons = rollFor(withHero('engineer', 10), 3);
    dragons.bombs = [{ square: 13, owner: null }];
    const d = applyMove(dragons, HERO);
    assert.deepEqual([d.event.hero?.hijacked, d.state.bombs, d.state.heroes[0]?.square], [[], [{ square: 13, owner: null }], 13]);
    const end = withHero('engineer', 30);
    end.heroes[0]!.left = 3;
    // Next to where it ends (33): yellow's own pieces, one of them charmed by blue (blue's for now), and a blue
    // piece yellow has charmed (yellow's for now).
    at(end, 0, [32, 34, ABSOLUTE + 32]);
    at(end, 1, [blueAt(34), blueAt(32), blueAt(35), ABSOLUTE + 34]);
    end.charmed = [
      { seat: 0, piece: 2, by: 1, until: 999 },
      { seat: 1, piece: 3, by: 0, until: 999 },
    ];
    const last = applyMove(rollFor(end, 3), HERO);
    assert.deepEqual([last.state.phase, last.state.placing, last.state.heroEnding, last.state.turn], ['place', 'superBomb', 0, 0]);
    assert.ok(last.state.heroes[0], 'it waits on its square for the super bomb');
    const placed = applyPlace(last.state, 5);
    assert.deepEqual([placed.event.type, (placed.event as BombEvent).super, (placed.event as BombEvent).ends], ['bomb', true, true]);
    assert.ok(placed.state.bombs.some((b) => b.square === 5 && b.super && b.owner === 0));
    assert.deepEqual(
      placed.state.heroBlast?.hit.map((v) => [v.seat, v.from, v.saved]),
      [
        [0, ABSOLUTE + 32, false],
        [1, blueAt(34), false],
        [1, blueAt(32), false],
      ],
    );
    assert.deepEqual(placed.state.pieces[1], [HANGAR, HANGAR, blueAt(35), ABSOLUTE + 34], 'two away stays, and so does the one yellow charmed');
    assert.deepEqual(placed.state.pieces[0].slice(0, 3), [32, 34, HANGAR], "yellow's own pieces stay; the one blue charmed doesn't");
    assert.equal(placed.state.heroes[0], null);
    assert.equal(placed.state.stats[0].points, placed.state.heroBlast!.hit.reduce((n, v) => n + v.points!, 0));
    assert.equal(placed.state.turn, 1, 'and the turn goes on');
  });

  test('the guardian keeps its pieces up to two squares away safe while it is on the board, and stays; bombs still get them', () => {
    // Yellow's pieces on squares 21 (next to the guardian on 20), 23 (three away) and 22 (two away).
    const g = withHero('guardian', 20);
    at(g, 0, [20, 22, 21]);
    at(g, 1, [blueAt(18)]);
    assert.deepEqual(planMove(g, 1, 0, 5)!.captures.map((c) => [c.seat, c.piece]), [[0, 1]], 'three away is on its own');
    const plan = planMove(g, 1, 0, 3)!;
    assert.deepEqual([plan.captures, plan.heroSaves], [[], [{ seat: 0, piece: 0, square: 21, by: 'guardian' }]]);
    Object.assign(g, { turn: 1, phase: 'move', dice: 3, movable: [0] });
    const once = applyMove(g, 0).state;
    assert.deepEqual([once.pieces[0][0], once.heroes[0]?.kind, once.stats[1].points, once.pieces[1][0]], [20, 'guardian', 0, blueAt(21)], 'nobody goes; they share the square');
    // Again and again.
    at(once, 1, [blueAt(20)]);
    Object.assign(once, { turn: 1, phase: 'move', dice: 1, movable: [0] });
    assert.deepEqual(planMove(once, 1, 0, 1)!.captures, []);
    // The guardian itself can be knocked out, for GUARDIAN_KILL.
    const self = withHero('guardian', 20);
    at(self, 1, [blueAt(18)]);
    assert.deepEqual(planMove(self, 1, 0, 2)!.captures.map((c) => [c.piece, c.points]), [[HERO, GUARDIAN_KILL]]);
    assert.deepEqual([HERO_KILL, GUARDIAN_KILL], [8, 12]);
    // A bomb gets a piece next to the guardian all the same.
    const b = withHero('guardian', 20);
    at(b, 0, [18]);
    b.bombs = [{ square: 21, owner: 1 }];
    assert.deepEqual([planMove(b, 0, 0, 2)!.to, planMove(b, 0, 0, 2)!.bombed?.saved], [HANGAR, false]);
    // The dragon doesn't eat the piece, nor the guardian.
    const d = withHero('guardian', 20, { dragon: true });
    at(d, 0, [20]);
    d.dragon = { at: cell(19), moved: 0, sixes: 0 };
    const r = applyRoll(d, 2);
    assert.deepEqual([r.event.dragon?.to, r.event.dragon?.eaten, r.event.dragon?.saved], [cell(21), [], [{ seat: 0, piece: 0, square: 21, by: 'guardian' }]]);
    assert.deepEqual([r.state.pieces[0][0], r.state.heroes[0]?.kind], [20, 'guardian']);
    // Nor does a zombie bite it.
    const z = withHero('guardian', 20);
    at(z, 0, [20]);
    z.zombies = [{ at: TRACK_AT[25] }];
    const zr = applyRoll(z, 4);
    assert.deepEqual([zr.state.pieces[0][0], zr.event.zombies?.bitten, zr.event.zombies?.saved], [20, [], [{ seat: 0, piece: 0, square: 21, by: 'guardian' }]]);
    // From the takeoff spot it watches over nothing.
    const waiting = withHero('guardian', HERO_START);
    at(waiting, 0, [1]);
    at(waiting, 1, [sameSquare(0, 1, 1) - 2]);
    assert.deepEqual(planMove(waiting, 1, 0, 2)!.captures.map((c) => [c.seat, c.piece]), [[0, 0]]);
  });

  test('the dragon rider hunts zombies: it knocks them out where it stops, and goes in its pieces\' place against a bite', () => {
    const g = withHero('rider', 30);
    g.zombies = [{ at: TRACK_AT[33] }, { at: TRACK_AT[33] }];
    const r = applyMove(rollFor(g, 3), HERO);
    assert.deepEqual([r.event.zombies?.map((z) => z.points), r.state.zombies, r.state.stats[0].points], [[ZOMBIE_KILL, ZOMBIE_KILL], [], 2 * ZOMBIE_KILL]);
    // A zombie dragon pays it a king's prize.
    const zd = withHero('rider', 30);
    zd.zombies = [{ at: TRACK_AT[33], dragon: true }];
    assert.equal(applyMove(rollFor(zd, 3), HERO).event.zombies?.[0].points, DRAGON_PRIZE.king);
    // A bite on one of its pieces anywhere on the track: the rider goes instead.
    const b = withHero('rider', 10);
    at(b, 0, [21]);
    b.zombies = [{ at: TRACK_AT[26] }];
    const bit = applyRoll(b, 4);
    assert.deepEqual([bit.event.zombies?.bitten, bit.event.zombies?.saved, bit.state.pieces[0][0], bit.state.heroes[0]], [[{ seat: 0, piece: HERO, from: 10, by: 0 }], [{ seat: 0, piece: 0, square: 22, by: 'rider' }], 21, null]);
  });

  test('the frost freezes the dragon and zombies on its square or one either side where it stops, for the next few rolls', () => {
    const g = withHero('frost', 30, { dragon: true });
    g.dragon = { at: cell(34), moved: 0, sixes: 0 };
    g.zombies = [{ at: TRACK_AT[32] }, { at: TRACK_AT[35] }];
    const r = applyMove(rollFor(g, 3), HERO);
    assert.deepEqual(r.event.hero?.stilled, { zombies: [0], dragon: true });
    assert.deepEqual([r.state.dragon?.frozen, r.state.zombies.map((z) => z.frozen)], [FROST_STILL_ROLLS, [FROST_STILL_ROLLS, undefined]]);
    // They stand still, and bite and eat nobody, for FROST_STILL_ROLLS rolls, anyone's.
    let s = r.state;
    at(s, 1, [blueAt(28)]);
    for (let k = 1; k <= FROST_STILL_ROLLS; k++) {
      Object.assign(s, { phase: 'roll' });
      const roll = applyRoll(s, 4);
      assert.deepEqual([roll.event.dragon, roll.event.zombies?.moves[0].frozen, roll.event.zombies?.bitten], [undefined, true, []], `roll ${k}`);
      s = roll.state;
    }
    assert.deepEqual([s.dragon?.frozen, s.zombies[0].frozen, s.dragon?.at, s.zombies[0].at], [0, 0, cell(34), TRACK_AT[32]]);
    Object.assign(s, { phase: 'roll' });
    const free = applyRoll(s, 4);
    assert.deepEqual([free.event.zombies?.moves[0].steps, free.event.dragon?.steps, free.event.zombies?.bitten.map((b) => b.seat)], [4, 4, [1]], 'then they go on');
    assert.equal(FROST_STILL_ROLLS, 4);
  });

  test('the frost freezes other colours on its square or one either side of where it stops, for three of their turns', () => {
    assert.deepEqual([FROST_REACH, FROST_TURNS], [1, 3]);
    const g = withHero('frost', 30);
    at(g, 1, [blueAt(34), blueAt(35), blueAt(32)]);
    const r = applyMove(rollFor(g, 3), HERO);
    assert.deepEqual(r.event.hero?.froze, [
      { seat: 1, piece: 0 },
      { seat: 1, piece: 2 },
    ]);
    assert.deepEqual(r.state.frozen[1].slice(0, 3), [FROST_TURNS, 0, FROST_TURNS]);
    const blue = applyRoll(r.state, 1).state;
    assert.deepEqual(blue.movable, [1]);
    assert.deepEqual(applyMove(blue, 1).state.frozen[1], [FROST_TURNS - 1, 0, FROST_TURNS - 1, 0], 'one turn of three gone');
  });

  test('the thief robs each piece there of 1.5 times what knocking it out would pay, with its vest and the bounty; a magic box always gives it points', () => {
    const g = withHero('thief', 30, { bounty: true });
    at(g, 1, [blueAt(33)]);
    g.vested[1][0] = 1;
    g.stats[1].points = 50;
    g.bounty = { seat: 1, value: 5 };
    const r = applyMove(rollFor(g, 3), HERO);
    const take = Math.round(captureValue(blueAt(33)) * THIEF_TIMES);
    assert.deepEqual(r.event.captures, []);
    assert.deepEqual([r.event.hero?.stolen, r.event.hero?.bounty], [[{ seat: 1, piece: 0, from: blueAt(33), points: take, lost: take, vests: 1, king: false }], 5]);
    assert.deepEqual([r.state.stats[0].points, r.state.stats[1].points], [take + 5, 50 - take]);
    assert.deepEqual([r.state.vested[1][0], r.state.heroes[0]?.vests, r.state.pieces[1][0]], [0, 1, blueAt(33)]);
    // A king is worth KING times as much to rob; nobody loses more than they have, but the thief gets it all.
    const king = withHero('thief', 30, { kings: true });
    at(king, 1, [blueAt(33), blueAt(33)]);
    king.stats[1].points = 5;
    const crown = applyMove(rollFor(king, 3), HERO);
    const kingTake = Math.round(Math.round(captureValue(blueAt(33)) * KING) * THIEF_TIMES);
    assert.deepEqual(
      crown.event.hero?.stolen.map((x) => [x.piece, x.points, x.lost, x.king]),
      [
        [0, kingTake, 5, true],
        [1, take, 0, false],
      ],
    );
    assert.deepEqual([crown.state.stats[0].points, crown.state.stats[1].points], [kingTake + take, 0]);
    const box = withHero('thief', 30);
    box.boxes = [{ square: 33, owner: 1 }];
    rollFor(box, 3);
    for (const k of [0, 1, 4]) {
      const r = applyMove(structuredClone(box), HERO, (n) => k % n);
      assert.deepEqual([r.event.box?.outcome, r.event.box?.hero, r.state.stats[0].points, r.state.boxes], ['plus', 'thief', POINTS.boxBonus, []]);
    }
  });

  test('a thief that robs another thief is the king thief: it takes three times what a thief takes from it, and wears a crown', () => {
    const g = withHero('thief', 30);
    g.heroes[1] = { kind: 'thief', square: 33, left: 20, kills: 0, vests: 0, frozen: 0 };
    g.stats[1].points = 200;
    const r = applyMove(rollFor(g, 3), HERO);
    const take = Math.round(HERO_KILL * THIEF_TIMES * KING_THIEF_TIMES);
    assert.equal(KING_THIEF_TIMES, 3);
    assert.deepEqual(r.event.hero?.stolen, [{ seat: 1, piece: HERO, from: 33, points: take, lost: take, vests: 0, king: false, thief: true }]);
    assert.deepEqual([r.event.hero?.crowned, r.state.heroes[0]?.crowned, r.state.heroes[1]?.kind], [true, true, 'thief'], 'the robbed thief stays');
    assert.deepEqual([r.state.stats[0].points, r.state.stats[1].points], [take, 200 - take]);
    // Any other hero is robbed as usual.
    const plain = withHero('thief', 30);
    plain.heroes[1] = { kind: 'archer', square: 33, left: 20, kills: 0, vests: 0, frozen: 0 };
    const p = applyMove(rollFor(plain, 3), HERO);
    assert.deepEqual([p.event.hero?.stolen[0].points, p.event.hero?.crowned, p.state.heroes[0]?.crowned], [Math.round(HERO_KILL * THIEF_TIMES), undefined, undefined]);
  });

  test('a magic box opens for any hero that stops on it: a vest for the guardian to hand out, something good for the engineer, anything for the rest', () => {
    const boxed = (kind: HeroKind) => {
      const g = withHero(kind, 30);
      g.boxes = [{ square: 33, owner: 1 }];
      return rollFor(g, 3);
    };
    // The archer: a bomb takes it off the board and pays the box's owner; a vest it wears; ice locks it.
    const bomb = applyMove(boxed('archer'), HERO, () => 0);
    assert.deepEqual([bomb.event.box?.outcome, bomb.event.to, bomb.state.heroes[0], bomb.state.heroRest[0].archer !== undefined], ['bomb', HANGAR, null, true]);
    assert.deepEqual([bomb.state.stats[1].points, bomb.event.box?.points, bomb.state.boxes], [HERO_KILL, HERO_KILL, []]);
    const saved = boxed('archer');
    saved.heroes[0]!.vests = 1;
    const s = applyMove(saved, HERO, () => 0);
    assert.deepEqual([s.event.box?.saved, s.state.heroes[0]?.vests, s.state.heroes[0]?.square], [true, 0, 33]);
    const vest = applyMove(boxed('archer'), HERO, () => 1);
    assert.deepEqual([vest.event.box?.worn, vest.state.heroes[0]?.vests, vest.state.phase], [true, 1, 'roll']);
    const ice = applyMove(boxed('archer'), HERO, () => 4);
    assert.deepEqual([ice.event.box?.outcome, ice.state.heroes[0]?.frozen], ['freeze', ICE_TURNS]);
    assert.deepEqual(rollFor(ice.state, 3).movable, [], 'frozen for its next turns');
    // The guardian always finds a vest, and its player puts it on a piece of theirs.
    for (const k of [0, 3]) {
      const r = applyMove(boxed('guardian'), HERO, (n) => k % n);
      assert.deepEqual([r.event.box?.outcome, r.event.box?.worn, r.state.phase, r.state.heroes[0]?.vests], ['vest', undefined, 'vest', 0]);
      assert.equal(applyVest(r.state, 2).state.vested[0][2], 1);
    }
    // With every piece home there's nobody to give it to, so the guardian wears it.
    const home = boxed('guardian');
    home.pieces[0] = [GOAL, GOAL, GOAL, GOAL];
    const worn = applyMove(home, HERO, () => 0);
    assert.deepEqual([worn.event.box?.worn, worn.state.heroes[0]?.vests, worn.state.phase], [true, 1, 'roll']);
    // The engineer: points or a vest for a piece, never anything bad.
    assert.deepEqual(HERO_BOX.engineer, ['plus', 'vest']);
    assert.deepEqual(applyMove(boxed('engineer'), HERO, () => 0).state.stats[0].points, POINTS.boxBonus);
    assert.equal(applyMove(boxed('engineer'), HERO, () => 1).state.phase, 'vest');
    // A preview leaves it closed.
    assert.deepEqual([planMove(boxed('archer'), 0, HERO, 3)?.box?.outcome, planMove(boxed('archer'), 0, HERO, 3)?.to], [undefined, 33]);
  });

  test('the dragon rider goes in the place of the first piece the dragon would take, from the track only; it slays the dragon for a king\'s prize', () => {
    const g = withHero('rider', 40, { dragon: true });
    at(g, 0, [20]);
    g.dragon = { at: cell(19), moved: 0, sixes: 0 };
    const r = applyRoll(g, 2);
    assert.deepEqual([r.event.dragon?.eaten, r.event.dragon?.saved], [[{ seat: 0, piece: HERO, from: 40 }], [{ seat: 0, piece: 0, square: 21, by: 'rider' }]]);
    assert.deepEqual([r.state.pieces[0][0], r.state.heroes[0]], [20, null]);
    const waiting = withHero('rider', HERO_START, { dragon: true });
    at(waiting, 0, [20]);
    waiting.dragon = { at: cell(19), moved: 0, sixes: 0 };
    const eaten = applyRoll(waiting, 2);
    assert.deepEqual([eaten.state.pieces[0][0], eaten.state.heroes[0]?.kind], [HANGAR, 'rider'], 'no help from the takeoff spot');
    // The dragon's blast too.
    const blast = withHero('rider', 40, { dragon: true });
    at(blast, 0, [20]);
    blast.dragon = { at: cell(19), moved: DRAGON_PATH.length - 2, sixes: 0 };
    const boom = applyRoll(blast, 2).state;
    assert.deepEqual([boom.dragonBlast?.saved, boom.pieces[0][0], boom.heroes[0]], [[{ seat: 0, piece: 0, square: 21, by: 'rider' }], 20, null]);
    const slay = withHero('rider', 40, { dragon: true });
    slay.dragon = { at: cell(43), moved: 0, sixes: 0 };
    rollFor(slay, 3);
    const plan = planMove(slay, 0, HERO, 3)!;
    assert.deepEqual(plan.points, DRAGON_PRIZE.king);
    const after = applyMove(slay, HERO).state;
    assert.deepEqual([after.dragon, after.dragonAt > after.turnNo], [null, true]);
  });

  test('only the archer knocks anyone out: the other heroes stop where pieces and heroes stand and leave them be', () => {
    for (const kind of ['guardian', 'frost', 'thief', 'engineer', 'rider', 'wizard'] as const) {
      const g = withHero(kind, 30);
      at(g, 1, [blueAt(33)]);
      g.heroes[1] = { kind: 'archer', square: 33, left: 20, kills: 0, vests: 0, frozen: 0 };
      const r = applyMove(rollFor(g, 3), HERO);
      assert.deepEqual([r.event.to, r.event.captures], [33, []], kind);
      assert.ok(r.state.heroes[1], `${kind} leaves the hero there`);
      assert.notEqual(r.state.pieces[1][0], HANGAR, `${kind} leaves the piece there`);
    }
    // Nor does any but the archer and the rider slay the dragon.
    const d = withHero('frost', 40, { dragon: true });
    d.dragon = { at: cell(43), moved: 0, sixes: 0 };
    assert.equal(planMove(d, 0, HERO, 3)!.dragon, undefined);
  });

  test('the wizard charms the pieces where it stops, but kings: for five rounds they go round the track as its player\'s', () => {
    const g = withHero('wizard', 30, { kings: true });
    at(g, 1, [blueAt(33), blueAt(33), blueAt(38)]);
    const r = applyMove(rollFor(g, 3), HERO);
    assert.deepEqual(r.event.hero?.charmed, [{ seat: 1, piece: 1, from: blueAt(33) }]);
    assert.deepEqual(r.event.captures, [], 'the king it leaves alone');
    assert.deepEqual(r.state.charmed, [{ seat: 1, piece: 1, by: 0, until: g.turnNo + 2 * CHARM_ROUNDS }], 'five rounds of two players from now');
    assert.deepEqual([r.state.pieces[1][0], r.state.pieces[1][1]], [blueAt(33), ABSOLUTE + 33], 'where it stands, on the absolute square');
    // Blue can't move it.
    assert.deepEqual(legalPieces(r.state, 1, 5), [0, 2]);
    // Yellow can, and it knocks out its own colour's pieces.
    const yellow = rollFor(structuredClone(r.state), 5);
    const move = charmMove(1, 1);
    assert.ok(yellow.movable.includes(move));
    const m = applyMove(yellow, move);
    assert.deepEqual([m.event.charm, m.event.to, m.event.captures.map((c) => [c.seat, c.piece])], [{ seat: 1, piece: 1 }, ABSOLUTE + 38, [[1, 2]]]);
    assert.deepEqual([m.state.pieces[1][2], m.state.stats[0].points - yellow.stats[0].points], [HANGAR, m.event.points]);
    // Its own colour can knock it out; its charmer's pieces can't.
    const blue = structuredClone(m.state);
    at(blue, 1, [blueAt(35), ABSOLUTE + 38]);
    Object.assign(blue, { turn: 1, phase: 'move', dice: 3, movable: [0] });
    const hit = applyMove(blue, 0);
    assert.deepEqual([hit.event.captures.map((c) => [c.seat, c.piece]), hit.state.pieces[1][1], hit.state.charmed], [[[1, 1]], HANGAR, []]);
    const mine = structuredClone(m.state);
    at(mine, 0, [sameSquare(1, blueAt(35), 0)]);
    Object.assign(mine, { turn: 0, phase: 'move', dice: 3, movable: [0] });
    assert.deepEqual(applyMove(mine, 0).event.captures, []);
    // It goes past its own home column, round the track.
    const edge = structuredClone(m.state);
    const arrow = trackIndex(1, TRACK_LAST);
    edge.pieces[1][1] = ABSOLUTE + ((arrow - 1 + 52) % 52);
    const round = planMove(edge, 0, move, 4)!;
    assert.deepEqual(round.path.map((p) => p.pos - ABSOLUTE), [1, 2, 3, 4].map((k) => (arrow - 1 + k) % 52));
    // Its spell runs out, and it's blue's again where it stands; past its turn home, from its first square.
    const end = structuredClone(m.state);
    end.pieces[1][0] = HANGAR;
    end.charmed[0].until = end.turnNo + 1;
    const freed = applyRoll(end, 3).state;
    assert.deepEqual([freed.charmed, freed.turn, freed.pieces[1][1]], [[], 0, blueAt(38)]);
    const past = structuredClone(end);
    past.pieces[1][1] = ABSOLUTE + ((arrow + 1) % 52);
    past.charmed[0].until = past.turnNo + 1;
    assert.equal(applyRoll(past, 3).state.pieces[1][1], TRACK_FIRST);
  });

  test("death knocks out kings only; each sends one of its colour's pieces back from the centre and takes its points", () => {
    const g = withHero('death', 30, { kings: true });
    at(g, 1, [blueAt(33), blueAt(33), GOAL, GOAL]);
    g.stats[1].points = 50;
    g.stats[1].home = 2;
    const r = applyMove(rollFor(g, 3), HERO);
    assert.deepEqual(r.event.captures.map((c) => [c.seat, c.piece]), [[1, 0]], 'the king, not the piece beside it');
    assert.deepEqual(r.event.hero?.raised, [{ seat: 1, piece: 3, points: POINTS.home, lost: POINTS.home }]);
    assert.deepEqual([r.state.pieces[1], r.state.stats[1].home, r.state.stats[1].points], [[HANGAR, blueAt(33), GOAL, HANGAR], 1, 50 - POINTS.home]);
    assert.equal(r.state.stats[0].points, r.event.captures[0].points + POINTS.home);
    // Any other piece it leaves alone.
    const plain = withHero('death', 30, { kings: true });
    at(plain, 1, [blueAt(10), blueAt(33), GOAL]);
    const p = applyMove(rollFor(plain, 3), HERO);
    assert.deepEqual([p.event.captures, p.event.hero?.raised, p.state.pieces[1][1]], [[], [], blueAt(33)]);
    // Heroes it knocks out too, but not the piece beside one.
    const hero = withHero('death', 30, { kings: true });
    at(hero, 1, [blueAt(10), blueAt(33)]);
    hero.heroes[1] = { kind: 'frost', square: 33, left: 20, kills: 0, vests: 0, frozen: 0 };
    const h = applyMove(rollFor(hero, 3), HERO);
    assert.deepEqual([h.event.captures.map((c) => [c.seat, c.piece, c.points]), h.state.heroes[1], h.state.pieces[1][1]], [[[1, HERO, HERO_KILL]], null, blueAt(33)]);
  });

  test('the healer brings back the first of its pieces knocked out, on its own square, once a life', () => {
    // Yellow's square p is absolute square p + 1: the healer on 20 stands on yellow's 19.
    const g = withHero('healer', 20);
    at(g, 0, [30, 35]);
    at(g, 1, [blueAt(29)]);
    Object.assign(g, { turn: 1, phase: 'move', dice: 2, movable: [0] });
    const r = applyMove(g, 0);
    assert.equal(r.event.captures.length, 1, 'knocked out, and blue scores for it');
    assert.deepEqual([r.state.pieces[0][0], r.state.stats[0].lost, r.state.heroes[0]?.used], [19, 1, true], 'back on the healer\'s square');
    assert.deepEqual(r.state.heal, { n: 1, seat: 0, piece: 0, to: 19 });
    // The second one goes home as usual.
    const again = r.state;
    at(again, 1, [blueAt(34)]);
    Object.assign(again, { turn: 1, phase: 'move', dice: 2, movable: [0] });
    assert.equal(applyMove(again, 0).state.pieces[0][1], HANGAR);
    // A bomb counts too.
    const boom = withHero('healer', 20);
    at(boom, 0, [30]);
    boom.bombs = [{ square: 34, owner: 1 }];
    rollFor(boom, 3);
    assert.equal(applyMove(boom, 0).state.pieces[0][0], 19);
  });

  test('the jester turns round the pieces of other colours near where it stops: they go backwards for two of their turns', () => {
    const g = withHero('jester', 20);
    at(g, 1, [blueAt(21), blueAt(24), blueAt(25)]);
    const r = applyMove(rollFor(g, 2), HERO);
    assert.deepEqual(r.event.hero?.jested, [{ seat: 1, piece: 0 }, { seat: 1, piece: 1 }], 'two squares either side, not three');
    let b = r.state;
    assert.deepEqual([b.turn, b.reversed[1]], [1, [2, 2, 0, 0]]);
    Object.assign(b, { phase: 'move', dice: 3, movable: legalPieces(b, 1, 3) });
    const back = planMove(b, 1, 0, 3)!;
    assert.deepEqual(back.path.map((p) => p.pos), [blueAt(21) - 1, blueAt(21) - 2, blueAt(21) - 3], 'backwards');
    assert.deepEqual([back.jumped, back.flew], [false, false]);
    assert.equal(planMove(b, 1, 2, 3)!.path[0].pos, blueAt(25) + 1, 'the one out of reach goes on as ever');
    b = applyMove(b, 0).state;
    assert.equal(b.reversed[1][1], 1, 'a turn of theirs gone');
    // It never goes back past its first square.
    const edge = withHero('jester', 20);
    at(edge, 1, [2]);
    edge.reversed[1][0] = 1;
    assert.equal(planMove(edge, 1, 0, 5)!.to, 1);
    edge.pieces[1][0] = 1;
    assert.equal(planMove(edge, 1, 0, 5), null);
  });

  test('the trickster lets its player swap one of their pieces with any other colour\'s, before a roll, once a life', () => {
    // Yellow's 19 is a square blue passed long ago: sending blue's piece there costs blue as much as yellow gains.
    const g = withHero('trickster', 40);
    at(g, 0, [19, 52]);
    at(g, 1, [blueAt(31), HANGAR]);
    Object.assign(g, { turn: 0, phase: 'roll' });
    assert.deepEqual(trickOptions(g), [0], 'a piece on the track; not one in its home column');
    assert.deepEqual(trickTargets(g, 0), [{ seat: 1, piece: 0 }]);
    assert.deepEqual(chooseTrick(g), { piece: 0, other: { seat: 1, piece: 0 } }, 'a bot takes a swap that pays');
    const t = applyTrick(g, 0, { seat: 1, piece: 0 });
    assert.deepEqual([t.state.pieces[0][0], t.state.pieces[1][0]], [30, blueAt(20)], 'each where the other was');
    assert.deepEqual([t.state.heroes[0]?.used, t.state.phase, t.state.turn], [true, 'roll', 0], 'then they roll');
    assert.deepEqual(t.event, { type: 'trick', seat: 0, piece: 0, from: 19, to: 30, other: { seat: 1, piece: 0, from: blueAt(31), to: blueAt(20) } });
    // Once a life.
    assert.deepEqual(trickOptions(t.state), []);
    assert.throws(() => applyTrick(t.state, 0, { seat: 1, piece: 0 }), /cannot swap/);
    // Only before the roll, and only on the player's own turn.
    assert.deepEqual(trickOptions(applyRoll(structuredClone(g), 3).state), []);
    assert.throws(() => applyTrick(g, 0, { seat: 1, piece: 1 }), /cannot swap/, 'not with a piece in its hangar');
  });

  test("a player with every piece home isn't out: they take turns and play their heroes", () => {
    let g = at(game([0, 1, 2], { heroes: true }), 0, [GOAL, GOAL, GOAL, GOAL - 1]);
    g.heroTeams = TEAMS.map((t) => [...t]);
    Object.assign(g, { phase: 'move', dice: 1, movable: [3] });
    g = applyMove(g, 3).state;
    assert.deepEqual([g.ranking, g.turn], [[0], 1]);
    g = applyRoll(applyRoll(g, 3).state, 3).state;
    assert.equal(g.turn, 0, 'still taking turns');
    const pass = applyRoll(g, 3);
    assert.deepEqual([pass.event.outcome, pass.event.stuck], ['pass', undefined]);
    g = applyRoll(g, 6).state;
    assert.deepEqual(g.movable, [LAUNCH, LAUNCH + 1, LAUNCH + 2, LAUNCH + 3]);
    g = applyMove(g, LAUNCH).state;
    g = applyRoll(g, 4).state;
    assert.deepEqual(g.movable, [HERO], 'forward only, off the takeoff spot');
    g = applyMove(g, HERO).state;
    assert.equal(g.turn, 1);
    assert.equal(g.ranking.length, 1, 'still home, still first');
  });
});

describe('unplayable rolls', () => {
  test('an unplayable roll is not held, bots or not', () => {
    const { event } = applyRoll(game([0, 1]), 3);
    assert.equal(eventDuration(event), ROLL_MS);
  });
});

describe('defaults', () => {
  test('a new game launches on a 5 or a 6, with the hard dice', () => {
    assert.deepEqual([DEFAULT_RULES.launchOn, DEFAULT_RULES.difficulty], ['fiveSix', 'hard']);
    assert.ok(canLaunch(DEFAULT_RULES, 5) && canLaunch(DEFAULT_RULES, 6) && !canLaunch(DEFAULT_RULES, 4));
  });
});

describe('the end of the game', () => {
  test('20 rounds after the second player brings every piece home, the game ends, the rest ranked by how far they came', () => {
    let g = game([0, 1, 2, 3]);
    at(g, 0, [GOAL, GOAL, GOAL, GOAL]);
    g.ranking = [0];
    at(g, 1, [GOAL, GOAL, GOAL, GOAL - 1]);
    // The other two can't move with a 3: seat 2 has a piece home, seat 3 none.
    at(g, 2, [GOAL]);
    at(g, 3, []);
    Object.assign(g, { turn: 1, phase: 'move', dice: 1, movable: [3] });
    const second = applyMove(g, 3);
    assert.equal(ENDGAME_ROUNDS, 20);
    // Seats 0 and 1 are home and have no heroes, so two players take turns: 20 rounds are 40 turns.
    assert.deepEqual([second.state.ranking, second.state.endsAt, second.state.phase], [[0, 1], g.turnNo + ENDGAME_ROUNDS * 2, 'roll']);
    g = second.state;
    while (g.phase !== 'over' && g.turnNo < second.state.endsAt! + 5) g = applyRoll(g, 3).state;
    assert.deepEqual([g.phase, g.turnNo, g.ranking], ['over', second.state.endsAt, [0, 1, 2, 3]]);
    assert.equal(g.standings.length, 4);
    // With playing until the first one home, it ends at once as before.
    const first = game([0, 1, 2], { playUntil: 'winner' });
    at(first, 0, [GOAL, GOAL, GOAL, GOAL - 1]);
    Object.assign(first, { phase: 'move', dice: 1, movable: [3] });
    assert.deepEqual([applyMove(first, 3).state.phase, applyMove(first, 3).state.endsAt], ['over', null]);
  });
});

