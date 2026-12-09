import {
  Bug, Droplets, Flame, Hammer, Leaf, Paintbrush, Refrigerator, Ruler, Shield,
  Shirt, Sofa, Sparkles, Sun, Trash2, Wrench, Zap, type LucideIcon,
} from 'lucide-react-native';

import { EXTRA_ICON_NAMES, type ExtraIconName } from './extra-icon-names';

// Names live in `extra-icon-names.ts` so admin-web can read the list without pulling in
// lucide-react-native, which does not exist in its DOM bundle. Re-exported here so the
// app keeps importing everything from one module.
export { EXTRA_ICON_NAMES };
export type { ExtraIconName };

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

export const extraIcon = (name?: string): LucideIcon =>
  EXTRA_ICONS[name as ExtraIconName] ?? Sparkles;

// serviceIcon() for S3 can reuse the same map.
export const serviceIcon = extraIcon;
