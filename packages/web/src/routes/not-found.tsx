import { useNavigate } from '@tanstack/react-router';
import { Compass } from 'lucide-react';
import { COPY } from '@festie/shared/constants';
import EmptyState from '../components/ui/EmptyState';

/** Rendered for unknown URLs. SubHeader hides itself on unknown paths, so no schedule controls sit above this. */
export default function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <div data-testid="not-found">
      <EmptyState
        illustration="notFound"
        icon={<Compass aria-hidden="true" />}
        headingLevel={1}
        title={COPY.notFound.title}
        description={COPY.notFound.description}
        cta={{ label: COPY.notFound.cta, onClick: () => void navigate({ to: '/' }) }}
        className="min-h-[320px] py-12"
      />
    </div>
  );
}
