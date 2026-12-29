import type { ReactNode } from 'react';

interface BrokerLogoProps {
  brokerId: string;
  name: string;
  size?: 'sm' | 'md' | 'lg';
}

interface AppIconConfig {
  bg: string;
  ring?: string;
  content: ReactNode;
}

function getAppIcon(brokerId: string): AppIconConfig | null {
  switch (brokerId) {
    // 1. Exness — signature bright yellow square with bold black lowercase "ex"
    case 'exness':
      return {
        bg: '#FFDE02',
        ring: 'rgba(0,0,0,0.08)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <text
              x="32"
              y="42"
              textAnchor="middle"
              fill="#0B0B0C"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="31"
              fontWeight="800"
              letterSpacing="-1.5"
            >
              ex
            </text>
          </svg>
        ),
      };

    // 2. JustMarkets — vibrant royal blue app icon with crisp white "JM"
    case 'justmarkets':
      return {
        bg: '#0066FF',
        ring: 'rgba(0,0,0,0.06)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <text
              x="32"
              y="41"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="26"
              fontWeight="800"
              letterSpacing="-1"
            >
              JM
            </text>
          </svg>
        ),
      };

    // 3. IC Markets — dark charcoal app icon with bright green "IC" angled mark
    case 'ic_markets':
      return {
        bg: '#0F1718',
        ring: 'rgba(255,255,255,0.08)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <path d="M12 16h12v32H12z" fill="#32D25B" />
            <path d="M12 16h12l-6 10-6-10z" fill="#0F1718" opacity="0.22" />
            <path
              d="M52 24.5A16 16 0 1 0 52 39.5l-7.2-4.2a7.8 7.8 0 1 1 0-6.6L52 24.5z"
              fill="#FFFFFF"
            />
            <polygon points="44,16 54,16 49,25" fill="#32D25B" />
          </svg>
        ),
      };

    // 4. XM — signature black square with crisp white "XM" and red arrow slash
    case 'xm':
      return {
        bg: '#101012',
        ring: 'rgba(255,255,255,0.08)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <path d="M0 0h20L0 20V0z" fill="#E11D2E" />
            <text
              x="33"
              y="42"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="26"
              fontWeight="900"
              letterSpacing="-1"
            >
              XM
            </text>
            <rect x="14" y="47" width="36" height="3.5" rx="1.75" fill="#E11D2E" />
          </svg>
        ),
      };

    // 5. Pepperstone — obsidian background with signature red + blue angled P mark
    case 'pepperstone':
      return {
        bg: '#0E1420',
        ring: 'rgba(255,255,255,0.08)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <path d="M18 14h19c8 0 13 5 13 12.5S45 39 37 39H28v11H18V14z" fill="#FFFFFF" />
            <path d="M28 22h8c3.5 0 5.5 1.9 5.5 4.5S39.5 31 36 31h-8v-9z" fill="#0E1420" />
            <path d="M36 14h3c7 0 11 4.2 11 10.5L36 22v-8z" fill="#FF4B2B" />
            <path d="M18 39h10l-10 11V39z" fill="#2563EB" />
          </svg>
        ),
      };

    // 6. FBS — signature emerald green app icon with bold white "FBS"
    case 'fbs':
      return {
        bg: '#16A34A',
        ring: 'rgba(0,0,0,0.06)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <text
              x="32"
              y="40"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="22"
              fontWeight="900"
              letterSpacing="-0.5"
            >
              FBS
            </text>
          </svg>
        ),
      };

    // 7. Deriv — coral-red square with official slanted white ribbon "d"
    case 'deriv':
      return {
        bg: '#FF444F',
        ring: 'rgba(0,0,0,0.06)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <path
              d="M39.5 12l-5.2 28.5H19l-3 12.5h19.8c9.8 0 16.5-6.6 18.4-17L57.5 17 39.5 12z"
              fill="#FFFFFF"
            />
            <path d="M32.6 30.2h-6.8l-1.8 10.3h6.8l1.8-10.3z" fill="#FF444F" />
          </svg>
        ),
      };

    // 8. Octa (OctaFX) — bright royal blue app icon with circular split ring mark
    case 'octafx':
      return {
        bg: '#0D6EFD',
        ring: 'rgba(0,0,0,0.06)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <circle cx="32" cy="32" r="15" fill="none" stroke="#FFFFFF" strokeWidth="8.5" />
            <circle cx="43.5" cy="20.5" r="4.5" fill="#4ADE80" />
          </svg>
        ),
      };

    // 9. HFM (HotForex) — deep crimson red with bold white "HF" and gold chevron
    case 'hfm':
      return {
        bg: '#C8102E',
        ring: 'rgba(0,0,0,0.08)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <path d="M12 18h8v10h9V18h8v28h-8V35h-9v11h-8V18z" fill="#FFFFFF" />
            <path d="M40 18h14v7h-6v4h5v7h-5v10h-8V18z" fill="#FACC15" />
          </svg>
        ),
      };

    // 10. FxPro — vivid red square with crisp white bold "Fx"
    case 'fxpro':
      return {
        bg: '#E11D2E',
        ring: 'rgba(0,0,0,0.08)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <text
              x="32"
              y="42"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="29"
              fontWeight="800"
              letterSpacing="-1.2"
            >
              Fx
            </text>
          </svg>
        ),
      };

    // 11. AvaTrade — clean royal blue square with winged white "A"
    case 'avatrade':
      return {
        bg: '#0062CC',
        ring: 'rgba(0,0,0,0.06)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <path d="M32 13L13 50h9.5l9.5-19.5L41.5 50H51L32 13z" fill="#FFFFFF" />
            <path d="M23 41h18l3 9H20l3-9z" fill="#7DD3FC" opacity="0.9" />
          </svg>
        ),
      };

    // 12. Tickmill — pure white app icon with signature green check-T
    case 'tickmill':
      return {
        bg: '#FFFFFF',
        ring: 'rgba(15,23,42,0.12)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <path d="M12 18h30v8H31v22h-9V26H12v-8z" fill="#1F2937" />
            <path d="M33 34l6.5 6.5L53 24" fill="none" stroke="#2EAE3D" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ),
      };

    // 13. FP Markets — ocean navy with cyan diagonal slash and white "FP"
    case 'fp_markets':
      return {
        bg: '#004B93',
        ring: 'rgba(0,0,0,0.08)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <path d="M0 48L64 16v12L0 60V48z" fill="#00AEEF" opacity="0.9" />
            <text
              x="32"
              y="40"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="24"
              fontWeight="900"
              letterSpacing="-1"
            >
              FP
            </text>
          </svg>
        ),
      };

    // 14. Vantage — dark navy-slate with orange-red upward V chevron
    case 'vantage':
      return {
        bg: '#131A26',
        ring: 'rgba(255,255,255,0.08)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <path d="M14 19h10l8 20 8-20h10L36 49h-8L14 19z" fill="#FF5A1F" />
            <circle cx="32" cy="18" r="4.5" fill="#0EA5E9" />
          </svg>
        ),
      };

    // 15. Eightcap — deep navy with electric-blue figure 8
    case 'eightcap':
      return {
        bg: '#0C1830',
        ring: 'rgba(255,255,255,0.08)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <circle cx="32" cy="23" r="8.5" fill="none" stroke="#3B82F6" strokeWidth="6" />
            <circle cx="32" cy="40.5" r="9.5" fill="none" stroke="#FFFFFF" strokeWidth="6" />
          </svg>
        ),
      };

    // 16. OANDA — bright white square with signature dark "O" and green stripe
    case 'oanda':
      return {
        bg: '#FFFFFF',
        ring: 'rgba(15,23,42,0.12)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <circle cx="32" cy="30" r="14" fill="none" stroke="#0F172A" strokeWidth="7.5" />
            <rect x="14" y="48" width="36" height="5" rx="2.5" fill="#00B67A" />
          </svg>
        ),
      };

    // 17. FOREX.com — deep emerald-green app icon with bold white "FX"
    case 'forex_com':
      return {
        bg: '#00843D',
        ring: 'rgba(0,0,0,0.08)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <text
              x="32"
              y="42"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="26"
              fontWeight="900"
              letterSpacing="-1"
            >
              FX
            </text>
          </svg>
        ),
      };

    // 18. IG Markets — signature bright red app icon with bold white "IG"
    case 'ig_markets':
      return {
        bg: '#DC2626',
        ring: 'rgba(0,0,0,0.08)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <text
              x="32"
              y="42"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="28"
              fontWeight="900"
              letterSpacing="-1"
            >
              IG
            </text>
          </svg>
        ),
      };

    // 19. CMC Markets — vibrant cobalt blue with stacked white bars
    case 'cmc_markets':
      return {
        bg: '#0077C8',
        ring: 'rgba(0,0,0,0.06)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <text
              x="32"
              y="40"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="21"
              fontWeight="800"
              letterSpacing="-0.8"
            >
              cmc
            </text>
            <rect x="14" y="45" width="36" height="3.5" rx="1.75" fill="#7DD3FC" />
          </svg>
        ),
      };

    // 20. Swissquote — signature Swiss orange-red square with crisp white S ribbon
    case 'swissquote':
      return {
        bg: '#F25C05',
        ring: 'rgba(0,0,0,0.08)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <path d="M18 19h28v8H26v3h20v15H18v-8h20v-3H18V19z" fill="#FFFFFF" />
          </svg>
        ),
      };

    // 21. FXTM — dark burgundy-red with golden-white "TM" ribbon
    case 'fxtm':
      return {
        bg: '#7A102B',
        ring: 'rgba(0,0,0,0.08)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <path d="M12 17h40l-4 7H16l-4-7z" fill="#F59E0B" />
            <text
              x="32"
              y="44"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="22"
              fontWeight="900"
              letterSpacing="-0.5"
            >
              TM
            </text>
          </svg>
        ),
      };

    // 22. Admirals — royal blue square with crisp geometric white A peak
    case 'admirals':
      return {
        bg: '#0047AB',
        ring: 'rgba(0,0,0,0.08)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <path d="M32 14L14 48h10l8-16 8 16h10L32 14z" fill="#FFFFFF" />
            <circle cx="32" cy="43" r="4.5" fill="#38BDF8" />
          </svg>
        ),
      };

    // 23. BlackBull Markets — jet black square with crisp white-green angular B
    case 'blackbull':
      return {
        bg: '#09090B',
        ring: 'rgba(255,255,255,0.1)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <path d="M16 14h22c6 0 10 3.8 10 9.5 0 3.8-2 6.5-5.2 7.8 4 1.2 6.7 4.4 6.7 8.7 0 6-4.8 10-11.5 10H16V14z" fill="#FFFFFF" />
            <path d="M26 22h9c2.2 0 3.5 1.2 3.5 3s-1.3 3-3.5 3h-9v-6zm0 13h10.5c2.4 0 3.8 1.3 3.8 3.2s-1.4 3.3-3.8 3.3H26V35z" fill="#09090B" />
            <polygon points="44,12 52,18 46,24" fill="#22C55E" />
          </svg>
        ),
      };

    // 24. Axi — crimson-red square with lowercase crisp white "axi"
    case 'axi':
      return {
        bg: '#E11D48',
        ring: 'rgba(0,0,0,0.08)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <text
              x="32"
              y="40"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="24"
              fontWeight="800"
              letterSpacing="-0.8"
            >
              axi
            </text>
          </svg>
        ),
      };

    // 25. Capital.com — pure black square with crisp white "c." mark
    case 'capital_com':
      return {
        bg: '#111113',
        ring: 'rgba(255,255,255,0.1)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <path d="M40 24.5a11.5 11.5 0 1 0 0 15" fill="none" stroke="#FFFFFF" strokeWidth="7.5" strokeLinecap="round" />
            <circle cx="46" cy="40" r="4.2" fill="#3B82F6" />
          </svg>
        ),
      };

    // 26. FTMO — deep obsidian with crisp white geometric F and blue bar
    case 'ftmo':
      return {
        bg: '#0E1218',
        ring: 'rgba(255,255,255,0.08)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <text
              x="32"
              y="38"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="16"
              fontWeight="900"
              letterSpacing="0.2"
            >
              FTMO
            </text>
            <rect x="13" y="43" width="38" height="4" rx="2" fill="#2563EB" />
          </svg>
        ),
      };

    // 27. FundingPips — rich violet gradient badge with white "FP"
    case 'funding_pips':
      return {
        bg: 'linear-gradient(135deg, #4C1D95 0%, #7C3AED 100%)',
        ring: 'rgba(255,255,255,0.08)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <text
              x="32"
              y="40"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="24"
              fontWeight="900"
              letterSpacing="-1"
            >
              FP
            </text>
          </svg>
        ),
      };

    // 28. FundedNext — indigo-blue badge with white "FN"
    case 'fundednext':
      return {
        bg: 'linear-gradient(135deg, #1E1B4B 0%, #4F46E5 100%)',
        ring: 'rgba(255,255,255,0.08)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <text
              x="32"
              y="40"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="24"
              fontWeight="900"
              letterSpacing="-1"
            >
              FN
            </text>
          </svg>
        ),
      };

    // 29. The5ers — obsidian with warm gold "5%" mark
    case 'the5ers':
      return {
        bg: '#18181B',
        ring: 'rgba(245,158,11,0.3)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <text
              x="32"
              y="41"
              textAnchor="middle"
              fill="#FBBF24"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="25"
              fontWeight="900"
              letterSpacing="-1"
            >
              5%
            </text>
          </svg>
        ),
      };

    // 30. ThinkMarkets — navy square with bright lime-green "T" arrow
    case 'thinkmarkets':
      return {
        bg: '#0C1424',
        ring: 'rgba(255,255,255,0.08)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <path d="M13 18h38v9H37v21H27V27H13v-9z" fill="#84CC16" />
          </svg>
        ),
      };

    // 31. Fusion Markets — rich purple with interlocking white ring F
    case 'fusion_markets':
      return {
        bg: 'linear-gradient(135deg, #581C87 0%, #9333EA 100%)',
        ring: 'rgba(255,255,255,0.08)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <path d="M20 15h26v8H29v7h14v8H29v12h-9V15z" fill="#FFFFFF" />
          </svg>
        ),
      };

    // 32. RoboForex — navy-blue hexagon R emblem
    case 'roboforex':
      return {
        bg: '#1E3A8A',
        ring: 'rgba(0,0,0,0.08)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <polygon points="32,10 51,21 51,43 32,54 13,43 13,21" fill="none" stroke="#60A5FA" strokeWidth="4" />
            <text
              x="32"
              y="40"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="24"
              fontWeight="900"
            >
              R
            </text>
          </svg>
        ),
      };

    // 33. PU Prime — vivid cobalt blue with crisp white "PU"
    case 'pu_prime':
      return {
        bg: '#0061D5',
        ring: 'rgba(0,0,0,0.06)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <text
              x="32"
              y="41"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="25"
              fontWeight="900"
              letterSpacing="-1"
            >
              PU
            </text>
          </svg>
        ),
      };

    // 34. VT Markets — signature cyan-teal blue with crisp white "VT"
    case 'vt_markets':
      return {
        bg: '#0095D9',
        ring: 'rgba(0,0,0,0.06)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <text
              x="32"
              y="41"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="25"
              fontWeight="900"
              letterSpacing="-1"
            >
              VT
            </text>
          </svg>
        ),
      };

    // 35. Darwinex — dark slate with glowing cyan orbit ring
    case 'darwinex':
      return {
        bg: '#0F172A',
        ring: 'rgba(6,182,212,0.28)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <path d="M20 15h12c10 0 16 6.5 16 17s-6 17-16 17H20V15z" fill="none" stroke="#06B6D4" strokeWidth="6.5" />
          </svg>
        ),
      };

    // 36. Blueberry Markets — bright white with navy-blue double berry dots
    case 'blueberry':
      return {
        bg: '#1D4ED8',
        ring: 'rgba(0,0,0,0.06)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <circle cx="24" cy="36" r="11" fill="#FFFFFF" />
            <circle cx="40" cy="30" r="10" fill="#93C5FD" />
          </svg>
        ),
      };

    // 37. GO Markets — dark slate with electric sky "GO"
    case 'go_markets':
      return {
        bg: '#0F172A',
        ring: 'rgba(56,189,248,0.25)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <text
              x="32"
              y="40"
              textAnchor="middle"
              fill="#38BDF8"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="24"
              fontWeight="900"
              letterSpacing="-1"
            >
              GO
            </text>
          </svg>
        ),
      };

    // 38. TMGM — crisp deep navy with cyan-gold "TM"
    case 'tmgm':
      return {
        bg: '#002B5C',
        ring: 'rgba(255,255,255,0.08)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <text
              x="32"
              y="39"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="22"
              fontWeight="900"
              letterSpacing="-0.8"
            >
              TM
            </text>
            <rect x="16" y="44" width="32" height="3.5" rx="1.75" fill="#38BDF8" />
          </svg>
        ),
      };

    // 39. MultiBank Group — charcoal with gold crown accent and "MB"
    case 'multibank':
      return {
        bg: '#111827',
        ring: 'rgba(250,204,21,0.25)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <polygon points="20,21 26,13 32,20 38,13 44,21" fill="#FACC15" />
            <text
              x="32"
              y="45"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="22"
              fontWeight="800"
              letterSpacing="-0.8"
            >
              MB
            </text>
          </svg>
        ),
      };

    // 40. Global Prime — deep ocean teal with white "GP"
    case 'global_prime':
      return {
        bg: '#0E7490',
        ring: 'rgba(0,0,0,0.08)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <text
              x="32"
              y="41"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="24"
              fontWeight="900"
              letterSpacing="-1"
            >
              GP
            </text>
          </svg>
        ),
      };

    // 41. Moneta Markets — obsidian with golden diamond M
    case 'moneta':
      return {
        bg: '#0F172A',
        ring: 'rgba(245,158,11,0.28)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <path d="M14 46V18h9l9 14 9-14h9v28h-8V31l-10 14-10-14v15h-8z" fill="#FBBF24" />
          </svg>
        ),
      };

    // 42. LiteFinance — slate obsidian with vibrant emerald "LF" arrow
    case 'litefinance':
      return {
        bg: '#0F172A',
        ring: 'rgba(16,185,129,0.28)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <text
              x="32"
              y="40"
              textAnchor="middle"
              fill="#34D399"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="24"
              fontWeight="900"
              letterSpacing="-1"
            >
              LF
            </text>
          </svg>
        ),
      };

    // 43. Markets.com — navy-teal square with crisp teal wave "m"
    case 'markets_com':
      return {
        bg: '#0B253A',
        ring: 'rgba(45,212,191,0.25)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <path d="M13 43V26c0-4 3-7 7-7s7 3 7 7v17h6V26c0-4 3-7 7-7s7 3 7 7v17h5V25c0-7-5-12-12-12-4 0-7.5 2-9.5 5-2-3-5.5-5-9.5-5-7 0-12 5-12 12v18h3z" fill="#2DD4BF" />
          </svg>
        ),
      };

    // 44. Orbex — dark charcoal with vivid orange glowing ring O
    case 'orbex':
      return {
        bg: '#111827',
        ring: 'rgba(249,115,22,0.3)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <circle cx="32" cy="32" r="15" fill="none" stroke="#F97316" strokeWidth="8" />
          </svg>
        ),
      };

    // 45. Custom / Other MT5 — MetaTrader 5 inspired blue/amber badge
    case 'custom_mt5':
      return {
        bg: 'linear-gradient(135deg, #1E3A8A 0%, #0EA5E9 100%)',
        ring: 'rgba(255,255,255,0.1)',
        content: (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <text
              x="32"
              y="39"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
              fontSize="20"
              fontWeight="900"
              letterSpacing="-0.8"
            >
              MT5
            </text>
            <rect x="16" y="44" width="32" height="3.5" rx="1.75" fill="#FBBF24" />
          </svg>
        ),
      };

    default:
      return null;
  }
}

function deriveFallbackIcon(name: string): AppIconConfig {
  const letters = name
    .replace(/[^a-zA-Z0-9 ]/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const palette = ['#0F766E', '#1D4ED8', '#6D28D9', '#BE123C', '#B45309', '#334155'];
  const hash = Array.from(name).reduce((s, ch) => s + ch.charCodeAt(0), 0);
  return {
    bg: palette[hash % palette.length],
    ring: 'rgba(0,0,0,0.08)',
    content: (
      <svg viewBox="0 0 64 64" className="w-full h-full">
        <text
          x="32"
          y="41"
          textAnchor="middle"
          fill="#FFFFFF"
          fontFamily="Plus Jakarta Sans, system-ui, -apple-system, sans-serif"
          fontSize="25"
          fontWeight="800"
          letterSpacing="-0.8"
        >
          {letters || 'MT'}
        </text>
      </svg>
    ),
  };
}

export function BrokerLogo({ brokerId, name, size = 'md' }: BrokerLogoProps) {
  const icon = getAppIcon(brokerId) || deriveFallbackIcon(name);
  const dim =
    size === 'sm'
      ? 'w-7 h-7 rounded-[7px]'
      : size === 'lg'
        ? 'w-11 h-11 rounded-[12px]'
        : 'w-9 h-9 rounded-[10px]';

  return (
    <div
      className={`${dim} shrink-0 flex items-center justify-center overflow-hidden select-none shadow-sm`}
      style={{
        background: icon.bg,
        boxShadow: icon.ring ? `inset 0 0 0 1px ${icon.ring}, 0 1px 2px rgba(0,0,0,0.08)` : undefined,
      }}
      aria-label={`${name} logo`}
      role="img"
    >
      {icon.content}
    </div>
  );
}
