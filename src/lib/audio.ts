// Live API audio formats: input 16-bit PCM 16 kHz little-endian, output 16-bit PCM 24 kHz.
export const INPUT_SAMPLE_RATE = 16000;
export const OUTPUT_SAMPLE_RATE = 24000;
export const INPUT_MIME_TYPE = `audio/pcm;rate=${INPUT_SAMPLE_RATE}`;

const CHUNK_SAMPLES = INPUT_SAMPLE_RATE / 10; // 100 ms per message

// The mic is captured at the device's native rate (asking for a 16 kHz context
// breaks in some browsers when the mic runs at 48 kHz), then averaged down to
// 16 kHz here. Averaging doubles as a rough low-pass filter, which is enough for speech.
const CAPTURE_WORKLET = `
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const { targetRate, chunkSamples } = options.processorOptions;
    this.ratio = sampleRate / targetRate;
    this.chunkSamples = chunkSamples;
    this.pos = 0;
    this.sum = 0;
    this.count = 0;
    this.newChunk();
  }
  newChunk() {
    this.buffer = new ArrayBuffer(this.chunkSamples * 2);
    this.view = new DataView(this.buffer);
    this.filled = 0;
  }
  process(inputs) {
    const samples = inputs[0] && inputs[0][0];
    if (!samples) return true;
    for (let i = 0; i < samples.length; i++) {
      this.sum += samples[i];
      this.count++;
      this.pos += 1;
      if (this.pos < this.ratio) continue;
      this.pos -= this.ratio;
      const s = Math.max(-1, Math.min(1, this.sum / this.count));
      this.sum = 0;
      this.count = 0;
      this.view.setInt16(this.filled * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      if (++this.filled === this.chunkSamples) {
        this.port.postMessage(this.buffer, [this.buffer]);
        this.newChunk();
      }
    }
    return true;
  }
}
registerProcessor("pcm-capture", PcmCaptureProcessor);
`;

export class MicPermissionError extends Error {
  constructor(readonly code: "micBlocked" | "micMissing") {
    super(code === "micBlocked" ? "Microphone access was blocked." : "No microphone was found.");
  }
}

export class MicCapture {
  private ctx: AudioContext;
  private stream: MediaStream | null = null;
  private node: AudioWorkletNode | null = null;

  // Create the AudioContext synchronously inside the click handler so the
  // browser's autoplay policy doesn't leave it suspended.
  constructor() {
    this.ctx = new AudioContext();
  }

  async open(): Promise<void> {
    try {
      // Echo cancellation keeps a phone's speaker from being heard as the
      // person talking, which would interrupt the agent mid-sentence.
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") throw new MicPermissionError("micBlocked");
      if (name === "NotFoundError") throw new MicPermissionError("micMissing");
      throw err;
    }
  }

  async start(onChunk: (pcm: ArrayBuffer) => void): Promise<void> {
    if (!this.stream) throw new Error("Microphone not open");

    const url = URL.createObjectURL(new Blob([CAPTURE_WORKLET], { type: "text/javascript" }));
    try {
      await this.ctx.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }

    this.node = new AudioWorkletNode(this.ctx, "pcm-capture", {
      processorOptions: { targetRate: INPUT_SAMPLE_RATE, chunkSamples: CHUNK_SAMPLES },
    });
    this.node.port.onmessage = (e: MessageEvent<ArrayBuffer>) => onChunk(e.data);

    // The worklet writes no output, so connecting to the destination plays
    // silence; it's only there so the browser keeps pulling audio through it.
    this.ctx.createMediaStreamSource(this.stream).connect(this.node);
    this.node.connect(this.ctx.destination);
    await this.ctx.resume();
  }

  close(): void {
    if (this.node) this.node.port.onmessage = null;
    this.node?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.node = null;
    this.stream = null;
    if (this.ctx.state !== "closed") void this.ctx.close();
  }
}

export class PcmPlayer {
  private ctx: AudioContext;
  private nextStartTime = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private onPlayingChange: (playing: boolean) => void;

  constructor(onPlayingChange: (playing: boolean) => void) {
    this.ctx = new AudioContext({ sampleRate: OUTPUT_SAMPLE_RATE });
    this.onPlayingChange = onPlayingChange;
  }

  resume(): Promise<void> {
    return this.ctx.resume();
  }

  play(pcm: ArrayBuffer): void {
    const view = new DataView(pcm);
    const length = pcm.byteLength >> 1;
    if (length === 0) return;

    const buffer = this.ctx.createBuffer(1, length, OUTPUT_SAMPLE_RATE);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) channel[i] = view.getInt16(i * 2, true) / 0x8000;

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.ctx.destination);

    // Chain each chunk to start exactly where the previous one ends.
    const startAt = Math.max(this.nextStartTime, this.ctx.currentTime);
    source.start(startAt);
    this.nextStartTime = startAt + buffer.duration;

    this.sources.add(source);
    if (this.sources.size === 1) this.onPlayingChange(true);
    source.onended = () => {
      this.sources.delete(source);
      if (this.sources.size === 0) this.onPlayingChange(false);
    };
  }

  stopAll(): void {
    for (const source of this.sources) {
      source.onended = null;
      source.stop();
    }
    const wasPlaying = this.sources.size > 0;
    this.sources.clear();
    this.nextStartTime = 0;
    if (wasPlaying) this.onPlayingChange(false);
  }

  close(): void {
    this.stopAll();
    if (this.ctx.state !== "closed") void this.ctx.close();
  }
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const step = 0x8000; // keep String.fromCharCode's argument list small
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}
