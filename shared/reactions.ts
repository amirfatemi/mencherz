import { GOAL, type Seat } from './board.ts';
import { HERO, blastOf, type GameEvent, type Rand } from './rules.ts';
import { EARLY_UNTIL } from './scoring.ts';
import { ROLL_MS, arrivalAt, blastAt, boxOpenAt, captureAt, dragonStopsAt, zombiesStopAt } from './timing.ts';

// Reactions are short GIFs shown over a player's hangar after a big moment, picked at random:
//   happy — one of your pieces reaches the centre, or you knock out (or bomb) a piece past the middle of its route,
//           or a magic box gives you something good (a vest, or nothing bad)
//           or a piece of yours makes a kill streak (a double kill or more)
//   sad   — your piece is knocked out or bombed after it passed the middle of its route, a box was bad news,
//           you rolled three sixes, or you lost three turns in a row with nothing out of the hangar
// Each game draws them like cards, so no GIF comes back until its whole group has been shown.

export type ReactionGroup = 'happy' | 'sad';

export interface Reaction {
  id: string;
  group: ReactionGroup;
  src: string;
  /** Pixel size, so the GIF can be shown whole without cropping. */
  w: number;
  h: number;
}

// Giphy's 200px-wide WebP rendition: animated, and a fraction of the size of the full GIF.
const giphy = (group: ReactionGroup, id: string, h: number): Reaction => ({
  id,
  group,
  src: `https://media.giphy.com/media/${id}/200w.webp`,
  w: 200,
  h,
});

export const REACTIONS: readonly Reaction[] = [
  giphy('happy', 'IwAZ6dvvvaTtdI8SD5', 166),
  giphy('happy', 'rjkJD1v80CjYs', 200),
  giphy('happy', 'DlHyR7luOgxnoZ7cE9', 112),
  giphy('happy', 's2qXK8wAvkHTO', 132),
  giphy('happy', '3rgXBxX4myufzT6N2w', 156),
  giphy('happy', '88iYsvbegSUn9bSTF8', 200),
  giphy('happy', 'FmtBtwC8jx1uLwWmk7', 200),
  giphy('happy', '4zzJHOTm1KElgk4r92', 200),
  giphy('happy', 'xNBcChLQt7s9a', 200),
  giphy('happy', '3o7TKr3nzbh5WgCFxe', 200),
  giphy('happy', 'UvUCuoPTjspHBCv1yB', 310),
  giphy('happy', 'MC4TAzWGsVrAIjEGtz', 112),
  giphy('happy', 'jtirFYtVwG5a0o1t9o', 166),
  giphy('happy', 'XHAIMuXxjlzuwjRo3Y', 166),
  giphy('happy', 'iKG1883k0VkFC217Cx', 166),
  giphy('happy', 'cJRkhvcZgwuwR9J3d0', 166),
  giphy('happy', 'GOeFqBsdplHseqWctY', 200),
  giphy('happy', 'Fb3k0lD3AIpN2kU5so', 162),
  giphy('happy', '42qTxnekKaXizqJdHD', 356),
  giphy('happy', 'Jp4dchTKX6BzGkZ5DL', 200),
  giphy('happy', 'Dy6KtvPNfNVAIEx7O6', 200),
  giphy('happy', 'H1llKCAzCACXak0x3f', 248),
  giphy('happy', 'tYOua4ANXURi2U0mfy', 200),
  giphy('happy', 'lOIMluzusAVyW83Pmb', 200),
  giphy('happy', 'DolB5da1N4zKv9IjdU', 200),
  giphy('happy', 'c99rjPBRUzgavvkZ9k', 200),
  giphy('happy', 'ybnrXkdf8jAxIkMuwr', 250),
  giphy('happy', 'g8DL8WFUXAwv9V0Nqw', 150),
  giphy('happy', 'lZcLNLDNxn224', 146),
  giphy('happy', 'WkU8CPfNvBg49fgBnb', 200),

  giphy('sad', 'l1J9u3TZfpmeDLkD6', 230),
  giphy('sad', '3ohs81rDuEz9ioJzAA', 150),
  giphy('sad', 'GjR6RPcURgiL6', 122),
  giphy('sad', '8HBRAVPws2AYDNa2Gz', 200),
  giphy('sad', '29bKyyjDKX1W8', 156),
  giphy('sad', 'M3KeQ2khSTTrFZZlRI', 200),
  giphy('sad', 'R3FUSQ5H5jzVe', 140),
  giphy('sad', '10H4by255F2UsU', 112),
  giphy('sad', 'fIkT0LdGUc4GushZ2Q', 166),
  giphy('sad', '2A7wAWGp9HUjbK6BJU', 200),
  giphy('sad', 'ibdSCBrJ3BBCVUl8XD', 200),
  giphy('sad', 'cvqG00p5zzWsct09gJ', 200),
  giphy('sad', '4qmcuu67Hxx0Q', 150),
  giphy('sad', 'X0QKGRNCxnwWs', 134),
  giphy('sad', 'l46CCoNzK8DHGPN7y', 126),
  giphy('sad', 'fQDSaJdspGDGkbk0DT', 200),
  giphy('sad', 'aTefcd7QVc8dVafWYC', 200),
  giphy('sad', 'X4UHZ2u4Xp4RZmgXxm', 112),
  giphy('sad', 'lPMACrHNcmW9dQUecJ', 200),
  giphy('sad', 'd7rvF20PqNuGKSQGhf', 200),
  giphy('sad', '3o6gEgkb5xqAyMw5Og', 110),
  giphy('sad', 'RVW5PilbP2tLG', 206),
  giphy('sad', 'SvurQLaHA176wkCmL8', 166),
  giphy('sad', '8bQdMxDSJ8oiQ', 206),
  giphy('sad', 'W0c3xcZ3F1d0EYYb0f', 166),
  giphy('sad', 'McmLoTZCMUkoZGPXU6', 166),
  giphy('sad', 'Su7Bo9MMnyl0ZE263z', 166),
  giphy('sad', 'Kenaq5YK78qy5flMCf', 166),
  giphy('sad', 'spd8OEUnfXDBS', 188),
  giphy('sad', 'W0SLa0YuzWBZ6', 130),
  giphy('sad', 'vK1p6B4hV6MhGNC2co', 200),
  giphy('sad', '3o7budMRwZvNGJ3pyE', 222),
  giphy('sad', 'GRk3GLfzduq1NtfGt5', 200),
  giphy('sad', 'nZRsFW4Y20e3agdLWW', 200),
  giphy('sad', 'bdIHP4CqxvdUe2MJH8', 186),
  giphy('sad', 'P53TSsopKicrm', 200),
  giphy('sad', 'Ty9Sg8oHghPWg', 200),
  giphy('sad', 'fhLgA6nJec3Cw', 142),
  giphy('sad', 'l22ysLe54hZP0wubek', 130),
  giphy('sad', 'DDmxWo2gquQPQmtMH9', 144),
  giphy('sad', 'ar71Hyi0ZKejXzMoNs', 250),
  giphy('sad', '2WxWfiavndgcM', 114),
  giphy('sad', 'AYMzMAgZIci8IgezfQ', 166),
  giphy('sad', 'TW8Ma1a8ZsZ8I', 110),
  giphy('sad', 'ZebTmyvw85gnm', 186),
  giphy('sad', '4qx6IRdg26uZ3MTtRn', 112),
  giphy('sad', 'p8Uw3hzdAE2dO', 196),
  giphy('sad', 'IgQzt72HUJHgkm3XbW', 250),
  giphy('sad', 'pPhyAv5t9V8djyRFJH', 146),
  giphy('sad', 'BIN2S0sgQwdeE', 200),
  giphy('sad', 'VywjKLbM7bU3e', 128),
  giphy('sad', 'yMyWHdM113D8SlP3IH', 200),
  giphy('sad', '3o9bJX4O9ShW1L32eY', 200),
  giphy('sad', 'l49K2rm0Hjg7PmbUA', 150),
  giphy('sad', 'jp9K9GWSV4BYHgOUY6', 166),
  giphy('sad', 'gIApeHTDn6PA0c4ZhB', 166),
  giphy('sad', 'l0QlzigWRYmqSoYr5F', 150),
  giphy('sad', 'AAsj7jdrHjtp6', 200),
  giphy('sad', 'JSWu7FReUWYvVbOfEs', 212),
];

export const REACTION_BY_ID = new Map(REACTIONS.map((r) => [r.id, r]));
const POOLS: Record<ReactionGroup, string[]> = {
  happy: REACTIONS.filter((r) => r.group === 'happy').map((r) => r.id),
  sad: REACTIONS.filter((r) => r.group === 'sad').map((r) => r.id),
};

/** How long a reaction stays up. */
export const REACTION_MS = 8000;
/** Knock-outs of pieces at or past this square (the second half of the route, home column included) set off reactions. */
export const HURT_FROM = EARLY_UNTIL + 1;

/** A reaction to show over a seat's hangar for the event it came with, `at` ms into its animation. */
export interface ShownReaction {
  seat: Seat;
  id: string;
  at: number;
}

/** What's left to draw of each group in one game, and the last GIF drawn from it. Saved with the game. */
export type ReactionDeck = Partial<Record<ReactionGroup, { left: string[]; last?: string }>>;

/**
 * Draws the next GIF of a group from a game's deck, updating the deck. A group is shuffled afresh only once
 * every GIF in it has been shown, and never starts over with the one just shown.
 */
export function drawReaction(deck: ReactionDeck, group: ReactionGroup, rand: Rand): string {
  const pile = deck[group] ?? { left: [] };
  let left = pile.left.filter((id) => REACTION_BY_ID.get(id)?.group === group);
  if (!left.length) {
    left = [...POOLS[group]];
    for (let i = left.length - 1; i > 0; i--) {
      const j = rand(i + 1);
      [left[i], left[j]] = [left[j], left[i]];
    }
    // Drawn from the end: don't open the new round with the one that closed the last.
    if (left.length > 1 && left.at(-1) === pile.last) [left[0], left[left.length - 1]] = [left[left.length - 1], left[0]];
  }
  const id = left.pop()!;
  deck[group] = { left, last: id };
  return id;
}

/** Which reactions an event sets off, one per seat at most. `pick` chooses the GIF for a group. */
export function reactionsFor(ev: GameEvent, pick: (group: ReactionGroup) => string): ShownReaction[] {
  const out: ShownReaction[] = [];
  const show = (seat: Seat, group: ReactionGroup, at: number) => {
    if (!out.some((r) => r.seat === seat)) out.push({ seat, id: pick(group), at });
  };
  // A third six is bad luck: sad as soon as the dice stops.
  if (ev.type === 'roll' && (ev.outcome === 'penalty' || ev.outcome === 'forfeit')) show(ev.seat, 'sad', ROLL_MS);
  // A zombie's bite, or the dragon eating a piece, is bad luck too.
  if (ev.type === 'roll') for (const e of ev.zombies?.bitten ?? []) show(e.seat, 'sad', zombiesStopAt(ev));
  if (ev.type === 'roll') for (const e of ev.dragon?.eaten ?? []) show(e.seat, 'sad', dragonStopsAt(ev));
  // So is a third lost turn in a row with everything still in the hangar.
  if (ev.type === 'roll' && ev.stuck) show(ev.seat, 'sad', ROLL_MS);
  if (ev.type !== 'move') return out;
  // An opened magic box always gets a reaction, good or bad, as it opens.
  const box = ev.box;
  if (box?.outcome) {
    const hurts = (box.outcome === 'bomb' && !box.saved) || box.outcome === 'freeze';
    show(ev.seat, hurts || box.outcome === 'minus' ? 'sad' : 'happy', boxOpenAt(ev));
    if (hurts) show(box.owner, 'happy', boxOpenAt(ev));
  }
  const blast = blastOf(ev);
  // A hero has no way to go, so only pieces past halfway count as a loss (a hero's positions are squares).
  if (blast && !ev.hero && blast.pos >= HURT_FROM) {
    const at = blastAt(ev);
    show(ev.seat, 'sad', at);
    if (blast.owner !== null && blast.owner !== ev.seat) show(blast.owner, 'happy', at);
  }
  // A super bomb's blast: its owner is happy whenever it catches someone else; anyone caught past halfway is sad.
  const caught = (ev.bombed?.blast ?? []).filter((v) => !v.saved);
  const bomber = ev.bombed?.owner ?? null;
  if (caught.length) {
    const at = blastAt(ev);
    for (const v of caught) if (v.piece < HERO && v.from >= HURT_FROM) show(v.seat, 'sad', at);
    if (bomber !== null && caught.some((v) => v.seat !== bomber)) show(bomber, 'happy', at);
  }
  const late = ev.captures.filter((c) => c.piece < HERO && c.from >= HURT_FROM);
  if (late.length) {
    show(ev.seat, 'happy', captureAt(ev, late[0]));
    for (const c of late) show(c.seat, 'sad', captureAt(ev, c));
  }
  const spree = ev.captures.find((c) => (c.streak ?? 1) >= 2);
  if (spree) show(ev.seat, 'happy', captureAt(ev, spree));
  if (ev.to === GOAL || ev.dragon) show(ev.seat, 'happy', arrivalAt(ev));
  return out;
}
