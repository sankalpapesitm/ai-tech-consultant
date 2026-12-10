import crypto from "node:crypto";
import type { InboxConfig } from "../config.js";

export interface SendEmailResult {
  provider: string;
  messageId: string;
  dryRun: boolean;
  deliveredAt: string;
}

export interface EmailProvider {
  sendReply(params: {
    to: string;
    subject: string;
    body: string;
    dryRun: boolean;
  }): Promise<SendEmailResult>;
}

export class MockEmailProvider implements EmailProvider {
  public readonly sentOutbox: Array<{
    messageId: string;
    to: string;
    subject: string;
    body: string;
    dryRun: boolean;
    deliveredAt: string;
  }> = [];

  async sendReply(params: {
    to: string;
    subject: string;
    body: string;
    dryRun: boolean;
  }): Promise<SendEmailResult> {
    const messageId = `mock-msg-${crypto.randomUUID()}`;
    const deliveredAt = new Date().toISOString();
    this.sentOutbox.push({
      messageId,
      to: params.to,
      subject: params.subject,
      body: params.body,
      dryRun: params.dryRun,
      deliveredAt,
    });
    return {
      provider: "mock",
      messageId,
      dryRun: params.dryRun,
      deliveredAt,
    };
  }
}

export function createEmailProvider(config: InboxConfig): EmailProvider {
  // SMTP/external credentials can be wired here when EMAIL_PROVIDER=smtp and SMTP_HOST is set.
  if (config.emailProvider === "smtp" && process.env.SMTP_HOST) {
    return new MockEmailProvider();
  }
  return new MockEmailProvider();
}
