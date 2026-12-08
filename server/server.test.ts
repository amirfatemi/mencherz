import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import WebSocket from 'ws';
import { botAction } from '../shared/ai.ts';
import { BOT_NAMES, DRAGON_NAME, botName, type AdminUserRow, type Captcha, type HeroStat, type HistoryPage, type LeaderRow, type PublicUser, type RoomUpdate, type RoomView } from '../shared/protocol.ts';
import type { GameState, HeroKind } from '../shared/rules.ts';
import { REACTION_BY_ID } from '../shared/reactions.ts';
import { GameSocket, type WsLike } from '../shared/socket-client.ts';
import { WS_PATH } from '../shared/wire.ts';
import { startServer } from './app.ts';

type Client = GameSocket;

const dir = mkdtempSync(join(tmpdir(), 'mencherz-'));
const dbPath = join(dir, 'test.db');
let server: Awaited<ReturnType<typeof startServer>>;
let base = '';

async function boot() {
  server = await startServer({
    port: 0,
    host: '127.0.0.1',
    dbPath,
    secureCookies: false,
    trustProxy: false,
    clientDir: null,
    timeScale: 0.01,
    admins: ['boss'],
    signInTries: 1000,
  });
  base = `http://127.0.0.1:${server.port}`;
}

/** Gets a sign-in sum and answers it, as a person would. */
async function solved(): Promise<{ captchaId: string; captchaAnswer: string }> {
  const c = (await (await fetch(`${base}/api/captcha`)).json()) as Captcha;
  const [a, b] = c.question.split('+').map(Number);
  return { captchaId: c.id, captchaAnswer: String(a + b) };
}

async function post(path: string, body: unknown, cookie?: string) {
  return fetch(`${base}/api${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
}

/** A new account, as it is before an admin has looked at it. */
async function register(username: string, password = 'secret123') {
  const res = await post('/register', { username, password, ...(await solved()) });
  assert.equal(res.status, 201, await res.clone().text());
  return res.headers.get('set-cookie')!.split(';')[0];
}

/** The admin's session ('boss' is named an admin in boot), made the first time it's needed. */
let boss: Promise<string> | null = null;
const bossCookie = () => (boss ??= register('boss'));

/** Sets an account's status as the admin. */
async function setStatus(username: string, status: 'active' | 'disabled') {
  const cookie = await bossCookie();
  const users = (await (await fetch(`${base}/api/admin/users`, { headers: { cookie } })).json()) as AdminUserRow[];
  const res = await post('/admin/status', { userId: users.find((u) => u.username === username)!.id, status }, cookie);
  assert.equal(res.status, 200, await res.clone().text());
}

/** A new account the admin has approved, ready to play. */
async function signUp(username: string, password = 'secret123') {
  const cookie = await register(username, password);
  await setStatus(username, 'active');
  return cookie;
}

/** A game socket signed in with this cookie, as the browser client uses it. */
async function socketFor(cookie: string, origin?: string): Promise<Client> {
  const url = `${base.replace(/^http/, 'ws')}${WS_PATH}`;
  const headers = origin ? { cookie, origin } : { cookie };
  const s = new GameSocket(() => new WebSocket(url, { headers }) as unknown as WsLike, { reconnect: false });
  await new Promise<void>((resolve, reject) => {
    s.once('connect', resolve);
    s.once('connect_error', reject);
  });
  return s;
}

function call<T>(s: Client, event: string, payload?: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    const cb = (res: { ok: boolean; data?: T; error?: string }) =>
      res.ok ? resolve(res.data as T) : reject(new Error(res.error));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const anyS = s as any;
    if (payload === undefined) anyS.emit(event, cb);
    else anyS.emit(event, payload, cb);
  });
}

/** Sends what a bot would do in this phase, as the player whose turn it is. */
function playAsBot(s: Client, code: string, g: GameState): Promise<unknown> {
  const a = botAction(g, 'normal');
  if (!a) return Promise.resolve();
  if (a.type === 'move' || a.type === 'vest') return call(s, `game:${a.type}`, { code, piece: a.piece });
  if (a.type === 'power') return call(s, 'game:power', { code, choice: a.choice, over: a.over });
  if (a.type === 'hero') return call(s, 'game:hero', { code, kinds: a.kinds });
  if (a.type === 'trick') return call(s, 'game:trick', { code, piece: a.piece, seat: a.other.seat, other: a.other.piece });
  if (a.type === 'bomb' || a.type === 'box' || a.type === 'place') return call(s, `game:${a.type}`, { code, square: a.square });
  return call(s, `game:${a.type}`, { code });
}

/** Plays the human seats on these sockets until the game ends or `stopAfter` actions. */
function autoplay(players: { socket: Client; userId: number }[], code: string, stopAfter = Infinity) {
  let actions = 0;
  let last: RoomView | null = null;
  return new Promise<RoomView>((resolve, reject) => {
    const timeout = setTimeout(() => {
      const g = last?.game;
      reject(new Error(`game took too long; last: turn=${g?.turn} phase=${g?.phase} dice=${g?.dice} movable=${g?.movable} seats=${JSON.stringify(last?.seats)}`));
    }, 60_000);
    for (const { socket, userId } of players) {
      socket.on('room:update', ({ room }: RoomUpdate) => {
        if (room.code !== code || room.status === 'waiting') return;
        last = room;
        if (room.status !== 'playing' || actions >= stopAfter) {
          clearTimeout(timeout);
          resolve(room);
          return;
        }
        const g = room.game!;
        const seat = room.seats[g.turn];
        if (seat.kind !== 'human' || (seat.userId !== userId && seat.controllerId !== userId)) return;
        actions++;
        const act = playAsBot(socket, code, g);
        // Races with the single-move autoplay are expected; anything else is a bug.
        act.catch((err) => {
          if (!/not time|not your turn|cannot move/i.test(err.message)) reject(err);
        });
      });
    }
  });
}

before(boot);
after(async () => {
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('auth', () => {
  test('rejects bad credentials and unauthenticated sockets', async () => {
    const cookie = await signUp('carol');
    const me = await fetch(`${base}/api/me`, { headers: { cookie } });
    assert.equal(((await me.json()) as { username: string }).username, 'carol');

    const dup = await post('/register', { username: 'CAROL', password: 'whatever1', ...(await solved()) });
    assert.equal(dup.status, 409);

    const bad = await post('/login', { username: 'carol', password: 'nope-nope', ...(await solved()) });
    assert.equal(bad.status, 401);

    const good = await post('/login', { username: 'carol', password: 'secret123', ...(await solved()) });
    assert.equal(good.status, 200);

    await assert.rejects(socketFor('mz_session=forged'), /unauthorized/);
  });
});

describe('sign-in sum', () => {
  test('signing in and up needs the right answer, and each sum works once', async () => {
    await signUp('dora');
    const login = (extra: object) => post('/login', { username: 'dora', password: 'secret123', ...extra });
    assert.equal((await login({})).status, 400, 'no sum');
    const sum = await solved();
    assert.equal((await login({ ...sum, captchaAnswer: String(Number(sum.captchaAnswer) + 1) })).status, 400, 'wrong answer');
    assert.equal((await login(sum)).status, 400, 'a sum is used up by a wrong try');
    const fresh = await solved();
    assert.equal((await login(fresh)).status, 200);
    assert.equal((await login(fresh)).status, 400, 'and by a right one');
    const reg = await post('/register', { username: 'eve2', password: 'secret123', captchaId: 'made-up', captchaAnswer: '7' });
    assert.equal(reg.status, 400);
  });
});

describe('admin', () => {
  test('an admin lists every player and sets a password; others may not', async () => {
    const boss = await bossCookie();
    const frank = await signUp('frank');
    const me = (await (await fetch(`${base}/api/me`, { headers: { cookie: boss } })).json()) as PublicUser;
    assert.equal(me.isAdmin, true);
    assert.equal(((await (await fetch(`${base}/api/me`, { headers: { cookie: frank } })).json()) as PublicUser).isAdmin, false);

    assert.equal((await fetch(`${base}/api/admin/users`, { headers: { cookie: frank } })).status, 403);
    const users = (await (await fetch(`${base}/api/admin/users`, { headers: { cookie: boss } })).json()) as AdminUserRow[];
    const row = users.find((u) => u.username === 'frank')!;
    assert.ok(row && users.some((u) => u.username === 'boss' && u.isAdmin));
    assert.equal(JSON.stringify(users).includes('scrypt'), false, 'no password hashes');

    assert.equal((await post('/admin/password', { userId: row.id, password: 'fresh-pass' }, frank)).status, 403);
    assert.equal((await post('/admin/password', { userId: row.id, password: '123' }, boss)).status, 400);
    assert.equal((await post('/admin/password', { userId: row.id, password: 'fresh-pass' }, boss)).status, 200);
    assert.equal((await fetch(`${base}/api/me`, { headers: { cookie: frank } })).status, 401, 'signed out everywhere');
    assert.equal((await post('/login', { username: 'frank', password: 'secret123', ...(await solved()) })).status, 401);
    assert.equal((await post('/login', { username: 'frank', password: 'fresh-pass', ...(await solved()) })).status, 200);
  });
});

describe('password', () => {
  test('a player changes their own password with the current one, and their other devices are signed out', async () => {
    const phone = await signUp('gina');
    const login = await post('/login', { username: 'gina', password: 'secret123', ...(await solved()) });
    const laptop = login.headers.get('set-cookie')!.split(';')[0];
    assert.equal((await post('/password', { current: 'wrong-one', password: 'brand-new' }, phone)).status, 400);
    assert.equal((await post('/password', { current: 'secret123', password: '123' }, phone)).status, 400);
    assert.equal((await post('/password', { current: 'secret123', password: 'brand-new' })).status, 401);
    assert.equal((await post('/password', { current: 'secret123', password: 'brand-new' }, phone)).status, 200);
    assert.equal((await fetch(`${base}/api/me`, { headers: { cookie: phone } })).status, 200, 'this device stays signed in');
    assert.equal((await fetch(`${base}/api/me`, { headers: { cookie: laptop } })).status, 401, 'the others are signed out');
    assert.equal((await post('/login', { username: 'gina', password: 'secret123', ...(await solved()) })).status, 401);
    assert.equal((await post('/login', { username: 'gina', password: 'brand-new', ...(await solved()) })).status, 200);
  });
});

describe('account approval', () => {
  test("a new account can't create or join games until an admin approves it, nor once it's disabled", async () => {
    const cookie = await register('newbie');
    const me = (await (await fetch(`${base}/api/me`, { headers: { cookie } })).json()) as PublicUser;
    assert.equal(me.status, 'pending');
    const host = await socketFor(await signUp('hostess'));
    const { code } = await call<{ code: string }>(host, 'room:create', {
      settings: { name: 'Approval table', isPublic: true, turnSeconds: 0 },
      seats: [{ kind: 'host' }, { kind: 'open' }, { kind: 'closed' }, { kind: 'closed' }],
    });
    const s = await socketFor(cookie);
    const seats = [{ kind: 'host' }, { kind: 'bot', botLevel: 'easy' }, { kind: 'closed' }, { kind: 'closed' }];
    await assert.rejects(call(s, 'room:create', { settings: { name: 'Mine', isPublic: false, turnSeconds: 0 }, seats }), /waiting for an admin/);
    const watching = await call<RoomView>(s, 'room:join', { code });
    assert.equal(watching.seats[1].kind, 'open', 'it may watch, but gets no seat');
    await assert.rejects(call(s, 'room:seat', { code, seat: 1, action: 'take' }), /waiting for an admin/);

    const statuses: string[] = [];
    s.on('account:status', ({ status }: { status: string }) => statuses.push(status));
    await setStatus('newbie', 'active');
    assert.equal(((await (await fetch(`${base}/api/me`, { headers: { cookie } })).json()) as PublicUser).status, 'active');
    await call(s, 'room:seat', { code, seat: 1, action: 'take' });
    await setStatus('newbie', 'disabled');
    await assert.rejects(call(s, 'room:create', { settings: { name: 'Mine', isPublic: false, turnSeconds: 0 }, seats }), /disabled/);
    assert.deepEqual(statuses, ['active', 'disabled'], 'told at once');
    // Nobody can disable an admin.
    const users = (await (await fetch(`${base}/api/admin/users`, { headers: { cookie: await bossCookie() } })).json()) as AdminUserRow[];
    assert.equal(users.find((u) => u.username === 'boss')!.status, 'active');
    assert.equal((await post('/admin/status', { userId: users.find((u) => u.username === 'boss')!.id, status: 'disabled' }, await bossCookie())).status, 400);
    assert.equal((await post('/admin/status', { userId: me.id, status: 'active' }, cookie)).status, 403);
    s.disconnect();
    host.disconnect();
  });
});

describe('online game', () => {
  test('two players and a bot play to the end, surviving a restart', async () => {
    const aliceCookie = await signUp('alice');
    const bobCookie = await signUp('bob');
    let alice = await socketFor(aliceCookie);
    let bob = await socketFor(bobCookie);

    const { code } = await call<{ code: string }>(alice, 'room:create', {
      settings: { name: 'Test table', isPublic: true, turnSeconds: 0 },
      seats: [{ kind: 'host' }, { kind: 'open' }, { kind: 'bot', botLevel: 'hard' }, { kind: 'closed' }],
    });
    const aliceView = await call<RoomView>(alice, 'room:join', { code });
    const aliceId = aliceView.seats[0].userId!;

    const lobby = await call<{ open: { code: string }[] }>(bob, 'lobby:list');
    assert.ok(lobby.open.some((r) => r.code === code), 'room listed in lobby');

    const bobView = await call<RoomView>(bob, 'room:join', { code });
    assert.equal(bobView.seats[1].name, 'bob');
    const bobId = bobView.seats[1].userId!;

    await assert.rejects(call(bob, 'room:start', { code }), /Only the host/);

    // Play a while, then restart the server mid-game. Listen before starting so the first turn isn't missed.
    const playing = autoplay(
      [
        { socket: alice, userId: aliceId },
        { socket: bob, userId: bobId },
      ],
      code,
      40,
    );
    await call(alice, 'room:start', { code });
    const mid = await playing;
    assert.equal(mid.status, 'playing');
    const seqBefore = mid.game!.seq;
    alice.disconnect();
    bob.disconnect();
    await server.close();
    await boot();

    alice = await socketFor(aliceCookie);
    bob = await socketFor(bobCookie);
    const restored = await call<RoomView>(alice, 'room:join', { code });
    assert.equal(restored.status, 'playing');
    assert.ok(restored.game!.seq >= seqBefore, 'game state restored');
    await call(bob, 'room:join', { code });

    const done = autoplay(
      [
        { socket: alice, userId: aliceId },
        { socket: bob, userId: bobId },
      ],
      code,
    );
    // Kick the loop off in case it is already a human's turn.
    const g = restored.game!;
    const turnUser = restored.seats[g.turn].userId;
    const starter = turnUser === aliceId ? alice : turnUser === bobId ? bob : null;
    if (starter) {
      await playAsBot(starter, code, g);
    }
    const final = await done;
    assert.equal(final.status, 'finished');
    assert.equal(final.game!.phase, 'over');

    const me = (await (await fetch(`${base}/api/me`, { headers: { cookie: aliceCookie } })).json()) as { gamesPlayed: number };
    assert.equal(me.gamesPlayed, 1);

    // The heroes the two people picked are counted for the admin, with the game, and the winner's as a win; the bot's aren't.
    assert.equal((await fetch(`${base}/api/admin/heroes`, { headers: { cookie: aliceCookie } })).status, 403);
    const heroes = (await (await fetch(`${base}/api/admin/heroes`, { headers: { cookie: await bossCookie() } })).json()) as HeroStat[];
    const people = final.seats.flatMap((s, i) => (s.kind === 'human' ? [i] : []));
    const picked = people.flatMap((seat) => final.game!.heroTeams[seat]);
    const count = (k: string) => picked.filter((x) => x === k).length;
    const winnerTeam = people.includes(final.game!.standings[0]) ? final.game!.heroTeams[final.game!.standings[0]] : [];
    for (const k of new Set(picked)) {
      const row = heroes.find((r) => r.kind === k)!;
      assert.ok(row && row.picks >= count(k) && row.games >= count(k), `${k} counted`);
      if (winnerTeam.includes(k as HeroKind)) assert.ok(row.wins >= 1, `${k} won`);
    }
    assert.equal(heroes.reduce((n, r) => n + r.picks, 0) >= 8, true, 'four each');

    // The game history has it, with its end-of-game report, for anyone signed in.
    assert.equal((await fetch(`${base}/api/history`)).status, 401);
    for (let pass = 0; pass < 2; pass++) {
      const history = (await (await fetch(`${base}/api/history`, { headers: { cookie: bobCookie } })).json()) as HistoryPage;
      const record = history.games.find((r) => r.code === code)!;
      assert.ok(record, 'listed in the history');
      assert.deepEqual([record.name, record.hostName, record.ranked, record.stopped], ['Test table', 'alice', true, false]);
      assert.deepEqual(record.players.map((p) => p.seat), final.game!.standings);
      assert.deepEqual(record.players.map((p) => p.place), [1, 2, 3]);
      assert.deepEqual(
        record.players.map((p) => [p.name, p.kind, p.points]),
        final.game!.standings.map((seat) => [final.seats[seat].kind === 'bot' ? botName(final.seats[seat], seat) : final.seats[seat].name, final.seats[seat].kind, final.game!.stats[seat].points]),
      );
      assert.ok(record.finishedAt >= record.startedAt && record.awards.length > 0);
    }

    // The computer player is on the leaderboard under its character's name, and so is the dragon.
    const botSeat = final.seats.findIndex((s) => s.kind === 'bot');
    const persona = final.seats[botSeat].persona!;
    assert.ok(persona, 'the bot drew a character');
    const board = (await (await fetch(`${base}/api/leaderboard`, { headers: { cookie: bobCookie } })).json()) as LeaderRow[];
    const bot = board.find((r) => r.npc === 'bot')!;
    assert.deepEqual([bot.username, bot.persona, bot.gamesPlayed, bot.points], [BOT_NAMES[persona], persona, 1, final.game!.stats[botSeat].points]);
    const dragon = board.find((r) => r.npc === 'dragon')!;
    assert.deepEqual([dragon.username, dragon.gamesPlayed, dragon.points, dragon.wins], [DRAGON_NAME, 1, final.game!.dragonStats.points, 0]);

    alice.disconnect();
    bob.disconnect();
  });

  test('a solo game against bots pauses when the player leaves', async () => {
    const cookie = await signUp('dave');
    const dave = await socketFor(cookie);
    const { code } = await call<{ code: string }>(dave, 'room:create', {
      settings: { name: 'Solo', isPublic: false, turnSeconds: 0 },
      seats: [{ kind: 'host' }, { kind: 'bot', botLevel: 'easy' }, { kind: 'bot', botLevel: 'normal' }, { kind: 'bot', botLevel: 'hard' }],
      startNow: true,
    });
    const view = await call<RoomView>(dave, 'room:join', { code });
    assert.equal(view.status, 'playing');
    const lobby = await call<{ open: { code: string }[]; mine: { code: string }[] }>(dave, 'lobby:list');
    assert.ok(!lobby.open.some((r) => r.code === code), 'private game is not listed');
    assert.ok(lobby.mine.some((r) => r.code === code), 'but shows under my games');

    dave.emit('room:unwatch', { code });
    await new Promise((r) => setTimeout(r, 300));
    const other = await socketFor(await signUp('erin'));
    const a = await call<RoomView>(other, 'room:join', { code });
    await new Promise((r) => setTimeout(r, 300));
    const b = await call<RoomView>(other, 'room:join', { code });
    assert.equal(a.game!.seq, b.game!.seq, 'nothing moves while the only player is away');
    other.disconnect();
    dave.disconnect();
  });
});

async function getJson<T>(path: string, cookie: string, body?: unknown): Promise<T> {
  const res = await fetch(`${base}/api${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { cookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  assert.ok(res.ok, `${path}: ${res.status} ${await res.clone().text()}`);
  return (await res.json()) as T;
}

describe('local players', () => {
  test('a player seated with their one-time code plays at the host device and gets the points', async () => {
    const hostCookie = await signUp('tablet');
    const kidCookie = await signUp('kid');
    const host = await socketFor(hostCookie);
    const kid = await socketFor(kidCookie);
    const { code: pairCode } = await getJson<{ code: string }>('/pair-code', kidCookie, {});
    assert.match(pairCode, /^\d{6}$/);

    const { code } = await call<{ code: string }>(host, 'room:create', {
      settings: { name: 'Family table', isPublic: false, turnSeconds: 0, gifs: true },
      seats: [{ kind: 'host' }, { kind: 'open' }, { kind: 'bot', botLevel: 'easy' }, { kind: 'closed' }],
    });
    const hostId = (await call<RoomView>(host, 'room:join', { code })).seats[0].userId!;

    const wrong = String((Number(pairCode) + 1) % 1_000_000).padStart(6, '0');
    await assert.rejects(call(host, 'room:addLocal', { code, seat: 1, username: 'kid', pairCode: wrong }), /Wrong code/);
    await assert.rejects(call(host, 'room:addLocal', { code, seat: 1, username: 'nobody', pairCode }), /no player/);

    const paired = new Promise<{ by: string; code: string }>((resolve) => kid.once('account:paired', resolve));
    await call(host, 'room:addLocal', { code, seat: 1, username: 'kid', pairCode });
    assert.deepEqual(await paired, { by: 'tablet', game: 'Family table', code });

    const seated = await call<RoomView>(host, 'room:join', { code });
    assert.equal(seated.seats[1].name, 'kid');
    assert.equal(seated.seats[1].controllerId, hostId);
    assert.equal(seated.seats[1].online, true, 'here because the host device is');
    await assert.rejects(call(host, 'room:addLocal', { code, seat: 3, username: 'kid', pairCode }), /already in this game/);

    // The code was used up.
    const { code: other } = await call<{ code: string }>(host, 'room:create', {
      settings: { name: 'Second', isPublic: false, turnSeconds: 0 },
      seats: [{ kind: 'host' }, { kind: 'open' }, { kind: 'closed' }, { kind: 'closed' }],
    });
    await call(host, 'room:join', { code: other });
    await assert.rejects(call(host, 'room:addLocal', { code: other, seat: 1, username: 'kid', pairCode }), /no active code/);
    await call(host, 'room:leave', { code: other });

    const reactions: RoomUpdate['reactions'] = [];
    host.on('room:update', (u: RoomUpdate) => {
      if (u.room.code === code) reactions.push(...(u.reactions ?? []));
    });
    const done = autoplay([{ socket: host, userId: hostId }], code);
    await call(host, 'room:start', { code });
    const final = await done;
    assert.equal(final.status, 'finished');

    assert.ok(reactions.some((r) => REACTION_BY_ID.get(r.id)?.group === 'happy'), 'pieces reaching home set off reactions');
    assert.ok(reactions.every((r) => REACTION_BY_ID.has(r.id)));

    const g = final.game!;
    // Colours are drawn at the start: find where each of them ended up.
    const kidSeat = final.seats.findIndex((s) => s.name === 'kid');
    const hostSeat = final.seats.findIndex((s) => s.name === 'tablet');
    assert.equal(final.seats[kidSeat].controllerId, hostId, 'still played at the host device');
    const kidMe = await getJson<PublicUser>('/me', kidCookie);
    assert.equal(kidMe.gamesPlayed, 1);
    assert.equal(kidMe.points, g.stats[kidSeat].points);
    assert.equal(kidMe.wins, g.standings[0] === kidSeat ? 1 : 0);

    const board = await getJson<LeaderRow[]>('/leaderboard', kidCookie);
    assert.equal(board.find((r) => r.username === 'kid')?.points, g.stats[kidSeat].points);
    assert.equal(board.find((r) => r.username === 'tablet')?.points, g.stats[hostSeat].points);
    assert.ok(board.every((r, i) => i === 0 || board[i - 1].points >= r.points), 'sorted by points');
    const kidRow = board.find((r) => r.username === 'kid')!;
    assert.deepEqual([kidRow.captures, kidRow.lost], [g.stats[kidSeat].captures, g.stats[kidSeat].lost], 'hits made and taken add up');
    assert.ok(kidRow.minutes >= 1, 'every counted game adds at least a minute');
    assert.equal(final.clockRunning, false);
    assert.ok(final.playedMs > 0);
    for (const [sort, value] of [
      ['lost', (r: LeaderRow) => r.lost],
      ['wins', (r: LeaderRow) => r.wins],
      ['games', (r: LeaderRow) => r.gamesPlayed],
      ['captures', (r: LeaderRow) => r.captures],
      ['minutes', (r: LeaderRow) => r.minutes],
      ['average', (r: LeaderRow) => r.points / r.gamesPlayed],
    ] as const) {
      const sorted = await getJson<LeaderRow[]>(`/leaderboard?sort=${sort}`, kidCookie);
      assert.ok(sorted.every((r, i) => i === 0 || value(sorted[i - 1]) >= value(r)), `sorted by ${sort}`);
    }

    host.disconnect();
    kid.disconnect();
  });
});

describe('leaderboard', () => {
  test('a game against computers alone does not count', async () => {
    const cookie = await signUp('loner');
    const s = await socketFor(cookie);
    const { code } = await call<{ code: string }>(s, 'room:create', {
      settings: { name: 'Practice', isPublic: false, turnSeconds: 0 },
      seats: [{ kind: 'host' }, { kind: 'bot', botLevel: 'easy' }, { kind: 'closed' }, { kind: 'closed' }],
    });
    const userId = (await call<RoomView>(s, 'room:join', { code })).seats[0].userId!;
    const done = autoplay([{ socket: s, userId }], code);
    await call(s, 'room:start', { code });
    assert.equal((await done).status, 'finished');

    const me = await getJson<PublicUser>('/me', cookie);
    assert.deepEqual([me.gamesPlayed, me.wins, me.points], [0, 0, 0]);
    const board = await getJson<LeaderRow[]>('/leaderboard', cookie);
    assert.ok(!board.some((r) => r.username === 'loner'));
    s.disconnect();
  });
});

describe('pause', () => {
  test('the host can pause and resume; nobody plays while paused', async () => {
    const hostCookie = await signUp('pauser');
    const host = await socketFor(hostCookie);
    const guest = await socketFor(await signUp('guesty'));
    const { code } = await call<{ code: string }>(host, 'room:create', {
      settings: { name: 'Pausable', isPublic: false, turnSeconds: 10 },
      seats: [{ kind: 'host' }, { kind: 'bot', botLevel: 'easy' }, { kind: 'closed' }, { kind: 'closed' }],
      startNow: true,
    });
    await call<RoomView>(host, 'room:join', { code });
    await call(host, 'game:pause', { code, paused: true });
    const paused = await call<RoomView>(guest, 'room:join', { code });
    assert.equal(paused.paused, true);
    assert.equal(paused.turnDeadline, null, 'no clock while paused');
    await assert.rejects(call(guest, 'game:pause', { code, paused: false }), /Only the host/);
    await assert.rejects(call(host, 'game:roll', { code }), /paused/);
    await new Promise((r) => setTimeout(r, 200));
    const still = await call<RoomView>(guest, 'room:join', { code });
    assert.equal(still.game!.seq, paused.game!.seq, 'bots wait too');

    await call(host, 'game:pause', { code, paused: false });
    const resumed = await call<RoomView>(guest, 'room:join', { code });
    assert.equal(resumed.paused, false);
    host.disconnect();
    guest.disconnect();
  });

  test('a paused game waits through a restart: still paused, first in the lobby, and plays on once resumed', async () => {
    const hostCookie = await signUp('longpause');
    let host = await socketFor(hostCookie);
    const { code } = await call<{ code: string }>(host, 'room:create', {
      settings: { name: 'Back next week', isPublic: false, turnSeconds: 10 },
      seats: [{ kind: 'host' }, { kind: 'bot', botLevel: 'easy' }, { kind: 'closed' }, { kind: 'closed' }],
      startNow: true,
    });
    // Newer games of the same player come after it in the lobby once it's paused and they're finished or waiting.
    const later = await call<{ code: string }>(host, 'room:create', {
      settings: { name: 'Another', isPublic: false, turnSeconds: 0 },
      seats: [{ kind: 'host' }, { kind: 'open' }, { kind: 'closed' }, { kind: 'closed' }],
    });
    await call<RoomView>(host, 'room:join', { code });
    await call(host, 'game:pause', { code, paused: true });
    const before = await call<RoomView>(host, 'room:join', { code });
    host.disconnect();
    await server.close();
    await boot();

    host = await socketFor(hostCookie);
    const lobby = await call<{ mine: { code: string }[] }>(host, 'lobby:list');
    assert.deepEqual(lobby.mine.map((r) => r.code).slice(0, 2), [code, later.code], 'the game still going comes first');
    const back = await call<RoomView>(host, 'room:join', { code });
    assert.deepEqual([back.status, back.paused, back.turnDeadline, back.game!.seq], ['playing', true, null, before.game!.seq]);
    await call(host, 'game:pause', { code, paused: false });
    const resumed = await call<RoomView>(host, 'room:join', { code });
    assert.equal(resumed.paused, false);
    // The game carries on: the host can roll on their turn, or the bot plays its own.
    if (resumed.seats[resumed.game!.turn].kind === 'human') await playAsBot(host, code, resumed.game!);
    else await new Promise((r) => setTimeout(r, 300));
    const on = await call<RoomView>(host, 'room:join', { code });
    assert.ok(on.game!.seq > before.game!.seq, 'play went on');
    host.disconnect();
  });
});

describe('connections', () => {
  test('each seated person shows how they are connected: good, then weak once they drop out', async () => {
    const amy = await socketFor(await signUp('amy'));
    const ben = await socketFor(await signUp('ben'));
    const { code } = await call<{ code: string }>(amy, 'room:create', {
      settings: { name: 'Links', isPublic: false, turnSeconds: 0 },
      seats: [{ kind: 'host' }, { kind: 'open' }, { kind: 'bot', botLevel: 'easy' }, { kind: 'closed' }],
    });
    await call(amy, 'room:join', { code });
    await call(ben, 'room:join', { code });
    const both = await call<RoomView>(amy, 'room:join', { code });
    assert.deepEqual(both.seats.map((s) => s.link), ['good', 'good', undefined, undefined], 'people only');
    const update = new Promise<RoomView>((resolve) => amy.on('room:update', (u: RoomUpdate) => u.room.seats[1].link === 'weak' && resolve(u.room)));
    ben.disconnect();
    const after = await update;
    assert.deepEqual([after.seats[0].link, after.seats[1].link, after.seats[1].online], ['good', 'weak', false], 'just gone: it may come back');
    amy.disconnect();
  });
});

describe('picking heroes', () => {
  test('has no clock: nobody is picked for while they take their time, or while their connection is briefly gone', async () => {
    const amyCookie = await signUp('heroamy');
    const benCookie = await signUp('heroben');
    const amy = await socketFor(amyCookie);
    let ben = await socketFor(benCookie);
    const { code } = await call<{ code: string }>(amy, 'room:create', {
      settings: { name: 'Slow pickers', isPublic: false, turnSeconds: 1 },
      seats: [{ kind: 'host' }, { kind: 'open' }, { kind: 'closed' }, { kind: 'closed' }],
    });
    await call(amy, 'room:join', { code });
    await call(ben, 'room:join', { code });
    await call(amy, 'room:start', { code });
    // Ben's phone locks while the first player picks.
    ben.disconnect();
    const team = ['archer', 'guardian', 'frost', 'thief'];
    for (let k = 0; k < 2; k++) {
      // Well past the turn clock and the grace an absent player gets for a move.
      await new Promise((r) => setTimeout(r, 300));
      const v = await call<RoomView>(amy, 'room:join', { code });
      const who = v.seats[v.game!.turn].name;
      assert.deepEqual([v.game!.phase, v.turnDeadline, v.game!.heroTeams[v.game!.turn]], ['hero', null, []], `${who} still picks, with no clock`);
      if (who === 'heroben') {
        ben = await socketFor(benCookie);
        await call(ben, 'room:join', { code });
      }
      await call(who === 'heroben' ? ben : amy, 'game:hero', { code, kinds: team });
    }
    const after = await call<RoomView>(amy, 'room:join', { code });
    assert.notEqual(after.game!.phase, 'hero');
    assert.deepEqual(after.game!.active.map((x) => after.game!.heroTeams[x]), [team, team], 'each picked their own');
    amy.disconnect();
    ben.disconnect();
  });

  test("one whose connection has been gone for minutes gets heroes picked for them, so the game can start", async () => {
    const amy = await socketFor(await signUp('heroamy2'));
    const ben = await socketFor(await signUp('heroben2'));
    const { code } = await call<{ code: string }>(amy, 'room:create', {
      settings: { name: 'Gone picker', isPublic: false, turnSeconds: 0 },
      seats: [{ kind: 'host' }, { kind: 'open' }, { kind: 'closed' }, { kind: 'closed' }],
    });
    await call(amy, 'room:join', { code });
    await call(ben, 'room:join', { code });
    await call(amy, 'room:start', { code });
    ben.disconnect();
    const first = await call<RoomView>(amy, 'room:join', { code });
    if (first.seats[first.game!.turn].name === 'heroamy2') await call(amy, 'game:hero', { code, kinds: ['archer', 'guardian', 'frost', 'thief'] });
    // Three minutes, at the tests' time scale.
    await new Promise((r) => setTimeout(r, 2500));
    const v = await call<RoomView>(amy, 'room:join', { code });
    const benSeat = v.seats.findIndex((s) => s.name === 'heroben2');
    assert.equal(v.game!.heroTeams[benSeat].length, 4, 'picked for them');
    amy.disconnect();
  });
});

describe('colours', () => {
  test('who plays which colour is drawn when the game starts, the colours left empty too', async () => {
    const host = await socketFor(await signUp('shuffler'));
    const seen = new Set<number>();
    const empty = new Set<number>();
    for (let n = 0; n < 8; n++) {
      const { code } = await call<{ code: string }>(host, 'room:create', {
        settings: { name: `Draw ${n}`, isPublic: false, turnSeconds: 0 },
        seats: [{ kind: 'host' }, { kind: 'bot', botLevel: 'easy' }, { kind: 'closed' }, { kind: 'bot', botLevel: 'easy' }],
        startNow: true,
      });
      const v = await call<RoomView>(host, 'room:join', { code });
      seen.add(v.seats.findIndex((s) => s.kind === 'human'));
      empty.add(v.seats.findIndex((s) => s.kind === 'closed'));
      assert.deepEqual([v.seats.filter((s) => s.kind === 'closed').length, v.seats.filter((s) => s.kind === 'bot').length], [1, 2], 'three players still');
      assert.deepEqual([...v.game!.active].sort(), v.seats.flatMap((s, i) => (s.kind === 'closed' ? [] : [i])));
      await call(host, 'room:leave', { code }).catch(() => {});
    }
    assert.ok(seen.size > 1, `the host sat at ${[...seen]} in eight games`);
    assert.ok(empty.size > 1, `the empty colour was ${[...empty]} in eight games`);
    // Two players sit opposite each other.
    const pair = await call<{ code: string }>(host, 'room:create', {
      settings: { name: 'Pair', isPublic: false, turnSeconds: 0 },
      seats: [{ kind: 'host' }, { kind: 'bot', botLevel: 'easy' }, { kind: 'closed' }, { kind: 'closed' }],
      startNow: true,
    });
    const two = await call<RoomView>(host, 'room:join', { code: pair.code });
    assert.ok(['0,2', '1,3'].includes(two.game!.active.join()), `opposite: ${two.game!.active}`);
    host.disconnect();
  });
});

describe('computer players', () => {
  test('each bot of a game draws a different character, and keeps it when its level changes', async () => {
    const host = await socketFor(await signUp('botmaster'));
    const { code } = await call<{ code: string }>(host, 'room:create', {
      settings: { name: 'Gods', isPublic: false, turnSeconds: 0 },
      seats: [{ kind: 'host' }, { kind: 'bot', botLevel: 'easy' }, { kind: 'bot', botLevel: 'normal' }, { kind: 'bot', botLevel: 'hard' }],
    });
    const view = await call<RoomView>(host, 'room:join', { code });
    const personas = view.seats.slice(1).map((s) => s.persona);
    assert.equal(new Set(personas).size, 3, 'no two alike');
    assert.ok(personas.every((p) => p && BOT_NAMES[p]));
    await call(host, 'room:seat', { code, seat: 2, action: 'bot', botLevel: 'hard' });
    const after = await call<RoomView>(host, 'room:join', { code });
    assert.deepEqual([after.seats[2].persona, after.seats[2].botLevel], [personas[1], 'hard']);
    host.disconnect();
  });
});

describe('sockets', () => {
  test('rejects sockets opened from another site', async () => {
    const cookie = await signUp('mallory');
    await assert.rejects(socketFor(cookie, 'https://evil.example'), /forbidden/);
  });
});
