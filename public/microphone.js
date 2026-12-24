/** Runs beside the page: turns the microphone into 16 kHz, 16-bit sound, which is what the speech service takes. */
class Microphone extends AudioWorkletProcessor {
  chunk = new Int16Array(1600); // a tenth of a second
  filled = 0;
  sum = 0;
  count = 0;
  due = 0;

  process([[samples]]) {
    for (const sample of samples ?? []) {
      this.sum += sample;
      this.count++;
      this.due += 16000 / sampleRate;
      if (this.due < 1) continue;
      this.due -= 1;
      this.chunk[this.filled++] = Math.max(-1, Math.min(1, this.sum / this.count)) * 32767;
      this.sum = this.count = 0;
      if (this.filled < this.chunk.length) continue;
      this.port.postMessage(this.chunk.buffer.slice(0));
      this.filled = 0;
    }
    return true;
  }
}
registerProcessor('microphone', Microphone);
