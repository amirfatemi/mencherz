# Mencherz ✈ — Aeroplane Chess online

A browser version of **Aeroplane Chess** (Flying Chess, the game behind *Battle Ludo*), built to be played online with friends. Players sign up with a username and password, create a game, and share an invite link or code. Others join, and empty seats can be filled with computer players.

**Live:** https://mencherz.shahvar.cloud. It runs on Cloudflare Workers with a Durable Object; see [DEPLOY.md](DEPLOY.md).

The same game server runs in two places:
- on **Node** (below), for local play and tests, and for Docker
- on **Cloudflare**, in a Durable Object (`worker/index.ts`)

## Run it

Requires **Node.js 22.18 or newer**. The server runs TypeScript directly with Node's built-in type stripping and stores data in Node's built-in SQLite.

```bash
npm install
npm run dev          # API on :3000, web app with hot reload on http://localhost:5173
```

Production:

```bash
npm run build        # builds the web app into dist/client
npm start            # serves the app and the API on http://localhost:3000
```

Docker:

```bash
docker build -t mencherz .
docker run -p 3000:3000 -v mencherz-data:/data mencherz
```

### Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `HOST` | `0.0.0.0` | Bind address |
| `DB_PATH` | `data/mencherz.db` | SQLite file (users, sessions, saved games) |
| `COOKIE_SECURE` | `false` | Set to `true` when served over HTTPS |
| `TRUST_PROXY` | `false` | Set to `true` behind a reverse proxy, so rate limiting sees real client IPs |
| `ALLOWED_ORIGINS` | – | Comma-separated extra origins allowed to open a game socket. The server's own host is always allowed. |
| `ADMINS` | – | Comma-separated usernames that are admins. On Cloudflare, it is set in `wrangler.toml` `[vars]`. |

Behind a reverse proxy, forward WebSocket upgrades for `/ws` and keep the original `Host` header.

Cloudflare, locally and live:

```bash
npm run cf:dev       # builds, then runs the Worker and its Durable Object on http://localhost:8787
npm run deploy       # builds, then deploys to Cloudflare (needs `wrangler login` or CLOUDFLARE_API_TOKEN)
```

## What's in the game

- **Accounts:** username + password (scrypt-hashed), with sessions in an httpOnly cookie.
  - Signing in and signing up ask a small sum ("What is 3 + 5?"). Each sum works once.
  - **Approval:** a new account waits for an admin to approve it. Until then it can sign in, look around and watch games, but not create or join one (nor be seated at someone's device); the lobby says so, in English and Persian. Accounts from before approvals existed are active.
  - **Admins** (named in `ADMINS`) get an Admin page. It lists every player, new ones waiting for approval first, and can approve, disable or re-enable an account, and set a new password for anyone, which signs that player out everywhere. A disabled account can't create or join games either. The lobby tells an admin when new players are waiting. Admins themselves can't be disabled.
  - **Change password:** in Settings, with the current password. Other devices are signed out.
- **Lobby:**
  - Create an online game, or play together on one device. Any seat can be a computer player. Each computer player of a game draws a different character, whatever its colour, which names it and sets how it plays (its level sets how well): **Ares ⚔️** the hunter goes for knock-outs and ends his moves just behind other pieces; **Apollo ☀️** the racer runs his pieces home first and steers clear of magic boxes; **Poseidon 🔱** the bomber loves power squares, magic boxes, super bombs, zombies and hell bridges, and picks the bomb engineer; **Athena 🦉** the strategist weighs it all and keeps her pieces out of reach, at every level. Each also picks heroes it likes.
  - Join by code or invite link.
  - A list of open public games, which can be joined, or watched once they're in progress.
  - "Your games", which lets you resume any game and flags the ones where it's your turn.
  - A leaderboard of every player's total points, average points per game, games and wins. The computer players count there too, by character (Ares, Apollo, Poseidon, Athena), and so does the dragon.
  - **Game history:** every finished game that counted (practice games against computers alone are left out), newest first, 5 to a page, filtered by winner and by length (under 30 minutes, 30–60, over 60). Tapping one shows when it started and ended, how long it took, who played (bots too, and who left), the final table, the highlights and the medals won: its whole end-of-game report. Each report is worked out once, the first time it's asked for, and kept with the game (`server/history.ts`).
- **Waiting room:** four seats, Seat 1 to Seat 4, with no colour (the new-game dialogs number them the same way). The host sets each seat to *open*, *computer (easy / normal / hard)* or *nobody*, and can remove players, change settings and start the game. Players can switch to any free seat, but the seat doesn't decide the colour: when the game starts, everyone, bots too, is dealt a colour at random. With three players the colour left empty is random too, and two players sit opposite each other (yellow and green, or blue and red).
- **Connection dots:** a small dot by each person's name, in the waiting room, on the scoreboard and on the board by their hangar: 🟢 connected (heard from in the last half minute; the app pings every 20 seconds), 🟡 weak (gone quiet, or just dropped out and may come back; it blinks), 🔴 gone for a minute or more (their turns are played for them). A person's own dot turns yellow at once when their own device loses the connection.
- **Game:**
  - The server decides every roll and move. Everyone sees the board the same way round: yellow top-left, blue top-right, green bottom-right, red bottom-left.
  - The dice takes the colour of whoever is rolling. A tap rolls it. Held down, it turns in the hand, glowing; let go, it tumbles in slow motion for everyone and slows down to its number, with a thud (in games with cinematic moments on).
  - Animations for rolls, steps, jumps, flights and captures.
  - Hovering a plane previews its move and which planes it would knock out.
  - Players always make their own move, even when only one is possible.
  - Pieces are glossy pawns or airplanes; switch with the toggle under the player list. Two or more pieces of one colour on a square show as one piece with a count.
  - On touch screens, the first tap on a piece shows its move and the second tap makes it.
- **Playing on one device:** in the waiting room, any seated player can tap **📱 Add player here** on an open seat and enter another player's username and one-time code. That player gets the code from **Settings → Play on someone else's device** on their own phone. It has 6 digits, works once, expires after 10 minutes and is burnt after 5 wrong tries. The seat is then played from the adding player's device, while the points, games and wins go on the seated player's own record.
- **Reaction GIFs:** a GIF pops up over a player's hangar for 8 seconds.
  - Happy ones show when your piece gets home, when you knock out or bomb a piece past the middle of its route, or on a double kill or more.
  - Sad ones show when that happens to your piece, after three sixes, and after three turns in a row with nothing out of the hangar.
  - Opening a magic box always shows one: happy for a vest or an empty box, sad for a bomb, ice or lost points.
  - Each game deals them like a shuffled deck: no GIF comes back until every GIF of its group has been shown, and a new round never opens with the one that closed the last.
  - The GIFs are Giphy links in `shared/reactions.ts`, and each game can turn them off.
- **A roll that can't be played** stays on the dice until the next roll, and the next player goes at once (no pause, bots included).
- **Turn timer:** off, or 10–90 s. When time runs out, the move is made for the player. Picking heroes before the game has no clock: each takes as long as they like (only someone whose connection has been gone for three minutes gets heroes picked for them, so the game can start). The host can **pause** the game, which stops the clock and all turns, bots included, and resume it later.
- **Absent players:** a player who closes the tab has their turns played for them, so the others can carry on. A game where no human is present pauses.
- **Auto-save:** every change is written to SQLite, and games survive a server restart. Leaving mid-game hands your seat to a computer player.
- **Backups:** once a month the live server backs up all accounts, games and records, as gzipped JSON, to a draft release of this repository, keeping a year's worth; an admin can back up now or restore one from the Admin page (see DEPLOY.md).
- **Game clock:** the scoreboard shows the time played (pauses left out), and the results the whole game's length.
- **End-of-game report:** with the results come the game's highlights (player of the match, top hunter, biggest hit, longest kill streak, demolition expert, frequent flyer, six machine, unluckiest) and the medals each person won.
- **Medals and titles** (`shared/awards.ts`): in games that count, players win medals for good (Rocket, Hunter, Triple kill, Sniper, Demolisher, Untouchable, Dragon slayer, Phoenix), shown on the leaderboard and the Settings page. A title comes with total points: Rookie, Pilot (150), Captain (500), Ace (1200), Legend (2500).
- **Cinematic moments 🎬:** the board shakes when a super bomb goes off; double kills, knocked-out kings and revenge play in slow motion with a short banner. A game setting, like the GIFs.
- **Sounds:** short sounds for the dice, steps, jumps, flights, knock-outs, bombs, boxes, pieces home and wins, made with the Web Audio API (no files). The 🔊 button turns them off.
- **Version:** the top bar (and the sign-in page) shows the version, build date and commit, e.g. `v1.0.0 · 2026-10-23 · 5d3749c`.
- **Full screen:** the ⛶ button in the top bar fills the screen with the game. On an iPad or phone, *Add to Home Screen* installs it as an app that always opens full screen (iPhones only allow full screen this way).
- **Stats:** points, average points per game (points ÷ games), games played, wins, hits made and taken, and minutes played per user, on the leaderboard (sortable by any of them) and on the Settings page. A game counts only if at least two people played it (`RANKED_MIN_PEOPLE` in `shared/scoring.ts`), so games against computers alone are practice.

### Rules (defaults are the classic ones)

1. Each player starts with four planes in the hangar. A **5 or a 6** launches one to the takeoff spot (by default; a game can make it a 6 only, or any even number), and a 6 also gives another roll.
2. Planes go clockwise around the 52-square track, whose squares are coloured in rotation.
3. **Colour jump:** landing on your own colour jumps you 4 squares ahead to the next square of your colour.
4. **Flight:** landing on your colour's ✈ square flies you 12 squares ahead along the dashed line. A plane sitting on the home-column square the flight crosses (the opponent's third home square) is sent back to its hangar. A bomb sitting there (the dragon's, or one an earthquake dropped) blows the flying plane out of the air instead, halfway, back to its hangar (a vest saves it, and it lands as usual). You get at most one jump and one flight per move, in either order (jump → fly, or fly → jump).
5. **Capture:** ending on an opponent sends it back to its hangar. This is checked at every landing point in a jump/flight chain. A knock-out ends the move on that square: no jump or flight follows it, even from your own colour or your ✈ square. Knocking out the piece on the crossed home square doesn't stop a flight, since the plane flies over it. Your own planes stack.
6. After a full lap, planes turn at the arrow into their home column. An overshoot bounces back from the centre.
7. **Three sixes** in a row: every piece not yet in the centre goes back to the hangar.
8. **Bomb 💣:** after that penalty, the same player drops a bomb on any empty track square (home columns can't be bombed). The next piece to land there goes back to its hangar, whoever it belongs to. Passing over a bomb is safe. The bomb's owner scores as for a knock-out.
9. **Magic box 🎁:** before the first roll, everyone hides one box on a track square, in turn order. Any piece landing on it opens it, the owner's included, and one of these happens at random:
   - a bomb, which sends the piece home and scores for the box's owner
   - a protective vest 🦺: the player puts it on one of their pieces, in the hangar or out, and it stays on that piece (knock-outs included) until it stops a bomb
   - +20 points
   - −10 points
   - ice 🧊, which locks the piece on that square (no jump or flight from it) for its owner's next three turns. Other pieces can still knock it out.

   What was inside shows on a card for 3 seconds while the game waits.
10. **Walls 🧱:** two or more pieces of one colour on a track square make a wall. Other colours can't pass it by stepping or with a colour jump (a move that would is not allowed, and a colour jump that would just doesn't happen). Flights ✈ and bridges go over it. Landing exactly on a wall knocks out every piece in it, each scored. Your own pieces pass your own walls.
11. **Kings 👑:** each colour's first piece wears a crown. Knocking out a king counts ×1.5. A king knocking others out scores like any piece: only losing it costs more.
12. **Power square ⚡:** one track square moves to a random free square every 5 rounds (never a flight square). It's painted purple with a gold sparkle: nobody's colour, so nobody jumps from it. A number on it shows the rounds left before it moves. Ending a move on it lets you pick:
    - **Heaven bridge 🌈:** you pick a free start square; the bridge leads 10 squares ahead. The first piece to land on its start, yours included, is carried there, and the bridge is gone. It does nothing for a piece whose route turns home before its end. On the board a bridge shows only its two ends: its icon in a solid ring at the start, smaller in a dashed ring at the end.
    - **Hell bridge 🔥:** the same, but 20 squares back (or to the piece's takeoff spot, if it hasn't come that far).
    - **Magic box 🎁:** hide a new magic box on any free square. Whoever lands on it first opens it, you included.
    - **Safe square 🛡:** pick a track square (not a home column), even one your piece stands on. For 2 rounds your pieces there can't be knocked out; others can still land there and share it.
    - **Ambush 🏹 (شبیخون, once called the Sirat bridge):** pick another player. For 10 rounds a second flight line crosses their home column. The corner square holding the ✈ that flies over it is two triangles of two colours, and the second colour now flies too, from its triangle to the square of its colour on the far side (if that doesn't take it past its own turn home). Every flight over the column knocks out every piece in it, not only the middle one.

    - **Super bomb 💥:** put a big bomb on a free track square. The first piece to land on it blows up, and so does every piece within 3 squares ahead or behind, whatever its colour, the owner's included. Home columns are out of reach; a vest or the piece's own safe square saves it. The owner scores each opponent piece blown up as a knock-out. It's on offer only from round 15, never while the dragon is out, and once someone picks it, not again for 15 rounds (its button is greyed and says why: the rounds left, or 🐉).
    - **Zombie 🧟:** a zombie comes in on a random free track square. It belongs to nobody and, like the dragon, moves with every roll, but backwards, round the track only (never up a home column), and before the dragon: each roll moves the zombies first, then the dragon, then the player. It stays, round and round, until someone knocks it out.
      - Where it stops it bites every piece and hero (but one on its own safe square): each goes back to its hangar. Only a king bitten makes them multiply: it rises as a zombie of its own, on a random free square, never with another zombie. There are 4 zombies at most (a zombie dragon besides); past that a bite still sends the piece home, and nobody can summon another.
      - Landing on a zombie knocks it out for 2 points and ends the move there, like any knock-out; the archer and the dragon rider knock them out too. The dragon rider goes in a piece's place against a bite, a guardian keeps the pieces near it safe from bites, and a frost mage freezes zombies near it for 4 rolls. A zombie that stops on a bomb blows up with it, paying the bomb's owner 2 (a super bomb takes the pieces around along, as usual). It opens no magic box, and the dragon can't eat it.
      - A zombie and the dragon meeting (either stopping on the other) makes the dragon a zombie dragon, green with a zombie badge: it goes the dragon's route backwards, home columns too, bites like a zombie, sets off no bomb, and stays until a piece lands on it (40 for a king, 5 for any other piece, and it counts as slaying the dragon). For the dragon it's as good as eaten: the next one comes 10 rounds later, and if nobody has slain the zombie dragon by then, both are in the game. Only one zombie dragon is on the board at a time.

    The ambush can be picked once a game: whoever picks it first uses it up for everyone. Magic boxes and safe squares can be picked any number of times. The heaven and hell bridges rest 15 rounds after each use (each on its own); the super bomb and the zombie come from round 15, never while the dragon is out, 15 rounds apart (each on its own), and a zombie only while there are fewer than 4.

    A bridge ends the move where it puts the piece down. Bombs, boxes and bridges can't go on the power square.
13. **Surprise events 🌪:** every 15 rounds one happens at random, announced with a banner and a sound. Each lasts 5 rounds but the earthquake, which happens once: a storm (no flights and no colour jumps), gold rain (pieces reaching the centre score ×1.2), an earthquake (every bomb, super bomb and magic box jumps to another free square; a bomb on the track may land in a home column too, any but its owner's, and one already in a home column, like the dragon's, only ever jumps to another home-column cell; boxes stay on the track), a dark night (knock-outs score ×1.2) or fog (bombs, super bombs, magic boxes and bridges can't be seen, by bots either, though they still work). While one lasts, a card between the dice and the board (the scoreboard, on a wide screen) says in Persian what it is, what it does and how many rounds are left.
14. **Bounty on the leader 🎯:** whoever leads on points (alone) gets a MOST WANTED poster by their hangar. Knocking out one of their pieces, bombs included, pays the bounty on top: it starts at 3, grows by 1 each time their turn comes round in the lead (up to 8), and starts again at 3 once claimed. It's meant to make the leader a little juicier, not to outweigh the knock-out itself.
15. **Dragon 🐉:** after 20 rounds a dragon appears on a random free square and goes once round its route (88 squares). It belongs to nobody and moves with every roll, as far as the dice says: the dice shows its number first, then the dragon moves, then the player moves. Its route is the track and, at each arrow square, up that home column to the end and back. A number by it shows the squares left of its lap.
    - Any piece where it stops is eaten (back to the hangar), unless on its own safe square. It sets off no bomb or box and takes no bridge.
    - Two sixes in a row: it leaves a bomb where the second one takes it; a third six in a row leaves a super bomb where that one takes it, in a home column too (a super bomb there blasts that column 3 cells either side). The dragon's bombs blow up whoever lands on them.
    - It plays like a player: every piece or hero it eats, blows up or catches with its bombs scores for it, worth what knocking it out would pay (a hero 15, the guardian 20). Its points, takes and times slain show as a row of the scoreboard, with a place by its points like everyone else's (those below it move down one; at the end the players keep their medals), and on the leaderboard, where it counts like a player. Its bombs in a home column stay in the home columns until one goes off: an earthquake moves them only to other home-column cells, any colour's.
    - A king that lands on it, in a home column too, slays it for 40 points; any other piece for 5. With kings off, every piece counts as a king.
    - If nobody slays it, it explodes when its lap is done, back where it started: it stops there, a 1, 2, 3 is counted on the board, then it goes off, taking the pieces on its square and one square either side (a vest or safe square saves them).
    - Whoever slays it, a king too, or if it explodes, the next one comes 15 rounds later, on a random free square, but not while zombies are about: one big danger at a time (likewise, nobody can summon a zombie or pick a super bomb while the dragon is out). So the zombie dragon below can't come about as things stand. While it's away, the scoreboard shows under its name how many rounds until it comes (⏳).
16. **Heroes 🦸:** a hero is a fifth piece. Before the game starts (before the magic boxes go down), each player picks four of the 11 heroes, one of each kind, and keeps those for the whole game: attack (archer, bomb engineer), defence (guardian, healer, dragon rider), control (frost mage, wizard, jester, trickster) and points (thief, death). The picker shows them in those four groups; picking another in a group swaps it in. So nobody stacks up one kind of power. Any roll that would launch a piece (a 5 or a 6, by default) can bring one of them on instead, from the fifth piece 🦸 in the middle of the hangar (it glows; a tap shows the four to pick from), but only one hero is on the board at a time, even while it still waits at the takeoff spot. A hero that leaves the board, knocked out or done, rests before that player can bring it on again, the strongest longest: the archer 30 rounds, the thief 20, death, the wizard and the bomb engineer 16, the frost mage, the dragon rider and the trickster 12, and the guardian, the healer and the jester 8 (each card in the picker says; the bench, two by two in the hangar like the pieces, shows ⏳ and the rounds left); the other three can come on meanwhile. How often people pick each hero, and how those games went, is counted on the admin page, to balance them by. The same goes once every piece is home. It comes on at the player's takeoff spot, like a piece just launched, where nothing can reach it; its first move takes it onto the track. A player with every piece home isn't out of the game: they keep taking turns, and play on with their heroes until the game ends.
    - It goes round the track only, never up a home column, for 52 squares (one lap), then leaves, and can be brought on again. The archer, which goes either way, has a number by it showing the squares it has left. Moving it uses the roll, like moving a piece. It takes no colour jump, flight, bridge or power square, and can't pass another colour's wall.
    - Only the archer knocks out pieces and heroes where it stops (scored as usual), and death kings and heroes; the others just have their power, and can stop where others stand and leave them be. A bomb where a hero stops blows it up. Knocking out a hero pays 8 (the guardian 12).
    - A magic box where a hero stops opens for it, after its power. For most it holds any of the five: a bomb takes the hero off the board (scoring for the box's owner), a vest goes on the hero, ice locks it for its player's next three turns. The thief always finds +20; the bomb engineer +20 or a vest for one of its player's pieces; the guardian always a vest, which its player puts on any piece of theirs (on the hero itself when every piece is home).
    - **Archer 🧝🏹:** the one hero that knocks out pieces and heroes. Goes forward or back with each roll, as its player likes (but not back off the takeoff spot). Tapping it shows both ways on the board, «جلو» and «عقب», to pick one. Landing on the dragon it slays it as a plain piece.
    - **Bomb engineer 👷🧨:** takes over a bomb of another colour it stops on (passing over one isn't enough): the bomb stays where it is but is its player's now (no points for it). The dragon's bombs stay the dragon's. No bomb hurts it. When its lap is done its player puts down a super bomb anywhere free; then the engineer counts to three where it stands and goes off, taking opponents' pieces and heroes on its square and one either side (scored for its player). Its own player's pieces are never hurt.
    - **Guardian 💂🛡️:** while it's on the board, its player's pieces on its square and two either side can't be knocked out, eaten by the dragon or bitten by a zombie, however often; it stays too. Bombs and blasts still get them. Knocking out the guardian itself pays 12.
    - **Frost mage 🥶❄️:** where it stops, other colours' pieces and heroes on its square or one square either side freeze for three of their turns, and the dragon and zombies there stand still (❄️) for the next 4 rolls, eating and biting nobody.
    - **Thief 🥷💰:** knocks nobody out; where it stops it robs every other colour's piece and hero there of 1.5 times what knocking it out would have paid (kings, revenge, how far it had come and the dark night all count), takes their vests, and the bounty if the leader is one of them. The owner loses no more than they have; the thief gets it all. Robbing another colour's thief makes it the king thief 👑 (a crown on its token for the rest of its life), and it takes three times as much from that thief. A magic box always gives it +20.
    - **Dragon rider 🐲🔥:** the hunter of dragons and zombies. The first time the dragon would eat or blow up one of its player's pieces, or a zombie bite one, the rider goes in their place (not from the takeoff spot). It knocks out every zombie where it stops (a zombie dragon for a king's prize), and landing on the dragon it slays it for a king's prize (40).
    - **Wizard 🧙‍♀️🪄:** where it stops, other colours' pieces there, but kings, are charmed: for five rounds they're drawn in its player's colour and its player moves them round the track as a hero would, never up a home column, so past their own turn home too. They knock out anyone but the player's own, and anyone else can knock them out, their own colour too. Then they're their owners' again, where they stand (from their first square if they're past their turn home). It knocks nobody out.
    - **Death 💀⚰️:** knocks out kings and other colours' heroes; other pieces where it stops it leaves alone. For each king it also sends one of that colour's pieces in the centre back to its hangar, and takes the 20 points it brought home. (With kings off, any piece counts as a king.)
    - **Healer 🧑‍⚕️🩺:** while it's on the board, the first of its player's pieces to be knocked out (by a bomb or the dragon too) comes back on the healer's square instead of the hangar (on the takeoff spot while the healer waits there). Once each time it comes on.
    - **Jester 🤡🎪:** where it stops, other colours' pieces on the track within two squares either side are turned round: for their owners' next two turns they move backwards, with no colour jump, flight or bridge, never further back than their first square. A 🤡 on them shows it.
    - **Trickster 🎩🃏:** while it's on the board, its player may, at the start of any of their turns and before rolling, swap one of their pieces on the track with any other colour's piece on the track: tap one of theirs (marked 🎩), then the other piece (marked 🎩 in turn), and each goes where the other stood (neither past its own turn home). Once each time it comes on.
17. The game goes on after the first player is home. Once the second player has all four planes in the centre, it goes on 20 more rounds (a 🏁 chip by the scoreboard counts them down) and then ends, or sooner if only one player is left. By default the most points wins (see below). In the classic race, the first player home wins.

### Points

By default the game is scored, so knocking pieces out pays as well as racing:

| | Points |
| --- | --- |
| The first player to bring all four pieces home | 150 |
| A piece reaches the centre | 20 |
| Knock out a piece in the first half of its track (squares 1–25) | 4 |
| …between halfway and the last 15% (26–42) | 6 |
| …in the last 15% (43–50) | 8 |
| Fly over a piece in its home column (only the opposite player's flight can) | 20 |
| **Revenge:** knock out whoever last knocked out one of yours | ×1.5 (once per knock-out received) |
| **Double kill:** a piece's second knock-out since it left the hangar | ×1.5 |
| **Triple kill** and later: its third knock-out and each one after | ×2 |
| **King:** knock out a king | ×1.5 |
| A magic box that gives points | +20 |
| A magic box that takes points | −10 |

Bonuses multiply, and a single knock-out is capped at 150.

The numbers are kept small, with the first-home bonus the biggest award: it went from 100 to 150 in November 2026 (200 for a day, when the first player home won nearly every game), so it is about a sixth of all the points a game hands out. They were balanced with bot games played to third place: knock-outs make up about a fifth of all points. They have come down twice: from 10/15/20/40, when a busy hunter could collect close to the first-home bonus before anyone finished, and the three track values from 5/7/10 to 4/6/8 (with the bonus for hitting with the king dropped) after a game where the runner-up out-scored the first player home.

The game goes on after the first player finishes, until 20 rounds after the second one does (or only one player is left). Places go by points, with ties broken by pieces home and then finishing order, so finishing first nearly always decides the winner, and knock-outs settle the places behind.

The values live in `shared/scoring.ts`. The scoreboard next to the board replaces the game log. For each player it shows pieces home (🏁), hits made (💥, bombs and magic-box bombs included) and hits taken (🤕).

The full rules and scoring are also in the game, in Persian, under **📖 آموزش**.

**Difficulty** (per game) sets how mean the dice is:

| Difficulty | Dice |
| --- | --- |
| Normal | Fair. |
| Hard (the default) | A roll that would be a third six, or that would let a piece land on a bomb, is 2.5× as likely as any other face. |
| Easy | Those same rolls are half as likely. |

The weights live in `shared/dice.ts`.

**House rules** (set per game):
- How to win: most points / first to bring all four home (classic race)
- Difficulty: easy / normal / hard (default)
- Launch on a 6 / on a 5 or 6 (default) / on any even number
- Extra roll on a 6 (on or off)
- Three sixes: all pieces go back / the planes moved on the sixes go back / the turn just ends / nothing happens
- Bombs after a three-sixes penalty (on or off)
- Magic boxes (on or off)
- Power square (on or off)
- Walls (on or off)
- Kings (on or off)
- Surprise events, bounty on the leader, dragon, heroes (each on or off)
- Cinematic moments (on or off)
- Reaction GIFs (on or off)
- Home: bounce back on overshoot / exact roll needed
- Colour jumps (on or off)
- Flights (on or off)
- Flight knock-out (on or off)
- Extra roll after a capture (on or off)
- Play on until 20 rounds after the second player is home (default), or stop at the first player home

## Code layout

```
shared/     game logic, used by both server and browser
  board.ts    board geometry and position numbering
  rules.ts    pure rules engine: createGame / planMove / applyRoll / applyMove
  ai.ts       computer players (easy = mostly random, normal = greedy, hard = greedy + danger avoidance) and their characters, bomb and box placement.
              Bots knock a piece out whenever they can; failing that, they bring a piece home if they can.
  dice.ts     dice weights per difficulty
  reactions.ts reaction GIFs and when they show
  timing.ts   animation lengths (the server waits for them before a bot moves)
  protocol.ts socket events and view types
  wire.ts     the WebSocket frames (a small Socket.IO-like protocol: events and acks)
  socket-client.ts  reconnecting client for it, used by the browser and the tests
server/     the game server, independent of where it runs
  core.ts     puts it together: /api requests and /ws connections
  hub.ts      rooms, broadcasts and acks over plain WebSockets
  auth.ts     sign-up/in, sessions, login rate limit, one-time codes, account approval, leaderboard
  history.ts  the game history: each finished game's end-of-game report
  backup.ts   monthly backups to a draft GitHub release, and restoring one (backup-cli.ts opens a file)
  rooms.ts    lobby, seats, turn flow, bots, timers, persistence
  db.ts       SQLite schema, behind an interface both runtimes implement
  app.ts, index.ts, sqlite.ts   the Node runtime: Express for the client, `ws`, node:sqlite
worker/     the Cloudflare runtime: static assets, plus a Durable Object (MencherzHub) running server/core.ts on its SQLite storage
client/     React + SVG (Vite)
  src/components/Board.tsx   board, planes, move preview
  src/useRoomStream.ts       joins a room and plays its updates in order, with animations
```

The board follows Battle Ludo's layout. Each hangar sits in a corner, and the track winds around it with deep rectangular squares and triangle squares at the corners. A flight goes from one inner corner to the next.

Positions are seat-relative (`shared/board.ts`):
- `-1` hangar
- `0` takeoff
- `1–50` track. Square 1 is the triangle sharing the takeoff's corner square, so a 1 from takeoff lands right next to it. Your colour's squares are 2, 6, 10, …, 50, the ✈ square is 18, and the arrow square into your home column is 50.
- `51–55` home column
- `56` centre

Saved games from earlier board numberings are converted when the server loads them (`server/migrate.ts`).

## Tests

```bash
npm test             # rules engine + full online games over real sockets (incl. a server restart)
npm run typecheck
```
