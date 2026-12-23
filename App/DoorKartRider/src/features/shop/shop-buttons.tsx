import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Icon } from '@/components/ui/icon';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Strings } from '@/constants/strings';
import { Spacing } from '@/constants/theme';
import { useShop } from '@/features/shop/shop-context';
import { phoneLink, whatsAppLink } from '@/utils/links';
import { openLink } from '@/utils/open-link';

/** Call the shop, and message it on WhatsApp when `withWhatsApp` is set and the shop has a number. */
export function ShopButtons({ withWhatsApp = false }: { withWhatsApp?: boolean }) {
  const shop = useShop();

  if (shop.status === 'error') {
    return (
      <View style={styles.stack}>
        <AppText variant="caption" color="textSecondary">{Strings.common.shopPhoneFailed}</AppText>
        <PrimaryButton title={Strings.common.tryAgain} variant="secondary" onPress={() => shop.reload()} />
      </View>
    );
  }
  if (shop.status === 'loading') return <PrimaryButton title={Strings.common.callShop} variant="secondary" loading onPress={() => undefined} />;

  const { phone, whatsapp } = shop.data;
  if (!phone && !(withWhatsApp && whatsapp)) {
    return <AppText variant="caption" color="textSecondary">{Strings.common.noShopPhone}</AppText>;
  }
  return (
    <View style={styles.stack}>
      {phone ? (
        <PrimaryButton
          title={Strings.common.callShop}
          variant="secondary"
          icon={<Icon name="store" size={20} color="primary" />}
          onPress={() => openLink(phoneLink(phone))}
        />
      ) : null}
      {withWhatsApp && whatsapp ? (
        <PrimaryButton
          title={Strings.common.whatsAppShop}
          variant="secondary"
          icon={<Icon name="chat" size={20} color="primary" />}
          onPress={() => openLink(whatsAppLink(whatsapp))}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: Spacing.two },
});
