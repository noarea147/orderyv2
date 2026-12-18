/** Jest + React Native Testing Library smoke tests (jest-expo preset). */
module.exports = {
  // Absolute path: Jest's preset lookup does not climb to the hoisted root node_modules on Windows.
  preset: require.resolve('jest-expo/jest-preset'),
  roots: ['<rootDir>/test'],
  setupFiles: ['<rootDir>/test/setup.ts'],
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|react-native-maps|supercluster|kdbush|@ordery/.*|i18next|react-i18next))',
  ],
};
