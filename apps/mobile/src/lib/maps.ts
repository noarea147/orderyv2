import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';

/**
 * Can the existing react-native-maps renderer be used? Android builds without a Google key use the
 * separate MapLibre fallback in VenueMap. Expo Go ships its own key; iOS uses Apple Maps.
 */
export function nativeMapsAvailable(): boolean {
  if (Platform.OS !== 'android') return true;
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return true;
  return (Constants.expoConfig?.extra as { androidMaps?: boolean } | undefined)?.androidMaps === true;
}
