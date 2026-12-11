import { useTranslation } from 'react-i18next';

import { VenueMapList } from './VenueMapList';
import type { VenueMapProps } from './types';

/** Web build: native maps are not available, show the same venues as a list. */
export function VenueMap({ venues, testID }: VenueMapProps) {
  const { t } = useTranslation();
  return <VenueMapList venues={venues} testID={testID} message={t('mobile.mapUnavailableWeb')} />;
}
