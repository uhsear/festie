import { Link, type LinkProps } from '@tanstack/react-router';
import { ArrowLeft } from 'lucide-react';
import { buttonClasses } from './Button';

/** The way back above the title of a page that has no tab of its own. `children` names the place: "Back to picks". */
export default function BackLink({ to, children }: { to: LinkProps['to']; children: string }) {
  return (
    <Link to={to} className={buttonClasses({ variant: 'quiet', hasIcon: true, className: 'mb-4 self-start no-underline' })}>
      <ArrowLeft aria-hidden="true" />
      {children}
    </Link>
  );
}
