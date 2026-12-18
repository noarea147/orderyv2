import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { AccessibilityInfo, Animated, Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/api/client';
import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { useAuth } from '@/lib/auth';
import { colors } from '@/theme';

type Result = {
  id: string;
  action: 'stamp' | 'redeem';
  balance: number;
  visits: number;
  reward: string;
  venue: string;
};
type Wallet = {
  result: Result | null;
  cards: {
    balance: number;
    program: { venueId: string; visits: number; reward: string; venue: { name: string } };
  }[];
};

export default function LoyaltyScreen() {
  const { isSignedIn, me, requireAuth } = useAuth();
  const [pass, setPass] = useState<{ id: string; qr: string; expiresAt: string } | null>(null);
  const [celebration, setCelebration] = useState<Result | null>(null);
  const scale = useRef(new Animated.Value(1)).current;

  const wallet = useQuery({
    queryKey: ['loyalty', me?.id],
    queryFn: () => api.get<Wallet>('/me/loyalty'),
    enabled: isSignedIn,
    refetchInterval: pass ? 2000 : false,
  });
  const issue = useMutation({
    mutationFn: () => api.post<{ id: string; qr: string; expiresAt: string }>('/me/loyalty'),
    onSuccess: (created) => {
      setCelebration(null);
      setPass(created);
      void wallet.refetch();
    },
  });

  useEffect(() => {
    if (!pass) return;
    const timer = setTimeout(
      () => setPass(null),
      Math.max(0, Date.parse(pass.expiresAt) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [pass]);

  const result = wallet.data?.result;
  useEffect(() => {
    if (!pass || result?.id !== pass.id) return;
    setPass(null);
    setCelebration(result);
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (reduced) return;
      scale.setValue(0.74);
      Animated.spring(scale, {
        toValue: 1,
        friction: 4,
        useNativeDriver: Platform.OS !== 'web',
      }).start();
    });
    if (Platform.OS !== 'web')
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    AccessibilityInfo.announceForAccessibility(
      result.action === 'redeem' ? 'Récompense remise !' : 'Visite ajoutée !',
    );
  }, [pass, result, scale]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['bottom']}>
      <Stack.Screen options={{ title: 'Fidélité' }} />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <View style={{ padding: 20, borderRadius: 24, backgroundColor: colors.muted, gap: 10 }}>
          <Text variant="title">Mes cartes café</Text>
          <Text>
            Montrez votre QR à la caisse pour ajouter une visite ou récupérer votre récompense.
          </Text>
          {isSignedIn ? (
            <>
              {pass && (
                <Image
                  source={{ uri: pass.qr }}
                  style={{ width: 228, height: 228, alignSelf: 'center' }}
                  accessibilityLabel="QR de fidélité"
                />
              )}
              {pass && <Text>Code valable 2 minutes et utilisable une seule fois.</Text>}
              <Button
                label={pass ? 'Renouveler le QR' : 'Afficher mon QR'}
                loading={issue.isPending}
                onPress={() => issue.mutate()}
              />
              {issue.isError && (
                <Text color={colors.destructive}>Le QR est indisponible. Réessayez.</Text>
              )}
            </>
          ) : (
            <Button label="Se connecter" onPress={() => requireAuth('/loyalty')} />
          )}
        </View>
        {isSignedIn && celebration && (
          <Animated.View
            style={{
              padding: 20,
              borderRadius: 20,
              backgroundColor: colors.muted,
              transform: [{ scale }],
            }}
          >
            <Text weight="700">
              {celebration.action === 'redeem'
                ? 'Récompense remise !'
                : celebration.balance >= celebration.visits
                  ? 'Votre récompense vous attend !'
                  : 'Un tampon de plus !'}
            </Text>
            <Text>
              {celebration.venue} · {celebration.reward}
            </Text>
          </Animated.View>
        )}
        {isSignedIn &&
          wallet.data?.cards.map(({ balance, program }) => (
            <View
              key={program.venueId}
              style={{ padding: 20, borderRadius: 20, backgroundColor: colors.card, gap: 8 }}
            >
              <Text weight="700">{program.venue.name}</Text>
              <Text>{program.reward}</Text>
              <View
                style={{
                  flexDirection: 'row',
                  height: 9,
                  borderRadius: 8,
                  backgroundColor: colors.muted,
                  overflow: 'hidden',
                }}
              >
                <View
                  style={{
                    flex: Math.min(balance, program.visits),
                    backgroundColor: colors.primary,
                  }}
                />
                <View style={{ flex: Math.max(0, program.visits - balance) }} />
              </View>
              <Text>
                {balance} / {program.visits} visites
                {balance >= program.visits ? ' · Récompense disponible' : ''}
              </Text>
            </View>
          ))}
        {isSignedIn && wallet.isError && (
          <Button label="Recharger mes cartes" onPress={() => void wallet.refetch()} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
