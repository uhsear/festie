import { createElement, type ComponentType } from 'react';
import { AlertTriangle, Clock, Gift, Home, MapPin, Zap, type LucideIcon } from 'lucide-react';
import type { ConceptIconKey } from '@festie/shared/constants';
import type { FestieIconName } from '@festie/shared/brand';
import FestieIcon from '../components/ui/FestieIcon';

interface ConceptIconProps {
  className?: string;
  'aria-hidden'?: boolean | 'true';
  /** The solid cut of an icon that Festie draws. The flag of a meeting point is solid when its place is set, and a line when it is not set or past. */
  solid?: boolean;
}
type ConceptIcon = ComponentType<ConceptIconProps>;

// FestieIcon is always hidden from screen readers, so it needs no aria-hidden from the caller.
const drawn = (name: FestieIconName): ConceptIcon => ({ className, solid }) => createElement(FestieIcon, { name, className, solid });
// Lucide has no solid cut and would pass the prop to the svg element, where React logs an error.
const lucide = (Icon: LucideIcon): ConceptIcon => ({ solid: _solid, ...props }) => createElement(Icon, props);

/** Icon for each named concept in COPY, Lucide except the two that Festie draws. One icon per concept, on web and mobile. */
export const CONCEPT_ICON: Record<ConceptIconKey, ConceptIcon> = {
  nowNext: lucide(Zap),
  jumpToNow: lucide(Clock),
  picks: drawn('picks'),
  wrap: lucide(Gift),
  find: lucide(MapPin),
  homeBase: lucide(Home),
  meetUp: drawn('meet'),
  emergencySpot: lucide(AlertTriangle),
};

/**
 * The sign of every other meaning. Import one from here, so a meaning has one sign on every screen.
 * Each name is its own export, so a page loads only the signs it draws. The phone draws the same shapes with
 * <Sign name="arrow-up"> (packages/shared/src/brand/signs.ts), and signs.test.ts there compares the two.
 * A clash, the picks and a meeting point are a FestieIcon. That flag means nothing else but an arrival or done.
 */
export {
  ArrowUp as GuideMeSign,
  Footprints as WalkSign,
  Clock as TimeSign,
  LocateFixed as WhereAmISign,
  X as CloseSign,
  Trash2 as DeleteSign,
  Check as DoneSign,
  CircleAlert as FailedSign,
  TriangleAlert as WarningSign,
  CloudOff as OfflineSign,
  Bell as AlertsSign,
  Search as SearchSign,
  SlidersHorizontal as FiltersSign,
  Share2 as ShareSign,
  ExternalLink as LeavesFestieSign,
  // People and account
  House as HomeBaseSign,
  Flashlight as BeaconSign,
  Vote as PollSign,
  Repeat as EveryDaySign,
  Coffee as BreakSign,
  Hourglass as RunningLateSign,
  LifeBuoy as LostSign,
  Car as RideSign,
  Scale as SplitUnevenlySign,
  Crown as OwnerSign,
  Ban as BlockedSign,
  Smartphone as PhoneSign,
  Monitor as ComputerSign,
  Globe as PublicPageSign,
  Link as LinkSign,
  History as HistorySign,
  // Organizer and admin
  LayoutDashboard as DashboardSign,
  Tent as FestivalSign,
  User as UserSign,
  Users as CrewsSign,
  ScrollText as AuditLogSign,
  ChartColumn as AnalyticsSign,
  Building2 as OrganizationSign,
  Music as ArtistSign,
  UserCheck as ArtistReviewSign,
  MessageSquareWarning as ReportSign,
  Send as PublishRequestSign,
  Upload as ImportSign,
  Eye as PreviewSign,
} from 'lucide-react';
