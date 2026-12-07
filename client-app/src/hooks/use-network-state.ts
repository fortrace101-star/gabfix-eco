import { useEffect, useState } from 'react';

import { getNetwork } from '@/lib/native-module';

export type NetworkState = { isConnected?: boolean; isInternetReachable?: boolean };

/**
 * expo-network's `useNetworkState` behind the native-module guard.
 *
 * The banner lives in the root layout, so a module-scope import of expo-network would
 * crash startup on a build that predates it. When the module is absent the hook simply
 * reports no state, which both callers already read as "online".
 */
export function useNetworkState(): NetworkState {
  const Network = getNetwork();
  const [state, setState] = useState<NetworkState>({});

  useEffect(() => {
    if (!Network) return;
    let active = true;
    void Network.getNetworkStateAsync()
      .then((next) => {
        if (active) setState(next);
      })
      .catch(() => {
        // No reading yet: treat as online rather than flashing the banner.
      });
    const subscription = Network.addNetworkStateListener((next) => setState(next));
    return () => {
      active = false;
      subscription.remove();
    };
  }, [Network]);

  return state;
}
