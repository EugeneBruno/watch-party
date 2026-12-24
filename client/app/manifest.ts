import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
    return {
        name: 'WatchRoom',
        short_name: 'WatchRoom',
        start_url: '/',
        display: 'standalone',
        background_color: '#09090b',
        theme_color: '#09090b'
    };
}