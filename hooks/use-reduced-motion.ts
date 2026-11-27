import * as Device from 'expo-device';
import { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

const LOW_MEMORY_THRESHOLD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
const LOW_END_YEAR_CLASS = 2018;

/**
 * Checks whether the current device is considered low-resource based on
 * total RAM or device year class.
 */
export function isLowResourceDevice(): boolean {
  if (typeof Device.totalMemory === 'number' && Device.totalMemory > 0 && Device.totalMemory <= LOW_MEMORY_THRESHOLD_BYTES) {
    return true;
  }
  if (typeof Device.deviceYearClass === 'number' && Device.deviceYearClass <= LOW_END_YEAR_CLASS) {
    return true;
  }
  return false;
}

/**
 * Returns true when animations should be skipped/degraded:
 * - OS "Reduce Motion" accessibility setting is enabled, or
 * - Device hardware falls under low-resource thresholds.
 */
export function useReducedMotion(): boolean {
  const [osReduceMotion, setOsReduceMotion] = useState(false);
  const lowResource = useMemo(() => isLowResourceDevice(), []);

  useEffect(() => {
    let active = true;

    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) setOsReduceMotion(Boolean(enabled));
      })
      .catch(() => {
        // Ignore on platforms where AccessibilityInfo is unavailable
      });

    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      setOsReduceMotion(Boolean(enabled));
    });

    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  return osReduceMotion || lowResource;
}
