import { useEffect, useState } from 'react';
import {
  getNativeCapabilities,
  isNativeTauri,
  type NativeCapabilities,
} from '../utils/tauriBridge';

const DEFAULT_CAPABILITIES: NativeCapabilities = {
  downloads: true,
  zoom: true,
  incognito: true,
  childWebviews: true,
};

export function useNativeCapabilities(): NativeCapabilities {
  const [capabilities, setCapabilities] = useState<NativeCapabilities>(DEFAULT_CAPABILITIES);

  useEffect(() => {
    if (!isNativeTauri()) return;
    let cancelled = false;
    void getNativeCapabilities().then((caps) => {
      if (!cancelled && caps) setCapabilities(caps);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return capabilities;
}
