'use client';

/** Last-resort boundary (the root layout itself failed): no providers, no translations available. */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="fr">
      <body style={{ fontFamily: 'system-ui, sans-serif', padding: '3rem 1.5rem', textAlign: 'center', color: '#1f1712' }}>
        <h1 style={{ fontSize: '1.5rem', marginBottom: '0.75rem' }}>Une erreur est survenue</h1>
        <p style={{ marginBottom: '1.5rem', color: '#5b4d44' }}>حدث خطأ · Something went wrong</p>
        <button
          type="button"
          onClick={reset}
          style={{
            background: '#bc4906',
            color: '#fff',
            border: 0,
            borderRadius: 10,
            padding: '0.75rem 1.5rem',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          Réessayer
        </button>
      </body>
    </html>
  );
}
