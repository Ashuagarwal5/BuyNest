import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, type TextInputInstance, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { FormField } from '@/components/ui/form-field';
import { Icon } from '@/components/ui/icon';
import { Notice } from '@/components/ui/notice';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Screen } from '@/components/ui/screen';
import { Strings } from '@/constants/strings';
import { MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import { useSession } from '@/features/session/session-context';
import { ShopButtons } from '@/features/shop/shop-buttons';
import { useTheme } from '@/hooks/use-theme';
import { toApiError } from '@/services/api/rider-errors';
import { readJson, removeItem, StorageKeys } from '@/services/storage';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SignInScreen() {
  const theme = useTheme();
  const { state, signIn } = useSession();
  /** The last email used on this phone, until the rider says it is not theirs. */
  const [remembered, setRemembered] = useState<string | null>(null);
  const [typedEmail, setTypedEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isPasswordShown, setIsPasswordShown] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});
  const [isBusy, setIsBusy] = useState(false);
  const busy = useRef(false);
  const passwordInput = useRef<TextInputInstance>(null);

  useEffect(() => {
    let isActive = true;
    void readJson(StorageKeys.lastEmail).then((saved) => {
      if (isActive && saved.ok && typeof saved.value === 'string') setRemembered(saved.value);
    });
    return () => {
      isActive = false;
    };
  }, []);

  const forgetEmail = () => {
    setRemembered(null);
    setPassword('');
    setErrors({});
    void removeItem(StorageKeys.lastEmail);
  };

  const submit = async () => {
    if (busy.current) return;
    const email = (remembered ?? typedEmail).trim();
    const problems = {
      ...(EMAIL_PATTERN.test(email) ? {} : { email: Strings.signIn.emailInvalid }),
      ...(password === '' ? { password: Strings.signIn.passwordMissing } : {}),
    };
    setErrors(problems);
    if (Object.keys(problems).length > 0) return;
    busy.current = true;
    setIsBusy(true);
    try {
      // On success this screen is taken down by the session change.
      await signIn(email, password);
    } catch (error) {
      setErrors({ form: toApiError(error).message });
    } finally {
      busy.current = false;
      setIsBusy(false);
    }
  };

  const reason = state.status === 'signedOut' ? state.reason : null;

  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <View style={[styles.logo, { backgroundColor: theme.primarySoft }]}>
            <Icon name="delivery" size={36} color="primary" />
          </View>
          <AppText variant="title" accessibilityRole="header">{Strings.signIn.title}</AppText>
          <AppText color="textSecondary" style={styles.center}>{Strings.signIn.subtitle}</AppText>
        </View>

        {reason ? <Notice tone="info">{reason === 'notRider' ? Strings.signIn.notRider : Strings.signIn.ended}</Notice> : null}

        {remembered !== null ? (
          <View style={[styles.remembered, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.flexText}>
              <AppText variant="caption" color="textSecondary">{Strings.signIn.signingInAs}</AppText>
              <AppText variant="bodyStrong">{remembered}</AppText>
            </View>
            <TextButton title={Strings.signIn.notYou} disabled={isBusy} onPress={forgetEmail} />
          </View>
        ) : (
          <FormField
            label={Strings.signIn.email}
            value={typedEmail}
            onChangeText={setTypedEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            autoCorrect={false}
            returnKeyType="next"
            onSubmitEditing={() => passwordInput.current?.focus()}
            submitBehavior="submit"
            editable={!isBusy}
            error={errors.email}
          />
        )}

        <View>
          <FormField
            ref={passwordInput}
            label={Strings.signIn.password}
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!isPasswordShown}
            autoCapitalize="none"
            autoComplete="current-password"
            autoCorrect={false}
            returnKeyType="go"
            onSubmitEditing={submit}
            editable={!isBusy}
            error={errors.password}
          />
          <TextButton
            title={isPasswordShown ? Strings.signIn.hide : Strings.signIn.show}
            label={isPasswordShown ? Strings.signIn.hidePassword : Strings.signIn.showPassword}
            onPress={() => setIsPasswordShown((shown) => !shown)}
          />
        </View>

        {errors.form ? <Notice tone="danger">{errors.form}</Notice> : null}
        <PrimaryButton title={Strings.signIn.submit} loading={isBusy} onPress={submit} />

        <AppText variant="caption" color="textSecondary" style={styles.center}>{Strings.signIn.forgot}</AppText>
        <ShopButtons />
      </ScrollView>
    </Screen>
  );
}

function TextButton({ title, label, disabled = false, onPress }: { title: string; label?: string; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label ?? title} disabled={disabled} onPress={onPress} style={styles.textButton}>
      <AppText variant="bodyStrong" color="primary">{title}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flexText: { flex: 1 },
  content: { width: '100%', maxWidth: 480, alignSelf: 'center', padding: Spacing.four, gap: Spacing.three },
  header: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.three },
  logo: { width: 72, height: 72, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center' },
  center: { textAlign: 'center' },
  remembered: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.two,
    paddingLeft: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Radius.medium,
    borderWidth: 1,
  },
  textButton: { alignSelf: 'flex-end', minHeight: MinTouchTarget, minWidth: MinTouchTarget, paddingHorizontal: Spacing.three, alignItems: 'center', justifyContent: 'center' },
});
