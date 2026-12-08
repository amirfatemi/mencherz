import type { CSSProperties } from 'react';
import { COLOR_HEX, PIECES_PER_SEAT, type Seat } from '../../../shared/board.ts';
import { BOT_ICONS, BOT_NAMES, BOT_STYLES, DRAGON_NAME, type SeatView } from '../../../shared/protocol.ts';
import { DRAGON_PATH, DRAGON_PRIZE, ZOMBIE_KILL, roundsUntil, type GameEvent, type GameState } from '../../../shared/rules.ts';
import { EARLY_UNTIL, KING, LATE_FROM, POINTS, REVENGE, killStreakBonus } from '../../../shared/scoring.ts';
import { describe, seatName } from '../events.ts';
import { LinkDot } from './LinkDot.tsx';

export const MEDALS = ['🥇', '🥈', '🥉', '4th'];
const ordinal = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;

interface Props {
  game: GameState;
  seats: SeatView[];
  events: GameEvent[];
  mySeat: number;
  over: boolean;
  userId: number;
  spectators: number;
  /** Time played so far, already formatted. */
  played: string;
}

/** Small marks after a name: computer, played at someone's device, away, wearing a vest. */
function Marks({ s, vests, userId }: { s: SeatView; vests: number; userId: number }) {
  return (
    <>
      {s.kind === 'bot' && (
        <span className="mark" title={s.left ? 'Left the game — a computer plays' : s.persona ? `${BOT_NAMES[s.persona]}, ${BOT_STYLES[s.persona]} · ${s.botLevel}` : `Computer · ${s.botLevel}`}>
          {!s.left && s.persona ? BOT_ICONS[s.persona] : '🤖'}
        </span>
      )}
      {s.kind === 'human' && s.controllerId !== undefined && (
        <span className="mark" title={s.controllerId === userId ? 'Plays on this device' : `Plays on ${s.controllerName}'s device`}>
          📱
        </span>
      )}
      {vests > 0 && (
        <span className="mark" title="Vests on their pieces: each stops that piece's next bomb">
          🦺{vests > 1 ? `×${vests}` : ''}
        </span>
      )}
    </>
  );
}

export function Scoreboard({ game, seats, events, mySeat, over, userId, spectators, played }: Props) {
  const rows: Seat[] =
    over && game.standings.length
      ? game.standings
      : [...game.active].sort((a, b) => game.stats[b].points - game.stats[a].points);
  // The dragon plays as one more player: it goes in by its points and takes a place, pushing those below it down one.
  // At the end the players keep their medals, and it shows the place its points earned.
  const dragon = game.rules.dragon ? (game.dragonStats ?? { points: 0, captures: 0, slain: 0 }) : null;
  const dragonAt = dragon ? rows.findIndex((s) => game.stats[s].points < dragon.points) : -1;
  const dragonPlace = dragonAt === -1 ? rows.length + 1 : dragonAt + 1;
  const placeOf = (i: number) => (over && game.standings.length ? MEDALS[i] : i + 1 + (dragon && dragonAt !== -1 && i >= dragonAt ? 1 : 0));
  // While it's away: the rounds until it comes. It waits for the zombies to be gone too.
  const zombiesOut = (game.zombies ?? []).length > 0;
  const dragonDue = dragon && !game.dragon && !over && game.phase !== 'over' ? roundsUntil(game, game.dragonAt ?? 0) : null;
  const dragonRow = dragon && (
    <tr key="dragon" className="dragon-row" style={{ '--seat': '#e65100' } as CSSProperties}>
      <td className="place">{over && game.standings.length ? ordinal(dragonPlace) : dragonPlace}</td>
      <td className="who">
        <span className="swatch" />
        <span className="who-name" title="The dragon plays too: what it eats or blows up, and what its bombs take, scores for it">
          🐉 {DRAGON_NAME}
        </span>
        {dragonDue !== null && (
          <span
            className="dragon-due"
            title={
              zombiesOut
                ? 'Off the board: it comes in this many rounds, once the zombies are gone (one big danger at a time)'
                : 'Off the board: it comes in this many rounds'
            }
          >
            ⏳ {dragonDue > 0 ? `${dragonDue} ${dragonDue === 1 ? 'round' : 'rounds'}` : 'any moment'}
            {zombiesOut ? ' · after 🧟' : ''}
          </span>
        )}
      </td>
      <td>—</td>
      <td title="Pieces and heroes it took">{dragon.captures}</td>
      <td title="Times it was slain">{dragon.slain}</td>
      <td className="num">
        <span key={dragon.points} className="points">
          {dragon.points}
        </span>
      </td>
    </tr>
  );
  const zombies = (game.zombies ?? []).length;
  const last = events.at(-1);
  // Who just scored: the mover, and the owner of a bomb that went off.
  const gains = new Map<Seat, number>();
  if (last?.type === 'move') {
    if (last.points || last.bonus) gains.set(last.seat, last.points + (last.bonus ?? 0));
    for (const hit of [last.bombed, last.box]) {
      if (hit?.points && hit.owner !== null) gains.set(hit.owner, (gains.get(hit.owner) ?? 0) + hit.points);
    }
  }

  return (
    <section className="card scoreboard">
      <div className="scoreboard-head">
        <h3>Scoreboard</h3>
        <span className="muted small">
          {game.rules.winBy === 'points' ? 'Most points wins' : 'First home wins'}
          {` · ⏱ ${played}`}
          {spectators > 0 && ` · 👀 ${spectators}`}
        </span>
      </div>
      {/* The surprise event has its own card (EventCard). */}
      {(game.dragon || zombies > 0 || game.endsAt || (game.rules.bounty && game.bounty)) && game.phase !== 'over' && (
        <div className="scoreboard-chips">
          {!!game.endsAt && (
            <span className="pill ends-pill" title="The second player has brought every piece home: the game ends after these rounds, and points decide">
              🏁 Ends in {roundsUntil(game, game.endsAt)} {roundsUntil(game, game.endsAt) === 1 ? 'round' : 'rounds'}
            </span>
          )}
          {game.dragon && (
            <span className="pill" title="Squares until it has been round the board and explodes">
              🐉 Dragon · {DRAGON_PATH.length - game.dragon.moved} squares left
            </span>
          )}
          {zombies > 0 && (
            <span className="pill" title="Zombies on the board: they go backwards with every roll, and whoever they stop on goes home and rises as another">
              🧟 {zombies} {zombies === 1 ? 'zombie' : 'zombies'}
              {game.zombies.some((z) => z.dragon) ? ' · 🐉 zombie dragon' : ''}
            </span>
          )}
          {game.rules.bounty && game.bounty && (
            <span className="pill" title="Knock out one of their pieces for this on top">
              🎯 {seatName(seats, game.bounty.seat)} +{game.bounty.value}
            </span>
          )}
        </div>
      )}
      <table>
        <thead>
          <tr>
            <th aria-label="Place">#</th>
            <th>Player</th>
            <th title="Pieces home">🏁</th>
            <th title="Hits made: opponent pieces knocked out">💥</th>
            <th title="Hits taken: own pieces knocked out">🤕</th>
            <th className="num">Points</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((seat, i) => {
            const st = game.stats[seat];
            return [
              i === dragonAt ? dragonRow : null,
              <tr
                key={seat}
                className={`${seat === game.turn && !over ? 'current' : ''}${seat === mySeat ? ' me' : ''}`}
                style={{ '--seat': COLOR_HEX[seat] } as CSSProperties}
              >
                <td className="place">{placeOf(i)}</td>
                <td className="who">
                  <span className="swatch" />
                  <LinkDot s={seats[seat]} mine={seats[seat].userId === userId || seats[seat].controllerId === userId} />
                  <span className="who-name">{seatName(seats, seat)}</span>
                  <Marks
                    s={seats[seat]}
                    vests={(game.vested?.[seat] ?? []).reduce((n, v) => n + v, 0)}
                    userId={userId}
                  />
                </td>
                <td>
                  {st.home}/{PIECES_PER_SEAT}
                </td>
                <td>{st.captures}</td>
                <td>{st.lost}</td>
                <td className="num">
                  <span key={st.points} className="points">
                    {st.points}
                  </span>
                  {gains.has(seat) && (
                    <span key={game.seq} className={`gain${gains.get(seat)! < 0 ? ' loss' : ''}`}>
                      {gains.get(seat)! < 0 ? `−${-gains.get(seat)!}` : `+${gains.get(seat)}`}
                    </span>
                  )}
                </td>
              </tr>,
            ];
          })}
          {dragonAt === -1 && dragonRow}
        </tbody>
      </table>
      <p className="score-key">🏁 pieces home · 💥 hits made · 🤕 hits taken</p>
      <p className="last-move" style={last ? ({ '--seat': COLOR_HEX[last.seat] } as CSSProperties) : undefined}>
        {last ? describe(last, seats) : `${seatName(seats, game.turn)} goes first.`}
      </p>
      <details className="points-legend">
        <summary>How points work</summary>
        <ul>
          <li>
            🏁 A piece reaches the centre: <b>+{POINTS.home}</b>
          </li>
          <li>
            🏆 First to bring all four home: <b>+{POINTS.firstHome}</b>
          </li>
          <li>
            💥 Knock out a piece in the first half of its route (squares 1–{EARLY_UNTIL}): <b>+{POINTS.captureEarly}</b>
          </li>
          <li>
            💥 …further along (squares {EARLY_UNTIL + 1}–{LATE_FROM - 1}): <b>+{POINTS.captureMid}</b>
          </li>
          <li>
            💥 …in the last 15% before its home column: <b>+{POINTS.captureLate}</b>
          </li>
          <li>
            ✈ Fly over a piece in its home column (only the player opposite can): <b>+{POINTS.captureHomeColumn}</b>
          </li>
          <li>💣 Someone lands on your bomb, or on the bomb in your magic box: the same as knocking that piece out</li>
          <li>
            ⚔️ Revenge: knocking out whoever last knocked out one of yours counts <b>×{REVENGE}</b>
          </li>
          <li>
            💀 A piece's second knock-out since it left the hangar (double kill) counts <b>×{killStreakBonus(2)}</b>, its third and later{' '}
            <b>×{killStreakBonus(3)}</b>
          </li>
          {game.rules.kings && (
            <li>
              👑 Knocking out a king: <b>×{KING}</b>
            </li>
          )}
          <li>No single knock-out is worth more than {POINTS.firstHome}</li>
          <li>
            🎁 A magic box with points: <b>+{POINTS.boxBonus}</b> or <b>−{POINTS.boxPenalty}</b>
          </li>
          <li>
            🧟 Knock out a zombie, or blow one up with your bomb: <b>+{ZOMBIE_KILL}</b>; the zombie dragon: <b>+{DRAGON_PRIZE.king}</b> with a king, <b>+{DRAGON_PRIZE.piece}</b>{' '}
            with any other piece
          </li>
        </ul>
      </details>
    </section>
  );
}
