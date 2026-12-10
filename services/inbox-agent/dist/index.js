import cors from "cors";
import express from "express";
import { loadConfig } from "./config.js";
import { createAuthMiddleware } from "./security.js";
import { createRepository } from "./database/repository.js";
import { KnowledgeBrainClient } from "./knowledge-client/client.js";
import { createEmailProvider } from "./email/provider.js";
import { InboxAiAgent } from "./agents/inboxAiAgent.js";
import { createInboxRouter, seedDatasetEmails } from "./api/routes.js";
async function main() {
    const config = loadConfig();
    const repo = createRepository(config);
    await repo.init();
    const kbClient = new KnowledgeBrainClient(config);
    const emailProvider = createEmailProvider(config);
    const aiAgent = new InboxAiAgent(config, kbClient);
    const ctx = { config, repo, aiAgent, emailProvider };
    await seedDatasetEmails(ctx);
    const app = express();
    app.use(cors({ origin: config.corsOrigins, credentials: true }));
    app.use(express.json({ limit: "2mb" }));
    app.get("/health", (_req, res) => {
        res.json({ status: "ok", service: "inbox-agent", ai_mode: config.aiMode });
    });
    app.use("/api/v1/inbox", createAuthMiddleware(config), createInboxRouter(ctx));
    app.listen(config.port, () => {
        console.log(`Inbox Agent listening on port ${config.port} (ai_mode=${config.aiMode})`);
    });
}
main().catch((err) => {
    console.error("Failed to start Inbox Agent:", err);
    process.exit(1);
});
