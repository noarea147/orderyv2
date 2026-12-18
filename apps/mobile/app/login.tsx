import { normalizeTunisianPhone } from '@ordery/shared';
import { type Href, router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { isApiError } from '@/api/client';
import { BrandLogo } from '@/components/BrandLogo';
import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { useAuth } from '@/lib/auth';
import { APP_URL } from '@/lib/config';
import { TAP, colors, radius, spacing } from '@/theme';

type Mode = 'login' | 'signup' | 'phone';
/** Screens that need the session: open them after signing in. */
const FORWARD = ['/review', '/my-reviews', '/notifications', '/settings', '/loyalty'];

export default function LoginScreen() {
  const { t } = useTranslation();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const auth = useAuth();
  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const done = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
    if (next && FORWARD.some((f) => next.endsWith(f))) router.push(next as Href);
  };

  const run = async (fn: () => Promise<void>, after?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      if (after) after();
      else done();
    } catch (e) {
      if (isApiError(e) && (e.status === 401 || e.code === 'INVALID_EMAIL_OR_PASSWORD')) setError(t('auth.invalidCredentials'));
      else if (isApiError(e) && e.code === 'RATE_LIMITED') setError(t('errors.rateLimited'));
      else if (isApiError(e) && e.status === 0) setError(t('errors.network'));
      else setError(isApiError(e) && e.message ? e.message : t('errors.generic'));
    } finally {
      setBusy(false);
    }
  };

  const normalizedPhone = normalizeTunisianPhone(phone);

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: spacing.xl, gap: spacing.md }} keyboardShouldPersistTaps="handled">
        <BrandLogo size={64} />
        <Text variant="title" accessibilityRole="header">
          {mode === 'signup' ? t('auth.signupTitle') : t('auth.loginTitle')}
        </Text>
        <View style={styles.segment} accessibilityRole="tablist">
          {(['login', 'signup', 'phone'] as const).map((m) => (
            <Pressable key={m} testID={`auth-mode-${m}`} onPress={() => { setMode(m); setError(null); }} accessibilityRole="tab" accessibilityState={{ selected: mode === m }} style={[styles.segItem, mode === m && styles.segActive]}>
              <Text weight="700" style={{ fontSize: 13 }} color={mode === m ? colors.primaryForeground : colors.foreground}>
                {m === 'login' ? t('auth.login') : m === 'signup' ? t('auth.signup') : t('auth.phone')}
              </Text>
            </Pressable>
          ))}
        </View>

        {mode === 'signup' ? (
          <TextInput testID="auth-name" value={name} onChangeText={setName} placeholder={t('auth.name')} placeholderTextColor={colors.mutedForeground} style={styles.input} autoComplete="name" accessibilityLabel={t('auth.name')} />
        ) : null}
        {mode !== 'phone' ? (
          <>
            <TextInput testID="auth-email" value={email} onChangeText={setEmail} placeholder={t('auth.email')} placeholderTextColor={colors.mutedForeground} style={styles.input} autoCapitalize="none" keyboardType="email-address" autoComplete="email" accessibilityLabel={t('auth.email')} />
            <TextInput testID="auth-password" value={password} onChangeText={setPassword} placeholder={t('auth.password')} placeholderTextColor={colors.mutedForeground} style={styles.input} secureTextEntry autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} accessibilityLabel={t('auth.password')} />
            {mode === 'signup' ? <Text variant="caption">{t('auth.passwordHint')}</Text> : null}
            <Button
              testID="auth-submit"
              size="lg"
              label={mode === 'signup' ? t('auth.signup') : t('auth.login')}
              loading={busy}
              disabled={!email || password.length < (mode === 'signup' ? 8 : 1) || (mode === 'signup' && name.trim().length < 2)}
              onPress={() => void run(() => (mode === 'signup' ? auth.signUp(name, email, password) : auth.signIn(email, password)))}
            />
            {mode === 'login' ? (
              <Pressable onPress={() => void WebBrowser.openBrowserAsync(`${APP_URL}/forgot-password`)} accessibilityRole="link" style={{ minHeight: TAP, justifyContent: 'center' }}>
                <Text weight="600" color={colors.primary}>
                  {t('auth.forgotPassword')}
                </Text>
              </Pressable>
            ) : null}
          </>
        ) : (
          <>
            <TextInput testID="auth-phone" value={phone} onChangeText={setPhone} placeholder={t('auth.phoneHint')} placeholderTextColor={colors.mutedForeground} style={styles.input} keyboardType="phone-pad" autoComplete="tel" accessibilityLabel={t('auth.phone')} editable={!codeSent} />
            {codeSent ? (
              <>
                <Text variant="caption">{t('auth.codeSent', { phone })}</Text>
                <TextInput testID="auth-code" value={code} onChangeText={setCode} placeholder="000000" placeholderTextColor={colors.mutedForeground} style={[styles.input, { letterSpacing: 6, fontSize: 22 }]} keyboardType="number-pad" maxLength={6} autoComplete="one-time-code" accessibilityLabel={t('auth.verifyCode')} />
                <Button size="lg" label={t('auth.verifyCode')} loading={busy} disabled={code.length < 4} onPress={() => void run(() => auth.verifyOtp(normalizedPhone as string, code))} />
                <Button variant="ghost" label={t('common.back')} onPress={() => { setCodeSent(false); setCode(''); }} />
              </>
            ) : (
              <Button size="lg" label={t('auth.sendCode')} loading={busy} disabled={!normalizedPhone} onPress={() => void run(() => auth.sendOtp(normalizedPhone as string), () => setCodeSent(true))} />
            )}
          </>
        )}

        {error ? (
          <Text color={colors.destructive} testID="auth-error" accessibilityLiveRegion="assertive">
            {error}
          </Text>
        ) : null}
        <Text variant="caption">{t('auth.acceptTerms')}</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', backgroundColor: colors.muted, borderRadius: radius.pill, padding: 4 },
  segItem: { flex: 1, minHeight: TAP - 4, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  segActive: { backgroundColor: colors.primary },
  input: { minHeight: TAP + 6, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md, fontSize: 16, color: colors.foreground, backgroundColor: colors.card },
});
