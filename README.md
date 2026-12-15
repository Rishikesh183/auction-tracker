This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Player photos

Photos live in `public/players/<FOLDER>/<name-slug>.<ext>`: `AUCTION/` for auction-pool players,
`<TEAM>/` (e.g. `CSK/`) for squad players. `scripts/photo-manifest.mjs` indexes them before every
`dev` and `build`.

Admins can also upload them at **/admin/photos**:

1. Find the player, choose a photo (a transparent cut-out works best), crop it to a square, Save.
   It is stored as a 1024×1024 WebP (PNG on Safari) in the private Supabase bucket `player-photos`,
   at the same path it will have locally, e.g. `AUCTION/cameron-green.webp`.
2. Pull everything into the repo:

   ```bash
   npm run photos:pull -- --dry-run   # see what would change
   npm run photos:pull                # download into public/players and rebuild the manifest
   ```

   A file it would overwrite, or the same player's photo in another format, is moved to
   `.photo-backup/` first (git-ignored). Unchanged files are skipped, so it is safe to re-run.
3. Check the photos, commit `public/players` and `lib/player-photos.json`, deploy.

The live site never reads the bucket, so uploads cost no viewer bandwidth.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
