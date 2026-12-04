'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Camera, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Detector = { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> };
type DetectorClass = {
  new (options: { formats: string[] }): Detector;
  getSupportedFormats(): Promise<string[]>;
};

/**
 * The browser's own BarcodeDetector where it reads QR codes (Chrome on
 * Android), else the zxing-wasm ponyfill, loaded only when needed and served
 * from our own /zxing folder (see scripts/copy-zxing-wasm.mjs).
 */
async function createDetector(): Promise<Detector> {
  const Native = (window as unknown as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  if (Native) {
    try {
      if ((await Native.getSupportedFormats()).includes('qr_code'))
        return new Native({ formats: ['qr_code'] });
    } catch {
      // fall through to the ponyfill
    }
  }
  const { BarcodeDetector, prepareZXingModule } = await import('barcode-detector/ponyfill');
  prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) =>
        path.endsWith('.wasm') ? `/zxing/${path}` : prefix + path,
    },
  });
  return new BarcodeDetector({ formats: ['qr_code'] });
}

/**
 * Read a code with the camera, or type it. A USB or Bluetooth scanner works
 * too: it "types" what it reads into the focused field and presses Enter.
 * `onCode` gets the raw text; the caller decides what it means and returns an
 * error message to show, or null when it's done (the dialog then closes).
 */
export function ScanDialog({
  open,
  title,
  onCode,
  onClose,
}: {
  open: boolean;
  title: string;
  onCode: (text: string) => string | null;
  onClose: () => void;
}) {
  const t = useTranslations('Scan');
  const uid = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [cameraError, setCameraError] = useState('');
  const [problem, setProblem] = useState('');
  const onCodeRef = useRef(onCode);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCodeRef.current = onCode;
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  // Camera on while the dialog is open; every stream and timer stops on close.
  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    let stopped = false;
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      if (stopped || !video.current) return;
      video.current.srcObject = stream;
      await video.current.play();
      const detector = await createDetector();
      let busy = false;
      timer = setInterval(async () => {
        const v = video.current;
        if (busy || stopped || !v || v.readyState < 2) return;
        busy = true;
        try {
          const [code] = await detector.detect(v);
          if (code?.rawValue && !stopped) {
            const error = onCodeRef.current(code.rawValue);
            if (error) setProblem(error);
            else onCloseRef.current();
          }
        } catch {
          // a frame that couldn't be read: try the next one
        } finally {
          busy = false;
        }
      }, 300);
    };
    start().catch((e: unknown) =>
      setCameraError(
        e instanceof DOMException && e.name === 'NotAllowedError' ? t('denied') : t('noCamera'),
      ),
    );
    return () => {
      stopped = true;
      clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [open, t]);

  const submit = (formData: FormData) => {
    const text = String(formData.get('code') ?? '');
    const error = onCode(text);
    if (error) setProblem(error);
    else onClose();
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${uid}-title`}
      onClose={onClose}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-lg border p-0 shadow-xl backdrop:bg-black/50"
    >
      <div className="space-y-4 p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 id={`${uid}-title`} className="flex items-center gap-2 text-lg font-semibold">
            <Camera aria-hidden className="size-5" />
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="rounded p-1 text-muted-foreground hover:bg-hover"
          >
            <X aria-hidden className="size-5" />
          </button>
        </div>

        {open && (
          <div className="relative aspect-square overflow-hidden rounded-md bg-black">
            <video ref={video} muted playsInline className="size-full object-cover" />
            {/* viewfinder */}
            <div className="pointer-events-none absolute inset-[18%] rounded-lg border-2 border-white/80" />
            {cameraError && (
              <p className="absolute inset-x-3 bottom-3 rounded bg-black/70 p-2 text-center text-sm text-white">
                {cameraError}
              </p>
            )}
          </div>
        )}

        <form action={submit} className="space-y-2">
          <label htmlFor={`${uid}-code`} className="text-sm text-muted-foreground">
            {t('typeHint')}
          </label>
          <div className="flex gap-2">
            {/* Focused, so a hardware scanner's keystrokes land here. */}
            <Input
              id={`${uid}-code`}
              name="code"
              autoFocus
              autoComplete="off"
              placeholder="KYIV A-01-02"
              onChange={() => setProblem('')}
            />
            <Button type="submit">{t('open')}</Button>
          </div>
        </form>
        {problem && (
          <p role="alert" className="text-sm text-rose-700">
            {problem}
          </p>
        )}
      </div>
    </dialog>
  );
}
