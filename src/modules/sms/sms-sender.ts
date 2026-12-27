/** Sends one text message through whichever vendor is configured. An abstract class, so Nest can inject it by type. */
export abstract class SmsSender {
  /** False until the vendor's keys are set. */
  abstract isConfigured(): boolean;

  /** `to` is in international format (+91…). Resolves once the vendor has accepted the message; throws otherwise. */
  abstract send(to: string, text: string): Promise<void>;
}
