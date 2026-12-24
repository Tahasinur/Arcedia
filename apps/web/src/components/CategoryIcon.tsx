import {
  Box,
  Code2,
  LayoutPanelTop,
  Map,
  Music,
  Palette,
  Puzzle,
  UserRound,
  type LucideIcon,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  puzzle: Puzzle,
  map: Map,
  user: UserRound,
  palette: Palette,
  box: Box,
  music: Music,
  layout: LayoutPanelTop,
  code: Code2,
};

export function CategoryIcon({ name, className }: { name: string; className?: string }) {
  const Icon = ICONS[name] ?? Puzzle;
  return <Icon className={className} aria-hidden />;
}
