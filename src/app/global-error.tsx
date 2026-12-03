'use client';

import './globals.css';

/**
 * Last resort, when the root layout itself fails. It replaces the layout, so
 * there is no translation provider here: the text is in both languages.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="min-h-dvh antialiased">
        <div role="alert" className="container max-w-xl space-y-3 py-16">
          <h1 className="text-2xl font-semibold">Something went wrong · Щось пішло не так</h1>
          <p className="text-sm text-muted-foreground">
            The app couldn&apos;t load. Please try again in a moment. · Застосунок не завантажився.
            Спробуйте ще раз за хвилину.
          </p>
          {error.digest && (
            <p className="font-mono text-xs text-muted-foreground">{error.digest}</p>
          )}
          <button
            type="button"
            onClick={reset}
            className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm text-primary-foreground"
          >
            Try again · Спробувати ще раз
          </button>
        </div>
      </body>
    </html>
  );
}
