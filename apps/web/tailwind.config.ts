import preset from '@ordery/ui/tailwind-preset';
import type { Config } from 'tailwindcss';

const config: Config = {
  presets: [preset as Partial<Config>],
  content: ['./src/**/*.{ts,tsx}', '../../packages/ui/src/**/*.{ts,tsx}'],
};

export default config;
