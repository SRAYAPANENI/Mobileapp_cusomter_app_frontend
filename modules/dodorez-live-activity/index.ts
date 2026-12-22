/**
 * The native side of the iPhone lock-screen cards (ios/DodorezLiveActivityModule.swift).
 * Absent on Android and in builds made before it: every call is then a no-op.
 */
import { requireOptionalNativeModule, type EventSubscription } from 'expo-modules-core';

type Events = {
  onStartToken: (e: { attributes: 'Countdown' | 'JobTracker'; token: string }) => void;
  onActivityToken: (e: { key: string; token: string }) => void;
  onActivityEnded: (e: { key: string }) => void;
};

interface NativeModule {
  isSupported(): boolean;
  canStartByPush(): boolean;
  observe(): void;
  keys(): string[];
  startCountdown(attributes: Record<string, unknown>, state: Record<string, unknown>): Promise<void>;
  showJob(attributes: Record<string, unknown>, state: Record<string, unknown>): Promise<void>;
  end(key: string): Promise<void>;
  addListener<E extends keyof Events>(event: E, listener: Events[E]): EventSubscription;
}

export const LiveActivityNative = requireOptionalNativeModule<NativeModule>('DodorezLiveActivity');
