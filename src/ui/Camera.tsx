import { useEffect, useRef, useState } from 'preact/hooks';
import { Button } from './parts';

interface DetectedBarcode {
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcode[]>;
}
interface BarcodeDetectorCtor {
  new (opts?: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats(): Promise<string[]>;
}

const WANTED = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'];

export const cameraSupported = (): boolean =>
  typeof window !== 'undefined' &&
  'BarcodeDetector' in window &&
  !!navigator.mediaDevices?.getUserMedia;

/**
 * Live camera scanning with the platform BarcodeDetector. After a read it waits for the
 * barcode to leave the frame before it will accept another, so holding the phone still
 * does not count the same item over and over.
 */
export function Camera({
  onCode,
  onClose,
}: {
  onCode: (code: string) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;

  useEffect(() => {
    if (!cameraSupported()) {
      setError(
        'This browser cannot read barcodes with the camera. Use a Bluetooth or USB scanner, or type the code.',
      );
      return;
    }
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer = 0;
    let armed = true;

    void (async () => {
      try {
        const Detector = (window as unknown as { BarcodeDetector: BarcodeDetectorCtor })
          .BarcodeDetector;
        const supported = await Detector.getSupportedFormats();
        const formats = WANTED.filter((f) => supported.includes(f));
        if (formats.length === 0) throw new Error('No supported barcode formats');
        const detector = new Detector({ formats });
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
          audio: false,
        });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play();
        setReady(true);
        const loop = async () => {
          if (stopped) return;
          try {
            const found = await detector.detect(video);
            const code = found[0]?.rawValue;
            if (code && armed) {
              armed = false;
              onCodeRef.current(code);
            } else if (!code) {
              armed = true;
            }
          } catch {
            /* a single failed frame is fine */
          }
          timer = window.setTimeout(() => void loop(), 140);
        };
        void loop();
      } catch (err) {
        const name = err instanceof DOMException ? err.name : '';
        setError(
          name === 'NotAllowedError'
            ? 'Camera permission was denied. Allow it in the browser settings, or use a scanner or the keyboard.'
            : name === 'NotFoundError'
              ? 'No camera found on this device.'
              : 'The camera could not be started. Use a scanner or type the code.',
        );
      }
    })();

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div class="camera" role="region" aria-label="Camera scanner">
      {error ? (
        <p class="banner banner-warn" role="alert">
          {error}
        </p>
      ) : (
        <div class="camera-view">
          <video ref={videoRef} playsInline muted aria-label="Camera preview" />
          <div class="camera-guide" aria-hidden="true" />
          {!ready && <p class="camera-wait">Starting camera…</p>}
        </div>
      )}
      <Button class="btn-block" icon="x" onClick={onClose}>
        Close camera
      </Button>
    </div>
  );
}
