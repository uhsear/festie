import { useNavigate } from '@tanstack/react-router';
import { COPY } from '@festie/shared/constants';
import EmptyState from '../components/ui/EmptyState';

/** Rendered for unknown URLs. SubHeader hides itself on unknown paths, so no schedule controls sit above this. */
export default function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <div data-testid="not-found">
      <EmptyState
        page
        illustration="notFound"
        headingLevel={1}
        title={COPY.notFound.title}
        description={COPY.notFound.description}
        cta={{ label: COPY.notFound.cta, onClick: () => void navigate({ to: '/' }) }}
        // No side padding: at 200 % text it left no room for the longest word of the button.
        className="min-h-[320px] px-0 py-12"
      />
    </div>
  );
}
