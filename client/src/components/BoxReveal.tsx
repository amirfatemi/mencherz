import type { CSSProperties } from 'react';
import { COLOR_HEX } from '../../../shared/board.ts';
import type { SeatView } from '../../../shared/protocol.ts';
import { ICE_TURNS } from '../../../shared/rules.ts';
import { POINTS } from '../../../shared/scoring.ts';
import { seatName } from '../events.ts';
import { HERO_LOOK } from '../heroes.ts';
import type { BoxReveal } from '../useRoomStream.ts';

/** The card in the middle of the board while a magic box shows what it held. */
export function BoxRevealCard({ reveal, seats }: { reveal: BoxReveal; seats: SeatView[] }) {
  const { box, seat } = reveal;
  const who = seatName(seats, seat);
  const owner = seatName(seats, box.owner);
  const blast = box.outcome === 'bomb' && !box.saved;
  const good = box.outcome === 'vest' || box.outcome === 'plus' || box.saved;
  const bad = blast || box.outcome === 'minus' || box.outcome === 'freeze';
  // A hero that opened it: its name where a piece's would be.
  const mover = box.hero ? `${who}'s ${HERO_LOOK[box.hero].en.toLowerCase()} ${HERO_LOOK[box.hero].face}` : `${who}'s piece`;
  const [icon, title, text] =
    box.outcome === 'bomb'
      ? box.saved
        ? ['🦺', 'A bomb — but the vest saved it!', `${mover} stays on the board. The vest is used up.`]
        : ['💣', 'A bomb!', `${mover} ${box.hero ? 'is gone' : 'goes back to the hangar'}.${box.points ? ` +${box.points} for ${owner}.` : ''}`]
      : box.outcome === 'vest'
        ? box.worn
          ? ['🦺', 'A protective vest!', `${mover} wears it: its next bomb won't hurt.`]
          : ['🦺', 'A protective vest!', `${who} picks a piece to wear it: that piece's next bomb won't hurt.`]
        : box.outcome === 'plus'
          ? ['💰', `+${POINTS.boxBonus} points!`, `${who} wins ${POINTS.boxBonus} points.`]
          : box.outcome === 'freeze'
            ? ['🧊', 'Frozen!', `${mover} is stuck here for ${who}'s next ${ICE_TURNS} turns.`]
            : ['💸', `−${POINTS.boxPenalty} points!`, `${who} loses ${POINTS.boxPenalty} points.`];
  return (
    <div className="box-reveal" aria-live="polite">
      <div className={`box-reveal-card ${bad ? 'bad' : good ? 'good' : ''}`} style={{ '--seat': COLOR_HEX[seat] } as CSSProperties}>
        <div className="box-reveal-head">
          🎁 {who} opened {box.owner === seat ? 'their own' : `${owner}'s`} magic box
        </div>
        <div className="box-reveal-art">
          <span className="box-reveal-box">🎁</span>
          <span className="box-reveal-icon">{icon}</span>
        </div>
        <div className="box-reveal-title">{title}</div>
        <div className="box-reveal-text">{text}</div>
      </div>
    </div>
  );
}
