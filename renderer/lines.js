// Everything Alcom says when Llama isn't around. {n} = number, {q} = task list.
// He talks like a normal guy.

export const LINES = {
  greetMorning: ['Morning, man. What are we getting done today?', 'Hey, good morning. Coffee first, then work?'],
  greetDay: ['Hey, I\'m back. What are you up to?', 'Yo. Let\'s make today count.'],
  greetEvening: ['Evening already. How did today go?', 'Hey. Got one more good session in you?'],
  greetNight: ['Dude, it\'s late. What are we still doing up?', 'Night shift again? Alright, I\'m here.'],

  poke: [
    'Yeah?', 'Hey, I felt that.', 'What\'s up?', 'I\'m not a button, man.', 'Hm?', 'Need something?',
    'Poking me won\'t solve your DSA sheet.', 'Again? Okay.', 'Yo.',
  ],
  pokeAngry: ['Okay, enough. Go solve a problem.', 'Dude. Stop poking me and go work.', 'Seriously, quit it.'],
  pokeDiving: ['Eyes on your work, man.', 'Nope, you\'re in a session. Focus.', 'Back to it. I\'ll tell you when it\'s done.'],

  pickedUp: ['Whoa, put me down!', 'Hey, I\'m not luggage.', 'Okay, this is kind of fun actually.', 'Careful, careful.'],
  dropped: ['Smooth landing. Totally meant that.', 'Ow. Okay, I\'m good.', 'Solid ground. Nice.', 'Thanks for the ride.'],
  thrown: ['Did you just THROW me?', 'Dude! Not cool.', 'Wheee— I mean, hey, rude.'],

  musing: [
    'Have you had water today? Like, actually?', 'This taskbar is kinda comfy.', 'Just chilling over here.',
    'Random thought: tabs or spaces? Tabs. Fight me.', 'Stretch your back, man.', 'I wonder what Melvi is up to.',
    'Ship it, then fix it. That\'s the move.', 'You\'ve got this, by the way.',
  ],

  diveStart: ['Alright, {n} minutes. Phone down, let\'s go.', '{n}-minute session, starting now. Lock in.', 'Timer\'s on. {n} minutes. Go.'],
  diveDone: ['Done! That\'s session {n} today. Nice.', 'Boom, finished. {n} today. Take a breather.', 'Nice work, man. {n} session(s) today.'],
  diveQuit: ['You bailed early? Come on, you had this.', 'Stopped already? Next one, go the full way.', 'Eh. We\'ll get the next one.'],
  diveHalf: ['Halfway there. Keep going.', 'Half done. Don\'t look at your phone.'],
  diveNear: ['Five minutes left. Finish strong.'],

  nag: [
    'No session in {n} minutes. What are we doing, man?', 'It\'s been {n} minutes. Wanna start a session?',
    '{n} minutes of drifting. Let\'s get one going.', 'Placements won\'t wait, dude. {n} minutes since your last session.',
  ],
  nagQuests: ['Still open: {q}.', 'Left for today: {q}.'],
  lateNight: ['It\'s past midnight. Sleep counts as training too. Go.', 'Late again? Tomorrow-you is gonna hate this.'],

  chatOpen: ['What\'s up?', 'Yeah, I\'m listening.', 'Hey, what do you need?'],
  wake: ['Huh? I wasn\'t asleep. I was resting my eyes.', 'I\'m up, I\'m up.'],
  snooze: ['Twenty minutes. Not twenty-one.', 'Okay, twenty. I\'m counting.'],
  questDone: ['{q}: done. {n} to go.'],
  allDone: ['Everything\'s done for today. Nice work, man.'],
  gameDive: ['I see your session in the Abyssal System. {left} to go. Got this.'],
  gameSurfaced: ['Session done in the app. The Judge will check your proof.'],
  greet: ['Hey, I\'m back. What are you up to?'],
  climbStart: ['Up we go.', 'Climbing time.'],
  perch: ['Nice view from up here.', 'Ooh, high ground.'],
  floorGone: ['WHERE DID MY FLOOR GO?', 'You closed it with me on it!'],
  ride: ['Whoa, where are we going?', 'Wheee, window ride.'],
  sitDown: ['Gonna sit here for a bit.', 'Good spot to watch you work.'],
  jumpDown: ['Coming down.', 'Watch out below.'],
  spin: ['I\'m not a fidget spinner, man.', 'Okay okay, stop spinning me.'],
  wallClimb: ['Let\'s see what\'s up there.', 'Climbing the wall. Don\'t mind me.'],
  hang: ['I can see your whole desktop from here. It\'s a mess.', 'Just hanging out. Literally.'],
  drop: ['Letting go!', 'Look out below!'],
  exercise: ['Push-ups. You should do some too.', 'One, two... come on, join me.'],
  dizzy: ['Whoa... why are there two of you?', 'Stop. I\'m gonna throw up on your taskbar.'],
  noKey: 'I need a Claude API key for that. Open the gear and paste one in.',
};

export function pick(list, vars = {}) {
  const s = Array.isArray(list) ? list[Math.floor(Math.random() * list.length)] : list;
  return s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
}
