// Character-select card text for every hero: looks, backstory, abilities and stats
// (out of 10). Kept apart from the hero files so the cards can load without models
// (multiplayer lobby, intros).

export const CARDS = {
  glizzy: {
    looks: 'A 6-foot living hot dog: glossy grilled sausage, a golden bun wrapped round him like a puffy jacket, mustard zigzag, ketchup on the shoulders, wild eyes, a jagged grin, relish hair, white gloves, red-and-white sneakers and a gold hot-dog belt buckle that glows.',
    backstory: 'Once an ordinary hot dog on a food truck at the Docks, he was zapped by a leaking barrel of glowing villain chemicals during a smuggling deal gone wrong. He woke up 6 feet tall, starving, and with a laser in his belt buckle. Now he protects Novaport\u2019s food stalls and snacks on every villain plan he can find.',
    abilities: [
      ['jump', 'Springy jumps', 'Hold JUMP as you land to bounce higher every time.'],
      ['move', 'Grease slide', 'Hold MOVE to skate along a slick of grease.'],
      ['attack', 'Buckle laser', 'Rapid orange bolts from his hot-dog buckle.'],
      ['punch', 'Punch', 'Jab, cross, uppercut for anyone who gets too close.'],
      ['special', 'Condiment spray', 'Hold for a mustard and ketchup blast that slows enemies.'],
      ['ultimate', 'Mega buckle laser', 'A giant beam that sweeps the whole street.'],
    ],
    stats: { health: 6, speed: 6, power: 6, traversal: 7 },
  },
  vexmor: {
    looks: 'A towering 7-foot armoured warlord: glossy black faceplate with violet eye slits, a crown of jagged spikes, obsidian plates threaded with glowing violet veins, rune gauntlets, a violet chest core, shoulder missile pods and a long tattered royal-purple cloak.',
    backstory: 'An ancient warlord king from a shattered dimension, Vexmor ruled an empire of shadow until the villain army tore a portal into his world and stole his throne. He followed them through the rift into Novaport City. He does not fight for the city \u2014 he fights to take back what is his. But every villain he crushes makes Novaport a little safer.',
    abilities: [
      ['fly', 'Free flight', 'Slow and heavy on foot, but he rules the sky.'],
      ['move', 'Cloak', 'Fade to a shimmer for 6 seconds; enemies lose track of him.'],
      ['attack', 'Strike', 'Crushing punches. Every third hit is a heavy one, or a hand laser from range.'],
      ['cycle', 'Seven specials', 'CYCLE between eye laser, chest beam, missiles, lightning, pulse, trap orbs and rock throw.'],
      ['shield', 'Shield', 'Hold to raise a violet energy dome.'],
      ['ultimate', 'Mini black hole', 'Pulls everything in, then collapses with a bang.'],
    ],
    stats: { health: 9, speed: 3, power: 9, traversal: 6 },
  },
  ghallung: {
    looks: 'A big, round, fluffy cartoon lion with a huge mane, chunky paws and a proud expression.',
    backstory: 'The laziest lion at Novaport Park\u2019s petting zoo, he ate an entire crate of experimental energy snacks that fell off a villain lorry. Now he\u2019s the fastest thing on four legs \u2014 and his breath is toxic enough to melt robots. He still naps for 14 hours a day, but when trouble starts, he\u2019s there in a flash.',
    abilities: [
      ['move', 'Roll', 'Hold MOVE to curl into a ball and zoom along the streets.'],
      ['attack', 'Paw punches', 'Swipe, punch\u2026 and a belly bump that knocks enemies flying.'],
      ['special', 'Poison breath', 'Hold to breathe a lingering toxic cloud.'],
      ['ultimate', 'Poison tornado', 'Spin into a toxic whirlwind and tear down the road.'],
      ['jump', 'Fast runner', 'Surprisingly quick for his size.'],
    ],
    stats: { health: 8, speed: 8, power: 6, traversal: 5 },
  },
  kid: {
    looks: 'A teen hero in a red hoodie with a gold lightning bolt, black joggers, white high-top trainers and a gold visor mask, with a confident grin.',
    backstory: 'A teenager from Old Town who was sneaking onto a rooftop to film a video when a lightning storm hit the city\u2019s power grid. The bolt went straight through him and gave him flight, super strength and laser eyes. No one knows who\u2019s under the gold visor, and he wants it to stay that way.',
    abilities: [
      ['fly', 'Free flight', 'Hold JUMP to take off; hover, dive and soar.'],
      ['move', 'Flight boost', 'Hold to fly faster; on the ground it launches him into the air.'],
      ['attack', 'Punch combo', 'Jab, cross, flying kick.'],
      ['special', 'Laser eyes', 'Hold to fire twin red lasers wherever he looks.'],
      ['ultimate', 'Sky slam', 'Rockets up, slams down with a shockwave, then sweeps the area with lasers.'],
    ],
    stats: { health: 6, speed: 6, power: 6, traversal: 8 },
  },
  helion: {
    looks: 'A solar hero with a body like molten bronze armour cracked with glowing gold, wings of streaming plasma, a face hidden behind calm white light and small sparks orbiting him.',
    backstory: 'An astronaut on Novaport\u2019s first space mission, he flew too close to a solar storm and his ship melted around him. He fell back to Earth as a living star, glowing with the sun\u2019s power. He\u2019s the strongest hero in the city \u2014 but if he pushes himself too hard, he overheats.',
    abilities: [
      ['fly', 'Fast flight', 'Flies faster than almost anyone, leaving a trail of light.'],
      ['move', 'Light-speed dash', 'A blink-fast dash, even in mid-air.'],
      ['attack', 'Solar punches', 'Every hit bursts with sunfire.'],
      ['special', 'Solar beam', 'Hold for a blinding beam from both hands.'],
      ['ultimate', 'Radial flare', 'A star-burst of light in every direction.'],
      ['heat', 'Overheat', 'Powers build HEAT. Fill the bar and he\u2019s stunned for a moment.'],
    ],
    stats: { health: 5, speed: 9, power: 9, traversal: 9 },
  },
  owais: {
    looks: 'About 5 feet tall with light-brown skin, black wavy hair, black-framed glasses and a confident grin, in a green-and-black tracksuit supersuit with a cloud emblem.',
    backstory: 'Owais was an ordinary student until he was knocked into a vat of mutated garlic sauce at the Industrial Zone\u2019s food factory during a villain attack. His breath became a deadly superweapon. Villains run, civilians run, plants die \u2014 but the city is safer than ever.',
    abilities: [
      ['jump', 'Agile runner', 'Quick feet, double jump and wall-running.'],
      ['move', 'Breath jump', 'Blasts his breath at the ground to rocket upwards.'],
      ['attack', 'Punches & kicks', 'Fast, but he has to get close.'],
      ['special', 'Stinky breath', 'Hold to breathe a cone of stink (with flies).'],
      ['ultimate', 'Mega Breath', 'A huge, unstoppable blast of breath.'],
    ],
    stats: { health: 5, speed: 7, power: 7, traversal: 6 },
  },
  eclipse: {
    looks: 'Matte black armour with thin glowing gold lines, a spinning gold ring in his chest, a black helmet with horn fins and a gold visor, gold gauntlets and boots, a deep-purple cape floating as if in zero gravity, and rocks forever circling him.',
    backstory: 'A teenager caught in a collapsing black hole experiment who now has a tiny singularity inside them, letting them bend gravity, space and time. Nobody knows how strong Eclipse really is. The files are classified.',
    abilities: [
      ['fly', 'Classified', 'Classified.'],
      ['warp', 'Classified', 'Classified.'],
      ['slam', 'Classified', 'Classified.'],
      ['grip', 'Classified', 'Classified.'],
      ['blast', 'Classified', 'Classified.'],
      ['freeze', 'Classified', 'Classified.'],
      ['nova', 'Classified', 'Classified.'],
    ],
    stats: { health: 10, speed: 10, power: 10, traversal: 10 },
    redacted: true,
  },
  timepuh: {
    looks: 'A young hero with a big grin and messy black hair, in a teal-and-gold time suit with a clock-face emblem whose hands spin, a gold wristwatch gauntlet and little clock gears floating around him.',
    backstory: 'Timepuh found a strange golden stopwatch at a stall in the Old Town market. When he clicked it, time froze around him. The stopwatch fused to his wrist and now lets him rewind, slow down and bend time \u2014 and give anyone a full 10/10 baddie glow-up in a single second.',
    abilities: [
      ['jump', 'Agile runner', 'Double jump and wall-running.'],
      ['move', 'Rewind', 'Snap back to where you were 3 seconds ago, with the health you had then.'],
      ['attack', 'Clockwork punches', 'Each hit leaves a golden clock-face afterimage.'],
      ['special', 'Slow-mo bubble', 'A dome where enemies and their shots crawl.'],
      ['ultimate', '10/10 BADDIE', 'A glam wave that gives every enemy a makeover and stuns them.'],
    ],
    stats: { health: 4, speed: 6, power: 6, traversal: 6 },
  },
  curry: {
    looks: 'A hero in a black-and-orange tracksuit supersuit, backwards cap, white trainers and a big gold chain with a glowing \u201c67\u201d pendant. Glowing 6s and 7s orbit his hands.',
    backstory: 'He ate the hottest curry in Novaport, the legendary \u201cCode 67\u201d from a secret Downtown takeaway, and it was so powerful it rewired his brain. Now the numbers 6 and 7 appear around him wherever he goes, and he can throw them like weapons. Nobody knows why it\u2019s 67. Not even him.',
    abilities: [
      ['jump', 'Fast runner', 'One of the quickest heroes on foot.'],
      ['move', 'Number surf', 'Hold MOVE to ride a giant glowing 7.'],
      ['attack', 'Boomerang 6/7s', 'Throws glowing digits that fly back to him.'],
      ['punch', 'Punch', 'Quick jabs and an uppercut when enemies get close.'],
      ['special', '67 COMBO', 'A 6 and a 7 that explode into a shower of numbers.'],
      ['ultimate', '67 STORM', 'Digits rain from the sky all around him.'],
      ['heat', 'Long range', 'Deadly from afar, weak up close.'],
    ],
    stats: { health: 5, speed: 8, power: 7, traversal: 6 },
  },
};
