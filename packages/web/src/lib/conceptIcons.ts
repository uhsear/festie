import { createElement, type ComponentType } from 'react';
import { AlertTriangle, Clock, Gift, Home, ListChecks, MapPin, Zap } from 'lucide-react';
import type { ConceptIconKey } from '@festie/shared/constants';
import FestieIcon from '../components/ui/FestieIcon';

type ConceptIcon = ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }>;

// FestieIcon is always hidden from screen readers, so it needs no aria-hidden from the caller.
const MeetFlag: ConceptIcon = ({ className }) => createElement(FestieIcon, { name: 'meet', className });

/** Icon for each named concept in COPY, Lucide except the drawn meeting flag. One icon per concept, on web and mobile. */
export const CONCEPT_ICON: Record<ConceptIconKey, ConceptIcon> = {
  nowNext: Zap,
  jumpToNow: Clock,
  picks: ListChecks,
  wrap: Gift,
  find: MapPin,
  homeBase: Home,
  meetUp: MeetFlag,
  emergencySpot: AlertTriangle,
};
