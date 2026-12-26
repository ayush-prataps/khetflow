// Every Hindi message a farmer gets, in simple words. Names are written the way staff typed them.
import { dayHi as day, timeHi as time } from '@shared/format.ts';
import { MACHINES_HI, type PayMethod } from '@shared/labels.ts';

const SIGNED = '- धरती एग्री रेंटल्स';

const lines = (...all: (string | false | undefined)[]) => all.filter(Boolean).join('\n');

interface About {
  farmer: string;
  token: number;
  code: string;
}
const what = (b: About) => `${MACHINES_HI[b.code] ?? b.code} (बुकिंग ${b.token})`;

export const booked = (
  b: About & {
    start?: Date;
    /** Tools only: the days, and the place in line. */
    collect?: { from: string; to: string; turn: number };
    field?: { name: string; acres: number; village: string };
  },
) =>
  lines(
    `नमस्ते ${b.farmer} जी। आपकी बुकिंग हो गई है।`,
    `क्या: ${what(b)}`,
    b.field && `खेत: ${b.field.name}, ${b.field.acres} एकड़, गाँव ${b.field.village}`,
    b.start && `कब: ${day(b.start)}, ${time(b.start)}`,
    b.collect && `कब: ${day(b.collect.from)} को ऑफ़िस से ले जाएँ, ${day(b.collect.to)} तक लौटाएँ`,
    b.collect && `आपकी बारी: ${b.collect.turn}। ₹1,000 जमा लगेगा, जो वापस मिलता है।`,
    SIGNED,
  );

const WHY = {
  RAIN: 'बारिश के कारण खेत गीले हैं।',
  LEAVE: 'हमारे ड्राइवर उस दिन नहीं आ सकते।',
  REPAIR: 'मशीन ख़राब हो गई है।',
};
type Why = keyof typeof WHY;

export const moved = (b: About & { why: Why; start: Date }) =>
  lines(
    `नमस्ते ${b.farmer} जी। ${WHY[b.why]}`,
    `${what(b)} अब इस समय आएगी:`,
    `${day(b.start)}, ${time(b.start)}`,
    `यह समय ठीक न हो तो हमें फ़ोन करें।`,
    SIGNED,
  );

export const calledOff = (b: About & { why: Why }) =>
  lines(
    `नमस्ते ${b.farmer} जी। ${WHY[b.why]}`,
    `अगले 7 दिन सब मशीनें भरी हुई हैं, इसलिए ${what(b)} रद्द करनी पड़ी। हमें खेद है।`,
    `नया दिन चुनने के लिए हमें फ़ोन करें। आपसे कोई पैसा नहीं लिया गया है।`,
    SIGNED,
  );

/** The rest of a field that was left half done. */
export const restBooked = (b: About & { acres: number; start: Date }) =>
  lines(
    `नमस्ते ${b.farmer} जी। आपका ${b.acres} एकड़ खेत बाकी है।`,
    `${what(b)} फिर आएगी: ${day(b.start)}, ${time(b.start)}`,
    `आपको फिर से बुकिंग नहीं करनी है।`,
    SIGNED,
  );

/** After every harvest, with what burning the stubble would cost the farmer. */
export const strawBooked = (b: About & { start: Date }) =>
  lines(
    `नमस्ते ${b.farmer} जी। आपकी कटाई हो गई है।`,
    `भूसा बनाने के लिए ${what(b)} आएगी: ${day(b.start)}, ${time(b.start)}`,
    `पराली न जलाएँ। जलाने पर एक साल तक किसान सम्मान निधि और MSP पर बिक्री बंद हो जाती है।`,
    `नहीं चाहिए तो हमें फ़ोन करें।`,
    SIGNED,
  );

export const toolLate = (
  b: About & { tag: string; due: string; lateDays: number; rupees: string },
) =>
  lines(
    `नमस्ते ${b.farmer} जी। ${MACHINES_HI[b.code] ?? b.code} (${b.tag}) ${day(b.due)} को लौटाना था।`,
    `${b.lateDays} दिन देर हो चुकी है। हर दिन ${b.rupees} और लगता है।`,
    `कृपया आज ही ऑफ़िस में लौटा दें।`,
    SIGNED,
  );

/** 'Rabi 2026-27' as farmers write it. */
const seasonName = (season: string) => season.replace('Rabi', 'रबी').replace('Kharif', 'ख़रीफ़');

/** A receipt. Whoever gave cash in the field sees at once that the office knows. */
export const paymentReceived = (p: {
  farmer: string;
  rupees: string;
  method: PayMethod;
  /** Nothing is left when the bill is fully paid. */
  left: string | null;
}) =>
  lines(
    `नमस्ते ${p.farmer} जी। आपके ${p.rupees} मिल गए (${p.method === 'CASH' ? 'नकद' : 'UPI'})।`,
    p.left ? `अब ${p.left} बाकी हैं।` : 'आपका पूरा हिसाब चुकता है। धन्यवाद।',
    SIGNED,
  );

/** Taking a payment back is told too, so nobody can quietly remove money a farmer gave. */
export const paymentUndone = (p: { farmer: string; rupees: string; left: string }) =>
  lines(
    `नमस्ते ${p.farmer} जी। ${p.rupees} का भुगतान गलती से लिखा गया था, इसलिए हटा दिया है।`,
    `अब ${p.left} बाकी हैं।`,
    `कुछ गलत लगे तो हमें फ़ोन करें।`,
    SIGNED,
  );

export const billDue = (b: { farmer: string; bill: number; season: string; rupees: string }) =>
  lines(
    `नमस्ते ${b.farmer} जी। बिल ${b.bill} (${seasonName(b.season)}) के ${b.rupees} बाकी हैं।`,
    `ऑफ़िस में या हमारे ऑपरेटर को नकद या UPI से दे सकते हैं।`,
    `फ़सल बिकने के बाद देना हो तो हमें फ़ोन करके तारीख़ बता दें।`,
    SIGNED,
  );
