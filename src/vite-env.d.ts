/// <reference types="vite/client" />

/**
 * The `slides/` folder, taken apart by `plugins/vite-plugin-slides.ts`.
 * See `src/keynote/slides/types.ts` for what each field holds.
 */
declare module 'virtual:slides' {
  export const slides: import('./keynote/slides/types').SlideSource[];
}
