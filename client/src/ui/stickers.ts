/**
 * Hand-crafted Outlier vinyl stickers in the Trazo wax-crayon style:
 * organic Bézier contours, crayon hatching layers, warm cream die-cut backing,
 * and static feTurbulence + feDisplacementMap wax-grain filtering.
 */

const waxFilter = (id: string, seed: number) => `<defs>
  <filter id="${id}" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">
    <feTurbulence type="fractalNoise" baseFrequency="0.065" numOctaves="3" seed="${seed}" result="waxNoise" />
    <feDisplacementMap in="SourceGraphic" in2="waxNoise" scale="2.1" xChannelSelector="R" yChannelSelector="G" />
  </filter>
</defs>`

export const STICKERS = {
  /** Cheeky chibi hooded Ninja with katana hilt & blowing scarf */
  menuNinja: `<svg viewBox="0 0 116 104" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    ${waxFilter('wax-ninja', 11)}
    <g stroke="#f7f3e8" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" fill="#f7f3e8">
      <path d="M24 27 L15 11 L35 20 Z" />
      <path d="M25 87 C17 65 21 31 53 24 C84 18 96 44 92 78 C90 88 79 92 56 92 C35 92 28 91 25 87 Z" />
      <path d="M77 33 C89 27 101 23 107 26 C103 33 95 39 84 42 Z" />
      <path d="M80 42 C92 40 102 42 106 48 C98 51 89 49 81 46 Z" />
    </g>
    <g filter="url(#wax-ninja)">
      <!-- Little katana hilt peeking over shoulder -->
      <path d="M27 31 L16 13" stroke="#ffc43d" stroke-width="6.5" stroke-linecap="round" />
      <path d="M27 31 L16 13" stroke="#171514" stroke-width="3.2" stroke-linecap="round" stroke-dasharray="3 4" />
      <path d="M21 35 L33 27" stroke="#f7f3e8" stroke-width="4.5" stroke-linecap="round" />
      <path d="M21 35 L33 27" stroke="#171514" stroke-width="2.2" stroke-linecap="round" />
      <!-- Flowing crimson headband tails -->
      <path d="M76 34 C89 27 100 24 106 27 C100 34 91 39 79 41 Z" fill="#ff4b6a" stroke="#171514" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M78 41 C90 40 99 42 103 48 C95 50 86 48 77 45 Z" fill="#ff738b" stroke="#171514" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />
      <!-- Chubby hood body -->
      <path d="M25 86 C18 64 23 30 54 24 C83 19 94 44 90 77 C88 86 78 90 56 90 C36 90 28 89 25 86 Z" fill="#232a3c" stroke="#171514" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" />
      <!-- Crayon highlight scribble across top of hood -->
      <path d="M35 39 C44 30 62 28 73 32 M39 44 C50 37 64 36 74 39" stroke="#50628a" stroke-width="3.5" stroke-linecap="round" />
      <!-- Ice-blue Ninja headband wrap -->
      <path d="M26 57 C43 63 72 62 88 55 C89 60 88 65 86 67 C68 72 41 72 26 65 Z" fill="#9fcbef" stroke="#171514" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" />
      <!-- Expressive warm face opening -->
      <path d="M32 45 C42 40 70 40 80 46 C83 52 81 60 77 63 C63 66 44 66 34 62 C30 58 29 50 32 45 Z" fill="#f9dec9" stroke="#171514" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
      <!-- Rosy crayon cheeks + expressive sideways glance -->
      <ellipse cx="38" cy="58" rx="4" ry="2.3" fill="#ff9e8a" opacity="0.85" />
      <ellipse cx="73" cy="58" rx="4" ry="2.3" fill="#ff9e8a" opacity="0.85" />
      <ellipse cx="47" cy="52" rx="4.2" ry="5" fill="#171514" />
      <ellipse cx="66" cy="52" rx="4.2" ry="5" fill="#171514" />
      <circle cx="48.8" cy="50" r="1.7" fill="#f7f3e8" />
      <circle cx="67.8" cy="50" r="1.7" fill="#f7f3e8" />
      <!-- Tiny determined brow lines -->
      <path d="M40 46 L51 48 M63 48 L74 45" stroke="#171514" stroke-width="2.6" stroke-linecap="round" />
    </g>
  </svg>`,

  /** Step 1: Chubby grinning Battery Buddy with crayon bolt & mini sparks */
  work: `<svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    ${waxFilter('wax-work', 23)}
    <g stroke="#f7f3e8" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" fill="#f7f3e8">
      <path d="M46 25 C46 18 74 18 74 25 L74 33 L46 33 Z" />
      <path d="M30 40 C30 33 90 33 90 40 C93 58 93 84 89 97 C86 103 34 103 31 97 C27 84 27 58 30 40 Z" />
      <path d="M29 66 C18 63 14 55 18 48" />
      <path d="M91 65 C101 60 105 52 100 45" />
    </g>
    <g filter="url(#wax-work)">
      <!-- Waving stubby crayon arms -->
      <path d="M31 66 C20 63 16 55 20 48" stroke="#171514" stroke-width="5.2" stroke-linecap="round" />
      <circle cx="19" cy="47" r="4.5" fill="#ffc43d" stroke="#171514" stroke-width="3.2" />
      <path d="M89 65 C100 60 103 52 98 45" stroke="#171514" stroke-width="5.2" stroke-linecap="round" />
      <circle cx="99" cy="45" r="4.5" fill="#ffc43d" stroke="#171514" stroke-width="3.2" />
      <!-- Gold brass cap -->
      <path d="M46 25 C46 19 74 19 74 25 L75 34 L45 34 Z" fill="#ffd15c" stroke="#171514" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M51 24 H67" stroke="#fff3c4" stroke-width="2.5" stroke-linecap="round" />
      <!-- Rounded chubby battery body -->
      <path d="M31 40 C31 33 89 33 89 40 C92 58 92 84 88 96 C85 102 35 102 32 96 C28 84 28 58 31 40 Z" fill="#9fcbef" stroke="#171514" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" />
      <!-- Crayon texture hatch inside blue casing -->
      <path d="M35 42 C50 39 74 39 84 42 M35 93 C52 96 72 96 84 92" stroke="#6aa9dc" stroke-width="4" stroke-linecap="round" opacity="0.65" />
      <!-- Dark screen belly + bright crayon bolt -->
      <path d="M39 50 C39 46 81 46 81 50 C82 62 82 72 80 77 C79 80 41 80 40 77 C38 72 38 62 39 50 Z" fill="#18202c" stroke="#171514" stroke-width="3.4" stroke-linejoin="round" />
      <path d="M64 49 L52 63 H60 L56 76 L69 61 H61 Z" fill="#ffd15c" stroke="#ffc43d" stroke-width="1.5" stroke-linejoin="round" />
      <!-- Cute beaming face at the bottom -->
      <circle cx="46" cy="87" r="2.8" fill="#171514" />
      <circle cx="74" cy="87" r="2.8" fill="#171514" />
      <ellipse cx="40" cy="91" rx="3.8" ry="2" fill="#ff9e8a" opacity="0.85" />
      <ellipse cx="80" cy="91" rx="3.8" ry="2" fill="#ff9e8a" opacity="0.85" />
      <path d="M54 88 C57 93 63 93 66 88" stroke="#171514" stroke-width="3.2" stroke-linecap="round" />
      <!-- Crayon floating spark marks -->
      <path d="M97 22 L102 15 M105 27 L111 25" stroke="#ffd15c" stroke-width="3.4" stroke-linecap="round" />
    </g>
  </svg>`,

  /** Step 2: Mischievous gloved hands & glowing eyes peeking under a propped vent grate */
  bluff: `<svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    ${waxFilter('wax-bluff', 37)}
    <g stroke="#f7f3e8" stroke-width="13" stroke-linecap="round" stroke-linejoin="round" fill="#f7f3e8">
      <path d="M12 36 C39 24 70 17 94 15 L101 38 C76 41 44 49 18 57 Z" />
      <path d="M20 56 L99 56 L100 97 L19 97 Z" />
    </g>
    <g filter="url(#wax-bluff)">
      <!-- Dark vent shaft pit -->
      <path d="M21 57 C46 56 74 56 98 57 C100 72 100 86 98 96 C75 98 44 98 21 96 C19 86 19 72 21 57 Z" fill="#16141a" stroke="#171514" stroke-width="4" stroke-linejoin="round" />
      <path d="M26 64 C47 62 74 62 93 64 V89 C73 91 46 91 26 89 Z" fill="#0b0b0e" />
      <!-- Big sneaky red-pink killer eyes peeking out -->
      <path d="M40 73 C42 66 53 66 54 73 C54 79 41 80 40 73 Z" fill="#ff3355" />
      <path d="M67 73 C68 66 79 66 80 73 C80 79 67 80 67 73 Z" fill="#ff3355" />
      <circle cx="49" cy="71" r="2.1" fill="#ffe5ea" />
      <circle cx="76" cy="71" r="2.1" fill="#ffe5ea" />
      <!-- Mischievous angry-cute brow line -->
      <path d="M40 66 L55 70 M66 70 L81 66" stroke="#16141a" stroke-width="3.2" stroke-linecap="round" />
      <!-- Hand-drawn tilted metal vent lid propped open -->
      <g transform="rotate(-14 21 56)">
        <path d="M17 34 C44 31 76 31 99 34 C101 41 101 49 99 55 C76 58 44 58 17 55 C15 49 15 41 17 34 Z" fill="#4f5669" stroke="#171514" stroke-width="4" stroke-linejoin="round" />
        <path d="M26 41 C49 39 71 39 90 41 M26 48 C49 46 71 46 90 48" stroke="#222632" stroke-width="3.6" stroke-linecap="round" />
        <path d="M23 37 H62" stroke="#9fcbef" stroke-width="2.4" stroke-linecap="round" opacity="0.65" />
      </g>
      <!-- Chubby little ninja fingers gripping the rim -->
      <path d="M31 54 C31 49 39 49 39 55 C39 59 31 59 31 54 Z M82 54 C82 49 90 49 90 55 C90 59 82 59 82 54 Z" fill="#2b3347" stroke="#171514" stroke-width="3.2" />
      <!-- Playful alert sparks -->
      <path d="M102 15 L109 8 M107 24 L115 23" stroke="#ff4b6a" stroke-width="3.4" stroke-linecap="round" />
    </g>
  </svg>`,

  /** Step 3: Crooked cozy retro VHS Evidence Tape with dizzy spiral reels */
  tape: `<svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    ${waxFilter('wax-tape', 53)}
    <g stroke="#f7f3e8" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" fill="#f7f3e8">
      <path d="M14 37 C44 33 78 33 106 37 C108 55 108 77 105 91 C76 94 43 94 15 91 C12 77 12 55 14 37 Z" />
      <circle cx="98" cy="24" r="9" />
    </g>
    <g filter="url(#wax-tape)">
      <!-- Main charcoal cassette shell (organic drawn silhouette, soft extruded bottom) -->
      <path d="M16 40 C44 36 77 36 105 40 L105 90 C77 94 43 94 16 90 Z" fill="#1e2029" stroke="#171514" stroke-width="3.8" stroke-linejoin="round" />
      <path d="M15 36 C44 32 76 32 105 36 C107 52 107 68 105 83 C77 87 43 87 15 83 C13 68 13 52 15 36 Z" fill="#2d303d" stroke="#171514" stroke-width="4" stroke-linejoin="round" />
      <!-- Tilted paper evidence label across face -->
      <path d="M23 41 C47 38 75 38 97 41 C98 51 98 61 97 68 C75 71 47 71 23 68 C22 61 22 51 23 41 Z" fill="#f5efe2" stroke="#171514" stroke-width="3.2" stroke-linejoin="round" />
      <!-- Fresh green crayon stripe -->
      <path d="M25 43 C47 41 73 41 95 43 L95 49 C73 47 47 47 25 49 Z" fill="#3ddc84" />
      <!-- Goofy dizzy spiral tape reels as cartoon eyes -->
      <circle cx="38" cy="57" r="7.5" fill="#171514" />
      <circle cx="82" cy="57" r="7.5" fill="#171514" />
      <path d="M38 57 m-3 0 a3 3 0 1 1 6 0 a2 2 0 1 1 -4 0" stroke="#f7f3e8" stroke-width="2" stroke-linecap="round" />
      <path d="M82 57 m-3 0 a3 3 0 1 1 6 0 a2 2 0 1 1 -4 0" stroke="#f7f3e8" stroke-width="2" stroke-linecap="round" />
      <!-- Dark center tape window -->
      <path d="M49 52 C56 51 64 51 71 52 L71 62 C64 63 56 63 49 62 Z" fill="#171d29" stroke="#171514" stroke-width="2.5" stroke-linejoin="round" />
      <!-- Cute shocked 'o' mouth + pink blush on bottom shell -->
      <ellipse cx="42" cy="75" rx="3.8" ry="2.1" fill="#ff9e8a" opacity="0.85" />
      <ellipse cx="78" cy="75" rx="3.8" ry="2.1" fill="#ff9e8a" opacity="0.85" />
      <ellipse cx="60" cy="76" rx="4.2" ry="3.4" fill="#ff9e8a" stroke="#171514" stroke-width="2.6" />
      <!-- Crayon REC dot doodle badge -->
      <circle cx="98" cy="24" r="8.5" fill="#ff3355" stroke="#171514" stroke-width="3.4" />
      <circle cx="96" cy="22" r="2.6" fill="#ffd6dc" />
    </g>
  </svg>`,
} as const

/** Play a tactile rubbery sticker bounce using Web Animations without touching layout properties. */
export function pokeSticker(el: HTMLElement, spinDeg = 10) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  for (const a of el.getAnimations()) a.cancel()
  el.animate(
    [
      { transform: 'scale(0.86) rotate(0deg)' },
      { transform: `scale(1.13) rotate(${spinDeg}deg)` },
      { transform: `scale(0.96) rotate(${-spinDeg * 0.4}deg)` },
      { transform: 'scale(1) rotate(0deg)' },
    ],
    { duration: 420, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' },
  )
}
