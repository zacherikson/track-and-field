# Track Royale

A touch-first, mobile-browser track & field game: five events, two thumbs.
Starring **Juno**, an original sprinter. Everyone's a stick figure for now; Juno's
drawn art is ready to switch back on (see [src/athletes/sprites/](src/athletes/sprites/README.md)).
Plain HTML5 Canvas + vanilla ES modules. No framework, no build step.

**Status:** all five events playable (100m Dash, 110m Hurdles, Long Jump, Pole
Vault, Javelin), against High School, Collegiate or Pro rivals, plus a 4×100m relay and a
cycling time trial under Special Events.

## Play on your phone

Open https://zacherikson.github.io/track-and-field/ in your phone's browser and
turn the phone sideways. Every push to `master` republishes it through
[`.github/workflows/pages.yml`](.github/workflows/pages.yml); Pages lets
phones reuse the page for 10 minutes, so the game checks for a newer build as it opens
and reloads into it (`src/core/update.js`).

**One-time setup:** in the repo's **Settings → Pages → Build and deployment**, set
**Source** to **GitHub Actions**. On a free GitHub plan Pages only publishes
public repos, so the repo must be public (or the account on GitHub Pro).

## Run locally

ES modules don't load from `file://`, so serve the folder over HTTP:

```sh
python3 -m http.server 8000        # or: npx serve .
```

Open http://localhost:8000. To test on a phone on the same Wi-Fi, open `http://<computer-ip>:8000`.

- `?debug` in the URL shows fps, cadence, target speed and speed.
- Keyboard: ← / → (or Z / X) are the left and right thumbs, Space leans at the finish. Esc quits a race.

## Late hits

Once an event is over, everyone who took part hangs around where it finished
(past the finish line, round the pit) until the next one, and you can go and
beat them up, NFL Blitz style. There's no cut: once you've crossed the line and
pulled up (or got to your feet after your last attempt), the fight controls
appear right where you are, and each rival joins in as they come to a stop, so
finishing first means getting the first hits in. After a field event the
rivals walk over to you. The results come up at the top of the screen over
the stands, with Race again and Menu along the bottom on the ad boards,
leaving the track clear. In a tournament it's two pages: first the event's
results (places, marks and the points each scored), then **Standings ›** for
the overall totals, with Next (or New tournament after the last event) and
Quit. Everyone walks about normally until a fight starts; then the
fists come up.
Left thumb: drag to walk. Right thumb: PUNCH, KICK, SLAM (grab, hoist overhead,
slam down), and hold 😀 then drag to an emote on the wheel. Three punches in a
row knock someone down. Hits leave bruises, black eyes and a bit of blood,
which stay on everyone until you go back to the menu. Nothing counts: it's for
fun. The computer rivals leave you alone until you hit one or emote in their
face; then they come after you, and gloat once they've put you down. In live play it's the
other players, and each phone decides its own player's hits. Keyboard: arrows
or WASD, J / K / L, 1-6 for emotes.

## Where you play

Each mode has a venue of its own ([`src/render/venues.js`](src/render/venues.js)):

- **Training** — a rundown community track. Overcast, faded surface worn to
  dirt, chalk lines, dry unmown grass, rusty blocks, pine woods behind a
  chainlink fence. No stand, because nobody came.
- **High School** — Westfield High: brick-red track, mowed stripes, a couple of
  small bleachers with a few parents on them, the town behind (houses, the
  water tower, the church steeple), painted sponsor boards.
- **Collegiate** — Wasatch University, after the track in Provo: snow-capped
  mountains behind, a line of trees and light poles, modest aluminium
  bleachers with a press box, a pale blue track with its lanes in two blues.
  The javelin's flight shot looks out over the mountains instead of the sea.
- **Pro** — the big final: blue track, crisp paint, a deep stand packed solid
  under floodlights with camera flashes, lit hoardings, evening sky. Live play
  uses this one.

A venue is **paint and props only**. All three share the geometry in `LAYOUT`
([`src/render/track.js`](src/render/track.js)) — the horizon and the near and
far edges of the track — because the perspective solve, every event camera, the
late-hit venues and the pole vault's upward pan are all tuned against those
numbers. A venue may recolor anything and swap what fills the band behind the
track (a stand, or hills and trees), but it never moves the ground.

`node tools/venuecheck.mjs` draws every venue through all four renderers and
fails if one is missing a color a renderer reads.

## Tuning

**On the phone** (signed in as the tuner, `rawnald`): tap **Tuning** on the
menu or results screen for a list of the five events. Pick one to play it; a
**⚙** under the ✕ pauses the event and opens just that event's settings (then
the running ones they all share). **All settings** on the list opens every
slider at once, with live estimates of 100m times. Changes are saved on that
device. **Copy changes** gives a summary to paste into chat so the good ones can
be made the defaults.

**In code:** every feel number lives in [`src/config.js`](src/config.js). To see what a change does
without playing, run the headless simulator:

```sh
node tools/simulate.mjs
```

It prints 100m times for each tapping style (readers, mashers), 110m hurdles times
for each set-clearing speed, long jump marks and foul rates for each run-up
speed and takeoff timing, pole vault heights for each run-up and plant/release
timing, javelin distances for each run-up, release timing and angle, and the AI fields' results per difficulty.
Log changes you keep in [CHANGELOG.md](CHANGELOG.md).

`tools/vault.html` draws the pole vault's phases in a flat, true-scale side
view (plant, swing, rock back, inversion, bar, landing) for checking against
reference photos. `tools/sprites.html` draws Juno's long jump keyframes as a sprite sheet (serve
the repo and open it) so poses can be checked side by side. `tools/rig.html` turns drawn
body parts into an athlete's sprite sheet (see [src/athletes/sprites/](src/athletes/sprites/README.md)).

## Kids mode

The **Kids** switch (Play tab, left of the title) makes the five events easy enough for a
5-year-old, against the normal computer rivals or live against people (who play as ever; the
server leaves the kid out of the prizes). Nothing counts while it's on, every level is open, and the rest of the home screen is put away. The targets come half a second apart with a slow-down for
the wrong side, and mashing stops them (red ✕s, your slowest speed) until you pause; the hurdles
are 4 sets of 1 2 3 with no trips; the field events end in one JUMP / VAULT / THROW button, and every
attempt gets a mark. Only the player's side changes (and the hurdles' spacing). The numbers are
`CONFIG.kids` in [`src/config.js`](src/config.js); `KIDS_RUNS=40 node --test test/kids.test.mjs`
plays it as a small child would and prints how they place (about half wins against High School).

## The home screen

Like Clash Royale: five tabs along the bottom, **Shop | Athlete | Play | Squad |
Contract**. Tap one or swipe sideways to slide between them. Contract's tab
has a red dot while an offer is waiting. The game opens on **Play**: two
big buttons, **🤖 vs Computer** and **🌐 Live**, over your athlete warming up on
the track (tap them to change who it is). Live opens the tournament and the
five events. vs Computer opens six big buttons (three across, or two on a narrow screen): **High School**,
**Collegiate** and **Pro** (a campaign each: the five events and the tournament, each locked until
the one before is beaten; Collegiate was Amateur, and what you'd beaten there stays beaten),
**Training** (the five events on your own, no tournament, with its Training
Ghost toggle) and **⭐ Special Events** (the events that aren't part of the five, the
4×100m relay and the time trial, with a RIVALS toggle: High School, Collegiate or Pro) and
**Survival** (you against one rival until you lose an event: see Survival). The
Squad tab has ⚔ Practice: live events with just your squad (see Squads).
‹ Back (or Esc) goes back a step, and Menu after a race comes back to the
page you raced from.

**First launch** ([`src/scenes/onboarding.js`](src/scenes/onboarding.js)) sets
you up before the menu, in three steps: **Account** (Sign in with Google, or
Play as guest), **Username** (claimed on the server, so it's yours alone) and
**Athlete** (male or female, and a skin tone). A step you've already done is
skipped: a player from before it came in goes through it once too (an
athlete they'd made is simply theirs, no picking again), and signing out runs it again for the next
player. **The Athlete tab** is just you: your athlete warming up, your
username, level and height, **Customize** (the Athlete Maker: hair, kit,
height, build, gear) and **Profile**, and a guest's Sign in with Google. The
six cast athletes are rivals only.

**❓ How to play** (top of the Play tab) has a page per event, the five and
the special events: each step is the control as it looks on the track (the
green target, the orange pads, HOLD, LET GO, 1 2 3, PASS / TAKE…) and one
line, with the keyboard keys under them and **Practice ›** to go and try it
(Training for the five). The steps live in
[`src/scenes/howTo.js`](src/scenes/howTo.js). An event's card, before you
play, no longer lists the rules: just its controls in the order you use them
(Run › Lean, Run › Aim › Throw…) and a ❓ How to play button that opens that
event's steps over the card (any tap closes them; in live play the countdown
carries on underneath). H on a keyboard opens them too.
Keyboard: 1 to 5 or Q / E change tab, Esc goes back to Play.

**▶ Watch demo** (on each How to play page, and in the event card's How to
play pop-up) shows the event playing itself, like the original's attract
mode: the real event, played by a bot through the same taps you'd make, at
the Pro stadium against Pro rivals, the running at about half speed so a new
player can follow each tap (the time trial fast-forwards its long stretches).
Two see-through thumbs press the pads,
and a bar along the bottom says what's going on (the time trial's is at the
top, over its gears). It slows down for the presses that are all about timing:
the lean, the takeoff and stretch, the plant and the release, the javelin's
tip rising, PASS and TAKE, the bike throw. The races run to the line, the
field events one attempt, the relay to the first handover. Tap anywhere to
skip to the end: **Watch again**, **Try it** (How to play: the event's card in
Training; the event card: back to it) and **Back**. Nothing counts: the
event never reaches its results (no mark, XP, ghost or leaderboard), and your
campaign and RIVALS level are put back after. `?demo=<event id>` in the URL
(`sprint100`, `hurdles110`, `longjump`, `polevault`, `javelin`, `relay4x100`,
`timetrial`) opens one straight away, e.g. to screen-record it. The bots are
in [`src/demo/demoBots.js`](src/demo/demoBots.js), and
`test/demo.test.mjs` checks each plays its event through with a fair mark.

**The sideshow.** In the background of every tab the other athletes (and the
referee) are up to no good, one little skit at a time: punching out the
referee for showing a red card, a body slam, two fighters who both deck the
referee when he steps in, a dance-off that ends in a kick, a baton thief and a
flying tackle that misses, a hurdler who takes the second hurdle with their
face and kicks it into next week, a javelin that lands at the referee's feet,
a long jump that ends face first, a red flag and the referee booted, a false
start (the starter's gun goes off and they hit the deck), a cartoon fight
cloud, a pole vaulter who clonks the referee coming and going, a race winner
dropkicked at the line by the runner-up (who leaves with the gold), the
referee chasing someone until they turn round and flex, a sleeping referee
who gets hurdled, tripped over, and hands out a red card for it, a conga line
the referee ends up joining, and a relay handover that sprints off the wrong
way. On
Play they're on the track, in the far lanes either side of your athlete (who
never takes part); on Athlete along the bottom under your card; on Squad on
the hills (not once you're in a squad: Practice is there). Each skit plays
either way round, two at a time, a few seconds apart. They're only scenery:
nothing to tap. The skits are in
[`src/scenes/home/skits.js`](src/scenes/home/skits.js) (built from the late
hits' fight poses and the events' own), played by
[`sideshow.js`](src/scenes/home/sideshow.js); `tools/sideshow.html` plays every
one side by side, with a slider to scrub through them, and
`test/sideshow.test.mjs` checks each plays through to the end.

## Survival

Under vs Computer → **Survival**, as in the original: you against one
computer rival. A round is the five events in a random order; beat him in all
five and the next round starts, against the same rival (a native South
American runner: shirtless, green shorts, long black hair under a red
headband) under a new Quechua name (Inti, Amaru, Yupanqui…), a little better
than before. Lose any event and it's
game over. Every event scores tournament points, as in the tournament, and they
add up over the whole run: your total goes on the **Survival** leaderboard,
and the game over screen shows how many rounds you survived and events you
won.

- Beating him: a better mark (your best of the attempts against his in the
  field events). The same mark to the hundredth is a tie, and a tie keeps you
  in; no mark at all (a DNF, three fouls) loses unless he has none either.
- It's meant to be hard: round 1 he's a weak Pro, round 2 a strong Pro, and
  after that he keeps getting better by a little less each round, towards
  near perfect (`CONFIG.survival`: every rival setting is blended between its
  Collegiate and Pro values, or carried on past them). `node tools/simulate.mjs`
  prints his marks round by round: a strong player should last to about
  round 2 or 3, a near perfect one past 5.
- Every round is at **The Lost Stadium**, Survival's own venue: an old
  stadium the jungle has taken back. A crumbling stone stand with nobody on
  it but carved stone statues (Andean monoliths: one leaning, one with its
  head fallen at its feet) and broken columns, the canopy towering over it
  and vines hanging down; a mossy stone wall
  where the hoardings were; a faded clay track with moss coming through. A
  showdown, so the races have just two lanes, and the stand comes right down
  behind the track, twice as tall as anywhere else (the venue's own
  `layout`); the athletes are the same size. Venues can have an `overgrowth`,
  a `wall` for hoardings and a `layout` of their own (render/venues.js). The late
  hits after each event are just you and him (and the referee).
- Quit ends the run without posting it. The code is in
  [`src/survival/`](src/survival/survival.js).

## Live survival

Live → **Survival**: up to ten people (the waiting room stays open a minute
after the second arrives, or starts as soon as it's full or everyone's
ready). The five events in a random order, again and again; **last place in
each event is out**, and the last one standing wins.

- Everyone tied for last is out, unless that's everyone still in: then nobody
  is and the event doesn't count. No mark (a DNF, three fouls) is last.
- Leaving, or your phone dropping off, is out (and stays out if it comes
  back); so is a result that never comes (90 s).
- Out: you see where you finished, then the standings to watch the rest live
  (who's still in, their marks as they come in, who went out when) until
  there's a winner. Then Play again or Menu.
- Points add up for everyone as in a tournament but aren't shown: yours go
  on your XP (`core/storage.js` getXp) when you're out or it's over, for
  levelling up one day.
- At **The Colosseum** (render/venues.js COLOSSEUM): the velarium over the
  top, a tier of arches with faces in them, the stepped seats packed with
  togas, a marble podium wall with gilt lettering where the hoardings would
  be, the arena's raked sand. The races have ten lanes on a track twice as
  deep (the venue's `arena` layout), the far runners smaller.
- Nobody's in charge: every phone works out the same order (seeded with the
  room) and who's out (from everyone's results, to the hundredth)
  ([`src/survival/liveSurvival.js`](src/survival/liveSurvival.js),
  `test/liveSurvival.test.mjs`). The meet server only knows the room takes
  ten (`src/online/liveRules.js`).

## 4×100m relay

Under vs Computer → **Special Events**. Six teams of four on one long straight, in their
captain's kit; yours is captained by your athlete, who anchors. You run every leg with
the 100m's green targets.

The baton changes hands in a blue 20 m zone around each 100 m line (10 m
either side). Your teammate takes off on their own as you come in and settles
just under your speed, so you reel them in. In the zone the targets give way to
one blue button in the middle: **PASS** reaches the baton out (it slows you a
little, so not too early), then **TAKE** as they come into reach. A ring round
the button closes in as you catch them; tap when it meets the button.

- **PERFECT**: at arm's length. **GOOD**: a bit close. **LATE**: up their back,
  and they check their stride. Tap TAKE while they're out of reach and they
  grab air (**TOO SOON**) and lose speed.
- **MISSED**: the baton reaches the end of the zone unpassed. Your teammate
  pulls up just past it, you stop behind them, and the baton changes hands
  there: the next leg starts from a standstill (about 1.5 s lost).
- The anchor leans at the line with the orange pads, as in the 100m.

The results show each of your exchanges and the baton's time through the zone.
Rivals race in the venue for their level: the high school, the university or
the big stadium. The relay isn't on the online leaderboards yet. It plays
live as a squad Practice (Squad tab, 2 to 4 squadmates): the squad is one
team, each runner on their own phone as in a meet (two take turns, A B A B;
three, one runs two legs), against the Practice Squad, a computer team that
runs like a Pro team. Every phone runs the Practice Squad itself, from the
same seed on its own fixed clock, so it runs the same race everywhere with
nothing sent. Tuning:
`CONFIG.relay` in [`src/config.js`](src/config.js); `node tools/simulate.mjs`
shows what a change does to team times and exchange grades.

## Time trial

Under vs Computer → **Special Events**: 620 m of hilly road on a bike, against the clock,
with your five rivals riding it alongside you as see-through ghosts. A flat
start, an 8% climb, an 11% descent, a flat and a short kick to the line,
drawn side on with the hills exaggerated so you can see them coming (the
profile along the top shows the whole course).

- **Pedal** with the two big pads, left and right in turn: the green one is
  next (the same foot twice is a missed stroke).
- **Shift** with the small blue buttons above them: − easier, + harder (↑ ↓
  on a keyboard). The PEDALS meter shows how fast the pedals go round (the
  needle) against your rhythm (the yellow tick): keep the needle in the green.
  Your legs push hardest slowly and give out fast, so power peaks in the
  middle: too big a gear on the climb and you grind, too small on the flat and
  you're spinning as fast as your thumbs go. SHIFT UP / SHIFT DOWN prompts help.
- **Tuck**: hold both pads (or Space). No pedalling, much less drag: once the
  descent spins you out in top gear, it's quicker than pedalling.
- **Bike throw**: in the last 20 m both pads turn orange; press both to shove
  the front wheel at the line.

Time checks at the top of the climb and the bottom of the descent say how you
stand against the fastest rival through there so far. There are no late hits
after this one. Tuning: `CONFIG.cycling` in [`src/config.js`](src/config.js);
`node tools/simulate.mjs` shows what each gear choice, the tuck and the rivals
come to.

## Squads

The **Squad** tab is for you and your friends: start a squad (pick a name), or
find one by name (or in the list of the biggest) and join it. Up to 30 players
per squad, one squad at a time. The player who started it leads it (👑) and can
kick members out (tap one, then confirm; they can join again later); when the
leader leaves, whoever has been in it longest takes over, and the last one out
closes it. You need a username first (Profile), since the member list shows it.
Guests can join too. For now a squad is just its name and members.

📨 **Invite** (on your squad's page) sends a friend a link through the phone's
share sheet (or copies it, where there isn't one): the game's address with
`?squad=<name>&from=<your name>` on the end. Opening it shows the invite
screen: who invited them, the squad and who's in it, a box for their username
(already filled in if they have one) and **Join**, which saves the name and
joins in one go. Then "You're in" and **Let's go** to the squad. **Not now**
leaves the invite at the top of the Squad tab (its Join opens the same screen)
until they join a squad or dismiss it (✕).

⚔ **Practice** (on your squad's page) is a friendly battle with your squad,
like Clash Royale's: tap it, pick an event (the five, the **4×100m relay**, or
the tournament), and you're in a live
waiting room that only your squad sees. While it's open it shows next to the
Practice button on every member's Squad tab, with **Join**; it plays like any
live event (below), up to 4 players, and Race again or Menu bring you back to
the squad. Practice rooms run on the squad's SquadHub on the meet server
(`server/src/lobbyCore.js`), which only lets the squad's members in.

Squads live in Firestore (`squads/` and `squadmembers/`, see
[src/online/squads.js](src/online/squads.js)); `firestore.rules` checks every
join, leave and new squad.

### Squad meets

🏟 **Meet** (on your squad's page) is squads against squads, live: up to six
squads of four through the five events in order and then the 4×100m relay,
in about five minutes ([docs/meets.md](docs/meets.md)).

- **Sign-up.** Tapping Meet signs you up; the first four of the squad make its
  team (the button shows who's in). With four, the squad is put in a meet
  lobby with other squads.
- **Lobby.** Each squad gets a meet captain, picked at random (👑), who presses
  **Ready**. Six squads ready start at once; with two to five all ready,
  captains get **Start early**, and when every captain presses it the meet
  starts with the squads there. A squad that dawdles while the rest are ready,
  or is a member short too long, is sent back.
- **Events.** Each squad has a lane. Every event runs as four heats (field
  events: flights) at the same moment, one athlete from each squad in each,
  seeded by personal best; you only see your heat. Places across all the
  heats score 10-8-6-5-4-3-2-1 for the squad (ties share the points). The
  server keeps the clock: every race and round has a cutoff, so nobody is
  waited on for long (a field attempt not done by then is a foul).
- **Relay.** One race, every squad. Each of the four runs one leg on their own
  phone, legs drawn at random (someone runs again for anyone gone). The phone
  of the runner taking the baton decides the handover; a runner whose phone
  drops is finished by a computer runner on a teammate's phone.
- **Between events** the late hits, with this event's places across every
  heat and the squads' totals over them; then the next title card comes up by
  itself. After the relay, the final standings.

Meets run on the meet server, a Cloudflare Worker in [server/](server/README.md):
it runs each meet's clock, heats and scoring, and all other live play too. Its
address is `MEET_SERVER` in `src/online/net.js`.

## Your athlete

**Athlete** (the home screen's left tab): your athlete warming up along the
top, with their tagline and height, and everyone below. Tap one and they're
yours. Your athlete does every event and the whole tournament (all five, like a
pentathlon). Who you race depends on the level: High School has its own six
rivals (a bit shorter: they haven't finished growing), Collegiate another six,
and at Pro the other five of the cast are your rivals
([`src/athletes/roster.js`](src/athletes/roster.js) `castOf`). The athletes only
look different for now; they all run on the same physics.

**Your athlete** (Customize on the Athlete tab): the Athlete Maker, Mii style. Pick
a skin tone, a hairstyle (headband, short, spiky, afro, ponytail, bun,
fringe, bald, mohawk, long) and its colour, a shirt, shorts, a height (Joey's
to a bit taller than everyone) and a build (up to Chonk's). No name of their
own: your athlete goes by your username everywhere. Random rolls a
whole new look. They warm up on the left as you go and react to every change.
Save keeps the change. One of
your own at a time. Playing as them, the cast member whose shirt is most like
theirs sits out, so there are still five rivals.

A made athlete's id is its look as a short code (`~1` + a digit per pick +
the name, [`src/athletes/custom.js`](src/athletes/custom.js)), so it goes
wherever an athlete id goes with no change to the server or the database:
your account (the athlete you play as follows you to another phone), live
rooms and meets (the others see your athlete, on a build that knows codes;
older ones show Juno), ghosts, and the home screens' sideshow, where they
join in.

What other players see of you in live play is the copy of your athlete the
meet server keeps (`athletes/{uid}`, [`server/src/athletes.js`](server/src/athletes.js)),
not what your phone sends. The game saves yours there whenever it changes
([`src/online/athlete.js`](src/online/athlete.js)), and the server takes off
any gear you don't have before keeping it.

(There used to be a lineup, a different athlete per event, and a Team
tournament for it. Both are gone for now; the Team Tournament's board,
`teamtournament`, stays in the database but isn't shown.)

## Online leaderboards and ghosts

🌐 **Leaderboard** (on the menu, the results screen and the tournament's final
standings) has a leaderboard for every event plus one for tournament points.
Finishing an event, on its own or in a tournament, posts your mark to that
event's board if it beats your mark there; finishing a tournament posts your
total. Marks made with changed tuning aren't posted, and don't count as a
personal best either. Set your username with the 👤 button at the top right of
the menu; names are unique.

**Your progress follows your account.** Signed in with Google, your
campaign progress (what you've beaten in High School, Collegiate and Pro), your top five marks
on every board (the Leaderboard's **Mine**) and your athlete
are saved to your account as well as the phone
([`src/online/progress.js`](src/online/progress.js), Firestore
`progress/{uid}`, private to you). A new phone, or one whose data was cleared,
gets them back when you sign in. Syncing merges rather than overwrites: you
keep everything either copy has beaten and the best five marks from both, and
the athlete chosen most recently wins. A guest's progress stays on the phone
until they sign in.

**Live play**: **🌐 Live** on the Play tab lists every event, the
tournament and survival, live against other people (**🤖 vs Computer** is against the
computer). You wait in a waiting room for that event until someone else joins;
then a countdown starts, more can join (up to 4; 10 for survival), and everyone starts at the
same moment (each phone reads the server's clock). A full room starts straight
away. There are no computer rivals
in live play, so every phone shows the same results.
- Races: everyone's gun fires together, in the lanes next to yours.
- Field events: every round starts together, so you all run up at once; the
  others are drawn on your runway, see-through and named in gold. Once
  everyone's attempt is over, the next round counts down and starts by itself.
- Tournament: the five events in a row with the same people. After each event
  its results show for a few seconds, then the overall standings by themselves,
  counting down to the next event, which starts by itself. Nobody taps to go on; anyone still playing after 20 s is left to
  catch up.
- Survival: see Live survival.

Live play runs on the meet server ([server/](server/README.md)), like squad
meets: a Lobby object holds the public waiting rooms (a squad's Practice
rooms are on its SquadHub), and each room's play gets a Room object that
passes every player's updates on to the others and marks a player as gone
when their phone drops off (`src/online/live.js`, `server/src/lobbyCore.js`,
`server/src/roomCore.js`). Guests can play public live rooms; Practice is
for the squad's members. Everyone in a room gets the same buttons (targets,
hurdle sets, run-up targets), seeded from the room and stage on every phone
(`src/core/random.js`). In the 100m
each phone sends its taps as they happen, the same data as a 100m ghost, and
replays everyone else's through the same physics, so every phone gets every
time exactly; the others' runners are drawn carried on at their current speed
until the next update (`src/online/liveRun.js`). Every other event sends the
athlete frame by frame instead, drawn about a quarter of a second behind
(`src/online/liveTrace.js`), with marks taken from each player's own phone.
`src/online/live.js` has the waiting room, the shared start times and the
messages.

Your **personal bests** are your entries on the online boards
(`src/online/bests.js`). The phone keeps a copy so offline play works; each
time you're back at the menu it's brought in line with the boards in one
request (your ghosts and best tournament too), so clearing a board in the
Firebase console resets everyone's bests on it. Marks are kept to the
hundredth, as they're shown (`roundMark` in `registry.js`), and tournament
scores in whole points.

Every attempt is also recorded. Turn **GHOST** on under vs Computer → Training (it starts off)
and your best one on the phone comes back as a see-through **ghost** ("Your
best"): in the lane next to you in the 100m and hurdles, and on your runway,
starting when your attempt starts, in the long jump, pole vault and javelin. In
a tournament the ghosts are your best tournament's attempts, sharing your lane
so the same five rivals stay in, and the standings say how many points you are
ahead of or behind that tournament. On an event's online board, tap **Race**
on a row to race that player's attempt as a ghost.

The 100m ghost is the run's stride, stumble and lean inputs plus the physics
numbers used, replayed through the same `Runner` code on the same step grid, so
it reproduces the recorded time exactly. `node tools/ghostcheck.mjs` checks
that; run it after changing `runner.js` or `laneRace.js`, and if it fails bump
`GHOST_VERSION` in `src/online/ghost.js`. The other events' ghosts are recorded
frame by frame instead (`src/online/trace.js`: position, pose, and the pole or
javelin, about 30 times a second), so they play back what was drawn whatever
the physics. Each event's `traceProps` in `registry.js` says how many extra
numbers its frames keep; changing what they mean needs `TRACE_VERSION` bumped.

The leaderboard uses Firebase (project `track-royale-f18ad`): Firestore, with
anonymous sign-in so each phone gets an ID without a login screen. Signing in
with Google on the Profile screen links that same ID to a Google account
(`linkWithCredential`), so the username, bests and board entries stay and follow the
player to any phone they sign in on; if that Google account already has a
player, the phone switches to it and reloads. Only signed-in players go on the
leaderboards (`firestore.rules` checks the sign-in provider): a guest's bests
stay on the phone and are posted when they sign in (`postBests` in
`src/online/bests.js`). It needs Google turned on in
Firebase console > Authentication > Sign-in method, and the site's domain
(`zacherikson.github.io`, plus `localhost` for testing) in Authentication >
Settings > Authorized domains. Sign-in goes to Google's page and back (no
popup: a popup can't report back to the game when it runs from an iPhone's
home screen), using the OAuth client Firebase made for Google sign-in
(`GOOGLE_CLIENT_ID` in `src/online/firebase.js`). Its Authorized redirect URIs,
in Google Cloud console > APIs & Services > Credentials > "Web client (auto
created by Google Service)", must list `https://zacherikson.github.io/track-and-field/`
(and `http://localhost:8123/` to test locally). Profiles are
in `users/{uid}`, and `usernames/{lowercased name}` records who owns each name.
Frame-by-frame recordings sit in `ghosts/{event}/runs/{uid}`, apart from the
boards, with their frames as one comma-separated string (`toWire` in
`src/online/trace.js`), and are only downloaded to race one. A mark is posted
even if its recording can't be. Boards and recordings are read with
plain `fetch()` calls to Firestore's REST API (they're public), so viewing a
board doesn't wait for the Firebase SDK; the SDK is loaded only to post. The web
config in `src/online/firebase.js` is public by design. The security rules in
[`firestore.rules`](firestore.rules) protect the data. A push to `master` that
changes them publishes them
([`.github/workflows/firestore-rules.yml`](.github/workflows/firestore-rules.yml)),
once the repo has a `FIREBASE_RULES_DEPLOYER` secret: the JSON key of a
service account in the Firebase project with the **Firebase Rules Admin** and
**Service Usage Consumer** roles (Google Cloud console > IAM & Admin > Service
Accounts; not the meet server's key, which can write wallets). Without the
secret, paste them into Firebase console > Firestore Database > Rules as
before. The boards themselves are written only by the meet server
([`server/src/marks.js`](server/src/marks.js)): a phone posts a mark through
`POST /api/mark`, and the server checks it is possible at all and, for the
100m, runs the recorded inputs through the game's physics again and takes the
time that comes out. The other events' marks are only checked against limits:
their recordings are pictures of the attempt and can't be re-run.

## Architecture

```
index.html            canvas + mobile gesture blocking
src/main.js           boots the Game with the home screen
src/config.js         ALL tuning numbers
src/flow.js           scene transitions: home → intro → event → result
src/core/
  game.js             game loop (fixed timestep), view scaling, scene switching
  input.js            raw multi-touch + mouse + keyboard queue with precise timestamps
  thumbs.js           which thumbs are down (presses and lifts): the orange pads take holds as well as taps
  camera.js           side-scroll camera with smoothing + look-ahead
  audio.js            music in the menus, each venue's background and cues (VENUE_SOUNDS), the late hits' punches and slams: recordings from audio/ (FILES) or made in code
  ui.js, math.js, storage.js
src/athletes/
  runner.js           shared runner physics (player and AI): speed from your last ten gaps, the mashing rule, the finish lean
  hurdler.js          the hurdles' own pace on top of it (until they follow the original's)
  ai.js               AI "thumbs": taps at a personal cadence
  stickFigure.js      the skeleton: blendable poses (blocks, set, run, stand, hurdle), joints, stick-figure drawing
  sprites.js          drawn body-part sprites hung on that skeleton, with faces (focus, strain, joy, shock)
  sprites/            sprite sheets (none yet) and how to make one
  roster.js           the six athletes (kit, skin, hairstyle); who you play each event as, and your rivals
src/events/
  registry.js         event list for the menu
  boardKeys.js        where each board's marks are kept (a new key = a fresh board)
  strideTargets.js    100m random targets (max 2 in a row) + hit/miss judging
  markLines.js        the lines to beat in the field events: red = world record, blue = best so far (pure)
  fieldReplay.js      the round's replay in the field events: everyone again, the best last
  replayRules.js      ... who goes when in it (pure)
  understudy.js       ... acts out a computer rival's attempt for it, off screen, to exactly their mark
  runUp.js            the field events' run-up: the 100m's targets on the pads, your taps, the carry zone
  runUpRules.js       the field events' run-up, pure: a rival's (or a steady tapper's) run-up speed, the run pose
  laneRace.js         base for lane races: countdown FSM, finish lean, AI, HUD, results
  sprint100.js        100m: random-side target pads, wrong-tap ✕, lean prompt
  hurdleRules.js      hurdles: shuffled 1-2-3 button sets, clear/clip rules, rival thumbs (pure, shared with the simulator)
  hurdles110.js       110m hurdles: button sets along the top, hurdles in every lane, hurdling pose
  relayRules.js       4x100m relay: the exchange zone, the outgoing runner, PASS / TAKE judging, rival timing (pure)
  relay4x100.js       4x100m relay: teams of four, every runner on the track, the blue button, the baton
  relaySim.js         4x100m relay: a computer team run the same on every phone (seeded, fixed steps)
  practiceRelay.js    4x100m relay in a squad's Practice: the squad as one team (meetRelay.js) vs the Practice Squad
  cyclingRules.js     time trial: the course, bike physics (gears, legs, hills, drag, tuck, throw), rival riders (pure)
  timeTrial.js        time trial: pedal pads, shifters, tuck, time checks, the pedal meter and course profile
  longJumpRules.js    long jump: flight physics, marks from the foul line, stretch, rival jumps (pure)
  longJump.js         long jump: 3 rounds, run-up, blinking takeoff pads, flight, stretch, sand, marks
  poleVaultRules.js   pole vault: plant and release quality, height, rival vaults (pure)
  javelinRules.js     javelin: the spark, the throw's flight physics, marks from the foul line, rival throws (pure)
  javelin.js          javelin: run-up, hold as the spark climbs, let go, run on and throw, flight shot to the landing and the mark line
  poleVault.js        pole vault: run-up with the pole, spark, hold-and-release, swing, bar, mat, rising camera
src/tournament/       tournament mode: event order and running totals, standings/champion screen
src/brawl/            late hits after each event: the fight (brawl.js, fighter.js, poses.js), wounds,
                      controls with the emote wheel, the rivals' brains (bots.js), live sync
                      (liveBrawl.js), the event's venue (venue.js), the late hits run inside the event
                      (aftermath.js, fieldLateHits.js) and the results panel over them (aftermath.js)
src/events/scoring.js tournament points: a table per event, 1200 for a perfect run in each
src/render/track.js   stadium with one-point perspective (camera 1m ahead of the player), parallax crowd
src/render/pads.js    glossy tap targets, numbered buttons and the red ✕
src/render/targetPads.js  falling target + hit ring animations (100m, long jump run-up)
src/render/runway.js  long jump runway, board and sand pit (on the stadium renderer)
src/render/sand.js    the long jump's sand: raked, dug up by a landing, thrown in the air
src/render/javelinField.js  javelin runway, foul line and sector; the flight shot (sky, hills, sea) down to where it sticks in the grass
src/render/vaultArena.js  pole vault runway, plant box, landing mat, uprights with height marks, tall sky
src/render/road.js    time trial road side on (real hills, exaggerated), scenery, arches; the rider on a TT bike
src/economy/          the economy's shared rules (game and meet server): balance.js (its numbers: the
                      server's copy is the one every phone shows), currencies.js (the ids and the
                      one table of names players see), wallet.js (changes, never below zero, fines off),
                      levels.js (XP per race by mode and place, the daily cap, the level curve),
                      payouts.js (a public live room's prize money, medals, Gems and XP, for the server),
                      contracts.js (offers, daily pay, the weekly clause, probation, losing one),
                      items.js (the gear catalog: slots, levels that unlock it, prices, its art),
                      shop.js (the shop: offers the server sends, what's on sale now, buying one)
src/online/
  ghost.js            records a run's inputs and replays them as a ghost (pure)
  firebase.js         online leaderboards: lazy-loaded Firebase SDK, anonymous and Google sign-in, Firestore
  squads.js           squads: start, find, join and leave one; your squad and its members
  post.js             posts a finished mark to its board and reports how it went
  bests.js            personal bests: your board entries, synced to the phone's copy
  progress.js         campaign progress, top five marks and your athlete, sent to the server to keep on your account
  progressRules.js    how two copies of your progress merge (pure: the game and the server)
  wallet.js           your wallet, read-only (the meet server writes it), with the last balance kept for offline
  xp.js               reports each race you finish for XP (queued offline), and your level as last told
  contracts.js        your contract: opened at the menu (collects the day's pay), offers, signing
  balance.js          the economy's numbers as the server has them, laid over the build's
  athlete.js          your athlete on the server: saved there whenever it changes; what others see live is that copy
  shop.js             the shop: the offers the server last sent, buying one, the gear you own
  liveResults.js      a live room's standings from every player's results (the server settles with it)
  live.js             live play: the waiting rooms (public, and each squad's Practice), shared start times, sending and receiving players
  liveRun.js          another player's runner in a live 100m, replayed as their taps arrive
  liveTrace.js        sends your athlete frame by frame in live play, and draws the others' (all but the 100m)
  liveField.js        a field event played live: rounds together, the others on your runway
  trace.js            records an attempt frame by frame and plays it back (every event but the 100m)
  fieldGhost.js       records and draws ghosts in the long jump, pole vault and javelin
  ghosts.js           picks which ghost races: best tournament, a leaderboard pick, or your best
src/scenes/inviteScreen.js      the invite screen a squad invite link opens: pick a username, join
src/scenes/homeScene.js         the home screen: Athlete | Play | Squad tabs, swipes, the tab bar
src/scenes/athleteMaker.js      the Athlete Maker: make your own athlete (looks in src/athletes/custom.js), and its gear
src/scenes/home/                its panels: athletePanel.js (pick your athlete),
                                playPanel.js (the events, tournament and settings), squadPanel.js (your squad, Practice),
                                sideshow.js + skits.js (the skits in the background of all three)
src/scenes/leaderboardScene.js  online leaderboards, a tab per event, with Race buttons
src/scenes/tutorialScene.js     How to play: a tab per event with its steps, Watch demo, and Practice
src/demo/                       the demos: demoScene.js plays an event with the bot's taps (demoBots.js: one per event)
src/scenes/howTo.js             each event's steps and controls strip, and their icons (drawn with the game's pads)
src/scenes/profileScene.js      your username (unique, saved in Firebase), Google sign-in, level, wallet and medals
src/scenes/lobbyScene.js        the live waiting room (any event, or the tournament)
src/scenes/podiumScene.js       the podium after a live event: the top three, their medals, what you won
src/scenes/home/contractPanel.js the Contract tab: your contract (pay, the clause this week), your offers and Sign, the standards
src/scenes/home/shopPanel.js    the Shop tab: a card for each offer the server has on sale, in its sections; the buy sheet; wearing what you bought
src/scenes/gearPreview.js       gear close up on your athlete (the shop's cards, the Athlete Maker's Gear tab)
src/meet/             squad meets (docs/meets.md): the rules shared with the meet server (rules, scoring,
                      heats, relayLegs, protocol), the meet you're in (meet.js), sign-up and lobby
                      (meetScene.js), standings between events (meetStandingsScene.js)
src/events/meetRelay.js  a meet's 4x100m relay: one leg per phone, exchanges decided by the taker's phone
src/online/net.js     the meet server connection; meetSession.js: a meet as the events see a live room
server/               the meet server: Cloudflare Worker + Durable Objects (server/README.md)
test/                 tests (node --test test/*.test.mjs): meet rules, run-up, relay, the orange pads, the sideshow's skits, the demos
                      (orangePad.test.mjs drives the real event scenes through the real Input, test/helpers/rig.mjs)
src/tuning/           in-game tuning panel (params list, saved overrides, live estimates)
tools/simulate.mjs    headless tuning simulator
tools/ghostcheck.mjs  checks that recorded runs replay to the exact same time
firestore.rules       Firestore security rules for the leaderboards and usernames
database.rules.json   Realtime Database security rules (live play used it before the meet server; no longer used)
```

### Game-dev concepts used here

- **Game loop.** `requestAnimationFrame` calls us once per display refresh. Each frame
  *updates* the simulation, then *renders* it. Rendering is just a picture of state;
  all logic lives in `update`.
- **Delta time and fixed timestep.** Phones refresh at 60, 90 or 120Hz, and frames
  arrive unevenly. We add the real elapsed time (delta time) to an accumulator and
  advance physics in fixed 1/120s steps. The race plays out identically on every
  phone, and a lag spike can't break the physics. Delta time is clamped to 0.1s, so
  switching tabs doesn't teleport the runner.
- **State machines.** Two levels. The top level is *scenes* (menu, intro, event,
  result), and only one is active. Inside a race: `waiting → ready → set → race → finished`.
  Each state decides what a tap means. The same tap is ignored in `set` and is a
  stride in `race`. This avoids tangled boolean flags.
- **Input handling.** Browser events arrive between frames, so we queue them with
  their exact `event.timeStamp`, converted to simulation time. Tap speed depends on
  the gaps between taps, and rounding them to frame boundaries (16.7ms) would add
  about 20% noise at race pace. Touches are read from raw `touchstart` events (every
  new finger in `changedTouches`, captured on the window before anything else sees
  them); mouse and pen use Pointer Events. The tap zones are whole screen halves,
  so a thumb never "misses". The results screen shows how many touches the phone
  delivered, how many the game judged, and any the phone cancelled.
- **Skill over mashing.** In the 100m the lit side is random, but never three in a
  row on one side. Wrong taps cost speed for the next few, and mashing drops
  you to your slowest, so reading (and pre-empting a forced switch) beats hammering. `tools/simulate.mjs` proves it by
  racing readers, mashers and drummers through the real rules.
- **Tuning "feel".** The running is the original's: your speed comes straight from
  the gaps between your last ten correct taps, with no inertia, so a good burst or a
  hesitation shows at once. Its knobs, in `CONFIG.runner`:
  - the slowest you run: `baseSpeed`
  - the reward for tapping faster: `gain`
  - how quickly speed builds and how long a mistake lasts: `gaps`
  - what a wrong tap costs: `sprint100.targets.missGap`
  - the mashing rule: `mashGap`, `mashLimit`
- **Juice.** Small feedback makes input feel good: a ring burst on each hit, a red ✕
  on a wrong-side tap, a target that pops in where your thumb already is, a
  pair of orange lean pads, a parallax crowd and grass, and a speed bar.
- **Frame-rate independent smoothing.** The camera uses `damp()`
  (`lerp` with `1 - e^(-k·dt)`), so it glides the same at any refresh rate.
