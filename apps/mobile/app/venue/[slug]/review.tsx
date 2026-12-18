import { type ImageVariants, REVIEW_MAX_PHOTOS, REVIEW_MAX_TEXT_LENGTH, containsProfanity, toLocalDate } from '@ordery/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { isApiError, uploadImage } from '@/api/client';
import { endpoints } from '@/api/endpoints';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { Text } from '@/components/Text';
import { Chip, Stars } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { absoluteUrl } from '@/lib/config';
import { useVenue } from '@/lib/venue';
import { TAP, colors, radius, spacing } from '@/theme';

const SUBS = ['food', 'service', 'ambiance', 'value'] as const;
type Sub = (typeof SUBS)[number];

export default function WriteReviewScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { isSignedIn, requireAuth } = useAuth();
  const venueQ = useVenue(slug);
  const venue = venueQ.data;
  const existing = useQuery({
    queryKey: ['reviews', slug, 'mine'],
    queryFn: () => endpoints.venueReviews(slug, { limit: 1 }),
    enabled: isSignedIn,
  });
  const mine = existing.data?.myReview ?? null;

  const [rating, setRating] = useState(0);
  const [subs, setSubs] = useState<Partial<Record<Sub, number>>>({});
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<ImageVariants[]>([]);
  const [visit, setVisit] = useState<'today' | 'yesterday' | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isSignedIn) requireAuth(`/venue/${slug}/review`);
  }, [isSignedIn, requireAuth, slug]);

  useEffect(() => {
    if (!mine) return;
    setRating(mine.rating);
    setSubs({ food: mine.food ?? undefined, service: mine.service ?? undefined, ambiance: mine.ambiance ?? undefined, value: mine.value ?? undefined });
    setText(mine.text ?? '');
    setPhotos(mine.photos);
  }, [mine]);

  const profane = containsProfanity(text);

  const pick = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: REVIEW_MAX_PHOTOS - photos.length,
      quality: 0.8,
    });
    if (res.canceled) return;
    setUploading(true);
    try {
      for (const asset of res.assets.slice(0, REVIEW_MAX_PHOTOS - photos.length)) {
        const up = await uploadImage(asset.uri, 'review', asset.mimeType ?? 'image/jpeg');
        setPhotos((p) => [...p, { thumb: up.thumb, card: up.card, full: up.full }].slice(0, REVIEW_MAX_PHOTOS));
      }
    } catch (e) {
      Alert.alert(isApiError(e) && e.status === 413 ? t('errors.imageTooLarge') : isApiError(e) && e.status === 415 ? t('errors.imageType') : t('errors.generic'));
    } finally {
      setUploading(false);
    }
  };

  const submit = async () => {
    if (!venue || rating < 1 || profane) return;
    setSaving(true);
    const now = new Date();
    const body = {
      rating,
      food: subs.food ?? null,
      service: subs.service ?? null,
      ambiance: subs.ambiance ?? null,
      value: subs.value ?? null,
      text: text.trim() || null,
      photos,
      visitDate: visit ? toLocalDate(visit === 'today' ? now : new Date(now.getTime() - 86_400_000)) : (mine?.visitDate ?? null),
    };
    try {
      const res = mine ? await endpoints.updateReview(mine.id, body) : await endpoints.createReview(venue.id, body);
      await qc.invalidateQueries({ queryKey: ['reviews', slug] });
      await qc.invalidateQueries({ queryKey: ['venue', slug] });
      void qc.invalidateQueries({ queryKey: ['myReviews'] });
      Alert.alert(res.moderation ? t('review.underReview') : t('review.thanks'));
      router.back();
    } catch (e) {
      if (isApiError(e) && e.code === 'CONFLICT') {
        await existing.refetch();
        Alert.alert(t('review.editMine'));
      } else if (isApiError(e) && e.status === 403) Alert.alert(t('errors.forbidden'));
      else if (isApiError(e) && e.code === 'RATE_LIMITED') Alert.alert(t('errors.rateLimited'));
      else Alert.alert(t('errors.generic'));
    } finally {
      setSaving(false);
    }
  };

  const remove = () =>
    mine &&
    Alert.alert(t('review.delete'), undefined, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          await endpoints.deleteReview(mine.id).catch(() => undefined);
          await qc.invalidateQueries({ queryKey: ['reviews', slug] });
          void qc.invalidateQueries({ queryKey: ['venue', slug] });
          router.back();
        },
      },
    ]);

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg }} keyboardShouldPersistTaps="handled">
        <Text variant="heading">{venue?.name ?? ''}</Text>
        <View style={{ gap: spacing.sm, alignItems: 'center' }}>
          <Text weight="700">{t('review.yourRating')}</Text>
          <Stars rating={rating} size={34} onChange={setRating} label={t('review.yourRating')} />
        </View>
        <View style={{ gap: spacing.xs }}>
          {SUBS.map((k) => (
            <View key={k} style={styles.subRow}>
              <Text style={{ flex: 1 }}>{t(`review.${k}`)}</Text>
              <Stars rating={subs[k] ?? 0} size={20} onChange={(v) => setSubs((s) => ({ ...s, [k]: s[k] === v ? undefined : v }))} label={t(`review.${k}`)} />
            </View>
          ))}
        </View>
        <TextInput
          testID="review-text"
          value={text}
          onChangeText={setText}
          placeholder={t('review.textPlaceholder')}
          placeholderTextColor={colors.mutedForeground}
          multiline
          maxLength={REVIEW_MAX_TEXT_LENGTH}
          style={[styles.input, profane && { borderColor: colors.destructive }]}
          accessibilityLabel={t('review.textPlaceholder')}
        />
        {profane ? (
          <Text color={colors.destructive} testID="profanity-warning">
            {t('review.profanity')}
          </Text>
        ) : null}
        <View style={{ gap: spacing.sm }}>
          <Text weight="700">{t('review.visitDate')}</Text>
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <Chip label={t('common.today')} selected={visit === 'today'} onPress={() => setVisit(visit === 'today' ? null : 'today')} />
            <Chip label={t('common.yesterday')} selected={visit === 'yesterday'} onPress={() => setVisit(visit === 'yesterday' ? null : 'yesterday')} />
          </View>
        </View>
        <View style={{ gap: spacing.sm }}>
          <Text weight="700">{t('review.addPhotos', { count: REVIEW_MAX_PHOTOS })}</Text>
          <View style={styles.photos}>
            {photos.map((p, i) => (
              <View key={`${p.thumb}-${i}`}>
                <Image source={{ uri: absoluteUrl(p.thumb) }} style={styles.photo} contentFit="cover" />
                <Pressable onPress={() => setPhotos((list) => list.filter((_, j) => j !== i))} accessibilityRole="button" accessibilityLabel={t('common.delete')} style={styles.removePhoto} hitSlop={8}>
                  <Icon name="close" size={14} color="#fff" />
                </Pressable>
              </View>
            ))}
            {photos.length < REVIEW_MAX_PHOTOS ? (
              <Pressable onPress={() => void pick()} accessibilityRole="button" accessibilityLabel={t('review.addPhotos', { count: REVIEW_MAX_PHOTOS })} style={[styles.photo, styles.addPhoto]} disabled={uploading}>
                {uploading ? <ActivityIndicator color={colors.primary} /> : <Icon name="camera-outline" size={26} color={colors.primary} />}
              </Pressable>
            ) : null}
          </View>
        </View>
        <Button testID="submit-review" size="lg" label={t('review.submit')} loading={saving} disabled={rating < 1 || profane || uploading} onPress={() => void submit()} />
        {mine ? <Button label={t('review.delete')} variant="ghost" onPress={remove} /> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  subRow: { flexDirection: 'row', alignItems: 'center', minHeight: TAP },
  input: { minHeight: 130, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.md, fontSize: 16, color: colors.foreground, backgroundColor: colors.card, textAlignVertical: 'top' },
  photos: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  photo: { width: 84, height: 84, borderRadius: radius.md, backgroundColor: colors.muted },
  addPhoto: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderStyle: 'dashed', borderColor: colors.primary },
  removePhoto: { position: 'absolute', top: 4, end: 4, width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
});
