// Every message a farmer can receive, in simple Hindi.
import { dayInHindi } from '@shared/format.ts';

const SIGNED = '- धरती एग्री रेंटल्स';
const dates = (from: string, to: string) =>
  from === to ? dayInHindi(from) : `${dayInHindi(from)} से ${dayInHindi(to)}`;

export const callNoted = () => `नमस्ते। आपका कॉल हमें मिल गया है। हम जल्दी ही आपको फ़ोन करेंगे।\n${SIGNED}`;

export interface BookedDetails {
  name: string;
  token: number;
  rental: string;
  turn: number;
  wantedFrom: string;
  wantedTo: string;
  field?: { name: string; acres: number; village: string };
}

export const booked = (b: BookedDetails) =>
  [
    `नमस्ते ${b.name} जी। आपकी बुकिंग हो गई है।`,
    `बुकिंग नंबर: ${b.token}`,
    `क्या चाहिए: ${b.rental}`,
    b.field && `खेत: ${b.field.name}, ${b.field.acres} एकड़, गाँव ${b.field.village}`,
    `कब चाहिए: ${dates(b.wantedFrom, b.wantedTo)}`,
    `आपकी बारी: ${b.turn}`,
    `दिन और समय तय होते ही बताएँगे।`,
    SIGNED,
  ]
    .filter(Boolean)
    .join('\n');

export const groupBooked = (families: number, rental: string, from: string, to: string) =>
  `नमस्ते। ${families} परिवारों की बुकिंग हो गई है।\nक्या चाहिए: ${rental}\nकब चाहिए: ${dates(from, to)}\nहर परिवार को उसका बुकिंग नंबर अलग से भेजा है।\n${SIGNED}`;

export const cancelled = (name: string, token: number) =>
  `नमस्ते ${name} जी। आपकी बुकिंग नंबर ${token} रद्द कर दी गई है। दोबारा चाहिए तो हमें फ़ोन करें।\n${SIGNED}`;
