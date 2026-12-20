// Runs Alcom's voice in its own process so speech never stalls or crashes the app.
const tts = require('./tts.js');

process.parentPort.on('message', async e => {
  const { id, type, text, voice, speed } = e.data || {};
  try {
    if (type === 'status') return process.parentPort.postMessage({ id, status: tts.status() });
    if (type === 'init') {
      await tts.init(p => process.parentPort.postMessage({ progress: p }));
      return process.parentPort.postMessage({ id, ok: true });
    }
    if (type === 'speak') {
      let last = 0;
      await tts.init(p => { if (p - last > 0.02) { last = p; process.parentPort.postMessage({ progress: p }); } });
      const audio = await tts.synthOne(text, voice, speed);
      // typed arrays don't survive this channel, so send the raw bytes as base64
      const b64 = Buffer.from(audio.buffer, audio.byteOffset, audio.byteLength).toString('base64');
      return process.parentPort.postMessage({ id, audio64: b64, sampleRate: tts.SAMPLE_RATE });
    }
  } catch (err) {
    process.parentPort.postMessage({ id, error: String(err && err.message || err) });
  }
});
