import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Strings } from '@/constants/strings';
import { Spacing } from '@/constants/theme';

type PagerProps = { page: number; totalPages: number; onChange: (page: number) => void };

/** Newer / older pages of a list; nothing when it fits on one page. */
export function Pager({ page, totalPages, onChange }: PagerProps) {
  if (totalPages <= 1) return null;
  return (
    <View style={styles.container}>
      <AppText variant="caption" color="textSecondary">{Strings.pager.page(page, totalPages)}</AppText>
      <View style={styles.buttons}>
        <View style={styles.button}>
          <PrimaryButton title={Strings.pager.newer} size="small" variant="secondary" disabled={page <= 1} onPress={() => onChange(page - 1)} />
        </View>
        <View style={styles.button}>
          <PrimaryButton title={Strings.pager.older} size="small" variant="secondary" disabled={page >= totalPages} onPress={() => onChange(page + 1)} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.two },
  buttons: { flexDirection: 'row', gap: Spacing.two },
  button: { flex: 1 },
});
