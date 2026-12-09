// Shared icon *names* only. This module must stay free of React Native and
// lucide-react-native imports: admin-web consumes it through the `@mobile` alias and
// type-checks and bundles it with DOM-targeted settings, so any RN import here breaks
// the admin-web build. The icon components themselves live in `extra-icons.ts`.

export const EXTRA_ICON_NAMES = [
  'sparkles', 'flame', 'refrigerator', 'shirt', 'sun', 'paintbrush',
  'hammer', 'wrench', 'droplets', 'leaf', 'bug', 'zap', 'sofa', 'trash', 'ruler', 'shield',
] as const;

/** Extra icon name type - re-exported for use by admin-web via @mobile alias */
export type ExtraIconName = (typeof EXTRA_ICON_NAMES)[number];
