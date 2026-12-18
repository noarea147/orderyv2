'use client';

import { useEffect, useRef, useState } from 'react';
import { Coffee, ScanLine, Gift } from 'lucide-react';
import { Button, Input } from '@ordery/ui';
import { api } from '@/lib/api-client';

type Program = { visits: number; reward: string };
type ScanResult = Program & { id: string; balance: number; action: 'stamp' | 'redeem' };

export function LoyaltyDesk({ venueId, name, program, owner }: {
  venueId: string; name: string; program: Program | null; owner: boolean;
}) {
  const [current, setCurrent] = useState(program);
  const [mode, setMode] = useState<'stamp' | 'redeem' | null>(null);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [processing, setProcessing] = useState(false);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (!mode || !video.current) return;
    const preview = video.current;
    let closed = false;
    let handled = false;
    let stop: (() => void) | undefined;

    async function openCamera() {
      try {
        const { BrowserQRCodeReader } = await import('@zxing/browser');
        if (closed) return;
        const reader = new BrowserQRCodeReader();
        const controls = await reader.decodeFromConstraints({ video: { facingMode: { ideal: 'environment' } }, audio: false }, preview, (code, _error, controls) => {
          if (!code || handled || closed) return;
          const token = code.getText();
          if (!token.startsWith('ordery-loyalty:')) return;
          handled = true;
          setProcessing(true);
          controls.stop();
          void api.post<ScanResult>('/biz/loyalty', { venueId, token, action: mode })
            .then(setResult)
            .catch((error: Error) => setMessage(error.message))
            .finally(() => { setProcessing(false); setMode(null); });
        });
        stop = () => controls.stop();
        if (closed || handled) stop();
      } catch {
        if (closed) return;
        setMessage("Impossible d’ouvrir la caméra. Vérifiez la permission et utilisez HTTPS ou localhost.");
        setMode(null);
      }
    }
    void openCamera();
    return () => { closed = true; stop?.(); };
  }, [mode, venueId]);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <header className="rounded-3xl bg-orange-100 p-6 text-orange-950">
        <Coffee className="mb-3 size-8" aria-hidden />
        <h1 className="text-3xl font-bold">Fidélité</h1>
        <p>{name}</p>
      </header>
      {owner && (
        <form className="space-y-4 rounded-2xl border bg-card p-5" onSubmit={async (event) => {
          event.preventDefault();
          if (saving || mode) return;
          const fields = new FormData(event.currentTarget);
          setSaving(true);
          try {
            setCurrent(await api.put<Program>('/biz/loyalty', { venueId, visits: Number(fields.get('visits')), reward: fields.get('reward') }));
            setMessage('Programme enregistré. Les visites déjà gagnées sont conservées.');
          } catch (error) {
            setMessage((error as Error).message);
          } finally {
            setSaving(false);
          }
        }}>
          <h2 className="text-lg font-bold">Configurer la carte</h2>
          <label className="block">Visites nécessaires<Input name="visits" type="number" min={2} max={50} defaultValue={program?.visits ?? 9} required /></label>
          <label className="block">Récompense<Input name="reward" defaultValue={program?.reward} placeholder="Un café offert" maxLength={100} required /></label>
          <Button type="submit" disabled={!!mode || saving}>Enregistrer</Button>
        </form>
      )}
      <section className="space-y-4 rounded-2xl border bg-card p-5">
        <h2 className="text-lg font-bold">Scanner la carte du client</h2>
        <p>{current ? current.visits + ' visites · ' + current.reward : 'Le propriétaire doit d’abord configurer la carte.'}</p>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!current || !!mode || saving} onClick={() => { setMessage(''); setResult(null); setMode('stamp'); }}><ScanLine className="size-4" /> Ajouter une visite</Button>
          <Button variant="outline" disabled={!current || !!mode || saving} onClick={() => { setMessage(''); setResult(null); setMode('redeem'); }}><Gift className="size-4" /> Remettre la récompense</Button>
          {mode && <Button variant="outline" disabled={processing} onClick={() => setMode(null)}>Fermer</Button>}
        </div>
        {mode && <video ref={video} muted playsInline className="aspect-square w-full max-w-sm rounded-2xl bg-black object-cover" />}
        {result && (
          <div key={result.id} role="status" className="rounded-2xl bg-orange-100 p-5 text-orange-950 motion-safe:animate-in motion-safe:zoom-in-75 motion-safe:fade-in motion-safe:duration-500">
            <Gift className="mb-2 size-7" aria-hidden />
            <strong>{result.action === 'redeem' ? 'Récompense remise !' : result.balance >= result.visits ? 'Carte complétée !' : 'Un tampon de plus !'}</strong>
            <p>{result.balance} / {result.visits} visites · {result.reward}</p>
          </div>
        )}
        {message && <p role="status">{message}</p>}
      </section>
    </div>
  );
}
