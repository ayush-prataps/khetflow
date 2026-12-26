// The one message a farmer gets: a simple Hindi confirmation of the booking.
// All Hindi in the app is in this file. Names are written the way staff typed them.
import { INDIA } from '@shared/format.ts';

const MACHINES: Record<string, string> = {
  ROTAVATOR: 'ट्रैक्टर + रोटावेटर',
  SEED_DRILL: 'सीड ड्रिल',
  HARVESTER: 'कंबाइन हार्वेस्टर',
  STRAW_REAPER: 'स्ट्रॉ रीपर',
  SPRAYER: 'बैटरी स्प्रेयर',
  WATER_PUMP: 'पानी का पंप',
};

const day = (value: string) =>
  new Date(value).toLocaleDateString('hi-IN', { day: 'numeric', month: 'long', timeZone: INDIA });

export interface BookedDetails {
  name: string;
  token: number;
  rental: { code: string; name: string };
  turn: number;
  wantedFrom: string;
  wantedTo: string;
  field?: { name: string; acres: number; village: string };
}

export const booked = (b: BookedDetails) =>
  [
    `नमस्ते ${b.name} जी। आपकी बुकिंग हो गई है।`,
    `बुकिंग नंबर: ${b.token}`,
    `क्या चाहिए: ${MACHINES[b.rental.code] ?? b.rental.name}`,
    b.field && `खेत: ${b.field.name}, ${b.field.acres} एकड़, गाँव ${b.field.village}`,
    `कब चाहिए: ${b.wantedFrom === b.wantedTo ? day(b.wantedFrom) : `${day(b.wantedFrom)} से ${day(b.wantedTo)}`}`,
    `आपकी बारी: ${b.turn}`,
    `दिन और समय तय होते ही बताएँगे।`,
    `- धरती एग्री रेंटल्स`,
  ]
    .filter(Boolean)
    .join('\n');
