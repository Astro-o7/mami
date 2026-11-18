import type { CapacitorConfig } from '@capacitor/cli';

// Development with live reload: point the native app at the Vite dev server on your computer
// instead of the built files, e.g.
//   npm run dev                                   (prints http://192.168.1.20:5173)
//   MAMI_DEV_URL=http://192.168.1.20:5173 npx cap sync ios   (then build once in Xcode)
// Every web change then shows on the phone at once, without a new native build. Leave it unset
// for real builds (CI never sets it).
const dev = process.env.MAMI_DEV_URL;

const config: CapacitorConfig = {
  appId: 'app.mami.ski',
  appName: 'Mami',
  webDir: 'dist',
  backgroundColor: '#0A1631',
  // the page handles the notch and home bar itself (env(safe-area-inset-*)); only its inner
  // screens scroll, so the whole page doesn't bounce
  ios: { contentInset: 'never', scrollEnabled: false },
  android: { useLegacyBridge: true },
  ...(dev ? { server: { url: dev, cleartext: true } } : {})
};

export default config;
