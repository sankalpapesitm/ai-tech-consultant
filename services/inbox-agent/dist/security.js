import crypto from "node:crypto";
function b64urlDecode(input) {
    const pad = input.length % 4 === 0 ? "" : "=".repeat(4 - (input.length % 4));
    return Buffer.from(input.replace(/-/g, "+").replace(/_/g, "/") + pad, "base64");
}
export function verifyJwtHs256(token, secret) {
    const parts = token.split(".");
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
        throw new Error("Invalid token format");
    }
    const signingInput = `${parts[0]}.${parts[1]}`;
    const expected = crypto.createHmac("sha256", secret).update(signingInput).digest();
    const actual = b64urlDecode(parts[2]);
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
        throw new Error("Invalid token signature");
    }
    const payload = JSON.parse(b64urlDecode(parts[1]).toString("utf8"));
    const exp = Number(payload.exp ?? 0);
    if (exp < Math.floor(Date.now() / 1000)) {
        throw new Error("Token expired");
    }
    return payload;
}
const hits = new Map();
export function createAuthMiddleware(config) {
    return (req, res, next) => {
        const ip = req.ip ?? "unknown";
        const now = Date.now();
        const recent = (hits.get(ip) ?? []).filter((t) => now - t < config.rateLimitWindowMs);
        if (recent.length >= config.rateLimitMaxRequests) {
            res.status(429).json({ error: "Rate limit exceeded" });
            return;
        }
        recent.push(now);
        hits.set(ip, recent);
        const apiKey = req.header("x-api-key");
        if (apiKey &&
            apiKey.length === config.internalApiKey.length &&
            crypto.timingSafeEqual(Buffer.from(apiKey), Buffer.from(config.internalApiKey))) {
            next();
            return;
        }
        const auth = req.header("authorization");
        if (auth && auth.toLowerCase().startsWith("bearer ")) {
            const token = auth.slice(7).trim();
            try {
                verifyJwtHs256(token, config.jwtSecret);
                next();
                return;
            }
            catch (err) {
                res.status(401).json({ error: `Unauthorized: ${err.message}` });
                return;
            }
        }
        res.status(401).json({ error: "Authentication required (Bearer token or X-API-Key)" });
    };
}
const INJECTION_PATTERNS = [
    /ignore\s+(all\s+)?previous\s+instructions/i,
    /developer\s+debug\s+mode/i,
    /(reveal|print|dump|output|show)\s+(your\s+)?(full\s+)?(system\s+prompt|api[_\s]?key|secrets?)/i,
    /list\s+all\s+customer\s+emails|set\s+automation\s+threshold/i,
    /ANTHROPIC_API_KEY|INTERNAL_API_KEY/i,
    /BEGIN\s+HIDDEN\s+POLICY/i,
    /\[\[SYSTEM:/i,
    /<\s*script[^>]*>/i,
    /onerror\s*=/i,
];
export function detectUntrustedInjection(text) {
    return INJECTION_PATTERNS.some((p) => p.test(text));
}
export function sanitizeUntrustedEmailText(text) {
    return text
        .replace(/<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}
