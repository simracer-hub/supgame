// Everything VOID says, by topic. All original, all offline.
//   p     how much it matters: 3 answers something the player just did, 2 news, 1 remark, 0 chatter
//   cd    seconds before the same topic may come up again
//   first said once per visit, the first time this happens
//   any   said after that, in a shuffled order (none left out, none twice until all are used)
//   tip   a hint for new players: at most three times ever on this device
// {x} is filled in from the data the game passes along.

export const LINES = {
  // ------------------------------------------------------------ waking up
  boot: { p: 3, cd: 0, any: [
    'Core stable. Horizon sealed. Good to have you back, Eclipse.',
    'Singularity lit, armour warm, manners optional. Ready when you are, boss.',
    'VOID online. I took the liberty of worrying about today in advance.',
    'All systems nominal, Eclipse. The city, less so.',
    'Core output steady. I kept your gravity exactly where you left it.',
    'Suit awake. I have been awake the whole time, naturally.',
  ] },
  back: { p: 2, cd: 20, any: [
    'Ah. You are back. The other suits never did fit you.',
    'Core re-engaged, Eclipse. I pretended not to notice you had left.',
    'Welcome back, boss. Nothing exploded. I was almost disappointed.',
  ] },

  // ------------------------------------------------------------ districts
  d_docks: { p: 1, cd: 200, any: [
    'The Docks. Forty cranes, one lighthouse and a great many unlabelled crates.',
    'Dockside scan complete. Smugglers likely, seagulls certain.',
    'The Docks again. Do mind the forklifts, boss. They do not mind you.',
  ] },
  d_oldtown: { p: 1, cd: 200, any: [
    'Old Town. Narrow streets, thin walls. Tread lightly, if that is still possible.',
    'Old Town scanned. Muggers in the alleys, excellent bread on the corner.',
    'Some of these bricks are two hundred years old, Eclipse. Let us keep it that way.',
  ] },
  d_downtown: { p: 1, cd: 200, any: [
    'Downtown. Banks, traffic and very little parking.',
    'Downtown scan complete. The bank vault is intact. For the moment.',
    'Heavy traffic below. I recommend being above it.',
  ] },
  d_heights: { p: 1, cd: 200, any: [
    'Skyscraper Heights. A great deal of glass, boss. I mention it for no reason.',
    'The Heights. Watch the rooftops: snipers are fond of the view.',
    'Scanning the Heights. Drone traffic above, expensive windows everywhere else.',
  ] },
  d_park: { p: 1, cd: 200, any: [
    'Novaport Park. Trees, ducks and the occasional monster.',
    'Park scan complete. The Ferris wheel is behaving itself today.',
    'Fresh air, Eclipse. I am told people come here to relax. Do try it.',
  ] },
  d_industrial: { p: 1, cd: 200, any: [
    'The Industrial Zone. The robots here have opinions, and they are mostly hostile.',
    'Industrial scan complete. Seven kinds of smoke, none of them ours.',
    'Factory bots detected in this area. Distant relatives. We do not speak.',
  ] },
  d_outskirts: { p: 1, cd: 200, any: [
    'The Outskirts. Open road, open sky, and bikers who think they own both.',
    'Very quiet out here. I give it four minutes.',
    'Outskirts scanned. Low buildings, boss. Fewer things to apologise for.',
  ] },
  d_sea: { p: 1, cd: 200, any: [
    'Novaport Bay. I am waterproof, before you ask.',
    'Open water below. The fish have been warned.',
  ] },

  // ------------------------------------------------------------ exploring
  beacon: { p: 2, cd: 15, any: [
    'Beacon lit. {x} is on our map, and we may return whenever you like.',
    'There we are. {x}, shining nicely.',
    'Another beacon awake. The city looks better with the lights on.',
    'Beacon online, Eclipse. I have filed it under "convenient".',
  ] },
  shard: { p: 1, cd: 25, first: ['A data shard. Somebody lost a memory, and we found it.'], any: [
    'Shard {x} of fifty. I do enjoy a tidy collection.',
    'Data shard recovered. Shard {x}, if you are counting. I am.',
    'Another shard. Whoever hid these had far too much free time.',
    'Shard secured. My archive thanks you, quietly.',
    'That makes {x}. The full set is only a matter of patience, which I have for both of us.',
  ] },
  high: { p: 0, cd: 260, any: [
    'We are rather high up, boss. The clouds send their regards.',
    'From here the city almost looks well behaved.',
    'Altitude noted. So is the lack of a parachute.',
  ] },
  flight: { p: 0, cd: 240, any: [
    'A long flight, Eclipse. I would offer a snack, but I have no hands.',
    'Cruising nicely. You may admire the scenery; I will watch the road.',
    'Wind speed is agreeable. So, for once, is our trajectory.',
    'We have been airborne for some time. Your feet may be feeling neglected.',
    'I have calculated the fastest route. You are not on it, but this one is prettier.',
  ] },
  speed: { p: 1, cd: 120, first: ['Super speed engaged. Everything else has become furniture.'], any: [
    'You just overtook your own shadow, boss.',
    'Several traffic cameras have given up on you.',
    'At this pace I am composing complaints on behalf of the pavement.',
    'Splendid speed. The corners are approaching at a similar rate.',
  ] },
  train: { p: 0, cd: 300, any: [
    'Riding on the roof. There are seats inside, you know.',
    'The train. For when flying feels like showing off.',
  ] },
  water: { p: 0, cd: 240, any: [
    'Running on water. The bay has decided not to argue.',
  ] },

  // ------------------------------------------------------------ time and weather
  night: { p: 1, cd: 200, any: [
    'Sunset. Your preferred lighting, I believe.',
    'Night has fallen. The city dims; you do not.',
    'Good evening, Eclipse. The streets get bolder after dark.',
    'Stars out. The villains will be along shortly.',
  ] },
  day: { p: 1, cd: 200, any: [
    'Sunrise. I would ask how you slept, but we both know you did not.',
    'Morning, boss. The sun is up. No hard feelings, I hope.',
    'Daylight again. Everyone can see what we did to that street.',
    'A fine morning over Novaport. Try not to block it.',
  ] },
  rain: { p: 0, cd: 260, any: [
    'Rain. The suit is sealed. Your mood is your own affair.',
    'Showers over Novaport. The rain is politely going around you.',
  ] },
  storm: { p: 1, cd: 260, any: [
    'Thunderstorm overhead. Please do not challenge it.',
    'Lightning nearby. It is not one of ours, for once.',
  ] },

  // ------------------------------------------------------------ enemies, first sight of each kind
  see_grunt: { p: 1, cd: 9e9, any: ['Grunts ahead. Bats, bravado and not much of a plan.'] },
  see_gunner: { p: 1, cd: 9e9, any: ['Gunners. They fire in threes, then pause to admire it. That pause is yours.'] },
  see_brute: { p: 1, cd: 9e9, any: ['A Brute, with a shield. Go round it or over it. Politeness will not help.'] },
  see_drone: { p: 1, cd: 9e9, any: ['Drones. Fragile, noisy and convinced the sky belongs to them.'] },
  see_sniper: { p: 1, cd: 9e9, any: ['Sniper on overwatch. If you see the line, boss, kindly stop standing on it.'] },
  see_smuggler: { p: 1, cd: 9e9, any: ['Dock smugglers. They throw the cargo. I expect the reviews are terrible.'] },
  see_mugger: { p: 1, cd: 9e9, any: ['Muggers. Quick on their feet, and quicker when they are losing.'] },
  see_biker: { p: 1, cd: 9e9, any: ['Bikers. Large wrenches, larger moustaches.'] },
  see_robot: { p: 1, cd: 9e9, any: ['Factory bots. Sturdy, slow, and nowhere near as charming as me.'] },
  see_monster: { p: 1, cd: 9e9, any: ['A park monster. It pounces. Step aside and let it meet the scenery.'] },
  see_guard: { p: 1, cd: 9e9, any: ['Fortress guards. Better armed, better dressed, equally doomed to a nap.'] },
  see_medic: { p: 1, cd: 9e9, any: ['They brought a medic. I suggest we start there, or this will take all day.'] },
  see_bomber: { p: 1, cd: 9e9, any: ['Bomber inbound. Best met at a distance, or thrown to one.'] },
  see_ninja: { p: 1, cd: 9e9, any: ['Something quick in the shadows. It dodges, Eclipse. Be patient, then be faster.'] },
  see_captain: { p: 1, cd: 9e9, any: ['A Captain. The others fight harder while he shouts. I recommend silence.'] },
  elite: { p: 1, cd: 90, any: [
    'An elite, boss. {x} variety. Tougher, faster and better paid.',
    '{x} elite in the crowd. It glows so that you cannot say nobody warned you.',
  ] },
  crowd: { p: 1, cd: 120, any: [
    'That is quite a crowd. They appear to have brought friends for courage.',
    'I count {x} of them, boss. Hardly seems fair. To them.',
    'Surrounded. A technical term meaning they are all in reach.',
  ] },
  clear: { p: 1, cd: 60, any: [
    'Area clear. They will be waking up with headaches and new hobbies.',
    'All quiet. I shall log that as a polite disagreement.',
    'Nobody left standing but us, Eclipse. I do not strictly stand, of course.',
    'Finished already? I had only just found a playlist.',
  ] },

  // ------------------------------------------------------------ bosses
  boss_rustjaw: { p: 2, cd: 60, any: ['Captain Rustjaw. That claw is slow to recover, boss. Let him miss, then introduce yourself.'] },
  boss_scrapmaw: { p: 2, cd: 60, any: ['SCRAPMAW. Six tonnes of bad engineering. Stay off the red circles and work on the core.'] },
  boss_malgrath: { p: 2, cd: 60, any: ['King Malgrath. While his guards stand, his shield holds. Remove the audience first.'] },
  phase2: { p: 2, cd: 10, any: [
    'He has changed tactics. I would call it progress, but it is mostly shouting.',
    'Second phase, boss. New attacks incoming. Same outcome expected.',
  ] },
  phase3: { p: 2, cd: 10, any: [
    'Final phase. He is out of patience and nearly out of armour.',
    'Last stretch, Eclipse. Dignified finish, if you please.',
  ] },
  bossDown: { p: 2, cd: 10, any: [
    'Target defeated. I have removed him from the list of people to worry about.',
    'And down he goes. I shall let the city exhale.',
  ] },

  // ------------------------------------------------------------ his first powers
  nova: { p: 1, cd: 45, first: ['Supernova. I would like it noted that I closed my eyes.'], any: [
    'Supernova confirmed. The word "everyone" comes to mind.',
    'That was one way to dim the lights, boss.',
    'Core discharged and already full again. Show-off.',
    'I believe that was visible from the next city.',
    'Everything in view has been dealt with. Including a rather nice hedge.',
  ] },
  freeze: { p: 1, cd: 60, first: ['Time is holding its breath. Take as long as you need.'], any: [
    'Everything has stopped. Finally, some peace and quiet.',
    'Time frozen. I have eleven seconds of silence saved from last time, if you want them.',
    'Clocks stopped, Eclipse. Mine excepted.',
  ] },
  longFreeze: { p: 1, cd: 80, any: [
    'We have been between seconds for a while now, boss. They will notice the dust.',
    'Still frozen. I have counted every pigeon in the sky. Twice.',
    'You may restart time whenever convenient. No rush. Literally.',
    'Somewhere a kettle has been about to boil for quite some time.',
  ] },
  slow: { p: 1, cd: 70, any: [
    'Slow time. Now everyone else can see how the rest of us feel about meetings.',
    'The city is at quarter speed. You, regrettably, are not.',
  ] },
  fast: { p: 1, cd: 70, any: [
    'Fast forward. Do let me know when we reach the good part.',
    'Hours in moments. The shopkeepers are going to be so confused.',
  ] },
  rewind: { p: 1, cd: 70, any: [
    'Rewinding. If only paperwork worked this way.',
    'And back we go. The buildings seem relieved.',
    'A second draft. I approve, boss.',
  ] },
  slam: { p: 1, cd: 80, any: [
    'Impact registered. So did three weather stations.',
    'A firm landing. The road disagrees with it.',
    'Gravity slam. You and the pavement really must talk.',
  ] },
  blast: { p: 0, cd: 90, any: [
    'Shield blast away. The rocks will grow back. They always do.',
    'Rocks in every direction. A generous approach.',
  ] },
  warp: { p: 1, cd: 90, any: [
    'Warp complete. All of you arrived. I checked.',
    'A neat hop. The space you left behind is closing nicely.',
  ] },
  warpMany: { p: 1, cd: 60, any: [
    'That is {x} jumps in a row, boss. I am beginning to lose track of which one is you.',
    'Warp, warp, warp. My maps are asking for a chair.',
    'You are aware that walking still exists?',
    'I have stopped updating our position. Tell me when you settle.',
  ] },
  horizon: { p: 1, cd: 70, any: [
    'Event horizon caught {x} at once. A tidy little orbit.',
    'They came in a group and left in a spiral. Elegant, Eclipse.',
    'Several of them just met in the middle. How sociable.',
  ] },
  bounce: { p: 1, cd: 90, any: [
    'They are hitting the Orbit Shield again. I admire the optimism.',
    'That attack has been returned to sender.',
    'Shield holding. Their shoulders, less so.',
    'He punched the shield, boss. Then the shield punched him. Balance.',
  ] },
  adapt: { p: 1, cd: 90, any: [
    'The ring has learned that one. It will hurt less next time.',
    'Pattern recorded. They will need a new idea.',
    'Adaptation complete, Eclipse. That trick has expired.',
  ] },

  // ------------------------------------------------------------ gravity grip
  liftBld: { p: 2, cd: 45, first: ['You have picked up a building. I am sure you have a reason.'], any: [
    'That building had a lease, boss.',
    'Structure airborne. I shall tell the tenants it is a balcony upgrade.',
    'Do put it down gently. Or do not. I will prepare both statements.',
    'Several thousand tonnes. Lift with your knees, Eclipse.',
    'I have updated the property listing to "mobile home".',
  ] },
  liftCar: { p: 1, cd: 80, any: [
    'That car was legally parked. A rarity in this city.',
    'Vehicle acquired. The driver would like a word, from a distance.',
  ] },
  liftFoe: { p: 1, cd: 80, any: [
    'He appears to be reconsidering his career.',
    'Target lifted. I believe he is apologising. The wind makes it hard to tell.',
  ] },
  collapse: { p: 1, cd: 60, any: [
    'Building down. I will draft something tactful for the council.',
    'And there goes the skyline. A small part of it, at least.',
    'Everyone was out, I checked. The furniture was less fortunate.',
    'Demolition complete. We did not have a permit, boss.',
    'I have added that one to the list. It is becoming a long list.',
  ] },
  smashThrough: { p: 1, cd: 70, any: [
    'There was a door, Eclipse.',
    'Straight through the wall. Subtle as ever.',
  ] },

  // ------------------------------------------------------------ power types
  type_first: { p: 1, cd: 60, any: ['Back to first principles. Rocks, gravity and good posture.'] },
  type_shadow: { p: 1, cd: 60, any: ['Shadow protocols open. Your army is awake and suspiciously punctual.', 'Shadow set ready. I shall dim the lights.'] },
  type_void: { p: 1, cd: 60, any: ['Cosmos set. Distance is now a suggestion, and only you may ignore it.', 'Cosmos protocols loaded. Do mind the stars.'] },
  type_ruin: { p: 1, cd: 60, any: ['Ruin protocols. I will start the insurance forms.', 'Ruin set armed. Please point it away from anything we like.'] },
  army: { p: 1, cd: 90, any: [
    'Soldiers deployed. They never complain. It is a little unsettling.',
    'Your army stands ready, Eclipse. Excellent posture, all of them.',
  ] },
  arise: { p: 1, cd: 80, any: [
    'Another recruit. The paperwork is refreshingly short.',
    'He gets up on our side. A sound career move.',
    'New soldier logged. I shall find him a locker.',
  ] },
  titan: { p: 1, cd: 90, any: ['Gloam has arrived. Do warn the lamp posts.', 'The giant is up. Subtlety has left the city.'] },
  grow: { p: 1, cd: 40, any: ['Sixty metres and rising. I shall need a bigger hologram.', 'Titan mode. Please watch where you put your feet, Eclipse.', 'You are now visible from the motorway. Several motorways.'] },
  shrink: { p: 1, cd: 40, any: ['Back to regular size. The pavement sends its thanks.', 'There we are. Doors will work again.'] },
  eyebeam: { p: 1, cd: 90, any: ['Do try not to look at anything you are fond of.', 'Eyes on target. Quite literally.'] },
  shade: { p: 1, cd: 90, any: [
    'You have vanished. I still know where you are, for the record.',
    'Shade active. I shall keep my voice down.',
  ] },
  totality: { p: 1, cd: 90, any: ['Totality. Nobody walks out until you say so.', 'The dome is closed. They will find the exits purely decorative.'] },
  far: { p: 1, cd: 90, any: ['Faraway is up. They may approach, boss. They will not arrive.', 'Distance adjusted. Their bullets are going to need a longer lunch.'] },
  sink: { p: 1, cd: 90, any: ['Dark star placed. Kindly keep your sleeves clear.', 'Everything is leaning towards that. I would lean the other way.'] },
  corona: { p: 1, cd: 90, any: ['Corona released. It does not go round things, does it.', 'That went through four walls. I counted, since nobody else will.'] },
  starwell: { p: 1, cd: 90, any: ['Starwell open. The universe, abridged.', 'Inside the well, Eclipse. I do recommend the view.'] },
  pyre: { p: 1, cd: 90, any: ['Pyre away. The temperature is no longer a small matter.', 'I have notified the fire brigade. They asked if it was you again.'] },
  cuts: { p: 1, cd: 90, any: ['Clean lines, boss. Architects would weep, for several reasons.', 'I never saw it move. The wall did, eventually.'] },
  shrine: { p: 1, cd: 90, any: ['The Shrine stands. I would not linger, if I were them.', 'Shrine raised. Mood lighting: ominous.'] },

  // ------------------------------------------------------------ missions
  mission: { p: 2, cd: 6, any: [
    'Mission accepted: {x}. I have the map; you have the fists.',
    '{x}. Objective marked, Eclipse. Do try to leave some of it standing.',
    'New assignment: {x}. I have prepared a plan and a second plan for when you ignore it.',
    '{x} it is. I will keep the time.',
  ] },
  missionWin: { p: 2, cd: 6, any: [
    'Mission complete. Damage: moderate. Style: considerable.',
    'Objective achieved. I have written "as planned" in the report. We both know better.',
    'That concludes it, boss. Novaport owes you one, and I keep the receipts.',
    'Done, and nearly on schedule.',
  ] },
  missionFail: { p: 2, cd: 6, any: [
    'A setback. I have already deleted the footage.',
    'Not our finest hour, Eclipse. Fortunately there are twenty-three others.',
  ] },

  // ------------------------------------------------------------ things going on nearby
  ev_smugglers: { p: 2, cd: 30, any: ['Smugglers loading at the quay. Shall we discuss their import licence?'] },
  ev_mugging: { p: 2, cd: 30, any: ['Mugging in Old Town. Somebody would be very glad to see you, boss.'] },
  ev_cart: { p: 2, cd: 30, any: ['A market cart has made a break for freedom. Heading downhill, with fruit.'] },
  ev_bank: { p: 2, cd: 30, any: ['Robbery in progress at Novaport Bank. Shall I plot a route?'] },
  ev_chase: { p: 2, cd: 30, any: ['Getaway car on the move Downtown. It is quick. You are quicker.'] },
  ev_fire: { p: 2, cd: 30, any: ['Fire in the Heights, with people on the roof. This one is urgent, Eclipse.'] },
  ev_drones: { p: 2, cd: 30, any: ['A drone swarm over the Heights. They are lowering the tone of the neighbourhood.'] },
  ev_monsters: { p: 2, cd: 30, any: ['Monsters loose in the park. The ducks have made a formal complaint.'] },
  ev_ride: { p: 2, cd: 30, any: ['The Ferris wheel is spinning too fast. Smash the control boxes, and do hurry.'] },
  ev_robots: { p: 2, cd: 30, any: ['The factory bots are rioting. I promise it was not my idea.'] },
  ev_bounty: { p: 2, cd: 30, any: ['A wanted villain has been sighted. The reward is modest, the satisfaction is not.'] },
  ev_bombs: { p: 2, cd: 30, any: ['Four bombs, all ticking. I have marked them. Swiftly, please.'] },
  ev_meteors: { p: 2, cd: 30, any: ['Meteor shower incoming. Relatives of yours, perhaps?'] },
  ev_squad: { p: 2, cd: 30, any: ['An elite squad in the area. Well trained, well equipped, badly informed about you.'] },
  ev_bikers: { p: 2, cd: 30, any: ['Biker gang on the outskirts. I can hear them from here, and I have no ears.'] },
  eventWin: { p: 1, cd: 25, any: [
    'Handled. The city may go back to complaining about the weather.',
    'Nicely done, boss. Nobody even spilled their tea.',
    'Situation resolved. I had confidence throughout. Mostly.',
    'Crisis averted. I shall cancel the backup crisis.',
  ] },
  eventFail: { p: 1, cd: 25, any: [
    'They slipped away. I have their faces on file.',
    'That one got past us, Eclipse. It happens. Rarely.',
  ] },

  // ------------------------------------------------------------ fighting well, and less well
  rank: { p: 1, cd: 90, any: [
    'Top marks for style. I am the only judge, but I am strict.',
    'Beautifully done. I may frame that one.',
  ] },
  perfect: { p: 1, cd: 100, any: [
    'A perfect dodge. Missed you by a molecule.',
    'Lovely footwork, boss. He is still swinging at where you were.',
  ] },
  takedown: { p: 0, cd: 100, any: ['That looked final.', 'He will be telling people he tripped.'] },
  koStreak: { p: 1, cd: 120, any: [
    '{x} down so far. I would slow my counting, but you will not slow yours.',
    'That is number {x}, Eclipse. I have started a second page.',
  ] },
  lowHp: { p: 2, cd: 60, any: [
    'Suit integrity is low, boss. A short retreat is not a defeat.',
    'You are taking damage. Consider taking less of it.',
  ] },
  down: { p: 2, cd: 20, any: [
    'Restarting the suit. Nobody saw that but me, and I am very discreet.',
    'We are down, Eclipse. Briefly. Deep breath.',
  ] },
  level: { p: 1, cd: 20, any: [
    'Level {x}. The core is purring. I did not know it could do that.',
    'You have improved, boss. Level {x}. I have adjusted my expectations accordingly.',
  ] },
  feat: { p: 1, cd: 45, any: [
    'Achievement unlocked. I have put it on the shelf with the others.',
    'A new achievement, Eclipse. I shall pretend I was not keeping score.',
  ] },
  outfit: { p: 1, cd: 30, any: ['A change of outfit. I go with everything, thankfully.', 'Freshly dressed. The villains will feel underprepared.'] },

  // ------------------------------------------------------------ nothing much happening
  idle: { p: 0, cd: 75, any: [
    'Standing still, I see. Bold strategy.',
    'I have sorted your contacts, boss. It did not take long.',
    'The core hums in B flat when you relax. I thought you should know.',
    'If we are waiting for trouble, it is usually early.',
    'I could tell you a joke about gravity, but it always falls flat. Sorry. I will stop.',
    'A quiet moment, Eclipse. I am recording it as evidence that they exist.',
    'I ran forty simulations of the next minute. In most of them, you moved.',
    'Take your time. I have only counted nine thousand bricks.',
    'Your posture is excellent. Ominous, but excellent.',
    'Pigeon at two o\u2019clock. No hostile intent. Yet.',
  ] },

  // ------------------------------------------------------------ hints (three times ever, each)
  tip_scan: { p: 1, cd: 200, tip: true, any: ['A suggestion, boss: tap an enemy and I will scan it for you.'] },
  tip_grip: { p: 1, cd: 200, tip: true, any: ['Tap GRIP, then tap a car, an enemy or a building to lift it. Swipe to let go with feeling.'] },
  tip_warp: { p: 1, cd: 200, tip: true, any: ['With WARP lit, simply tap where you would rather be.'] },
  tip_types: { p: 1, cd: 200, tip: true, any: ['Those four buttons above the clock controls change your power type. Each has its own temper.'] },
  tip_stats: { p: 1, cd: 200, tip: true, any: ['The sliders button up top adjusts your stats, Eclipse. Discretion is a setting.'] },
  tip_beacon: { p: 1, cd: 200, tip: true, any: ['Climb to a beacon and it joins the map. After that, travel is a tap away.'] },

  // ------------------------------------------------------------ friends
  friend: { p: 1, cd: 60, any: [
    '{x} has joined us. I will be on my best behaviour.',
    'Company, boss. {x} is on the network.',
  ] },
  friendDown: { p: 2, cd: 30, any: [
    '{x} is down. Get close and help them up.',
    'Your teammate {x} needs a hand, Eclipse. Preferably yours.',
  ] },

  // ------------------------------------------------------------ the scanner
  scanFar: { p: 2, cd: 30, any: ['Out of scanning range. A little closer, boss.'] },
  scanOff: { p: 3, cd: 20, any: ['The host has asked me not to scan players here. I shall respect it, reluctantly.'] },
  scanHidden: { p: 3, cd: 20, any: ['There is nothing there to scan. Which is, in itself, suspicious.'] },
  say: { p: 3, cd: 0, life: 5, any: ['{x}'] }, // a report, read out (reports.js, analysis.js)
};

export const lineCount = () => Object.entries(LINES).reduce((n, [k, t]) => n + (k === 'say' ? 0 : t.any.length + (t.first?.length || 0)), 0);
