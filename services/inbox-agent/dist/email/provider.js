import crypto from "node:crypto";
export class MockEmailProvider {
    sentOutbox = [];
    async sendReply(params) {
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
export function createEmailProvider(config) {
    // SMTP/external credentials can be wired here when EMAIL_PROVIDER=smtp and SMTP_HOST is set.
    if (config.emailProvider === "smtp" && process.env.SMTP_HOST) {
        return new MockEmailProvider();
    }
    return new MockEmailProvider();
}
