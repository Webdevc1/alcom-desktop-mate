// The microphone side of Alcom's ears: turns your mic into 16 kHz mono frames
// and hands them to the main process. Nothing is stored; frames are dropped after use.
// While Alcom is talking the mic stays on (so you can still call him), and each frame is
// marked, so the main process knows that what it hears might be his own voice.

const WORKLET = `
class AlcomEar extends AudioWorkletProcessor {
  constructor() { super(); this.ratio = sampleRate / 16000; this.pos = 0; this.buf = new Float32Array(512); this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    // simple resample to 16 kHz: average the input samples that fall in each output sample
    for (let i = 0; i < ch.length; i++) {
      this.acc = (this.acc || 0) + ch[i]; this.cnt = (this.cnt || 0) + 1; this.pos += 1;
      if (this.pos >= this.ratio) {
        this.pos -= this.ratio;
        this.buf[this.n++] = this.acc / this.cnt; this.acc = 0; this.cnt = 0;
        if (this.n === 512) { this.port.postMessage(this.buf.slice(0)); this.n = 0; }
      }
    }
    return true;
  }
}
registerProcessor('alcom-ear', AlcomEar);
`;

export class Ears {
  constructor(bridge, isTalking) {
    this.bridge = bridge; this.isTalking = isTalking;
    this.ctx = null; this.stream = null; this.on = false; this.quietUntil = 0; this.level = 0;
  }

  async start() {
    if (this.on) return true;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    } catch (e) { this.error = e.message || String(e); return false; }
    this.ctx = new AudioContext();
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    await this.ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, 'alcom-ear');
    this.node.port.onmessage = e => this.frame(e.data);
    src.connect(this.node);       // not connected to the speakers: the mic is never played back
    this.on = true;
    return true;
  }

  frame(f) {
    let sum = 0; for (let i = 0; i < f.length; i++) sum += f[i] * f[i];
    this.level = Math.sqrt(sum / f.length);
    if (this.isTalking()) this.quietUntil = Date.now() + 450;
    this.bridge.earAudio(f, Date.now() < this.quietUntil);
  }

  stop() {
    this.on = false;
    try { this.node?.disconnect(); } catch { }
    try { this.stream?.getTracks().forEach(t => t.stop()); } catch { }
    try { this.ctx?.close(); } catch { }
    this.ctx = null; this.stream = null; this.node = null;
  }
}

// Two soft notes: "I'm listening".
export function chime(up = true) {
  try {
    const c = new AudioContext(), t = c.currentTime;
    for (const [i, f] of (up ? [660, 880] : [880, 660]).entries()) {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t + i * 0.09); g.gain.linearRampToValueAtTime(0.12, t + i * 0.09 + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.09 + 0.22);
      o.connect(g); g.connect(c.destination); o.start(t + i * 0.09); o.stop(t + i * 0.09 + 0.25);
    }
    setTimeout(() => c.close(), 600);
  } catch { }
}
