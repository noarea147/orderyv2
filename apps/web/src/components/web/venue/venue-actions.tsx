'use client';

import { deepLinks, directionsUrl } from '@ordery/shared';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  toast,
} from '@ordery/ui';
import { Bell, BellRing, Heart, MessageCircle, Navigation, Phone, Share2, Smartphone } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';
import { api, errorMessageKey } from '@/lib/api-client';
import { trackWeb } from '@/lib/web-analytics';
import { whatsappNumber } from '../format';

export interface VenueActionsProps {
  venue: {
    id: string;
    slug: string;
    name: string;
    phone: string | null;
    whatsapp: string | null;
    lat: number;
    lng: number;
  };
  /** null for guests (follow / favorite then link to the login page). */
  viewer: { favorited: boolean; following: boolean } | null;
  followerCount: number;
}

/** Call · WhatsApp · Directions · Share · Favorite · Follow (+ "Open in the app" on phones). */
export function VenueActions({ venue, viewer, followerCount }: VenueActionsProps) {
  const t = useTranslations();
  const [favorited, setFavorited] = useState(viewer?.favorited ?? false);
  const [following, setFollowing] = useState(viewer?.following ?? false);
  const [followers, setFollowers] = useState(followerCount);
  const [busy, setBusy] = useState<'favorite' | 'follow' | null>(null);
  const loginHref = `/login?next=${encodeURIComponent(`/v/${venue.slug}`)}`;

  const toggleFavorite = async () => {
    setBusy('favorite');
    try {
      if (favorited) await api.delete(`/favorites/${venue.id}`);
      else await api.post('/favorites', { venueId: venue.id });
      setFavorited(!favorited);
      toast.success(t(favorited ? 'web.venue.unsaved' : 'web.venue.saved'));
    } catch (error) {
      toast.error(t(errorMessageKey(error)));
    } finally {
      setBusy(null);
    }
  };

  const toggleFollow = async () => {
    setBusy('follow');
    try {
      const res = following
        ? await api.delete<{ followerCount: number }>(`/follows/${venue.id}`)
        : await api.post<{ followerCount: number }>('/follows', { venueId: venue.id });
      setFollowing(!following);
      setFollowers(res.followerCount);
      if (!following) toast.success(t('venue.followHint'));
    } catch (error) {
      toast.error(t(errorMessageKey(error)));
    } finally {
      setBusy(null);
    }
  };

  const share = async () => {
    const url = `${window.location.origin}/v/${venue.slug}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: venue.name, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast.success(t('web.venue.linkCopied'));
    } catch {
      // share sheet dismissed
    }
  };

  const directions = (provider: 'google' | 'waze' | 'apple') => {
    trackWeb({ venueId: venue.id, type: 'directions_click', meta: { provider } });
    window.open(directionsUrl({ lat: venue.lat, lng: venue.lng }, provider), '_blank', 'noopener');
  };

  return (
    <div className="flex flex-wrap gap-2">
      {venue.phone ? (
        <Button asChild variant="primary">
          <a
            href={`tel:${venue.phone.replace(/\s/g, '')}`}
            onClick={() => trackWeb({ venueId: venue.id, type: 'call_click' })}
          >
            <Phone className="size-4" aria-hidden="true" />
            {t('venue.call')}
          </a>
        </Button>
      ) : null}
      {venue.whatsapp ? (
        <Button asChild variant="outline">
          <a
            href={`https://wa.me/${whatsappNumber(venue.whatsapp)}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackWeb({ venueId: venue.id, type: 'whatsapp_click' })}
          >
            <MessageCircle className="size-4" aria-hidden="true" />
            {t('venue.whatsapp')}
          </a>
        </Button>
      ) : null}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline">
            <Navigation className="size-4 rtl-flip" aria-hidden="true" />
            {t('venue.directions')}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={() => directions('google')}>Google Maps</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => directions('waze')}>Waze</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => directions('apple')}>Apple Maps</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button variant="outline" onClick={share}>
        <Share2 className="size-4" aria-hidden="true" />
        {t('venue.share')}
      </Button>
      {viewer ? (
        <>
          <Button
            variant={favorited ? 'soft' : 'outline'}
            onClick={toggleFavorite}
            loading={busy === 'favorite'}
            aria-pressed={favorited}
          >
            <Heart className={favorited ? 'size-4 fill-primary text-primary' : 'size-4'} aria-hidden="true" />
            {t(favorited ? 'venue.favorited' : 'venue.favorite')}
          </Button>
          <Button
            variant={following ? 'soft' : 'outline'}
            onClick={toggleFollow}
            loading={busy === 'follow'}
            aria-pressed={following}
            title={t('venue.followHint')}
          >
            {following ? <BellRing className="size-4" aria-hidden="true" /> : <Bell className="size-4" aria-hidden="true" />}
            {t(following ? 'venue.following' : 'venue.follow')}
            {followers > 0 ? <span className="ltr-nums text-xs text-muted-foreground">{followers}</span> : null}
          </Button>
        </>
      ) : (
        <>
          <Button asChild variant="outline">
            <Link href={loginHref}>
              <Heart className="size-4" aria-hidden="true" />
              {t('venue.favorite')}
            </Link>
          </Button>
          <Button asChild variant="outline" title={t('venue.followHint')}>
            <Link href={loginHref}>
              <Bell className="size-4" aria-hidden="true" />
              {t('venue.follow')}
              {followers > 0 ? <span className="ltr-nums text-xs text-muted-foreground">{followers}</span> : null}
            </Link>
          </Button>
        </>
      )}
      <Button asChild variant="ghost" className="md:hidden">
        <a href={deepLinks.venue(venue.slug)}>
          <Smartphone className="size-4" aria-hidden="true" />
          {t('web.venue.openInApp')}
        </a>
      </Button>
    </div>
  );
}
