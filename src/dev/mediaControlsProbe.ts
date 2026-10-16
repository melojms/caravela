// R6 probe: logs every Media Controls call with a "[R6]" prefix, then lets
// w3cmedia's default handler act. Not for main.
import {KeplerMediaControlHandler} from '@amazon-devices/react-native-w3cmedia';

const t0 = Date.now();
export const probe = (...args: unknown[]) =>
  console.log(`[R6] +${((Date.now() - t0) / 1000).toFixed(1)}s`, ...args);

const show = (v: unknown) => {
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
};

/** Wraps every `handle*` method of the default handler with a log line. */
export const makeProbeHandler = (): KeplerMediaControlHandler => {
  const handler = new KeplerMediaControlHandler();
  let proto = Object.getPrototypeOf(handler);
  const seen = new Set<string>();
  while (proto && proto !== Object.prototype) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (!name.startsWith('handle') || seen.has(name)) {
        continue;
      }
      seen.add(name);
      const original = (handler as any)[name];
      if (typeof original !== 'function') {
        continue;
      }
      (handler as any)[name] = async (...args: unknown[]) => {
        probe('kmc', name, ...args.map(show));
        try {
          const result = await original.apply(handler, args);
          if (name.startsWith('handleGet')) {
            probe('kmc', name, '->', show(result).slice(0, 300));
          }
          return result;
        } catch (e) {
          probe('kmc', name, 'threw', String(e));
          throw e;
        }
      };
    }
    proto = Object.getPrototypeOf(proto);
  }
  probe('handler wraps', [...seen].join(','));
  return handler;
};
