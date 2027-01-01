import { BALANCE } from './economy/balance.js';

/**
 * ALL TUNING NUMBERS LIVE HERE.
 * Units: meters, seconds, meters/second, taps/second, logical pixels.
 * Log feel changes you keep in CHANGELOG.md so you can roll back what felt worse.
 */
export const CONFIG = {
  view: {
    logicalHeight: 540, // everything is laid out in a 540-tall virtual screen; width varies by phone
    maxDpr: 2, // cap retina resolution; 3x canvases cost fill-rate for little visible gain
  },

  loop: {
    fixedStep: 1 / 120, // simulation step (s). 120Hz keeps tap timing precise
    maxFrameDt: 0.1, // clamp huge frame gaps (tab switch, GC pause)
  },

  world: {
    pixelsPerMeter: 75, // zoom in the player's lane: runners ~1/4 screen tall, like the original
  },

  camera: {
    screenAnchorX: 0.5, // where the camera sits on screen (0 = left edge): the centre of the perspective
    lead: 1.0, // m the camera sits ahead of the player, so you see a bit more ahead than behind
    followSharpness: 5, // how tightly the camera chases (higher = snappier, lower = floatier)
    lookAheadPerMps: 0, // extra meters of look-ahead per m/s of speed
    maxLookAhead: 0, // meters
  },

  figure: {
    height: 1.8, // athlete height in meters (drawn size follows pixelsPerMeter)
  },

  /**
   * RUNNER PHYSICS (athletes/runner.js has the whole story): the original's
   * running model, shared by the 100m, the relay and the field events' run-ups,
   * player and AI alike. The hurdles change a little of it (hurdles110.runner).
   *
   * Your speed comes straight from the gaps between your last `gaps` strides:
   *   speed = baseSpeed + gain x (gaps x maxGap - the total of your gaps)
   * Steady tapping: 3 a second 11.1 m/s, 4 a second 11.8, 6 a second 12.5.
   * Every number is the original's, measured from it.
   */
  runner: {
    gaps: 10, // strides remembered
    maxGap: 0.6875, // s: the most one gap counts for
    baseSpeed: 7.8125, // m/s with every gap full: the slowest you run
    gain: 0.892857, // m/s for every second under full
    // Mashing: more than `mashLimit` taps (net of slower ones) closer together than mashGap, and every
    // gap counts as full until you've paused mashPause s (longer the further over the limit).
    mashGap: 0.14, // s
    mashLimit: 6,
    mashMax: 12,
    mashPause: 0.125, // s
    topSpeed: 12.6, // m/s: about the fastest anyone keeps up (for the speed dial, not a limit)
    finishDecel: 3.5, // m/s^2 braking after crossing the line
    // Animation only: meters per full leg cycle (two steps) grows with speed, like
    // real sprinters (about 2 m jogging, about 5.2 m at full speed). So legs turn
    // over faster AND reach further as you speed up.
    strideBase: 0.8, // m per cycle at a standstill (short, quick first steps out of the blocks)
    stridePerMps: 0.37, // extra m per cycle for each m/s
  },

  /**
   * FINISH LEAN (shared by lane races), the original's dive. Near the line the
   * stride targets turn into two orange lean pads. Strides stop counting there
   * and your speed holds. Press both to lean: your chest gains `boost` m/s for
   * `boostDistance` m, then loses as much. So lean boostDistance from the line,
   * whatever your speed: earlier and you're slowing when you get there.
   */
  dip: {
    promptDistance: 20, // m before the line where strides stop and the orange lean pads show
    chordWindow: 0.06, // s; left + right presses this close together count as both thumbs (a snap tap); held down they count however far apart
    armDelay: 0.3, // s after entering the zone before a lean can trigger (stray stride taps); thumbs held down from before then lean right at armDelay
    blink: { period: 0.6, on: 0.3 }, // s: the orange lean pads blink, as in the original (looks only: presses count lit or not)
    boost: 1.904, // m/s the chest gains, then loses (the original's)
    boostDistance: 6.25, // m it gains it over (the original's)
    reach: 0.8, // m ahead of the hips at which the torso is drawn fully pitched forward (about what the boost comes to)
    torsoLead: 0.15, // m the chest is ahead of the hips running upright (timing uses the torso, like real track)
    minCarrySpeed: 5, // m/s; slower than this and you just keep running (no coasting to a halt)
  },

  sprint100: {
    distance: 100,
    lanes: 6,
    // Real start rules: no part of the body may touch the ground on or in front
    // of the line before the gun, so athletes line up with their hands just
    // behind it. The clock still runs from the gun to the line at 100m.
    handGap: 0.05, // m: crouched hands are drawn this far behind the line in every lane
    startX: -0.55, // m: where each athlete's body starts relative to the line (hands clear it in every lane)
    playerLane: 1, // 1 = nearest the camera: the player always runs in the front lane
    startBlink: { period: 0.5, on: 0.3 }, // s: start button + player's lane flash on/off before READY
    countdown: {
      readyTime: 2.5, // s of READY: athletes wait a beat, crouch into the blocks, settle
      crouchDelay: [0.25, 0.55], // s after READY before each athlete starts to crouch (staggered)
      crouchTime: 1.2, // s from standing to settled: bend, hands down, kick rear leg back, then front
      setDelay: [0, 0.18], // s after GET SET before each athlete's hips start to rise
      riseTime: 0.4, // s to rise from the blocks into the set position
      setMin: 1.1, // "GET SET" lasts a random time in [setMin, setMax]
      setMax: 2.3, // so the GO can't be anticipated
      goBanner: 0.7, // s the "GO!" text stays up
    },
    // Random targets: never more than maxSameSide in a row on one side, so after
    // two on the left the next is guaranteed right: learn it and pre-empt it.
    targets: {
      maxSameSide: 2,
      switchChance: 0.5, // chance of switching sides when not forced
      missLockout: 0, // s; a wrong-side tap freezes your input this long (0 = none, like the original)
      missGap: 1.5625, // s a wrong-side tap puts back into your gaps: about 1.5 m/s at once, most of it won back in 4 strides, the rest by the 10th (the original's)
    },
    pads: {
      radius: 56, // target size (visual only; the hit zone is the whole screen half)
      homeY: 0.4, // height of each side's target spot (and the start button), as a fraction of screen height
      edgeInset: 26, // px from the screen edge (plus safe area) to each side's target spot
      // Measured frame by frame from gameplay footage of the original:
      drop: {
        duration: 0.1, // s to fall onto its spot (about 3 frames at 30fps)
        height: 1.65, // starts this many radii above its spot
        startAlpha: 0.7, // slightly see-through at the top, solid when it lands
        trail: 2, // faint rim echoes trailing above it while it falls
      },
      missX: 0.25, // s the red ✕ stays up after a wrong tap (visual only)
      hitRing: {
        duration: 0.18, // s the outline lasts after a hit
        grow: 1.35, // it expands from the pad's rim to this many radii
      },
    },
    // The 100m's rivals (over CONFIG.ai): as slow to react to the gun as players
    // are (the GO has to show on the phone first: the board's recorded runs take
    // 0.25–0.32 s), and a few strides finding their rhythm, as players do (the
    // first gaps about 20% longer). Set so each level is as hard for the same player
    // as it was before the original's running (tools/simulate.mjs).
    ai: {
      highschool: { reaction: [0.33, 0.52], startSlow: 0.2, startStrides: 3, cadence: [1.75, 2.65] },
      collegiate: { reaction: [0.3, 0.45], startSlow: 0.2, startStrides: 3, cadence: [2.25, 2.95] },
      pro: { reaction: [0.26, 0.36], startSlow: 0.2, startStrides: 3, cadence: [2.85, 3.3] },
    },
    driveDistance: 12, // m out of the blocks over which runners rise from a low, forward drive to upright
    finishHold: 2.4, // s after you cross before the results screen
    maxRaceTime: 25, // s; give up and DNF after this
  },

  /**
   * 110m HURDLES, the original's rules and course (events/hurdleRules.js,
   * athletes/hurdler.js). Shares the 100m's start, countdown and lean; only the
   * differences live here (the event merges this over sprint100). At GO and over
   * every hurdle a new set of three numbered buttons appears in shuffled slots:
   * tap 1-2-3. Every running number is the original's.
   */
  hurdles110: {
    distance: 120, // m: the original's 110m Hurdles is run over 120 of its metres
    bannerY: 215, // READY / GET SET / GO! sit below the button row
    maxRaceTime: 30,
    runner: {
      gain: 0.694444, // m/s for every second your last ten gaps are under full (the 100m's is 0.892857)
      runInGain: 0.892857, // the same, from the last hurdle to the line
    },
    hurdles: {
      count: 7,
      first: 10, // m from the start line
      spacing: 15, // m (the last is 20 m from the line, where the lean pads show)
      height: 1.067, // m (drawing only)
    },
    clear: {
      takeoff: 1.797, // m before the hurdle: the set you had is judged, and there's nothing to tap until you're over it
      landing: 1.4, // m after it where the hop ends (looks only)
      missGap: 0.5208, // s each mistake puts back into your oldest gaps at the hurdle: about 0.36 m/s
      trip: {
        // Looks only: the mistakes are what slow you.
        hit: 0.15, // s from takeoff to catching the hurdle
        stumble: 0.4, // s staggering forward, arms flailing
        recover: 0.25, // s to get back into your running form
      },
    },
    buttons: {
      slotsX: [0.16, 0.5, 0.84], // slot centres as a fraction of screen width (hit zones are the thirds)
      y: 0.25, // fraction of screen height
      radius: 64, // bigger, like the original's (was 54)
      fadeIn: 0.08, // s for a new set to fade in
    },
    // Rivals read a new set in `setReact` s, then tap `tapGap` s apart (their
    // reaction to the gun, miss chance, jitter and lean timing come from CONFIG.ai).
    // Set so each level is as hard for the same player as before (tools/simulate.mjs).
    ai: {
      highschool: { setReact: [0.66, 0.96], tapGap: [0.27, 0.4] }, // typical rival about 15.0 s
      collegiate: { setReact: [0.57, 0.8], tapGap: [0.22, 0.31] }, // about 14.3 s
      pro: { setReact: [0.39, 0.51], tapGap: [0.15, 0.2] }, // about 12.4 s
    },
  },

  /**
   * 4x100m RELAY (special event; see relayRules.js). Four legs on one long
   * straight, the 100m's targets and runner physics for each leg, and the
   * baton changing hands in a 20 m zone around each 100 m line: the blue PASS
   * button reaches it out, then TAKE when your teammate is at arm's length.
   * Shares the 100m's start, countdown and finish lean (the anchor leans).
   */
  relay: {
    distance: 400,
    maxRaceTime: 70, // s; give up and DNF after this
    liveWait: 25, // s after you finish to wait for the other teams in a live relay (a missed exchange or two spreads them out)
    zone: { before: 10, after: 10 }, // m either side of each 100 m line: the baton changes hands in here
    waitBack: 20, // m before the line where the outgoing runner waits (they may start before the zone)
    checkTime: 1.2, // s: the outgoing runner takes off when the incoming runner is this far behind them (their check mark)
    outgoing: {
      accel: 6, // m/s^2 from a standing start
      closeRate: 1.4, // m/s: they settle this much slower than the incoming runner, who reels them in
    },
    zoneDecel: 0.2, // m/s^2 the incoming runner loses carrying their speed through the zone
    reachDecel: 0.9, // m/s^2 more once they reach the baton out (PASS): reaching early costs time
    reach: 1.9, // m between the runners (hips) at which the baton can change hands: both arms out
    perfectBand: 0.55, // m inside full reach that counts as PERFECT
    jamGap: 0.9, // m: closer than this and you've run up their back (LATE)
    minGap: 0.45, // m: the incoming runner can't get closer than this
    lateLoss: 1.6, // m/s the outgoing runner loses on a LATE handover, at worst
    whiffLoss: 0.7, // m/s the outgoing runner loses reaching back for a baton that isn't there
    whiffLockout: 0.25, // s before you can TAKE again after a whiff
    doubleTap: 0.08, // s after PASS before a TAKE counts (one press can't be both)
    batonLead: 0.6, // m the baton is ahead of the incoming runner's hips: when it reaches the end of the zone unpassed, it's MISSED
    brakeDecel: 12, // m/s^2: missed, the outgoing runner pulls up...
    handGap: 1.1, // m ...and the incoming runner stops this far behind them, where the baton changes hands
    button: { radius: 66, y: 0.42, hit: 0.34 }, // the PASS / TAKE button: px, fraction of screen height; `hit` = share of screen width it answers to
    banner: 1.1, // s a handover's PERFECT / GOOD / LATE / MISSED stays up
    // Computer teams: PASS once the gap is down to `passGap` m, TAKE at `reach - takeErr` m
    // (a negative error reaches too soon: a whiff).
    ai: {
      highschool: { passGap: [2.76, 5.64], takeErr: [-0.45, 1.3] },
      collegiate: { passGap: [2.6, 5.0], takeErr: [-0.35, 1.1] },
      pro: { passGap: [2.2, 3.4], takeErr: [-0.1, 0.6] },
    },
  },

  /**
   * SURVIVAL (src/survival/survival.js): you against one rival, the five events
   * a round in a random order, until you lose one. The rival gets better each
   * round: `skill` is where he is between the Collegiate rivals (0) and the Pro
   * ones (1) in round 1, 2, 3...; after the list he keeps climbing, by `climb`
   * of the way left to `ceiling` each round (beyond Pro: near perfect).
   * Every rival setting is blended (or carried on past either end) between
   * its Collegiate and Pro values (survival.js blend).
   */
  survival: {
    skill: [0.8, 1.2], // rounds 1-2: a weak Pro, a strong Pro (survival is meant to be hard)
    ceiling: 1.9, // where he's heading after that (near perfect), never quite reached
    climb: 0.2, // each round closes this share of the gap left: smaller steps every round
  },

  /**
   * SQUAD MEETS (docs/meets.md; the meet server, server/, reads these too).
   * The server runs a meet's clock: every stage starts at a set time and has
   * a cutoff, and the meet moves on as soon as every result is in (or the
   * cutoff passes), so nobody can hold it up.
   */
  meet: {
    countdown: 8, // s from the lock (everyone ready) to the first event's title card: the lanes and squads
    titleCard: 8, // s before an event's start that its title card comes up (4 s of card, then 4 s on the track: READY / GET SET, or a round's countdown)
    eventGap: 15, // s from an event's last result to the next event's start: the results and late hits (7 s), then the title card
    roundGap: 12, // s from a field-event round's last attempt to the next round's start (a look at the marks, and the round's replay)
    raceGrace: 3, // s past a race's own limit (maxRaceTime) the server waits for a result before it's a DNF
    fieldCutoff: { longjump: 18, polevault: 22, javelin: 18 }, // s from a round's start: an attempt not done by then is a foul
    reconnect: 20, // s a dropped phone keeps its place in the lobby before it's taken off its squad's sign-up
    lobby: {
      readyWait: 60, // s a squad may stay unready once every other squad is ready, before it's sent back
      shortWait: 60, // s a squad that lost a member (3 of 4) has to fill the place, before it's sent back
      voteWait: 20, // s for every captain to press Start early once the first has, before the votes clear
    },
    podium: 30, // s the final standings are kept on the server for a phone that reconnects
  },

  /**
   * TIME TRIAL (special event; see cyclingRules.js). One hilly road, you
   * against the clock, rivals as see-through ghosts. Each tap is a pedal
   * stroke, left and right in turn; the gear turns pedal speed into road
   * speed. The legs push hardest slowly and give out at `cMax` strokes/s, so
   * power peaks halfway, at cMax / 2: too big a gear on a climb and you grind,
   * too small on the flat and you spin out. Your taps cap how fast the pedals
   * can go round. Downhill, hold both thumbs to tuck.
   */
  cycling: {
    // Gradient (rise / run) at distances along the road (m), eased between the points.
    course: {
      grade: [
        [0, 0], [70, 0], [100, 0.08], [200, 0.08], [225, 0], [250, -0.11], [390, -0.11],
        [420, 0], [490, 0], [510, 0.055], [550, 0.055], [565, 0], [620, 0],
      ],
      length: 620, // m to the finish
      checks: [225, 430], // time checks: the top of the climb, and the bottom of the descent
    },
    gears: [1.9, 2.2, 2.5, 2.8, 3.1, 3.4, 3.7, 4.0], // m the bike goes per pedal stroke, easiest first
    startGear: 0, // index into gears: what you start in (off the ramp in the easiest)
    power: 9, // W/kg at the best pedal speed (cMax / 2)
    cMax: 8, // strokes/s at which the legs have nothing left to push with
    band: [3.3, 4.7], // strokes/s: the green part of the pedal meter (within 3% of best power)
    maxAccel: 3, // m/s^2 at most from pedalling
    soft: 0.35, // strokes/s: pushing fades out as the pedals catch up with your taps
    crawl: 1.6, // m/s: standing on the pedals, you never quite stop on a climb
    gravity: 9.81,
    roll: 0.004, // rolling resistance
    aero: 0.002, // per m: air drag, sitting up
    tuckAero: 0.001, // ...tucked
    tuckHold: 0.12, // s both thumbs down before it's a tuck (not two pedal strokes)
    // Your pedalling rhythm from the taps, as the runner's cadence works.
    pace: { first: 0.3, smoothing: 0.3, idleGrace: 1.3, maxInterval: 0.7 },
    // Bike throw at the line: press both in the last `zone` m.
    throw: { zone: 20, reach: 0.5, rise: 0.22, hold: 0.12, recover: 0.3 },
    wheelFront: 0.84, // m from the bike's middle to the front of the front tyre: what crosses the line
    countdown: 3, // s of 3, 2, 1 on the start ramp
    finishHold: 2.6, // s after you cross before the results
    maxTime: 120, // s; give up after this
    // Rivals: tapping rate, how long they take to see they need a gear, how
    // often they bother to tuck, and how far off their bike throw is (m).
    ai: {
      highschool: { cadence: [2.54, 3.14], react: [1.56, 2.44], tuck: 0.1, throwErr: [-0.92, 2.3], jitter: 0.33 },
      collegiate: { cadence: [3.1, 3.7], react: [1.0, 1.6], tuck: 0.4, throwErr: [-0.6, 1.5], jitter: 0.25 },
      pro: { cadence: [3.8, 4.4], react: [0.3, 0.55], tuck: 0.95, throwErr: [-0.2, 0.5], jitter: 0.15 },
    },
  },

  /**
   * LONG JUMP: the original's rules and physics (longJumpRules.js). The run-up uses the 100m's targets and runner physics.
   */
  longJump: {
    rounds: 3, // attempts; your best counts
    runway: 59.34, // m from the start to the foul line (front edge of the board), the original's: 43 m of strides, then the zone
    // The runway's edge stripes are colored before the board, as in the
    // original, so the line doesn't sneak up on you (m before the foul line).
    runwayZones: [
      { from: 16, to: 10.7, color: '#ffd21f' }, // yellow: the takeoff pads start blinking at 16 m
      { from: 10.7, to: 5.3, color: '#ff8a1c' }, // orange
      { from: 5.3, to: 0.2, color: '#e8281e' }, // red: jump now
    ],
    zoneDistance: 16, // m before the line where the pads turn orange: strides stop, press both to take off
    glide: 0, // m before the zone where the targets go and your speed holds, striped white (0 = none, as in the original)
    settle: 0.3, // s into the zone that thumbs overlapping from your last strides don't count as a takeoff (runUp.js settled)
    blink: { period: 0.6, on: 0.3 }, // s: the orange takeoff pads blink, as in the original
    chordWindow: 0.08, // s: left + right presses this close together count as both (a snap tap); holding both down counts however far apart they landed
    overrun: 2, // m past the line without jumping and it's a foul
    metre: 1.625, // m of running to a metre of jump: the original draws its pit this much bigger, signs and all
    pit: { from: 1, to: 13 }, // the sand, in metres of jump from the line
    // The flight, in m, s and m/s, stepped every `tick` s. Every number is the original's.
    jump: {
      tick: 1 / 32,
      gravity: 10.15625, // m/s²
      forward: { floor: 7.8125, keep: 0.5 }, // speed kept off the board: `floor`, and this share of what you have over it
      lift: { base: 1.953125, perMps: 0.3, max: 6.34765625 }, // m/s up: base, plus this per m/s of run-up, up to max
      collapse: 9.375, // m/s² of forward speed lost past the top until you stretch (at once if you pressed too early)
      stretch: { kick: 3.90625, fallCost: 0.25 }, // m/s up when you stretch, less this share of how fast you're falling
    },
    // A press this long (s) before the top of the jump, still held at the top, stretches right at the
    // top: ours, for thumbs. Any earlier and the stretch is wasted, as in the original.
    stretch: { grace: 0.12 },
    // Down in the sand you slide on (looks only: the mark is where you came down): at least
    // sitSpeed (stretched) or flopSpeed (not) m/s, slowing by `slow` m/s². splash: grains of sand thrown up.
    landing: { sitSpeed: 9.765625, flopSpeed: 7.8125, slow: 21.875, splash: 200 },
    // Rivals: run-up pace from CONFIG.ai, plus where they take off relative to
    // the line (negative = over it: foul) and how late they stretch.
    ai: {
      highschool: { cadence: [1.9, 2.52], takeoffGap: [-0.19, 0.99], stretchDelay: [0.13, 0.56] },
      collegiate: { cadence: [2.7, 3.4], takeoffGap: [-0.12, 0.65], stretchDelay: [0.1, 0.4] },
      pro: { cadence: [3.7, 4.5], takeoffGap: [-0.03, 0.22], stretchDelay: [0.06, 0.2] },
    },
    markHold: 2, // s after landing before the mark banner
  },

  /**
   * KIDS MODE (the KIDS switch on the Play tab; core/storage.js kidsMode): the
   * five events so a 5-year-old can play them against the normal computer
   * rivals. Only the player's side changes. Nothing counts (online/bests.js).
   * test/kids.test.mjs plays it as a small child would and prints how they place.
   */
  kids: {
    radius: 78, // px: the targets
    targets: {
      gap: 0.5, // s after a hit before the next target drops in
      missGap: 3, // s the first tap on the wrong side puts back into your gaps (more at the same target cost nothing): a red ✕, and most of your speed until about four good taps later
    },
    // Your speed, as the runner's (CONFIG.runner), but from fewer, much longer gaps: a tap every
    // second or two is a good pace. race: the 100m; runUp: the field events; hurdles: the numbers.
    // (Each also has `mash`.)
    race: { gaps: 4, maxGap: 2.4, baseSpeed: 7.8, gain: 0.72 },
    runUp: { gaps: 4, maxGap: 2.4, baseSpeed: 8.8, gain: 0.5 },
    hurdles: { gaps: 5, maxGap: 2.4, baseSpeed: 7.1, gain: 0.3, runInGain: 0.3, mashGap: 0.45, quickUnder: 1.75, quickGain: 1.24 }, // quick: m/s more for every second your gaps total under quickUnder, so quick thumbs run what they would over the normal 7 hurdles
    // Mashing, as the runner's, but for small thumbs: mashLimit taps or so in a row closer together than mashGap,
    // a button there or not, and you're at baseSpeed until you pause (the buttons carry on as ever). A slower tap takes
    // mashEase off the count (never below mashFloor), so a fumble or two after a miss never adds up to mashing.
    mash: { mashGap: 0.35, mashLimit: 7, mashMax: 9, mashPause: 0.35, mashEase: 3, mashFloor: 0 },
    lane: { dipPromptDistance: 8, maxRaceTime: 60 }, // m before the line the targets stop (the lean is done for you); s to give up after
    course: { count: 4, first: 22, spacing: 26 }, // the hurdles, further apart (everyone's): four sets of 1 2 3
    numbers: { radius: 78, hint: 2, missGap: 2.5 }, // px; s without a right tap before the next number pulses; s the first wrong number (until you find the right one) puts back into your gaps
    button: { radius: 84, y: 0.45 }, // JUMP / VAULT / THROW: px, fraction of screen height (a tap anywhere presses it)
    // One press does the rest. Too early is kept: you go at `earliest` m before the line. No press: you go at the
    // line anyway, and land in a heap. stretch: s after the top of the jump that you stretch.
    longJump: { earliest: 3, stretch: 0.1 },
    // The plant and letting go are done for you. Pressed `span` s or more before the plant, you let go `early` s
    // before the best moment (less the nearer you were); never pressed, `none` s before it.
    poleVault: { span: 1.2, early: 0.13, none: 0.19 },
    // from: m before the line that THROW appears. It's thrown when you press; never pressed, it goes at the
    // line, drawn back only `none` of the way (the spark's way to the tip).
    javelin: { from: 20, none: 0.2, runUp: { baseSpeed: 9.1 } },
  },

  debug: {
    // 1 = draw a marker wherever the game receives each tap during a race, with
    // what it did: green hit, red miss, grey ignored (and why). A press with no
    // marker never reached the game (the phone or browser swallowed it).
    tapMarkers: 0,
  },

  /**
   * AI opponents tap like the player does, through the same runner physics,
   * with per-athlete cadence drawn from a range. Tune difficulty here.
   */
  /**
   * JAVELIN: the original's (see javelinRules.js). The foul line
   * is at world x = 0; the run-up uses the 100m's targets and runner physics.
   */
  javelin: {
    rounds: 3, // throws; your best counts
    runway: 70, // m from the start to the foul line, the original's: 40 m of strides, then the zone
    zoneDistance: 30, // m before the line: orange pads, strides stop, press and hold both to draw the javelin back
    glide: 0, // m before the zone where the targets go and your speed holds, striped white (0 = none, as in the original)
    settle: 0.3, // s into the zone that thumbs overlapping from your last strides don't count as a throw (runUp.js settled)
    // Runway edge stripes, in m before the line (as in the original: yellow, orange, then red).
    runwayZones: [
      { from: 30, to: 20, color: '#ffd21f' },
      { from: 20, to: 10, color: '#ff8a1c' },
      { from: 10, to: 0.1, color: '#e8281e' },
    ],
    blink: { period: 0.6, on: 0.3 }, // s: the orange pads blink until you press
    chordWindow: 0.12, // s: not used: both thumbs down counts however far apart they landed (core/thumbs.js)
    // s after the hold starts: a thumb that comes up this soon and is down again inside it doesn't throw
    // (the thumb from your last stride gripping again). Up for good: thrown when it came up.
    regrip: 0.3,
    // THE THROW ITSELF: the original's physics (events/javelinRules.js has the whole story), in m, s and
    // m/s, stepped every `tick` s. Every number is the original's, taken from it.
    tick: 1 / 32,
    metre: 1.3515625, // m of running to a metre of throw: the field is drawn that much bigger
    // Held: where the nose will point climbs from 0 at `rate` deg/s to `turn`, then starts again. The
    // spark shows it: up the javelin to the tip (half of `turn`, 1.07 s) and back.
    aim: { rate: 42.1875, turn: 90 },
    // Let go: you run on for `runOn` s and it leaves `time` s after you let go, from where you stopped,
    // `height` m up, at `angle` deg and `speed` times your running speed.
    throw: { runOn: 0.46875, time: 0.78125, speed: 3, angle: 45, height: 2 },
    // gravity: m/s² on its two ends (the nose is heavier). air: 1/s, how hard the air pushes back on each
    // end's speed across the shaft (more on the tail, so it noses over). spin: how much turning it keeps a tick.
    flight: { gravity: { nose: 6.6875, tail: 4 }, air: { nose: 0.375, tail: 0.625 }, spin: 0.96484375 },
    javelinLength: 2.6, // m
    view: { speed: 1, ppm: 62 }, // the flight shot: time scale, px per m of throw
    landHold: 2.2, // s showing where it landed before the banner
    overrun: 2, // m past the line, never let go: foul
    // gap: m behind the line it leaves the hand (negative: a foul). holdErr: s either side of the spark reaching the tip.
    ai: {
      highschool: { cadence: [1.9, 2.52], gap: [-0.46, 4.52], holdErr: 0.8 },
      collegiate: { cadence: [2.7, 3.4], gap: [-0.3, 3.0], holdErr: 0.55 },
      pro: { cadence: [3.7, 4.5], gap: [-0.1, 1.1], holdErr: 0.25 },
    },
  },

  /**
   * POLE VAULT, from footage of the original (see poleVaultRules.js). The box
   * (where the pole plants) is at world x = 0; the run-up uses the 100m's
   * targets and runner physics.
   */
  poleVault: {
    rounds: 3, // attempts; your best counts
    runway: 60, // m from the start to the box, the original's: 40 m of strides, then the zone (the plant is about 4.7 m short of the box)
    // The pole (its length is the physics': physics.pole.length, tip to the top hand, which holds
    // the very end). gripY: about where the top hand is at the plant (m), which sets plantX, where
    // your hips are as the tip reaches the box, -sqrt(length² - gripY²): the run-up and its zone are laid out
    // from it, and the vault itself plants when the physics' tip gets there.
    // carryAngle: rad above level while running (tip high; it drops through the plant zone);
    // grip: m from the top hand to the bottom hand (about shoulder width, as real vaulters hold it).
    // dropShare: how much of the plant zone the tip takes to come down to (nearly) level, as in
    // the original: down early, then the spark crawls along the low pole to the plant.
    // sparkDelay: share of the zone before the spark sets off from your hands (the original's
    // starts about 0.17 s after the pads light). docs/pole-vault-original.md has the measurements.
    pole: { gripY: 1.7, carryAngle: 0.698132, grip: 0.55, dropShare: 0.85, sparkDelay: 0.1 },
    zoneDistance: 15.3, // m before the plant (20 before the box, as in the original): orange pads, strides stop, the pole tip drops to the box and the spark runs down it (about 1.4 s at 40 km/h)
    glide: 0, // m before the zone where the targets go and your speed holds, striped white (0 = none, as in the original)
    settle: 0.3, // s into the zone that thumbs overlapping from your last strides don't count as a plant (runUp.js settled)
    // Runway edge stripes, in m before the box (the plant is about 4.7 m out).
    runwayZones: [
      { from: 20, to: 15, color: '#ffd21f' },
      { from: 15, to: 10, color: '#ff8a1c' },
      { from: 10, to: 4.8, color: '#e8281e' },
    ],
    blink: { period: 0.6, on: 0.3 }, // s: the orange pads blink while the spark runs down
    chordWindow: 0.12, // s: not used: both thumbs down counts however far apart they landed (core/thumbs.js)
    // lateMiss: s after the plant with no press yet that you've run through: no height (a press
    // that late is worth almost nothing anyway, events/vaultPhysics.js).
    lateMiss: 0.5,
    // THE VAULT ITSELF: the original's physics (events/vaultPhysics.js has the whole story), in
    // m, s and m/s, stepped every `tick` s. Every number is the original's, measured from it.
    physics: {
      tick: 1 / 32,
      gravity: 10.9375, // m/s²
      // length: m from the tip to the top hand, straight. spring: 1/s², the push back per m of bend.
      // free: once nobody holds it (for show). gravity: m/s² on its two ends; spring: 1/s, how hard they
      // push back to its length; hitting the ground, an end keeps `bounce` of its speed upward and
      // `slide` along it, and flicks the other end up by `kick` of it.
      // calm: the same once you've come to rest, and the speed it keeps a step lying (drag) or not (drift).
      pole: { length: 5.0390625, spring: 16, free: { gravity: 21.875, spring: 4, bounce: 0.47, slide: 0.31, kick: 0.78 }, calm: { bounce: 0.35, kick: 0.586, drag: 0.39, drift: 0.9 } },
      // Through the plant zone. lift: m your hands are above your body, carried low at the start of
      // the zone and rising to overhead at the plant, in steps of the third number (all the way up
      // the moment you press). angle,
      // reach: the tip comes down a straight line to the box from `reach` m out along `angle`
      // (rad above level) from your hands. drive: m/s² the tip is driven down once you press.
      carry: { lift: [0.78125, 1.953125, 0.015625], angle: 0.8956, reach: 4.4997, drive: 32.8125 },
      // ENERGY: your speed into the zone above `floor` m/s. It's what the release turns into height.
      energy: { floor: 7.8125 },
      // The plant press. perfect: m short of the box the tip can be and cost nothing; earlyCost:
      // m/s of energy lost for every m further out. hop: m/s up as you jump (and the least speed
      // you take onto the pole).
      press: { perfect: 0.3662109375, earlyCost: 2, hop: 1.953125 },
      // Pressed only after the plant (stopped against the pole): you swing at least `swing` m/s,
      // or your speed plus `push`, lifted `lift` m/s.
      late: { swing: 6.103515625, push: 1.46484375, lift: 2.44140625 },
      // On the pole, held. For the first steerTicks steps, with your hands above steerAbove m, they're
      // steered over the top of the pole (damp: share of forward speed lost a step; steer: 1/s² toward
      // the tip); after that they slow by `drag` m/s². The pole bends until it starts to straighten,
      // or bendTicks steps. follow: as it straightens your body trails your hands: a step keeps
      // follow[0] of its climb, plus follow[1]/s × how far below your hands it is (follow[2] above).
      swing: { steerTicks: 31, steerAbove: 1.8310546875, damp: 0.1953125, steer: 16, drag: 4.6875, bendTicks: 93, follow: [0.5859375, 28.75, 4.75] },
      // Letting go. Up: kick × (energy − kickFloor) m/s, never less than none. Forward: at least
      // reach/s × how far short of the bar you are. toss: m/s the pole goes back toward the runway.
      release: { kick: 1.25, kickFloor: 1.318359375, reach: 1.25, toss: 2.44140625 },
      // Your vault: the lowest your body is within `half` m of the bar (uprightX), × markScale.
      bar: { half: 0.152587890625 },
      // In the air. matDrag: forward speed kept a step past the bar, and twice as far. bounce: m/s
      // back and up off the front of the mat, short of the bar. falling: m/s down that counts as
      // falling. restBelow: m; at rest under this height you've stopped.
      air: { matDrag: [250 / 256, 240 / 256], bounce: [2.9296875, 5.859375], falling: 0.9765625, restBelow: 0.9918212890625 },
      // The mark for a body height over the bar: the original's share of it. Same speed into the
      // zone, same timing, and you vault what you would there (within about 2% on a clean one).
      markScale: 0.7665,
    },
    // Layout as in the original (further than real): the standards stand well past the box, so
    // you push off the pole and fly forward to the bar, leaving the pole behind; the mat starts
    // just past the box.
    mat: { from: 0.7227, to: 6.5, height: 0.957 }, // m past the box (the physics lands on it)
    uprightX: 1.953125, // m past the box: the bar (the physics measures your height over it)
    // The crossbar, as in the original: it waits at `rest` m, then rises with
    // your hips once you're up the pole and stops at the height you clear.
    // Every attempt starts from `rest` again (your best doesn't set it).
    bar: { rest: 2.0, follow: 14 }, // m; how tightly it follows (higher = tighter)
    markHold: 1.1, // s after landing before the result banner (the original's height shows about 0.9 s after)
    standUp: 0.9, // s from landing on your back to on your feet (the original's is quick)
    // topFrac: the camera rises to keep the vaulter at least this far down the screen.
    // zoom: closer in than the other events, from the top of the screen, so the runway sits
    // low (as in the original) and there's room above for the vault.
    // plantKick: m the camera jolts back as the pole plants (the original's jumps about half a meter).
    // lead: m further ahead of you than the other events while running (the original keeps you
    // in the left third, about 37% across); zoneLead: m more by the plant (27% across there, so
    // the box and mat come into view); flyLead: m ahead once you're off the pole (back near the
    // middle). drop: share of the screen the world sits lower at rest (the original's feet are
    // 83% of the way down).
    camera: { topFrac: 0.3, zoom: 1, plantKick: 0.45, lead: 3.5, zoneLead: 2, flyLead: 0.6, drop: 0.17 },
    ai: {
      highschool: { cadence: [2.1, 2.8], pressErr: 0.22, releaseErr: 0.22, missChance: 0.1 },
      collegiate: { cadence: [2.65, 3.3], pressErr: 0.18, releaseErr: 0.2, missChance: 0.07 },
      pro: { cadence: [3.45, 4.2], pressErr: 0.11, releaseErr: 0.13, missChance: 0.03 },
    },
  },

  /**
   * THE ECONOMY's numbers (src/economy/balance.js): kept apart from the game's
   * feel, because the meet server owns them. Read them here as before
   * (CONFIG.economy.xp...): it's the same object.
   */
  economy: BALANCE,

  // A rival's wrong-side tap costs what yours does: sprint100.targets' missGap and
  // missLockout (athletes/ai.js). An event with rules of its own says so (hurdles110.js).
  ai: {
    // High School: a step below Collegiate in every event (each event's own
    // `ai` too): what Collegiate is to Pro, the other way. tools/simulate.mjs.
    highschool: {
      cadence: [1.74, 2.64],
      reaction: [0.23, 0.44],
      jitter: 0.36,
      fatigue: 0.07,
      missChance: 0.042,
      dipError: [-1.7, 3.5],
    },
    collegiate: {
      cadence: [2.3, 3.1], // strides/s range across the field
      reaction: [0.2, 0.35], // s from GO to first stride
      jitter: 0.3, // +/- fraction of randomness on each stride interval (reaction variance)
      fatigue: 0.05, // cadence lost by the finish (fades in over the last 40%)
      missChance: 0.03, // chance a stride is a wrong-side tap instead
      dipError: [-1.2, 2.5], // m; AI leans at the ideal spot plus this (negative = late)
    },
    pro: {
      cadence: [3.0, 3.68],
      reaction: [0.16, 0.24],
      jitter: 0.22,
      fatigue: 0.03,
      missChance: 0.015,
      dipError: [-0.6, 1.2],
    },
  },
};
