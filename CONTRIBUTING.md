# Contributing

## Setup

```bash
npm install
npm run build
npm run doctor
```

## Development

```bash
npm run dev        # Run with tsx (no build needed)
npm run typecheck  # Type-check without emitting
npm run build      # Compile TypeScript to dist/
```

## Code Style

- TypeScript strict mode
- ES modules (NodeNext resolution)
- Keep the `dist/` directory in `.gitignore` — it is built from `src/`

## Pull Requests

1. Run `npm run typecheck` and `npm run build` before submitting.
2. Keep changes focused and minimal.
3. Do not commit `.env` files or secrets.
