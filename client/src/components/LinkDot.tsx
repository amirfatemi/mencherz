import { useEffect, useState } from 'react';
import type { SeatLink, SeatView } from '../../../shared/protocol.ts';
import { getSocket } from '../socket.ts';

/** Whether this device's own connection to the server is up right now. */
export function useSocketLive(): boolean {
  const [live, setLive] = useState(() => getSocket().connected);
  useEffect(() => {
    const s = getSocket();
    const on = () => setLive(true);
    const off = () => setLive(false);
    s.on('connect', on);
    s.on('disconnect', off);
    s.on('connect_error', off);
    setLive(s.connected);
    return () => {
      s.off('connect', on);
      s.off('disconnect', off);
      s.off('connect_error', off);
    };
  }, []);
  return live;
}

export const LINK_COLOR: Record<SeatLink, string> = { good: '#43a047', weak: '#fbc02d', lost: '#e53935' };
const LINK_TITLE: Record<SeatLink, string> = {
  good: 'Connected',
  weak: 'Weak connection: gone quiet or just dropped out, may come back',
  lost: 'Not connected: their turns are played for them',
};

/**
 * A person's connection, as the server last saw it: green, yellow or red. For a seat played from this device, a
 * dropped connection here shows yellow at once (the server can't say so until it's back).
 */
export function seatLink(s: SeatView, mine: boolean, live: boolean): SeatLink | null {
  if (s.kind !== 'human' || s.left) return null;
  if (mine && !live) return 'weak';
  return s.link ?? (s.online ? 'good' : 'lost');
}

/** The small dot by a person's name. */
export function LinkDot({ s, mine = false }: { s: SeatView; mine?: boolean }) {
  const live = useSocketLive();
  const link = seatLink(s, mine, live);
  if (!link) return null;
  return <span className={`link-dot ${link}`} title={LINK_TITLE[link]} aria-label={LINK_TITLE[link]} role="img" />;
}

export { LINK_TITLE };
