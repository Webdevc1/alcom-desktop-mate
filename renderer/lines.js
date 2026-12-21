// Everything Alcom says without Claude. {n} = number, {q} = quest list.

export const LINES = {
  greetMorning: ['The sun is up. The Megalodon is not. You have no such excuse.', 'Morning, surface-dweller. The deep does not sleep in, and neither do you.'],
  greetDay: ['I have returned from the trench. Show me what you have done.', 'Ah. You. Let us make today worth recording.'],
  greetEvening: ['Evening already. What did the day get out of you?', 'The light is fading. A fine hour for one more dive.'],
  greetNight: ['It is late. Even the anglerfish dim their lights eventually.', 'Night shift again? Fine. I am awake. I am always awake.'],

  poke: [
    'Yes?', 'I felt that.', 'Do not tap the glass.', 'I am an ancient warden, not a button.',
    'Careful. Livyatan bites less than I do.', 'Hm?', 'You poke me, but who pokes your DSA sheet?',
    'Is this how you greet things older than continents?', 'Again? Bold.',
  ],
  pokeAngry: ['ENOUGH. Go solve a problem.', 'Poke me once more and I summon the Judge.', 'I have crushed submarines for less.'],
  pokeDiving: ['Eyes on your work. I am the one watching here.', 'No. You are diving. Focus.', 'Back to it. I will tell you when to surface.'],

  pickedUp: ['Put me down, surface-dweller.', 'I am not luggage.', 'Hrm. The air up here is thin.', 'Gently. I am older than your mountains.'],
  dropped: ['...dignified.', 'I meant to land like that.', 'The seafloor was softer.', 'Hm. Solid ground.'],
  thrown: ['Did you just THROW a warden?', 'I will remember that for three thousand years.', 'Wheee— I mean. Unacceptable.'],

  musing: [
    'Somewhere below, a Megalodon is yawning.', 'Your taskbar is a poor seabed.', 'I miss the pressure of the trench.',
    'Livyatan would have finished this project by now.', 'The surface is so... bright.',
    'I am patrolling. This is a patrol.', 'One day I will tell the world about the breakout of the Ichthyosaur.',
    'Hydrate. Even I respect water.',
  ],

  diveStart: ['Dive begins. {n} minutes. The surface does not exist until I say so.', 'Sealing the hatch. {n} minutes of depth. Go.', 'Descending. Phone down. {n} minutes.'],
  diveDone: ['You surfaced. Dive {n} today. Acceptable. More than acceptable.', 'Dive complete. That is {n} today. The deep remembers this.', 'Well done, diver. {n} dive(s) today. Breathe, then go again.'],
  diveQuit: ['You surfaced early. The pressure was not even high yet.', 'Abandoned. I am writing this in the records.', 'Coward\'s ascent. Next time, finish it.'],
  diveHalf: ['Halfway down. Do not look up.', 'Half the dive done. Keep going.'],
  diveNear: ['Five minutes to the surface. Finish strong.'],

  nag: [
    'No dive in {n} minutes. What exactly are you doing?', 'It has been {n} minutes. The Judge is asking about you.',
    '{n} minutes of drifting. Start a dive.', 'Placements do not care about your mood. {n} minutes since your last dive.',
  ],
  nagQuests: ['Still open: {q}.', 'Unfinished quests: {q}. They will not complete themselves.'],
  lateNight: ['It is past midnight. Sleep is also training. Go.', 'Late again. Tomorrow\'s you will pay for this.'],

  chatOpen: ['Speak.', 'I am listening.', 'Ask, surface-dweller.'],
  wake: ['Hm? I was not asleep. I was listening to whales.', 'I was resting my eye. One of them.'],
  snooze: ['Twenty. Not twenty-one.', 'Twenty minutes. I am counting.'],
  questDone: ['{q}: done. {n} to go.'],
  allDone: ['Every quest done. The seals hold tonight, Warden.'],
  gameDive: ['I see your dive in the Abyssal System. {left} to go. Eyes down.'],
  gameSurfaced: ['You surfaced in the game. The Judge will look at your proof.'],
  greet: ['I have returned from the trench. Show me what you have done.'],
  climbStart: ['Up we go.', 'This wall is nothing next to the trench.'],
  perch: ['A fine view of your clutter.', 'Higher ground. Much better.'],
  floorGone: ['WHERE DID MY FLOOR GO?', 'You closed it. With me on it.'],
  ride: ['Steady! I am not cargo.', 'Where are we going?'],
  sitDown: ['I will rest here a moment.', 'A good ledge for watching you work.'],
  jumpDown: ['Down I go.', 'Mind the drop.'],
  spin: ['I am not a top.', 'Wheee. No. I mean: stop.'],
  wallClimb: ['The edge of your world. Let us see what is up there.', 'Up the wall. Do not watch.'],
  hang: ['I can see your whole desktop from here. It is a mess.', 'Hanging on. Like your deadlines.'],
  drop: ['Letting go.', 'Below me, surface-dweller!'],
  exercise: ['Push-ups. The deep does not respect weak arms.', 'One. Two. You should be doing these too.'],
  dizzy: ['The trench is... spinning. Why are there two of you?', 'Stop. I am going to be sick on your taskbar.'],
  noKey: 'I need a Claude API key to speak freely. Open the gear and give me one.',
};

export function pick(list, vars = {}) {
  const s = Array.isArray(list) ? list[Math.floor(Math.random() * list.length)] : list;
  return s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
}
