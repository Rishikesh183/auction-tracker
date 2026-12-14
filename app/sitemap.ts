import type { MetadataRoute } from 'next';
import { TEAMS } from '@/lib/teams';
import { abs } from '@/lib/site';

// No lastModified: a clock value changed the output on every regeneration (= an ISR write each time)
export const revalidate = 300;

export default function sitemap(): MetadataRoute.Sitemap {
    return [
        { url: abs('/'), changeFrequency: 'hourly', priority: 1 },
        { url: abs('/retention'), changeFrequency: 'always', priority: 1 },
        ...TEAMS.map((t) => ({
            url: abs(`/retention/${t.code}`),
            changeFrequency: 'always' as const,
            priority: 0.9,
        })),
        { url: abs('/auction-2027'), changeFrequency: 'daily', priority: 0.8 },
        { url: abs('/2026'), changeFrequency: 'monthly', priority: 0.5 },
        { url: abs('/completed'), changeFrequency: 'monthly', priority: 0.4 },
    ];
}
