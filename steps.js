// One sentence, several orders: "open OBS and Discord, set the volume to 30, then start a focus session".
// He only cuts where every piece is an order he understands on its own. If one piece isn't, he leaves the
// whole sentence to the language model instead of doing half of it.
const CUT = /\s*(?:[,;]|[.!?](?=\s))\s*(?:and\s+)?(?:then\s+|also\s+)?|\s+(?:and\s+)?(?:after that|afterwards|then)\s*,?\s+|\s+and\s+(?:also\s+|please\s+)?/gi;
// the rest of these sentences is his own words, so "and" in there is not a new order
const HIS_WORDS = /^(?:please |can you |could you )*(?:type|write|note|take a note|make a note|remind|set a reminder|remember|forget|tell|say|ask|send|e-?mail|mail|draft|schedule|add|research|start a job|do a job|find out|look into|look at (?:my|the|this) screen)\b/i;
const SEARCH = /^(?:please |can you |could you )*(?:search|google|look up|find|play)\b/i;
const NOT = /\b(don'?t|do not|never|unless|if|when|whenever|while|until|before|after the)\b/i;        // needs real understanding
const VERB = /^(open|launch|start|run|close|minimi[sz]e|maximi[sz]e|switch to|focus)\s+/i;

// understands(text) -> true when that piece is an order by itself
async function split(text, understands) {
  const whole = String(text || '').trim();
  if (NOT.test(whole) || HIS_WORDS.test(whole)) return [whole];
  const cuts = [...whole.matchAll(CUT)].filter(m => m.index > 0 && m.index + m[0].length < whole.length)
    .filter(m => !SEARCH.test(whole) || /then|after|[,;]/i.test(m[0]) || VERB.test(whole.slice(m.index + m[0].length)));
  if (!cuts.length || cuts.length > 7) return [whole];
  const bits = []; let from = 0;
  for (const m of [...cuts, { index: whole.length, 0: '' }]) { bits.push({ text: whole.slice(from, m.index).trim(), glue: m[0] }); from = m.index + m[0].length; }

  // Try the most pieces first, gluing neighbours back together where a piece makes no sense alone.
  const steps = []; let verb = '';
  for (let i = 0; i < bits.length;) {
    let used = 0, step = '';
    if (i && HIS_WORDS.test(bits[i].text)) {                    // "... and remind me in 10 minutes to call dad and book tickets": the rest is his words
      const rest = bits.slice(i).map((b, k, all) => b.text + (k < all.length - 1 ? b.glue : '')).join('');
      if (!await understands(rest)) return [whole];
      steps.push(rest); break;
    }
    for (let j = i; j < bits.length; j++) {
      const said = bits.slice(i, j + 1).map((b, k) => b.text + (k < j - i ? b.glue : '')).join('');
      if (await understands(said)) { used = j - i + 1; step = said; break; }
      if (verb && !VERB.test(said) && await understands(verb + ' ' + said, true)) { used = j - i + 1; step = verb + ' ' + said; break; }       // "open Chrome and Discord"
    }
    if (!used) return [whole];
    steps.push(step); verb = (step.match(VERB) || [])[1] || ''; i += used;
  }
  return steps;
}
// Is there a second order in here at all?
const ACTS = /^(please |also |then )*(open|launch|start|run|close|kill|minimi[sz]e|maximi[sz]e|switch|focus|set|turn|play|pause|unpause|resume|skip|next|mute|unmute|lock|restart|shut|remind|search|google|type|write|delete|remove|create|make|find|dim|add|stop|show|tell|put|take)\b/i;
function several(text) {
  const whole = String(text || '').trim();
  if (HIS_WORDS.test(whole) || SEARCH.test(whole)) return false;
  return [...whole.matchAll(CUT)].some(m => m.index > 0 && ACTS.test(whole.slice(m.index + m[0].length)));
}
module.exports = { split, several };
