import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Icon } from '@/components/ui/icon';
import { Notice } from '@/components/ui/notice';
import { PrimaryButton } from '@/components/ui/primary-button';
import { SectionCard } from '@/components/ui/section-card';
import { Strings } from '@/constants/strings';
import { Radius, Spacing } from '@/constants/theme';
import { showsPinWarning } from '@/features/today/today-model';
import { useTheme } from '@/hooks/use-theme';
import type { TaskPlace } from '@/types/rider';
import { addressLines, mapsLink, phoneLink, whatsAppLink } from '@/utils/links';
import { openLink } from '@/utils/open-link';

/** Who and where, with the buttons to reach them. Used by deliveries and pickups. */
export function PlaceCard({ place }: { place: TaskPlace }) {
  const theme = useTheme();
  const maps = mapsLink(place);
  const hasPin = maps.kind === 'navigate';

  return (
    <SectionCard title={Strings.delivery.customer}>
      <View>
        <AppText variant="heading" selectable>{place.customerName}</AppText>
        <AppText selectable>{addressLines(place).join('\n')}</AppText>
      </View>

      {place.deliveryInstructions ? (
        <View accessible style={[styles.note, { backgroundColor: theme.primarySoft }]}>
          <AppText variant="captionStrong" color="primary">{Strings.delivery.note}</AppText>
          <AppText>{place.deliveryInstructions}</AppText>
        </View>
      ) : null}

      {showsPinWarning(place) ? <Notice tone="warning">{Strings.notices.pinMismatch}</Notice> : null}

      <View style={styles.pair}>
        <View style={styles.half}>
          <PrimaryButton
            title={Strings.common.call}
            variant="secondary"
            accessibilityLabel={`${Strings.common.call} ${place.customerName}`}
            icon={<Icon name="call" size={20} color="primary" />}
            onPress={() => openLink(phoneLink(place.customerPhone))}
          />
        </View>
        <View style={styles.half}>
          <PrimaryButton
            title={Strings.common.whatsApp}
            variant="secondary"
            accessibilityLabel={`${Strings.common.whatsApp} ${place.customerName}`}
            icon={<Icon name="chat" size={20} color="primary" />}
            onPress={() => openLink(whatsAppLink(place.customerPhone))}
          />
        </View>
      </View>
      <PrimaryButton
        title={hasPin ? Strings.common.navigate : Strings.common.openInMaps}
        icon={<Icon name={hasPin ? 'navigate' : 'map'} size={20} color="textOnPrimary" />}
        onPress={() => openLink(maps.url)}
      />
      {hasPin ? <AppText variant="caption" color="textSecondary">{Strings.delivery.pinNote}</AppText> : null}
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  note: { gap: Spacing.half, padding: Spacing.three, borderRadius: Radius.medium },
  pair: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  half: { flexGrow: 1, flexBasis: 130 },
});
