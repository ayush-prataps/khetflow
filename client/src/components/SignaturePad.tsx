import { useEffect, useRef, type PointerEvent } from 'react';
import { Button } from './ui.tsx';

/** A box to sign in with a finger. Gives the picture after every stroke, or null when cleared. */
export function SignaturePad(props: { signed: boolean; onChange: (picture: Blob | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  useEffect(() => {
    // Sharp lines on a phone need more dots than the box is wide.
    const canvas = ref.current!;
    const dots = window.devicePixelRatio || 1;
    canvas.width = canvas.clientWidth * dots;
    canvas.height = canvas.clientHeight * dots;
    const pen = canvas.getContext('2d')!;
    pen.scale(dots, dots);
    Object.assign(pen, {
      lineWidth: 3,
      lineCap: 'round',
      lineJoin: 'round',
      strokeStyle: '#17211b',
    });
  }, []);
  const at = (event: PointerEvent) => {
    const box = ref.current!.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top] as const;
  };
  const down = (event: PointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drawing.current = true;
    const pen = ref.current!.getContext('2d')!;
    pen.beginPath();
    pen.moveTo(...at(event));
  };
  const move = (event: PointerEvent) => {
    if (!drawing.current) return;
    const pen = ref.current!.getContext('2d')!;
    pen.lineTo(...at(event));
    pen.stroke();
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    ref.current!.toBlob(props.onChange, 'image/png');
  };
  const clear = () => {
    const canvas = ref.current!;
    canvas.getContext('2d')!.clearRect(0, 0, canvas.width, canvas.height);
    props.onChange(null);
  };
  return (
    <div>
      <div className="flex min-h-11 items-center justify-between">
        <p className="font-medium">Sign here with a finger</p>
        {props.signed && (
          <Button look="quiet" onClick={clear}>
            Clear
          </Button>
        )}
      </div>
      <canvas
        ref={ref}
        role="img"
        aria-label="Signature box"
        className="border-soft block h-44 w-full touch-none rounded-lg border-2 border-dashed bg-white"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      />
    </div>
  );
}
