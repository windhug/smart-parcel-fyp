import type { NotificationCategory, PrismaClient } from "../generated/prisma/client.js";

// This application sends only to a Resident's private numeric chat.
export function privateTelegramId(value: unknown): string | null {
  if (typeof value !== "string" || !/^[1-9][0-9]{0,15}$/.test(value)) return null;
  return Number.isSafeInteger(Number(value)) ? value : null;
}

export interface TelegramSender {
  sendMessage(destinationId: string, message: string): Promise<void>;
}

export class TelegramBotApiSender implements TelegramSender {
  constructor(
    private readonly botToken: string | undefined,
    private readonly request: typeof fetch = fetch,
  ) {}

  async sendMessage(destinationId: string, message: string): Promise<void> {
    if (!this.botToken) throw new Error("Telegram is not configured.");
    const response = await this.request(`https://api.telegram.org/bot${this.botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: destinationId, text: message }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) throw new Error("Telegram request failed.");
    const result: unknown = await response.json().catch(() => null);
    if (typeof result !== "object" || result === null || !("ok" in result) || result.ok !== true) {
      throw new Error("Telegram did not accept the message.");
    }
  }
}

export async function dispatchTelegramAlert(
  database: PrismaClient,
  sender: TelegramSender,
  now: () => Date,
  input: {
    residentId: string;
    parcelId: string;
    category: NotificationCategory;
    title: string;
    message: string;
  },
): Promise<void> {
  try {
    const resident = await database.resident.findUnique({
      where: { id: input.residentId },
      select: { telegramChatId: true },
    });
    const destination = privateTelegramId(resident?.telegramChatId);
    if (!destination) return;

    const createdAt = now();
    const notification = await database.notification.create({
      data: {
        residentId: input.residentId,
        parcelId: input.parcelId,
        channel: "TELEGRAM",
        category: input.category,
        status: "PENDING",
        title: input.title,
        message: input.message,
        createdAt,
      },
      select: { id: true },
    });

    try {
      await sender.sendMessage(destination, input.message);
      await database.notification.update({
        where: { id: notification.id },
        data: { status: "SENT", sentAt: now() },
      });
    } catch {
      await database.notification.update({
        where: { id: notification.id },
        data: { status: "FAILED" },
      }).catch(() => undefined);
    }
  } catch {
    // A notification transport or notification-log failure must not undo a parcel event.
  }
}
