// Plays Alcom's Kokoro voice through a deep-sea effect chain and drives his mouth.
// Sentences are synthesized one ahead of playback, so long replies start quickly.

const EFFECTS = {
  none: { rate: 1.0, wet: 0, lowpass: 20000, bass: 0, echo: 0 },
  deep: { rate: 0.9, wet: 0.12, lowpass: 9000, bass: 4, echo: 0 },
  abyss: { rate: 0.84, wet: 0.32, lowpass: 5200, bass: 6, echo: 0.22 },
};

export function speakable(text) {
  return text
    .replace(/```[\s\S]*?```/g, ' (code on screen) ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/https?:\/\/\S+/g, ' a link ')
    .replace(/[*_#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 900);
}

function sentences(text) {
  const out = [];
  let cur = '';
  for (const s of text.match(/[^.!?…]+[.!?…]+["')\]]*|[^.!?…]+$/g) || [text]) {
    const t = s.trim(); if (!t) continue;
    // keep tiny fragments ("Yes?") together with the next one
    if (cur && (cur + ' ' + t).length < 60) cur += ' ' + t;
    else { if (cur) out.push(cur); cur = t; }
  }
  if (cur) out.push(cur);
  return out;
}

export class Voice {
  constructor(bridge, alcom) {
    this.bridge = bridge; this.alcom = alcom;
    this.ctx = null; this.token = 0; this.sources = [];
  }

  setup(effectName) {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      const c = this.ctx;
      this.input = c.createGain();
      this.bass = c.createBiquadFilter(); this.bass.type = 'lowshelf'; this.bass.frequency.value = 220;
      this.low = c.createBiquadFilter(); this.low.type = 'lowpass'; this.low.Q.value = 0.5;
      this.dry = c.createGain();
      this.wet = c.createGain();
      this.verb = c.createConvolver(); this.verb.buffer = this.impulse(2.4, 2.8);
      this.delay = c.createDelay(1); this.delay.delayTime.value = 0.13;
      this.feedback = c.createGain();
      this.echoGain = c.createGain();
      this.out = c.createGain(); this.out.gain.value = 0.95;
      this.analyser = c.createAnalyser(); this.analyser.fftSize = 512;
      this.input.connect(this.bass); this.bass.connect(this.low);
      this.low.connect(this.dry); this.dry.connect(this.out);
      this.low.connect(this.verb); this.verb.connect(this.wet); this.wet.connect(this.out);
      this.low.connect(this.delay); this.delay.connect(this.feedback); this.feedback.connect(this.delay);
      this.delay.connect(this.echoGain); this.echoGain.connect(this.out);
      this.out.connect(this.analyser); this.analyser.connect(c.destination);
      this.level = new Float32Array(this.analyser.fftSize);
    }
    const fx = EFFECTS[effectName] || EFFECTS.abyss;
    this.fx = fx;
    this.bass.gain.value = fx.bass;
    this.low.frequency.value = fx.lowpass;
    this.dry.gain.value = 1 - fx.wet * 0.5;
    this.wet.gain.value = fx.wet;
    this.feedback.gain.value = fx.echo * 0.8;
    this.echoGain.gain.value = fx.echo;
  }

  // A dark, watery room: decaying noise, darker in the tail.
  impulse(seconds, decay) {
    const c = this.ctx, n = Math.floor(c.sampleRate * seconds);
    const buf = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch); let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / n; lp += (Math.random() * 2 - 1 - lp) * (0.35 - 0.3 * t);
        d[i] = lp * Math.pow(1 - t, decay);
      }
    }
    return buf;
  }

  stop() {
    this.token++; clearTimeout(this.holdTimer);
    if (this.held) { this.held = false; this.ctx.resume(); }
    for (const s of this.sources) { try { s.stop(); } catch { } }
    this.sources = []; this.endAt = 0;
    this.alcom.mouth = 0;
  }

  // You started talking: silent at once, but he remembers where he was. goOn() picks it up again.
  hold() {
    if (!this.speaking || this.held) return;
    this.held = true; this.ctx.suspend(); this.alcom.mouth = 0;
    clearTimeout(this.holdTimer); this.holdTimer = setTimeout(() => this.goOn(), 17000);
  }
  goOn() { clearTimeout(this.holdTimer); if (!this.held) return; this.held = false; this.ctx.resume(); }

  get speaking() { return this.ctx && this.endAt > this.ctx.currentTime; }

  async speak(text, { voice = 'bm_george', effect = 'abyss', speed = 1 } = {}) {
    text = speakable(text);
    if (!text) return;
    this.stop();
    this.setup(effect);
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    const my = this.token;
    const fx = this.fx;
    // play slower (lower pitch) but synthesize faster, so the tempo stays natural
    const genSpeed = Math.min(1.6, speed / fx.rate);
    const parts = sentences(text);
    const synth = s => this.bridge.tts(s, voice, genSpeed);
    let next = synth(parts[0]);
    this.endAt = this.ctx.currentTime;
    for (let i = 0; i < parts.length; i++) {
      const res = await next;
      if (my !== this.token) return;
      if (i + 1 < parts.length) next = synth(parts[i + 1]);
      if (res.error) { this.onError?.(res.error); return; }
      if (!res.audio?.length) continue;
      const buf = this.ctx.createBuffer(1, res.audio.length, res.sampleRate);
      buf.copyToChannel(res.audio instanceof Float32Array ? res.audio : Float32Array.from(res.audio), 0);
      const src = this.ctx.createBufferSource();
      src.buffer = buf; src.playbackRate.value = fx.rate;
      src.connect(this.input);
      const at = Math.max(this.ctx.currentTime + 0.03, this.endAt + 0.12);
      src.start(at);
      this.endAt = at + buf.duration / fx.rate;
      this.sources.push(src);
      src.onended = () => { this.sources = this.sources.filter(x => x !== src); };
    }
  }

  // Called every frame: mouth opening follows loudness.
  tick() {
    if (!this.analyser || !this.sources.length || this.held) { this.alcom.mouth = 0; return; }
    this.analyser.getFloatTimeDomainData(this.level);
    let sum = 0; for (const x of this.level) sum += x * x;
    const rms = Math.sqrt(sum / this.level.length);
    const target = Math.min(1, rms * 7);
    this.alcom.mouth = (this.alcom.mouth || 0) * 0.5 + target * 0.5;
  }
}
