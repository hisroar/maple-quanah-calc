import {
  StabilityGate,
  analyzeFrame,
  generateGoldenStatWindowFrame,
  generateGoldenTooltipFrame,
  type CvFrameResult,
  type RgbaFrame,
} from '@maple-opt/cv-core';

export type WorkerInboundMessage =
  | {
      readonly type: 'frame';
      readonly width: number;
      readonly height: number;
      readonly buffer: ArrayBuffer;
      readonly bypassStability?: boolean;
    }
  | {
      readonly type: 'sample';
      readonly kind: 'hat' | 'hologram' | 'stat_window';
    }
  | {
      readonly type: 'reset_gate';
    };

export type WorkerOutboundMessage = {
  readonly type: 'result';
  readonly result: CvFrameResult;
  readonly stable: boolean;
  readonly diff: number;
  readonly width: number;
  readonly height: number;
  readonly previewBuffer?: ArrayBuffer;
};

const gate = new StabilityGate({ diffThreshold: 4.0, requiredStableFrames: 2 });

function buildSampleFrame(
  kind: 'hat' | 'hologram' | 'stat_window',
): RgbaFrame {
  if (kind === 'stat_window') {
    return generateGoldenStatWindowFrame({
      frameWidth: 1920,
      frameHeight: 1080,
      dpiScale: 1.0,
      className: 'Erel Light',
      level: 265,
      combatPower: 99_420_000,
      str: 43_750,
      dex: 8_200,
      attack: 4_860,
      damagePct: 120,
      bossDamagePct: 330,
      iedPct: 95.8,
      critRatePct: 100,
      critDamagePct: 114,
    });
  }
  if (kind === 'hologram') {
    return generateGoldenTooltipFrame({
      frameWidth: 1920,
      frameHeight: 1080,
      dpiScale: 1.0,
      title: '[Hologram] Berserked',
      reqLevel: 160,
      stars: 22,
      statLines: ['STR : +184 (10 +129 +45)'],
      potentialTier: 'legendary',
      potentialLines: ['STR +13%', 'STR +10%', 'STR +10%'],
      jewelSockets: ['blue', 'purple', 'locked'],
      expiryText: 'Available until 2026-12-20',
    });
  }
  return generateGoldenTooltipFrame({
    frameWidth: 1920,
    frameHeight: 1080,
    dpiScale: 1.0,
    title: 'Libae Supercharged Hat',
    reqLevel: 200,
    stars: 22,
    statLines: [
      'STR : +162 (80 +32 +50)',
      'All Stats : +5% (+5%)',
      'Attack Power : +104 (7 +97 +0)',
    ],
    potentialTier: 'legendary',
    potentialLines: ['Cooldown -2s', 'STR +13%', 'STR +10%'],
    equipSkills: ['dimensional_leap', 'hologram_att_matt', 'hologram_dmg'],
    jewelSockets: ['red', 'green', 'prismatic'],
  });
}

self.onmessage = async (evt: MessageEvent<WorkerInboundMessage>) => {
  const msg = evt.data;
  if (msg.type === 'reset_gate') {
    gate.reset();
    return;
  }

  if (msg.type === 'sample') {
    const sampleFrame = buildSampleFrame(msg.kind);
    const result = await analyzeFrame(sampleFrame);
    const copyBuf = new Uint8ClampedArray(sampleFrame.data).buffer;
    const reply: WorkerOutboundMessage = {
      type: 'result',
      result: { ...result, isStable: true },
      stable: true,
      diff: 0,
      width: sampleFrame.width,
      height: sampleFrame.height,
      previewBuffer: copyBuf,
    };
    self.postMessage(reply, [copyBuf]);
    return;
  }

  const rgba: RgbaFrame = {
    width: msg.width,
    height: msg.height,
    data: new Uint8ClampedArray(msg.buffer),
  };

  if (msg.bypassStability) {
    const result = await analyzeFrame(rgba);
    const reply: WorkerOutboundMessage = {
      type: 'result',
      result: { ...result, isStable: true },
      stable: true,
      diff: 0,
      width: msg.width,
      height: msg.height,
    };
    self.postMessage(reply);
    return;
  }

  const status = gate.push(rgba);
  if (!status.stable) {
    const idleReply: WorkerOutboundMessage = {
      type: 'result',
      result: {
        detectedRegions: [],
        elapsedMs: 0,
        isStable: false,
      },
      stable: false,
      diff: status.diff,
      width: msg.width,
      height: msg.height,
    };
    self.postMessage(idleReply);
    return;
  }

  const result = await analyzeFrame(rgba);
  const stableReply: WorkerOutboundMessage = {
    type: 'result',
    result: { ...result, isStable: true },
    stable: true,
    diff: status.diff,
    width: msg.width,
    height: msg.height,
  };
  self.postMessage(stableReply);
};
