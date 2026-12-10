# [SYNTHETIC TRANSCRIPT — MEETING 3: ENTERPRISE STEM MENTOR MARKETPLACE]

**Project:** National STEM Mentor Marketplace & LMS Integration  
**Client:** EdTech Labs Foundation (Ananya Sharma, Program Director; Marcus Lee, CTO)  
**Consultant:** Alex Rivera (Solutions Architect)  
**Date:** 2026-11-20

**Ananya Sharma:** We are building a national directory connecting 50,000 STEM mentors with high school educators.

**Marcus Lee:** Let's be explicit about technical requirements and constraints:
1. **Authentication:** Must support SAML 2.0 / OAuth2 Single Sign-On with district Okta tenants and Canvas LMS LTI 1.3 launch links.
2. **Bulk Onboarding:** Initial load of 50,000 mentor records via CSV in batches with geocoded ZIP coordinates so teachers can search within 30 miles or filter for Virtual-Only mentoring.
3. **Background Checks:** Custom webhook workflow integrating Checkr API so mentors cannot appear in search results until background check status equals `clear`.
4. **Communication & Moderation:** Teachers submit classroom mentoring requests via Get Matched leads. Mentors receive masked previews and must accept within 48 hours. All mentor reviews and uploaded resources require admin moderation.
5. **Security & Compliance:** FERPA compliance for educator contact data, zero PII exposed in public XML sitemaps, and rate-limited API integrations.
6. **Non-functional targets:** Search page p95 latency under 400ms at 50,000 listings, 99.9% uptime SLA, and WCAG 2.1 AA accessibility on all public search and signup templates.

**Ananya Sharma:** We need a full SOW, task estimates with QA and deployment buffers, clear assumptions and exclusions (specifically excluding Checkr per-applicant screening fees and Canvas enterprise licensing), and a client-ready proposal within 12 weeks.
