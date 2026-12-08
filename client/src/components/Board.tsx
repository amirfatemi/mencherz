import { memo, useEffect, useMemo, useState } from 'react';
import {
  BOARD_SIZE,
  CENTER,
  COLOR_DARK,
  COLOR_HEX,
  COLOR_LIGHT,
  FLIGHT_CROSSES,
  FLIGHT_DISTANCE,
  FLIGHT_FROM,
  FLIGHT_TO,
  GOAL,
  GOAL_TRIANGLES,
  HANGAR,
  HANGARS,
  HANGAR_CENTERS,
  HANGAR_SLOTS,
  HOME,
  HOME_FIRST,
  SEATS,
  TAKEOFF,
  TAKEOFF_SQUARES,
  TRACK,
  TRACK_LAST,
  isOnTrack,
  piecePoint,
  flightCrossedSeat,
  rotatePoint,
  rotateShape,
  squarePoint,
  trackColor,
  trackIndex,
  type Point,
  type Seat,
  type Shape,
} from '../../../shared/board.ts';
import { BOT_ICONS, botName, type SeatView } from '../../../shared/protocol.ts';
import { REACTION_BY_ID } from '../../../shared/reactions.ts';
import { POINTS } from '../../../shared/scoring.ts';
import {
  BRIDGE_SPAN,
  DRAGON_PATH,
  DRAGON_EVERY_ROUNDS,
  DRAGON_PRIZE,
  GUARD_REACH,
  CHARM,
  HERO,
  HERO_BACK,
  HERO_START,
  KING_PIECE,
  LAUNCH,
  SUPER_BOMB_REACH,
  ZOMBIE_KILL,
  asSeen,
  charmMove,
  charmedBy,
  heroRestLeft,
  trickTargets,
  isKing,
  planMove,
  ambushStart,
  type Bomb,
  type BridgeKind,
  type GameState,
  type Placeable,
} from '../../../shared/rules.ts';
import { shade } from '../color.ts';
import { LINK_COLOR, seatLink, useSocketLive } from './LinkDot.tsx';
import { BOARD_PX, CELL, dragonPoint, heading, movePoint, restHeading, toPx } from '../geometry.ts';
import type { ActiveReaction, AnimFrame, Countdown, Popup } from '../useRoomStream.ts';
import { PLANE_PATH, Piece, PieceDefs, type PieceStyle } from './Piece.tsx';
import { ReactionArt } from './Reaction.tsx';
import { HeroBench, HeroDefs, HeroMedal, HeroToken } from './HeroArt.tsx';
import { HERO_LOOK } from '../heroes.ts';

const PIECE_SIZE = CELL * 0.42;
/** Without hover, the first tap on a piece shows its move and the second makes it. */
export const TOUCH = typeof matchMedia === 'function' && !matchMedia('(hover: hover)').matches;
const SPOT_R = CELL * 0.34;
const px = (p: Point) => ({ x: p.x * CELL, y: p.y * CELL });

function ShapeEl({ s, fill, stroke, strokeWidth = 1.5, inset = 0, rx = 7 }: { s: Shape; fill: string; stroke?: string; strokeWidth?: number; inset?: number; rx?: number }) {
  if (s.kind === 'rect') {
    return (
      <rect
        x={s.x0 * CELL + inset}
        y={s.y0 * CELL + inset}
        width={(s.x1 - s.x0) * CELL - inset * 2}
        height={(s.y1 - s.y0) * CELL - inset * 2}
        rx={rx}
        fill={fill}
        stroke={stroke}
        strokeWidth={strokeWidth}
      />
    );
  }
  return (
    <polygon
      points={s.pts.map((p) => `${p.x * CELL},${p.y * CELL}`).join(' ')}
      fill={fill}
      stroke={stroke}
      strokeWidth={strokeWidth}
      strokeLinejoin="round"
    />
  );
}

function Spot({ at, r = SPOT_R }: { at: Point; r?: number }) {
  const p = px(at);
  return <circle cx={p.x} cy={p.y} r={r} fill="url(#spot)" stroke="rgba(0,0,0,0.14)" strokeWidth={1} />;
}

function Chevron({ at, angle, color, size = 6, width = 2.6 }: { at: Point; angle: number; color: string; size?: number; width?: number }) {
  const p = px(at);
  return (
    <path
      d={`M${-size} ${size * 0.45}L0 ${-size * 0.55}L${size} ${size * 0.45}`}
      transform={`translate(${p.x} ${p.y}) rotate(${angle})`}
      fill="none"
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

function Defs() {
  return (
    <defs>
      <radialGradient id="spot" cx="0.4" cy="0.35" r="0.7">
        <stop offset="0" stopColor="#ffffff" />
        <stop offset="0.7" stopColor="#f6f6f6" />
        <stop offset="1" stopColor="#dedede" />
      </radialGradient>
      <radialGradient id="hub" cx="0.4" cy="0.35" r="0.75">
        <stop offset="0" stopColor="#ffffff" />
        <stop offset="1" stopColor="#e3e3e3" />
      </radialGradient>
      {COLOR_HEX.map((c, s) => (
        <g key={s}>
          <linearGradient id={`sq-${s}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={shade(c, 0.28)} />
            <stop offset="0.55" stopColor={c} />
            <stop offset="1" stopColor={shade(c, -0.12)} />
          </linearGradient>
          <linearGradient id={`hangar-${s}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={shade(c, 0.22)} />
            <stop offset="1" stopColor={shade(c, -0.14)} />
          </linearGradient>
          <linearGradient id={`panel-${s}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={shade(c, 0.42)} />
            <stop offset="1" stopColor={shade(c, 0.6)} />
          </linearGradient>
        </g>
      ))}
      <filter id="lift" x="-10%" y="-10%" width="120%" height="125%">
        <feDropShadow dx="0" dy="1.6" stdDeviation="1.1" floodColor="#5a4320" floodOpacity="0.28" />
      </filter>
      <linearGradient id="box-body" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#b388ff" />
        <stop offset="1" stopColor="#7c4dff" />
      </linearGradient>
      <linearGradient id="box-lid" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#d1c4e9" />
        <stop offset="1" stopColor="#9575cd" />
      </linearGradient>
      <radialGradient id="dragon-bg" cx="0.4" cy="0.35" r="0.75">
        <stop offset="0" stopColor="#fff3e0" />
        <stop offset="1" stopColor="#ffb74d" />
      </radialGradient>
      <radialGradient id="zombie-bg" cx="0.4" cy="0.35" r="0.75">
        <stop offset="0" stopColor="#f1f8e9" />
        <stop offset="1" stopColor="#9ccc65" />
      </radialGradient>
      <linearGradient id="power-sq" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#7e57c2" />
        <stop offset="0.55" stopColor="#4a2a9e" />
        <stop offset="1" stopColor="#2b1666" />
      </linearGradient>
      <radialGradient id="bomb-body" cx="0.35" cy="0.3" r="0.8">
        <stop offset="0" stopColor="#6b6b6b" />
        <stop offset="0.45" stopColor="#2b2b2b" />
        <stop offset="1" stopColor="#080808" />
      </radialGradient>
      <filter id="piece-shadow" x="-50%" y="-50%" width="200%" height="200%">
        <feDropShadow dx="0" dy="1.5" stdDeviation="1.2" floodOpacity="0.32" />
      </filter>
      <PieceDefs />
      <HeroDefs />
    </defs>
  );
}

/**
 * A seat's flight line in pixels. It runs straight through the middle of the home square it crosses, where a
 * flight knocks a piece out, rather than between the two corner spots, which sit a little off that square's centre.
 */
function flightLine(s: Seat, rot: number): { a: Point; b: Point } {
  const from = rotatePoint(TRACK[trackIndex(s, FLIGHT_FROM)].spot, rot);
  const to = rotatePoint(TRACK[trackIndex(s, FLIGHT_TO)].spot, rot);
  const len = Math.hypot(to.x - from.x, to.y - from.y);
  const ux = (to.x - from.x) / len;
  const uy = (to.y - from.y) / len;
  const hit = px(rotatePoint(HOME[flightCrossedSeat(s)][FLIGHT_CROSSES - HOME_FIRST].spot, rot));
  const along = (p: Point) => (p.x * CELL - hit.x) * ux + (p.y * CELL - hit.y) * uy;
  return { a: { x: hit.x + ux * along(from), y: hit.y + uy * along(from) }, b: { x: hit.x + ux * along(to), y: hit.y + uy * along(to) } };
}

/** The printed board, drawn already rotated so the light always comes from the top. */
const BoardBase = memo(function BoardBase({ rot, active, turn }: { rot: number; active: Seat[]; turn: Seat | null }) {
  const R = (p: Point) => rotatePoint(p, rot);
  const RS = (s: Shape) => rotateShape(s, rot);
  const center = RS(CENTER);
  const mid = BOARD_PX / 2;

  return (
    <g>
      <rect width={BOARD_PX} height={BOARD_PX} rx={22} fill="#f6eedd" />
      <rect x={3} y={3} width={BOARD_PX - 6} height={BOARD_PX - 6} rx={20} fill="none" stroke="#e4d5b6" strokeWidth={2} />

      {SEATS.map((s) => {
        const h = RS(HANGARS[s]);
        if (h.kind !== 'rect') return null;
        const on = active.includes(s);
        return (
          <g key={s} opacity={on ? 1 : 0.45}>
            {turn === s && <ShapeEl s={h} fill="none" stroke={COLOR_HEX[s]} strokeWidth={10} inset={2} rx={20} />}
            <g filter="url(#lift)">
              <ShapeEl s={h} fill={`url(#hangar-${s})`} stroke={COLOR_DARK[s]} strokeWidth={2} inset={CELL * 0.06} rx={18} />
            </g>
            <ShapeEl s={h} fill={`url(#panel-${s})`} stroke={shade(COLOR_DARK[s], 0.2)} strokeWidth={1.5} inset={CELL * 0.5} rx={12} />
            {HANGAR_SLOTS[s].map((slot, j) => {
              const p = px(R(slot));
              return <circle key={j} cx={p.x} cy={p.y} r={CELL * 0.4} fill="rgba(255,255,255,0.45)" stroke="#fff" strokeWidth={2.5} />;
            })}
            {turn === s && <ShapeEl s={h} fill="none" stroke="#fff" strokeWidth={3} inset={CELL * 0.06} rx={18} />}
          </g>
        );
      })}

      <g filter="url(#lift)">
        {TRACK.map((sq, i) => (
          <ShapeEl key={i} s={RS(sq.shape)} fill={`url(#sq-${trackColor(i)})`} stroke={shade(COLOR_DARK[trackColor(i)], -0.1)} strokeWidth={1.2} inset={0.6} />
        ))}
        {SEATS.map((s) =>
          HOME[s].map((sq, k) => (
            <ShapeEl key={`${s}-${k}`} s={RS(sq.shape)} fill={`url(#sq-${s})`} stroke={shade(COLOR_DARK[s], -0.1)} strokeWidth={1.2} inset={0.6} />
          )),
        )}
        {SEATS.map((s) => (
          <ShapeEl key={s} s={RS(TAKEOFF_SQUARES[s].shape)} fill={shade(COLOR_LIGHT[s], 0.45)} stroke={shade(COLOR_HEX[s], 0.2)} strokeWidth={1.2} inset={0.6} />
        ))}
        {center.kind === 'rect' &&
          SEATS.map((s) => (
            <polygon
              key={s}
              points={GOAL_TRIANGLES[s].map((p) => `${R(p).x * CELL},${R(p).y * CELL}`).join(' ')}
              fill={`url(#sq-${s})`}
              stroke="#fff"
              strokeWidth={2.5}
              strokeLinejoin="round"
            />
          ))}
      </g>

      {TRACK.map((sq, i) => (
        <Spot key={i} at={R(sq.spot)} r={sq.shape.kind === 'tri' ? SPOT_R * 0.9 : SPOT_R} />
      ))}
      {SEATS.map((s) => HOME[s].map((sq, k) => <Spot key={`${s}-${k}`} at={R(sq.spot)} r={SPOT_R * 0.88} />))}
      <circle cx={mid} cy={mid} r={CELL * 0.55} fill="url(#hub)" stroke="rgba(0,0,0,0.12)" strokeWidth={1.5} filter="url(#lift)" />

      {SEATS.map((s) => {
        const takeoff = R(TAKEOFF_SQUARES[s].spot);
        const first = R(TRACK[trackIndex(s, 1)].spot);
        const tip = R(TRACK[trackIndex(s, TRACK_LAST)].spot);
        const h1 = R(HOME[s][0].spot);
        const from = R(TRACK[trackIndex(s, FLIGHT_FROM)].spot);
        const to = R(TRACK[trackIndex(s, FLIGHT_TO)].spot);
        const plane = px(from);
        const { a, b } = flightLine(s, rot);
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const ux = (b.x - a.x) / len;
        const uy = (b.y - a.y) / len;
        const trim = CELL * 0.5;
        const fly = heading(from, to);
        const t = px(takeoff);
        return (
          <g key={s}>
            <circle cx={t.x} cy={t.y} r={SPOT_R * 0.95} fill="#fff" stroke={COLOR_HEX[s]} strokeWidth={2.5} strokeDasharray="4 3" />
            <Chevron at={takeoff} angle={heading(takeoff, first)} color={COLOR_HEX[s]} size={5} />
            <Chevron at={tip} angle={heading(tip, h1)} color={COLOR_HEX[s]} size={6.5} width={3} />
            <g className="flight-line">
              <line
                x1={a.x + ux * trim}
                y1={a.y + uy * trim}
                x2={b.x - ux * trim}
                y2={b.y - uy * trim}
                stroke={COLOR_HEX[s]}
                strokeWidth={3}
                strokeDasharray="2 7"
                strokeLinecap="round"
                opacity={0.9}
              />
              {[0.3, 0.5, 0.7].map((f) => (
                <Chevron key={f} at={{ x: (a.x + (b.x - a.x) * f) / CELL, y: (a.y + (b.y - a.y) * f) / CELL }} angle={fly} color={COLOR_DARK[s]} size={4.5} width={2.4} />
              ))}
              <path d={PLANE_PATH} transform={`translate(${plane.x} ${plane.y}) rotate(${fly}) scale(${CELL * 0.22})`} fill={COLOR_DARK[s]} />
            </g>
          </g>
        );
      })}
    </g>
  );
});

/** A twelve-pointed burst of outer radius r. */
const burst = (r: number) =>
  `M${Array.from({ length: 24 }, (_, i) => {
    const a = (i * Math.PI) / 12;
    const k = i % 2 ? r * 0.72 : r;
    return `${(Math.sin(a) * k).toFixed(1)} ${(-Math.cos(a) * k).toFixed(1)}`;
  }).join('L')}Z`;

/** A cartoon bomb, ringed in its owner's colour (the dragon's in dark red). A super bomb is bigger, on a jagged red burst. */
function BombIcon({ x, y, owner, ghost, big }: { x: number; y: number; owner: Seat | null; ghost?: boolean; big?: boolean }) {
  const r = CELL * (big ? 0.31 : 0.27);
  return (
    <g className={`bomb${big ? ' super' : ''}${ghost ? ' ghost' : ''}`} transform={`translate(${x} ${y})`} pointerEvents="none">
      {owner === null && <title>The dragon's bomb: whoever lands on it goes back to the hangar, and nobody scores</title>}
      <g className="bomb-body">
        {big && <path d={burst(r * 1.75)} fill="#ff5722" stroke="#bf360c" strokeWidth={1.5} strokeLinejoin="round" />}
        <circle r={r + 3} fill={owner === null ? '#ffccbc' : '#fff'} stroke={owner === null ? '#bf360c' : COLOR_HEX[owner]} strokeWidth={3} />
        <rect x={-r * 0.32} y={-r * 1.18} width={r * 0.64} height={r * 0.4} rx={1.5} fill="#444" />
        <circle r={r} fill="url(#bomb-body)" />
        <ellipse cx={-r * 0.35} cy={-r * 0.38} rx={r * 0.3} ry={r * 0.2} fill="rgba(255,255,255,0.5)" />
        <path d={`M0 ${-r * 1.15} q${r * 0.3} ${-r * 0.55} ${r * 0.85} ${-r * 0.45}`} fill="none" stroke="#a1887f" strokeWidth={2} strokeLinecap="round" />
        <circle className="bomb-spark" cx={r * 0.85} cy={-r * 1.6} r={3} fill="#ffca28" stroke="#ff6f00" strokeWidth={1} />
      </g>
    </g>
  );
}

/** A wrapped present with a question mark: its owner's colour on the ribbon. */
function BoxIcon({ x, y, owner, ghost }: { x: number; y: number; owner: Seat; ghost?: boolean }) {
  const w = CELL * 0.5;
  const c = COLOR_HEX[owner];
  return (
    <g className={ghost ? 'magic-box ghost' : 'magic-box'} transform={`translate(${x} ${y})`} pointerEvents="none">
      <g className="magic-box-body">
        <rect x={-w / 2} y={-w * 0.32} width={w} height={w * 0.78} rx={3} fill="url(#box-body)" stroke="#5e35b1" strokeWidth={1.5} />
        <rect x={-w * 0.58} y={-w * 0.52} width={w * 1.16} height={w * 0.3} rx={3} fill="url(#box-lid)" stroke="#5e35b1" strokeWidth={1.5} />
        <rect x={-w * 0.1} y={-w * 0.52} width={w * 0.2} height={w * 0.98} fill={c} />
        <path d={`M0 ${-w * 0.52} c${-w * 0.35} ${-w * 0.45} ${-w * 0.55} ${-w * 0.05} 0 0 c${w * 0.55} ${-w * 0.05} ${w * 0.35} ${-w * 0.45} 0 0`} fill="none" stroke={c} strokeWidth={3} strokeLinejoin="round" />
        <text y={w * 0.32} className="magic-box-mark" textAnchor="middle">
          ?
        </text>
      </g>
    </g>
  );
}

/** A four-pointed sparkle of radius r. */
const sparkle = (r: number) => {
  const k = r * 0.2;
  return `M0 ${-r}Q${k} ${-k} ${r} 0Q${k} ${k} 0 ${r}Q${-k} ${k} ${-r} 0Q${-k} ${-k} 0 ${-r}Z`;
};

/**
 * A power square: repainted in no seat's colour, since nobody jumps from it, with a gold sparkle where the
 * spot was and the rounds left before it moves.
 */
function PowerSquare({ square, rounds }: { square: number; rounds: number }) {
  const sq = TRACK[square];
  const c = px(sq.spot);
  const r = CELL * (sq.shape.kind === 'tri' ? 0.3 : 0.36);
  return (
    <g className="power-square">
      <title>{`Power square — moves ${rounds === 1 ? 'after this round' : `in ${rounds} rounds`}`}</title>
      <g className="power-square-body">
        <ShapeEl s={sq.shape} fill="url(#power-sq)" stroke="#ffca28" strokeWidth={2.5} inset={1.2} />
        <g transform={`translate(${c.x} ${c.y})`}>
          <path className="power-glow" d={sparkle(r * 1.25)} />
          <path className="power-star" d={sparkle(r)} />
          <g className="power-rounds" transform={`translate(${r * 0.95} ${-r * 0.95})`}>
            <circle r={CELL * 0.17} />
            <text textAnchor="middle" dy="0.35em" fontSize={CELL * 0.24}>
              {rounds}
            </text>
          </g>
        </g>
      </g>
    </g>
  );
}

/**
 * A bridge, marked only at its two ends so the board stays clear: its icon in a solid ring where it starts,
 * and smaller in a dashed ring where it puts a piece down.
 */
function BridgeMarks({ from, kind, ghost }: { from: number; kind: BridgeKind; ghost?: boolean }) {
  const a = px(TRACK[from].spot);
  const b = px(TRACK[(from + BRIDGE_SPAN[kind] + TRACK.length) % TRACK.length].spot);
  const icon = kind === 'heaven' ? '🌈' : '🔥';
  return (
    <g className={`bridge ${kind}${ghost ? ' ghost' : ''}`} pointerEvents="none">
      <circle className="bridge-end" cx={b.x} cy={b.y} r={CELL * 0.3} />
      <text x={b.x} y={b.y} className="bridge-end-icon" textAnchor="middle" dominantBaseline="central">
        {icon}
      </text>
      <circle className="bridge-start" cx={a.x} cy={a.y} r={CELL * 0.32} />
      <text x={a.x} y={a.y} textAnchor="middle" dominantBaseline="central">
        {icon}
      </text>
    </g>
  );
}

const shield = (r: number) => `M0 ${-r}L${r} ${-r * 0.62}V${r * 0.12}Q${r} ${r * 0.85} 0 ${r * 1.2}Q${-r} ${r * 0.85} ${-r} ${r * 0.12}V${-r * 0.62}Z`;

/** A safe square: its owner's pieces there can't be knocked out. Shows the rounds it has left. */
function SafeMark({ square, owner, rounds, ghost }: { square: number; owner: Seat; rounds: number; ghost?: boolean }) {
  const sq = TRACK[square];
  const c = px(sq.spot);
  return (
    <g className={`safe-square${ghost ? ' ghost' : ''}`} pointerEvents="none">
      <ShapeEl s={sq.shape} fill="rgba(255,255,255,0.22)" stroke={COLOR_HEX[owner]} strokeWidth={4} inset={2.5} />
      <g transform={`translate(${c.x - CELL * 0.3} ${c.y - CELL * 0.3})`}>
        <title>{`${['Yellow', 'Blue', 'Green', 'Red'][owner]}'s safe square — ${rounds === 1 ? 'ends this round' : `${rounds} rounds left`}`}</title>
        <path d={shield(CELL * 0.2)} fill="#fff" stroke={COLOR_DARK[owner]} strokeWidth={2} strokeLinejoin="round" />
        <text textAnchor="middle" dy="0.3em" fontSize={CELL * 0.22} fontWeight={700} fill={COLOR_DARK[owner]}>
          {rounds}
        </text>
      </g>
    </g>
  );
}

/** A dotted flight line with chevrons, as printed on the board. */
function FlightLine({ a, b, seat }: { a: Point; b: Point; seat: Seat }) {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const ux = (b.x - a.x) / len;
  const uy = (b.y - a.y) / len;
  const trim = CELL * 0.5;
  const fly = heading(a, b);
  return (
    <g>
      <line
        x1={a.x + ux * trim}
        y1={a.y + uy * trim}
        x2={b.x - ux * trim}
        y2={b.y - uy * trim}
        stroke={COLOR_HEX[seat]}
        strokeWidth={3}
        strokeDasharray="2 7"
        strokeLinecap="round"
        opacity={0.9}
      />
      {[0.3, 0.5, 0.7].map((f) => (
        <Chevron key={f} at={{ x: (a.x + (b.x - a.x) * f) / CELL, y: (a.y + (b.y - a.y) * f) / CELL }} angle={fly} color={COLOR_DARK[seat]} size={4.5} width={2.4} />
      ))}
    </g>
  );
}

/**
 * The ambush: the flight line over a seat's home column gets a second one beside it, from the other
 * triangle of that ✈ corner square to the square of the same colour on the far side.
 */
function AmbushMark({ over, rounds }: { over: Seat; rounds: number }) {
  const start = ambushStart(over);
  const seat = trackColor(start);
  const a = px(TRACK[start].spot);
  const b = px(TRACK[(start + FLIGHT_DISTANCE) % TRACK.length].spot);
  const mid = px(HOME[over][FLIGHT_CROSSES - HOME_FIRST].spot);
  return (
    <g className="ambush" pointerEvents="none">
      <FlightLine seat={seat} a={a} b={b} />
      <path d={PLANE_PATH} transform={`translate(${a.x} ${a.y}) rotate(${heading(a, b)}) scale(${CELL * 0.2})`} fill={COLOR_DARK[seat]} />
      <g transform={`translate(${mid.x + CELL * 0.62} ${mid.y - CELL * 0.62})`}>
        <title>{`ambush — ${rounds === 1 ? 'ends this round' : `${rounds} rounds left`}`}</title>
        <circle r={CELL * 0.3} fill="#fff" stroke="#ffb300" strokeWidth={2.5} />
        <text textAnchor="middle" dy="0.35em" fontSize={CELL * 0.22} fontWeight={700} fill="#8a5a00">
          🏹{rounds}
        </text>
      </g>
    </g>
  );
}

/** The dragon, with how many squares of its lap it has left before it explodes. */
/** A frost mage's ice on the dragon or a zombie: it stands still for a few rolls. */
function StillMark({ r }: { r: number }) {
  return (
    <g pointerEvents="none">
      <circle r={r} fill="rgba(129, 212, 250, 0.5)" stroke="#4fc3f7" strokeWidth={2} />
      <text textAnchor="middle" dominantBaseline="central" fontSize={r * 0.9}>
        ❄️
      </text>
    </g>
  );
}

function DragonIcon({ x, y, left, frozen }: { x: number; y: number; left: number; frozen?: number }) {
  return (
    <g className="dragon" transform={`translate(${x} ${y})`} pointerEvents="none">
      <title>{`The dragon — it moves with every roll, up home columns too, eats what it stops on, and two sixes in a row leave a bomb. Land on it with your king for +${DRAGON_PRIZE.king}; any other piece gets +${DRAGON_PRIZE.piece}. Slain or exploded, another comes ${DRAGON_EVERY_ROUNDS} rounds later. ${left} squares until it has been round the board and explodes.`}</title>
      {/* Bigger than a square, so it stands out wherever it is. */}
      <g className="dragon-body">
        <circle className="dragon-fire" r={CELL * 0.72} />
        <circle r={CELL * 0.56} fill="url(#dragon-bg)" stroke="#bf360c" strokeWidth={3} />
        <text textAnchor="middle" dominantBaseline="central" fontSize={CELL * 0.78}>
          🐉
        </text>
      </g>
      <g transform={`translate(${CELL * 0.5} ${-CELL * 0.5})`}>
        <circle r={CELL * 0.2} fill="#bf360c" stroke="#fff" strokeWidth={2} />
        <text textAnchor="middle" dy="0.35em" fontSize={CELL * (left > 9 ? 0.19 : 0.24)} fontWeight={700} fill="#fff">
          {left}
        </text>
      </g>
      {!!frozen && (
        <g>
          <title>{`Frozen by a frost mage: it stands still for ${frozen} more rolls`}</title>
          <StillMark r={CELL * 0.6} />
        </g>
      )}
    </g>
  );
}

/**
 * A zombie, going back along the board with every roll, with how many stand together; the zombie dragon (a dragon
 * a zombie bit) bigger, sickly green, with a zombie badge.
 */
function ZombieIcon({ x, y, dragon, count, frozen, lift = 0 }: { x: number; y: number; dragon?: boolean; count: number; frozen?: number; lift?: number }) {
  const r = dragon ? CELL * 0.56 : CELL * 0.42;
  return (
    <g className={`zombie${dragon ? ' zombie-dragon' : ''}`} transform={`translate(${x} ${y - lift * CELL * 0.3})`} pointerEvents="none">
      <title>
        {dragon
          ? `The zombie dragon — a dragon a zombie bit. It goes back along the dragon's route with every roll, home columns too, and bites what it stops on: each one bitten goes home, and a king rises as a zombie. It stays until a piece lands on it: your king gets +${DRAGON_PRIZE.king}, any other piece +${DRAGON_PRIZE.piece}.`
          : `A zombie — it goes back round the track with every roll, before the dragon, and bites what it stops on: each one bitten goes home, and a king rises as a new zombie on a random square. It stays until someone lands on it (+${ZOMBIE_KILL}) or a bomb blows it up.`}
      </title>
      <g className="zombie-body">
        <circle r={r * 1.18} className="zombie-aura" />
        <circle r={r} fill="url(#zombie-bg)" stroke="#33691e" strokeWidth={3} />
        <text textAnchor="middle" dominantBaseline="central" fontSize={r * 1.35}>
          {dragon ? '🐉' : '🧟'}
        </text>
      </g>
      {dragon && (
        <text x={CELL * 0.48} y={-CELL * 0.46} textAnchor="middle" dominantBaseline="central" fontSize={CELL * 0.36}>
          🧟
        </text>
      )}
      {!!frozen && <StillMark r={r * 1.05} />}
      {count > 1 && (
        <g transform={`translate(${r * 0.85} ${-r * 0.85})`}>
          <circle r={CELL * 0.2} fill="#33691e" stroke="#fff" strokeWidth={2} />
          <text textAnchor="middle" dy="0.35em" fontSize={CELL * 0.22} fontWeight={800} fill="#fff">
            ×{count}
          </text>
        </g>
      )}
    </g>
  );
}

/** "MOST WANTED", written in the hangar's border like the name, for whoever has the bounty on them. */
function WantedLabel({ x, y, value }: { x: number; y: number; value: number }) {
  return (
    <text x={x} y={y} className="hangar-label wanted-label" textAnchor="middle" dominantBaseline="central">
      <title>{`Most wanted: knocking out one of these pieces pays +${value} on top`}</title>
      MOST WANTED +{value}
    </text>
  );
}

interface BoardProps {
  game: GameState;
  seats: SeatView[];
  /** The viewer: their seats' dots go yellow when this device loses its connection. */
  userId?: number;
  anim: AnimFrame | null;
  /** Pieces the viewer may move right now. */
  movable: number[];
  pieceStyle: PieceStyle;
  popups: Popup[];
  reactions: ActiveReaction[];
  /** Squares the viewer may drop a bomb, hide a magic box or start a bridge on right now. */
  targets: number[];
  targetKind: 'bomb' | Placeable;
  /** A move to preview from outside the board: the archer's move back, hovered on its button. */
  previewMove?: number | null;
  /** The 1, 2, 3 before a blast. */
  countdown?: Countdown | null;
  /** A bomb going down before the state that has it comes in (the engineer's last). */
  dropped?: Bomb | null;
  onMove: (piece: number) => void;
  onTarget: (square: number) => void;
  /** The viewer's pieces their trickster can swap now: a tap picks one, a tap on another colour's piece swaps them. */
  trickable?: number[];
  onTrick?: (piece: number, other: { seat: Seat; piece: number }) => void;
}

interface Item {
  key: string;
  seat: Seat;
  pieces: number[];
  x: number;
  y: number;
  angle: number;
  scale: number;
  lift: number;
  spin: number;
  animated: boolean;
  /** Absolute track square, for pieces resting on the track. */
  square?: number;
  /** Under a wizard's spell: whose it is to move (and whose colour it's drawn in). */
  charmBy?: Seat;
}

const pct = (v: number) => `${(v / BOARD_SIZE) * 100}%`;

/** How far a hero steps in towards the middle of the board from pieces sharing its square, and they step out. */
const HERO_SIDE = CELL * 0.42;
const PIECE_SIDE = CELL * 0.12;

/** The way from a point on the board (in pixels) towards its middle, as a unit vector. */
function inward(p: Point): Point {
  const dx = BOARD_PX / 2 - p.x;
  const dy = BOARD_PX / 2 - p.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
}

/**
 * The hero standing where a piece of `seat` at `pos` stands, if any: its own colour's at the takeoff spot, or
 * anyone's on that track square (heroes moving don't count).
 */
function heroBeside(game: GameState, anim: AnimFrame | null, seat: Seat, pos: number): Seat | null {
  if (pos === TAKEOFF) return game.heroes?.[seat]?.square === HERO_START && !anim?.pieces.has(`${seat}:${HERO}`) ? seat : null;
  if (!isOnTrack(pos)) return null;
  const square = trackIndex(seat, pos);
  return game.active.find((o) => game.heroes?.[o]?.square === square && !anim?.pieces.has(`${o}:${HERO}`)) ?? null;
}

/** The move number for a piece of an item: its own, or a charmed piece's. */
const moveOf = (it: Item, piece: number) => (it.charmBy !== undefined ? charmMove(it.seat, piece) : piece);

const TARGET_LABEL = {
  bomb: 'Drop the bomb',
  superBomb: 'Put the super bomb',
  box: 'Hide the magic box',
  heaven: 'Start the heaven bridge',
  hell: 'Start the hell bridge',
  safe: 'Make this square safe',
};
const TARGET_COLOR = { bomb: '#d50000', superBomb: '#d50000', box: '#7c4dff', heaven: '#00acc1', hell: '#d84315', safe: '#2e7d32' };

/** Reaction GIFs sit on top of the board over their seat's hangar, as large as fits without cropping. */
function ReactionLayer({ reactions, rot }: { reactions: ActiveReaction[]; rot: number }) {
  return (
    <>
      {reactions.map((r) => {
        const h = rotateShape(HANGARS[r.seat], rot);
        const gif = REACTION_BY_ID.get(r.id);
        if (h.kind !== 'rect' || !gif) return null;
        const box = h.x1 - h.x0 - 0.12;
        const w = gif.w >= gif.h ? box : (box * gif.w) / gif.h;
        const ht = gif.w >= gif.h ? (box * gif.h) / gif.w : box;
        const cx = (h.x0 + h.x1) / 2;
        const cy = (h.y0 + h.y1) / 2;
        return (
          <div
            key={r.key}
            className="reaction-bubble"
            style={{ left: pct(cx - w / 2), top: pct(cy - ht / 2), width: pct(w), height: pct(ht), borderColor: COLOR_HEX[r.seat] }}
          >
            <ReactionArt id={r.id} />
          </div>
        );
      })}
    </>
  );
}

export function Board({ game, seats, userId, anim, movable, pieceStyle, popups, reactions, targets, targetKind, previewMove, countdown, dropped, onMove, onTarget, trickable = [], onTrick }: BoardProps) {
  // Everyone sees the board the same way round (yellow top-left, red bottom-left), on every device.
  const rot = 0;
  const [hover, setHover] = useState<number | null>(null);
  // The archer's two ways, shown on the board after a tap on it.
  const [archerOpen, setArcherOpen] = useState(false);
  // The heroes to launch, shown over the hangar after a tap on its fifth piece.
  const [benchOpen, setBenchOpen] = useState(false);
  const [bombHover, setBombHover] = useState<number | null>(null);
  const live = useSocketLive();
  // The trickster's swap: the viewer's piece picked first, then the other colours' pieces it can swap with.
  const [trickFrom, setTrickFrom] = useState<number | null>(null);
  useEffect(() => setTrickFrom(null), [game.seq]);
  const trickTo = trickFrom !== null && trickable.includes(trickFrom) ? trickTargets(game, trickFrom) : [];
  const hovered = previewMove != null && movable.includes(previewMove) ? previewMove : hover !== null && movable.includes(hover) ? hover : null;
  useEffect(() => {
    setHover(null);
    setBombHover(null);
    setArcherOpen(false);
    setBenchOpen(false);
  }, [game.seq]);

  // Fog hides bombs, boxes and bridges, from the move preview too.
  const fog = game.event?.kind === 'fog';
  const preview = useMemo(() => {
    if (hovered === null || !game.dice || archerOpen) return null;
    const seen = asSeen(game);
    return planMove(seen, seen.turn, hovered, game.dice);
  }, [game, hovered, archerOpen]);
  // A roll that launches a piece can launch one of the player's heroes instead.
  const launches = movable.filter((j) => j >= LAUNCH && j < CHARM);
  const archerWays = useMemo(() => {
    if (!archerOpen || !game.dice || !movable.includes(HERO) || !movable.includes(HERO_BACK)) return [];
    const seen = asSeen(game);
    return [HERO, HERO_BACK].flatMap((j) => planMove(seen, seen.turn, j, game.dice!) ?? []);
  }, [game, archerOpen, movable]);

  // Planes of one colour on one square are drawn as a single piece with a count, so one leaving never shifts the other.
  // A king, or a piece wearing a vest, stands beside the rest instead, so each can be picked on its own.
  const items = useMemo(() => {
    const out: Item[] = [];
    const groups = new Map<string, Item>();
    const vested = (seat: Seat, piece: number) => (game.vested?.[seat]?.[piece] ?? 0) > 0;
    const kind = (seat: Seat, piece: number) => `${isKing(game, piece) ? 'king' : ''}${vested(seat, piece) ? 'vest' : ''}`;
    for (const seat of game.active) {
      game.pieces[seat].forEach((pos, piece) => {
        const o = anim?.pieces.get(`${seat}:${piece}`);
        if (o) {
          const p = toPx(o, rot);
          out.push({ key: `${seat}:${piece}:moving`, seat, pieces: [piece], x: p.x, y: p.y, angle: o.angle + rot * 90, scale: o.scale, lift: o.lift, spin: o.spin, animated: true });
          return;
        }
        const p = toPx(piecePoint(seat, piece, pos), rot);
        const base = { seat, x: p.x, y: p.y, angle: restHeading(seat, piece, pos) + rot * 90, scale: 1, lift: 0, spin: 0, animated: false };
        if (pos === HANGAR) {
          out.push({ ...base, key: `${seat}:hangar:${piece}`, pieces: [piece] });
          return;
        }
        const charmBy = charmedBy(game, seat, piece) ?? undefined;
        const gk = `${seat}:at:${pos}:${kind(seat, piece)}${charmBy !== undefined ? `:charm${charmBy}` : ''}`;
        const g = groups.get(gk);
        if (g) g.pieces.push(piece);
        else {
          // Side by side when the square holds more than one kind of this colour's pieces.
          const kinds = [...new Set(game.pieces[seat].flatMap((q, j) => (q === pos ? [kind(seat, j)] : [])))].sort();
          const shift = CELL * 0.4 * (kinds.indexOf(kind(seat, piece)) - (kinds.length - 1) / 2);
          const square = isOnTrack(pos) ? trackIndex(seat, pos) : undefined;
          const item = { ...base, x: base.x + shift, y: base.y + shift * 0.4, key: gk, pieces: [piece], square, charmBy };
          groups.set(gk, item);
          out.push(item);
        }
      });
    }
    // Pieces of different colours share a square only on a safe square: set them side by side.
    const onSquare = new Map<number, Seat[]>();
    for (const it of out) {
      if (it.square === undefined) continue;
      const seats = onSquare.get(it.square) ?? [];
      if (!seats.includes(it.seat)) seats.push(it.seat);
      onSquare.set(it.square, seats);
    }
    for (const it of out) {
      const seats = it.square === undefined ? [] : onSquare.get(it.square)!;
      if (seats.length < 2) continue;
      const k = seats.indexOf(it.seat) - (seats.length - 1) / 2;
      it.x += k * CELL * 0.38;
      it.y += k * CELL * 0.12;
    }
    // A hero on the same square stands a little towards the middle of the board, and the pieces there step the other
    // way, so each can be tapped on its own.
    for (const it of out) {
      if (it.animated || heroBeside(game, anim, it.seat, game.pieces[it.seat][it.pieces[0]]) === null) continue;
      const d = inward(it);
      it.x -= d.x * PIECE_SIDE;
      it.y -= d.y * PIECE_SIDE;
    }
    const canMove = (it: Item) => !it.animated && (it.charmBy ?? it.seat) === game.turn && it.pieces.some((p) => movable.includes(moveOf(it, p)));
    return out.sort((a, b) => Number(a.animated) - Number(b.animated) || Number(canMove(a)) - Number(canMove(b)) || a.y - b.y);
  }, [game, anim, rot, movable]);

  // Rounds until the power squares move: they move once the turn number reaches powerMovesAt.
  const playing = Math.max(1, game.active.filter((s) => !game.ranking.includes(s)).length);
  const roundsUntil = (turn: number) => Math.max(1, Math.ceil((turn - game.turnNo) / playing));
  const powerRounds = roundsUntil(game.powerMovesAt ?? 0);

  const labels = SEATS.map((s) => {
    const c = toPx(HANGAR_CENTERS[s], rot);
    const off = CELL * 1.53;
    return { s, x: c.x, y: c.y < BOARD_PX / 2 ? c.y - off : c.y + off };
  });

  return (
    <div className="board-stack">
      <svg className={`board${game.event ? ` event-${game.event.kind}` : ''}`} viewBox={`0 0 ${BOARD_PX} ${BOARD_PX}`} role="img" aria-label="Game board">
        <Defs />
        <BoardBase rot={rot} active={game.active} turn={game.phase === 'over' ? null : game.turn} />

        {labels.map(({ s, x, y }) => {
          if (!game.active.includes(s)) return null;
          const seat = seats[s];
          const rank = game.standings.indexOf(s);
          const medal = game.phase === 'over' && rank >= 0 ? `${['🥇', '🥈', '🥉', '4th'][rank]} ` : '';
          const name = seat?.name ?? (seat?.kind === 'bot' ? botName(seat, s) : '');
          // The leader's hangar says MOST WANTED in its border, on the side facing the middle, opposite the name.
          const wanted = game.rules.bounty && game.bounty?.seat === s && game.phase !== 'over' ? game.bounty.value : 0;
          const centre = toPx(HANGAR_CENTERS[s], rot);
          const opposite = 2 * centre.y - y;
          // A person's connection, as a dot before their name.
          const link = seat ? seatLink(seat, seat.userId === userId || seat.controllerId === userId, live) : null;
          return (
            <g key={s}>
              <text x={x} y={y} className="hangar-label" textAnchor="middle" dominantBaseline="central">
                {link && (
                  <tspan className={`link-glyph ${link}`} fill={LINK_COLOR[link]}>
                    {'● '}
                  </tspan>
                )}
                {medal}
                {name.length > 13 ? `${name.slice(0, 12)}…` : name}
                {seat?.kind === 'bot' && !seat.left ? ` ${seat.persona ? BOT_ICONS[seat.persona] : '🤖'}` : ''}
              </text>
              {wanted > 0 && <WantedLabel x={x} y={opposite} value={wanted} />}
            </g>
          );
        })}

        {preview && (
          <g className="preview" pointerEvents="none">
            {preview.path.map((step, i) => {
              const p = toPx(movePoint(preview.seat, preview.piece, step.pos), rot);
              const big = step.kind !== 'step' && step.kind !== 'bounce';
              return <circle key={i} cx={p.x} cy={p.y} r={big ? 7 : 4.5} fill={COLOR_DARK[preview.seat]} stroke="#fff" strokeWidth={1.5} />;
            })}
            {preview.captures.map((c) => {
              const p = toPx(movePoint(c.seat, c.piece, c.from), rot);
              return (
                <g key={`${c.seat}:${c.piece}`}>
                  <circle cx={p.x} cy={p.y} r={CELL * 0.5} fill="none" stroke="#d50000" strokeWidth={4} className="threat" />
                  <text x={p.x} y={p.y - CELL * 0.75} className="preview-points" textAnchor="middle">
                    {c.revenge ? '⚔️ ' : ''}+{c.points}
                  </text>
                </g>
              );
            })}
            {(preview.zombies ?? []).map((z) => {
              const p = toPx(dragonPoint(z.at), rot);
              return (
                <g key={`zombie${z.i}`}>
                  <circle cx={p.x} cy={p.y} r={CELL * 0.55} fill="none" stroke="#d50000" strokeWidth={4} className="threat" />
                  <text x={p.x} y={p.y - CELL * 0.8} className="preview-points" textAnchor="middle">
                    🧟 +{z.points}
                  </text>
                </g>
              );
            })}
            {preview.box &&
              (() => {
                const b = toPx(TRACK[preview.box.square].spot, rot);
                return (
                  <text x={b.x} y={b.y - CELL * 0.8} className="preview-points mystery" textAnchor="middle">
                    🎁 ?
                  </text>
                );
              })()}
            {preview.bridge &&
              (() => {
                const b = toPx(TRACK[preview.bridge.square].spot, rot);
                return (
                  <text x={b.x} y={b.y - CELL * 0.8} className={`preview-points${preview.bridge.kind === 'hell' ? ' danger' : ''}`} textAnchor="middle">
                    {preview.bridge.kind === 'heaven' ? '🌈 +10' : `🔥 ${preview.bridge.to - preview.bridge.from}`}
                  </text>
                );
              })()}
            {preview.power &&
              (() => {
                const p = toPx(piecePoint(preview.seat, preview.piece, preview.to), rot);
                return (
                  <text x={p.x} y={p.y + CELL * 1.05} className="preview-points" textAnchor="middle">
                    ⚡ power
                  </text>
                );
              })()}
            {(preview.heroSaves ?? []).map((g) => {
              // Pieces their guardian would keep from being knocked out.
              const q = toPx(TRACK[g.square].spot, rot);
              return (
                <text key={`g${g.seat}:${g.piece}`} x={q.x} y={q.y + CELL * 1.05} className="preview-points" textAnchor="middle">
                  🛡️ saved
                </text>
              );
            })}
            {preview.bombed?.saved &&
              (() => {
                const b = toPx(squarePoint(preview.bombed.square), rot);
                return (
                  <text x={b.x} y={b.y - CELL * 0.8} className="preview-points" textAnchor="middle">
                    🦺 safe
                  </text>
                );
              })()}
            {(() => {
              // Pieces a super bomb's blast would take with it.
              const blast = (preview.bombed?.blast ?? []).map((v) => {
                const q = toPx(movePoint(v.seat, v.piece, v.from), rot);
                return v.saved ? null : <circle key={`${v.seat}:${v.piece}`} cx={q.x} cy={q.y} r={CELL * 0.5} fill="none" stroke="#d50000" strokeWidth={4} className="threat" />;
              });
              if (preview.bombed && !preview.bombed.saved) {
                const b = toPx(squarePoint(preview.bombed.square), rot);
                return (
                  <>
                    {blast}
                    <circle cx={b.x} cy={b.y} r={CELL * 0.55} fill="none" stroke="#d50000" strokeWidth={4} className="threat" />
                    <text x={b.x} y={b.y - CELL * 0.8} className="preview-points danger" textAnchor="middle">
                      {preview.bombed.blast ? '💥 super bomb' : '💣 back to hangar'}
                    </text>
                  </>
                );
              }
              const p = toPx(movePoint(preview.seat, preview.piece, preview.to), rot);
              const hero = preview.hero;
              if (hero) {
                // Where the hero ends up, and what it does there.
                return (
                  <>
                    {hero.froze.map((f) => {
                      const q = toPx(movePoint(f.seat, f.piece, f.piece >= HERO ? game.heroes[f.seat]!.square : game.pieces[f.seat][f.piece]), rot);
                      return (
                        <text key={`${f.seat}:${f.piece}`} x={q.x} y={q.y - CELL * 0.6} className="preview-points" textAnchor="middle">
                          ❄️
                        </text>
                      );
                    })}
                    {hero.hijacked.map((sq) => {
                      const q = toPx(TRACK[sq].spot, rot);
                      return (
                        <text key={`d${sq}`} x={q.x} y={q.y - CELL * 0.7} className="preview-points" textAnchor="middle">
                          💣🔄
                        </text>
                      );
                    })}
                    {hero.charmed.map((v) => {
                      const q = toPx(movePoint(v.seat, v.piece, v.from), rot);
                      return (
                        <text key={`c${v.seat}:${v.piece}`} x={q.x} y={q.y + CELL * 1.05} className="preview-points" textAnchor="middle">
                          🪄
                        </text>
                      );
                    })}
                    {hero.raised.length > 0 && (
                      <text x={p.x} y={p.y + CELL * 1.05} className="preview-points" textAnchor="middle">
                        💀 +{hero.raised.reduce((n, r) => n + r.points, 0)}
                      </text>
                    )}
                    {hero.stolen.length > 0 && (
                      <text x={p.x} y={p.y - CELL * 0.85} className="preview-points" textAnchor="middle">
                        💰 +{hero.stolen.reduce((n, x) => n + x.points, 0) + (hero.bounty ?? 0)}
                      </text>
                    )}
                    <g opacity={0.55} transform={`translate(${p.x} ${p.y})`}>
                      <HeroMedal kind={hero.kind} r={CELL * 0.34} />
                    </g>
                  </>
                );
              }
              return (
                <>
                  {preview.to === GOAL && (
                    <text x={p.x} y={p.y - CELL * 0.85} className="preview-points" textAnchor="middle">
                      +{POINTS.home}
                    </text>
                  )}
                  <Piece
                    seat={preview.seat}
                    style={pieceStyle}
                    x={p.x}
                    y={p.y}
                    angle={restHeading(preview.charm?.seat ?? preview.seat, preview.charm?.piece ?? preview.piece, preview.to) + rot * 90}
                    size={PIECE_SIZE}
                    ghost
                  />
                </>
              );
            })()}
          </g>
        )}

        {!fog &&
          (game.boxes ?? []).map((b) => {
            const p = toPx(TRACK[b.square].spot, rot);
            return <BoxIcon key={`box${b.square}`} x={p.x} y={p.y} owner={b.owner} />;
          })}
        {!fog &&
          game.bombs.map((b) => {
            const p = toPx(squarePoint(b.square), rot);
            return <BombIcon key={b.square} x={p.x} y={p.y} owner={b.owner} big={b.super} />;
          })}
        {dropped &&
          (() => {
            const p = toPx(squarePoint(dropped.square), rot);
            return <BombIcon x={p.x} y={p.y} owner={dropped.owner} big={dropped.super} />;
          })()}
        {(game.power ?? []).map((sq) => (
          <PowerSquare key={`power${sq}`} square={sq} rounds={powerRounds} />
        ))}
        {!fog && (game.bridges ?? []).map((b) => <BridgeMarks key={`bridge${b.square}`} from={b.square} kind={b.kind} />)}
        {(game.safe ?? []).map((x) => (
          <SafeMark key={`safe${x.square}`} square={x.square} owner={x.owner} rounds={roundsUntil(x.until)} />
        ))}
        {game.ambush && <AmbushMark over={game.ambush.over} rounds={roundsUntil(game.ambush.until)} />}

        {/* The squares a guardian watches over. */}
        {game.active.map((seat) => {
          const h = game.heroes?.[seat];
          if (h?.kind !== 'guardian' || h.square < 0 || anim?.pieces.has(`${seat}:${HERO}`)) return null;
          return Array.from({ length: GUARD_REACH * 2 + 1 }, (_, k) => (h.square + k - GUARD_REACH + TRACK.length) % TRACK.length).map((sq) => (
            <ShapeEl key={`guard${seat}:${sq}`} s={rotateShape(TRACK[sq].shape, rot)} fill={`${COLOR_HEX[seat]}33`} stroke={COLOR_HEX[seat]} strokeWidth={2.5} inset={2.5} />
          ));
        })}

        <g filter="url(#piece-shadow)">
          {items.map((it) => {
            // A charmed piece is moved (and coloured) by whoever charmed it.
            const owner = it.charmBy ?? it.seat;
            const piece = !it.animated && owner === game.turn ? it.pieces.find((p) => movable.includes(moveOf(it, p))) : undefined;
            const mover = piece === undefined ? undefined : moveOf(it, piece);
            const canMove = mover !== undefined;
            const at = game.pieces[it.seat][it.pieces[0]];
            const wall = !it.animated && !!game.rules.walls && isOnTrack(at) && game.pieces[it.seat].filter((q) => q === at).length > 1;
            // The trickster's swap: the viewer's pieces that can swap, and the one they'd swap with.
            const swap = !it.animated && it.charmBy === undefined && it.seat === game.turn ? it.pieces.find((p) => trickable.includes(p)) : undefined;
            const target = !it.animated && it.charmBy === undefined ? trickTo.find((t) => t.seat === it.seat && it.pieces.includes(t.piece)) : undefined;
            return (
              <Piece
                key={it.key}
                id={it.pieces.map((p) => `${it.seat}:${p}`).join(' ')}
                seat={owner}
                charmedFrom={it.charmBy !== undefined ? it.seat : undefined}
                style={pieceStyle}
                x={it.x}
                y={it.y}
                angle={it.angle}
                scale={it.scale}
                lift={it.lift}
                spin={it.spin}
                size={PIECE_SIZE}
                count={it.pieces.length}
                movable={canMove || swap !== undefined || target !== undefined}
                frozen={!it.animated && it.pieces.some((p) => (game.frozen?.[it.seat]?.[p] ?? 0) > 0)}
                reversed={!it.animated && it.pieces.some((p) => (game.reversed?.[it.seat]?.[p] ?? 0) > 0)}
                trick={(swap !== undefined && (trickFrom === null || trickFrom === swap)) || target !== undefined}
                king={!!game.rules.kings && it.pieces.includes(KING_PIECE)}
                vest={it.pieces.some((p) => (game.vested?.[it.seat]?.[p] ?? 0) > 0)}
                wall={wall}
                onClick={
                  target !== undefined && trickFrom !== null
                    ? () => onTrick?.(trickFrom, target)
                    : swap !== undefined
                      ? () => setTrickFrom((f) => (f === swap ? null : swap))
                      : canMove
                        ? () => (TOUCH && hovered !== mover ? setHover(mover) : onMove(mover))
                        : undefined
                }
                onHover={canMove && !TOUCH ? (on) => setHover(on ? mover : null) : undefined}
                label={canMove ? (it.charmBy !== undefined ? 'Move the charmed piece' : `Move piece ${piece! + 1}${it.pieces.length > 1 ? ` (${it.pieces.length} here)` : ''}`) : undefined}
              />
            );
          })}
        </g>

        {/* Heroes stand a little up and to the left when pieces share their square. */}
        {game.active.map((seat) => {
          const h = game.heroes?.[seat];
          if (!h) return null;
          const moving = anim?.pieces.get(`${seat}:${HERO}`);
          // Waiting at the takeoff spot, it shares it with any piece of its colour just launched.
          const shared =
            !moving &&
            (h.square < 0
              ? game.pieces[seat].some((q, j) => q === TAKEOFF && !anim?.pieces.has(`${seat}:${j}`))
              : game.active.some((o) => game.pieces[o].some((q, j) => isOnTrack(q) && trackIndex(o, q) === h.square && !anim?.pieces.has(`${o}:${j}`))));
          const at = toPx(moving ?? movePoint(seat, HERO, h.square), rot);
          const canMove = !moving && seat === game.turn && movable.includes(HERO);
          // The archer, able to go either way: a tap shows both on the board, to pick one.
          const pickWay = canMove && movable.includes(HERO_BACK);
          const click = () => {
            if (pickWay) {
              setArcherOpen((o) => !o);
              setHover(null);
            } else if (TOUCH && hovered !== HERO) setHover(HERO);
            else onMove(HERO);
          };
          return (
            <HeroToken
              key={`hero${seat}`}
              hero={h}
              seat={seat}
              x={at.x + (shared ? inward(at).x * HERO_SIDE : 0)}
              y={at.y + (shared ? inward(at).y * HERO_SIDE : 0)}
              r={CELL * (moving ? 0.34 * (moving.scale ?? 1) : shared ? 0.28 : 0.34)}
              movable={canMove}
              onClick={canMove ? click : undefined}
              onHover={canMove && !TOUCH && !archerOpen ? (on) => setHover(on ? HERO : null) : undefined}
            />
          );
        })}

        {/* The fifth piece in each hangar while that player's heroes are all off the board. */}
        {game.rules.heroes &&
          game.active.map((seat) => {
            if (game.heroes?.[seat] || !(game.heroTeams?.[seat]?.length) || anim?.pieces.has(`${seat}:${HERO}`)) return null;
            const c = toPx(HANGAR_CENTERS[seat], rot);
            const canLaunch = seat === game.turn && launches.length > 0;
            return (
              <HeroBench
                key={`bench${seat}`}
                x={c.x}
                y={c.y}
                r={CELL * 0.3}
                movable={canLaunch}
                onClick={canLaunch ? () => setBenchOpen((o) => !o) : undefined}
              />
            );
          })}

        {/* Its heroes to pick from, two by two in the hangar, as its pieces sit there. */}
        {benchOpen &&
          launches.length > 0 &&
          (() => {
            const seat = game.turn;
            const c = toPx(HANGAR_CENTERS[seat], rot);
            const h = rotateShape(HANGARS[seat], rot);
            // Each choice is a medal with its name below; a row is 1.21 cells tall, the two 0.1 apart.
            const col = CELL * 0.68;
            const rows = [-CELL * 0.84, CELL * 0.47];
            return (
              <g className="bench-choices">
                <g onClick={() => setBenchOpen(false)}>
                  <ShapeEl s={h} fill="rgba(16, 20, 48, 0.6)" stroke="none" strokeWidth={0} inset={CELL * 0.06} rx={18} />
                </g>
                {game.heroTeams[seat].map((kind, i) => {
                  const j = LAUNCH + i;
                  const ready = launches.includes(j);
                  const rest = heroRestLeft(game, seat, kind);
                  const x = c.x + (i % 2 ? col : -col);
                  const y = c.y + rows[Math.floor(i / 2) % 2];
                  return (
                    <g
                      key={j}
                      className={ready ? 'archer-choice' : 'bench-resting'}
                      transform={`translate(${x} ${y})`}
                      onClick={ready ? () => onMove(j) : undefined}
                      role={ready ? 'button' : undefined}
                      aria-label={ready ? `Bring on the ${HERO_LOOK[kind].en}` : `The ${HERO_LOOK[kind].en} rests ${rest} more rounds`}
                    >
                      <title>{ready ? HERO_LOOK[kind].power : `${HERO_LOOK[kind].fa}: ${rest.toLocaleString('fa-IR')} دور دیگر استراحت می‌کند`}</title>
                      <circle className="archer-choice-ring" r={CELL * 0.42} fill="rgba(255,255,255,0.92)" stroke={HERO_LOOK[kind].ring} strokeWidth={3} />
                      <HeroMedal kind={kind} r={CELL * 0.28} />
                      <g transform={`translate(0 ${CELL * 0.6})`}>
                        <rect x={-CELL * 0.6} y={-CELL * 0.19} width={CELL * 1.2} height={CELL * 0.38} rx={CELL * 0.19} fill={ready ? HERO_LOOK[kind].dark : '#616161'} stroke="#fff" strokeWidth={1.5} />
                        <text textAnchor="middle" dominantBaseline="central" fontSize={CELL * 0.22} fontWeight={800} fill="#fff" direction="rtl">
                          {ready ? HERO_LOOK[kind].fa : `⏳ ${rest.toLocaleString('fa-IR')} دور`}
                        </text>
                      </g>
                    </g>
                  );
                })}
              </g>
            );
          })()}

        {/* The archer's two ways: its path to each end, and a button there to go that way. */}
        {archerWays.map((plan) => {
          const back = plan.piece === HERO_BACK;
          const last = plan.to === HANGAR ? plan.path[plan.path.length - 1].pos : plan.to;
          const end = toPx(movePoint(plan.seat, plan.piece, last), rot);
          return (
            <g key={plan.piece} className="archer-way">
              {plan.path.slice(0, -1).map((step, i) => {
                const p = toPx(movePoint(plan.seat, plan.piece, step.pos), rot);
                return <circle key={i} cx={p.x} cy={p.y} r={4.5} fill={COLOR_DARK[plan.seat]} stroke="#fff" strokeWidth={1.5} pointerEvents="none" />;
              })}
              {plan.captures.map((c) => {
                const p = toPx(movePoint(c.seat, c.piece, c.from), rot);
                return <circle key={`${c.seat}:${c.piece}`} cx={p.x} cy={p.y} r={CELL * 0.5} fill="none" stroke="#d50000" strokeWidth={4} className="threat" pointerEvents="none" />;
              })}
              <g
                className="archer-choice"
                transform={`translate(${end.x} ${end.y})`}
                onClick={() => onMove(plan.piece)}
                role="button"
                aria-label={back ? 'Move the archer back' : 'Move the archer forward'}
              >
                <circle className="archer-choice-ring" r={CELL * 0.5} fill="rgba(255,255,255,0.9)" stroke={COLOR_HEX[plan.seat]} strokeWidth={3} />
                <g opacity={0.85}>
                  <HeroMedal kind="archer" r={CELL * 0.28} />
                </g>
                <g transform={`translate(0 ${CELL * 0.78})`}>
                  <rect x={-CELL * 0.62} y={-CELL * 0.25} width={CELL * 1.24} height={CELL * 0.5} rx={CELL * 0.25} fill={COLOR_DARK[plan.seat]} stroke="#fff" strokeWidth={2} />
                  <text textAnchor="middle" dominantBaseline="central" fontSize={CELL * 0.3} fontWeight={800} fill="#fff" direction="rtl">
                    {back ? 'عقب ◀' : 'جلو ▶'}
                    {plan.captures.length ? ' 💥' : ''}
                  </text>
                </g>
              </g>
            </g>
          );
        })}

        {game.dragon &&
          (() => {
            const at = anim?.pieces.get('dragon') ?? dragonPoint(game.dragon.at);
            const p = toPx(at, rot);
            return <DragonIcon x={p.x} y={p.y} left={DRAGON_PATH.length - game.dragon.moved} frozen={game.dragon.frozen} />;
          })()}

        {/* The zombies: those standing together drawn once, with how many; each its own while it moves. */}
        {(game.zombies ?? []).map((z, i, all) => {
          const a = anim?.pieces.get(`zombie:${i}`);
          if (a?.gone) return null;
          const still = (j: number) => !anim?.pieces.has(`zombie:${j}`);
          if (!a && all.some((o, j) => j < i && still(j) && !o.dragon && !z.dragon && o.at === z.at)) return null;
          const count = a || z.dragon ? 1 : all.filter((o, j) => still(j) && !o.dragon && o.at === z.at).length;
          const p = toPx(a ?? dragonPoint(z.at), rot);
          return <ZombieIcon key={`zombie${i}`} x={p.x} y={p.y} dragon={z.dragon} count={count} frozen={z.frozen} lift={a?.lift} />;
        })}

        {/* A light tint for the dark night, a haze for fog. */}
        {(game.event?.kind === 'darkNight' || game.event?.kind === 'fog') && (
          <rect className={`event-tint ${game.event.kind}`} width={BOARD_PX} height={BOARD_PX} rx={22} pointerEvents="none" />
        )}

        {targets.length > 0 && (
          <g className={`bomb-targets ${targetKind}`}>
            {targets.map((sq) => (
              <g
                key={sq}
                className={`bomb-target${bombHover === sq ? ' on' : ''}`}
                onClick={() => (TOUCH && bombHover !== sq ? setBombHover(sq) : onTarget(sq))}
                onPointerEnter={TOUCH ? undefined : () => setBombHover(sq)}
                onPointerLeave={TOUCH ? undefined : () => setBombHover((h) => (h === sq ? null : h))}
                role="button"
                aria-label={`${TARGET_LABEL[targetKind]} on square ${sq + 1}`}
              >
                <ShapeEl
                  s={rotateShape(TRACK[sq].shape, rot)}
                  fill="rgba(255,255,255,0.01)"
                  stroke={TARGET_COLOR[targetKind]}
                  strokeWidth={2}
                  inset={2.5}
                  rx={6}
                />
              </g>
            ))}
            {/* The preview lets taps through to the square under it, for the second tap that confirms. */}
            {bombHover !== null && (
              <g pointerEvents="none">
                {(() => {
                  const p = toPx(TRACK[bombHover].spot, rot);
                  if (targetKind === 'heaven' || targetKind === 'hell') return <BridgeMarks from={bombHover} kind={targetKind} ghost />;
                  if (targetKind === 'safe') return <SafeMark square={bombHover} owner={game.turn} rounds={2} ghost />;
                  if (targetKind === 'superBomb') {
                    // The squares its blast would reach.
                    const reach = Array.from({ length: SUPER_BOMB_REACH * 2 + 1 }, (_, k) => (bombHover + k - SUPER_BOMB_REACH + TRACK.length) % TRACK.length);
                    return (
                      <>
                        {reach.map((sq) => (
                          <ShapeEl key={sq} s={rotateShape(TRACK[sq].shape, rot)} fill="rgba(213,0,0,0.16)" stroke="#d50000" strokeWidth={2.5} inset={2.5} />
                        ))}
                        <BombIcon x={p.x} y={p.y} owner={game.turn} ghost big />
                      </>
                    );
                  }
                  return targetKind === 'box' ? (
                    <BoxIcon x={p.x} y={p.y} owner={game.turn} ghost />
                  ) : (
                    <BombIcon x={p.x} y={p.y} owner={game.turn} ghost />
                  );
                })()}
              </g>
            )}
          </g>
        )}

        {countdown &&
          (() => {
            const p = toPx(countdown.at, rot);
            return (
              <g className="countdown" transform={`translate(${p.x} ${p.y - CELL * 1.1})`} pointerEvents="none">
                <g key={countdown.n} className="countdown-beat">
                  <circle r={CELL * 0.62} fill="#b71c1c" stroke="#fff" strokeWidth={4} />
                  <text textAnchor="middle" dominantBaseline="central" fontSize={CELL * 0.8} fontWeight={800} fill="#fff">
                    {countdown.n.toLocaleString('fa-IR')}
                  </text>
                </g>
              </g>
            );
          })()}

        {popups.map((pop) => {
          const p = toPx(pop, rot);
          return (
            <text key={pop.id} x={p.x} y={p.y - CELL * 0.4} className={`score-pop${pop.big ? ' big' : ''}`} textAnchor="middle" fill={COLOR_HEX[pop.seat]} pointerEvents="none">
              {pop.text}
            </text>
          );
        })}

        {anim?.effects.map((e, i) => {
          const p = toPx(e, rot);
          return (
            <g key={i} transform={`translate(${p.x} ${p.y}) scale(${0.6 + e.t * 1.2})`} opacity={1 - e.t} pointerEvents="none">
              <path d="M0-20 5-7 19-10 9 1 17 14 3 8 0 21-4 8-17 14-9 1-19-10-5-7Z" fill="#ffca28" stroke="#ff6f00" strokeWidth={2} />
            </g>
          );
        })}
      </svg>
      <ReactionLayer reactions={reactions} rot={rot} />
    </div>
  );
}
