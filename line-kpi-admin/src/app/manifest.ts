import type { MetadataRoute } from 'next';

// Lets staff "Add to Home screen": opens full screen with its own icon, straight to the task board.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'S@H Support — บอร์ดงาน',
    short_name: 'S@H Support',
    description: 'บอร์ดงานและแชทลูกค้า LINE',
    start_url: '/tasks',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#f7f7ff',
    theme_color: '#285ab9',
    lang: 'th',
    icons: [
      { src: '/pwa-icon/192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/pwa-icon/512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/pwa-icon/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
