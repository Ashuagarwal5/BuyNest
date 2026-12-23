import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Icon, type IconName } from '@/components/ui/icon';
import { Strings } from '@/constants/strings';
import { MinTouchTarget, Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { addDays, formatDay } from '@/utils/date';

/** Riders can look back this far. */
const MAX_DAYS_BACK = 31;

type DayStepperProps = {
  /** An IST shop day, e.g. "2026-12-23". */
  day: string;
  today: string;
  onChange: (day: string) => void;
};

/** One day at a time: the day before, the day after, never past today. */
export function DayStepper({ day, today, onChange }: DayStepperProps) {
  const theme = useTheme();
  return (
    <View style={[styles.row, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <StepButton icon="previous" label={Strings.history.previousDay} disabled={day <= addDays(today, -MAX_DAYS_BACK)} onPress={() => onChange(addDays(day, -1))} />
      <AppText variant="bodyStrong" accessibilityLiveRegion="polite" style={styles.day}>
        {day === today ? `${Strings.history.today}, ${formatDay(day)}` : formatDay(day)}
      </AppText>
      <StepButton icon="chevron" label={Strings.history.nextDay} disabled={day >= today} onPress={() => onChange(addDays(day, 1))} />
    </View>
  );
}

function StepButton({ icon, label, disabled, onPress }: { icon: IconName; label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.step, (disabled || pressed) && styles.faded]}>
      <Icon name={icon} size={28} color="primary" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Radius.large,
    borderWidth: StyleSheet.hairlineWidth,
  },
  day: { flex: 1, textAlign: 'center' },
  step: { width: MinTouchTarget + 8, minHeight: MinTouchTarget + 8, alignItems: 'center', justifyContent: 'center' },
  faded: { opacity: 0.35 },
});
