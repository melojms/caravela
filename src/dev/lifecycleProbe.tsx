// R1-0 probe: logs every lifecycle signal with a "[R1-0]" prefix. Not for main.
import {
  Display,
  DisplayController,
  IDisplayListener,
} from '@amazon-devices/kepler-graphics';
import {useKeplerAppStateManager} from '@amazon-devices/react-native-kepler';
import {useEffect} from 'react';
import {AppState} from 'react-native';

const t0 = Date.now();
export const probe = (...args: unknown[]) =>
  console.log(`[R1-0] +${((Date.now() - t0) / 1000).toFixed(1)}s`, ...args);

const safe = (what: string, fn: () => unknown) => {
  try {
    return fn();
  } catch (e) {
    return `${what} threw ${String(e)}`;
  }
};

export const LifecycleProbe = () => {
  const kepler = useKeplerAppStateManager();
  useEffect(() => {
    probe('start rn', AppState.currentState, 'kepler', kepler.getCurrentState());
    const subs: {remove: () => void}[] = [];
    for (const ev of ['change', 'blur', 'focus', 'memoryWarning'] as const) {
      subs.push(AppState.addEventListener(ev, (s?: unknown) => probe('rn', ev, s)));
    }
    for (const ev of [
      'change',
      'blur',
      'focus',
      'memoryWarning',
      'reconfigure',
      'displayChange',
    ] as const) {
      subs.push(kepler.addEventListener(ev, (d) => probe('kepler', ev, JSON.stringify(d))));
    }
    const listener: IDisplayListener = {
      onConfigChange: (c) => probe('display config', JSON.stringify(c)),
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
    const unsubs: (() => void)[] = [];
    const add = (name: string, fn: () => {unsubscribe: () => void}) => {
      try {
        const s = fn();
        unsubs.push(() => s.unsubscribe());
        probe('subscribed', name);
      } catch (e) {
        probe('subscribe failed', name, String(e));
      }
    };
    add('addDisplayListener', () => Display.addDisplayListener(listener));
    add('addDisplayListener2', () => Display.addDisplayListener2(listener));
    add('DisplayController', () =>
      DisplayController.addListener({
        onAddDisplay: (id) => probe('hotplug ADD', id),
        onRemoveDisplay: (id) => probe('hotplug REMOVE', id),
      }),
    );
    // Heartbeat: shows whether JS timers run in the background.
    const tick = setInterval(
      () =>
        probe(
          'tick rn',
          AppState.currentState,
          'kepler',
          safe('state', () => kepler.getCurrentState()),
          'sink',
          safe('sink', () => Display.isSinkActive()),
          'connected',
          safe('connected', () => DisplayController.isPrimaryDisplayConnected()),
        ),
      5000,
    );
    return () => {
      clearInterval(tick);
      subs.forEach((s) => s.remove());
      unsubs.forEach((u) => u());
    };
  }, [kepler]);
  return null;
};
