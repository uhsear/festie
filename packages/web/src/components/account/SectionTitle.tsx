import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

/** The h3 of an account section: a 16px icon and the title. */
export default function SectionTitle({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <h3 className="text-sm font-semibold text-text-secondary flex items-center gap-2">
      <Icon className="w-4 h-4" aria-hidden="true" />
      {children}
    </h3>
  );
}
