import { networkInterfaces } from 'node:os';
import { createApp } from './app.ts';
import { config } from './config.ts';
import { sendWaitingMessages } from './rules/messages.ts';

createApp().listen(config.port, () => {
  const wifi = Object.values(networkInterfaces())
    .flat()
    .find((address) => address?.family === 'IPv4' && !address.internal);
  console.log(`KhetFlow is ready on http://localhost:${config.port}`);
  if (wifi) console.log(`On a phone on the same Wi-Fi: http://${wifi.address}:${config.port}`);
});

// Anything saved just before a restart still goes out.
void sendWaitingMessages();
