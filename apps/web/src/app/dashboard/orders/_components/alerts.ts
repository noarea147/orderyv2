'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { playChime } from '@/lib/chime';

/**
 * New-order alerts for the board: a short chime (Web Audio, no asset to download) and a
 * browser notification when the tab is in the background. Browsers only allow audio after a user
 * gesture, so the audio context is unlocked on the first click / tap on the page.
 */
export function useOrderAlerts() {
  const audio = useRef<AudioContext | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('default');

  useEffect(() => {
    setSoundOn(window.localStorage.getItem('tawla.board.sound') !== 'off');
    setPermission(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
    const unlock = () => {
      if (!audio.current && typeof AudioContext !== 'undefined') audio.current = new AudioContext();
      void audio.current?.resume();
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const chime = useCallback(() => {
    playChime(audio.current);
  }, []);

  const toggleSound = useCallback(() => {
    setSoundOn((on) => {
      const next = !on;
      window.localStorage.setItem('tawla.board.sound', next ? 'on' : 'off');
      if (next) {
        if (!audio.current && typeof AudioContext !== 'undefined') audio.current = new AudioContext();
        void audio.current?.resume();
      }
      return next;
    });
  }, []);

  const requestPermission = useCallback(async () => {
    if (typeof Notification === 'undefined') return;
    setPermission(await Notification.requestPermission());
  }, []);

  const alert = useCallback(
    (title: string, body: string) => {
      if (soundOn) chime();
      if (permission === 'granted' && document.visibilityState !== 'visible') {
        try {
          new Notification(title, { body, tag: 'tawla-order', renotify: true } as NotificationOptions);
        } catch {
          // some mobile browsers only allow notifications from a service worker
        }
      }
    },
    [chime, permission, soundOn],
  );

  return { soundOn, toggleSound, permission, requestPermission, alert, chime };
}
