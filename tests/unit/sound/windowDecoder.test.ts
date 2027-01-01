import { describe, expect, it } from 'vitest';
import type { PositionedPacket } from '@/app/sound/codec/oggOpusReader';
import { writeOpusHead } from '@/app/sound/codec/opusFormat';
import type { SoundBuffer, SoundContext } from '@/app/sound/engine/audioNodes';
import { PRE_ROLL_FRAMES, wholeFileWindowDecode } from '@/app/sound/engine/windowDecoder';

const PACKET_FRAMES = 960;
const RATE = 48_000;

function opusPacket(index: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(40);
  bytes[0] = 31 << 3;
  bytes[1] = index & 0xff;
  bytes[2] = (index >> 8) & 0xff;
  return bytes;
}

function packetStream(count: number): PositionedPacket[] {
  return Array.from({ length: count }, (_, index) => ({
    bytes: opusPacket(index),
    startGranule: index * PACKET_FRAMES,
    frames: PACKET_FRAMES,
  }));
}

interface SampleBuffer extends SoundBuffer {
  readonly channels: Float32Array<ArrayBuffer>[];
}

function sampleBuffer(channels: number, length: number, fill?: (channel: number, frame: number) => number): SampleBuffer {
  const data = Array.from({ length: channels }, (_, channel) => {
    const plane = new Float32Array(length);
    if (fill) {
      for (let i = 0; i < length; i++) plane[i] = fill(channel, i);
    }
    return plane;
  });
  return {
    channels: data,
    length,
    duration: length / RATE,
    sampleRate: RATE,
    numberOfChannels: channels,
    copyToChannel(source, channel) {
      data[channel]?.set(source);
    },
    getChannelData(channel) {
      return data[channel] ?? new Float32Array(0);
    },
  };
}

function decoderContext(decode: (bytes: ArrayBuffer) => SoundBuffer): { context: SoundContext; created: SampleBuffer[] } {
  const created: SampleBuffer[] = [];
  const context = {
    currentTime: 0,
    sampleRate: RATE,
    createBuffer(channels: number, length: number): SoundBuffer {
      const buffer = sampleBuffer(channels, length);
      created.push(buffer);
      return buffer;
    },
    decodeAudioData(bytes: ArrayBuffer): Promise<SoundBuffer> {
      return Promise.resolve(decode(bytes));
    },
  } as unknown as SoundContext;
  return { context, created };
}

describe('wholeFileWindowDecode', () => {
  const head = { head: writeOpusHead(2, 312), channels: 2, preSkip: 312 };
  const packets = packetStream(400);

  it('returns an exact-length decoded buffer without copying', async () => {
    const count = 240_000;
    const fromGranule = 96_000 + 312;
    const raw = sampleBuffer(2, count, (ch, i) => (ch + 1) * (i / count));
    const { context, created } = decoderContext(() => raw);
    const decoded = await wholeFileWindowDecode(context)(head, packets, fromGranule, count);
    expect(decoded).toBe(raw);
    expect(created).toHaveLength(0);
  });

  it('trims untrimmed trailing samples from the final packet to the exact window count', async () => {
    const count = 240_000;
    const fromGranule = 96_000 + 312;
    // With pre-roll 15,360 and 960-frame packets, Firefox leaves 648 untrimmed tail samples on the last packet.
    const extra = 648;
    const raw = sampleBuffer(2, count + extra, (ch, i) => (ch === 0 ? Math.sin(i * 0.01) : Math.cos(i * 0.01)));
    const { context, created } = decoderContext(() => raw);
    const decoded = await wholeFileWindowDecode(context)(head, packets, fromGranule, count);
    expect(decoded.length).toBe(count);
    expect(decoded.numberOfChannels).toBe(2);
    expect(created).toHaveLength(1);
    expect(created[0]?.channels[0]?.[0]).toBeCloseTo(raw.channels[0]?.[0] ?? 0, 6);
    expect(created[0]?.channels[0]?.[count - 1]).toBeCloseTo(raw.channels[0]?.[count - 1] ?? 0, 6);
    expect(created[0]?.channels[1]?.[count - 1]).toBeCloseTo(raw.channels[1]?.[count - 1] ?? 0, 6);
  });

  it('rejects a partial excess that could be a decoder rounding pre-skip down to a packet', async () => {
    const count = 240_000;
    const { context } = decoderContext(() => sampleBuffer(2, count + 312));
    await expect(wholeFileWindowDecode(context)(head, packets, 96_000 + 312, count)).rejects.toThrow('wrong length');
  });

  it('rejects a decoded buffer shorter than requested', async () => {
    const count = 240_000;
    const fromGranule = 96_000 + 312;
    const { context } = decoderContext(() => sampleBuffer(2, count - 1));
    await expect(wholeFileWindowDecode(context)(head, packets, fromGranule, count)).rejects.toThrow('wrong length');
  });

  it('rejects a decoded buffer longer than the untrimmed packet range', async () => {
    const count = 240_000;
    const fromGranule = 96_000 + 312;
    const needed = packets.filter((p) => p.startGranule < fromGranule + count && p.startGranule + p.frames > fromGranule - PRE_ROLL_FRAMES);
    const preSkip = fromGranule - (needed[0]?.startGranule ?? 0);
    const untrimmedMax = needed.reduce((sum, p) => sum + p.frames, 0) - preSkip;
    const { context } = decoderContext(() => sampleBuffer(2, untrimmedMax + 1));
    await expect(wholeFileWindowDecode(context)(head, packets, fromGranule, count)).rejects.toThrow('wrong length');
  });

  it('trims a window that lies in one packet, which Firefox ends pre-skip frames late', async () => {
    const { context, created } = decoderContext(() => sampleBuffer(2, 100 + 312));
    const decoded = await wholeFileWindowDecode(context)(head, packets.slice(0, 1), 312, 100);
    expect(decoded.length).toBe(100);
    expect(created).toHaveLength(1);
  });
});
