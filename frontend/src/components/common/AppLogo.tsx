// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';

export type AppLogoSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | number;

export interface AppLogoProps
  extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src' | 'alt' | 'width' | 'height'> {
  size?: AppLogoSize;
  alt?: string;
  className?: string;
  variant?: 'collapsed' | 'full';
  priority?: boolean;
}

const SIZE_MAP: Record<'xs' | 'sm' | 'md' | 'lg' | 'xl', { px: number; tw: string }> = {
  xs: { px: 16, tw: 'w-4 h-4' },
  sm: { px: 24, tw: 'w-6 h-6' },
  md: { px: 32, tw: 'w-8 h-8' },
  lg: { px: 64, tw: 'w-16 h-16' },
  xl: { px: 128, tw: 'w-32 h-32' },
};

export const AppLogo: React.FC<AppLogoProps> = ({
  size = 'md',
  alt = 'Minomeet',
  className = '',
  variant = 'collapsed',
  ...rest
}) => {
  const isNamedSize = typeof size === 'string' && size in SIZE_MAP;
  const pixelSize = isNamedSize
    ? SIZE_MAP[size as 'xs' | 'sm' | 'md' | 'lg' | 'xl'].px
    : typeof size === 'number'
    ? size
    : 32;

  const defaultClasses = isNamedSize
    ? SIZE_MAP[size as 'xs' | 'sm' | 'md' | 'lg' | 'xl'].tw
    : '';

  const src = variant === 'full' ? '/logo.png' : '/logo-collapsed.png';

  return (
    <img
      src={src}
      alt={alt}
      width={pixelSize}
      height={pixelSize}
      className={`object-contain select-none ${defaultClasses} ${className}`.trim()}
      {...rest}
    />
  );
};

export default AppLogo;
