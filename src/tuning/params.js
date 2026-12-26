/**
 * Every setting the in-game tuning panel exposes, in plain language.
 * `events`: the events a group is for (the panel opened from an event shows
 * its own groups, then the `shared` ones: running and troubleshooting).
 * `path` points into CONFIG (dot-separated; array items by index).
 * `scale` converts the stored value for display (e.g. seconds -> ms).
 */
export const GROUPS = [
  {
    title: 'Running',
    events: ['sprint100', 'longjump', 'polevault', 'javelin'], shared: true,
    blurb: 'Your speed comes straight from the gaps between your last few correct taps, as in the original. Shorter gaps, more speed.',
    params: [
      { path: 'runner.baseSpeed', label: 'Slowest speed', unit: 'm/s', min: 4, max: 10, step: 0.1, kmh: true, help: 'What you run however slowly you tap. The original: 7.8 m/s.' },
      { path: 'runner.gain', label: 'Tapping reward', unit: 'm/s per s', min: 0.2, max: 2, step: 0.05, help: 'Speed for every second your gaps are shorter than the longest possible. The original: 0.89.' },
      { path: 'runner.gaps', label: 'Taps remembered', unit: '', min: 3, max: 20, step: 1, help: 'How many gaps count. More = slower to build speed, and a mistake lasts longer. The original: 10.' },
      { path: 'runner.maxGap', label: 'Longest gap counted', unit: 'ms', scale: 1000, min: 0.3, max: 1.5, step: 0.0125, help: 'A pause counts as this at most. The original: 688 ms.' },
    ],
  },
  {
    title: 'Mistakes',
    events: ['sprint100', 'longjump', 'polevault', 'javelin'], shared: true,
    blurb: 'Tapping the wrong side, and mashing.',
    params: [
      { path: 'sprint100.targets.missGap', label: 'Wrong side cost', unit: 's', min: 0, max: 4, step: 0.0625, help: 'Added to your gaps by a wrong tap. You slow at once, win most of it back in 4 taps and the rest by the 10th. The original: 1.56 s, about 1.5 m/s.' },
      { path: 'sprint100.targets.missLockout', label: 'Penalty pause', unit: 'ms', scale: 1000, min: 0, max: 0.8, step: 0.01, help: 'How long a wrong tap blocks your next tap. 0 = no pause, like the original.' },
      { path: 'runner.mashGap', label: 'Mashing: too fast', unit: 'ms', scale: 1000, min: 0, max: 0.3, step: 0.005, help: 'Taps closer together than this count as mashing. 0 = no mashing rule. The original: about 140 ms.' },
      { path: 'runner.mashLimit', label: 'Mashing: how many', unit: 'taps', min: 1, max: 12, step: 1, help: 'This many too-fast taps (slower ones take them off again) and you drop to your slowest speed until you pause. The original: 6.' },
    ],
  },
  {
    title: 'Targets',
    events: ['sprint100', 'hurdles110', 'longjump', 'polevault', 'javelin'], shared: true,
    blurb: 'Where the green target appears.',
    params: [
      { path: 'sprint100.targets.maxSameSide', label: 'Max same side in a row', unit: '', min: 1, max: 4, step: 1, help: 'After this many on one side, the next is guaranteed to switch.' },
      { path: 'sprint100.targets.switchChance', label: 'Chance of switching', unit: '%', scale: 100, min: 0, max: 1, step: 0.05, help: 'When the side isn’t forced, how often it switches.' },
    ],
  },
  {
    title: 'Finish lean',
    events: ['sprint100', 'hurdles110'],
    blurb: 'Near the line, taps stop counting and your speed holds until you lean.',
    params: [
      { path: 'dip.promptDistance', label: 'Lean zone length', unit: 'm', min: 5, max: 30, step: 1, help: 'How far before the line the orange pads appear.' },
      { path: 'dip.boost', label: 'Lean boost', unit: 'm/s', min: 0, max: 5, step: 0.1, help: 'Speed your chest gains when you lean, and loses once the boost runs out. The original: 1.9.' },
      { path: 'dip.boostDistance', label: 'Boost length', unit: 'm', min: 1, max: 15, step: 0.25, help: 'How far the boost lasts: the best spot to lean is this far from the line. The original: 6.25 m.' },
    ],
  },
  {
    title: 'Rivals (High School)',
    events: ['sprint100', 'hurdles110'],
    blurb: 'The easiest field: the High School campaign.',
    params: [
      { path: 'sprint100.ai.highschool.cadence.0', label: 'Slowest rival pace', unit: 'taps/s', min: 1.5, max: 7, step: 0.1, help: 'Each rival gets a pace between slowest and fastest.' },
      { path: 'sprint100.ai.highschool.cadence.1', label: 'Fastest rival pace', unit: 'taps/s', min: 1.5, max: 7, step: 0.1, help: 'Raise to make the field harder to beat.' },
    ],
  },
  {
    title: 'Rivals (Collegiate)',
    events: ['sprint100', 'hurdles110'],
    blurb: 'Rivals hit targets at their own pace, through the same physics as you.',
    params: [
      { path: 'sprint100.ai.collegiate.cadence.0', label: 'Slowest rival pace', unit: 'taps/s', min: 1.5, max: 7, step: 0.1, help: 'Each rival gets a pace between slowest and fastest.' },
      { path: 'sprint100.ai.collegiate.cadence.1', label: 'Fastest rival pace', unit: 'taps/s', min: 1.5, max: 7, step: 0.1, help: 'Raise to make the field harder to beat.' },
    ],
  },
  {
    title: 'Rivals (Pro)',
    events: ['sprint100', 'hurdles110'],
    blurb: 'The field you race when Pro is picked on the menu.',
    params: [
      { path: 'sprint100.ai.pro.cadence.0', label: 'Slowest rival pace', unit: 'taps/s', min: 1.5, max: 7, step: 0.1, help: 'Each rival gets a pace between slowest and fastest.' },
      { path: 'sprint100.ai.pro.cadence.1', label: 'Fastest rival pace', unit: 'taps/s', min: 1.5, max: 7, step: 0.1, help: 'Raise to make the Pro field harder to beat.' },
    ],
  },
  {
    title: '110m Hurdles',
    events: ['hurdles110'],
    blurb: 'A new shuffled 1-2-3 set appears at GO and at every hurdle. How fast you clear it sets your pace; any mistake trips you at the next hurdle.',
    params: [
      { path: 'hurdles110.runner.gain', label: 'Speed from quick taps', unit: 'm/s per s', min: 0.3, max: 1.5, step: 0.01, help: 'How much each second your last ten gaps are under full is worth.' },
      { path: 'hurdles110.runner.runInGain', label: 'Same, after the last hurdle', unit: 'm/s per s', min: 0.3, max: 1.5, step: 0.01, help: 'What your gaps are worth on the run to the line.' },
      { path: 'hurdles110.clear.takeoff', label: 'Takeoff before the hurdle', unit: 'm', min: 0.5, max: 3, step: 0.05, help: 'Where a set is judged. There’s nothing to tap from here until you’re over the hurdle.' },
      { path: 'hurdles110.clear.missGap', label: 'Cost of each mistake', unit: 's', min: 0, max: 2, step: 0.05, help: 'Time each mistake puts back into your oldest gaps at the hurdle: 0.52 s is about 0.36 m/s.' },
    ],
  },
  {
    title: 'Long Jump: flight',
    events: ['longjump'],
    blurb: 'Off the board. It starts as the original’s; every setting here changes how far you jump.',
    params: [
      { path: 'longJump.jump.forward.keep', label: 'Forward speed kept', unit: '%', scale: 100, min: 0, max: 1, step: 0.05, help: 'Share of your speed over 7.8 m/s you keep off the board.' },
      { path: 'longJump.jump.lift.base', label: 'Takeoff lift', unit: 'm/s', min: 0.5, max: 4, step: 0.05, help: 'Upward speed off the board, before what your run-up adds. Higher = a taller, longer jump.' },
      { path: 'longJump.jump.lift.perMps', label: 'Lift from speed', unit: 'm/s per m/s', min: 0, max: 0.5, step: 0.01, help: 'How much each m/s of run-up adds to your lift.' },
      { path: 'longJump.jump.gravity', label: 'Gravity', unit: 'm/s²', min: 5, max: 15, step: 0.25, help: 'Lower = longer in the air, and further.' },
    ],
  },
  {
    title: 'Long Jump: stretch',
    events: ['longjump'],
    blurb: 'Pressing both at the top: the second jump, and the collapse when you don’t.',
    params: [
      { path: 'longJump.jump.stretch.kick', label: 'Stretch kick', unit: 'm/s', min: 0, max: 6, step: 0.1, help: 'Upward speed the stretch gives you. Bigger = more of a second jump, and further.' },
      { path: 'longJump.jump.collapse', label: 'Speed lost past the top', unit: 'm/s²', min: 0, max: 20, step: 0.25, help: 'How fast you lose forward speed from the top until you stretch. Higher = a late stretch costs more, and none at all lands shorter.' },
      { path: 'longJump.landing.splash', label: 'Sand splash', unit: 'grains', min: 0, max: 300, step: 10, help: 'Sand thrown up on landing. Look only.' },
      { path: 'longJump.zoneDistance', label: 'Takeoff zone', unit: 'm', min: 4, max: 20, step: 1, help: 'Meters before the board where the pads turn orange and you can take off. The original: 16 m.' },
      { path: 'longJump.glide', label: 'Glide before the zone', unit: 'm', min: 0, max: 10, step: 1, help: 'Meters before the takeoff zone where the targets go: taps do nothing and your speed holds. 0 = no glide.' },
      { path: 'longJump.settle', label: 'Ignore stride thumbs', unit: 'ms', scale: 1000, min: 0, max: 0.6, step: 0.05, help: 'This far into the takeoff zone, thumbs overlapping from your last strides don’t count. Still holding both after it does. 0 = counts at once.' },
    ],
  },
  {
    title: 'Pole Vault: height',
    events: ['polevault'],
    blurb: 'The vault is physics, as in the original: your speed into the plant zone above a floor is banked as energy, the bent pole throws you up, and letting go turns the energy into an upward kick. Your height is where your body crosses the bar.',
    params: [
      { path: 'poleVault.physics.markScale', label: 'Height scale', unit: '%', scale: 100, min: 0.4, max: 1, step: 0.005, help: 'Your mark for where your body crosses the bar. Sets every height at once. The original: 76.65%.' },
      { path: 'poleVault.physics.energy.floor', label: 'Energy floor', unit: 'm/s', min: 5, max: 10, step: 0.05, help: 'Only your speed above this counts as energy for the release kick. The original: 7.81 m/s.' },
      { path: 'poleVault.physics.release.kick', label: 'Release kick', unit: '×', min: 0, max: 3, step: 0.05, help: 'Upward m/s at the release for every m/s of energy (above the kick floor). The original: 1.25.' },
      { path: 'poleVault.physics.release.kickFloor', label: 'Kick floor', unit: 'm/s', min: 0, max: 4, step: 0.05, help: 'Energy under this and the release adds nothing. The original: 1.32 m/s.' },
      { path: 'poleVault.physics.pole.spring', label: 'Pole stiffness', unit: '/s²', min: 4, max: 40, step: 0.5, help: 'How hard the bent pole pushes back, per m of bend. Stiffer throws you sooner and higher. The original: 16.' },
      { path: 'poleVault.physics.gravity', label: 'Gravity', unit: 'm/s²', min: 6, max: 14, step: 0.05, help: 'Pulls you down on the pole and in the air. The original: 10.94.' },
    ],
  },
  {
    title: 'Pole Vault: timing',
    events: ['polevault'],
    blurb: 'Press and hold both as the spark reaches the tip of the pole (the plant). Let go as it climbs back to your hands (the release). The spark shows the best moment for your vault, worked out by the physics.',
    params: [
      { path: 'poleVault.zoneDistance', label: 'Plant zone', unit: 'm', min: 5, max: 20, step: 0.1, help: 'Meters before the plant where the pads turn orange and the spark starts down the pole. Shorter = the spark runs down faster.' },
      { path: 'poleVault.glide', label: 'Glide before the zone', unit: 'm', min: 0, max: 10, step: 1, help: 'Meters before the plant zone where the targets go: taps do nothing and your speed holds. 0 = no glide.' },
      { path: 'poleVault.settle', label: 'Ignore stride thumbs', unit: 'ms', scale: 1000, min: 0, max: 0.6, step: 0.05, help: 'This far into the plant zone, thumbs overlapping from your last strides don’t count. Still holding both after it does. 0 = counts at once.' },
      { path: 'poleVault.physics.press.perfect', label: 'Plant: free early', unit: 'm', min: 0, max: 2, step: 0.01, help: 'How far short of the box the pole tip can still be when you press, at no cost. The original: 0.37 m (about 0.03 s).' },
      { path: 'poleVault.physics.press.earlyCost', label: 'Plant: early cost', unit: 'm/s per m', min: 0, max: 6, step: 0.1, help: 'Energy lost for every m further out the tip is when you press. The original: 2.' },
      { path: 'poleVault.lateMiss', label: 'Run-through', unit: 'ms', scale: 1000, min: 0.15, max: 0.8, step: 0.01, help: 'No press within this long after the plant and you run through: no height.' },
      { path: 'poleVault.pole.sparkDelay', label: 'Spark start', unit: '% of zone', scale: 100, min: 0, max: 0.4, step: 0.01, help: 'How far into the plant zone the spark waits at your hands before running down the pole. It still reaches the tip at the plant.' },
    ],
  },
  {
    title: 'Pole Vault: look',
    events: ['polevault'],
    blurb: 'How the pole and the vault look. None of these change your height. Pole changes apply from your next attempt.',
    params: [
      { path: 'poleVault.physics.pole.length', label: 'Pole length', unit: 'm', min: 3, max: 6, step: 0.05, help: 'Tip to your top hand. Longer = you plant further out and ride higher. The original: 5.04 m.' },
      { path: 'poleVault.pole.carryAngle', label: 'Carry angle', unit: '°', scale: 57.2958, min: 0.3, max: 1.4, step: 0.0174533, help: 'How high the tip points while you run.' },
      { path: 'poleVault.pole.dropShare', label: 'Pole drop', unit: '% of zone', scale: 100, min: 0.1, max: 1, step: 0.05, help: 'How much of the plant zone the tip takes to come down to level. Lower = down early, then the spark crawls along the low pole.' },
      { path: 'poleVault.camera.zoom', label: 'Camera zoom', unit: '×', min: 1, max: 1.6, step: 0.05, help: 'How close in the camera is. Higher = bigger athletes and the runway lower on the screen.' },
      { path: 'poleVault.pole.grip', label: 'Hand spread', unit: 'm', min: 0.2, max: 0.8, step: 0.05, help: 'From your top hand on the end down to your bottom hand.' },
      { path: 'poleVault.uprightX', label: 'Standards distance', unit: 'm', min: 0.2, max: 4, step: 0.1, help: 'How far past the box the standards (and the bar) stand: your height is measured where your body crosses it. The original: 1.95 m.' },
      { path: 'poleVault.camera.lead', label: 'Camera ahead, running', unit: 'm', min: 0, max: 6, step: 0.1, help: 'How far ahead of you the camera looks on the run-up. More = you sit further left.' },
      { path: 'poleVault.camera.zoneLead', label: 'Camera ahead, plant zone', unit: 'm', min: 0, max: 4, step: 0.1, help: 'Extra look-ahead built up through the plant zone, so the box and mat come into view.' },
      { path: 'poleVault.camera.flyLead', label: 'Camera ahead, in the air', unit: 'm', min: 0, max: 4, step: 0.1, help: 'How far ahead of you the camera looks once you’re off the pole.' },
      { path: 'poleVault.camera.drop', label: 'Runway low', unit: '% of screen', scale: 100, min: 0, max: 0.3, step: 0.01, help: 'How much lower the runway sits on the screen (without zooming in). The original’s feet are 83% of the way down.' },
      { path: 'poleVault.camera.plantKick', label: 'Plant jolt', unit: 'm', min: 0, max: 1.5, step: 0.05, help: 'How far the camera jolts back as the pole plants. 0 = none.' },
      { path: 'poleVault.standUp', label: 'Getting up', unit: 's', min: 0.4, max: 2, step: 0.1, help: 'From landing on your back to on your feet on the mat.' },
      { path: 'poleVault.markHold', label: 'Result delay', unit: 's', min: 0.3, max: 3, step: 0.1, help: 'From landing to the result card.' },
    ],
  },
  {
    title: 'Javelin',
    events: ['javelin'],
    blurb: 'Hold both to draw the javelin back (a spark runs up it), let go to throw.',
    params: [
      { path: 'javelin.zoneDistance', label: 'Throw zone', unit: 'm', min: 8, max: 30, step: 1, help: 'Meters before the foul line where the pads turn orange and you can start holding.' },
      { path: 'javelin.glide', label: 'Glide before the zone', unit: 'm', min: 0, max: 10, step: 1, help: 'Meters before the throw zone where the targets go: taps do nothing and your speed holds. 0 = no glide.' },
      { path: 'javelin.settle', label: 'Ignore stride thumbs', unit: 'ms', scale: 1000, min: 0, max: 0.6, step: 0.05, help: 'This far into the throw zone, thumbs overlapping from your last strides don’t count. Still holding both after it does. 0 = counts at once.' },
      { path: 'javelin.regrip', label: 'Re-grip window', unit: 'ms', scale: 1000, min: 0, max: 0.6, step: 0.05, help: 'A thumb that comes up this soon after the hold starts and goes back down doesn’t throw (your last stride’s thumb gripping again). 0 = any lift throws.' },
      { path: 'javelin.aim.rate', label: 'Spark speed', unit: '°/s', min: 15, max: 90, step: 1, help: 'How fast the spark runs up the javelin (45° is the tip). Lower = more time to pick your moment.' },
      { path: 'javelin.throw.runOn', label: 'Run on', unit: 's', min: 0, max: 0.8, step: 0.05, help: 'How long you run on after letting go before the javelin leaves your hand. Past the line by then is a foul.' },
      { path: 'javelin.throw.speed', label: 'Throwing speed', unit: '× running', min: 2, max: 4, step: 0.05, help: 'How fast the javelin leaves your hand, in running speeds. Higher = every throw is further.' },
      { path: 'javelin.throw.angle', label: 'Throwing angle', unit: '°', min: 25, max: 60, step: 1, help: 'The way the javelin is thrown, whatever way its nose points.' },
      { path: 'javelin.flight.spin', label: 'Turning kept', unit: '% a tick', scale: 100, min: 0.85, max: 1, step: 0.005, help: 'How much of its turning the javelin keeps in the air. Lower = steadier.' },
      { path: 'javelin.view.speed', label: 'Flight speed', unit: '×', min: 0.5, max: 3, step: 0.1, help: 'How fast the flight shot plays. Look only.' },
    ],
  },
  {
    title: 'Troubleshooting',
    events: ['sprint100', 'hurdles110', 'longjump', 'polevault', 'javelin'], shared: true,
    blurb: 'Tools for finding out why a tap did or didn’t count.',
    params: [
      { path: 'debug.tapMarkers', label: 'Tap markers (1 = on)', unit: '', min: 0, max: 1, step: 1, help: 'Marks every tap the game receives: green = stride, red = wrong side, grey = ignored (with the reason). A press that leaves no marker never reached the game.' },
    ],
  },
];

export const PARAMS = GROUPS.flatMap((g) => g.params);
