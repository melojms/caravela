// R5 probe: logs what Vega says about Dolby audio and the audio output, with
// an "[R5]" prefix, and every candidate change notification. Read-only calls
// only (no setter). Not for main.
import {Display, IDisplayListener} from '@amazon-devices/kepler-graphics';
import {
  AudioDecoderConfig,
  AudioFormat,
  CodecMimeType,
  KeplerMediaDescriptor,
  MediaFormat,
  MediaFormatProfileLevel,
} from '@amazon-devices/keplermediadescriptor';
import {
  AudioAttributes,
  AudioContentType,
  AudioDevice,
  AudioFlags,
  AudioManager,
  AudioRole,
  AudioSampleFormat,
  AudioUsageType,
} from '@amazon-devices/keplerscript-audio-lib';
import {MediaSource} from '@amazon-devices/react-native-w3cmedia';

const t0 = Date.now();
// Sub-ms timer when the runtime has one.
const now = (): number =>
  (global as {performance?: {now(): number}}).performance?.now() ?? Date.now();
export const probe = (...args: unknown[]) =>
  console.log(`[R5] +${((Date.now() - t0) / 1000).toFixed(1)}s`, ...args);

const show = (v: unknown, max = 500) => {
  let s: string;
  try {
    s = JSON.stringify(v);
  } catch {
    s = String(v);
  }
  return s.length > max ? `${s.slice(0, max)}…` : s;
};

const CODECS: [codec: string, mime: CodecMimeType][] = [
  ['ac-3', CodecMimeType.MIME_AC3],
  ['ec-3', CodecMimeType.MIME_EAC3],
  ['mp4a.40.2', CodecMimeType.MIME_AAC],
];
const CONTAINERS = ['audio/mp4', 'video/mp2t'];

const formatName = (f: number) => AudioSampleFormat[f] ?? String(f);
const deviceName = (d: number) => AudioDevice[d] ?? String(d);

/** One KMD query; `channels` adds an `AudioFormat`, `mime` a `MediaFormat`. */
const kmd = (codec: string, channels?: number, mime?: CodecMimeType) => {
  const config = new AudioDecoderConfig();
  // What w3cmedia's isCodecSupportedByPlatform sends.
  config.formatProfileLevel = new MediaFormatProfileLevel(codec);
  if (mime) {
    config.mediaFormat = new MediaFormat(mime);
  }
  if (channels) {
    const format = new AudioFormat();
    format.channelCount = channels;
    config.audioFormat = format;
  }
  try {
    return KeplerMediaDescriptor.queryMediaCapabilitiesSync(config);
  } catch (e) {
    return `threw ${String(e)}`;
  }
};

/**
 * The synchronous answers (isTypeSupported and KMD). `full`: every variant,
 * each answer in full (returned as lines to log later); otherwise only the
 * plain KMD query for the two Dolby codecs, which is what the poll runs: every
 * KMD query logs ~8 native lines and Vega drops an app's logs above 300/s.
 */
const syncCaps = (full: boolean) => {
  const parts: string[] = [];
  const lines: string[] = [];
  for (const [codec, mime] of full ? CODECS : CODECS.slice(0, 2)) {
    if (!full) {
      const r = kmd(codec);
      parts.push(`${codec} kmd=${Array.isArray(r) ? r.length : r}`);
      continue;
    }
    const its = CONTAINERS.map((c) => {
      try {
        return MediaSource.isTypeSupported(`${c}; codecs="${codec}"`) ? 1 : 0;
      } catch {
        return 'x';
      }
    }).join('');
    const variants: [string, unknown][] = [
      ['plain', kmd(codec)],
      ['ch2', kmd(codec, 2)],
      ['ch6', kmd(codec, 6)],
      ['mime6', kmd(codec, 6, mime)],
    ];
    const counts = variants
      .map(([n, r]) => `${n}=${Array.isArray(r) ? r.length : r}`)
      .join(' ');
    parts.push(`${codec} its(mp4,ts)=${its} kmd ${counts}`);
    let last = '';
    for (const [n, r] of variants) {
      const s = show(r, 400);
      if (s !== last) {
        lines.push(`${codec} ${n} ${s}`);
        last = s;
      }
    }
  }
  return {summary: parts.join(' | '), lines};
};

/** The audio library's view of the outputs, as one compact line. */
const asyncCaps = async () => {
  const parts: string[] = [];
  const step = async (name: string, fn: () => Promise<string>) => {
    try {
      parts.push(`${name}=${await fn()}`);
    } catch (e) {
      parts.push(`${name} rejected ${show(e, 100)}`);
    }
  };
  await step('sinks', async () => {
    const list = await AudioManager.getAudioDeviceListAsync(
      AudioDevice.DEVICE_ALL,
      AudioRole.ROLE_SINK,
    );
    return show(
      list.map((d) => ({
        type: deviceName(d.type),
        name: d.name,
        formats: (d.formats ?? []).map(formatName),
        rates: d.sampleRates,
        masks: d.channelMasks,
      })),
      600,
    );
  });
  await step('defaultConfigs', async () => {
    const attrs = new AudioAttributes();
    attrs.contentType = AudioContentType.CONTENT_TYPE_MOVIE;
    attrs.usage = AudioUsageType.USAGE_MEDIA;
    attrs.flags = AudioFlags.FLAG_NONE;
    attrs.tag = '';
    const configs = await AudioManager.getSupportedPlaybackConfigurationsAsync(
      attrs,
      AudioDevice.DEVICE_DEFAULT,
    );
    const formats = [...new Set(configs.map((c) => formatName(c.format)))];
    return `${configs.length} formats ${formats.join(',')} ${show(
      configs,
      300,
    )}`;
  });
  await step('sinkPolicy', async () =>
    String(await AudioManager.getSinkFormatsSelectionPolicyAsync()),
  );
  await step('sinkPolicies', async () =>
    show(await AudioManager.getSupportedSinkFormatsSelectionPoliciesAsync()),
  );
  try {
    parts.push(`displaySinkActive=${String(Display.isSinkActive())}`);
  } catch (e) {
    parts.push(`displaySinkActive threw ${String(e)}`);
  }
  return parts;
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Everything, in full, with timings; logged after the native log burst. */
export const logAudioCaps = async (reason: string) => {
  const one = now();
  kmd('ec-3');
  const oneMs = now() - one;
  const its = now();
  MediaSource.isTypeSupported('audio/mp4; codecs="ec-3"');
  const itsMs = now() - its;
  const start = now();
  const sync = syncCaps(true);
  const syncMs = now() - start;
  const astart = now();
  const outputs = await asyncCaps();
  const asyncMs = now() - astart;
  await wait(1500);
  probe('caps', reason, sync.summary);
  sync.lines.forEach((l) => probe('kmd', reason, l));
  outputs.forEach((l) => probe('outputs', reason, l));
  probe(
    'timing',
    reason,
    `kmd(ec-3) ${oneMs.toFixed(2)}ms isTypeSupported(ec-3) ${itsMs.toFixed(
      2,
    )}ms`,
    `all sync (18 calls) ${syncMs.toFixed(1)}ms`,
    `audio lib ${asyncMs.toFixed(1)}ms`,
  );
};

export const POLL_MS = 2000;

/**
 * While the player is open: the audio event observer, the display listener,
 * and a 2 s poll of all the answers that logs only changes. Returns a stop.
 */
export const startAudioWatch = (): (() => void) => {
  let stopped = false;
  AudioManager.registerAudioEventObserverAsync((event: unknown) =>
    probe('audio event', show(event)),
  )
    .then((status) => probe('audio observer registered', status))
    .catch((e) => probe('audio observer register failed', show(e)));

  const listener: IDisplayListener = {
    onConfigChange: (c) => probe('display config', show(c)),
    onRefreshRateChange: (r) => probe('display refresh', r),
    onColorDepthChange: (c) => probe('display depth', c),
    onColorSpaceChange: (c) => probe('display space', c),
    onHdcpLevelChange: (l) => probe('display hdcp', l),
    onAutoConfigSwitchStateChange: (s) => probe('display autoconfig', s),
    onMultipleRefreshRateStateChange: (s) => probe('display mrr', s),
    onLowLatencyModeStateChange: (s) => probe('display llm', s),
    onHdrModeChange: (m) => probe('display hdr', m),
    onSinkStateChange: (a) => probe('display SINK', a),
  };
  let display: {unsubscribe: () => void} | undefined;
  try {
    display = Display.addDisplayListener(listener);
    probe('display listener registered');
  } catch (e) {
    probe('display listener failed', String(e));
  }

  let lastSync = '';
  let lastAsync = '';
  let busy = false;
  const poll = async () => {
    if (busy || stopped) {
      return;
    }
    busy = true;
    try {
      const start = now();
      const sync = syncCaps(false).summary;
      const syncMs = now() - start;
      const async = (await asyncCaps()).join(' ');
      const ms = now() - start;
      if (stopped) {
        return;
      }
      if (sync !== lastSync) {
        probe('poll caps CHANGED', sync, `(sync ${syncMs.toFixed(1)}ms)`);
        lastSync = sync;
      }
      if (async !== lastAsync) {
        probe('poll outputs CHANGED', `(all ${ms.toFixed(1)}ms)`);
        async.match(/.{1,600}/g)?.forEach((l) => probe('poll outputs', l));
        lastAsync = async;
      }
    } finally {
      busy = false;
    }
  };
  poll();
  const timer = setInterval(poll, POLL_MS);
  probe('watch started');

  return () => {
    stopped = true;
    clearInterval(timer);
    try {
      display?.unsubscribe();
    } catch (e) {
      probe('display unsubscribe failed', String(e));
    }
    AudioManager.unregisterAudioEventObserverAsync()
      .then((status) => probe('audio observer unregistered', status))
      .catch((e) => probe('audio observer unregister failed', show(e)));
    probe('watch stopped');
  };
};
