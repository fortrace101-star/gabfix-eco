import {
  Bug, Droplets, Flame, Hammer, Leaf, Paintbrush, Refrigerator, Ruler, Shield,
  Shirt, Sofa, Sparkles, Sun, Trash2, Wrench, Zap, type LucideIcon,
} from 'lucide-react-native';

/** Extra icon name type - re-exported for use by admin-web via @mobile alias */
export type ExtraIconName =
  | 'sparkles' | 'flame' | 'refrigerator' | 'shirt' | 'sun' | 'paintbrush'
  | 'hammer' | 'wrench' | 'droplets' | 'leaf' | 'bug' | 'zap' | 'sofa' | 'trash' | 'ruler' | 'shield'; // eslint-disable-line @typescript-eslint/no-unused-vars

export const EXTRA_ICONS: Record<ExtraIconName, LucideIcon> = {
  sparkles: Sparkles,
  flame: Flame,
  refrigerator: Refrigerator,
  shirt: Shirt,
  sun: Sun,
  paintbrush: Paintbrush,
  hammer: Hammer,
  wrench: Wrench,
  droplets: Droplets,
  leaf: Leaf,
  bug: Bug,
  zap: Zap,
  sofa: Sofa,
  trash: Trash2,
  ruler: Ruler,
  shield: Shield,
};

export const EXTRA_ICON_NAMES = Object.keys(EXTRA_ICONS) as ExtraIconName[];

export const extraIcon = (name?: string): LucideIcon =>
  EXTRA_ICONS[name as ExtraIconName] ?? Sparkles;

// serviceIcon() for S3 can reuse the same map.
export const serviceIcon = extraIcon;
