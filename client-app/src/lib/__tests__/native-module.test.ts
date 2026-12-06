import { requireOptionalNativeModule } from 'expo';

import {
  getAudio,
  getCrypto,
  getDevice,
  getLocalAuthentication,
  getNotifications,
} from '@/lib/native-module';
import { playMessageSound } from '@/lib/message-sound';

// Every native module is absent, as on a build made before the package was installed.
jest.mock('expo', () => ({
  requireOptionalNativeModule: jest.fn(() => null),
}));

const probe = requireOptionalNativeModule as jest.MockedFunction<
  typeof requireOptionalNativeModule
>;

/**
 * The reported crash was a module-scope import throwing `Cannot find native module` while
 * the bundle evaluated, which took the root layout down. Every feature-level native
 * dependency now goes through these accessors; with the modules absent each must answer
 * null rather than throw.
 */
describe('native module accessors', () => {
  beforeEach(() => {
    probe.mockClear();
    probe.mockReturnValue(null);
  });

  it('answer null instead of throwing when the native module is missing', () => {
    expect(() => getNotifications()).not.toThrow();
    expect(() => getCrypto()).not.toThrow();
    expect(() => getDevice()).not.toThrow();
    expect(() => getLocalAuthentication()).not.toThrow();
    expect(() => getAudio()).not.toThrow();

    expect(getNotifications()).toBeNull();
    expect(getCrypto()).toBeNull();
    expect(getDevice()).toBeNull();
    expect(getLocalAuthentication()).toBeNull();
    expect(getAudio()).toBeNull();
  });

  it('probes the module names autolinking registers', () => {
    getCrypto();
    getDevice();
    getLocalAuthentication();
    getAudio();
    getNotifications();

    const names = probe.mock.calls.map(([name]) => name);
    expect(names).toContain('ExpoCrypto');
    expect(names).toContain('ExpoDevice');
    expect(names).toContain('ExpoLocalAuthentication');
    expect(names).toContain('ExpoAudio');
    expect(names).toContain('ExpoApplication');
  });

  it('keeps the message chime a no-op without expo-audio', () => {
    expect(() => playMessageSound()).not.toThrow();
  });
});
