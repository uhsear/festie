import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { ArrowLeft } from 'lucide-react';
import { fetchAdminEnv } from '@festie/shared/services/festivalAdmin';
import { cn } from '../../lib/utils';

interface AdminLayoutProps {
  title: string;
  description?: string;
  onTabChange: (tab: string) => void;
  activeTab: string;
  tabs: Array<{ id: string; label: string; icon?: React.ReactNode }>;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Admin panel layout with tabs and navigation
 */
export default function AdminLayout({ title, description, onTabChange, activeTab, tabs, headerAction, children }: AdminLayoutProps) {
  const navigate = useNavigate();
  const [envLabel, setEnvLabel] = useState<string | null>(null);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  // Arrow keys on the phone select only preview a section; Enter or blur applies it.
  const arrowed = useRef(false);
  const [pendingTab, setPendingTab] = useState(activeTab);
  const activeLabel = tabs.find((t) => t.id === activeTab)?.label ?? '';

  useEffect(() => {
    setPendingTab(activeTab);
    // The pathname never changes between sections, so move focus to the section heading ourselves.
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [activeTab]);

  const commitPending = () => {
    arrowed.current = false;
    if (pendingTab !== activeTab) onTabChange(pendingTab);
  };

  useEffect(() => {
    fetchAdminEnv()
      .then((env) => setEnvLabel(env.label))
      .catch((err) => console.warn('Could not load the environment label', err));
  }, []);

  return (
    <div className="flex flex-col min-h-full bg-bg-primary">
      {envLabel && (
        <div role="status" className="bg-accent-amber text-[var(--text-on-light-accent)] text-sm font-semibold text-center py-1">
          {envLabel} environment. Changes here do not reach festie.us.
        </div>
      )}
      {/* Top bar. -top-4 cancels the scroller's py-4 so no content shows above it once stuck. */}
      <div className="sticky -top-4 z-30 border-b border-glass-border bg-bg-card/80 backdrop-blur-xl">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-4 md:px-6">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => navigate({ to: '/cards' })}
              className="inline-flex items-center justify-center min-h-11 min-w-11 rounded-md text-text-secondary hover:text-text-primary transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
              aria-label="Back to app"
            >
              <ArrowLeft className="w-5 h-5" aria-hidden="true" />
            </button>
            <div>
              <h1 className="type-heading text-text-primary">{title}</h1>
              {description && <p className="hidden md:block text-xs text-text-muted mt-0.5">{description}</p>}
            </div>
          </div>
          {headerAction}
        </div>

        {/* Phone section picker: a native select fits any width and names the current section. */}
        <div className="admin-mobile-only border-t border-glass-border px-4 py-2">
          <label htmlFor="admin-section" className="sr-only">
            Admin section
          </label>
          <select
            id="admin-section"
            value={pendingTab}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') arrowed.current = true;
              else if (e.key === 'Enter') commitPending();
            }}
            onChange={(e) => {
              setPendingTab(e.target.value);
              if (!arrowed.current) onTabChange(e.target.value);
            }}
            onBlur={commitPending}
            className="w-full min-h-11 rounded-md border border-border-input bg-bg-primary px-3 text-base text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
          >
            {tabs.map((tab) => (
              <option key={tab.id} value={tab.id}>
                {tab.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex flex-1">
        {/* Desktop sidebar */}
        <nav
          aria-label="Admin sections"
          className="admin-desktop-sidebar sticky top-16 self-start max-h-[calc(100vh-4rem)] overflow-y-auto border-r border-glass-border bg-bg-card/40"
        >
          <div className="p-4 space-y-1">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                aria-current={activeTab === tab.id ? 'page' : undefined}
                className={cn(
                  'flex w-full items-center gap-2 text-left px-3 py-2.5 min-h-11 rounded-xl transition-colors',
                  'font-medium text-sm [&_svg]:w-4 [&_svg]:h-4 [&_svg]:flex-shrink-0',
                  activeTab === tab.id
                    ? 'bg-accent-aqua text-[var(--text-on-light-accent)]'
                    : 'text-text-secondary hover:text-text-primary hover:bg-bg-primary/20',
                )}
              >
                {tab.icon && (
                  <span className="inline-flex" aria-hidden="true">
                    {tab.icon}
                  </span>
                )}
                {tab.label}
              </button>
            ))}
          </div>
        </nav>

        {/* Content area — <section> rather than <main> because AppShell's
            #main-content is already the page's <main>. Using two main
            landmarks violates `landmark-no-duplicate-main`. */}
        <section className="flex-1 min-w-0" aria-label="Admin content">
          <p aria-live="polite" className="sr-only">
            {activeLabel && `${activeLabel} section`}
          </p>
          <div className="px-4 py-6 md:px-6 max-w-6xl mx-auto">
            <h2 ref={headingRef} tabIndex={-1} data-focus-sink className="type-heading text-text-primary mb-4">
              {activeLabel}
            </h2>
            {children}
          </div>
        </section>
      </div>
    </div>
  );
}
