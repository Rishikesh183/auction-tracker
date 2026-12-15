import { slug } from './squads';
import { TEAM_CODES } from './teams';

// Player photos uploaded from the admin panel (/admin/photos).
//
// They go to a private Supabase Storage bucket laid out exactly like public/players:
//   player-photos/AUCTION/cameron-green.webp     (auction pool players)
//   player-photos/CSK/sanju-samson.webp           (squad players, by their photo_key)
// `npm run photos:pull` copies them into public/players/<FOLDER>/, and the photo
// manifest picks them up on the next dev start / build. The live site never reads
// the bucket, so uploads cost nothing in viewer bandwidth.

export const PHOTO_BUCKET = 'player-photos';
export const PHOTO_FOLDERS = ['AUCTION', ...TEAM_CODES] as const;
export type PhotoFolder = (typeof PHOTO_FOLDERS)[number];
/** Square output size, px. */
export const PHOTO_SIZE = 1024;
/** Server limit per upload (Vercel caps request bodies at 4.5 MB). */
export const PHOTO_MAX_BYTES = 4 * 1024 * 1024;
export const PHOTO_EXTS = ['webp', 'png'] as const;
export type PhotoExt = (typeof PHOTO_EXTS)[number];

export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const isPhotoFolder = (v: unknown): v is PhotoFolder => PHOTO_FOLDERS.includes(v as PhotoFolder);
export const isPhotoSlug = (v: unknown): v is string => typeof v === 'string' && v.length <= 60 && SLUG_RE.test(v);

/** "Jake Fraser-McGurk" -> "jake-fraser-mcgurk": the same slug the site uses to find photos. */
export const photoSlug = (name: string) => slug(name);

/**
 * Where a player's photo lives: the squad photo_key ("CSK/sanju-samson") when there is one,
 * otherwise <fallbackFolder>/<name-slug>.
 */
export function photoTarget(name: string, photoKey: string | null | undefined, fallbackFolder: PhotoFolder): { folder: PhotoFolder; slug: string } {
    if (photoKey) {
        const [f, s] = photoKey.split('/');
        const folder = f?.toUpperCase();
        if (isPhotoFolder(folder) && isPhotoSlug(s?.toLowerCase())) return { folder, slug: s.toLowerCase() };
    }
    return { folder: fallbackFolder, slug: photoSlug(name) };
}

export interface UploadedPhoto {
    /** "AUCTION/cameron-green.webp" */
    path: string;
    folder: PhotoFolder;
    slug: string;
    ext: PhotoExt;
    size: number;
    updatedAt: string | null;
    /** signed, short-lived, admin preview only */
    url: string | null;
}
