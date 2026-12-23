import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { ButtonHeight, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type ReasonPickerProps<T extends string> = {
  label: string;
  options: readonly { code: T; text: string }[];
  value: T | null;
  onChange: (code: T) => void;
};

/** A few longer choices under each other, big enough for one thumb. */
export function ReasonPicker<T extends string>({ label, options, value, onChange }: ReasonPickerProps<T>) {
  const theme = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.list}>
      {options.map((option) => {
        const isPicked = option.code === value;
        return (
          <Pressable
            key={option.code}
            accessibilityRole="radio"
            accessibilityState={{ checked: isPicked }}
            onPress={() => onChange(option.code)}
            style={[styles.option, { backgroundColor: isPicked ? theme.primarySoft : theme.surface, borderColor: isPicked ? theme.primary : theme.border }]}>
            <View style={[styles.dot, { borderColor: isPicked ? theme.primary : theme.textSecondary }]}>
              {isPicked ? <View style={[styles.dotFill, { backgroundColor: theme.primary }]} /> : null}
            </View>
            <AppText variant={isPicked ? 'bodyStrong' : 'body'} style={styles.text}>{option.text}</AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: Spacing.two },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    minHeight: ButtonHeight,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Radius.medium,
    borderWidth: 1,
  },
  dot: { width: 20, height: 20, borderRadius: Radius.pill, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  dotFill: { width: 10, height: 10, borderRadius: Radius.pill },
  text: { flex: 1 },
});
