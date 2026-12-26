/** A real SMS or WhatsApp provider would replace this one object and nothing else. */
export interface MessageSender {
  send(toPhone: string, body: string): Promise<void>;
}

/** Simulated: the message is kept in our own outbox and never leaves this computer. */
export const sender: MessageSender = {
  async send() {},
};
