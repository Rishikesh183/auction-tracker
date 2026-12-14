import photos from '@/lib/player-photos.json';
import { cn } from '@/lib/utils';

const PHOTOS = photos as Record<string, string>;
const DEFAULT_PHOTO = '/players/default.svg';

export function playerPhoto(photoKey: string | null | undefined): string {
    return (photoKey && PHOTOS[photoKey.toLowerCase()]) || DEFAULT_PHOTO;
}

let byName: Map<string, string> | null = null;

/**
 * Photo key for a player known only by name (auction players have no DB row):
 * matches any public/players/<FOLDER>/<name-slug>.* file, e.g. AUCTION/cameron-green.webp.
 */
export function photoKeyForName(name: string): string | null {
    if (!byName) {
        byName = new Map();
        for (const key of Object.keys(PHOTOS)) {
            const file = key.slice(key.indexOf('/') + 1);
            // prefer the AUCTION folder when a name exists in several
            if (!byName.has(file) || key.startsWith('auction/')) byName.set(file, key);
        }
    }
    const slug = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return byName.get(slug) ?? null;
}

interface Props {
    photoKey: string | null | undefined;
    name: string;
    className?: string;
}

/** Player photo from public/players, or the default silhouette. */
export default function PlayerAvatar({ photoKey, name, className }: Props) {
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={playerPhoto(photoKey)}
            alt={name}
            loading="lazy"
            decoding="async"
            className={cn('shrink-0 rounded-full bg-muted object-cover object-top', className)}
        />
    );
}
