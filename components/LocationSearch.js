import React, { useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Divider } from './ui/Surfaces';
import IconButton from './ui/IconButton';
import { COLORS, ELEVATION, HIT_SLOP, RADIUS, SPACE, TYPE } from '../theme';
import { tapFeedback } from '../utils/feedback';
import { useI18n } from '../i18n';
import useKeyboardHeight from '../hooks/useKeyboardHeight';

// One icon per map category (utils/placeCategories.js), so a result looks like
// its dot on the map.
const CATEGORY_ICONS = {
  road: 'road-variant', food: 'silverware-fork-knife', shopping: 'shopping-outline', education: 'school-outline',
  health: 'hospital-box-outline', worship: 'church', government: 'office-building-outline', transport: 'bus',
  leisure: 'tree-outline', lodging: 'bed-outline', landmark: 'star-outline', services: 'store-outline', area: 'home-group',
};
// The dropdown never shrinks below this, even with the keyboard up.
const MIN_LIST_HEIGHT = 120;
// A stop row: its height, and where its marker and text start.
const STOP_HEIGHT = 48;
const MARK_SIZE = 12;
const MARK_LEFT = SPACE.sm;
const STOP_TEXT_INSET = MARK_LEFT + MARK_SIZE + SPACE.md;

function placeCategory(place) {
  if (place.kind === 'road') return 'road';
  return CATEGORY_ICONS[place.category] ? place.category : 'services';
}

function Row({ icon, iconColor = COLORS.inkSecondary, title, subtitle, onPress, accessibilityLabel }) {
  return (
    <Pressable
      onPress={() => {
        tapFeedback();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <MaterialCommunityIcons name={icon} size={22} color={iconColor} style={styles.rowIcon} />
      <View style={styles.rowText}>
        <Text style={TYPE.bodyStrong} numberOfLines={1}>{title}</Text>
        {subtitle ? <Text style={TYPE.caption} numberOfLines={1}>{subtitle}</Text> : null}
      </View>
    </Pressable>
  );
}

// A stop in the card: the one being searched is a text field, the other a
// row that opens (or switches) the search to it.
function StopField({ endpoint, place, typing, highlighted, query, onQueryChange, onActivate, onClear }) {
  const { t } = useI18n();
  const isPickup = endpoint === 'pickup';
  const mark = <View style={isPickup ? styles.pickupMark : styles.dropoffMark} />;
  if (!typing) {
    return (
      <Pressable
        onPress={onActivate}
        accessibilityRole="button"
        accessibilityLabel={t(isPickup ? 'search.editPickup' : 'search.editDestination', { name: place?.name ?? t('search.notSet') })}
        style={({ pressed }) => [styles.stop, highlighted && styles.stopHighlighted, pressed && styles.rowPressed]}
      >
        {mark}
        <Text style={[TYPE.bodyStrong, styles.stopText, !place && styles.placeholder]} numberOfLines={1}>
          {place?.name ?? t(isPickup ? 'search.pickupPlaceholder' : 'search.destinationPlaceholder')}
        </Text>
      </Pressable>
    );
  }
  return (
    <View style={[styles.stop, styles.stopHighlighted]}>
      {mark}
      <TextInput
        style={[TYPE.bodyStrong, styles.stopText, styles.input]}
        value={query}
        onChangeText={onQueryChange}
        placeholder={t(isPickup ? 'search.pickupPlaceholder' : 'search.destinationPlaceholder')}
        placeholderTextColor={COLORS.inkMuted}
        autoFocus
        autoCorrect={false}
        returnKeyType="search"
        accessibilityLabel={t(isPickup ? 'search.pickupLabel' : 'search.destinationLabel')}
      />
      {query ? (
        <Pressable onPress={onClear} hitSlop={HIT_SLOP} accessibilityRole="button" accessibilityLabel={t('search.clear')}>
          <MaterialCommunityIcons name="close-circle" size={20} color={COLORS.inkMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}

// The booking map's top card: pickup and destination, the way Waze and
// JoyRide show them. Tapping a stop turns it into a search field, and the
// offline results drop down under the card while the map stays in view.
// It only reports choices; the screen decides what a selection does.
// `children` (shortcuts, the fare line) shows below the stops when no search
// is open.
export default function LocationSearch({
  onBack,
  backLabel,
  activeEndpoint,
  highlight,
  pickup,
  destination,
  query,
  results,
  onQueryChange,
  onSelect,
  onOpen,
  onUseCurrentLocation,
  onChooseOnMap,
  children,
  style,
}) {
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const { height: windowHeight } = useWindowDimensions();
  const { t } = useI18n();
  const listRef = useRef(null);
  const [listTop, setListTop] = useState(null);
  const searching = activeEndpoint !== null && activeEndpoint !== undefined;
  const hasQuery = query.trim() !== '';
  const actions = hasQuery ? [] : [
    ...(activeEndpoint === 'pickup' ? [{ id: 'gps', icon: 'crosshairs-gps', title: t('search.useLocation'), onPress: onUseCurrentLocation }] : []),
    { id: 'map', icon: 'map-marker-radius-outline', title: t('search.chooseOnMap'), subtitle: t('search.chooseOnMapHint'), onPress: onChooseOnMap },
  ];
  // The dropdown ends above the keyboard (or the navigation bar).
  const maxListHeight = listTop === null ? 320
    : Math.max(MIN_LIST_HEIGHT, windowHeight - listTop - (keyboardHeight || insets.bottom) - SPACE.lg);

  const field = (endpoint, place) => (
    <StopField endpoint={endpoint} place={place} typing={activeEndpoint === endpoint} highlighted={highlight === endpoint}
      query={query} onQueryChange={onQueryChange} onActivate={() => onOpen(endpoint)} onClear={() => onQueryChange('')} />
  );

  return (
    <View style={[styles.card, style]}>
      <View style={styles.header}>
        <IconButton icon="arrow-left" label={backLabel} onPress={onBack} size={40} iconSize={22} raised={false} style={styles.back} />
        <View style={styles.stops}>
          {field('pickup', pickup)}
          <Divider inset={STOP_TEXT_INSET} />
          {field('destination', destination)}
          {/* Dots joining the pickup ring to the destination square. */}
          <View style={styles.connector} pointerEvents="none">
            {[0, 1, 2].map((dot) => <View key={dot} style={styles.connectorDot} />)}
          </View>
        </View>
      </View>

      {searching ? (
        <View ref={listRef} style={styles.dropdown}
          onLayout={() => listRef.current?.measureInWindow((x, y) => setListTop(y))}>
          <FlatList
            style={{ maxHeight: maxListHeight }}
            data={hasQuery ? results : []}
            keyExtractor={(place) => place.id ?? place.name}
            keyboardShouldPersistTaps="handled"
            ItemSeparatorComponent={() => <Divider inset={SPACE.md + 36} />}
            ListHeaderComponent={<>
              {actions.map((action) => (
                <Row key={action.id} icon={action.icon} iconColor={COLORS.brand} title={action.title} subtitle={action.subtitle} onPress={action.onPress} />
              ))}
              {!hasQuery && <Text style={[TYPE.caption, styles.hint]}>{t('search.hint')}</Text>}
              {hasQuery && results.length === 0 && <Text style={[TYPE.body, styles.hint]}>{t('search.noResults')}</Text>}
            </>}
            renderItem={({ item: place }) => {
              const category = placeCategory(place);
              const kind = t(`category.${category}`);
              return (
                <Row
                  icon={CATEGORY_ICONS[category]}
                  title={place.name}
                  subtitle={place.town ? `${kind} · ${place.town}` : kind}
                  onPress={() => onSelect(place)}
                />
              );
            }}
          />
        </View>
      ) : children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface, borderRadius: RADIUS.xl,
    paddingHorizontal: SPACE.md, paddingVertical: SPACE.xs, ...ELEVATION.floating,
  },
  // The back button lines up with the pickup row, like a title bar's.
  header: { flexDirection: 'row', alignItems: 'flex-start' },
  back: { marginLeft: -SPACE.xs, marginTop: (STOP_HEIGHT - 40) / 2 },
  stops: { flex: 1 },
  stop: { flexDirection: 'row', alignItems: 'center', minHeight: STOP_HEIGHT, borderRadius: RADIUS.md, paddingLeft: MARK_LEFT, paddingRight: SPACE.sm },
  stopHighlighted: { backgroundColor: COLORS.brandTint },
  stopText: { flex: 1, marginLeft: SPACE.md },
  input: { paddingVertical: SPACE.sm },
  placeholder: { color: COLORS.inkMuted, fontWeight: '400' },
  pickupMark: { width: MARK_SIZE, height: MARK_SIZE, borderRadius: MARK_SIZE / 2, borderWidth: 3, borderColor: COLORS.brand },
  dropoffMark: { width: MARK_SIZE, height: MARK_SIZE, borderRadius: 3, backgroundColor: COLORS.accent, borderWidth: 2, borderColor: COLORS.accentDark },
  connector: {
    position: 'absolute', left: MARK_LEFT + MARK_SIZE / 2 - 1.5,
    top: STOP_HEIGHT / 2 + MARK_SIZE / 2 + 4, bottom: STOP_HEIGHT / 2 + MARK_SIZE / 2 + 4,
    justifyContent: 'space-between',
  },
  connectorDot: { width: 3, height: 3, borderRadius: 1.5, backgroundColor: COLORS.lineStrong },

  dropdown: { marginTop: SPACE.xs, marginHorizontal: -SPACE.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: COLORS.line },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm },
  rowPressed: { backgroundColor: COLORS.surfaceAlt },
  rowIcon: { width: 36 },
  rowText: { flex: 1 },
  hint: { paddingHorizontal: SPACE.md, paddingVertical: SPACE.md },
});
