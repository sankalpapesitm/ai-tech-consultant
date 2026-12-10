import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface InboxConfig {
  port: number;
  aiMode: "mock" | "live";
  anthropicApiKey: string;
  claudeModel: string;
  claudeSecondaryModel: string;
  databaseUrl: string;
  knowledgeBrainUrl: string;
  jwtSecret: string;
  internalApiKey: string;
  corsOrigins: string[];
  emailProvider: "mock" | "smtp";
  automationThreshold: number;
  automationDryRun: boolean;
  rateLimitWindowMs: number;
  rateLimitMaxRequests: number;
  seedEmailsPath: string;
}

export function loadConfig(): InboxConfig {
  const aiModeRaw = (process.env.AI_MODE ?? "mock").toLowerCase();
  const anthropicApiKey = process.env.ANTHROPIC_API_KEY ?? "";
  const aiMode: "mock" | "live" = aiModeRaw === "live" && anthropicApiKey.trim().length > 0 ? "live" : "mock";

  return {
    port: Number(process.env.PORT ?? 8002),
    aiMode,
    anthropicApiKey,
    claudeModel: process.env.CLAUDE_MODEL ?? "claude-sonnet-4-20250514",
    claudeSecondaryModel: process.env.CLAUDE_SECONDARY_MODEL ?? "claude-3-5-haiku-20241022",
    databaseUrl: process.env.DATABASE_URL ?? "sqlite://./inbox_agent.db",
    knowledgeBrainUrl: (process.env.KNOWLEDGE_BRAIN_URL ?? "http://localhost:8001").replace(/\/$/, ""),
    jwtSecret: process.env.JWT_SECRET ?? "dev-jwt-secret-change-in-production-32chars",
    internalApiKey: process.env.INTERNAL_API_KEY ?? "dev-internal-api-key-change-in-production",
    corsOrigins: (process.env.CORS_ORIGINS ?? "http://localhost:5173,http://localhost:3000")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    emailProvider: (process.env.EMAIL_PROVIDER ?? "mock").toLowerCase() === "smtp" ? "smtp" : "mock",
    automationThreshold: Math.max(1, Number(process.env.AUTOMATION_CONSECUTIVE_THRESHOLD ?? 20)),
    automationDryRun: (process.env.AUTOMATION_DRY_RUN ?? "true").toLowerCase() !== "false",
    rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS ?? 60000),
    rateLimitMaxRequests: Number(process.env.RATE_LIMIT_MAX_REQUESTS ?? 120),
    seedEmailsPath:
      process.env.SEED_EMAILS_PATH ??
      path.resolve(__dirname, "../../../datasets/emails/emails_50.json"),
  };
}
