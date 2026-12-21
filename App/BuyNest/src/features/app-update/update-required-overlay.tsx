import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Icon } from '@/components/ui/icon';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { APP_VERSION, dismissUpdateRequired, useUpdateRequired } from '@/services/app-update';

/**
 * Covers the app when the shop no longer serves this version (APP_UPDATE_REQUIRED). Nothing can be ordered with an
 * outdated app, so this says why and how to fix it instead of letting each screen fail on its own.
 */
export function UpdateRequiredOverlay() {
  const theme = useTheme();
  const update = useUpdateRequired();
  if (!update) return null;

  return (
    <View
      style={[StyleSheet.absoluteFill, styles.overlay, { backgroundColor: theme.background }]}
      accessibilityViewIsModal
      importantForAccessibility="yes">
      <View style={[styles.iconCircle, { backgroundColor: theme.primarySoft }]}>
        <Icon name="info" size={36} color="primary" />
      </View>
      <AppText variant="heading" accessibilityRole="header" style={styles.text}>
        Please update DoorKart
      </AppText>
      <AppText color="textSecondary" style={styles.text}>
        This version of the app is out of date. Update DoorKart from where you installed it, then open it again.
      </AppText>
      <AppText variant="caption" color="textSecondary" style={styles.text}>
        {`Your version: ${APP_VERSION ?? 'unknown'}${update.minimumVersion ? ` · Needed: ${update.minimumVersion} or newer` : ''}`}
      </AppText>
      <View style={styles.action}>
        <PrimaryButton title="Try again" variant="secondary" onPress={dismissUpdateRequired} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
    gap: Spacing.three,
    zIndex: 100,
  },
  iconCircle: {
    width: 80,
    height: 80,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { textAlign: 'center' },
  action: { alignSelf: 'stretch' },
});
