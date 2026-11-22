import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import IconButton from './ui/IconButton';
import Button from './ui/Button';
import { SegmentedControl } from './ui/Surfaces';
import { COLORS, ELEVATION, RADIUS, SPACE, TYPE } from '../theme';
import { useI18n } from '../i18n';
import { legalSections } from '../data/legal';

// The Terms of Service and Privacy Policy in a window over the sign-up form,
// in the app's language. `doc` ('terms' or 'privacy') opens it on that one, and
// a switch moves between the two; null keeps it closed. "I agree" ticks the
// sign-up box through onAccept; closing it any other way leaves the box as is.
export default function LegalModal({ doc, onClose, onAccept }) {
  const { t, language } = useI18n();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [shown, setShown] = useState(doc ?? 'terms');
  useEffect(() => { if (doc) setShown(doc); }, [doc]);
  const sections = legalSections(shown, language);

  return (
    <Modal visible={Boolean(doc)} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.overlay, { paddingTop: insets.top + SPACE.lg, paddingBottom: insets.bottom + SPACE.lg }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} />
        <View style={[styles.card, { maxHeight: height - insets.top - insets.bottom - SPACE.lg * 2 }]} accessibilityViewIsModal>
          <View style={styles.header}>
            <View style={styles.titleBlock}>
              <Text style={TYPE.heading} accessibilityRole="header">{t(shown === 'privacy' ? 'legal.privacy' : 'legal.terms')}</Text>
            </View>
            <IconButton icon="close" label={t('common.close')} tone="quiet" raised={false} size={40} iconSize={22} onPress={onClose} />
          </View>
          <SegmentedControl
            value={shown}
            onChange={setShown}
            style={styles.switcher}
            options={[{ value: 'terms', label: t('legal.termsShort') }, { value: 'privacy', label: t('legal.privacyShort') }]}
          />

          <ScrollView key={shown} style={styles.body} contentContainerStyle={styles.bodyContent}>
            {sections.map((section) => (
              <View key={section.heading} style={styles.section}>
                <Text style={[TYPE.subheading, styles.heading]} accessibilityRole="header">{section.heading}</Text>
                {(section.body ?? []).map((paragraph) => <Text key={paragraph} style={[TYPE.body, styles.paragraph]}>{paragraph}</Text>)}
                {(section.bullets ?? []).map((item) => (
                  <View key={item} style={styles.bullet}>
                    <View style={styles.dot} />
                    <Text style={[TYPE.body, styles.bulletText]}>{item}</Text>
                  </View>
                ))}
                {section.after ? <Text style={[TYPE.body, styles.paragraph, styles.after]}>{section.after}</Text> : null}
              </View>
            ))}
          </ScrollView>

          <View style={styles.footer}>
            {onAccept && <Button label={t('legal.accept')} variant="brand" size="md" onPress={() => { onAccept(); onClose(); }} />}
            <Button label={t('common.close')} variant="outline" size="md" onPress={onClose} style={onAccept ? styles.secondary : null} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: SPACE.lg, backgroundColor: 'rgba(0, 0, 0, 0.45)' },
  card: {
    width: '100%', maxWidth: 640, backgroundColor: COLORS.surface, borderRadius: RADIUS.card,
    overflow: 'hidden', ...ELEVATION.floating,
  },
  header: { flexDirection: 'row', alignItems: 'center', paddingTop: SPACE.lg, paddingLeft: SPACE.lg, paddingRight: SPACE.md },
  titleBlock: { flex: 1, marginRight: SPACE.sm },
  switcher: { marginHorizontal: SPACE.lg, marginTop: SPACE.md, marginBottom: SPACE.sm },
  body: { flexShrink: 1, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: COLORS.line },
  bodyContent: { paddingHorizontal: SPACE.lg, paddingTop: SPACE.lg },
  section: { marginBottom: SPACE.xl },
  heading: { marginBottom: SPACE.sm },
  paragraph: { color: COLORS.inkSecondary, marginBottom: SPACE.sm },
  after: { marginTop: SPACE.xs },
  bullet: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: SPACE.sm },
  dot: { width: 6, height: 6, borderRadius: RADIUS.pill, backgroundColor: COLORS.brand, marginTop: 8, marginRight: SPACE.md },
  bulletText: { flex: 1, color: COLORS.inkSecondary },
  footer: { padding: SPACE.lg },
  secondary: { marginTop: SPACE.sm },
});
