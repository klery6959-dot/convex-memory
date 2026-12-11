# Contributing

## Development prerequisites

- Node.js 22 or later.
- npm 10 or later.

## Setup

```bash
npm install
cp .env.example .env
npm run dev
```

The dashboard is a scaffold only. No database or capture source is connected.

## Quality checks

```bash
npm run typecheck
npm run build
```

## Security rules

- Never commit real credentials, tokens, private conversation exports, or production data.
- Keep Supabase service-role credentials server-side only.
- Treat archived conversation content as untrusted input.
- Do not claim capture completeness without authoritative source evidence.
- Do not run hosted database migrations or production deployments without explicit approval.

## Change process

Keep pull requests focused. Update the relevant architecture or security documentation when a decision changes. Mark roadmap work complete only after it has been verified.
