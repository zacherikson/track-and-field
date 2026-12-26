import { Game } from './core/game.js';
import { HomeScene } from './scenes/homeScene.js';
import { ProfileScene } from './scenes/profileScene.js';
import { OnboardingScene } from './scenes/onboarding.js';
import { loadOverrides } from './tuning/store.js';
import { canTune, isOnboarded } from './core/storage.js';
import { finishGoogleSignIn } from './online/firebase.js';
import { CHARACTERS } from './athletes/roster.js';
import { preloadSprites } from './athletes/sprites.js';
import { takeInviteLink } from './online/squads.js';
import { openInvite } from './scenes/inviteScreen.js';
import { loadFonts } from './core/ui.js';
import { newerRelease, updateTo, updateOnReturn } from './core/update.js';
import * as audio from './core/audio.js';
import { flow } from './flow.js';
import { EVENTS, SPECIAL_EVENTS } from './events/registry.js';
import './online/balance.js'; // the economy's numbers as the server last sent them, before anything shows one

// Apply any settings saved from the in-game tuning panel before the first race.
// Only the owner tunes; everyone else plays the shipped numbers (settings a
// tester saved before the panel was hidden are ignored).
if (canTune()) loadOverrides();
preloadSprites(CHARACTERS);

// Is there a newer release than the one this phone has saved? (Asked while the rest loads.)
const newer = newerRelease();

// Opened from a squad invite: the invite screen, over the Squad tab.
const invite = takeInviteLink();

// Back from Google's sign-in page: finish signing in on the Profile screen.
const signingIn = finishGoogleSignIn();

// The menus' fonts, before the first frame, so the canvas never draws (and measures) the fallback.
await loadFonts();

// Then start in it, not this one (core/update.js), unless a sign-in or an invite is under way. A slow answer doesn't hold you up.
const release = signingIn || invite ? null : await Promise.race([newer, new Promise((done) => setTimeout(done, 1500))]);
if (release) {
  await updateTo(release);
  await new Promise(() => {}); // reloading
}

const game = new Game(document.getElementById('game'));
audio.init(); // the music and the crowd, from the first touch (core/audio.js)
if (!isOnboarded()) {
  // A new player (or the first time since it came in): set up first, sign-in, username and athlete.
  // Back from Google's sign-in mid-setup lands here too; an invite waits until you're done.
  game.start(new OnboardingScene(signingIn, invite));
} else {
  game.start(signingIn ? new ProfileScene(signingIn) : new HomeScene(invite ? 'squad' : 'play'));
  if (invite && !signingIn) openInvite(game, invite);
  // ?demo=<event id> (sprint100, javelin, timetrial…): straight into that event's demo, e.g. to record it.
  const demo = new URLSearchParams(location.search).get('demo');
  const demoEv = !invite && !signingIn && [...EVENTS, ...SPECIAL_EVENTS].find((e) => e.id === demo);
  if (demoEv) flow.demo(game, demoEv);
}

updateOnReturn(() => game.scene instanceof HomeScene);

// Handy from the desktop devtools console.
window.game = game;
