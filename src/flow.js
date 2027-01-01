// Top-level scene transitions in one place:
// home (Athlete | Play | Squad tabs) -> event intro -> event (countdown/play inside) -> result -> retry | menu
// tournament: intro -> event -> standings -> next intro ... -> champion
// survival: intro -> event -> survival results -> next intro ... until you lose one -> game over
// live: waiting room -> event (or a tournament's events) with the others in it (a squad's practice too)
// live survival: waiting room -> intro -> event -> who's out -> next intro ... until one is left (or you're out: the standings)
// meet: sign-up -> lobby -> intro -> event -> meet standings -> next intro ... -> relay -> final standings
import { HomeScene } from './scenes/homeScene.js';
import { IntroScene } from './scenes/introScene.js';
import { ResultScene } from './scenes/resultScene.js';
import { LeaderboardScene } from './scenes/leaderboardScene.js';
import { ProfileScene } from './scenes/profileScene.js';
import { AthleteMakerScene } from './scenes/athleteMaker.js';
import { TutorialScene } from './scenes/tutorialScene.js';
import { DemoScene } from './demo/demoScene.js';
import { LobbyScene } from './scenes/lobbyScene.js';
import { StandingsScene } from './tournament/standingsScene.js';
import { MeetScene } from './meet/meetScene.js';
import { MeetStandingsScene } from './meet/meetStandingsScene.js';
import { SurvivalScene } from './survival/survivalScene.js';
import { LiveSurvivalScene } from './survival/liveSurvivalScene.js';
import { survival } from './survival/survival.js';
import { liveSurvival, eventAt } from './survival/liveSurvival.js';
import { SURVIVAL_KIND } from './online/liveRules.js';
import { meet } from './meet/meet.js';
import { tournament } from './tournament/tournament.js';
import { openTuning, openTuningPicker } from './tuning/panel.js';
import { roundMark, eventById, EVENTS } from './events/registry.js';
import { ORDER, TOURNAMENT_KIND } from './tournament/tournament.js';
import { startLive, endLive, currentLive } from './online/live.js';
import { resetScars } from './brawl/wounds.js';
import { getCampaign, setCampaign, markBeaten, canTune, kidsMode, getKidsOn } from './core/storage.js';
import { reportRace } from './online/xp.js';
import { xpForRace } from './economy/levels.js';
import { PodiumScene } from './scenes/podiumScene.js';

/**
 * Reports a finished race for XP: who you raced (people, the computer, or
 * nobody: Training), your place among them (ghosts aside) and how many there
 * were. Returns the XP it should be worth (0: none, a guest, or you didn't finish).
 */
function reportFinish(ev, results, stats) {
  if (kidsMode()) return 0; // just for fun
  const field = results.filter((r) => !r.ghost);
  const me = field.find((r) => r.isPlayer);
  if (!me || me.status !== 'ok') return 0;
  const mode = stats?.live ? 'live' : getCampaign() || survival.active || ev.special || tournament.active ? 'computer' : 'training';
  const race = { mode, place: field.indexOf(me) + 1, field: Math.min(12, field.length) };
  // A public live room is settled and paid by the server, XP and all (server/src/roomCore.js): just say what it's worth.
  if (serverPays(stats)) return xpForRace(race);
  return reportRace(race);
}

/** True if this live race is in a public room, which the server settles and pays (not a squad's Practice, a meet or live survival). */
export function serverPays(stats) {
  return !!stats?.live && !meet.active && !liveSurvival.active && !!currentLive() && !currentLive().squad;
}

export const flow = {
  // The home screen, on its Play tab (or `tab`: homeScene.js TABS).
  menu: (game, tab = 'play') => {
    game.tuneEvent = false; // back from a tuning session: no more ⚙
    resetScars(); // the late hits' wounds heal
    endLive(); // and leaves a live room
    meet.end(); // or a squad meet
    tournament.end(); // leaving to the menu ends a tournament in progress
    survival.end(); // or a survival run
    liveSurvival.end(); // or a live one
    game.setScene(new HomeScene(tab));
  },
  // Tournament: the five events in a row, points for each (scoring.js), a champion at the end.
  tournament: (game) => {
    resetScars();
    endLive();
    survival.end();
    liveSurvival.end();
    tournament.start();
    game.setScene(new IntroScene(tournament.event));
  },
  // Survival: you against one rival, the five events a round in a random order, until you lose one (survival/survival.js).
  survival: (game) => {
    resetScars();
    endLive();
    meet.end();
    tournament.end();
    liveSurvival.end();
    setCampaign(null); // nothing to tick off, and the rival's level is survival's own
    survival.start();
    game.setScene(new IntroScene(eventById(survival.eventId)));
  },
  intro: (game, ev) => game.setScene(new IntroScene(ev)),
  play: (game, ev) => {
    const scene = ev.create();
    if (meet.active) scene.live = meet.session; // a squad meet's next event
    else if (tournament.live) scene.live = tournament.live; // a live tournament's next event
    else if (liveSurvival.live) scene.live = liveSurvival.live; // live survival's next event
    if (scene.live) scene.kids = false; // against people: the real thing
    else endLive(); // playing on your own after a live event
    game.setScene(scene);
  },
  results: (game, ev, results, stats) => {
    // Marks count as they're shown: to the hundredth (registry.js roundMark).
    results = results.map((r) => (r.mark == null ? r : { ...r, mark: roundMark(ev, r.mark) }));
    if (stats?.run) stats = { ...stats, run: { ...stats.run, mark: roundMark(ev, stats.run.mark) } };
    // A live event played to the end: going on from here isn't leaving early (a tournament's is at the end).
    if (stats?.live && !tournament.active && !liveSurvival.active && currentLive()) currentLive().done = true;
    // A squad's practice: Race again goes back to its waiting room, Menu to the Squad tab.
    if (stats?.live && currentLive()?.squad) stats = { ...stats, squad: currentLive().squad };
    // A campaign event won (first place, ghosts aside) is ticked off.
    const winner = results.find((r) => !r.ghost);
    if (getCampaign() && !stats?.live && winner?.isPlayer && winner.status === 'ok') markBeaten(getCampaign(), ev.id);
    // A race you finished goes toward your XP (online/xp.js; the server works out what it's worth).
    const xp = reportFinish(ev, results, stats);
    // The event carries on under the results with its late hits (brawl/aftermath.js).
    const backdrop = game.scene?.lateRender ? game.scene : null;
    if (backdrop) backdrop.handedOver = true; // it stays open until the results scene leaves it
    const scene =
      meet.active
        ? new MeetStandingsScene(ev, results, stats, backdrop)
        : tournament.active
          ? new StandingsScene(ev, results.filter((r) => !r.ghost), stats, backdrop) // a ghost is never scored
          : liveSurvival.active
            ? new LiveSurvivalScene(ev, results, stats, backdrop)
            : survival.active
              ? new SurvivalScene(ev, results.filter((r) => !r.ghost), stats, backdrop)
              : new ResultScene(ev, results, stats, backdrop);
    scene.xpGained = xp; // what this race should add to your XP (the results screen shows it)
    game.setScene(scene);
  },
  // The podium after a live event (scenes/podiumScene.js); `actions` = the results screen's buttons.
  podium: (game, ev, results, actions) => game.setScene(new PodiumScene(ev, results, actions)),
  leaderboard: (game, board) => {
    setCampaign(null); // a Race from the board is training
    endLive();
    tournament.end(); // a Race from the board is a normal race
    survival.end();
    liveSurvival.end();
    game.setScene(new LeaderboardScene(board));
  },
  // How to play (the Play tab's ❓): a tab per event, `id` open (or the last one looked at).
  tutorial: (game, id = null) => game.setScene(new TutorialScene(id)),
  // A demo of event `ev` (demo/demoScene.js): it plays itself. Back goes to `back(game)` (How to play by default),
  // Try it to `tryIt(game)` (by default its card in Training; a special event at its RIVALS level).
  demo: (game, ev, { back = (g) => flow.tutorial(g, ev.id), tryIt = (g) => (setCampaign(null), flow.intro(g, ev)) } = {}) =>
    game.setScene(new DemoScene(ev, { back, tryIt })),
  // The Athlete Maker: make (or change) the athlete of your own; Save or Cancel go back to the Athlete tab.
  maker: (game) => game.setScene(new AthleteMakerScene()),
  // Your profile; Back returns to the home screen's `tab`.
  profile: (game, tab = 'play') => game.setScene(new ProfileScene(null, tab)),
  // Your contract (economy/contracts.js): its pay and clause, your offers.
  contract: (game) => flow.menu(game, 'contract'),
  // The shop (economy/shop.js): today's gear, and buying it.
  shop: (game) => flow.menu(game, 'shop'),
  // Live: the waiting room for an event or the tournament (`kind`), then play with everyone in it (online/live.js).
  // `squad` ({ key, name }): that squad's practice room, which only its members see (Squad tab).
  live: (game, kind, squad = null) => {
    if (getKidsOn()) return flow.menu(game); // kids mode is vs Computer only
    setCampaign(null);
    endLive();
    tournament.end();
    survival.end();
    liveSurvival.end();
    game.setScene(new LobbyScene(kind, squad));
  },
  // The waiting room has closed: `info` = { kind, room, uid, name, players, startAt, setLen, squad }.
  liveStart: (game, info) => {
    resetScars();
    const tour = info.kind === TOURNAMENT_KIND;
    const surv = info.kind === SURVIVAL_KIND;
    const first = tour ? ORDER[0] : surv ? eventAt(info.room, 0) : info.kind;
    const session = startLive(info, first);
    if (tour) tournament.start(session);
    if (surv) {
      liveSurvival.start(session);
      return game.setScene(new IntroScene(eventById(first))); // its title card counts down to the first event
    }
    const scene = eventById(first).create(session);
    scene.live = session;
    game.setScene(scene);
  },
  // A squad meet (docs/meets.md): `squad` ({ key, name }) signs you up for its meet.
  meet: (game, squad) => {
    if (getKidsOn()) return flow.menu(game); // kids mode is vs Computer only
    setCampaign(null);
    endLive();
    tournament.end();
    survival.end();
    liveSurvival.end();
    meet.end();
    game.setScene(new MeetScene(squad));
  },
  // The meet's event `i` (meet/rules.js MEET_ORDER): its title card, which counts down to it.
  // Not in it (you dropped out of it): waiting for the next.
  meetEvent: (game, i) => {
    resetScars();
    meet.index = i;
    if (meet.session) meet.session.step = i;
    if (!meet.inEvent(i)) return game.setScene(new MeetScene(null, { waiting: true }));
    game.setScene(new IntroScene(eventById(meet.eventId(i))));
  },
  // Tuning panel overlay; the canvas scene underneath stays as it was.
  // The owner's only: the five events; pick one to play it with the tuning ⚙ (tuning/gear.js).
  tuning: (game) => {
    if (!canTune()) return;
    const done = () => game.input.clear();
    const five = ['sprint100', 'hurdles110', 'longjump', 'polevault', 'javelin'].map((id) => EVENTS.find((e) => e.id === id));
    openTuningPicker(five, {
      onPick: (ev) => {
        done();
        game.tuneEvent = true;
        flow.play(game, ev);
      },
      onAll: () => openTuning(done),
      onClose: done,
    });
  },
};
