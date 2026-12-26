import { View, Text } from 'react-native';
import AppPressable from '../../AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { isHttpsUrl, SITEPLAN_CORNER_COUNT, type farMapPoints, type MapSiteplan, type Vertex } from '@festie/shared/utils';
import SectionLabel from '../../SectionLabel';
import { LabeledTextInput } from '..';
import { useTokens } from '../../../hooks/useTokens';
import CoordinateField from './CoordinateField';
import FarPointNote from './FarPointNote';
import { useStyles } from './styles';

// Discrete opacity steps for the site-plan overlay. React Native has no
// `<input type=range>` and Festie ships no slider native module, so the editor
// offers preset chips (pure JS, OTA-safe) instead of a continuous slider — the
// default (SITEPLAN_DEFAULT_OPACITY = 0.6) is one of the stops.
const SITEPLAN_OPACITY_PRESETS = [0.3, 0.45, 0.6, 0.75, 0.9] as const;

interface SitePlanSectionProps {
  applyCoordinate: (coord: { latitude: number; longitude: number }) => void;
  applySiteplanCorners: () => void;
  cancelSiteplanCorners: () => void;
  committedSiteplan: MapSiteplan | null;
  draftCorners: Vertex[];
  /** The first corner in progress that lies far from the site. */
  farCorner: ReturnType<typeof farMapPoints>['draft'];
  onSwapCorner: (index: number, coord: Vertex) => void;
  isPlacingSiteplan: boolean;
  onSiteplanOpacityChange: (v: number) => void;
  onSiteplanUrlChange: (v: string) => void;
  pickAndUploadSiteplan: () => Promise<void>;
  removeSiteplanOverlay: () => void;
  siteplanOpacity: number;
  siteplanUrl: string;
  startSiteplanCorners: () => void;
  undoCorner: () => void;
  uploadNote: { text: string; error: boolean; } | null;
  uploading: boolean;
}

export default function SitePlanSection({
  applyCoordinate,
  applySiteplanCorners,
  cancelSiteplanCorners,
  committedSiteplan,
  draftCorners,
  farCorner,
  onSwapCorner,
  isPlacingSiteplan,
  onSiteplanOpacityChange,
  onSiteplanUrlChange,
  pickAndUploadSiteplan,
  removeSiteplanOverlay,
  siteplanOpacity,
  siteplanUrl,
  startSiteplanCorners,
  undoCorner,
  uploadNote,
  uploading,
}: SitePlanSectionProps) {
  const styles = useStyles();
  const t = useTokens();
  // Waiting corners block Save, so the way back to their Cancel button stays open without a valid link.
  const startBlocked = !isHttpsUrl(siteplanUrl) && draftCorners.length === 0;
  return (
    <>
      <SectionLabel>Site plan overlay</SectionLabel>
      <View style={styles.card}>
        <Text style={styles.emptyHint}>
          Upload the organizer’s site-plan image (PNG, JPEG or WebP, up to 10 MB), or paste an https link. Then mark
          the four corners: top-left, top-right, bottom-right, bottom-left. Got a PDF? Save the page as a PNG first.
        </Text>
        <AppPressable
          onPress={() => void pickAndUploadSiteplan()}
          disabled={uploading}
          style={[styles.armBtn, styles.zoneStartBtn, uploading ? styles.btnDisabled : null]}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Upload a site-plan image"
        >
          <Text style={styles.armBtnText}>{uploading ? 'Uploading…' : 'Upload image'}</Text>
        </AppPressable>
        {uploadNote ? (
          <Text style={uploadNote.error ? styles.formError : styles.emptyHint} accessibilityLiveRegion="polite">
            {uploadNote.text}
          </Text>
        ) : null}
        <LabeledTextInput
          label="Site-plan image URL"
          value={siteplanUrl}
          onChangeText={onSiteplanUrlChange}
          placeholder="https://…/site-plan.png"
          keyboardType="url"
          autoCapitalize="none"
          maxLength={2048}
          error={
            siteplanUrl.trim() !== '' && !isHttpsUrl(siteplanUrl) ? 'Image link must start with https://' : null
          }
        />

        {isPlacingSiteplan ? (
          <View style={styles.zoneControls}>
            <Text style={styles.zonePointCount}>
              {draftCorners.length}/{SITEPLAN_CORNER_COUNT} corners
            </Text>
            <AppPressable
              onPress={undoCorner}
              disabled={draftCorners.length === 0}
              style={[styles.zoneBtn, draftCorners.length === 0 ? styles.btnDisabled : null]}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Undo last corner"
            >
              <Text style={styles.zoneBtnText}>Undo</Text>
            </AppPressable>
            <AppPressable
              onPress={applySiteplanCorners}
              disabled={draftCorners.length !== SITEPLAN_CORNER_COUNT || !isHttpsUrl(siteplanUrl)}
              style={[
                styles.zoneBtnPrimary,
                draftCorners.length !== SITEPLAN_CORNER_COUNT || !isHttpsUrl(siteplanUrl)
                  ? styles.zoneBtnPrimaryDisabled
                  : null,
              ]}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Apply the four corners"
            >
              <Text
                style={[
                  styles.zoneBtnPrimaryText,
                  draftCorners.length !== SITEPLAN_CORNER_COUNT || !isHttpsUrl(siteplanUrl)
                    ? styles.zoneBtnPrimaryTextDisabled
                    : null,
                ]}
              >
                Apply
              </Text>
            </AppPressable>
            <AppPressable
              onPress={cancelSiteplanCorners}
              style={styles.zoneBtnDanger}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Cancel placing corners"
            >
              <Text style={styles.zoneBtnDangerText}>Cancel</Text>
            </AppPressable>
          </View>
        ) : (
          <AppPressable
            onPress={startSiteplanCorners}
            disabled={startBlocked}
            style={[styles.armBtn, styles.zoneStartBtn, startBlocked ? styles.btnDisabled : null]}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={committedSiteplan ? 'Re-place site-plan corners' : 'Set site-plan corners'}
          >
            <Text style={styles.armBtnText}>{committedSiteplan ? 'Re-place corners' : 'Set corners'}</Text>
          </AppPressable>
        )}
        {isPlacingSiteplan ? <FarPointNote far={farCorner} onSwap={(coord) => onSwapCorner(farCorner!.index, coord)} /> : null}
        {isPlacingSiteplan && draftCorners.length < SITEPLAN_CORNER_COUNT ? (
          <CoordinateField label="Add corner by coordinates" onApply={applyCoordinate} />
        ) : null}

        {/* Opacity presets — only meaningful once an overlay is committed. */}
        {committedSiteplan ? (
          <View style={styles.opacityBlock}>
            <Text style={styles.zonePointCount}>Opacity: {Math.round(siteplanOpacity * 100)}%</Text>
            <View style={styles.palette}>
              {SITEPLAN_OPACITY_PRESETS.map((op) => {
                const selected = Math.round(siteplanOpacity * 100) === Math.round(op * 100);
                return (
                  <AppPressable
                    key={op}
                    onPress={() => onSiteplanOpacityChange(op)}
                    style={[styles.opacityChip, selected ? styles.opacityChipOn : null]}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`Set overlay opacity to ${Math.round(op * 100)} percent`}
                  >
                    <Text style={[styles.opacityChipText, selected ? styles.opacityChipTextOn : null]}>
                      {Math.round(op * 100)}%
                    </Text>
                  </AppPressable>
                );
              })}
            </View>
          </View>
        ) : null}

        {committedSiteplan ? (
          <View style={styles.placedList}>
            <View style={styles.placedRow}>
              <Text style={styles.placedLabel} numberOfLines={1}>
                Overlay set ({SITEPLAN_CORNER_COUNT} corners)
              </Text>
              <AppPressable
                onPress={removeSiteplanOverlay}
                style={styles.miniBtn}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Remove site-plan overlay"
              >
                <Ionicons name="close" size={t.iconSize.sm} color={t.colors.accent.coral} />
              </AppPressable>
            </View>
          </View>
        ) : null}
      </View>
    </>
  );
}
