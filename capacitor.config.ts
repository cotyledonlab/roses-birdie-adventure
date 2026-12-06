import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.cotyledonlab.rosesbirdieadventure',
  appName: "Rose's Birdie Adventure",
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  ios: {
    contentInset: 'never',
    allowsLinkPreview: false,
    scrollEnabled: false,
  },
  android: {
    backgroundColor: '#87CEEB',
    allowMixedContent: false,
  },
};

export default config;
