// The platform bridge: what a way's `platform.call('W1.pick', args)` reaches on a device.
// Built from Capacitor when fishifry runs in a native shell. On the web there is no bridge, and the ways say so.
//
// A bridge method is `<way>.<method>`. The table below is the whole mapping: the way prefix names the native
// plugin (its registered name in the shell), and the part after the dot is the plugin's method unless `methods`
// renames it. A rejection from the native side is passed on as it is, so its `code` reaches the way.

import type { PlatformBridge } from '../core/types.ts';

export type Platform = 'android' | 'ios';

export interface PluginEntry {
  /** The name the native plugin registers under (iOS `jsName`, Android `@CapacitorPlugin(name = ...)`). */
  plugin: string;
  /** The shells that carry it. */
  platforms: readonly Platform[];
  /** Bridge method (after the dot) to native method, where the two differ. */
  methods?: Readonly<Record<string, string>>;
}

/**
 * THE MAPPING. Sources: app/native/W1/ios/FishifryW1Plugin.swift (jsName FishifryW1; Android has no device side
 * for W1), app/native/W4/android/W4CapturePlugin.java and app/native/W4/ios/W4CapturePlugin.swift (FishifryW4:
 * capabilities, captureStill, read, discard). A renamed plugin or method is changed here and nowhere else.
 */
export const PLUGINS: Readonly<Record<string, PluginEntry>> = {
  W1: { plugin: 'FishifryW1', platforms: ['ios'] },
  W4: { plugin: 'FishifryW4', platforms: ['android', 'ios'] },
};

/** The part of Capacitor's global object this module uses. */
export interface CapacitorLike {
  getPlatform(): string;
  isNativePlatform(): boolean;
  isPluginAvailable(name: string): boolean;
  registerPlugin<T>(name: string): T;
}

export interface Device {
  platform: Platform;
  bridge: PlatformBridge;
  /** True when this shell carries the native plugin behind a way prefix ('W1', 'W4'). */
  has(prefix: string): boolean;
}

type NativePlugin = Record<string, ((args: Record<string, unknown>) => Promise<unknown>) | undefined>;

function refusal(message: string, code: string): Error {
  return Object.assign(new Error(message), { code });
}

/** Where a bridge method goes on a platform, or why it goes nowhere. */
export function route(
  method: string,
  platform: Platform,
  table: Readonly<Record<string, PluginEntry>> = PLUGINS,
): { plugin: string; method: string } | { refused: string; code: 'UNKNOWN_METHOD' | 'UNAVAILABLE' } {
  const dot = method.indexOf('.');
  const prefix = dot < 0 ? '' : method.slice(0, dot);
  const name = dot < 0 ? '' : method.slice(dot + 1);
  const entry = Object.hasOwn(table, prefix) ? table[prefix] : undefined;
  if (entry === undefined || name.length === 0) {
    return { refused: `the bridge knows no device method "${method}"`, code: 'UNKNOWN_METHOD' };
  }
  if (!entry.platforms.includes(platform)) {
    return { refused: `"${method}" has no device side on ${platform}`, code: 'UNAVAILABLE' };
  }
  const renamed = entry.methods && Object.hasOwn(entry.methods, name) ? entry.methods[name] : undefined;
  return { plugin: entry.plugin, method: renamed ?? name };
}

/** The device, when Capacitor says this is a native shell on Android or iOS; otherwise undefined (the web). */
export function deviceFrom(
  capacitor: CapacitorLike,
  table: Readonly<Record<string, PluginEntry>> = PLUGINS,
): Device | undefined {
  if (!capacitor.isNativePlatform()) return undefined;
  const named = capacitor.getPlatform();
  if (named !== 'android' && named !== 'ios') return undefined;
  const platform: Platform = named;

  // Capacitor's plugin object answers every property with a method, `then` included, so it is kept in a map and
  // never handed to a promise.
  const plugins = new Map<string, NativePlugin>();
  const pluginNamed = (name: string): NativePlugin => {
    let plugin = plugins.get(name);
    if (plugin === undefined) {
      plugin = capacitor.registerPlugin<NativePlugin>(name);
      plugins.set(name, plugin);
    }
    return plugin;
  };

  const bridge: PlatformBridge = {
    platform,
    call<T>(method: string, args?: Record<string, unknown>): Promise<T> {
      const to = route(method, platform, table);
      if ('refused' in to) return Promise.reject(refusal(to.refused, to.code));
      let native: NativePlugin[string];
      try {
        native = pluginNamed(to.plugin)[to.method];
      } catch (error) {
        return Promise.reject(error);
      }
      if (typeof native !== 'function') {
        return Promise.reject(refusal(`the plugin ${to.plugin} has no method "${to.method}"`, 'UNIMPLEMENTED'));
      }
      try {
        return Promise.resolve(native({ ...(args ?? {}) })) as Promise<T>;
      } catch (error) {
        return Promise.reject(error);
      }
    },
  };

  return {
    platform,
    bridge,
    has(prefix: string): boolean {
      const entry = Object.hasOwn(table, prefix) ? table[prefix] : undefined;
      return entry !== undefined && entry.platforms.includes(platform) && capacitor.isPluginAvailable(entry.plugin);
    },
  };
}
