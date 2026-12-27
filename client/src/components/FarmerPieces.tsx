import { ArrowLeft, Phone, Volume2 } from 'lucide-react';
import { phoneNumber } from '@shared/format.ts';
import type { FarmerPageData } from '../lib/types.ts';
import type { Words } from '../lib/words.ts';
import { BIG, Button, PhoneMessage } from './ui.tsx';

// Small pieces of the farmer's screens.

export const Back = ({ words, onBack }: { words: Words; onBack: () => void }) => (
  <Button look="quiet" className="-ml-4" onClick={onBack}>
    <ArrowLeft className="size-5" aria-hidden /> {words.back}
  </Button>
);

export const CallOffice = ({ data, words }: { data: FarmerPageData; words: Words }) =>
  data.office && (
    <a
      href={`tel:${data.office.phone}`}
      className={`${BIG} border-line hover:bg-shade flex items-center justify-center gap-2 rounded-lg border font-medium`}
    >
      <Phone className="size-5" aria-hidden /> {words.call}, {phoneNumber(data.office.phone)}
    </a>
  );

/** The phone reads the message out, for farmers who would rather listen. */
export function Spoken({ body, words }: { body: string; words: Words }) {
  const listen = () => {
    const speech = new SpeechSynthesisUtterance(body);
    speech.lang = 'hi-IN';
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(speech);
  };
  return (
    <>
      <PhoneMessage body={body} />
      {'speechSynthesis' in window && (
        <Button look="quiet" onClick={listen}>
          <Volume2 className="size-5" aria-hidden /> {words.listen}
        </Button>
      )}
    </>
  );
}
