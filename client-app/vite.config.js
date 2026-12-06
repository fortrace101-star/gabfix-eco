import { getViteConfig } from 'expo/metro-config';

export default getViteConfig({
  // Expo 58+ uses Vite for web builds
  // Skip optimizing react-native to avoid Flow type parsing errors
  optimizeDeps: {
    exclude: ['react-native'],
  },
});
