import { day, dayHi, rupees, time, timeHi, weekday } from '@shared/format.ts';
import { AREA_UNITS, CROPS, MACHINES_HI } from '@shared/labels.ts';

const UNITS_HI = { HOUR: 'घंटा', ACRE: 'एकड़', DAY: 'दिन' };
const UNITS_EN = { HOUR: 'hour', ACRE: 'acre', DAY: 'day' };
type Unit = keyof typeof UNITS_EN;

/** Every word on the farmer's page, in Hindi and in English. */
const hindi = {
  hello: (name: string) => `नमस्ते, ${name}`,
  other: 'English',
  logOut: 'बाहर निकलें',
  yourWork: 'आपका काम',
  nothing: 'अभी कोई बुकिंग नहीं है।',
  machine: (code: string, _name: string) => MACHINES_HI[code] ?? _name,
  when: (at: string) => `${dayHi(at)}, ${timeHi(at)}`,
  onDay: (value: string) => dayHi(value),
  comes: (name: string) => `${name} आएंगे`,
  working: 'काम चल रहा है',
  collect: (value: string) => `${dayHi(value)} को ऑफिस से ले जाएं`,
  after: 'पिछले काम के बाद अपने आप बुक हुआ',
  cancel: 'रद्द करें',
  cancelAsk: 'यह बुकिंग रद्द करें?',
  cancelNote: 'यह समय किसी और किसान को मिल जाएगा।',
  yesCancel: 'हां, रद्द करें',
  withYou: 'आपके पास',
  bringBack: (value: string) => `${dayHi(value)} तक लौटाएं`,
  late: 'देर हो गई है। हर दिन का किराया लगेगा।',
  deposit: (paise: number) => `${rupees(paise)} जमा हैं, लौटाने पर वापस मिलेंगे`,
  book: 'मशीन बुक करें',
  which: 'आपको क्या चाहिए?',
  search: 'मशीन या काम खोजें',
  searchHint: 'जैसे: बुवाई, कटाई, ट्रैक्टर',
  noMatch: 'इस नाम की कोई मशीन नहीं मिली। नीचे सब हैं।',
  from: (at: string) => `खाली: ${dayHi(at)}, ${timeHi(at)}`,
  full: 'अगले 7 दिन खाली नहीं है',
  left: (n: number) => (n ? `${n} मौजूद हैं` : 'अभी कोई खाली नहीं'),
  price: (paise: number, unit: string) => `${rupees(paise)} प्रति ${UNITS_HI[unit as Unit]}`,
  back: 'वापस',
  whichField: 'कौन सा खेत?',
  noField: 'आपका कोई खेत लिखा नहीं है। ऑफिस को फोन करें।',
  acres: (value: number) => `${value} एकड़`,
  crop: 'कौन सी फसल?',
  crops: { WHEAT: 'गेहूं', SOYBEAN: 'सोयाबीन', OTHER: 'दूसरी' } as Record<keyof typeof CROPS, string>,
  tool: { collect: 'किस दिन ले जाएंगे?', back: 'किस दिन लौटाएंगे?' },
  toolNote: '₹1,000 जमा करना होगा, जो लौटाने पर वापस मिलेगा।',
  bookNow: 'बुक करें',
  booked: 'बुक हो गया',
  bill: 'आपका बिल',
  billNote: 'ऑफिस में या हमारे ऑपरेटर को नकद या UPI से दें। हर भुगतान का संदेश आएगा।',
  total: 'कुल',
  paid: 'दे चुके',
  before: 'पिछले बिल का बाकी',
  leftToPay: 'बाकी',
  allPaid: 'पूरा हिसाब चुकता',
  promised: (value: string) => `आपने ${dayHi(value)} को देने को कहा है।`,
  messages: 'संदेश',
  listen: 'सुनें',
  call: 'ऑफिस को फोन करें',
  failed: 'यह नहीं हो पाया। दोबारा कोशिश करें या ऑफिस को फोन करें।',
  start: 'कितने बजे से?',
  end: 'कितने बजे तक?',
  day: 'किस दिन?',
  length: (minutes: number) =>
    [minutes >= 60 && `${Math.floor(minutes / 60)} घंटे`, minutes % 60 && `${minutes % 60} मिनट`]
      .filter(Boolean)
      .join(' '),
  needs: (length: string) => `इस खेत में लगभग ${length} लगेंगे।`,
  tooShort: (length: string) => `इस खेत के लिए कम से कम ${length} चाहिए।`,
  tooBig: 'यह खेत एक दिन में पूरा नहीं होगा। ऑफिस को फोन करें।',
  already: (at: string) => `इस खेत के लिए यह मशीन पहले से बुक है: ${at}`,
  notFree: 'इस समय मशीन खाली नहीं है। ऊपर से खाली समय चुनें।',
  rainy: 'इस दिन बारिश है। मशीनें नहीं चलेंगी।',
  dayPlan: (name: string, value: string) => `${name}, ${dayHi(value)}`,
  busy: 'भरा है',
  free: 'खाली',
  take: 'यह समय लें',
  next: (at: string) => `अगला खाली समय: ${dayHi(at)}, ${timeHi(at)}`,
  clock: (at: string | Date) => timeHi(at),
};

export type Words = typeof hindi;

const english: Words = {
  hello: (name) => `Hello, ${name}`,
  other: 'हिंदी',
  logOut: 'Log out',
  yourWork: 'Your work',
  nothing: 'No booking yet.',
  machine: (_code, name) => name,
  when: (at) => `${weekday(at)} ${day(at)}, ${time(at)}`,
  onDay: (value) => `${weekday(value)} ${day(value)}`,
  comes: (name) => `${name} will come`,
  working: 'Work is going on',
  collect: (value) => `Collect it from the office on ${weekday(value)} ${day(value)}`,
  after: 'Booked by itself after the work before',
  cancel: 'Cancel',
  cancelAsk: 'Cancel this booking?',
  cancelNote: 'The time goes to another farmer.',
  yesCancel: 'Yes, cancel',
  withYou: 'With you',
  bringBack: (value) => `Bring back by ${weekday(value)} ${day(value)}`,
  late: 'This is late. Each extra day is charged.',
  deposit: (paise) => `${rupees(paise)} deposit, given back when you return it`,
  book: 'Book a machine',
  which: 'What do you need?',
  search: 'Search for a machine or work',
  searchHint: 'For example: sowing, harvest, tractor',
  noMatch: 'No machine with this name. Here are all of them.',
  from: (at) => `Free from ${weekday(at)} ${day(at)}, ${time(at)}`,
  full: 'Full for the next 7 days',
  left: (n) => (n ? `${n} left` : 'None free now'),
  price: (paise, unit) => `${rupees(paise)} per ${UNITS_EN[unit as Unit]}`,
  back: 'Back',
  whichField: 'Which field?',
  noField: 'No field is saved for you yet. Please call the office.',
  acres: (value) => `${value} ${AREA_UNITS.ACRE}${value === 1 ? '' : 's'}`,
  crop: 'Which crop?',
  crops: CROPS,
  tool: { collect: 'When will you collect it?', back: 'When will you bring it back?' },
  toolNote: 'A ₹1,000 deposit is taken, and given back when you return it.',
  bookNow: 'Book',
  booked: 'Booked',
  bill: 'Your bill',
  billNote: 'Pay at the office or to our operator, by cash or UPI. You get a message each time.',
  total: 'Total',
  paid: 'Paid',
  before: 'Left from earlier bills',
  leftToPay: 'Left to pay',
  allPaid: 'Everything is paid',
  promised: (value) => `You said you will pay on ${weekday(value)} ${day(value)}.`,
  messages: 'Messages',
  listen: 'Listen',
  call: 'Call the office',
  failed: 'That did not work. Try again or call the office.',
  start: 'From what time?',
  end: 'Until what time?',
  day: 'Which day?',
  length: (minutes) =>
    [minutes >= 60 && `${Math.floor(minutes / 60)} hr`, minutes % 60 && `${minutes % 60} min`]
      .filter(Boolean)
      .join(' '),
  needs: (length) => `This field takes about ${length}.`,
  tooShort: (length) => `This field needs at least ${length}.`,
  tooBig: 'This field cannot be done in one day. Please call the office.',
  already: (at) => `You have already booked this for this field: ${at}`,
  notFree: 'The machine is not free at this time. Choose a free time above.',
  rainy: 'It rains on this day. Machines stay in.',
  dayPlan: (name, value) => `${name}, ${weekday(value)} ${day(value)}`,
  busy: 'Busy',
  free: 'Free',
  take: 'Take this time',
  next: (at) => `Next free time: ${weekday(at)} ${day(at)}, ${time(at)}`,
  clock: (at) => time(at),
};

/** What people call the work, so searching for "buwai" or "कटाई" finds the machine. */
const ALSO_CALLED: Record<string, string> = {
  ROTAVATOR: 'जुताई खेत तैयार jutai ploughing plowing rotavator tractor',
  SEED_DRILL: 'बुवाई बोनी बीज buwai boni sowing seed drill tractor',
  HARVESTER: 'कटाई फसल थ्रेशर katai harvest cutting combine',
  STRAW_REAPER: 'भूसा पराली नरवाई bhusa parali narwai straw stubble',
  SPRAYER: 'दवा छिड़काव dawa chidkav spray medicine',
  WATER_PUMP: 'सिंचाई मोटर पानी sinchai motor pani irrigation',
};
/** Finds a machine by its name or its work, in Hindi or English, whatever the page shows. */
export const isFound = (search: string, code: string, name: string) =>
  search
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) =>
      `${name} ${MACHINES_HI[code]} ${ALSO_CALLED[code]}`.toLowerCase().includes(word),
    );

export const WORDS = { hi: hindi, en: english };
export type Language = keyof typeof WORDS;
