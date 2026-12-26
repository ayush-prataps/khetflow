import { networkInterfaces } from 'node:os';
import { createApp } from './app.ts';
import { config } from './config.ts';
import { sendWaitingMessages } from './rules/messages.ts';
import { remindUnpaid } from './rules/payments.ts';

createApp().listen(config.port, () => {
  const wifi = Object.values(networkInterfaces())
    .flat()
    .find((address) => address?.family === 'IPv4' && !address.internal);
  console.log(`KhetFlow is ready on http://localhost:${config.port}`);
  if (wifi) console.log(`On a phone on the same Wi-Fi: http://${wifi.address}:${config.port}`);
});

// Anything saved just before a restart still goes out.
void sendWaitingMessages();

// Reminders about unpaid bills go out by themselves. A bill is asked for once a week at most, so
// looking often sends nothing twice.
const askForMoney = () =>
  void remindUnpaid().catch((error: unknown) => console.error('Reminders were not sent:', error));
askForMoney();
setInterval(askForMoney, 10 * 60_000);
