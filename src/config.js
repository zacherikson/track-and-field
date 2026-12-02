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
   * RUNNER PHYSICS (shared by every running event, player and AI alike).
   *
   *   correct inputs ("strides") -> cadence (strides/s, smoothed) -> target speed -> speed
   *
   * - Cadence is 1 / (smoothed interval between strides). If you stop, the time
   *   since your last stride (divided by idleGrace) counts as the interval, so
   *   the target speed falls away smoothly instead of instantly.
   * - Target speed = topSpeed * (cadence / cadenceForTopSpeed) ^ speedCurve.
   * - Actual speed chases the target: up at a limited acceleration that fades as
   *   you get faster (a real sprinter's drive phase), down at coastDecel.
   * In the 100m a stride is a tap on the lit target. Reading random targets caps
   * humans at roughly 3-6 strides/s, so the numbers below are tuned for that.
   */
  runner: {
    cadenceForTopSpeed: 5.2, // strides/s needed for top speed
    speedCurve: 0.6, // <1 = forgiving, 1 = linear, >1 = rewards only elite play
    topSpeed: 13.4, // m/s at full cadence
    // The start: your first tap launches you out of the blocks at minSpeed, with
    // your pace assumed to be startPace. Your real taps then pull the pace toward
    // your actual rhythm, so a good tapper keeps accelerating and a slow one eases
    // back, but never below minSpeed. Start fast, slow down if you can't keep up.
    minSpeed: 7.0, // m/s: your speed on the first tap, and the slowest you run after it (stumbles can dip below it briefly)
    startPace: 4.5, // strides/s your pace is assumed to be on the first stride
    accelMax: 10.0, // m/s^2 from standstill
    accelFalloff: 0.72, // accel shrinks by this fraction as speed approaches topSpeed
    coastDecel: 4.5, // m/s^2 lost when your cadence is below what your speed needs
    finishDecel: 3.5, // m/s^2 braking after crossing the line
    cadenceSmoothing: 0.1, // 0..1 weight of the newest stride interval (higher = twitchier)
    idleGrace: 1.2, // a gap must exceed this x your usual interval before it slows you
    maxIntervalForAvg: 0.6, // s; long pauses count as this, so you recover quickly
    minStrideInterval: 0, // s; inputs closer than this to the last stride are ignored (two-thumb chords)
    // Animation only: meters per full leg cycle (two steps) grows with speed, like
    // real sprinters (about 2 m jogging, about 5.2 m at full speed). So legs turn
    // over faster AND reach further as you speed up.
    strideBase: 0.8, // m per cycle at a standstill (short, quick first steps out of the blocks)
    stridePerMps: 0.37, // extra m per cycle for each m/s
  },

  /**
   * FINISH LEAN (shared by lane races). Near the line the stride targets turn
   * into two orange lean pads (press both). Strides stop counting there: you carry your
   * speed. Press both thumbs together to lean: the torso pitches forward while
   * the legs keep running. Best timing puts your chest at full stretch right on
   * the line. Too early and you're upright again and slowing when you get there.
   */
  dip: {
    promptDistance: 20, // m before the line where strides stop and the orange lean pads show
    chordWindow: 0.06, // s; left + right presses this close together count as both thumbs (a snap tap); held down they count however far apart
    armDelay: 0.3, // s after entering the zone before a lean can trigger (stray stride taps); thumbs held down from before then lean right at armDelay
    blink: { period: 0.6, on: 0.3 }, // s: the orange lean pads blink, as in the original (looks only: presses count lit or not)
    reach: 1.0, // m the chest gets ahead of the hips at full lean
    torsoLead: 0.15, // m the chest is ahead of the hips running upright (timing uses the torso, like real track)
    riseTime: 0.32, // s to reach full lean (smooth, committed dip)
    holdTime: 0.16, // s held at full lean
    recoverTime: 0.22, // s to straighten back up
    leanDecel: 1.0, // m/s^2 lost while leaning
    postLeanDecel: 4.5, // m/s^2 lost once you straighten up before the line (leaned too early)
    minLeanSpeed: 4, // m/s; an early lean slows you to no less than this
    carryDecel: 0.4, // m/s^2 lost while carrying speed through the lean zone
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
      missSpeedLoss: 2.1, // m/s lost on a wrong-side tap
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
    // first gaps about 20% longer). Their cadence makes up for it, so finish
    // times stay where they were (tools/simulate.mjs).
    ai: {
      highschool: { reaction: [0.33, 0.52], startSlow: 0.2, startStrides: 3, cadence: [1.85, 2.79] },
      collegiate: { reaction: [0.3, 0.45], startSlow: 0.2, startStrides: 3, cadence: [2.42, 3.26] },
      pro: { reaction: [0.26, 0.36], startSlow: 0.2, startStrides: 3, cadence: [3.2, 3.6] },
    },
    driveDistance: 12, // m out of the blocks over which runners rise from a low, forward drive to upright
    finishHold: 2.4, // s after you cross before the results screen
    maxRaceTime: 25, // s; give up and DNF after this
  },

  /**
   * 110m HURDLES, from footage of the original. Shares the 100m's start,
   * countdown and lean; only the differences live here (the event merges this
   * over sprint100). At GO and at every hurdle a new set of three numbered
   * buttons appears in shuffled slots: tap 1-2-3. How fast you clear a set sets
   * your pace until the next hurdle (see hurdleRules.js).
   */
  hurdles110: {
    distance: 110,
    dipPromptDistance: 17, // m: the lean zone starts just after the last hurdle's landing
    bannerY: 215, // READY / GET SET / GO! sit below the button row
    maxRaceTime: 30,
    runner: {
      // Pace = your taps within a set (reaction to the new set, then the two
      // taps after it), smoothed across sets.
      cadenceForTopSpeed: 4.6, // taps/s for full speed
      speedCurve: 0.5,
      topSpeed: 10.2, // m/s
      cadenceSmoothing: 0.35, // each set counts: a quick set speeds you up right away
    },
    hurdles: {
      count: 7, // the original has 7 (one every ~1.4 s), not the real 10
      first: 13.72, // m from the start line
      spacing: 12.9, // m
      height: 1.067, // m (drawing only)
    },
    clear: {
      takeoff: 2.1, // m before the hurdle where the hop starts (and the next set appears)
      landing: 1.4, // m after it where the hop ends
      cleanLoss: 0.3, // m/s lost clearing a hurdle cleanly
      minSpeed: 4.0, // m/s: slower than this at takeoff and you trip
      tripFaults: 1, // any fault (a wrong number, or a button not tapped in time) trips you at the hurdle
      trip: {
        hit: 0.2, // s from takeoff to catching the hurdle
        stumble: 0.4, // s staggering forward, arms flailing, braking
        recover: 0.25, // s to get back into your running form
        decel: 15, // m/s^2 you lose while stumbling (no sudden speed drop: you brake, then build up again)
      },
    },
    missSpeedLoss: 0, // m/s lost on the spot for a wrong number: none, the trip at the next hurdle is the penalty (and you lose that stride)
    buttons: {
      slotsX: [0.16, 0.5, 0.84], // slot centres as a fraction of screen width (hit zones are the thirds)
      y: 0.25, // fraction of screen height
      radius: 64, // bigger, like the original's (was 54)
      fadeIn: 0.08, // s for a new set to fade in
    },
    // Rivals read a new set in `setReact` s, then tap `tapGap` s apart (their
    // reaction to the gun, miss chance, jitter and lean timing come from CONFIG.ai).
    ai: {
      highschool: { setReact: [0.65, 0.96], tapGap: [0.25, 0.36] }, // typical rival about 15.6s
      collegiate: { setReact: [0.55, 0.78], tapGap: [0.21, 0.3] }, // typical rival about 14.3s
      pro: { setReact: [0.42, 0.56], tapGap: [0.16, 0.22] }, // typical rival about 12.5s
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
    roundGap: 4, // s from a field-event round's last attempt to the next round's start (a look at the marks)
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
   * LONG JUMP, from footage of the original plus real rules (see
   * longJumpRules.js). The run-up uses the 100m's targets and runner physics.
   */
  longJump: {
    rounds: 3, // attempts; your best counts
    runway: 50, // m from the start to the foul line (front edge of the board): 33 m of strides before the glide and the zone
    // The runway's edge stripes are colored before the board, as in the
    // original, so the line doesn't sneak up on you (m before the foul line).
    runwayZones: [
      { from: 12, to: 8, color: '#ffd21f' }, // yellow: the takeoff pads start blinking at 12 m
      { from: 8, to: 4, color: '#ff8a1c' }, // orange
      { from: 4, to: 0.2, color: '#e8281e' }, // red: jump now
    ],
    zoneDistance: 12, // m before the line where the pads turn orange: strides stop, press both to take off
    glide: 5, // m before the zone: the targets go, taps do nothing, your speed holds (0 = none)
    blink: { period: 0.6, on: 0.3 }, // s: the orange takeoff pads blink, as in the original
    chordWindow: 0.08, // s: left + right presses this close together count as both (a snap tap); holding both down counts however far apart they landed
    overrun: 0.4, // m past the line without jumping and it's a foul
    jump: {
      keepX: 0.8, // share of run-up speed kept forward at takeoff
      liftBase: 3.6, // m/s upward at takeoff (higher than real, as in the original)...
      liftPerMps: 0.06, // ...plus this per m/s of run-up speed
      gravity: 9.81,
      landDrop: 0.5, // m the hips drop below takeoff height by landing (feet reach out in front)
      reach: 0.6, // m the heels land ahead of the hips (legs thrust out: full stretch)
      // No stretch: past the top the arc collapses. You crumple, legs tucked
      // under, drop steeply and flop forward onto your face.
      collapse: {
        keepX: 0.5, // share of your forward speed left past the top
        landDrop: 0.4, // m the hips drop below takeoff height when the feet hit the sand
        reach: 0, // m the heels land ahead of the hips (feet right under you)
      },
    },
    // In the air, as in the original: slow motion and a higher arc, so the
    // flight looks big and you have time to see the top coming. Looks only:
    // distances are the same.
    flight: {
      slowMo: { rate: 0.9, ramp: 0.15 }, // the clock eases down to 0.9x over the first 0.15 s after takeoff
      heightScale: 1.5, // the arc is drawn this much higher
      airStrides: 0, // leg cycles "running in the air" on the way up (0 = the original's arch-back hang)
    },
    // Stretch animation (s after pressing): knees snap up, jackknife, legs out;
    // then the heels reach for the sand over the last `contact` s.
    anim: { snap: 0.08, dive: 0.2, glide: 0.42, contact: 0.14 },
    // After the heels hit: you slide on through the sand (looks only; the mark
    // is where the heels went in).
    landing: {
      slide: 0.6, // m the body slides forward after a stretched landing
      slideTime: 0.3, // s the slide takes
      splash: 24, // sand puffs kicked up
    },
    stretch: {
      // Press both at the top of the jump and you throw yourself forward: a kick
      // (times the stretch quality) from that moment, landing far out on your heels.
      // A mini double jump: a little hop up, then a long flat glide.
      carryX: 0.8, // forward speed after a perfect stretch, as a share of your takeoff speed
      kickY: 1.4, // m/s hop upward
      window: 0.95, // real s the pads stay up after the top of the jump; the later you press, the weaker the kick
      grace: 0.12, // s: a press this long before the top of the jump, still held at the top, stretches right at the top
      // Both thumbs held down all the way from takeoff: false = no stretch (you
      // must press again near the top: the skill); true = stretch at the top,
      // with the kick scaled by holdThroughK. Design call, open with Zachary.
      holdThrough: false,
      holdThroughK: 0.5,
    },
    // Rivals: run-up pace from CONFIG.ai, plus where they take off relative to
    // the line (negative = over it: foul) and how late they stretch.
    ai: {
      highschool: { cadence: [1.9, 2.52], takeoffGap: [-0.19, 0.99], stretchDelay: [0.13, 0.56] },
      collegiate: { cadence: [2.7, 3.4], takeoffGap: [-0.12, 0.65], stretchDelay: [0.1, 0.4] },
      pro: { cadence: [3.7, 4.5], takeoffGap: [-0.03, 0.22], stretchDelay: [0.06, 0.2] },
    },
    markHold: 2.2, // s after landing before the mark banner
    markPan: { delay: 0.45 }, // s after landing before the camera pulls back to show the takeoff footprint and the landing mark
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
   * JAVELIN, from footage of the original (see javelinRules.js). The foul line
   * is at world x = 0; the run-up uses the 100m's targets and runner physics.
   */
  javelin: {
    rounds: 3, // throws; your best counts
    runway: 58, // m from the start to the foul line: 33 m of strides before the glide and the zone, as in the long jump
    zoneDistance: 20, // m before the line: orange pads, strides stop, press and hold both to draw the javelin back
    glide: 5, // m before the zone: the targets go, taps do nothing, your speed holds (0 = none)
    // Runway edge stripes, in m before the line (as in the original: yellow, then red).
    runwayZones: [
      { from: 20, to: 10, color: '#ffd21f' },
      { from: 10, to: 0.1, color: '#e8281e' },
    ],
    blink: { period: 0.6, on: 0.3 }, // s: the orange pads blink until you press
    chordWindow: 0.12, // s: not used: both thumbs down counts however far apart they landed (core/thumbs.js)
    // Held: the javelin's angle climbs from `start` at `rate` deg/s, up to `max`.
    // The best release angle is `best`; efficiency falls to 0 at `spread` deg off it.
    angle: { start: 8, rate: 22, max: 78, best: 36, spread: 42 },
    // s after the hold starts: a thumb that comes up this soon and is down again inside it doesn't throw
    // (the thumb from your last stride gripping again). Up for good: thrown when it came up.
    regrip: 0.3,
    // Distance before the angle and the gap: base + perMps * (speed - vRef), in m.
    distance: { base: 89, perMps: 8, vRef: 11 },
    javelinLength: 2.6, // m
    throwTime: 0.22, // s from letting go to the javelin leaving the hand
    flight: { speed: 1, ppm: 62 }, // flight camera: time scale, px per m
    landHold: 2.2, // s showing where it landed before the banner
    overrun: 0.3, // m past the line still holding: foul
    ai: {
      highschool: { cadence: [1.9, 2.52], gap: [-0.46, 4.52], angleErr: 27 },
      collegiate: { cadence: [2.7, 3.4], gap: [-0.3, 3.0], angleErr: 18 },
      pro: { cadence: [3.7, 4.5], gap: [-0.1, 1.1], angleErr: 7 },
    },
  },

  /**
   * POLE VAULT, from footage of the original (see poleVaultRules.js). The box
   * (where the pole plants) is at world x = 0; the run-up uses the 100m's
   * targets and runner physics.
   */
  poleVault: {
    rounds: 3, // attempts; your best counts
    runway: 59, // m from the start to the box: 33 m of strides before the glide and the zone (the plant is 4.03 m short of the box), as in the long jump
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
    zoneDistance: 17, // m before the plant: orange pads, strides stop, the pole tip drops to the box and the spark runs down it (about 1.55 s at 40 km/h; Zachary's tuning, the original's is 1.37 s)
    glide: 5, // m before the zone: the targets go, taps do nothing, your speed holds (0 = none)
    // Runway edge stripes, in m before the box (the plant is about 4.7 m out).
    runwayZones: [
      { from: 22, to: 16, color: '#ffd21f' },
      { from: 16, to: 10, color: '#ff8a1c' },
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
      pole: { length: 5.04, spring: 16 },
      // Through the plant zone. lift: m your hands are above your body, carried low at the start of
      // the zone and rising to overhead at the plant (all the way up the moment you press). angle,
      // reach: the tip comes down a straight line to the box from `reach` m out along `angle`
      // (rad above level) from your hands. drive: m/s² the tip is driven down once you press.
      carry: { lift: [0.78125, 1.953125], angle: 0.8956, reach: 4.4997, drive: 32.8125 },
      // ENERGY: your speed into the zone above `floor` m/s. It's what the release turns into height.
      energy: { floor: 7.8125 },
      // The plant press. perfect: m short of the box the tip can be and cost nothing; earlyCost:
      // m/s of energy lost for every m further out. hop: m/s up as you jump (and the least speed
      // you take onto the pole).
      press: { perfect: 0.3662, earlyCost: 2, hop: 1.953125 },
      // Pressed only after the plant (stopped against the pole): you swing at least `swing` m/s,
      // or your speed plus `push`, lifted `lift` m/s.
      late: { swing: 6.1035, push: 1.4648, lift: 2.4414 },
      // On the pole, held. For the first steerTicks steps, with your hands above steerAbove m, they're
      // steered over the top of the pole (damp: share of forward speed lost a step; steer: 1/s² toward
      // the tip); after that they slow by `drag` m/s². The pole bends until it starts to straighten,
      // or bendTicks steps. follow: as it straightens your body trails your hands: a step keeps
      // follow[0] of its climb, plus follow[1]/s × how far below your hands it is (follow[2] above).
      swing: { steerTicks: 31, steerAbove: 1.8311, damp: 0.1953, steer: 16, drag: 4.6875, bendTicks: 93, follow: [0.5859, 28.75, 4.75] },
      // Letting go. Up: kick × (energy − kickFloor) m/s, never less than none. Forward: at least
      // reach/s × how far short of the bar you are. toss: m/s the pole goes back toward the runway.
      release: { kick: 1.25, kickFloor: 1.3184, reach: 1.25, toss: 2.4414 },
      // Your vault: the lowest your body is within `half` m of the bar (uprightX), × markScale.
      bar: { half: 0.1526 },
      // In the air. matDrag: forward speed kept a step past the bar, and twice as far. bounce: m/s
      // back and up off the front of the mat, short of the bar. falling: m/s down that counts as
      // falling. restBelow: m; at rest under this height you've stopped.
      air: { matDrag: [250 / 256, 240 / 256], bounce: [2.9297, 5.8594], falling: 0.9766, restBelow: 0.9918 },
      // The mark for a body height over the bar. The original shows 0.7665 of it; ours is lower
      // because our runners are quicker into the zone than its (13.1 m/s flat out, not 12.6): at
      // 0.59 each level's rivals vault what they did before (tools/simulate.mjs).
      markScale: 0.59,
    },
    // Layout as in the original (further than real): the standards stand well past the box, so
    // you push off the pole and fly forward to the bar, leaving the pole behind; the mat starts
    // just past the box.
    mat: { from: 0.7227, to: 6.5, height: 0.957 }, // m past the box (the physics lands on it)
    uprightX: 1.9531, // m past the box: the bar (the physics measures your height over it)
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
      highschool: { cadence: [1.9, 2.52], pressErr: 0.26, releaseErr: 0.28, missChance: 0.1 },
      collegiate: { cadence: [2.7, 3.4], pressErr: 0.18, releaseErr: 0.2, missChance: 0.07 },
      pro: { cadence: [3.7, 4.5], pressErr: 0.08, releaseErr: 0.1, missChance: 0.03 },
    },
  },

  /**
   * THE ECONOMY's numbers (src/economy/balance.js): kept apart from the game's
   * feel, because the meet server owns them. Read them here as before
   * (CONFIG.economy.xp...): it's the same object.
   */
  economy: BALANCE,

  // A rival's wrong-side tap costs what yours does: sprint100.targets' missSpeedLoss and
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
      cadence: [2.3, 3.1], // strides/s range across the field (median time about 10.8s)
      reaction: [0.2, 0.35], // s from GO to first stride
      jitter: 0.3, // +/- fraction of randomness on each stride interval (reaction variance)
      fatigue: 0.05, // cadence lost by the finish (fades in over the last 40%)
      missChance: 0.03, // chance a stride is a wrong-side tap instead
      dipError: [-1.2, 2.5], // m; AI leans at the ideal spot plus this (negative = late)
    },
    pro: {
      cadence: [3.0, 3.68], // median time about 9.75s
      reaction: [0.16, 0.24],
      jitter: 0.22,
      fatigue: 0.03,
      missChance: 0.015,
      dipError: [-0.6, 1.2],
    },
  },
};
