import { t } from "@shared/i18n"
import React, { useState } from 'react'

export function PetAvatar({
  variant,
  imageUrl,
  name,
  mood
}: {
  variant: string
  imageUrl?: string
  name: string
  mood?: 'happy' | 'sleepy' | 'cheer'
}): React.ReactElement {
  const [failedImage, setFailedImage] = useState<string>()
  if (variant === 'custom' && imageUrl && imageUrl !== failedImage) {
    return <img className="mascot" src={imageUrl} alt={name} draggable={false} onError={() => setFailedImage(imageUrl)} />
  }
  return <Mascot variant={variant === 'custom' ? 'blue' : variant} mood={mood} />
}

const PALETTES: Record<string, { body: string; body2: string; accent: string; ear: string }> = {
  blue: { body: '#a9c0ff', body2: '#7f9cff', accent: '#5c78e8', ear: '#8ba7ff' },
  orange: { body: '#ffd0a1', body2: '#ffb36b', accent: '#e58b45', ear: '#ffc085' },
  green: { body: '#b6f0d6', body2: '#7bdcb5', accent: '#45b58a', ear: '#93e6c5' },
  flame: { body: '#ffd2a8', body2: '#ff8a4c', accent: '#e85d2a', ear: '#ffb07a' },
  drop: { body: '#c9efff', body2: '#5cc8ff', accent: '#2f9fd8', ear: '#8ddcff' },
  cloud: { body: '#e1e7ff', body2: '#b9c6ff', accent: '#7f92e8', ear: '#cdd6ff' }
}

const SPECIAL_VARIANTS = new Set(['flame', 'drop', 'cloud'])

export function Mascot({
  variant = 'blue',
  className = '',
  mood = 'happy'
}: {
  variant?: string
  className?: string
  mood?: 'happy' | 'sleepy' | 'cheer'
}): React.ReactElement {
  const palette = PALETTES[variant] || PALETTES.blue
  const id = `mascot-${variant}-${mood}`
  const special = SPECIAL_VARIANTS.has(variant)

  return (
    <svg
      className={`mascot mascot-${variant} ${className}`}
      viewBox="0 0 220 220"
      role="img"
      aria-label={t("ConTeam 桌宠")}
    >
      <defs>
        <radialGradient id={`${id}-body`} cx="35%" cy="25%" r="80%">
          <stop offset="0%" stopColor={palette.body} />
          <stop offset="100%" stopColor={palette.body2} />
        </radialGradient>
        <linearGradient id={`${id}-ear`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={palette.ear} />
          <stop offset="100%" stopColor={palette.accent} />
        </linearGradient>
        <filter id={`${id}-shadow`} x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="7" stdDeviation="7" floodColor="#1b2440" floodOpacity="0.18" />
        </filter>
      </defs>

      <ellipse cx="110" cy="196" rx="58" ry="10" fill="#1b2440" opacity="0.12" />

      <g filter={`url(#${id}-shadow)`}>
        {special ? (
          variant === 'flame' ? (
            <>
              <path
                d="M110 18 C132 54 166 78 166 126 C166 166 141 194 110 194 C79 194 54 166 54 126 C54 96 70 70 90 48 C86 76 92 92 104 100 C98 72 100 44 110 18Z"
                fill={`url(#${id}-body)`}
                stroke="#ffffff"
                strokeOpacity="0.3"
                strokeWidth="3"
              />
              <path
                d="M110 92 C122 112 138 124 138 148 C138 168 126 182 110 182 C94 182 82 168 82 148 C82 128 98 112 110 92Z"
                fill="#ffffff"
                opacity="0.28"
              />
            </>
          ) : variant === 'drop' ? (
            <>
              <path
                d="M110 18 C110 18 56 92 56 134 C56 170 80 196 110 196 C140 196 164 170 164 134 C164 92 110 18 110 18Z"
                fill={`url(#${id}-body)`}
                stroke="#ffffff"
                strokeOpacity="0.35"
                strokeWidth="3"
              />
              <ellipse
                cx="86"
                cy="118"
                rx="13"
                ry="22"
                fill="#ffffff"
                opacity="0.3"
                transform="rotate(-18 86 118)"
              />
            </>
          ) : (
            <>
              <path
                d="M62 156 C42 156 30 141 30 122 C30 104 44 91 62 90 C68 68 88 52 110 52 C132 52 152 68 158 90 C176 91 190 104 190 122 C190 141 178 156 158 156 Z"
                fill={`url(#${id}-body)`}
                stroke="#ffffff"
                strokeOpacity="0.35"
                strokeWidth="3"
              />
              <ellipse cx="110" cy="134" rx="46" ry="24" fill="#ffffff" opacity="0.2" />
            </>
          )
        ) : (
          <>
            {/* ears / antennae */}
            <path
              d="M63 75 C43 48 47 33 62 30 C75 27 85 45 87 66 Z"
              fill={`url(#${id}-ear)`}
              stroke="#ffffff"
              strokeOpacity="0.35"
              strokeWidth="3"
            />
            <path
              d="M157 75 C177 48 173 33 158 30 C145 27 135 45 133 66 Z"
              fill={`url(#${id}-ear)`}
              stroke="#ffffff"
              strokeOpacity="0.35"
              strokeWidth="3"
            />
            <ellipse cx="110" cy="126" rx="68" ry="63" fill={`url(#${id}-body)`} />
            <ellipse cx="110" cy="151" rx="38" ry="28" fill="#ffffff" opacity="0.35" />
          </>
        )}

        {/* eyes */}
        {mood === 'sleepy' ? (
          <>
            <path d="M74 112 Q86 120 98 112" fill="none" stroke="#26314d" strokeWidth="6" strokeLinecap="round" />
            <path d="M122 112 Q134 120 146 112" fill="none" stroke="#26314d" strokeWidth="6" strokeLinecap="round" />
          </>
        ) : (
          <>
            <ellipse cx="86" cy="111" rx="8.5" ry="11" fill="#26314d" />
            <ellipse cx="134" cy="111" rx="8.5" ry="11" fill="#26314d" />
            <circle cx="89" cy="107" r="3.2" fill="#ffffff" />
            <circle cx="137" cy="107" r="3.2" fill="#ffffff" />
            <circle cx="83" cy="115" r="1.6" fill="#ffffff" opacity="0.7" />
            <circle cx="131" cy="115" r="1.6" fill="#ffffff" opacity="0.7" />
          </>
        )}

        {/* blush */}
        <ellipse cx="68" cy="130" rx="9" ry="5.5" fill="#ff8ba7" opacity="0.45" />
        <ellipse cx="152" cy="130" rx="9" ry="5.5" fill="#ff8ba7" opacity="0.45" />

        {/* mouth */}
        {mood === 'cheer' ? (
          <path d="M98 134 Q110 150 122 134 Q110 140 98 134 Z" fill="#26314d" />
        ) : mood === 'sleepy' ? (
          <path d="M104 136 Q110 140 116 136" fill="none" stroke="#26314d" strokeWidth="3" strokeLinecap="round" />
        ) : (
          <path d="M99 134 Q110 145 121 134" fill="none" stroke="#26314d" strokeWidth="3.6" strokeLinecap="round" />
        )}

        {/* sparkle */}
        <path d="M167 68 l3.2 7.4 7.4 3.2 -7.4 3.2 -3.2 7.4 -3.2 -7.4 -7.4 -3.2 7.4 -3.2 Z" fill="#fff7cf" opacity="0.9" />
        <circle cx="51" cy="97" r="2.6" fill="#fff7cf" opacity="0.9" />
      </g>
    </svg>
  )
}
