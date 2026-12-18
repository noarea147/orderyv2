import { APP_NAME } from '@ordery/shared/constants';
import { Image } from 'react-native';

// Metro requires a static path to bundle local images.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const logo = require('../../assets/logo.png');

export function BrandLogo({ size }: { size: number }) {
  return (
    <Image
      source={logo}
      accessibilityLabel={APP_NAME}
      style={{ width: size, height: size }}
      resizeMode="contain"
    />
  );
}
