import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';

/**
 * Can a native map be rendered? On Android the Google Maps SDK throws (and closes the app) when the
 * build has no API key, so builds made without `GOOGLE_MAPS_ANDROID_API_KEY` fall back to lists.
 * Expo Go ships its own key; iOS uses Apple Maps.
 */
export function nativeMapsAvailable(): boolean {
  if (Platform.OS !== 'android') return true;
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return true;
  return (Constants.expoConfig?.extra as { androidMaps?: boolean } | undefined)?.androidMaps === true;
}
